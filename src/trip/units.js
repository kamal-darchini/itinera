// ============================================================================
// TRIP MODEL, phase 2: bookable units and the composer (docs/specs/trip-model.md §4, decision 122).
//
//   planUnits(trip, { windows })        → { units, lines }   what a Trip books: fares, hotel stays, ground lines
//   onPipeline(plan)                    → boolean            the shapes the pipeline runs today (P2: 1 city)
//   stayWindowsFor(stay, flights, ...)  → StayWindow[]       a hotel unit's dates, from its inbound fare's offers
//   composePlans(plan, input)           → today's result     one option per unit, paired into plans
//   toPlanResult(result, trip, plan?)   → { trip, units, plans: [{ choice: {unitId: optionId}, total, parts }] }
//
// All pure: no call, no clock. The search itself (fares, hotel windows, the scheduler) is lib/trip-search.ts.
//
// P2 runs one shape on the pipeline: a round trip to one place (one round-trip fare + one hotel stay), the
// resort, gateway and no-airport trips included. Its composer is today's 1-city one (runCuration: the checks, the
// soft wishes set aside, the plan picks, the closest plans and the "Try this" rows), so N = 1 gives exactly today's
// plans. The chain composer (a beam over N stays, §4 step 4) comes with 2 cities in P3.
// ============================================================================

import { staysOf, movesOf } from './model.js';
import { normalizeFlight, stayWindow } from '../curation/normalize.js';
import { runCuration } from '../curation/engine.js';

/**
 * §4 step 1. Flight units first: a closed trip whose only flights are the way out and the way home, to and from the
 * same place, gets one round-trip fare (today's 1-city search); every other flight Move gets a one-way fare (today's 2-city search).
 * Then one hotel unit per Stay booked by search, after the fare unit that lands it (null after a ground Move or at
 * the start: its dates come from the trip). Train, drive, ferry, ground and own Moves are lines, never searched.
 * `windows`: the stay windows a hotel unit may search when the trip has 1–2 stays (today's
 * ITINERA_STAY_WINDOWS_PER_SEARCH); with more stays, 1 each (the 400-hotel rule).
 */
export function planUnits(trip, opts = {}) {
  const segs = trip && Array.isArray(trip.segments) ? trip.segments : [];
  const moves = movesOf(trip);
  const flights = moves.filter((m) => m.mode === 'flight');
  const closed = !!(trip && trip.start && trip.end && trip.end.place === trip.start.place);
  const units = [];
  const byMove = new Map();
  const fare = (id, kind, ms) => {
    const u = { id, kind: 'fare', fare: kind, moves: ms.map((m) => m.id), from: ms[0].airports.from, to: ms[0].airports.to };
    units.push(u);
    for (const m of ms) byMove.set(m.id, u.id);
  };
  // A round-trip fare flies home from where it landed (one place); out of one city and home from another is two one-ways.
  const round = closed && flights.length === 2 && flights[0] === moves[0] && flights[1] === moves[moves.length - 1] && flights[0].to.place === flights[1].from.place;
  if (round) fare('f1', 'round', flights);
  else flights.forEach((m, i) => fare(`f${i + 1}`, 'one-way', [m]));
  const stays = staysOf(trip);
  const perStay = stays.length <= 2 ? Math.max(1, Number.isInteger(opts.windows) ? opts.windows : 2) : 1;
  let n = 0;
  segs.forEach((s, i) => {
    if (s.kind !== 'stay' || s.book === 'own') return;
    const inbound = i > 0 && segs[i - 1].kind === 'move' ? segs[i - 1] : null;
    units.push({ id: `s${++n}`, kind: 'stay', stay: s.id, place: s.place, nights: s.nights, after: inbound ? byMove.get(inbound.id) || null : null, windows: perStay });
  });
  const lines = moves.filter((m) => m.mode !== 'flight').map((m) => ({ move: m.id, mode: m.mode, from: m.from.place, to: m.to.place, ...(m.ground ? { ground: m.ground } : {}) }));
  return { units, lines };
}

/** P2: the pipeline runs a round trip to one place (one round-trip fare + one hotel stay after it, nothing else). */
export function onPipeline(plan) {
  const u = plan && Array.isArray(plan.units) ? plan.units : [];
  return u.length === 2 && plan.lines.length === 0
    && u[0].kind === 'fare' && u[0].fare === 'round'
    && u[1].kind === 'stay' && u[1].after === u[0].id;
}

/**
 * A hotel unit's stay windows: from the day its inbound fare's offers land to the day the way home leaves (spec §4
 * AC32). Offers landing on the same days share a window; the most common windows first, ties by date, at most
 * `max` (the unit's windows). An offer that can't be placed on a clock is skipped (the checks drop it anyway).
 */
export function stayWindowsFor(flights, brief, config, airports, max) {
  const counts = new Map();
  for (const raw of flights) {
    try {
      const w = stayWindow(normalizeFlight(raw, brief, config, airports), brief);
      if (w.nights < 1) continue;
      const c = counts.get(w.key) || { w, n: 0 };
      c.n += 1;
      counts.set(w.key, c);
    } catch { /* dropped by the checks */ }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, max).map((c) => c.w);
}

/**
 * §4 step 4, one option per unit. P2's shape (a round-trip fare and one stay) is today's 1-city composer: the plans
 * pair each good fare with the good stays of its own window. `input`: what runCuration takes, with the fare unit's
 * offers as `flights` and the hotel unit's stays per window as `stayUnit: Map<windowKey, raw[]>`.
 */
export function composePlans(plan, input) {
  if (!onPipeline(plan)) throw new Error('trip pipeline: only a round trip to one place is composed in phase 2');
  const { stayUnit, ...rest } = input;
  return runCuration({ ...rest, stays: [], searchStays: (w) => (stayUnit && stayUnit.get(w.key)) || [] });
}

/**
 * Today's 1-city result in the unit view (§4 step 5): each plan is the option it takes from each unit, keyed by unit
 * id (today's flight_id / hotel_id map to f1 / s1), its total and its parts. Saved trips keep their stored result;
 * this view is derived from it, never stored. null for a result that isn't one round-trip fare + one stay (2 cities:
 * P3).
 */
export function toPlanResult(result, trip, plan = null) {
  const p = plan || planUnits(trip);
  if (!onPipeline(p) || !result || !Array.isArray(result.plans)) return null;
  const [f, s] = p.units;
  return {
    trip, units: p.units,
    plans: result.plans.filter((x) => x && x.flight && x.stay).map((x) => ({
      choice: { [f.id]: x.flight.id, [s.id]: x.stay.id },
      total: x.total,
      parts: [{ unit: f.id, total: x.flight.total }, { unit: s.id, total: x.stay.total }],
    })),
  };
}
