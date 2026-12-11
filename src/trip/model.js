// ============================================================================
// TRIP MODEL, phase 1: the adapter (docs/specs/trip-model.md, decision 122).
//
//   toTrip(brief, places?)        → Trip      today's brief (1-city, 2-city, resort, no-airport) as segments
//   views(trip)                   → { origin, destination, cities?, between?, gateway? }  what old code reads
//   buildTrip(shape, base?, places?) → Trip   any shape from a plain list of stops (the §2 template's form)
//   deriveTrip(trip, places?)     → Trip      Moves and dates worked out again from the Stays
//   validateTrip(trip, places, { searching }) → string[]   types and ranges only (§1 limits)
//   editTrip(trip, op, places)    → { trip } | { error }  one pure edit, then derive and validate
//   tripLogLine(trip, errors)     → string    one log line with the shape only (no places, no dates)
//
// Phase 1 is read-only for the product: nothing searched or shown reads a Trip yet. The server computes one
// behind ITINERA_TRIP_MODEL and logs its shape; saved trips get one when they open (lib/trip.ts).
//
// Where the spec's Move fields live: Moves are derived again after every edit, so what the traveler said about a
// Move is kept on the Stay it arrives at (`arrive`, as the §2 template's stops[].arrive_by) and on the trip
// (`end_by` for the way home). A Stay's airport choice (`gateway`: the resort gateway #114 or the no-airport pick,
// with the AI's ground time; or a plain `airport` code set from chat) is kept on that Stay and copied onto both
// Moves that touch it.
// ============================================================================

import { addDays } from '../curation/time.js';

export const TRIP_VERSION = 1;
/** Decision 122 (Kamal, 2026-12-06): 4 stays, 5 flights, 21 nights; travelers as today. */
export const TRIP_LIMITS = { stays: 4, flights: 5, nights: 21, travelers: 6 };
/** How a Move goes. `ground` = by land, not said how (today's 2-city "ground" answer); `ask` = not answered yet. */
export const MOVE_MODES = ['flight', 'train', 'drive', 'ferry', 'ground', 'own', 'ask'];
/** brief.between[0].mode → Move mode, and back. */
const FROM_LEGACY = { flight: 'flight', ground: 'ground', self: 'own' };
const TO_LEGACY = { flight: 'flight', train: 'ground', drive: 'ground', ferry: 'ground', ground: 'ground', own: 'self' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const copyOf = (x) => (x === undefined ? undefined : structuredClone(x));
const fieldPlace = (x) => (isObj(x) && typeof x.value === 'string' && x.value ? x.value : '');
const nightsOf = (n) => (Number.isInteger(n) && n >= 0 ? n : -1);
const isStay = (s) => s && s.kind === 'stay';
const isMove = (s) => s && s.kind === 'move';
export const staysOf = (trip) => (trip && Array.isArray(trip.segments) ? trip.segments.filter(isStay) : []);
export const movesOf = (trip) => (trip && Array.isArray(trip.segments) ? trip.segments.filter(isMove) : []);

/** A way of arriving: { mode, mark, said }. mode '' = not said (the derived Move picks the default). */
function arrival(mode = '', mark = 'default', said = null) {
  return { mode: MOVE_MODES.includes(mode) ? mode : '', mark: typeof mark === 'string' ? mark : 'default', said: typeof said === 'string' ? said : null };
}

/** A Point: where a trip starts or ends. */
function point(place, mark = 'read') {
  return place ? { place, mark } : null;
}

/** The airports a place is flown to: the Stay's own pick, its gateway, else the place's own airport. */
function airportsAt(place, stay, places) {
  if (stay && typeof stay.airport === 'string' && /^[A-Z]{3}$/.test(stay.airport)) return [stay.airport];
  if (stay && isObj(stay.gateway) && typeof stay.gateway.airport === 'string') return [stay.gateway.airport];
  const c = places && places.cities && places.cities[place];
  return c && typeof c.airport === 'string' && c.airport ? [c.airport] : [];
}

/** NOAIR-1: the last mile from a gateway airport to the place (the AI's estimate), or null. */
function groundAt(stay) {
  const g = stay && !stay.airport && isObj(stay.gateway) ? stay.gateway : null;
  return g && Number.isInteger(g.minutes) && g.minutes > 0 ? { minutes: g.minutes, mode: typeof g.mode === 'string' ? g.mode : '' } : null;
}

/**
 * Moves and dates from the Stays (structure only, never interpretation): one Move between each pair of consecutive
 * places, start → Stays → end. Move i leaves on dates.start + the nights before it; the Stays' nights are the trip's.
 * An overnight landing moving a check-in is the search's business (cityWindows), not this.
 */
export function deriveTrip(trip, places = null) {
  const t = copyOf(trip);
  const stays = staysOf(t);
  const stops = [];
  if (t.start) stops.push({ place: t.start.place, point: t.start, stay: null });
  for (const s of stays) stops.push({ place: s.place, point: null, stay: s });
  if (t.end) stops.push({ place: t.end.place, point: t.end, stay: null });
  const total = stays.reduce((n, s) => n + Math.max(0, s.nights), 0);
  const known = stays.every((s) => s.nights >= 0);
  const start = t.dates && ISO.test(t.dates.start) ? t.dates.start : '';
  const segments = [];
  let before = 0;
  for (let i = 0; i < stops.length; i++) {
    const here = stops[i];
    if (i > 0) {
      const prev = stops[i - 1];
      const last = !here.stay; // into the end point
      const said = last ? t.end_by || arrival() : here.stay.arrive || arrival();
      // Today's defaults: fly out and home; a hop between two stays is asked, never assumed (R47).
      const mode = said.mode || (prev.stay && here.stay ? 'ask' : 'flight');
      const fly = mode === 'flight';
      const ground = fly ? groundAt(here.stay) || groundAt(prev.stay) : null;
      segments.push({
        id: `m${segments.filter(isMove).length + 1}`, kind: 'move',
        from: { place: prev.place, airports: airportsAt(prev.place, prev.stay, places) },
        to: { place: here.place, airports: airportsAt(here.place, here.stay, places) },
        mode, mark: said.mark, said: said.said,
        date: start && known ? addDays(start, before) : '',
        airports: fly ? { from: airportsAt(prev.place, prev.stay, places), to: airportsAt(here.place, here.stay, places) } : { from: [], to: [] },
        ...(ground ? { ground } : {}),
      });
    }
    if (here.stay) { segments.push(here.stay); before += Math.max(0, here.stay.nights); }
  }
  t.segments = segments;
  t.dates = { ...(t.dates || {}) };
  if (known && stays.length) {
    t.dates.nights = total;
    if (start) t.dates.end = addDays(start, total);
  }
  return t;
}

/**
 * Any shape from a plain list (the §2 itinerary template, already read): { start, end: 'same'|place|'', end_by,
 * stops: [{ place, nights, stay: 'hotel'|'own', arrive_by, area, style, gateway, airport, mark, said }] }.
 * `base` carries the trip-level parts (dates, travelers, budget, cabin, toggles, prefs, wishes, notes).
 */
export function buildTrip(shape, base = {}, places = null) {
  const start = shape.start ? point(shape.start, shape.start_mark || 'read') : null;
  const end = shape.end === 'same' ? (start ? { ...start } : null) : shape.end ? point(shape.end, shape.end_mark || 'read') : null;
  const stops = Array.isArray(shape.stops) ? shape.stops : [];
  const segments = stops.map((s, i) => {
    const stay = { id: s.id || `s${i + 1}`, kind: 'stay', place: s.place || '', nights: nightsOf(s.nights), book: s.stay === 'own' || s.book === 'own' ? 'own' : 'search', mark: s.mark || 'read' };
    if (s.ambiguous !== undefined) stay.ambiguous = s.ambiguous;
    if (s.anchor) stay.anchor = copyOf(s.anchor);
    if (s.area) stay.area = copyOf(s.area);
    if (s.style) stay.style = copyOf(s.style);
    if (s.gateway) stay.gateway = copyOf(s.gateway);
    if (s.airport) stay.airport = s.airport;
    const by = s.arrive_by && s.arrive_by !== 'none' ? s.arrive_by : '';
    stay.arrive = isObj(s.arrive) ? arrival(s.arrive.mode, s.arrive.mark, s.arrive.said) : arrival(by, by ? 'read' : 'default', s.said ?? null);
    stay.overrides = isObj(s.overrides) ? copyOf(s.overrides) : {};
    return stay;
  });
  const endBy = shape.end_by && shape.end_by !== 'none' ? shape.end_by : '';
  const trip = {
    v: TRIP_VERSION, start, end,
    end_by: isObj(shape.end_by) ? arrival(shape.end_by.mode, shape.end_by.mark, shape.end_by.said) : arrival(endBy, endBy ? 'read' : 'default'),
    segments,
    dates: copyOf(base.dates) || { start: '', end: '', nights: -1, mark: 'default' },
    travelers: copyOf(base.travelers) || { adults: 1, children: [] },
    budget: copyOf(base.budget) || { amount: null, mark: 'default' },
    cabin: copyOf(base.cabin) || { value: 'economy', mark: 'default' },
    toggles: copyOf(base.toggles) || {},
    prefs: copyOf(base.prefs) || {},
    wishes: Array.isArray(base.wishes) ? [...base.wishes] : [],
    notes: Array.isArray(base.notes) ? [...base.notes] : [],
  };
  return deriveTrip(trip, places);
}

/**
 * Today's brief as a Trip. Every brief the app has made or kept is round trip, start = origin:
 *   1 city:      origin → Stay(destination, all nights) → origin
 *   2 cities:    origin → Stay(cities[0]) → [between] → Stay(cities[1]) → origin
 *   resort:      the 1-city Stay carries prefs.area (the stay region) and toggles.stay_style; flights go to brief.gateway
 *   no airport:  the 1-city Stay carries brief.gateway (NOAIR-1: for = the place) with its ground time
 * Never throws: an old or half-read brief (no dates, no nights per city) gives a Trip with -1 nights, which
 * validateTrip names.
 */
export function toTrip(brief, places = null) {
  const b = isObj(brief) ? brief : {};
  const origin = fieldPlace(b.origin);
  const dest = fieldPlace(b.destination);
  const two = Array.isArray(b.cities) && b.cities.length >= 2;
  const d = isObj(b.dates) ? b.dates : {};
  const tripNights = Number.isInteger(d.nights) && d.nights >= 0 ? d.nights
    : ISO.test(d.start) && ISO.test(d.end) ? Math.round((Date.parse(d.end) - Date.parse(d.start)) / 86400000) : -1;
  const toggles = isObj(b.toggles) ? copyOf(b.toggles) : {};
  const prefs = isObj(b.prefs) ? copyOf(b.prefs) : {};
  const style = toggles.stay_style;
  const area = prefs.area;
  delete toggles.stay_style; // moved onto the Stay it belongs to
  delete prefs.area;
  // Trip model P5: their own place in a stop (no hotel), a trip with no flight out (stay-only), one-way or open-jaw.
  const own = new Set(Array.isArray(b.own_stays) ? b.own_stays : []);
  const flyFrom = b.trip_start === 'none' ? null : origin;
  const endAt = !flyFrom || b.trip_end === 'none' ? '' : typeof b.trip_end === 'string' && b.trip_end && b.trip_end !== 'same' ? b.trip_end : 'same';
  let stops;
  if (two) {
    const hops = Array.isArray(b.between) ? b.between : [];
    // NOAIR per stop (P5): the gateway belongs to the stop it is for (its flights in and out go there; hotels stay put).
    // Roadmap 11: more than one stop can have its own (b.stop_airports holds the stops settled before the current one).
    const gates = [isObj(b.gateway) && b.gateway.for ? b.gateway : null, ...(Array.isArray(b.stop_airports) ? b.stop_airports : [])].filter((g) => isObj(g) && g.for);
    const gateOf = (place) => gates.find((g) => g.for === place) || null;
    stops = b.cities.map((c, i) => ({
      place: fieldPlace(c), nights: c && c.nights, mark: (c && c.mark) || 'read',
      ...(c && c.anchor ? { anchor: c.anchor } : {}),
      // Today the stay area is read for the destination (= the first city); 2-city trips keep today's hotel step (no style).
      ...(i === 0 && area ? { area } : {}),
      ...(i >= 1 && hops[i - 1] ? { arrive: arrival(FROM_LEGACY[hops[i - 1].mode] || '', hops[i - 1].mark, hops[i - 1].said) } : {}),
      ...(own.has(fieldPlace(c)) ? { stay: 'own' } : {}),
      ...(gateOf(fieldPlace(c)) ? { gateway: gateOf(fieldPlace(c)) } : {}),
    }));
  } else {
    const gate = isObj(b.gateway) && (b.gateway.for === undefined || b.gateway.for === dest) ? b.gateway : null;
    stops = [{
      place: dest, nights: tripNights, mark: (b.destination && b.destination.mark) || 'read',
      ...(area ? { area } : {}), ...(style ? { style } : {}), ...(gate ? { gateway: gate } : {}),
      ...(own.has(dest) ? { stay: 'own' } : {}),
    }];
  }
  if (b.destination && b.destination.ambiguous !== undefined && stops[0]) stops[0].ambiguous = b.destination.ambiguous;
  return buildTrip(
    { start: flyFrom, start_mark: (b.origin && b.origin.mark) || 'read', end: endAt, stops },
    { dates: d, travelers: b.travelers, budget: b.budget, cabin: b.cabin, toggles, prefs, wishes: b.wishes, notes: b.notes },
    places,
  );
}

/**
 * What old code reads from a brief, worked out from a Trip (§1 "Derived views"), so files move over one at a time.
 * Only the fields of today's shapes: origin, destination, and cities + between (2 cities) or gateway (1 city).
 */
export function views(trip) {
  const stays = staysOf(trip);
  const s1 = stays[0];
  const out = {
    origin: trip.start ? { value: trip.start.place, mark: trip.start.mark } : null,
    destination: s1 ? { value: s1.place, mark: s1.mark, ambiguous: s1.ambiguous ?? null } : null,
  };
  if (stays.length >= 2) {
    out.cities = stays.map((s) => ({ value: s.place, nights: s.nights >= 0 ? s.nights : null, mark: s.mark, ...(s.anchor ? { anchor: copyOf(s.anchor) } : {}) }));
    out.between = stays.slice(1).map((s) => { const hop = s.arrive || arrival(); return { mode: TO_LEGACY[hop.mode] || null, mark: hop.mark, said: hop.said }; });
  } else if (s1 && s1.gateway) out.gateway = copyOf(s1.gateway);
  // Trip model P5, only when the trip isn't today's shape (a round trip, every stop searched).
  const own = stays.filter((s) => s.book === 'own').map((s) => s.place);
  if (own.length) out.own_stays = own;
  if (!trip.start && stays.length) out.trip_start = 'none';
  else if (trip.start && !trip.end) out.trip_end = 'none';
  else if (trip.start && trip.end && trip.end.place !== trip.start.place) out.trip_end = trip.end.place;
  return out;
}

const knownPlace = (places, key) => !!(key && places && places.cities && places.cities[key]);

/**
 * The §1 limits, types and ranges only. [] = fine. `searching` adds: no Move left as `ask` (that becomes a question).
 * The messages are fixed phrases (they may be logged): no place names, no dates.
 */
export function validateTrip(trip, places, opts = {}) {
  const errs = [];
  if (!isObj(trip) || !Array.isArray(trip.segments)) return ['no trip'];
  const stays = staysOf(trip);
  const moves = movesOf(trip);
  if (stays.length < 1) errs.push('no stop');
  if (stays.length > TRIP_LIMITS.stays) errs.push(`more than ${TRIP_LIMITS.stays} stops`);
  if (moves.filter((m) => m.mode === 'flight').length > TRIP_LIMITS.flights) errs.push(`more than ${TRIP_LIMITS.flights} flights`);
  if (!trip.start && trip.end) errs.push('an end without a start');
  const oneWayLast = (s, i) => !trip.end && i === stays.length - 1 && stays.length > 0;
  stays.forEach((s, i) => {
    if (!Number.isInteger(s.nights) || s.nights < 0) errs.push('nights missing');
    else if (s.nights === 0 && !oneWayLast(s, i)) errs.push('a stop with no nights');
    if (!['search', 'own'].includes(s.book)) errs.push('bad stay booking');
  });
  const total = stays.reduce((n, s) => n + (Number.isInteger(s.nights) && s.nights > 0 ? s.nights : 0), 0);
  if (stays.length && stays.every((s) => Number.isInteger(s.nights) && s.nights >= 0) && (total < (trip.end ? 1 : 0) || total > TRIP_LIMITS.nights)) errs.push('nights out of range');
  const t = trip.travelers || {};
  const kids = Array.isArray(t.children) ? t.children : null;
  if (!Number.isInteger(t.adults) || t.adults < 1 || !kids) errs.push('bad travelers');
  else if (t.adults + kids.length > TRIP_LIMITS.travelers) errs.push('too many travelers');
  const chain = [trip.start && trip.start.place, ...stays.map((s) => s.place), trip.end && trip.end.place].filter((p) => p !== null && p !== undefined);
  if (chain.some((p) => !knownPlace(places, p))) errs.push('unknown place');
  for (let i = 1; i < chain.length; i++) if (chain[i] === chain[i - 1]) { errs.push('the same place twice in a row'); break; }
  if (moves.some((m) => !MOVE_MODES.includes(m.mode))) errs.push('bad move');
  if (opts.searching && moves.some((m) => m.mode === 'ask')) errs.push('how to get between stops is not answered');
  return [...new Set(errs)];
}

/** The next free Stay id ("s3"). */
function nextStayId(stays) {
  const used = new Set(stays.map((s) => s.id));
  let i = stays.length + 1;
  while (used.has(`s${i}`)) i++;
  return `s${i}`;
}

/** "keep the dates": take (or give back) nights from the Stay beside index i. Returns an error phrase or ''. */
function shiftFromNeighbour(stays, i, delta) {
  const n = stays[i - 1] && i - 1 >= 0 ? stays[i - 1] : stays[i + 1];
  if (!n) return 'no stop to take nights from';
  if (n.nights - delta < 1) return 'not enough nights in the next stop';
  n.nights -= delta;
  return '';
}

/**
 * One edit (§3), from the chat or the page's controls. Pure: returns a new Trip, Moves and dates derived again,
 * then validated; or { error } with a fixed phrase. Ops:
 *   { op:'stop:add', after: stayId|'' , place, nights, book?, keep_dates? }
 *   { op:'stop:remove', id, keep_dates? }         { op:'stop:move', id, to: index }
 *   { op:'stop:set', id, nights?|place?|area?|book?, keep_dates? }
 *   { op:'move:set', id: moveId, mode?|airport? } { op:'trip:set', start?|end? ('same' | place | '' = one-way) }
 */
export function editTrip(trip, op, places) {
  if (!isObj(trip) || !isObj(op)) return { error: 'bad edit' };
  const t = copyOf(trip);
  const stays = staysOf(t);
  const at = (id) => stays.findIndex((s) => s.id === id);
  const set = (mode) => arrival(mode, 'set', null);
  switch (op.op) {
    case 'stop:add': {
      if (!Number.isInteger(op.nights) || op.nights < 1) return { error: 'nights missing' };
      const i = op.after ? at(op.after) : -1;
      if (op.after && i < 0) return { error: 'no such stop' };
      const stay = { id: nextStayId(stays), kind: 'stay', place: op.place || '', nights: op.nights, book: op.book === 'own' ? 'own' : 'search', mark: 'set', arrive: arrival(), overrides: {} };
      stays.splice(i + 1, 0, stay);
      if (op.keep_dates) { const e = shiftFromNeighbour(stays, i + 1, op.nights); if (e) return { error: e }; }
      break;
    }
    case 'stop:remove': {
      const i = at(op.id);
      if (i < 0) return { error: 'no such stop' };
      const [gone] = stays.splice(i, 1);
      if (op.keep_dates && stays.length) { const n = stays[Math.max(0, i - 1)]; n.nights += Math.max(0, gone.nights); }
      break;
    }
    case 'stop:move': {
      const i = at(op.id);
      if (i < 0 || !Number.isInteger(op.to) || op.to < 0 || op.to >= stays.length) return { error: 'no such stop' };
      // The ways of arriving stay in place ("do Porto first": still fly out, still the train between the two).
      const ways = stays.map((x) => x.arrive);
      const [s] = stays.splice(i, 1);
      stays.splice(op.to, 0, s);
      stays.forEach((x, k) => { x.arrive = ways[k]; });
      break;
    }
    case 'stop:set': {
      const i = at(op.id);
      if (i < 0) return { error: 'no such stop' };
      const s = stays[i];
      if (op.nights !== undefined) {
        if (!Number.isInteger(op.nights) || op.nights < 0) return { error: 'nights missing' };
        if (op.keep_dates) { const e = shiftFromNeighbour(stays, i, op.nights - s.nights); if (e) return { error: e }; }
        s.nights = op.nights;
      }
      if (op.place !== undefined) { s.place = op.place; delete s.gateway; delete s.airport; delete s.area; delete s.anchor; }
      if (op.area !== undefined) { if (op.area) s.area = copyOf(op.area); else delete s.area; }
      if (op.book !== undefined) { if (!['search', 'own'].includes(op.book)) return { error: 'bad stay booking' }; s.book = op.book; }
      s.mark = 'set';
      break;
    }
    case 'move:set': {
      const moves = movesOf(t);
      const k = moves.findIndex((m) => m.id === op.id);
      if (k < 0) return { error: 'no such move' };
      // Move k arrives at Stay k when the trip has a start (else Stay k+1); a Move into the end point is the way home.
      const into = t.start ? k : k + 1;
      const target = stays[into] || null;
      if (op.mode !== undefined) {
        if (!MOVE_MODES.includes(op.mode)) return { error: 'bad move' };
        if (target) target.arrive = set(op.mode); else t.end_by = set(op.mode);
      }
      if (op.airport !== undefined) {
        if (typeof op.airport !== 'string' || !/^[A-Z]{3}$/.test(op.airport)) return { error: 'bad airport' };
        const s = target || stays[stays.length - 1];
        if (!s) return { error: 'no such move' };
        s.airport = op.airport;
      }
      break;
    }
    case 'trip:set': {
      if (op.start !== undefined) {
        const same = t.end && t.start && t.end.place === t.start.place;
        t.start = point(op.start, 'set');
        if (same) t.end = t.start ? { ...t.start } : null;
      }
      if (op.end !== undefined) t.end = op.end === 'same' ? (t.start ? { ...t.start } : null) : point(op.end, 'set');
      break;
    }
    default:
      return { error: 'bad edit' };
  }
  t.segments = stays; // Moves are derived again below
  const out = deriveTrip(t, places);
  const errs = validateTrip(out, places);
  return errs.length ? { error: errs[0] } : { trip: out };
}

/** The shape in words for the logs: never a place, a date or a name (only counts and kinds). */
export function tripShape(trip) {
  const stays = staysOf(trip);
  if (!trip || !stays.length) return 'none';
  if (!trip.start) return 'stay-only';
  if (!trip.end) return 'one-way';
  if (trip.end.place !== trip.start.place) return 'open-jaw';
  if (stays.every((s) => s.book === 'own')) return 'flight-only';
  if (stays.length === 1) return stays[0].gateway ? (stays[0].gateway.for ? '1-city-no-airport' : '1-city-gateway') : '1-city';
  return `${stays.length}-city`;
}

export function tripLogLine(trip, errors = []) {
  const stays = staysOf(trip);
  const moves = movesOf(trip);
  const modes = moves.map((m) => m.mode).join(',');
  return `[trip] shape=${tripShape(trip)} stays=${stays.length} moves=${moves.length} modes=${modes || '-'} nights=${trip && trip.dates ? trip.dates.nights : '-'} ${errors.length ? `invalid=${errors.join('|').replace(/\s+/g, '_')}` : 'valid'}`;
}

/**
 * The server's P1 step (behind ITINERA_TRIP_MODEL): the Trip of a brief, its §1 problems and the log line.
 * Never throws (null trip on a failure); it must never stop a search or a reopened trip.
 */
export function tripOf(brief, places = null) {
  try {
    const trip = toTrip(brief, places);
    const errors = validateTrip(trip, places);
    return { trip, errors, line: tripLogLine(trip, errors) };
  } catch (e) {
    return { trip: null, errors: ['adapter failed'], line: `[trip] adapter failed: ${String((e && e.message) || e).slice(0, 80)}` };
  }
}
