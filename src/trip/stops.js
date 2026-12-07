// ============================================================================
// TRIP MODEL P5 (decision 122): a brief's stops and ends, read the same way everywhere (search, composer, page).
// Pure: no DOM, no call. Types and shapes only; nothing here interprets the traveler's words.
//
//   tripStopsOf(brief)  → [{ value, nights }]   its cities (2–4), else its one destination with all the nights
//   ownStaysOf(brief)   → Set<cityKey>          the stops at their own place (no hotel searched)
//   flyFromOf(brief)    → cityKey | null        where the flights start (null: stay-only, trip_start 'none')
//   tripEndOf(brief)    → cityKey | null        where it flies back to (the origin, another city, or null: one-way)
//   stopDates(brief)    → { start, change?, changes, end } | null   the day it starts, each change day, the end
// ============================================================================

import { addDays } from '../curation/time.js';

/** The stops of a brief in order: its cities (2+), else its one destination with all the nights. */
export function tripStopsOf(brief) {
  if (Array.isArray(brief.cities) && brief.cities.length >= 2) return brief.cities.map((c) => ({ value: c.value, nights: c.nights }));
  const d = brief.destination && brief.destination.value;
  return d ? [{ value: d, nights: brief.dates && Number.isInteger(brief.dates.nights) ? brief.dates.nights : null }] : [];
}

/** The places they have their own place in (no hotel searched there). */
export const ownStaysOf = (brief) => new Set(Array.isArray(brief && brief.own_stays) ? brief.own_stays : []);

/** Where the trip starts: the origin, or nowhere (stay-only: trip_start 'none', no flight out or home). */
export const flyFromOf = (brief) => (brief && brief.trip_start !== 'none' && brief.origin && brief.origin.value) || null;

/** Where the trip ends: the origin (a round trip, the default), another place (open-jaw), or nowhere (one-way). */
export function tripEndOf(brief) {
  const o = flyFromOf(brief);
  const e = brief && brief.trip_end;
  if (!o || e === 'none') return null;
  return typeof e === 'string' && e && e !== 'same' ? e : o;
}

/**
 * The trip's dates in order: out on the start date, a change day between each two stops (changes; `change` is the
 * first, as 2-city code reads it), the end date. Any number of stops; one stop: no change day.
 */
export function stopDates(brief) {
  if (!brief || !brief.dates || !brief.dates.start) return null;
  const stops = tripStopsOf(brief).map((c) => c.nights);
  if (!stops.length || stops.some((n) => !Number.isInteger(n))) return null;
  const changes = [];
  let at = brief.dates.start;
  for (const n of stops.slice(0, -1)) { at = addDays(at, n); changes.push(at); }
  const end = brief.dates.end || addDays(brief.dates.start, stops.reduce((a, n) => a + n, 0));
  return { start: brief.dates.start, ...(changes.length ? { change: changes[0] } : {}), changes, end };
}
