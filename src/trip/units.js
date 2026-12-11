// ============================================================================
// TRIP MODEL, phase 2: bookable units and the composer (docs/specs/trip-model.md §4, decision 122).
//
//   planUnits(trip, { windows })        → { units, lines }   what a Trip books: fares, hotel stays, ground lines
//   onPipeline(plan)                    → boolean            P2's shape: a round trip to one place
//   pipelineShape(plan)                 → 'one'|'two'|null   the shapes the pipeline runs (P3: 1 or 2 cities)
//   chainOf(plan, trip)                 → { legs, stays }    a 2-city plan's fares and stays in trip order, dated
//   stayWindowsFor(stay, flights, ...)  → StayWindow[]       a hotel unit's dates, from its inbound fare's offers
//   beamCompose(steps, width?)          → best | null        §4 step 4: one option per step, a beam over the chain
//   composePlans(plan, input)           → today's result     one option per unit, paired into plans
//   toPlanResult(result, trip, plan?)   → { trip, units, plans: [{ choice: {unitId: optionId}, total, parts }] }
//
// All pure: no call, no clock. The search itself (fares, hotel windows, the scheduler) is lib/trip-search.ts.
//
// P2 runs one shape on the pipeline: a round trip to one place (one round-trip fare + one hotel stay), the
// resort, gateway and no-airport trips included. Its composer is today's 1-city one (runCuration: the checks, the
// soft wishes set aside, the plan picks, the closest plans and the "Try this" rows), so N = 1 gives exactly today's
// plans. P3 adds 2 cities (one-way fares; by flight, by land or self-arranged between): the checks, alternatives and
// closest plans are today's per-part ones (runMultiCuration), and Lowest price comes from the chain composer, a beam
// over the stays (beamCompose), which gives today's pick on today's shortlists.
// ============================================================================

import { staysOf, movesOf } from './model.js';
import { normalizeFlight, stayWindow } from '../curation/normalize.js';
import { runCuration } from '../curation/engine.js';
import { runMultiCuration } from '../trip/compose.js';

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
  const round = !opts.oneWay && closed && flights.length === 2 && flights[0] === moves[0] && flights[1] === moves[moves.length - 1] && flights[0].to.place === flights[1].from.place;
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
 * Roadmap #7: a round trip to one place with no hotel to search (their own place): one round-trip fare and nothing
 * else. It runs as a chain of one leg (key 'round'), priced as one round-trip fare, never as two one-ways.
 */
export function roundOnly(plan) {
  const u = plan && Array.isArray(plan.units) ? plan.units : [];
  return u.length === 1 && plan.lines.length === 0 && u[0].kind === 'fare' && u[0].fare === 'round' && u[0].moves.length === 2;
}

/**
 * The units the pipeline runs any trip on: a round trip to one place keeps its round-trip fare (with or without a
 * hotel, roadmap #7); every other trip is on one-way fares.
 */
export function tripUnits(trip, opts = {}) {
  const round = planUnits(trip, opts);
  return onPipeline(round) || roundOnly(round) ? round : planUnits(trip, { ...opts, oneWay: true });
}

/**
 * The shapes the pipeline runs. 'one' = a round trip to one place (one round-trip fare + one hotel stay). 'chain' =
 * any other trip on one-way fares (trip model P5): up to 4 stops, each searched or their own place; flown out or not,
 * home or not, by land between; every stay unit after the fare unit that lands it or none (its dates come from the
 * trip). null for a trip with a way between stops not answered yet (that is a question), or no unit at all.
 */
export function pipelineShape(plan) {
  if (onPipeline(plan)) return 'one';
  const u = plan && Array.isArray(plan.units) ? plan.units : [];
  const fares = u.filter((x) => x.kind === 'fare');
  // Roadmap #7: a flight-only round trip (their own place, no hotel) is a chain of one round-trip fare.
  if (roundOnly(plan)) return 'chain';
  if (!u.length || fares.some((f) => f.fare !== 'one-way' || f.moves.length !== 1)) return null;
  if (plan.lines.some((l) => l.mode === 'ask')) return null;
  return 'chain';
}

/**
 * A trip in order, as the search and the composer read it: the fare units as legs (key out / between / between3… /
 * home, from and to places, the day it flies) and the searched stays (the leg that lands it, or null after a hop by
 * land or at the start of a stay-only trip, with its fixed check-in day; the day it ends). null when the plan isn't a
 * chain or a date is unknown.
 */
export function chainOf(plan, trip) {
  if (pipelineShape(plan) !== 'chain') return null;
  const moves = movesOf(trip);
  const segs = trip.segments;
  const stays = staysOf(trip);
  const fares = plan.units.filter((x) => x.kind === 'fare');
  const legs = fares.map((f) => {
    const i = moves.findIndex((m) => m.id === f.moves[0]);
    if (f.fare === 'round') {
      // Roadmap #7: one round-trip fare, out on the first day and home on the last (searched as the trip's round trip).
      const back = moves.find((m) => m.id === f.moves[1]);
      return { key: 'round', from: moves[i].from.place, to: moves[i].to.place, date: moves[i].date, return_date: back ? back.date : '', unit: f.id, round: true };
    }
    const m = moves[i];
    const at = segs.indexOf(m);
    const into = segs[at + 1] && segs[at + 1].kind === 'stay' ? stays.indexOf(segs[at + 1]) : -1;
    const key = i === 0 && trip.start ? 'out' : into < 0 ? 'home' : into === 1 ? 'between' : `between${into}`;
    // NOAIR per stop (P5): a stop flown to another airport (its gateway) is searched there, both ways.
    const gate = (s) => (s && s.kind === 'stay' ? s.airport || (s.gateway && s.gateway.airport) || '' : '');
    const fa = gate(segs[at - 1]);
    const ta = gate(segs[at + 1]);
    return { key, from: m.from.place, to: m.to.place, date: m.date, unit: f.id, ...(fa ? { from_airport: fa } : {}), ...(ta ? { to_airport: ta } : {}) };
  });
  const tripEnd = trip.dates && trip.dates.end;
  const out = plan.units.filter((x) => x.kind === 'stay').map((u) => {
    const at = segs.findIndex((s) => s.id === u.stay);
    const before = segs[at - 1];
    const after = segs[at + 1];
    const leg = u.after ? fares.findIndex((f) => f.id === u.after) : null;
    const checkIn = before ? before.date : trip.dates && trip.dates.start;
    return { unit: u.id, city: u.place, leg, checkOut: after ? after.date : tripEnd, ...(leg === null ? { fixedIn: checkIn } : {}) };
  });
  const dated = [...legs.map((l) => l.date), ...legs.filter((l) => l.round).map((l) => l.return_date), ...out.map((s) => s.checkOut)].every(Boolean) && out.every((s) => s.leg !== null || s.fixedIn);
  return dated ? { legs, stays: out } : null;
}

/** §4 step 4: at most this many partial plans kept (each flight leg's shortlist of 10 is today's, in multi.js). */
export const BEAM_WIDTH = 50;

/**
 * §4 step 4, the chain composer: Lowest price as a beam over the chain. `steps`: one list of options per step in trip
 * order ({ total, ... }: a stay with the flight that lands it, or a flight on its own). Every kept partial plan takes
 * each option of the next step and the cheapest `width` are kept (a stable sort: at the same total, the earlier
 * partial and the earlier option first, as today's "first of a tie"). The work grows linearly with the number of stays.
 * Each stay's check-in comes from its own option's flight, so today's steps don't constrain each other; a step that
 * did (an overnight hop moving the next check-in) would filter its options by the partial's last check-out here.
 * → { picks: one option per step, total } | null when a step has no option.
 */
export function beamCompose(steps, width = BEAM_WIDTH) {
  let partials = [{ picks: [], total: 0 }];
  for (const step of steps) {
    if (!step.length) return null;
    const next = [];
    for (const p of partials) for (const o of step) next.push({ picks: [...p.picks, o], total: p.total + o.total });
    partials = next.sort((a, b) => a.total - b.total).slice(0, width);
  }
  return partials[0] || null;
}

/**
 * §4 step 4, one option per unit. P2's shape (a round-trip fare and one stay) is today's 1-city composer: the plans
 * pair each good fare with the good stays of its own window. `input`: what runCuration takes, with the fare unit's
 * offers as `flights` and the hotel unit's stays per window as `stayUnit: Map<windowKey, raw[]>`.
 * P3's shape (2 stays) is today's per-part judging, alternatives and closest plans (runMultiCuration, `input` is what
 * it takes), with Lowest price from the beam.
 */
export function composePlans(plan, input) {
  const shape = pipelineShape(plan);
  if (shape === 'chain') return runMultiCuration({ ...input, compose: (steps) => beamCompose(steps) });
  if (shape !== 'one') throw new Error('trip pipeline: this shape is not composed (a way between stops not answered, or nothing to book)');
  const { stayUnit, ...rest } = input;
  return runCuration({ ...rest, stays: [], searchStays: (w) => (stayUnit && stayUnit.get(w.key)) || [] });
}

/**
 * A result in the unit view (§4 step 5): each plan is the option it takes from each unit, keyed by unit id (today's
 * flight_id / hotel_id map to f1 / s1; on 2 cities the plan's flights in order to the fare units, its stays to s1,
 * s2), its total and its parts. Saved trips keep their stored result; this view is derived from it, never stored.
 * null for a result that isn't one of the pipeline's shapes.
 * @param {any} result
 * @param {any} trip
 * @param {any} [plan]
 */
export function toPlanResult(result, trip, plan = null) {
  const p = plan || tripUnits(trip);
  const shape = pipelineShape(p);
  if (!shape || !result || !Array.isArray(result.plans)) return null;
  if (shape === 'chain') {
    const fares = p.units.filter((u) => u.kind === 'fare');
    const stays = p.units.filter((u) => u.kind === 'stay');
    const whole = (x) => x && Array.isArray(x.flights) && x.flights.length === fares.length && Array.isArray(x.stays) && x.stays.length === stays.length;
    return {
      trip, units: p.units,
      plans: result.plans.filter(whole).map((x) => ({
        choice: Object.fromEntries([...fares.map((u, i) => [u.id, x.flights[i].id]), ...stays.map((u, i) => [u.id, x.stays[i].id])]),
        total: x.total,
        parts: [...fares.map((u, i) => ({ unit: u.id, total: x.flights[i].total })), ...stays.map((u, i) => ({ unit: u.id, total: x.stays[i].total }))],
      })),
    };
  }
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
