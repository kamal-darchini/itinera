// Decision #86 (Kamal): when a repeat search loses a flight the last search of the same brief
// offered, re-check that exact itinerary by its Ignav id (POST /api/fares/booking-links).
//
//   - Which: the last run's record (lib/sticky.ts) per flight part ('trip', or a 2-city leg):
//     its Recommended first, then its plans' flights, then its flight choices; only those with
//     an Ignav id that this search's flights don't include (matched by airline and times,
//     rank.js flightKey, as stickiness matches them).
//   - Cost (#64, #85): 1 Ignav call per missing flight, at most RECHECK_MAX (2) per search
//     ($0.002 each after the free 1,000), each through the cost guard (200/day cap, kill switch).
//     0 calls when nothing is missing, on sample data, or with no Ignav key.
//   - Back: a priced itinerary is mapped like a search result (`rechecked: true`) and added to
//     that part's raw flights before the stays and the checks, so it is judged, chosen, compared
//     and recommended like any other flight. Not back (no itinerary, no price, an error, the cap):
//     the "didn't come back" line stays, with the airline's own link when the answer had one.
//   - Logged as one `flight_recheck` run step (calls, what came back); the calls count in the
//     run cost through the run's metered budget.
// Never throws: a re-check only ever adds a flight.

import { normalizeFlight } from '../src/curation/normalize.js';
import { flightKey } from '../src/curation/rank.js';
import { BudgetRefused } from './providers/types.ts';
import type { FlightRecheck, SourceContext, RawFlight, FlightLeg, Brief } from './providers/types.ts';
import type { PriorPicks } from './sticky.ts';
import type { RunStep } from './store/types.ts';

/** Most re-checks per search (decision #86: "1 call per missing flight, at most 2 per search"). */
export const RECHECK_MAX = 2;

/** One flight part of this search: its key in the picks record, its raw flights, and (2 cities) its leg. */
export type RecheckPart = { part: string; raws: RawFlight[]; leg?: FlightLeg };
export type RecheckCandidate = { index: number; part: string; key: string; ignav: string; line: string; leg?: FlightLeg; tier: 'recommended' | 'plan' | 'choice' };
export type RecheckOutcome = { added: RawFlight[][]; links: Record<string, string>; calls: number };

const safeKey = (raw: RawFlight, brief: Brief, config: any, airports: any): string | null => {
  try { return flightKey(normalizeFlight(raw, brief, config, airports)); } catch { return null; }
};

/**
 * The flights to re-check, best first: every part's last Recommended, then the plans' flights,
 * then the flight choices; missing from this search, with an Ignav id; at most RECHECK_MAX.
 */
export function recheckCandidates(parts: RecheckPart[], prior: PriorPicks, brief: Brief, config: any, airports: any): RecheckCandidate[] {
  if (!prior || !prior.record || !prior.record.flights) return [];
  const here = parts.map((p) => new Set(p.raws.map((r) => safeKey(r, brief, config, airports)).filter(Boolean)));
  const out: RecheckCandidate[] = [];
  const tiers: [RecheckCandidate['tier'], (rec: any) => any[]][] = [
    ['recommended', (rec) => (rec.offered || []).filter((o: any) => o && o.key === rec.rec)],
    ['plan', (rec) => (rec.offered || []).filter((o: any) => o && o.key !== rec.rec)],
    ['choice', (rec) => rec.choices || []],
  ];
  for (const [tier, of] of tiers) {
    parts.forEach((p, index) => {
      const rec = prior.record.flights[p.part];
      if (!rec) return;
      for (const o of of(rec)) {
        if (!o || typeof o.key !== 'string' || typeof o.ignav !== 'string' || !o.ignav) continue;
        if (here[index].has(o.key) || out.some((c) => c.index === index && c.key === o.key)) continue;
        out.push({ index, part: p.part, key: o.key, ignav: o.ignav, line: typeof o.line === 'string' ? o.line : '', ...(p.leg ? { leg: p.leg } : {}), tier });
      }
    });
  }
  return out.slice(0, RECHECK_MAX);
}

/**
 * SPEED-1: whether the re-check could add a flight to this one part, known from that part alone
 * (a part's candidates depend only on its own flights and the earlier record; the cap across parts
 * only ever drops some). false → the part's flights are final as they landed, so a 2-city search
 * can start that city's hotels without waiting for the other legs. Never throws.
 */
export function recheckMayAdd(part: RecheckPart, prior: PriorPicks, brief: Brief, d: { recheck?: FlightRecheck | null; sample: boolean; config: any; airports: any }): boolean {
  if (!prior || !d.recheck || d.sample) return false;
  try { return recheckCandidates([part], prior, brief, d.config, d.airports).length > 0; } catch { return false; }
}

/**
 * Re-check the missing flights (in parallel, ≤ RECHECK_MAX calls) and say what came back.
 * `added[i]`: raw flights to add to parts[i]; `links`: the airline link per flight key for a
 * flight that didn't come back; `calls`: Ignav calls made.
 */
export async function recheckMissing(brief: Brief, parts: RecheckPart[], prior: PriorPicks,
  d: { recheck?: FlightRecheck | null; sample: boolean; ctx: SourceContext; config: any; airports: any; now: () => number; log: (s: Omit<RunStep, 'at'>) => Promise<void>; runId?: string }): Promise<RecheckOutcome> {
  const none: RecheckOutcome = { added: parts.map(() => []), links: {}, calls: 0 };
  if (!prior || !d.recheck || d.sample) return none;
  let todo: RecheckCandidate[];
  try { todo = recheckCandidates(parts, prior, brief, d.config, d.airports); } catch { return none; }
  if (!todo.length) return none;
  const source = d.recheck;
  const t0 = d.now();
  const results = await Promise.all(todo.map(async (c) => {
    try {
      const r = await source.recheck(brief, c.ignav, d.ctx, c.leg);
      return { c, called: r.why !== 'bad_id', paused: false, ...r };
    } catch (e: any) {
      if (e instanceof BudgetRefused) return { c, called: false, paused: true, flight: null, link: null, why: `paused: ${e.reason}` };
      return { c, called: true, paused: false, flight: null, link: null, why: `error: ${String(e?.message || e).slice(0, 80)}` };
    }
  }));
  const out: RecheckOutcome = { added: parts.map(() => []), links: {}, calls: results.filter((r) => r.called).length };
  const seen = parts.map((p) => new Set(p.raws.map((r) => safeKey(r, brief, d.config, d.airports)).filter(Boolean)));
  const rows: any[] = [];
  for (const r of results) {
    let outcome = r.why;
    if (r.flight) {
      const key = safeKey(r.flight, brief, d.config, d.airports);
      // A flight this search lists after all (or the other re-check's twin) is not added twice.
      if (key && !seen[r.c.index].has(key)) {
        seen[r.c.index].add(key);
        out.added[r.c.index].push(r.flight);
      } else outcome = key ? 'already_listed' : 'other_shape';
    }
    if (!out.added[r.c.index].includes(r.flight) && r.link) out.links[r.c.key] = r.link;
    rows.push({ part: r.c.part, tier: r.c.tier, line: r.c.line.slice(0, 80), outcome,
      ...(r.flight && out.added[r.c.index].includes(r.flight) ? { fare_per_traveler: r.flight.fare ? r.flight.fare.adult : null } : {}),
      ...(out.links[r.c.key] ? { airline_link: true } : {}) });
  }
  const back = out.added.reduce((n, l) => n + l.length, 0);
  const allPaused = results.every((r) => r.paused);
  const allErrored = results.every((r) => !r.paused && String(r.why).startsWith('error'));
  const note = allPaused ? `${source.name} ${results[0].why}; ${todo.length === 1 ? 'the missing flight keeps' : 'the missing flights keep'} the "didn't come back" line.`
    : `${back} of ${todo.length} missing flight${todo.length === 1 ? '' : 's'} back after a re-check by id.`;
  if (d.runId) console.log(`[run ${d.runId}] flight re-check: ${note} calls=${out.calls}`);
  try {
    await d.log({ step: 'flight_recheck', status: allPaused ? 'skipped' : allErrored ? 'failed' : 'done', ms: d.now() - t0, source: source.name,
      calls: out.calls, looked: todo.length, passed: back, note, details: { flights: rows } });
  } catch (e: any) {
    console.warn(`flight re-check step not logged: ${e?.message || e}`);
  }
  return out;
}

/** The earlier picks with the re-check's airline links, for applySticky (lib/sticky.ts stickOn). */
export function withRecheckLinks(prior: PriorPicks, links: Record<string, string>): PriorPicks {
  return prior && Object.keys(links).length ? { ...prior, links: { ...(prior.links || {}), ...links } } : prior;
}
