// B5 fare truth (decision #127, docs/specs/public-release.md). Kamal's SEA→SIN business fare showed $7,648 for 2;
// the airline charged about $8K a person. Ignav's search price can be "unverified"; its booking-links answer says
// what the seller confirms. So, after the flight search and before the plans are composed, the fares of the flights
// the page leads with (the Flights step's own picks: Recommended, Cheapest, Fastest…) are checked by id:
//
//   - verified, same price      → confirmed (the "Not confirmed" flag goes; the price shows as live, checked now)
//   - verified, another price   → the seller's price replaces the fare (the plans are composed, so re-ranked, on it)
//   - unverified, or no price   → marked "Not confirmed by the airline"; the ranking AIs see the flag (#57)
//   - an error, a timeout, a cap → left as the search gave it; one failed check never fails the run
//
// Cost (#64, #127, about $0.01 a search): at most ITINERA_FARE_CHECKS (3) Ignav calls a search, in parallel, each
// through the cost guard (cap, kill switch) and the run's meter; 0 on sample data or with no Ignav key. They run
// while the hotels are searched, so they add time only when they are slower than the hotels.
// Logged per search: `fares checked=N verified=N changed=N unverified=N`.

import { ignavIdOf } from '../src/curation/sticky.js';
import { goLink, IGNAV_ID_RE, type BookingPick } from './providers/ignav.ts';
import { BudgetRefused } from './providers/types.ts';
import type { SourceContext, RawFlight, Brief } from './providers/types.ts';
import type { RunStep } from './store/types.ts';

/** A booking-links lookup by Ignav id (the call /api/go makes on a Book click). */
export interface FareChecker {
  name: string;
  check(ignavId: string, ctx: SourceContext): Promise<BookingPick>;
}

export type FareVerdict = 'verified' | 'changed' | 'unverified' | 'failed';
export type FareCheckOutcome = {
  checked: number; verified: number; changed: number; unverified: number; failed: number; ms: number;
  /** By Ignav id: what the check said (a failed one is left out, so its flight stays as searched). */
  picks: Record<string, BookingPick>;
};
const NONE: FareCheckOutcome = { checked: 0, verified: 0, changed: 0, unverified: 0, failed: 0, ms: 0, picks: {} };

/**
 * The Ignav ids to check: the picks each part leads with (lists of judged offers, best first), taken in turn across
 * the parts (a 2-city trip: each leg's first pick, then each leg's second…), no repeats, at most `max`.
 */
export function fareCheckIds(lists: any[][], max: number): string[] {
  const out: string[] = [];
  const longest = Math.max(0, ...lists.map((l) => (Array.isArray(l) ? l.length : 0)));
  for (let i = 0; i < longest && out.length < max; i++) {
    for (const l of lists) {
      const id = Array.isArray(l) && l[i] ? ignavIdOf(l[i]) : null;
      if (id && !out.includes(id) && out.length < max) out.push(id);
    }
  }
  return out;
}

const party = (brief: Brief) => brief.travelers.adults + brief.travelers.children.length;

/** One raw flight's verdict against a check (null: no check for it). */
export function verdictOf(raw: RawFlight, pick: BookingPick | undefined, brief: Brief): FareVerdict | null {
  if (!pick) return null;
  if (!pick.verified || pick.price === null) return 'unverified';
  // The seller's price is for another cabin than this fare: not a confirmation of it.
  if (pick.cabin && raw.cabin_class && pick.cabin !== raw.cabin_class) return 'unverified';
  const seen = raw.fare && Number.isFinite(raw.fare.adult) ? raw.fare.adult * party(brief) : NaN;
  return Math.round(pick.price) === Math.round(seen) ? 'verified' : 'changed';
}

/** A raw flight with its check applied (see the header). Flights without a check come back unchanged. */
export function applyFareCheck(raw: RawFlight, outcome: FareCheckOutcome, brief: Brief, checkedAt: string): RawFlight {
  const id = ignavIdOf(raw);
  const pick = id ? outcome.picks[id] : undefined;
  const v = verdictOf(raw, pick, brief);
  if (!v || v === 'failed') return raw;
  const { price_unconfirmed, ...rest } = raw as any;
  if (v === 'unverified') return { ...rest, price_unconfirmed: true, fare_check: 'unverified' };
  if (v === 'verified') return { ...rest, retrieved_at: checkedAt, fare_check: 'verified' };
  const n = party(brief);
  const perHead = Math.round((pick!.price! / n) * 100) / 100;
  return { ...rest, retrieved_at: checkedAt, fare: { ...raw.fare, adult: perHead, child: perHead }, item_url: goLink(id!, pick!.price!, n),
    fare_check: 'changed', fare_was: Math.round(raw.fare.adult * n) };
}

/** Counts by verdict, over the flights checked (one per id). */
function tally(ids: string[], picks: Record<string, BookingPick>, raws: RawFlight[], brief: Brief) {
  const c = { verified: 0, changed: 0, unverified: 0 };
  for (const id of ids) {
    const raw = raws.find((r) => ignavIdOf(r) === id);
    const v = raw ? verdictOf(raw, picks[id], brief) : picks[id] ? (picks[id].verified && picks[id].price !== null ? 'verified' : 'unverified') : null;
    if (v && v !== 'failed') c[v] += 1;
  }
  return c;
}

/**
 * Check the fares of `ids` in parallel (one capped Ignav call each). Never throws: a failed or refused check counts as
 * `failed` and its flight keeps what the search gave. `raws`: every raw flight searched, to count the verdicts.
 */
export async function checkFares(ids: string[], raws: RawFlight[], brief: Brief,
  d: { checker?: FareChecker | null; sample: boolean; ctx: SourceContext; now: () => number; log?: (s: Omit<RunStep, 'at'>) => Promise<void>; runId?: string; part?: string }): Promise<FareCheckOutcome> {
  const todo = ids.filter((id) => IGNAV_ID_RE.test(id));
  if (!d.checker || d.sample || !todo.length) return NONE;
  const t0 = d.now();
  const picks: Record<string, BookingPick> = {};
  let failed = 0;
  let paused = 0;
  await Promise.all(todo.map(async (id) => {
    try { picks[id] = await d.checker!.check(id, d.ctx); }
    catch (e: any) {
      failed += 1;
      if (e instanceof BudgetRefused) paused += 1;
      else console.warn(`[run ${d.runId || '-'}] fare check failed: ${String(e?.message || e).slice(0, 80)}`);
    }
  }));
  const c = tally(todo, picks, raws, brief);
  const out: FareCheckOutcome = { checked: todo.length - paused, ...c, failed, ms: d.now() - t0, picks };
  console.log(fareCheckLine(d.runId || '-', out, d.part));
  try {
    await d.log?.({ step: 'fare_check', status: paused === todo.length ? 'skipped' : failed === todo.length ? 'failed' : 'done', ms: out.ms, source: d.checker.name,
      calls: out.checked, looked: todo.length, passed: c.verified + c.changed, details: { verified: c.verified, changed: c.changed, unverified: c.unverified, failed, ...(d.part ? { part: d.part } : {}) } });
  } catch (e: any) {
    console.warn(`fare check step not logged: ${e?.message || e}`);
  }
  return out;
}

/** The log line per search (B5). checked = calls made (a check the cost guard refused isn't one). */
export function fareCheckLine(runId: string, o: FareCheckOutcome, part?: string): string {
  return `[run ${runId}] fares checked=${o.checked} verified=${o.verified} changed=${o.changed} unverified=${o.unverified}${o.failed ? ` failed=${o.failed}` : ''} ms=${o.ms}${part ? ` part=${part}` : ''}`;
}

/** The Ignav booking-links lookup as a fare checker. */
export const ignavFareChecker = (pick: (id: string, ctx: SourceContext) => Promise<BookingPick>): FareChecker => ({ name: 'Ignav', check: pick });
