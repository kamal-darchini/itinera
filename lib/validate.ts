// A brief sent back by the browser is untrusted: check every field the search
// reads before it can drive a paid call. Returns a clean brief or throws.

import { finishBrief, CABINS, defaultHotelClass, isMultiCity, airportOptions, openEnd } from '../src/intake/parse.js';
import { sanitizePrefs, gatewayOf, placeGateway } from '../src/curation/prefs.js';
import { checkStyle } from '../src/curation/style.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TOGGLES = ['nonstop_only', 'no_overnight', 'depart_after', 'arrive_before', 'checked_bags', 'walkable', 'free_cancellation_only', 'separate_beds', 'must_haves'];
const MUST = new Set(['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast']);
const MARKS = new Set(['read', 'inferred', 'default', 'set']);

export class BadBrief extends Error {}

export function validateBrief(input: any, places: any, today: string, opts: { multiCity?: boolean } = {}): any {
  const fail = (m: string): never => { throw new BadBrief(m); };
  if (!input || typeof input !== 'object') fail('brief missing');
  const b = structuredClone(input);
  // Trip model P5: a stay-only trip (no flight out or home) may have no origin.
  if (b.trip_start !== undefined && b.trip_start !== 'none') fail('bad trip start');
  const stayOnly = b.trip_start === 'none';
  if (stayOnly && !b.origin?.value) b.origin = { value: null, mark: 'default' };
  else if (!(b.origin?.value in places.cities)) fail('unknown origin');
  if (!(b.destination?.value in places.cities)) fail('unknown destination');
  if (b.origin.value === b.destination.value && !stayOnly) fail('origin equals destination');
  const d = b.dates || {};
  // Trip model (spec §1 limits): a one-way trip that ends at their own place books nothing after the last flight, so
  // its last stop may have 0 nights ("one-way to Tokyo on March 10, I have a place"): the trip can end the day it starts.
  const open = openEnd(b);
  if (!ISO.test(d.start) || !ISO.test(d.end) || d.end < d.start || (d.end === d.start && !open) || d.start < today) fail('bad dates');
  d.nights = Math.round((Date.parse(d.end) - Date.parse(d.start)) / 86400000);
  if (d.nights < (open ? 0 : 1) || d.nights > 21) fail('nights out of range');
  const t = b.travelers || {};
  if (!Number.isInteger(t.adults) || t.adults < 1) fail('bad adults');
  if (!Array.isArray(t.children) || t.children.some((a: any) => !Number.isInteger(a) || a < 0 || a > 17)) fail('bad children');
  if (t.adults + t.children.length > 6) fail('too many travelers');
  if (b.budget?.amount !== null && b.budget?.amount !== undefined && !(Number.isFinite(b.budget.amount) && b.budget.amount > 0)) fail('bad budget');
  if (!CABINS.includes(b.cabin?.value) || !MARKS.has(b.cabin?.mark)) fail('bad cabin');
  // Hotel class (Loop 1, R16): absent on a page from before Loop 1 → the default (no check).
  if (b.toggles && b.toggles.hotel_class === undefined) b.toggles.hotel_class = defaultHotelClass();
  const hc = b.toggles?.hotel_class;
  if (hc && hc.strength !== undefined && hc.strength !== 'soft' && hc.strength !== 'hard') fail('bad hotel class');
  if (hc && hc.said !== undefined && (typeof hc.said !== 'string' || hc.said.length > 30)) fail('bad hotel class');
  if (!hc || typeof hc.on !== 'boolean' || !MARKS.has(hc.mark) || typeof hc.budget !== 'boolean'
    || !Number.isInteger(hc.min_stars) || hc.min_stars < 1 || hc.min_stars > 5 || (hc.on && hc.budget)) fail('bad hotel class');
  for (const k of TOGGLES) {
    const g = b.toggles?.[k];
    if (!g || typeof g.on !== 'boolean' || !MARKS.has(g.mark)) fail(`bad toggle ${k}`);
    // R22: soft or hard, if said; anything else is refused.
    if (g.strength !== undefined && g.strength !== 'soft' && g.strength !== 'hard') fail(`bad toggle ${k}`);
  }
  // R61: the trip's walk limit and the words behind it; types and ranges only.
  const wk = b.toggles.walkable;
  if (wk.max_walk_min !== undefined && !(Number.isInteger(wk.max_walk_min) && wk.max_walk_min >= 5 && wk.max_walk_min <= 45)) fail('bad toggle walkable');
  if (wk.transit_ok !== undefined && typeof wk.transit_ok !== 'boolean') fail('bad toggle walkable');
  if (wk.said !== undefined && (typeof wk.said !== 'string' || wk.said.length > 40)) fail('bad toggle walkable');
  for (const k of ['depart_after', 'arrive_before']) if (!/^\d{2}:\d{2}$/.test(b.toggles[k].value)) fail(`bad ${k}`);
  if (!Array.isArray(b.toggles.must_haves.items) || b.toggles.must_haves.items.some((i: any) => !MUST.has(i))) fail('bad must-haves');
  // Loop 4 (R25): soft items must be among the items; "not stated is fine" only for known wishes.
  const mh = b.toggles.must_haves;
  if (mh.soft_items !== undefined && (!Array.isArray(mh.soft_items) || mh.soft_items.some((i: any) => !mh.items.includes(i)))) fail('bad must-haves');
  for (const k of ['must_haves', 'separate_beds']) {
    const u = b.toggles[k].unstated_ok;
    if (u !== undefined && (!Array.isArray(u) || u.some((i: any) => !(MUST.has(i) || i === 'separate_beds')))) fail(`bad toggle ${k}`);
  }
  // RESORT-1: the kind of stay; absent = none asked. A wrong shape is dropped.
  if (b.toggles.stay_style !== undefined) { const ss = checkStyle(b.toggles.stay_style); if (ss) b.toggles.stay_style = ss; else delete b.toggles.stay_style; }
  const city = places.cities[b.destination.value];
  // Loop 10 (R63–R66): the trip's own limits, types and bounds only; an area is looked up again.
  b.prefs = sanitizePrefs(b.prefs, places, b.destination.value);
  b.reader = b.reader === 'claude' ? 'claude' : 'keywords';
  b.anchor = b.prefs.area ? { value: b.prefs.area.name, mark: 'inferred', said: null } : { value: city.anchor || city.name, mark: MARKS.has(b.anchor?.mark) ? b.anchor.mark : 'default', said: null };
  // RESORT-2: the gateway airport belongs to a stay region on a one-destination trip, checked again; an open stay question never reaches the search.
  const gate = gatewayOf(b, places);
  if (gate) b.gateway = gate; else delete b.gateway;
  // Roadmap 11: the airports chosen for the other stops (one each), checked again like the gateway (types only).
  if (b.stop_airports !== undefined) {
    const stops = Array.isArray(b.cities) && b.cities.length > 1 ? b.cities.map((c: any) => c && c.value) : [];
    const seen = new Set<string>(gate && gate.for ? [gate.for] : []);
    const kept = (Array.isArray(b.stop_airports) ? b.stop_airports : []).map((g: any) => (g && typeof g.for === 'string' && stops.includes(g.for) && !seen.has(g.for) ? placeGateway(g, places, g.for) : null)).filter((g: any) => g && !seen.has(g.for) && seen.add(g.for));
    if (kept.length) b.stop_airports = kept; else delete b.stop_airports;
  }
  delete b.stay_ask;
  delete b.airport_other; // NOAIR-1: the trip check's own step, never the search's
  delete b.airport_nf_other; // NOAIR-2: likewise
  // NOAIR-2: the airports a search of this trip found no flights to (IATA codes only).
  const nf = Array.isArray(b.no_flights) ? [...new Set(b.no_flights.filter((c: any) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)))].slice(0, 4) : [];
  if (nf.length) b.no_flights = nf; else delete b.no_flights;
  // NOAIR-3: the other airports the server's fact check kept, in its order (IATA codes only).
  const offer = Array.isArray(b.airport_offer) ? [...new Set(b.airport_offer.filter((c: any) => typeof c === 'string' && /^[A-Z]{3}$/.test(c)))].slice(0, 3) : [];
  if (offer.length) b.airport_offer = offer; else delete b.airport_offer;
  // The server's own options after "no flights" (types only), so the question never depends on the page's places.
  const sent = airportOptions(b.airport_options);
  if (sent.length) b.airport_options = sent; else delete b.airport_options;
  b.extra_destinations = [];
  b.notes = Array.isArray(b.notes) ? b.notes.filter((n: any) => typeof n === 'string').slice(0, 5) : [];
  b.text = typeof b.text === 'string' ? b.text.slice(0, 1000) : '';
  // R17 wishes are only shown back, never searched: keep short strings, drop anything else.
  b.wishes = Array.isArray(b.wishes) ? b.wishes.filter((w: any) => typeof w === 'string' && w.trim()).map((w: string) => w.slice(0, 60)).slice(0, 10) : [];
  // AI pages phase 2: the AI's questions belong to Check your trip, not to the search.
  delete b.ai_questions;
  delete b.ai_answered;
  // Loop 7: a 2-city brief (R46–R49). Absent = a 1-city trip, as before.
  delete b.unsupported_reason;
  if (b.cities !== undefined) {
    if (!opts.multiCity) fail('not supported: 2 cities');
    const s = b.cities;
    // Trip model P5 (decision 122): 2 to 4 stops, never the same place twice in a row.
    if (!Array.isArray(s) || s.length < 2 || s.length > 4 || s.some((x: any) => !x || !(x.value in places.cities) || !MARKS.has(x.mark))) fail('bad cities');
    if (s[0].value !== b.destination.value || s.some((x: any, i: number) => i > 0 && x.value === s[i - 1].value)) fail('bad cities');
    if (s.some((x: any, i: number) => !(Number.isInteger(x.nights) && x.nights >= (open && i === s.length - 1 ? 0 : 1)))) fail('nights per city missing');
    if (s.reduce((n: number, x: any) => n + x.nights, 0) !== d.nights || d.nights < 1) fail('nights per city must add up to the trip');
    const hops = Array.isArray(b.between) && b.between.length === s.length - 1 ? b.between : null;
    // R47: never a mode no one said or picked.
    if (!hops || hops.some((hop: any) => !hop || !['flight', 'ground', 'self'].includes(hop.mode) || !MARKS.has(hop.mark) || hop.mark === 'default')) fail('how to get between the cities is not answered');
    b.between = hops.map((hop: any) => ({ mode: hop.mode, mark: hop.mark, said: typeof hop.said === 'string' ? hop.said.slice(0, 60) : null }));
    b.cities = s.map((x: any) => {
      const city = places.cities[x.value];
      return { value: x.value, nights: x.nights, mark: x.mark, anchor: { value: city.anchor || city.name, mark: 'default' } };
    });
  } else delete b.between;
  // Trip model P5: their own place in some stops (no hotel searched there), and where the trip ends.
  const stops = Array.isArray(b.cities) ? b.cities.map((c: any) => c.value) : [b.destination.value];
  if (b.own_stays !== undefined) {
    if (!Array.isArray(b.own_stays) || b.own_stays.some((k: any) => !stops.includes(k))) fail('bad own stays');
    b.own_stays = [...new Set(b.own_stays)];
    if (!b.own_stays.length) delete b.own_stays;
  }
  if (b.trip_end !== undefined) {
    if (b.trip_end !== 'same' && b.trip_end !== 'none' && !(b.trip_end in places.cities)) fail('bad trip end');
    if (stayOnly || b.trip_end === 'same' || b.trip_end === b.origin.value) delete b.trip_end;
    else if (b.trip_end === stops[stops.length - 1]) fail('bad trip end');
  }
  if (!stayOnly) delete b.trip_start;
  // NOAIR per stop (P5): the stop the airport question and gateway are about, only a stop of this trip.
  if (b.airport_for !== undefined && !(typeof b.airport_for === 'string' && Array.isArray(b.cities) && b.cities.some((c: any) => c.value === b.airport_for))) delete b.airport_for;
  const out = finishBrief(b, places);
  if (out.unsupported) fail(`not supported: ${out.unsupported}`);
  // STOPS-1: the stops question belongs to the trip check (a preference, never required for the search).
  out.questions = out.questions.filter((q: any) => q.ai !== 'stops' && !String(q.ai || '').startsWith('airport_nf')); // NOAIR-2: asked on the page
  if (isMultiCity(out) && out.questions.length) fail('answer the questions about the two cities first');
  return out;
}
