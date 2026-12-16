// Intake: the traveler's words → an editable trip brief.
//
//   readTrip(text) → { brief, source, usd, note }
//
// With a key, the kill switch on and budget left: Claude Haiku reads the text
// (handles what keywords miss: "for two", "lisbon and rome" in lower case…),
// and its reading is validated field by field. Anything invalid, any error or
// any refusal by the cost guard → the keyword parser's brief, with the reason
// recorded. The keyword parser also drives the live chips while typing, so
// typing never costs anything.

import { parseTrip, finishBrief, CABINS, defaultHotelClass, readWindow, windowLabel, MAX_CITIES } from '../../src/intake/parse.js';
import { checkPrefs, MIN_CONNECTION_NOTE } from '../../src/curation/prefs.js';
import { isSoft } from '../../src/curation/checks.js';
import defaultConfig from '../../config/good-criteria.json' with { type: 'json' };
import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import type { FetchLike } from '../http.ts';
import { readWithHaiku } from './haiku.ts';
import { QUESTION_IDS } from './schema.ts';
import { learnCities, learnPlace, knownCity, lower, staleLearned } from '../places-learned.ts';
import { resolveStayArea, unmatchedStayWords, withStayArea } from '../stay-area.ts';
import { readStayStyle, withStayStyle, widerNames, placeFromStyle, norm } from '../stay-style.ts';
import type { Learned } from '../places-learned.ts';
import type { Store } from '../store/types.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type IntakeResult = { brief: any; source: 'claude' | 'keywords'; usd: number; ms: number; note: string | null; reason?: string; learned?: Learned };

/**
 * Any city (Kamal, 2026-11-21): the city names in the model's reading that we don't
 * have yet: origin, destination, the multi-city list and other_places. Regions and
 * countries are left to the model (its other_places), and the lookup refuses them.
 */
export function unknownCityNames(r: any, places: any): string[] {
  const out: string[] = [];
  const add = (v: unknown) => { if (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'none' && !knownCity(places, v)) out.push(v.trim()); };
  if (!r || typeof r !== 'object') return out;
  add(r.origin?.city); add(r.destination?.city);
  if (r.multi_city && Array.isArray(r.multi_city.cities)) for (const c of r.multi_city.cities) add(c && c.city);
  for (const p of Array.isArray(r.other_places) ? r.other_places : []) add(p && p.name);
  return [...new Set(out)];
}

/** NOAIR-1/4: the trip's places learned before the current airports template (looked up once more; see staleLearned). */
export function staleDestinations(r: any, places: any): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    const k = typeof v === 'string' && v.trim() ? knownCity(places, v) : null;
    const c = k ? places.cities[k] : null;
    if (staleLearned(c)) out.push(c.name); // NOAIR-4: and a place filed before the own-airport template (once)
  };
  if (!r || typeof r !== 'object') return out;
  add(r.destination?.city);
  if (r.multi_city && Array.isArray(r.multi_city.cities)) for (const c of r.multi_city.cities) add(c && c.city);
  return [...new Set(out)];
}

/** Put a looked-up city back where the model named it, and out of other_places. */
export function placeLearned(r: any, keys: Record<string, string>): any {
  const k = (v: unknown) => (typeof v === 'string' ? keys[v.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()] : undefined);
  const x = structuredClone(r);
  const others = Array.isArray(x.other_places) ? x.other_places : [];
  for (const part of ['origin', 'destination']) {
    if (!x[part]) continue;
    const hit = k(x[part].city);
    if (hit) { x[part].city = hit; continue; }
    // The model put the city only in other_places (an older prompt or a cautious reading).
    if (!x[part].city || x[part].city === 'none') {
      const i = others.findIndex((p: any) => p && (p.role === part) && k(p.name));
      if (i >= 0 && !(part === 'destination' && x.destination.ambiguous && x.destination.ambiguous !== 'none')) { x[part].city = k(others[i].name); others.splice(i, 1); }
    }
  }
  if (x.multi_city && Array.isArray(x.multi_city.cities)) for (const c of x.multi_city.cities) { const hit = c && k(c.city); if (hit) c.city = hit; }
  // A looked-up city that is now the origin, destination or a multi-city stop isn't an "other place".
  const used = new Set([x.origin?.city, x.destination?.city, ...((x.multi_city?.cities || []).map((c: any) => c && c.city))]);
  x.other_places = others.filter((p: any) => !(p && k(p.name) && used.has(k(p.name))));
  return x;
}

/** What the traveler sees when the AI reader can't be used. Never an HTTP code (P0, 2026-11-20). */
export const AI_UNAVAILABLE_NOTE = 'Read by keywords (our AI reader was unavailable).';

/**
 * The model's reply uses sentinels for "not said" ("none", "", -1; see
 * schema.ts) because the API caps union types. Turn them back into null, so
 * applyReading() checks one shape. Readings that already use null pass through.
 */
/** P0: [{name, value, said}] → { walk_max_min, walk_said, … } (null = not said). Unknown names are dropped. */
const num = (v: string) => (v === '' ? null : Number(v));
const LIST_TO_FIELDS: Record<string, [string, string, (v: string) => any]> = {
  walk: ['walk_max_min', 'walk_said', num], stay: ['stay_max_min', 'stay_said', num], area: ['area', 'area_said', (v) => v || null],
  stops: ['max_stops', 'stops_said', num], journey: ['journey_ratio', 'journey_said', num], layover: ['max_layover_min', 'layover_said', num],
  any_hour: ['any_hour', 'times_said', (v) => v === 'true'], reviews: ['min_review', 'review_said', num],
  checked_bag: ['checked_bag', 'bags_said', (v) => v || null], short_connections: ['short_connections', 'short_connections_said', () => null],
  upgrade: ['upgrade_interest', 'upgrade_said', (v) => v === 'true'],
  seats: ['seats', 'seats_said', (v) => (v === 'choose' || v === 'any' ? v : null)], // Kamal: seat choice with the fare
};
export function prefsFromList(list: any[]): any {
  const out: any = {};
  for (const [, [field, said]] of Object.entries(LIST_TO_FIELDS)) { out[field] = null; out[said] = null; }
  out.any_hour = false;
  out.upgrade_interest = false;
  for (const item of list) {
    const m = item && LIST_TO_FIELDS[item.name];
    if (!m) continue;
    const [field, saidField, parse] = m;
    const said = typeof item.said === 'string' ? item.said : '';
    out[saidField] = said || null;
    const v = parse(typeof item.value === 'string' ? item.value.trim() : String(item.value ?? ''));
    out[field] = v;
  }
  delete out.short_connections;
  return out;
}

export function fromWire(r: any): any {
  if (!r || typeof r !== 'object') return r;
  const x = structuredClone(r);
  // Phase 2 (AQ4): the flat wire fields back into the objects the code reads.
  if (typeof x.anchor === 'string' || 'walkable' in x) { x.anchor = { said: x.anchor ?? '', walkable: x.walkable ?? 'off' }; delete x.walkable; }
  if (x.loop4 && typeof x.loop4.depart_after !== 'object') {
    const l = x.loop4;
    x.loop4 = { ...l, depart_after: { time: l.depart_after ?? '', strength: l.depart_strength ?? 'off' }, arrive_before: { time: l.arrive_before ?? '', strength: l.arrive_strength ?? 'off' } };
    delete x.loop4.depart_strength; delete x.loop4.arrive_strength;
  }
  const none = (v: any) => (v === 'none' || v === '' || v === -1 ? null : v);
  const at = (o: any, k: string) => { if (o && k in o) o[k] = none(o[k]); };
  at(x.origin, 'city');
  at(x.destination, 'city'); at(x.destination, 'ambiguous');
  for (const k of ['start', 'end', 'nights', 'window_start', 'window_end', 'window_quote']) at(x.dates, k);
  at(x.travelers, 'adults');
  if (x.travelers && Array.isArray(x.travelers.children_ages)) x.travelers.children_ages = x.travelers.children_ages.map(none);
  if (x.travelers && x.travelers.adults === 0) x.travelers.adults = null; // STAY-1, live: 0 for "not said" failed the whole reading
  at(x, 'budget_usd'); at(x, 'cabin');
  if (x.budget_usd === 0) x.budget_usd = null; // live: the model sends 0 for "no budget" and the whole reading failed validation
  if (x.dates && x.dates.nights === 0) x.dates.nights = null;
  at(x.anchor, 'said');
  at(x.hotel_class, 'min_stars'); at(x.hotel_class, 'said');
  if (x.loop4) { at(x.loop4.depart_after, 'time'); at(x.loop4.arrive_before, 'time'); at(x.loop4, 'budget_said'); }
  if (Array.isArray(x.prefs)) x.prefs = prefsFromList(x.prefs); // P0: the list form back to the object the code reads
  else if (x.prefs && typeof x.prefs === 'object') for (const k of Object.keys(x.prefs)) if (typeof x.prefs[k] !== 'boolean') at(x.prefs, k);
  if (x.multi_city) { at(x.multi_city, 'between_said'); if (Array.isArray(x.multi_city.cities)) for (const c of x.multi_city.cities) { at(c, 'nights'); if (c.nights === 0) c.nights = null; } }
  // Places as plain strings: "none" / "" = not said.
  for (const part of ['origin', 'destination']) if (x[part]) { at(x[part], 'city'); if (part === 'destination') at(x[part], 'ambiguous'); }
  return x;
}

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const mark = (m: string) => (m === 'read' || m === 'inferred' ? m : 'inferred');
const toggle = (t: string) => (t === 'soft' ? { on: true, mark: 'read', strength: 'soft' }
  : t === 'read' || t === 'inferred' ? { on: true, mark: t } : { on: false, mark: 'default' });

/**
 * PM-4: the places we can't plan for, from the model's `other_places` plus any
 * the keyword parser found that the model left out ("lisbon and rome" in lower
 * case, or a second city we do know). The keyword reading is a floor: a place
 * the traveler typed is never dropped because the model missed it. Names in
 * all lower case are shown in Title Case ("rome" → "Rome").
 */
export function mergePlaces(base: any, r: any, places: any, text = ''): Array<{ name: string; role: 'origin' | 'destination' }> {
  const title = (s: string) => (s === s.toLowerCase() ? s.replace(/(^|[\s-])(\p{L})/gu, (_m, sep, ch) => sep + ch.toUpperCase()) : s);
  const cityName = (k: string | null) => (k && places.cities[k] ? places.cities[k].name : null);
  const used = new Set([cityName(r.origin?.city), cityName(r.destination?.city)].filter(Boolean).map((n) => (n as string).toLowerCase()));
  const out: Array<{ name: string; role: 'origin' | 'destination' }> = [];
  const add = (name: unknown, role: unknown) => {
    if (typeof name !== 'string' || !name.trim()) return;
    const n = title(name.trim().slice(0, 60));
    if (used.has(n.toLowerCase()) || out.some((p) => p.name.toLowerCase() === n.toLowerCase())) return;
    out.push({ name: n, role: role === 'origin' ? 'origin' : 'destination' });
  };
  for (const p of Array.isArray(r.other_places) ? r.other_places : []) if (p) add(p.name, p.role);
  // Decision #57: Claude read the trip, so a keyword guess counts only when the traveler typed it
  // as a name (capitalized, "Rome"); lower-case guesses ("and come back" → "Come") are dropped.
  // Without the text (older callers) the keyword reading stays a floor (PM-1).
  const typedAsName = (n: string) => !text || new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(text);
  for (const p of base.unknown_places || []) if (typedAsName(p.name)) add(p.name, p.role);
  // Known cities the keyword parser read as extra destinations (keys like "porto").
  for (const k of base.extra_destinations || []) if (places.cities[k]) add(places.cities[k].name, 'destination');
  // The keyword parser's own destination, if the model put a different city there.
  const kwDest = cityName(base.destination?.value);
  if (kwDest && r.destination?.city && kwDest.toLowerCase() !== cityName(r.destination.city)!.toLowerCase()) add(kwDest, 'destination');
  return out;
}

/** The same day one year on (YYYY-MM-DD), or null when that day doesn't exist (Feb 29). */
function plusYear(iso: string): string | null {
  const next = `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;
  const t = Date.parse(next);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === next ? next : null;
}

/**
 * READ-1: the reading runs without thinking, and now and then (about 1 in 20, with the calendar line in the
 * prompt) writes this year for a month already past ("feb 20" read on 2026-11-22 as 2026-02-20). Exact dates
 * in the past fail the check below and the whole reading is lost to the keyword parser; the prompt's rule is
 * the next future occurrence, so exact dates that lie in the past, and are in the future one year on, are
 * moved one year. A window already over keeps its own fallback (the keyword window, with a note: AC134).
 */
export function nextOccurrence(d: any, today: string): any {
  const iso = (v: unknown): v is string => typeof v === 'string' && ISO.test(v);
  if (!(iso(d.start) && iso(d.end) && d.start < today)) return d;
  const s = plusYear(d.start);
  const e = plusYear(d.end);
  return s && e && s >= today ? { ...d, start: s, end: e } : d;
}

/**
 * A one-way trip read with its departure day only ("one-way to Tokyo on March 10"): the trip ends after its stops'
 * nights, and a last stop at their own place needs none (nothing is booked after the last flight; spec §1 limits).
 * Arithmetic on what the reading said, never a guess: a stop whose nights are needed and not said leaves the dates
 * as read (asked on the page, as before).
 */
function oneWayEnd(r: any, places: any): any {
  const d = r.dates || {};
  const mc = r.multi_city;
  const iso = (v: unknown): v is string => typeof v === 'string' && ISO.test(v);
  if (!mc || mc.end !== 'one_way' || !iso(d.start) || iso(d.end)) return d;
  const listed = Array.isArray(mc.cities) ? mc.cities.filter((c: any) => c && c.city in places.cities) : [];
  const stops = listed.length >= 2 ? listed : [{ city: r.destination && r.destination.city, nights: d.nights }];
  const own = Array.isArray(mc.own_places) ? mc.own_places : [];
  let nights = 0;
  for (const [i, s] of stops.entries()) {
    if (Number.isInteger(s.nights) && s.nights >= 0) nights += s.nights;
    else if (!(i === stops.length - 1 && own.includes(s.city))) return d;
  }
  if (listed.length >= 2 && Number.isInteger(d.nights) && d.nights !== nights) return d;
  const end = new Date(Date.parse(`${d.start}T00:00:00Z`) + nights * 86400000).toISOString().slice(0, 10);
  return { ...d, end, nights };
}

/** Validate the model's reading and lay it over the keyword brief. Throws on anything invalid. */
export function applyReading(base: any, r: any, places: any, today: string, opts: { multiCity?: boolean; config?: any; text?: string } = {}): any {
  const cities = places.cities;
  if (!r || typeof r !== 'object') throw new Error('not an object');
  // P0: places are plain strings now (no per-city enum in the grammar). Resolve a key, name or
  // alias to our city key; a place we don't have goes to other_places (PM-1: never dropped).
  r = structuredClone(r);
  const resolve = (v: unknown) => {
    if (v === null || v === undefined) return null;
    const t = String(v).trim().toLowerCase();
    if (t in cities) return t;
    const hit = Object.entries(cities).find(([, c]: any) => c.name.toLowerCase() === t || (c.aliases || []).includes(t));
    return hit ? hit[0] : undefined;
  };
  r.other_places = Array.isArray(r.other_places) ? r.other_places : [];
  for (const [part, role] of [['origin', 'origin'], ['destination', 'destination']] as const) {
    if (!r[part]) continue;
    const k = resolve(r[part].city);
    if (k === undefined) { r.other_places.push({ name: String(r[part].city).slice(0, 40), role }); r[part].city = null; } else r[part].city = k;
  }
  if (r.destination && r.destination.ambiguous !== null && r.destination.ambiguous !== undefined) {
    const amb = String(r.destination.ambiguous).toLowerCase();
    r.destination.ambiguous = amb in places.ambiguous ? amb : null;
  }
  if (r.multi_city && Array.isArray(r.multi_city.cities)) r.multi_city.cities = r.multi_city.cities.map((c: any) => ({ ...c, city: resolve(c && c.city) ?? c?.city }));
  // Trip model P5: the itinerary tokens (schema.ts MULTI_CITY_RULES) → the way between, own places, the end. Shape
  // only: an unknown token or a place not on the map is dropped. A reading recorded before them keeps between_mode.
  if (r.multi_city && typeof r.multi_city.itinerary === 'string') {
    const mc = r.multi_city;
    const own: string[] = [];
    const bys: string[] = [];
    for (const raw of mc.itinerary.split(';')) {
      const t = raw.trim();
      const [k, v] = t.split('=').map((x: string) => x.trim());
      const at = v ? resolve(v) : undefined;
      if (k === 'by' && ['flight', 'ground', 'self'].includes(v)) { bys.push(v); if (mc.between_mode === undefined) mc.between_mode = v; }
      else if (t === 'one_way' || t === 'no_flights') mc.end = t;
      else if (k === 'end' && typeof at === 'string') mc.end = at;
      else if (k === 'own' && typeof at === 'string') own.push(at);
    }
    if (mc.between_mode === undefined) mc.between_mode = 'none';
    if (bys.length > 1) mc.between_modes = bys; // one per hop, in trip order (applyMultiCityReading checks the count)
    mc.own_places = own;
  }

  const b = structuredClone(base);
  let windowFellBack = false;
  b.origin = r.origin.city ? { value: r.origin.city, mark: mark(r.origin.mark) } : { value: null, mark: 'default' };
  b.destination = r.destination.city
    ? { value: r.destination.city, mark: mark(r.destination.mark), ambiguous: null }
    : { value: null, mark: r.destination.ambiguous ? 'read' : 'default', ambiguous: r.destination.ambiguous };

  // Dates: exact, or a window + nights, or nothing.
  const d = nextOccurrence(oneWayEnd(r, places), today);
  if (d.start && d.end) {
    if (!ISO.test(d.start) || !ISO.test(d.end) || d.end < d.start || (d.end === d.start && d.nights !== 0) || d.start < today) throw new Error('bad dates');
    const nights = Math.round((Date.parse(d.end) - Date.parse(d.start)) / 86400000);
    b.dates = { start: d.start, end: d.end, nights, mark: 'read', nights_mark: 'read' };
  } else {
    if (d.nights !== null && !isInt(d.nights, 1, 60)) throw new Error('bad nights');
    b.dates = { start: null, end: null, nights: d.nights ?? null, mark: 'default' };
    b.dates.nights_mark = d.nights === null ? 'default' : 'read';
    // dates-fix §1: a rough window as real dates ("" from the model = none, already null here).
    if (d.window_start !== undefined && d.window_start !== null) {
      if (!ISO.test(d.window_start) || !ISO.test(d.window_end || '')) throw new Error('bad date window');
      const days = Math.round((Date.parse(d.window_end) - Date.parse(d.window_start)) / 86400000);
      if (days < 0 || days > 62 || d.window_end <= today) {
        // Loop 10 (R64, AC134): out of bounds → the keyword reading of the dates, with a note.
        b.dates = base.dates;
        windowFellBack = true;
      } else {
        const quote = typeof d.window_quote === 'string' ? d.window_quote.trim().slice(0, 80) : '';
        b.dates.window = { start: d.window_start, end: d.window_end, label: windowLabel(d.window_start, d.window_end), quote };
      }
    } else if (typeof d.window_quote === 'string' && d.window_quote.trim() && base.dates && base.dates.window) {
      // READ-1: the phrase was read as a window but no dates came with it (1 reading in 20 without thinking):
      // the keyword reading of that window, with the same note as above.
      b.dates = base.dates;
      windowFellBack = true;
    } else if (d.window_month !== undefined && d.window_month !== null) {
      // Older recordings: a month and part. Same window rules as the keyword reader.
      if (!isInt(d.window_month, 1, 12)) throw new Error('bad month');
      const words = `${d.window_part ? `${d.window_part} ` : 'in '}${MONTHS[d.window_month - 1]}`;
      b.dates.window = readWindow(words, today);
    }
  }

  const t = r.travelers || {};
  if (t.adults !== null && !isInt(t.adults, 1, 20)) throw new Error('bad adults');
  const ages = Array.isArray(t.children_ages) ? t.children_ages : [];
  if (ages.some((a: unknown) => a !== null && !isInt(a, 0, 17))) throw new Error('bad ages');
  b.travelers = { adults: t.adults ?? (ages.length ? 2 : null), children: ages, mark: t.adults === null ? 'default' : mark(t.mark), ages_missing: ages.some((a: unknown) => a === null) };

  if (r.budget_usd !== null && !isInt(r.budget_usd, 100, 1_000_000)) throw new Error('bad budget');
  if (r.cabin !== null && r.cabin !== undefined && !CABINS.includes(r.cabin)) throw new Error('bad cabin');
  // GUARD-1 (#57, Kamal: "don't try to control AI a lot"): the cabin is the model's reading ("maybe business" is the
  // upgrade pref and no cabin, by its template); code no longer overrides it.
  b.cabin = r.cabin ? { value: r.cabin, mark: 'read' } : { value: 'economy', mark: 'default' };
  b.budget = r.budget_usd ? { amount: r.budget_usd, mark: 'read' } : { amount: null, mark: 'default' };

  // Anchor: we only measure distances to each city's anchor (its main area).
  const dest = b.destination.value ? cities[b.destination.value] : null;
  b.notes = [];
  if (windowFellBack) b.notes.push('We used our usual reading of your dates.'); // Loop 10 (R64)
  b.anchor = dest ? { value: dest.anchor || dest.name, mark: 'default', said: null } : { value: null, mark: 'default', said: null };
  const said = typeof r.anchor?.said === 'string' ? r.anchor.said.trim().toLowerCase() : '';
  if (dest && said) {
    const aliases = [String(dest.anchor || '').toLowerCase(), ...(dest.anchor_aliases || [])];
    if (aliases.includes(said) || aliases.includes(said.replace(/^the /, ''))) b.anchor = { ...b.anchor, mark: 'read', said };
    else {
      b.anchor = { ...b.anchor, mark: 'inferred', said };
      b.notes.push(`Distances are measured to ${dest.anchor}, not "${r.anchor.said}".`);
    }
  }

  const tg = r.toggles || {};
  b.toggles = {
    ...b.toggles,
    nonstop_only: toggle(tg.nonstop_only),
    no_overnight: toggle(tg.no_overnight),
    checked_bags: toggle(tg.checked_bags),
    free_cancellation_only: toggle(tg.free_cancellation_only),
    separate_beds: toggle(tg.separate_beds),
    walkable: toggle(r.anchor?.walkable),
  };
  // R61 (decisions #57, #58): the trip's own walk limit and the words behind
  // it, shown on the chip. Not said → the config default applies downstream.
  // A reading without prefs (older recordings) changes nothing.
  if (r.prefs !== undefined) {
    const p = r.prefs;
    if (!p || typeof p !== 'object') throw new Error('bad prefs');
    if (p.walk_max_min !== null && !isInt(p.walk_max_min, 5, 45)) throw new Error('bad prefs');
    if (p.walk_said !== null && typeof p.walk_said !== 'string') throw new Error('bad prefs');
    if (b.toggles.walkable.on && p.walk_max_min !== null) b.toggles.walkable.max_walk_min = p.walk_max_min;
    if (b.toggles.walkable.on && p.walk_said && p.walk_said.trim()) b.toggles.walkable.said = p.walk_said.trim().slice(0, 40);
  }
  // Hotel class (Loop 1, R16). A reading without it (older recordings) keeps the keyword parser's.
  if (r.hotel_class !== undefined) {
    const hc = r.hotel_class;
    if (!hc || typeof hc !== 'object') throw new Error('bad hotel class');
    if (hc.min_stars !== null && !isInt(hc.min_stars, 1, 5)) throw new Error('bad hotel class');
    if (typeof hc.budget !== 'boolean' || (hc.budget && hc.min_stars !== null)) throw new Error('bad hotel class');
    b.toggles.hotel_class = hc.budget ? { ...defaultHotelClass(), mark: 'read', budget: true }
      : hc.min_stars !== null ? {
        on: true, mark: hc.mark === 'soft' ? 'read' : mark(hc.mark), min_stars: hc.min_stars, budget: false,
        ...(hc.soft === true || hc.mark === 'soft' ? { strength: 'soft' } : {}),
        ...(typeof hc.said === 'string' && hc.said.trim() ? { said: hc.said.trim().slice(0, 30) } : {}),
      }
      : defaultHotelClass();
  }
  // Unchecked wishes (R17): short strings, quoted back as written; they change nothing in the search.
  if (r.unchecked_wishes !== undefined) {
    if (!Array.isArray(r.unchecked_wishes)) throw new Error('bad wishes');
    b.wishes = r.unchecked_wishes.filter((w: unknown) => typeof w === 'string' && w.trim()).map((w: string) => w.trim().slice(0, 60)).slice(0, 10);
  }

  const must = Array.isArray(r.must_haves) ? r.must_haves : [];
  b.toggles.must_haves = must.length ? { on: true, mark: 'read', items: must } : { on: false, mark: 'default', items: [] };

  // Places we can't search: never dropped silently (PM-1), same copy as the keyword parser.
  const others = mergePlaces(base, r, places, opts.text || '');
  b.unknown_places = others;
  b.extra_destinations = [];
  const extraDest = others.filter((p: any) => p.role === 'destination').map((p: any) => p.name);
  const extraOrigin = others.filter((p: any) => p.role === 'origin').map((p: any) => p.name);
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  if (extraDest.length && (b.destination.value || b.destination.ambiguous)) {
    b.extra_destinations = extraDest;
    const named = [dest ? dest.name : null, ...extraDest].filter(Boolean) as string[];
    b.notes.push(`We read ${named.length} destinations: ${list(named)}.`);
  } else if (extraDest.length) {
    b.notes.push(`We couldn't find ${list(extraDest)} on our map yet. Check the spelling, or name the nearest city with an airport.`);
  }
  if (extraOrigin.length && !b.origin.value) b.notes.push(`We couldn't find ${list(extraOrigin)} as a starting point yet. Name the nearest city with an airport.`);

  applyLoop4Reading(b, r);
  if (opts.multiCity) applyMultiCityReading(b, r, places);
  applyPrefsReading(b, r, places, opts.config);
  softNonstopStaysSoft(b);
  applyQuestionsReading(b, r, opts.text);
  b.reader = 'claude'; // STOPS-1: the trip check's stops question is asked on an AI reading (the keyword fallback asks as before, AQ3)
  return finishBrief(b, places);
}

/**
 * PL follow-up to AI-6 (a): a soft nonstop wish ("nonstop wherever there is one", "nonstop if we can") never becomes
 * a hard rule through the stops limit. Live, the reading set the toggle soft and also prefs stops 0 from the same
 * words, and stops 0 is a hard check: a Lisbon + Porto search found no plans. The model reads which it is (#57);
 * code keeps the two fields from contradicting: with the toggle soft (or inferred), a stops 0 from the reading goes.
 */
export function softNonstopStaysSoft(b: any) {
  const t = b.toggles && b.toggles.nonstop_only;
  if (!t || !t.on || !isSoft(t)) return;
  if (b.prefs && b.prefs.max_stops && b.prefs.max_stops.value === 0) delete b.prefs.max_stops;
}

// ---- AI pages phase 2 (AQ1–AQ3): the questions the model picked -------------------
/**
 * The reading's `questions` → brief.ai_questions [{id, ask}]: known ids only, no
 * duplicates, at most 3. The wording must be short and hold no number the
 * traveler didn't write; otherwise our own wording for that id is used. The
 * merge with the code's required questions is in briefQuestions() (parse.js).
 * A reading without `questions` (older recordings) asks today's questions.
 */
export function applyQuestionsReading(b: any, r: any, text = '') {
  delete b.ai_questions;
  if (r.questions === undefined) return;
  if (!Array.isArray(r.questions)) throw new Error('bad questions');
  const said = new Set(String(text).match(/\d+/g) || []);
  const out: Array<{ id: string; ask: string | null; ask_as?: string }> = [];
  for (const q of r.questions) {
    if (!q || !QUESTION_IDS.includes(q.id) || out.some((o) => o.id === q.id)) continue; // AQ3: unknown or duplicate → dropped
    let ask = typeof q.ask === 'string' ? q.ask.trim() : '';
    if (!ask || ask.length > 90 || (ask.match(/\d+/g) || []).some((n: string) => !said.has(n))) ask = '';
    out.push({ id: q.id, ask: ask || null, ...(q.ask_as === 'popup' ? { ask_as: 'popup' } : {}) }); // ASK-1: popup or chat, the AI's call
  }
  b.ai_questions = out.slice(0, 3);
}

// ---- Loop 10 (R63–R67): the traveler's own limits, one block ----------------------
/**
 * The reading's `prefs` → brief.prefs (value, quote, source 'claude'), bounded by
 * src/curation/prefs.js. Out of bounds → our usual value, with a note. An area →
 * the stay anchor (distances, chips, R20), only from the city's own list. A
 * reading without `prefs` (older recordings) sets none.
 */
export function applyPrefsReading(b: any, r: any, places: any, config: any) {
  if (r.prefs === undefined) return;
  if (!r.prefs || typeof r.prefs !== 'object') throw new Error('bad prefs');
  const cityKey = b.destination.value;
  const anchorName = b.anchor && b.anchor.value;
  const { prefs, notes } = checkPrefs(r.prefs, { config, places, cityKey, anchorName, source: 'claude' });
  b.prefs = prefs;
  b.notes.push(...notes);
  if (prefs.area) b.anchor = { value: prefs.area.name, mark: 'inferred', said: prefs.area.said };
  if (prefs.checked_bag && prefs.checked_bag.value === 'yes') b.toggles.checked_bags = { on: true, mark: 'read' };
  // R64, row 11: the minimum connection is a safety floor.
  if (typeof r.prefs.short_connections_said === 'string' && r.prefs.short_connections_said.trim()) b.notes.push(MIN_CONNECTION_NOTE);
}

// ---- Loop 7a: multi-city (decision #52), one block ------------------------------
/**
 * Two supported cities in order → the 2-city brief (`cities`, `between`), the same
 * shape the keyword parser makes. 3+ cities stay "not supported yet". How to
 * travel between them is recorded only when the text says it; otherwise
 * finishBrief asks (Kamal, #52). A reading without the block keeps the
 * keyword parser's reading.
 */
export function applyMultiCityReading(b: any, r: any, places: any) {
  const mc = r.multi_city;
  if (mc === undefined) return;
  if (!mc || !Array.isArray(mc.cities) || !['none', 'flight', 'ground', 'self'].includes(mc.between_mode)) throw new Error('bad multi_city');
  const cities = mc.cities.filter((c: any) => c && c.city in places.cities);
  if (cities.some((c: any) => c.nights !== null && !isInt(c.nights, 0, 21))) throw new Error('bad multi_city nights');
  delete b.cities;
  delete b.between;
  delete b.unsupported_reason;
  applyItinerary(b, mc, cities, places);
  if (cities.length < 2) return;
  const names = cities.map((c: any) => places.cities[c.city].name);
  // Its cities are planned, not "other places": drop them from the PM-1 list and note.
  b.extra_destinations = b.extra_destinations.filter((n: string) => !names.includes(n));
  b.notes = b.notes.filter((n: string) => !/^We read \d+ destinations/.test(n));
  if (cities.length > MAX_CITIES) {
    // Trip model P5: up to 4 stops (decision 122).
    b.extra_destinations = [...names.slice(1), ...b.extra_destinations];
    b.unsupported_reason = 'cities';
    b.notes.push(`Up to ${MAX_CITIES} cities for now.`);
    return;
  }
  if (b.destination.value !== cities[0].city) b.destination = { value: cities[0].city, mark: 'read', ambiguous: null };
  // A one-way trip ending at their own place: that last stop's nights, not said, are 0 (nothing is booked after the
  // last way there; the same arithmetic as oneWayEnd above).
  const lastKey = cities[cities.length - 1].city;
  if (b.trip_end === 'none' && (b.own_stays || []).includes(lastKey) && cities[cities.length - 1].nights === null) cities[cities.length - 1] = { ...cities[cities.length - 1], nights: 0 };
  b.cities = cities.map((c: any) => ({
    value: c.city, nights: c.nights, mark: c.nights === null ? 'default' : 'read',
    anchor: { value: places.cities[c.city].anchor || places.cities[c.city].name, mark: 'default' },
  }));
  if (!b.dates.start && cities.every((c: any) => c.nights !== null)) b.dates.nights = cities.reduce((n: number, c: any) => n + c.nights, 0);
  const said = typeof mc.between_said === 'string' && mc.between_said.trim() ? mc.between_said.trim().slice(0, 60) : null; // P0: no longer in the schema
  // The way read applies to every hop (the text says it once), or one way per hop in trip order when the text gives
  // each ("fly to Lisbon, train to Porto, then fly to Barcelona"); none read: each hop is asked (R47).
  const perHop = Array.isArray(mc.between_modes) && mc.between_modes.length === cities.length - 1 ? mc.between_modes : null;
  b.between = cities.slice(1).map((_: any, i: number) => {
    const m = perHop ? perHop[i] : mc.between_mode;
    return m === 'none' ? { mode: null, mark: 'default', said: null } : { mode: m, mark: 'read', said };
  });
}

/**
 * Trip model P5 (decision 122): the itinerary's shape from the reading, types only (the AI interprets the words):
 * own places (stops with no hotel), no flight there (stay-only), one-way, or ending elsewhere (open-jaw).
 * A reading without these fields (older recordings) keeps today's round trip.
 */
function applyItinerary(b: any, mc: any, cities: any[], places: any) {
  delete b.own_stays;
  delete b.trip_start;
  delete b.trip_end;
  const stops = cities.length >= 2 ? cities.map((c: any) => c.city) : [b.destination.value];
  const own = (Array.isArray(mc.own_places) ? mc.own_places : []).filter((k: any) => typeof k === 'string' && stops.includes(k));
  if (own.length) b.own_stays = [...new Set(own)];
  if (mc.end === 'no_flights') b.trip_start = 'none';
  else if (mc.end === 'one_way') b.trip_end = 'none';
  else if (typeof mc.end === 'string' && mc.end in places.cities && mc.end !== (b.origin && b.origin.value) && mc.end !== stops[stops.length - 1]) b.trip_end = mc.end;
}

// ---- Loop 4 (spec R25–R27), one block so it merges cleanly ---------------------
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const timeToggle = (t: any, current: any) => {
  if (!t || t.strength === 'off' || t.time === null) return { ...current, on: false, mark: 'default' };
  if (!HHMM.test(t.time) || !['read', 'soft', 'inferred'].includes(t.strength)) throw new Error('bad flight time');
  return { on: true, mark: t.strength === 'inferred' ? 'inferred' : 'read', value: t.time, ...(t.strength === 'soft' ? { strength: 'soft' } : {}) };
};

/**
 * Times, budget forms and soft must-haves from the model's `loop4` block. A
 * reading without it (older recordings) keeps the keyword parser's values.
 */
export function applyLoop4Reading(b: any, r: any) {
  const l = r.loop4;
  if (l === undefined) return;
  if (!l || typeof l !== 'object') throw new Error('bad loop4');
  b.toggles.depart_after = timeToggle(l.depart_after, b.toggles.depart_after);
  b.toggles.arrive_before = timeToggle(l.arrive_before, b.toggles.arrive_before);
  const said = typeof l.budget_said === 'string' ? l.budget_said.trim().slice(0, 40) : '';
  if (l.budget_kind === 'per_person' && b.budget.amount) {
    // R27: "$1,500 per person" → × travelers, a guess, with a note.
    const party = (b.travelers.adults || 0) + b.travelers.children.length;
    if (party > 0) {
      const total = b.budget.amount * party;
      b.notes.push(`We read "${said || `$${b.budget.amount.toLocaleString('en-US')} per person`}" as $${total.toLocaleString('en-US')} for ${party}.`);
      b.budget = { amount: total, mark: 'inferred' };
    }
  } else if (l.budget_kind === 'per_night') {
    // Not a trip budget: an R17 note quoting it.
    b.budget = { amount: null, mark: 'default' };
    if (said && !b.wishes.includes(said)) b.wishes.push(said);
  } else if (!['none', 'total'].includes(l.budget_kind)) throw new Error('bad budget kind');
  const soft = Array.isArray(l.soft_must_haves) ? l.soft_must_haves : [];
  const mh = b.toggles.must_haves;
  if (mh && mh.on) {
    mh.soft_items = soft.filter((i: string) => mh.items.includes(i));
    if (mh.soft_items.length === mh.items.length && mh.items.length) mh.mark = 'inferred';
  }
}

/** PLACE-1: a destination too broad or unclear ("Spain") is asked about in the lookup's own words, not called unknown. */
function askWhichPlace(brief: any, asks: Record<string, string>) {
  const qs = (brief.unknown_places || []).filter((p: any) => p.role === 'destination').map((p: any) => asks[lower(p.name)]);
  if (!qs.length || qs.some((q: any) => !q)) return;
  const at = brief.notes.findIndex((n: string) => /^We couldn't find .* on our map yet\./.test(n));
  if (at >= 0) brief.notes.splice(at, 1, ...new Set(qs));
}

/**
 * RESORT-2 (Kamal, live: "Nassau … in the Bahamas" read as two places, so the resort wish was dropped): names the decision
 * judged to be only the wider area of this trip's stay leave the reading's other places and the keyword reading's.
 * Never the trip's own place, and never when the reading has no place of its own.
 */
export function dropWider(base: any, r: any, wider: string[], places: any): { base: any; reading: any } {
  const dest = r && r.destination && typeof r.destination.city === 'string' ? r.destination.city : '';
  if (!wider.length || !dest || dest === 'none') return { base, reading: r };
  const own = norm((places.cities[knownCity(places, dest) || ''] || {}).name || dest);
  const gone = new Set(wider.map(norm).filter((w) => w !== own && w !== norm(dest)));
  const is = (v: unknown) => typeof v === 'string' && gone.has(norm(v));
  const city = (k: unknown) => (typeof k === 'string' && places.cities[k] ? places.cities[k].name : k);
  const reading = { ...r, other_places: (Array.isArray(r.other_places) ? r.other_places : []).filter((p: any) => !(p && is(city(p.name)) || p && is(p.name))) };
  // Nassau + Bahamas is one stop, never a 2-place trip; two real stops are never touched.
  if (r.multi_city && Array.isArray(r.multi_city.cities)) reading.multi_city = { ...r.multi_city, cities: r.multi_city.cities.filter((c: any) => !(c && (is(c.city) || is(city(c.city))))) };
  return {
    reading,
    base: {
      ...base,
      unknown_places: (base.unknown_places || []).filter((p: any) => !(p && p.role === 'destination' && is(p.name))),
      extra_destinations: (base.extra_destinations || []).filter((x: any) => !(is(x) || is(city(x)))),
      ...(base.destination && is(city(base.destination.value)) ? { destination: { value: null, mark: 'default', ambiguous: null } } : {}),
      notes: (base.notes || []).filter((n: string) => !/^We read \d+ destinations/.test(n)),
    },
  };
}

export async function readTrip(text: string, today: string, deps: { settings: Settings; budget: Budget; fetch: FetchLike; places: any; config?: any; data?: { places: any; airports: any }; store?: Store | null; profile?: string }): Promise<IntakeResult> {
  const opts = { multiCity: deps.settings.multiCity === true, config: deps.config || defaultConfig, text }; // Loop 7: ITINERA_MULTI_CITY; Loop 10: our usual values for prefs notes
  const base = parseTrip(text, deps.places, today, opts);
  base.reader = 'keywords'; // Loop 10 (R67): replaced by 'claude' when the AI reading is used
  const started = Date.now();
  if (!deps.settings.searchEnabled) return { brief: base, source: 'keywords', usd: 0, ms: Date.now() - started, note: 'Paid calls are off; read by keywords.' };
  if (!deps.settings.keys.anthropic) return { brief: base, source: 'keywords', usd: 0, ms: Date.now() - started, note: 'No Anthropic key; read by keywords.' };

  // RESORT-1: the kind of stay and the resort areas, read beside the trip (its template is full); never waited for long.
  const styling = readStayStyle(text, { settings: deps.settings, budget: deps.budget, fetch: deps.fetch }).catch(() => ({ style: null, usd: 0 }));
  const llm = await readWithHaiku(text, today, deps.places, deps);
  if (!llm.ok) {
    console.warn(`[intake] Claude not used: ${llm.reason}`);
    return { brief: base, source: 'keywords', usd: llm.usd + (await styling).usd, ms: llm.ms, note: AI_UNAVAILABLE_NOTE, reason: llm.reason };
  }
  // Any city: look up the cities the reading names that we don't have yet (a few cents a
  // thousand, once per city), then read the brief with them in the list.
  let reading = fromWire(llm.reading);
  const styled = await styling;
  let usd = llm.usd + styled.usd;
  let learned: Learned | undefined;
  let asks: Record<string, string> = {};
  // RESORT-2: the one decision (what the stay is about, its region, its gateway airport) settles the place of a resort
  // trip: the wider area is not another stop, and a place we don't have comes with its airport and areas (no lookup).
  const d = styled.style;
  const cleaned = dropWider(base, reading, widerNames(d), deps.places);
  reading = cleaned.reading;
  let unknown = deps.data ? unknownCityNames(reading, deps.places) : [];
  const named = (v: any) => (typeof v === 'string' ? norm(v) : '');
  const isPlace = !d ? undefined : unknown.find((n) => norm(d.place || '') === norm(n)) || unknown.find((n) => named(reading.destination && reading.destination.city) === norm(n) && (d.wider || []).some((w) => norm(w) === norm(n)));
  if (d && isPlace && deps.data) {
    if (d.intent === 'resort' && d.ask) {
      asks[lower(isPlace)] = d.ask; // several regions fit: one short question, never a dead end
      unknown = unknown.filter((n) => n !== isPlace);
    } else {
      const raw = placeFromStyle(d);
      const l = raw ? await learnPlace(raw, d.place!, { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, store: deps.store, data: deps.data }) : null;
      if (l && l.key) {
        usd += l.usd;
        reading = placeLearned(reading, { [lower(isPlace)]: l.key });
        if (Object.keys(l.added.cities).length) learned = l.added;
        unknown = unknown.filter((n) => n !== isPlace);
      }
    }
  }
  // (A resort trip's decision already names the airport its flights use: nothing to look up again.)
  const stale = deps.data && !(d && d.intent === 'resort' && d.gateway) ? staleDestinations(reading, deps.places).filter((n) => !unknown.includes(n)) : [];
  if ((unknown.length || stale.length) && deps.data) {
    const l = await learnCities([...unknown, ...stale], { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, store: deps.store, data: deps.data });
    usd += l.usd;
    asks = { ...asks, ...l.asks };
    if (Object.keys(l.keys).length) reading = placeLearned(reading, l.keys);
    // A place neither the decision nor the lookup could settle: the decision's question, when it has one.
    if (d && d.ask && isPlace && l.failed.includes(isPlace) && !asks[lower(isPlace)]) asks[lower(isPlace)] = d.ask;
    if (Object.keys(l.added.cities).length) learned = learned ? { cities: { ...learned.cities, ...l.added.cities }, airports: { ...learned.airports, ...l.added.airports }, entry: { ...(learned.entry || {}), ...(l.added.entry || {}) } } : l.added;
  }
  try {
    let brief = applyReading(cleaned.base, reading, deps.places, today, opts);
    brief.reader = 'claude';
    askWhichPlace(brief, asks);
    // HOTEL-1: where they want to stay, when it is not one of the city's areas ("the suburbs", "near the beach"):
    // Claude places it (one short call), code checks it is in this city; the page shows it and the chat can change it.
    // RESORT-2: one stay-location decision per trip: a resort trip's stay region is never narrowed by a second call.
    brief = withStayStyle(brief, d, deps.places);
    const words = d && d.intent === 'resort' ? null : unmatchedStayWords(brief, reading);
    if (words && !brief.cities) {
      const a = await resolveStayArea(words, brief.destination.value, { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, places: deps.places });
      usd += a.usd;
      if (a.area) brief = withStayArea(brief, a.area);
    }
    return { brief, source: 'claude', usd, ms: Date.now() - started, note: null, ...(learned ? { learned } : {}) };
  } catch (e: any) {
    console.warn(`[intake] Claude's reading failed validation: ${e.message}`);
    // STAY-1 (live, Aruba): the stay decision was made and is sound on its own; the keyword reading keeps it (and the place
    // it settled), or a resort trip is searched as a city trip with nothing judged.
    let kept = base;
    try { kept = withStayStyle(dropWider({ ...parseTrip(text, deps.places, today, opts), reader: 'keywords' }, reading, widerNames(d), deps.places).base, d, deps.places); } catch { /* the keyword reading as it is */ }
    return { brief: kept, source: 'keywords', usd, ms: Date.now() - started, note: AI_UNAVAILABLE_NOTE, reason: `validation: ${e.message}`, ...(learned ? { learned } : {}) };
  }
}
