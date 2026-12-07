// ============================================================================
// ROADMAP #27: SHIFT A NIGHT, KEEP THE FLIGHTS (2-city trips).
//
// The traveler moves one night between the two cities on the Plans page. The
// trip's start and end stay, so the flights out and home stay; only the day
// between the cities moves. What changes, and so what is searched again:
//   - the hop flight on the new day (1 Ignav one-way call), only when the
//     traveler flies between the cities (train/bus or "on my own": none);
//   - each city's stay windows for the new dates (LiteAPI, no per-call fee).
// Everything else comes from the result on screen: the flights out and home
// as they were normalized (their checks run again, same rules), the rules
// and relaxations of that search.
//
// Plain code, no calls here: the server (lib/split-shift.ts) and the
// prototype's sample backend give the new offers. Shared by both, and by the
// page for the split's words and the stepper's bounds.
// ============================================================================

import { runMultiCuration, cityWindows, multiLegs } from '../trip/compose.js';
import { localDate, known } from './time.js';
import { multiCityDates, isMultiCity } from '../intake/parse.js';

/** The nights per city on a 2-city brief, [n1, n2], or null when they aren't known. */
export function currentSplit(brief) {
  if (!isMultiCity(brief) || brief.cities.some((c) => !Number.isInteger(c.nights))) return null;
  return brief.cities.map((c) => c.nights);
}

/** The split the trip was searched with (before any shift): kept on the shifted brief as base_nights. */
export function searchedSplit(brief) {
  const now = currentSplit(brief);
  if (!now) return null;
  return brief.cities.map((c, i) => (Number.isInteger(c.base_nights) ? c.base_nights : now[i]));
}

/** A split is two whole numbers, each city ≥ 1 night, adding up to the trip's nights. */
export function validSplit(nights, total) {
  return Array.isArray(nights) && nights.length === 2 && nights.every((n) => Number.isInteger(n) && n >= 1) && nights[0] + nights[1] === total;
}

/** One night from one city to the other: delta +1 adds a night to city 1, −1 to city 2. Null at a bound. */
export function stepSplit(nights, delta) {
  if (!Array.isArray(nights) || nights.length !== 2) return null;
  const next = [nights[0] + delta, nights[1] - delta];
  return next.every((n) => n >= 1) ? next : null;
}

export const sameSplit = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((n, i) => n === b[i]);

/** "Lisbon 4 nights · Porto 3" (the second city's count reads as nights too). */
export function splitText(nights, names) {
  return `${names[0]} ${nights[0]} night${nights[0] === 1 ? '' : 's'} · ${names[1]} ${nights[1]}`;
}

/** "4 · 3", for the quiet lines and button labels. */
export const splitShort = (nights) => `${nights[0]} · ${nights[1]}`;

/**
 * The brief with a new split, marked as the traveler's ('set'). Each city keeps the
 * split the trip was searched with (base_nights, base_mark), so the page can show
 * Claude's reading next to it and offer it back. Dates and everything else stay.
 */
export function splitBrief(brief, nights) {
  return {
    ...brief,
    cities: brief.cities.map((c, i) => ({
      ...c,
      nights: nights[i],
      mark: 'set',
      base_nights: Number.isInteger(c.base_nights) ? c.base_nights : c.nights,
      base_mark: c.base_mark || c.mark,
    })),
  };
}

const splitLanding = (f) => localDate(f.directions[f.directions.length - 1].arr);
const splitPasses = (f) => !(f.failures || []).length;
const splitWindow = (checkIn, checkOut) => ({ check_in: checkIn, check_out: checkOut, nights: Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000), key: `${checkIn}>${checkOut}` });

/**
 * What a shift to `nights` needs: the new brief and dates, the hop leg to search (null for
 * train/bus or "on my own"), and city 1's windows (the kept flight out's landing day first,
 * then the most common among the flights out that pass). City 2's windows depend on the
 * hop's flights: cityTwoWindows, once they are in.
 */
/** @param {any} baseBrief @param {any} baseResult @param {number[]} nights @param {{ maxWindows?: number, keepOut?: string | null }} [opts] */
export function shiftPlan(baseBrief, baseResult, nights, { maxWindows = 2, keepOut = null } = {}) {
  const brief = splitBrief(baseBrief, nights);
  const dates = multiCityDates(brief);
  const legs = multiLegs(brief, dates);
  const hop = legs.find((l) => l.key === 'between') || null;
  const out = ((baseResult.legs || [])[0] || {}).flights || [];
  const pool = out.filter(splitPasses).length ? out.filter(splitPasses) : out;
  const kept = keepOut ? out.find((f) => f.id === keepOut) : null;
  let w1 = cityWindows(pool, dates.change, maxWindows);
  if (kept) {
    const own = splitWindow(splitLanding(kept), dates.change);
    if (own.nights >= 1) w1 = [own, ...w1.filter((w) => w.key !== own.key)].slice(0, maxWindows);
  }
  return { brief, dates, hop, windows1: w1 };
}

/** City 2's windows: from the hop flights' landing days (normalized), else the change day. */
export function cityTwoWindows(hopFlights, dates, maxWindows = 2) {
  if (!hopFlights) return cityWindows([], dates.end, maxWindows, dates.change);
  const pool = hopFlights.filter(splitPasses).length ? hopFlights.filter(splitPasses) : hopFlights;
  return cityWindows(pool, dates.end, maxWindows);
}

/**
 * The 2-city result for the new split: the kept legs out and home (normalized, from
 * baseResult) and the new hop (raws), with the stays searched for `windows`.
 * input = { brief, baseResult, config, airports, places, now, dates, hopRaws, cityStays, windows, maxWindows }
 */
export function rebuildSplit(input) {
  const { brief, baseResult, dates } = input;
  const base = baseResult.legs || [];
  const legs = multiLegs(brief, dates).map((l) => {
    if (l.key === 'between') return { ...l, raws: input.hopRaws || [] };
    const was = base.find((b) => b.key === l.key) || { flights: [] };
    return { ...l, normalized: was.flights || [] };
  });
  return runMultiCuration({
    brief, config: input.config, airports: input.airports, places: input.places, now: input.now, dates, legs,
    cityStays: input.cityStays, maxWindows: input.maxWindows || 2, windows: input.windows,
  });
}

/** Ids the traveler had chosen that the new result keeps. prev = { f: [flight ids], hotels: [{ id, hotel_id, source } | null] }. */
export function keptPick(prev, next) {
  if (!prev || !next || !next.legs) return null;
  const f = next.legs.map((l, i) => {
    const want = l.key === 'out' ? prev.f[0] : l.key === 'home' ? prev.f[prev.f.length - 1] : null;
    return want && (l.flights || []).some((x) => x.id === want) ? want : null;
  });
  const s = (next.cities || []).map((c, i) => {
    const h = prev.hotels && prev.hotels[i];
    if (!h) return null;
    // The same offer id, else the same hotel by the source's id (never a "missing" one), passing every check.
    const ok = (c.stays || []).filter(splitPasses);
    const same = ok.find((x) => x.id === h.id) || (known(h.hotel_id) ? ok.find((x) => x.hotel_id === h.hotel_id && x.source === h.source) : null);
    return same ? same.id : null;
  });
  return { f, s };
}
