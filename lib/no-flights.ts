// NOAIR-3 (Kamal, live on `next`, Seattle → Toulon May 13–22: "the AI asked for another airport without even searching,
// also it picked a nearby airport, but another small airport"). The logs showed Ignav timed out (retried, 0 back, the
// economy call timed out) and the run said "no flights". Shared by both search paths (lib/orchestrator.ts and
// lib/trip-search.ts), after the engine, when no plan and no usable flight came back:
//
//   settleNoFlights(result, brief, deps)
//     - a flight call timed out or failed during the search → result.search_failed { what: 'flights', reason, airport,
//       options }: the page says the search failed and offers Try again (and the other airport), never "found none";
//     - else a real empty answer → result.no_flights (the airports tried, the ones left), as NOAIR-2.
//   In both, the other airports are fact-checked first (rankAirports): cached fares from the traveler's origin
//   (Travelpayouts month data, free, as Discover uses) order them; one with no sign of service is dropped when a better
//   one has it. Unchecked (no token, an error), the AI's order stands. One log line says which outcome and why.

import { noFlightsFact } from '../src/curation/airport.js';
import { usableOffer } from '../src/curation/options.js';
import type { MonthFareSource } from './providers/travelpayouts.ts';
import type { FlightTrouble } from './providers/types.ts';
import type { Budget } from './cost.ts';
import type { FetchLike } from './http.ts';

/** At most this many other airports are checked (one cached-fare call each, side by side). */
export const AIRPORT_CHECK_MAX = 3;
export const AIRPORT_CHECK_TIMEOUT_MS = 6000;

export type AirportCheckDeps = { nearby?: MonthFareSource | null; budget: Budget; fetch: FetchLike; now: number; data: { places: any; airports: any } };

/** The traveler's origin code for cached fares (a metro code when the city has one), or ''. */
function originCode(brief: any, places: any): string {
  const c = brief && brief.origin && brief.origin.value && places && places.cities ? places.cities[brief.origin.value] : null;
  return c ? String(c.search_code || c.airport || '') : '';
}

/**
 * The other airports, fact-checked: each with the count of cached fares from the origin for the trip's months
 * (fares: n, or -1 when it couldn't be checked). Ordered by that count (the AI's order breaks ties). The check only
 * orders: it never hides an airport (Kamal, 2026-12-07: no hard rules; a cache with 0 fares is no proof of no flights,
 * live: Zaragoza's BCN and MAD both showed 0 and the traveler was never asked). Never throws; at most AIRPORT_CHECK_MAX free calls.
 */
export async function rankAirports(options: any[], brief: any, deps: AirportCheckDeps): Promise<{ options: any[]; checked: boolean; line: string }> {
  const list = (Array.isArray(options) ? options : []).slice(0, AIRPORT_CHECK_MAX);
  const origin = originCode(brief, deps.data.places);
  const start = brief && brief.dates && typeof brief.dates.start === 'string' ? brief.dates.start : '';
  const end = brief && brief.dates && typeof brief.dates.end === 'string' ? brief.dates.end : start;
  if (!list.length || !deps.nearby || !origin || !/^\d{4}-\d{2}/.test(start)) return { options: list, checked: false, line: 'unchecked' };
  const counts = await Promise.all(list.map(async (o) => {
    try {
      const items = await deps.nearby!.monthFares({ origin, destination: o.airport, departMonth: start.slice(0, 7), returnMonth: (end || start).slice(0, 7) },
        { budget: deps.budget, fetch: deps.fetch, timeoutMs: AIRPORT_CHECK_TIMEOUT_MS, now: deps.now, data: { ...deps.data, offers: null } });
      return Array.isArray(items) ? items.length : -1;
    } catch { return -1; }
  }));
  const line = list.map((o, i) => `${o.airport}=${counts[i] < 0 ? '?' : counts[i]}`).join(' ');
  if (counts.every((n) => n < 0)) return { options: list, checked: false, line: `${line} (unchecked)` };
  const ranked = list.map((o, i) => ({ o: { ...o, fares: counts[i] }, n: counts[i], i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.o);
  return { options: ranked, checked: true, line };
}

export type SettleDeps = AirportCheckDeps & { runId: string; trouble: FlightTrouble[]; flightSource: string; liveSource: string };

/** The run's outcome when no plan and no usable flight came back (see the top of this file). Mutates result. */
export async function settleNoFlights(result: any, brief: any, deps: SettleDeps): Promise<void> {
  if (result.plans.length || (result.flights as any[]).some(usableOffer)) return;
  if (result.search_failed && result.search_failed.what !== 'flights') return;
  const nf = noFlightsFact(brief, deps.data.places, deps.data.airports);
  const failed = Boolean(result.search_failed) || deps.trouble.length > 0;
  if (!nf) {
    if (failed && !result.search_failed) result.search_failed = { what: 'flights', source: deps.liveSource, reason: reasonOf(deps.trouble) };
    if (failed) console.log(`[run ${deps.runId}] flight search failed (not "no flights"): ${troubleWords(deps.trouble)}`);
    return;
  }
  const r = await rankAirports(nf.options, brief, deps);
  const here = nf.tried[nf.tried.length - 1];
  if (failed) {
    // A timeout or an error is never "found none": the search failed; Try again, or the other airport.
    result.search_failed = { ...(result.search_failed || { what: 'flights', source: deps.liveSource }), reason: reasonOf(deps.trouble), airport: here, options: r.options };
    console.log(`[run ${deps.runId}] flight search failed (not "no flights"): airport=${here.airport} ${troubleWords(deps.trouble)} offered=${r.options.map((o) => o.airport).join(',') || '-'} check=${r.line}`);
    return;
  }
  result.no_flights = { ...nf, options: r.options, ...(r.checked ? { checked: true } : {}) };
  console.log(`[run ${deps.runId}] no usable flights: tried=${nf.tried.map((x: any) => x.airport).join(',')} offered=${r.options.map((o: any) => o.airport).join(',') || '-'} flights=${(result.flights as any[]).length} check=${r.line}`);
}

const reasonOf = (t: FlightTrouble[]) => (t.some((x) => x.kind === 'timeout') ? 'timeout' : 'error');
const troubleWords = (t: FlightTrouble[]) => (t.length ? t.map((x) => `${x.where}: ${x.kind}`).join('; ') : 'source failed');
