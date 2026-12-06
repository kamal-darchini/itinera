// Roadmap #3: nearby dates (±2 days). After a 1-city economy search whose dates
// the traveler left open, look at Aviasales' cached fares for the same route and
// stay length departing up to 2 days earlier or later, and suggest at most 2
// that are at least $50 cheaper for the party than the cheapest searched fare.
//
//   - When: the reading says the dates are flexible: a date window from the
//     traveler's words (Claude's reading, #57/#58), or dates the traveler did
//     not type themselves (picked or assumed). Exact dates they typed: never.
//     Never for other cabins (cached fares are economy), 2-city trips, sample
//     data or without a Travelpayouts token.
//   - Cost: free calls, but each one through the cost guard's Travelpayouts
//     daily cap. One month-level call per search; two only when the ±2-day
//     range crosses a month boundary. A refusal makes no call.
//   - Prices: Aviasales `price` is per adult passenger, so the party fare is
//     price × (adults + children); children are priced at the adult fare and the
//     label says so. Compared with the searched fares the same way (fare before
//     bags, for the party). Never a plan total; labelled cached, up to 48 h old.
//   - Runs after the plans are sent, like the AI layout. A failure shows nothing.

import { isMultiCity } from '../src/intake/parse.js';
import { addDays, nightsBetween } from '../src/curation/time.js';
import { effectiveConfig, gatewayOf } from '../src/curation/prefs.js';
import { BudgetRefused } from './providers/types.ts';
import type { MonthFareSource } from './providers/travelpayouts.ts';
import type { SourceContext } from './providers/types.ts';

export const NEARBY_DAYS = 2;
export const NEARBY_MIN_SAVING_USD = 50;
export const NEARBY_MAX_SHOWN = 2;
export const NEARBY_MAX_CALLS = 2;
export const NEARBY_MAX_AGE_H = 48;

export type NearbyOption = {
  start: string;
  end: string;
  nights: number;
  shift_days: number; // −2 … +2, never 0
  fare_pp: number; // cached adult fare
  fare_party: number; // fare_pp × travelers
  baseline_party: number; // the cheapest searched fare for the party (before bags)
  saving: number; // baseline_party − fare_party, ≥ NEARBY_MIN_SAVING_USD
  airline: string | null;
  stops: number | null; // the most stops in either direction
};

export type NearbyResult = {
  options: NearbyOption[];
  travelers: number;
  children: number;
  checked_at: string;
  age_max_h: number;
  source: string;
};

/** Did the traveler's words leave the dates open? Uses the reading's own fields, no keyword rules. */
export function datesFlexible(brief: any): boolean {
  const d = brief && brief.dates;
  if (!d || !d.start || !d.end) return false;
  const w = d.window;
  if (w && w.start && w.end) return true; // a rough window, read from their words
  return d.mark !== 'read'; // exact dates typed by the traveler: they meant them
}

/** Why nearby dates are not looked for on this search, or null when they are. */
export function nearbySkip(brief: any, o: { sample: boolean; source: MonthFareSource | null | undefined }): string | null {
  if (o.sample) return 'sample';
  if (!o.source) return 'no_token';
  if (isMultiCity(brief)) return 'multi_city';
  if (!brief.cabin || brief.cabin.value !== 'economy') return 'cabin';
  if (!datesFlexible(brief)) return 'exact_dates';
  return null;
}

/**
 * The month pairs (departure month, return month) to ask for: one per distinct pair
 * among the shifted trips (±1, ±2 days); at most NEARBY_MAX_CALLS, the pairs that
 * cover the most shifts first (then the earlier one).
 */
export function nearbyQueries(start: string, end: string): { departMonth: string; returnMonth: string; shifts: number[] }[] {
  const pairs = new Map<string, { departMonth: string; returnMonth: string; shifts: number[] }>();
  for (let k = -NEARBY_DAYS; k <= NEARBY_DAYS; k++) {
    if (k === 0) continue;
    const departMonth = addDays(start, k).slice(0, 7);
    const returnMonth = addDays(end, k).slice(0, 7);
    const key = `${departMonth}|${returnMonth}`;
    const p = pairs.get(key) || { departMonth, returnMonth, shifts: [] };
    p.shifts.push(k);
    pairs.set(key, p);
  }
  return [...pairs.values()]
    .sort((a, b) => b.shifts.length - a.shifts.length || a.departMonth.localeCompare(b.departMonth) || a.returnMonth.localeCompare(b.returnMonth))
    .slice(0, NEARBY_MAX_CALLS);
}

/** The cheapest searched round-trip fare for the party (before bags), or null. */
export function baselineFare(result: any): number | null {
  const fares = (result?.flights || []).map((f: any) => f && f.fare_total).filter((x: any) => typeof x === 'number' && Number.isFinite(x) && x > 0);
  return fares.length ? Math.min(...fares) : null;
}

/**
 * Data API items → at most NEARBY_MAX_SHOWN suggestions: same stay length, departing
 * 1–2 days before or after `start`, within the trip's stop limit, at least
 * NEARBY_MIN_SAVING_USD cheaper for the party than `baseline`. Cheapest fare per date
 * pair; the biggest saving first (then the smaller shift).
 */
export function pickNearby(items: any[], q: { start: string; end: string; travelers: number; baseline: number; maxStops?: number }): NearbyOption[] {
  const nights = nightsBetween(q.start, q.end);
  const best = new Map<string, NearbyOption>();
  for (const it of items || []) {
    if (!it || typeof it.departure_at !== 'string' || typeof it.return_at !== 'string') continue;
    const price = it.price;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    // Local dates as the API writes them (departure in the origin's zone, return in the destination's).
    const start = it.departure_at.slice(0, 10);
    const end = it.return_at.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) continue;
    const shift = nightsBetween(q.start, start);
    if (shift === 0 || Math.abs(shift) > NEARBY_DAYS) continue;
    if (nightsBetween(start, end) !== nights) continue;
    const stops = [it.transfers, it.return_transfers].filter((x) => Number.isInteger(x));
    const maxSeen = stops.length ? Math.max(...stops) : null;
    if (q.maxStops !== undefined && maxSeen !== null && maxSeen > q.maxStops) continue;
    const fareParty = price * q.travelers;
    const saving = q.baseline - fareParty;
    if (saving < NEARBY_MIN_SAVING_USD) continue;
    const key = `${start}|${end}`;
    const prev = best.get(key);
    if (prev && prev.fare_pp <= price) continue;
    best.set(key, { start, end, nights, shift_days: shift, fare_pp: price, fare_party: fareParty, baseline_party: q.baseline, saving, airline: typeof it.airline === 'string' ? it.airline : null, stops: maxSeen });
  }
  return [...best.values()]
    .sort((a, b) => b.saving - a.saving || Math.abs(a.shift_days) - Math.abs(b.shift_days) || a.start.localeCompare(b.start))
    .slice(0, NEARBY_MAX_SHOWN);
}

/**
 * Look for cheaper nearby dates. Never throws: { nearby: null } with a reason when
 * skipped or failed. `calls` counts the provider calls made (each one through the cap).
 */
export async function findNearbyDates(brief: any, result: any, d: { source: MonthFareSource | null | undefined; sample: boolean; ctx: SourceContext; config: any; places: any; now: number }):
  Promise<{ nearby: NearbyResult | null; calls: number; reason: string | null; looked: number }> {
  const skip = nearbySkip(brief, { sample: d.sample, source: d.source });
  if (skip) return { nearby: null, calls: 0, reason: skip, looked: 0 };
  const baseline = baselineFare(result);
  if (baseline === null) return { nearby: null, calls: 0, reason: 'no_baseline', looked: 0 };
  const origin = d.places?.cities?.[brief.origin.value]?.airport;
  const destination = (gatewayOf(brief, d.places) || d.places?.cities?.[brief.destination.value])?.airport;
  if (!origin || !destination) return { nearby: null, calls: 0, reason: 'no_airport', looked: 0 };
  const travelers = brief.travelers.adults + brief.travelers.children.length;
  let maxStops: number | undefined;
  try { maxStops = effectiveConfig(d.config, brief).flight_checks.F1_max_stops; } catch { maxStops = undefined; }
  let calls = 0;
  let refused: string | null = null;
  const items: any[] = [];
  for (const q of nearbyQueries(brief.dates.start, brief.dates.end)) {
    try {
      const got = await d.source!.monthFares({ origin, destination, departMonth: q.departMonth, returnMonth: q.returnMonth }, d.ctx);
      calls += 1;
      items.push(...got);
    } catch (e: any) {
      // A cap refusal comes before the call: keep what an earlier month gave. Anything else: show nothing.
      if (e instanceof BudgetRefused) { refused = e.reason; break; }
      return { nearby: null, calls: calls + 1, reason: 'error', looked: items.length };
    }
  }
  if (refused && !calls) return { nearby: null, calls: 0, reason: `paused: ${refused}`, looked: 0 };
  const options = pickNearby(items, { start: brief.dates.start, end: brief.dates.end, travelers, baseline, maxStops });
  if (!options.length) return { nearby: null, calls, reason: 'no_saving', looked: items.length };
  return {
    nearby: { options, travelers, children: brief.travelers.children.length, checked_at: new Date(d.now).toISOString(), age_max_h: NEARBY_MAX_AGE_H, source: d.source!.name },
    calls, reason: null, looked: items.length,
  };
}
