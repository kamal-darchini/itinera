// ============================================================================
// TRIP MODEL, phase 3: a plan as segment blocks, for the one presenter (docs/specs/trip-model.md §4 step 5,
// decision 122). Pure: no DOM, no call.
//
//   planBlocks(plan, brief, places) → Block[] | null     the plan's parts in trip order
//   blockIds(blocks)                → { target: id }     the trip bar's targets → the page's element ids
//
// Block = { kind: 'flight', unit, fare: 'round'|'one-way', key?, index, id, target, offer }   a fare unit's choice
//       | { kind: 'stay', unit, index, place, id, target, offer }                           a hotel unit's choice
//       | { kind: 'ground', move, mode, from, to }                                          a hop by land, not booked
//       | { kind: 'own', index, place, id }                                                 their own place (P5): no hotel
// A round-trip fare is one block covering the way out and home (today's 1-city Flight card); each one-way fare is its
// own block (today's 2-city leg cards). The ids and targets are today's (pFlight / pStay on 1 city, pLeg-<key> /
// pStay-<i> on 2), so N = 1 and N = 2 draw exactly as before. null when the trip isn't one of the pipeline's shapes
// (the page then draws the old way).
// ============================================================================

import { toTrip } from './model.js';
import { planUnits, pipelineShape, chainOf } from './units.js';

/** The plan's parts in trip order (see above), or null. */
export function planBlocks(plan, brief, places) {
  if (!plan || !brief) return null;
  const trip = toTrip(brief, places);
  const units = planUnits(trip);
  const shape = pipelineShape(units) === 'one' ? 'one' : pipelineShape(planUnits(trip, { oneWay: true }));
  if (shape === 'one') {
    if (!plan.flight || !plan.stay) return null;
    const [f, s] = units.units;
    return [
      { kind: 'flight', unit: f.id, fare: 'round', index: 0, id: 'pFlight', target: 'flight', offer: plan.flight },
      { kind: 'stay', unit: s.id, index: 0, place: s.place, id: 'pStay', target: 'stay', offer: plan.stay },
    ];
  }
  if (shape !== 'chain') return null;
  const p = planUnits(trip, { oneWay: true });
  const chain = chainOf(p, trip);
  if (!chain) return null;
  const fares = p.units.filter((u) => u.kind === 'fare');
  const stays = p.units.filter((u) => u.kind === 'stay');
  if (!Array.isArray(plan.flights) || plan.flights.length !== fares.length || !Array.isArray(plan.stays) || plan.stays.length !== stays.length) return null;
  const out = [];
  let own = 0;
  for (const seg of trip.segments) {
    if (seg.kind === 'move') {
      const fi = fares.findIndex((u) => u.moves.includes(seg.id));
      if (fi < 0) { out.push({ kind: 'ground', move: seg.id, mode: seg.mode, from: seg.from.place, to: seg.to.place }); continue; }
      const key = chain.legs[fi].key;
      out.push({ kind: 'flight', unit: fares[fi].id, fare: 'one-way', key, index: fi, id: `pLeg-${key}`, target: `leg:${key}`, offer: plan.flights[fi] });
    } else {
      const si = stays.findIndex((u) => u.stay === seg.id);
      // Trip model P5: a stop at their own place is a block with nothing to book (no target: the bar shows it plain).
      if (si < 0) { out.push({ kind: 'own', index: own, place: seg.place, id: `pOwn-${own}` }); own += 1; continue; }
      out.push({ kind: 'stay', unit: stays[si].id, index: si, place: seg.place, id: `pStay-${si}`, target: `stay:${si}`, offer: plan.stays[si] });
    }
  }
  return out;
}

/** The trip bar's targets → element ids, from the blocks (a ground hop has no target: it isn't a place on the page). */
export function blockIds(blocks) {
  return Object.fromEntries((blocks || []).filter((b) => b.target).map((b) => [b.target, b.id]));
}
