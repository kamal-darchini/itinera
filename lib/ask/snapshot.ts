// Ask Itinera (a): the snapshot the model sees every message, built on the server from trusted data
// (the stored run for run_id; a browser brief only for Home and Check your trip, where no run exists
// yet, and then only its plain fields after type checks). Same shape on every screen, empty parts
// left out, keys in a fixed order. The traveler can ask about anything on the page (Kamal), so the
// page's own digest comes too (src/ui/chat.js askPageDigest: every section in page order, the
// flights and hotels it lists by id, its other lines as plain text, and what is in view); our facts
// for every listed id go in once, keyed by id. A size cap trims the least relevant parts first;
// the tools give full details on demand. No raw provider payloads, no HTML.

import { styleWant, nearAreaText } from '../../src/curation/style.js';
import { hasScore, tierCost, sleepsUnstated } from '../../src/curation/checks.js';
import { bathroomNote } from '../../src/curation/present.js';
import { gatewayOf, stayAreaText } from '../../src/curation/prefs.js';
import { placeAirportsOf, groundText, noFlightsOf, arrivalOf } from '../../src/curation/airport.js';
export const SNAP_MAX = { flights: 4, hotels: 8, plans: 3, turns: 6, turnChars: 600, words: 600, earlier: 900 };
export const ASK_SCREENS = ['home', 'trip', 'plans', 'plan'] as const;
export type AskScreen = (typeof ASK_SCREENS)[number];

const MARK_WORD: Record<string, string> = { read: 'said', said: 'said', inferred: 'guessed', default: 'default', set: 'set' };
const known = (v: any) => v !== undefined && v !== null && v !== 'missing' && v !== '';
const str = (v: any, max = 80) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const fin = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mark = (m: any) => MARK_WORD[m] || 'default';
const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

/** Every flight and hotel of a stored result, by id (a 1-city result: flights + stays per window). */
export function resultPool(result: any) {
  const flights = new Map<string, any>();
  const hotels = new Map<string, any>();
  if (!result || typeof result !== 'object') return { flights, hotels };
  for (const f of [...(result.flights || []), ...(result.upgrade_flights || [])]) if (f && f.id && !flights.has(String(f.id))) flights.set(String(f.id), f);
  for (const list of Object.values(result.stays_by_window || {})) for (const s of (list as any[]) || []) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  for (const s of result.stays || []) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  // A 2-city result: each leg's flights, each city's stays.
  for (const l of result.legs || []) for (const f of (l && l.flights) || []) if (f && f.id && !flights.has(String(f.id))) flights.set(String(f.id), f);
  for (const c of result.cities || []) {
    const lists = Array.isArray(c && c.stays) ? [c.stays] : Object.values((c && c.stays) || {});
    for (const list of lists) for (const s of (list as any[]) || []) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  }
  for (const p of result.plans || []) {
    for (const f of Array.isArray(p.flights) ? p.flights : [p.flight]) if (f && f.id && !flights.has(String(f.id))) flights.set(String(f.id), f);
    for (const s of Array.isArray(p.stays) ? p.stays : [p.stay]) if (s && s.id && !hotels.has(String(s.id))) hotels.set(String(s.id), s);
  }
  return { flights, hotels };
}

/** The stays a flight's window offers (the hotels a plan with that flight can use). */
export function staysForFlight(result: any, f: any): any[] {
  const k = f && f.stay_window && f.stay_window.key;
  const list = k && result && result.stays_by_window ? result.stays_by_window[k] : null;
  return Array.isArray(list) ? list : (result && result.stays) || [];
}

const dirOf = (d: any) => clean({
  from: str(d.from, 4), to: str(d.to, 4), dep: str(d.dep, 16), arr: str(d.arr, 16), stops: fin(d.stops), journey_min: fin(d.journey_min),
  layovers: (d.layovers || []).map((l: any) => clean({ airport: str(l.airport, 4), min: fin(l.minutes), terminal_change: l.terminal_change === true ? true : null, airport_change: l.airport_change === true ? true : null })),
});

/** B5: the fare's standing in words, or null for a fare that wasn't checked and isn't flagged (hotels too). */
export const fareStatus = (f: any): string | null => (f && f.price_unconfirmed === true ? 'not confirmed by the airline'
  : f && f.fare_check === 'verified' ? 'confirmed by the airline' : f && f.fare_check === 'changed' ? "updated to the airline's price" : null);

/** One flight as the model sees it. tags: the plan keys it is part of. */
export function flightFacts(f: any, tags: string[] = []) {
  const dirs = (f.directions || []).map(dirOf);
  return clean({
    id: String(f.id), airline: str(f.airline, 40), out: dirs[0] || null, back: dirs[1] || null,
    price: fin(f.total), bags: f.bags ? clean({ status: str(f.bags.status, 20), checked_included: f.bags.checked_included === true }) : null,
    cabin: str(f.cabin_found || f.cabin || f.provider_cabin, 20), checks_missed: (f.failures || []).map(String), tags,
    // B5 fare truth (lib/fare-check.ts): whether the airline confirmed this fare; the chat never states an unconfirmed one as firm.
    fare: fareStatus(f), fare_was: f.fare_check === 'changed' ? fin(f.fare_was) : null,
  });
}

/** One hotel as the model sees it. */
export function hotelFacts(s: any, tags: string[] = []) {
  return clean({
    id: String(s.id), name: str(s.name, 60), area: known(s.area) ? str(s.area, 40) : null, stars: fin(s.stars),
    rating10: hasScore(s) ? fin(s.review.score10) : null, reviews: s.review ? fin(s.review.count) : null,
    // STAY-1: what the source doesn't say is said as such, never guessed.
    ...(hasScore(s) ? {} : { rating: 'no score' }), ...(bathroomNote(s) ? { bathroom: 'not stated' } : {}), ...(sleepsUnstated(s) ? { sleeps: 'not stated' } : {}),
    walk_min: fin(s.walk_min), to_anchor_min: fin(s.minutes_to_anchor), to_anchor_by: str(s.anchor_mode, 10),
    free_cancellation: s.cancellation ? s.cancellation.free === true : null,
    // RESORT-1: what it was judged to be, and how far it is from the stay area on a spread-out trip (never minutes to a centre).
    ...(Array.isArray(s.stay_kinds) ? { kinds_ai: s.stay_kinds.map(String) } : {}), ...(s.near_area ? { near: nearAreaText(s), to_anchor_min: null, to_anchor_by: null, walk_min: null } : {}),
    price: fin(s.total), nights: fin(s.nights), checks_missed: (s.failures || []).map(String), tags,
  });
}

/** The brief's plain fields, with how each was decided (said / guessed / default / set) and the traveler's words. */
/**
 * UX-2 (H7, decision #100): once the flights are on screen, the nights are the hotel nights the page shows (an
 * overnight flight out takes one): `stays` from the page (one per city, in trip order) replace the brief's nights,
 * and the nights asked stay beside them only where they differ (asked_nights), so the chat says the page's number.
 */
/** SWAP-1: the trip on the page in plain words, from the brief (code-made): "Lisbon (4 nights) then Porto (3 nights)" or "Porto only (7 nights)". */
export function tripShape(brief: any, places: any): string {
  if (!brief || typeof brief !== 'object') return '';
  const name = (k: any) => String(places?.cities?.[k]?.name || k || '');
  const n = (x: any) => (Number.isInteger(x) ? ` (${x} night${x === 1 ? '' : 's'})` : '');
  if (Array.isArray(brief.cities) && brief.cities.length > 1) return brief.cities.map((c: any) => `${name(c.value)}${n(c.nights)}`).join(' then ');
  return brief.destination && brief.destination.value ? `${name(brief.destination.value)} only${n(brief.dates && brief.dates.nights)}` : '';
}

export function briefFacts(b: any, places: any, stays: Stay[] | null = null) {
  if (!b || typeof b !== 'object') return null;
  const city = (f: any) => {
    const k = f && typeof f.value === 'string' ? f.value : '';
    const c = k ? places?.cities?.[k] : null;
    // PLACES-3: a wider place (a region, a country…) as the lookup read it: its base town and airport, a guess they can change.
    const read = c && typeof c.reading === 'string' && c.reading ? { read_as: str(`${str(c.kind, 20)}: ${c.reading}`, 150), read_as_is_our_guess: true } : {};
    return k ? clean({ key: k, name: str(c?.name || k, 40), mark: mark(f.mark), ...read }) : null;
  };
  const d = b.dates || {};
  const t = b.travelers || {};
  const toggles = Object.entries(b.toggles || {}).filter(([, v]: any) => v && v.on === true).map(([k]) => k).sort();
  const multi = Array.isArray(b.cities) && b.cities.length > 1;
  const shown = stays && stays.length === (multi ? b.cities.length : 1) ? stays : null;
  const hotel = shown ? shown.reduce((t, x) => t + x.nights, 0) : null;
  return clean({
    // SWAP-1: the trip on the page in plain words (cities in order, with nights), so a reply never claims another one.
    trip: str(tripShape(b, places), 120) || null,
    from: city(b.origin), to: city(b.destination),
    cities: multi ? b.cities.map((c: any, i: number) => clean({ key: str(c.value, 40), nights: shown ? shown[i].nights : fin(c.nights), hotel_dates: shown ? `${shown[i].check_in} to ${shown[i].check_out}` : null, asked_nights: shown && fin(c.nights) !== null && fin(c.nights) !== shown[i].nights ? fin(c.nights) : null })) : null,
    dates: d.start ? clean({ start: str(d.start, 10), end: str(d.end, 10), nights: hotel ?? fin(d.nights), ...(shown ? { nights_are: 'hotel nights, as the page shows them', land: shown[0].check_in } : {}), mark: mark(d.mark), window: d.window ? clean({ from: str(d.window.from || d.window.start, 10), to: str(d.window.to || d.window.end, 10) }) : null }) : null,
    travelers: Number.isInteger(t.adults) ? clean({ adults: t.adults, children_ages: Array.isArray(t.children) ? t.children.filter((a: any) => Number.isInteger(a)) : [], mark: mark(t.mark) }) : null,
    cabin: b.cabin ? clean({ value: str(b.cabin.value, 20), mark: mark(b.cabin.mark) }) : null,
    budget_usd: b.budget && fin(b.budget.amount) ? clean({ value: b.budget.amount, mark: mark(b.budget.mark) }) : null,
    stay_near: b.anchor && b.anchor.value ? clean({ value: str(b.anchor.value, 40), mark: mark(b.anchor.mark), ...(b.prefs && b.prefs.area && b.prefs.area.ai ? { radius_km: fin(b.prefs.area.radius_km), avoid_core_km: fin(b.prefs.area.avoid_core_km) || null } : {}) }) : null,
    toggles_on: toggles.filter((k: string) => k !== 'stay_style'),
    stay_style: styleWant(b) ? clean({ kind: styleWant(b).kind, only: styleWant(b).strength === 'hard', our_guess: styleWant(b).lean === true || null }) : null,
    // RESORT-2: two separate facts of a resort trip: hotels by region, flights by its airport.
    ...(gatewayOf(b) ? { hotels_searched_in: str(stayAreaText(b.prefs.area), 80), flights_go_to: gatewayOf(b).airport } : {}),
    // NOAIR-1: a place with no airport of its own: flights to the chosen (or the AI's closest) airport, hotels in the place.
    ...noAirportFacts(b, places),
    ...noFlightsFacts(b, places),
    ...biggerAirportsFacts(b, places),
    // GUARD-1: other places read from their words, and a trip outside the hard limits, as facts the model explains.
    other_places: Array.isArray(b.extra_destinations) && b.extra_destinations.length ? b.extra_destinations.slice(0, 4).map((x: any) => str(x, 40)) : null,
    cant_plan_yet: typeof b.unsupported === 'string' && b.unsupported ? str(b.unsupported, 20) : null,
    wishes: Array.isArray(b.wishes) ? b.wishes.slice(0, 8).map((w: any) => str(typeof w === 'string' ? w : w && (w.key || w.label), 30)).filter(Boolean) : [],
    words: str(b.text, SNAP_MAX.words),
  });
}

export type Picked = { flight_id?: string; hotel_id?: string; plan_key?: string; open_step?: string; flight_filters?: string[]; hotel_filters?: string[]; hotel_sort?: string };
export type Turn = { role: 'traveler' | 'itinera'; text: string };
/** A change made from the chat on this trip (kept in the tab): what it was and how it is undone. */
export type Change = { when: string; what: string; kind: 'swap' | 'filter' | 'brief' | 'trip' | 'view' | ''; run_id: string; from_run: string };
/** What the page drew (src/ui/chat.js askPageDigest): sections in page order, card ids, plain lines. */
/** trade: the card's trade-off line against the cheapest card beside it (approved backlog 5), as drawn. */
export type PageItem = { kind: 'flight' | 'hotel'; id: string; text?: string; trade?: string; in_view?: boolean };
export type PageSection = { title: string; in_view?: boolean; items: PageItem[]; items_more?: number; lines: string[]; lines_more?: number };
/** The one page's sections as arranged (docs/design/one-page.md §6), sent only with ITINERA_ONE_PAGE. */
export type Arrangement = { sections: { id: string; hidden?: boolean; folded?: boolean; open?: boolean }[]; on_demand: string[]; book?: boolean; grids?: Grid[] };
/** Approved item 6: one card grid of the page (src/ui/app.js opGridsDigest): on screen or not, who arranged it, its groups. */
export type Grid = { id: string; shown?: boolean; arranged: 'ai' | 'chat' | 'default'; groups: { title: string; cards: number; folded?: boolean }[] };
/** One control the page drew (src/ui/act.js pageControls): what `act` can do on the page, by ref. */
export type Control = { ref: string; kind: string; label: string; where?: string; state?: string[]; effect?: '' | 'paid' | 'confirm' | 'external'; in_view?: boolean; options?: string[] };
export const CONTROL_KINDS = ['button', 'link', 'checkbox', 'radio', 'select', 'input', 'tab', 'disclosure', 'row'] as const;
export const CONTROL_REF_RE = /^[a-z][0-9a-z]{6}(~\d{1,2})?$/;
export const CONTROLS_MAX = 160;
export type Page = { sections: PageSection[]; in_view: { section: string; ids: string[] } | null; arrangement?: Arrangement; controls?: Control[] };

/** The controls from the browser, checked: refs, kinds, short plain text only. */
export function cleanControls(list: any): Control[] {
  if (!Array.isArray(list)) return [];
  const text = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const seen = new Set<string>();
  const out: Control[] = [];
  for (const c of list.slice(0, 400)) {
    if (!c || typeof c.ref !== 'string' || !CONTROL_REF_RE.test(c.ref) || seen.has(c.ref) || !(CONTROL_KINDS as readonly string[]).includes(c.kind)) continue;
    seen.add(c.ref);
    const state = (Array.isArray(c.state) ? c.state : []).map((x: any) => text(x, 40)).filter(Boolean).slice(0, 6);
    const effect = ['paid', 'confirm', 'external'].includes(c.effect) ? c.effect : '';
    const options = c.kind === 'select' && Array.isArray(c.options) ? c.options.map((x: any) => text(x, 30)).filter(Boolean).slice(0, 12) : [];
    out.push({ ref: c.ref, kind: c.kind, label: text(c.label, 80) || c.kind, ...(text(c.where, 40) ? { where: text(c.where, 40) } : {}), ...(state.length ? { state } : {}), ...(effect ? { effect } : {}), ...(c.in_view === true ? { in_view: true } : {}), ...(options.length ? { options } : {}) });
    if (out.length >= CONTROLS_MAX) break;
  }
  return out;
}

/**
 * The controls as the model reads them: grouped by where they sit, one short line each
 * ("b3uu5pr button: Details: Casa Graça [expanded] {paid}"). Out-of-view groups go first when it must be cut.
 */
export function controlsDigest(list: Control[], max = CONTROLS_MAX): Record<string, string[]> {
  const keep = list.length <= max ? list : [...list.filter((c) => c.in_view || c.effect), ...list.filter((c) => !c.in_view && !c.effect)].slice(0, max);
  const out: Record<string, string[]> = {};
  for (const c of list) {
    if (!keep.includes(c)) continue;
    const line = `${c.ref} ${c.kind}: ${c.label.slice(0, 60)}${c.state && c.state.length ? ` [${c.state.join(', ')}]` : ''}${c.options && c.options.length ? ` (options: ${c.options.join(' | ')})` : ''}${c.effect ? ` {${c.effect}}` : ''}`;
    (out[c.where || 'page'] = out[c.where || 'page'] || []).push(line);
  }
  return out;
}

const SEC_RE = /^[a-z][a-z0-9_-]{0,40}$/;
/** NOAIR-1: the place has no airport: where the flights go (chosen or not yet), the airports offered, where the hotels are. */
function noAirportFacts(b: any, places: any): Record<string, any> {
  const p = placeAirportsOf(b, places);
  if (!p) return {};
  const chosen = gatewayOf(b, places);
  const txt = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[<>]/g, ' ').slice(0, max) : '');
  return {
    place_has_no_airport: true, hotels_searched_in: txt(p.city.name, 60),
    // PLACES-3 / #129: a wider place (a region…) is not short of airports: these are its gateways; the page asks which before any search.
    ...(p.city.reading ? { airports_are: 'the gateways of a wider place, best first; the page asks which one before any search' } : {}), flights_go_to: (chosen || p.options[0]).airport, airport_chosen_by_traveler: Boolean(chosen),
    // The ride is the AI's estimate (say so); its minutes are here as a number, so the facts check vouches for them.
    airports_offered: p.options.map((o: any) => ({ airport: txt(`${o.city} (${o.airport})`, 70), ...(groundText(o) ? { ride_minutes_ai_estimate: o.minutes, ride: txt(groundText(o), 40) } : {}) })),
  };
}

/**
 * NOAIR-4: a place with its own (small) airport, before any failed search: its airport, searched first, and the bigger
 * airports nearby with the AI's ground times, so "which is closer to Zaragoza?" is answered from the stored facts.
 */
function biggerAirportsFacts(b: any, places: any): Record<string, any> {
  if (!b || !b.destination || (Array.isArray(b.cities) && b.cities.length > 1) || placeAirportsOf(b, places) || noFlightsOf(b, places) || gatewayOf(b, places)) return {};
  if (Array.isArray(b.no_flights) && b.no_flights.length) return {};
  const city = places && places.cities ? places.cities[b.destination.value] : null;
  const alts = city && !city.no_airport && Array.isArray(city.alt_airports) ? city.alt_airports : [];
  if (!alts.length) return {};
  const txt = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[<>]/g, ' ').slice(0, max) : '');
  return {
    own_airport_searched_first: txt(city.airport, 3),
    bigger_airports_nearby: alts.map((o: any) => ({ airport: txt(`${o.city} (${o.airport})`, 70), ...(groundText(o) ? { ride_minutes_ai_estimate: o.minutes, ride: txt(groundText(o), 40) } : {}) })),
  };
}

/** NOAIR-2: no flights reached the trip's airport on its dates: the airports tried and the ones offered; or, once switched, where they land. */
function noFlightsFacts(b: any, places: any): Record<string, any> {
  const txt = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[<>]/g, ' ').slice(0, max) : '');
  const p = noFlightsOf(b, places);
  if (p) {
    return {
      no_flights_to: p.tried, hotels_searched_in: txt(p.city.name, 60),
      airports_offered: p.options.map((o: any) => ({ airport: txt(`${o.city} (${o.airport})`, 70), ...(groundText(o) ? { ride_minutes_ai_estimate: o.minutes, ride: txt(groundText(o), 40) } : {}) })),
    };
  }
  const a = Array.isArray(b?.no_flights) && b.no_flights.length ? arrivalOf(b, places) : null;
  return a ? { no_flights_to: b.no_flights, flights_now_go_to: txt(`${a.city} (${a.airport})`, 70), hotels_searched_in: txt(a.place, 60) } : {};
}

const GRID_RE = /^(flights(-[1-9])?|hotels-[a-z0-9_]{1,40})$/;

/**
 * One page: the trip check before the first search, from the tab: the questions still open (code ids
 * and their words) and the fields the traveler already answered. The model must not ask an answered
 * field again (Kamal: his dates were asked three times). Plain short values only.
 */
export type TripCheck = { open: { id: string; text: string }[]; answered: string[]; ready_to_search?: boolean; answer_starts_search?: boolean };
export function cleanTripCheck(t: any): TripCheck | null {
  if (!t || typeof t !== 'object') return null;
  const id = (v: any) => (typeof v === 'string' && /^[a-z_][a-z0-9_:]{0,40}$/.test(v) ? v : '');
  const open = (Array.isArray(t.open) ? t.open : []).slice(0, 3).map((q: any) => ({ id: id(q && q.id), text: typeof q?.text === 'string' ? q.text.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) : '' })).filter((q: any) => q.id);
  const answered = [...new Set((Array.isArray(t.answered) ? t.answered : []).map(id).filter(Boolean))].slice(0, 10) as string[];
  // Kamal (2026-11-22): the search runs only once the traveler asked to plan or search (the model judged it, plan_trip).
  const ready = typeof t.ready_to_search === 'boolean' ? { ready_to_search: t.ready_to_search } : {};
  // UX-2 (H9): the open question says "Pick a week and we'll start the search": answering it is the go-ahead.
  const promise = t.answer_starts_search === true && open.length ? { answer_starts_search: true } : {};
  return open.length || answered.length || 'ready_to_search' in ready ? { open, answered, ...ready, ...promise } : null;
}

/**
 * One page: where the traveler is, as the page knows it (not readable from the run): its state, the
 * trip they left with "start over" (go_to results brings it back), the saved trips go_to can open,
 * and the open hotel step's categories and map. Plain short values only; anything else is dropped.
 */
export const VIEW_STATES = ['empty', 'reading', 'asking', 'searching', 'results', 'plan', 'page'] as const;
/** DISCOVER-1: home = where their last trip flew from (assumed, to confirm); ideas = the discovery on the page (names, ≤ 4). */
export type View = { home?: { city: string; name: string; saved?: boolean }; ideas?: { id: string; names: string[]; keys: string[]; from: string }; state: (typeof VIEW_STATES)[number]; page?: string; back_to?: { run_id: string; title: string }; trips: { id: string; title: string; when?: string }[]; categories: { key: string; label: string }[]; hotel_map?: boolean; trail?: { place: string; label: string }[]; versions?: VersionsView; stays?: Stay[]; starred?: Starred[]; total?: BarTotal };
/**
 * UX-4 (Kamal, live: "what's the total?" got a note about the hop and "We left out a figure we couldn't check"): the
 * total the pinned bar shows for the picks on screen, what it covers and each part's price, so the model answers with
 * the page's own figures and the facts check counts them as vouched (they are the page's, computed by code).
 */
export type BarTotal = { total: number; total_per_person: number | null; party: number; covers: string; parts: { what: string; price: number }[] };
export function cleanTotal(t: any): BarTotal | null {
  const money = (n: any) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null);
  if (!t || typeof t !== 'object' || money(t.total) === null) return null;
  const str = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const parts = Array.isArray(t.parts) ? t.parts.slice(0, 6).map((x: any) => ({ what: str(x && x.what, 60), price: money(x && x.price) })).filter((x: any) => x.what && x.price !== null) : [];
  return { total: money(t.total) as number, total_per_person: money(t.total_per_person), party: Number.isInteger(t.party) && t.party > 0 && t.party < 10 ? t.party : 1, covers: str(t.covers, 120), parts: parts as { what: string; price: number }[] };
}
/** STAR-1: one of the traveler's starred hotels in this trip's cities, and whether it came back priced (the page's figure). */
export type Starred = { name: string; city: string; in_results: boolean; price?: number };
export function cleanStarred(v: any): Starred[] {
  if (!Array.isArray(v)) return [];
  const t = (x: any, max: number) => (typeof x === 'string' ? x.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  return v.slice(0, 10).filter((x: any) => x && t(x.name, 80) && t(x.city, 40)).map((x: any) => ({ name: t(x.name, 80), city: t(x.city, 40), in_results: x.in_results === true, ...(x.in_results === true && typeof x.price === 'number' && Number.isFinite(x.price) && x.price > 0 && x.price < 1e7 ? { price: Math.round(x.price) } : {}) }));
}
/** UX-2 (H7): one city's hotel nights as the page shows them (#100), for the picks on screen. */
export type Stay = { city: string; nights: number; check_in: string; check_out: string };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** The page's hotel nights, checked: a city name, whole nights (0-30), dates. */
export function cleanStays(v: any): Stay[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 4).filter((x: any) => x && typeof x.city === 'string' && Number.isInteger(x.nights) && x.nights >= 0 && x.nights <= 30 && DAY_RE.test(String(x.check_in)) && DAY_RE.test(String(x.check_out)))
    .map((x: any) => ({ city: x.city.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40), nights: x.nights, check_in: x.check_in, check_out: x.check_out }));
}
/** Compare plans (#97): the trip's versions as the page drew them (figures built by the page's code, src/ui/versions.js). */
export type VersionsView = { board: boolean; list: Record<string, any>[] };
const VERSION_KEYS_TEXT = ['label', 'sub', 'dates', 'place', 'basis', 'flights', 'hotel', 'differs'];
const VERSION_KEYS_NUM = ['nights', 'total', 'total_per_person', 'delta_vs_on_screen'];
/** The page's versions, checked: ids, short texts and whole numbers only (≤ 4 versions). */
export function cleanVersionsView(v: any): VersionsView | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.list)) return null;
  const text = (x: any, max: number) => (typeof x === 'string' ? x.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const list = v.list.filter((x: any) => x && typeof x.id === 'string' && /^v[0-9a-z]{1,10}$/.test(x.id)).slice(0, 4).map((x: any) => {
    const out: Record<string, any> = { id: x.id, state: ['searching', 'landed', 'empty', 'failed'].includes(x.state) ? x.state : 'landed', on_screen: x.on_screen === true };
    for (const k of VERSION_KEYS_TEXT) { const t = text(x[k], 80); if (t) out[k] = t; }
    for (const k of VERSION_KEYS_NUM) if (typeof x[k] === 'number' && Number.isFinite(x[k]) && Math.abs(x[k]) < 10_000_000) out[k] = Math.round(x[k]);
    return out;
  });
  return list.length ? { board: v.board === true, list } : null;
}
export function cleanView(v: any): View | null {
  if (!v || typeof v !== 'object' || !(VIEW_STATES as readonly string[]).includes(v.state)) return null;
  const text = (x: any, max: number) => (typeof x === 'string' ? x.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const run = (x: any) => (typeof x === 'string' && RUN_ID_RE.test(x) ? x : '');
  const back = v.back_to && typeof v.back_to === 'object' && run(v.back_to.run_id) ? { run_id: v.back_to.run_id, title: text(v.back_to.title, 80) || 'your trip' } : null;
  const trips = (Array.isArray(v.trips) ? v.trips : []).filter((t: any) => t && run(t.id)).slice(0, 6).map((t: any) => ({ id: t.id, title: text(t.title, 80) || 'A trip', ...(text(t.when, 40) ? { when: text(t.when, 40) } : {}) }));
  // Where they have been on the page, oldest first (go_to back n walks it); places are go_to's own words.
  const trail = (Array.isArray(v.trail) ? v.trail : []).filter((x: any) => x && typeof x.place === 'string' && /^[a-z_:0-9|.-]{2,80}$/i.test(x.place)).slice(-8).map((x: any) => ({ place: x.place, label: text(x.label, 60) || x.place }));
  const categories = (Array.isArray(v.categories) ? v.categories : []).filter((c: any) => c && typeof c.key === 'string' && /^[a-z]{2,16}$/.test(c.key)).slice(0, 10).map((c: any) => ({ key: c.key, label: text(c.label, 40) }));
  const page = v.state === 'page' && /^[a-z_]{2,20}$/.test(String(v.page || '')) ? v.page : '';
  const versions = cleanVersionsView(v.versions);
  const stays = ['results', 'plan'].includes(v.state) ? cleanStays(v.stays) : [];
  const starred = ['results', 'plan'].includes(v.state) ? cleanStarred(v.starred) : [];
  const total = ['results', 'plan'].includes(v.state) ? cleanTotal(v.total) : null;
  const home = v.home && typeof v.home === 'object' && /^[a-z0-9_]{2,40}$/.test(String(v.home.city || '')) ? { city: v.home.city, name: text(v.home.name, 60) || v.home.city, ...(v.home.saved === true ? { saved: true } : {}) } : null;
  const ideas = v.ideas && typeof v.ideas === 'object' && /^[0-9a-f-]{36}$/.test(String(v.ideas.id || '')) && Array.isArray(v.ideas.names)
    ? { id: v.ideas.id, names: v.ideas.names.map((x: any) => text(x, 60)).filter(Boolean).slice(0, 4), keys: (Array.isArray(v.ideas.keys) ? v.ideas.keys : []).filter((k: any) => typeof k === 'string' && /^[a-z0-9_]{2,40}$/.test(k)).slice(0, 4), from: /^[a-z0-9_]{2,40}$/.test(String(v.ideas.from || '')) ? v.ideas.from : '' } : null;
  return { ...(home ? { home } : {}), ...(ideas && ideas.names.length ? { ideas } : {}), ...(total ? { total } : {}), state: v.state, ...(page ? { page } : {}), ...(back ? { back_to: back } : {}), trips, categories, ...(v.hotel_map === true ? { hotel_map: true } : {}), ...(trail.length ? { trail } : {}), ...(versions ? { versions } : {}), ...(stays.length ? { stays } : {}), ...(starred.length ? { starred } : {}) };
}

/** The steps of the picks for this brief: flights, hotel_<city> per city, plan. */
export function stepIds(brief: any): string[] {
  const cities: string[] = Array.isArray(brief?.cities) && brief.cities.length > 1 ? brief.cities.map((x: any) => String(x.value)) : [brief?.destination?.value].filter(Boolean).map(String);
  return ['flights', ...cities.map((k) => `hotel_${k}`), 'plan'];
}

/**
 * One page (decision #93): where the traveler is and what can be done right now, derived from the
 * page's state, so the model picks an action instead of describing one. Code lists; the model chooses.
 */
export function pageNow(o: { screen: AskScreen; view: View | null; brief: any; result: any; picked: Picked; arrangement: Arrangement | null; tripCheck: TripCheck | null; searching: boolean; pendingProposal: string; changes: Change[]; places: any; controls?: boolean; pendingConfirm?: string }): { where: string; you_can: string[] } {
  const v = o.view;
  const state = v ? v.state : o.result ? (o.screen === 'plan' ? 'plan' : 'results') : o.searching ? 'searching' : o.brief ? 'asking' : 'empty';
  const city = (k: string) => o.places?.cities?.[k]?.name || k;
  const can: string[] = [];
  const pages = 'go_to your_trips | how_we_pick | about | theme (view: a theme id applies it)';
  const back = v && v.back_to ? `go_to results: back to their ${v.back_to.title} (kept as it was)` : '';
  const trips = v && v.trips.length ? `go_to trip_<id>: open a saved trip (${v.trips.map((t) => `${t.id} = ${t.title}${t.when ? `, ${t.when}` : ''}`).join('; ')})` : '';
  let where = '';
  if (state === 'empty' || state === 'reading') {
    where = state === 'reading' ? 'The page is reading their trip' : `The first page: no trip yet${v && v.back_to ? `; they left their ${v.back_to.title}, which is kept` : ''}`;
    if (state === 'empty') can.push('plan_trip: they want a trip planned (the page reads it and asks what is missing)');
    if (state === 'empty') can.push(`discover: they describe what they want but no place${v && v.home ? (v.home.saved ? `; home: ${v.home.name} (theirs, stored: use it, don't ask; another origin in their words is for this trip only, unless they say they moved: home_city)` : `; home_from_last_trip: ${v.home.name} (assumed: confirm it; their yes = home_city)`) : '; home unknown: ask where they fly from'}`);
    if (state === 'empty' && v && v.ideas) can.push(`ideas on the page: ${v.ideas.names.join(', ')} (a pick = plan_trip with places [it]; another home for the same ideas = discover from_only; "others?" = discover more)`);
    for (const x of [back, trips, pages]) if (x) can.push(x);
  } else if (state === 'asking') {
    const open = (o.tripCheck?.open || []).map((q) => q.id);
    const ready = o.tripCheck?.ready_to_search === true;
    const promise = o.tripCheck?.answer_starts_search === true;
    where = `Checking the trip before the first search; ${open.length ? `still to settle: ${open.join(', ')}` : 'nothing left to settle'}${ready ? '; they asked to search' : promise ? '; the open question promised the search: their answer starts it' : '; they have not asked to search yet'}`;
    can.push(`propose_brief_change: settle an open item or change the trip (applies at once)${promise ? '; settling the last one starts the search' : ''}`);
    if (!open.length && !ready) can.push('plan_trip ready_to_search true: find the plans now, once they say so');
    can.push('go_to start: start over');
    for (const x of [back, pages]) if (x) can.push(x);
  } else if (state === 'searching') {
    where = 'The first search is running';
    can.push('go_to trip_check: stop the search (nothing is booked or charged)');
    can.push('propose_brief_change: a change is a proposal; their yes restarts the search');
    can.push('go_to start: start over');
  } else if (state === 'results' || state === 'plan') {
    const steps = stepIds(o.brief);
    const at = String(o.picked.open_step || 'flights');
    const stepName = (s: string) => (s === 'flights' ? 'the flights' : s === 'plan' ? 'their plan' : `the ${city(s.slice(6))} hotel`);
    where = state === 'plan' ? `Their plan (${o.picked.plan_key || 'chosen'}), every pick made` : `Choosing step by step (${steps.map(stepName).join(' → ')}); now on ${stepName(at.replace(':', '_'))}`;
    can.push(`go_to ${steps.join(' | ')}: a step of the picks${state === 'results' ? ' (plan once every pick is made)' : ''}`);
    // BACK-1: "go back N steps" walks these steps (never before the flights, never off the trip).
    const atStep = state === 'plan' ? 'plan' : at.replace(':', '_');
    const before = steps.slice(0, Math.max(0, steps.indexOf(atStep)));
    can.push(before.length ? `go_to back (view: how many steps, default 1): back along this trip's steps (${before.map(stepName).reverse().join(' ← ')}), stopping at the flights; only go_to start leaves the trip` : 'go_to back: they are on the first step (the flights); nothing comes before it on this trip');
    const cats = v && v.categories.length ? ` | ${v.categories.map((c) => `${c.key} (${c.label})`).join(' | ')}` : '';
    can.push(`go_to hotel_<city> view map | grid${cats}: that city's hotels on a map, as cards${cats ? ', or one category' : ''}`);
    can.push('go_to flight:<id> | hotel:<id> (view details for its photos and details): bring an option into view');
    can.push(`choose_option: another flight or hotel (any leg or city)${o.result && (o.result.plans || []).length ? ', or a plan by key' : ''}`);
    can.push('filter_current_results: narrow or sort what we found (free)');
    const od = o.arrangement && o.arrangement.on_demand.length ? ` (on demand: ${o.arrangement.on_demand.join(', ')})` : '';
    can.push(`show: focus, open, fold, hide, move or compare sections${od}${state === 'plan' ? '; section book opens Book' : ''}`);
    // CABIN-2: another cabin on these flights is a fare check per flight, never a new search; the legs with how long each is.
    const legsLine = o.result && o.result.multi ? ` (flights: ${(o.result.legs || []).map((l: any) => { const f = (l.flights || [])[0]; const h = f && f.directions && f.directions[0] ? Math.round(f.directions[0].journey_min / 60) : null; return `${l.key} ${l.from}→${l.to}${h !== null ? ` ~${h} h` : ''}`; }).join(', ')})` : '';
    can.push(`cabin_fares: these flights in another cabin (premium economy, business…): switch, compare prices, or a version beside the trip; never a new search${legsLine}`);
    can.push('propose_brief_change: change the trip (dates, people, cities, nights per city, wishes) or recheck true to check the prices again: a new search after their yes');
    // COMPARE-2: ideas asked on a trip join its board (versions, after their yes), never a separate one.
    can.push('discover: ideas for other places join this trip\'s board as versions (searched after their yes)');
    // Compare plans (#97): versions of this trip, side by side.
    const vl = v && v.versions ? v.versions.list : [];
    const room = Math.max(0, 4 - Math.max(1, vl.length));
    can.push(room ? `versions add: other dates${o.result && o.result.multi ? '' : ' or the same dates in another place'} as new versions beside this trip (a proposal; their yes searches; room for ${room} more)` : 'versions add: no room (4 versions); say which to drop first');
    if (vl.length > 1) can.push(`versions ${v!.versions!.board ? 'close (the board is open) | choose' : 'board (side by side) | choose'} <id> | remove <id> (${vl.map((x) => `${x.id} = ${x.label}${x.on_screen ? ', on screen' : ''}`).join('; ')})`);
    can.push(`share_link: link${state === 'plan' ? ', calendar or print' : ''}`);
    can.push(`go_to start: a fresh start (this trip stays in Your trips) | ${pages.replace('go_to ', '')}`);
    if (trips) can.push(trips);
  } else {
    where = `Another page: ${(v && v.page) || 'not the trip'}`;
    if (back || o.result) can.push(back || 'go_to results: back to the trip');
    can.push('go_to start: the first page');
    for (const x of [trips, pages]) if (x) can.push(x);
  }
  if (state !== 'results' && state !== 'plan' && v && v.trail && v.trail.length > 1) can.push(`go_to back (view: how many steps, default 1): where they were before (${v.trail.slice(0, -1).slice(-4).map((x) => x.label).join(' ← ').slice(0, 160)})`);
  if (o.controls) can.push('act: anything else on the page by its ref in controls (click, tick, pick, type, open), when no tool above does it');
  if (o.pendingConfirm) can.push('act (or profile do yes) with confirm_id: only if their message says yes to what you asked to confirm in your last reply');
  const last = [...o.changes].reverse().find((x) => x.kind);
  if (last) can.push(`undo_last_change: put back "${last.what}"`);
  if (o.pendingProposal) can.push('run_search: only if their message says yes to the search you proposed in your last reply');
  can.push('or just answer in words: a question about travel, places or this page needs no tool');
  return { where, you_can: can };
}
/** The arrangement from the browser, checked: section ids only, flags as booleans. */
export function cleanArrangement(a: any): Arrangement | null {
  if (!a || typeof a !== 'object' || !Array.isArray(a.sections)) return null;
  const sections = a.sections.filter((x: any) => x && typeof x.id === 'string' && SEC_RE.test(x.id)).slice(0, 40)
    .map((x: any) => ({ id: x.id, ...(x.hidden === true ? { hidden: true } : {}), ...(x.folded === true ? { folded: true } : {}), ...(x.open === true ? { open: true } : {}) }));
  const on_demand = (Array.isArray(a.on_demand) ? a.on_demand : []).filter((x: any) => typeof x === 'string' && SEC_RE.test(x)).slice(0, 20);
  // Approved item 6: the card grids (flights, flights-<leg>, hotels-<city>): on screen or not, who arranged them, their groups.
  const grids = (Array.isArray(a.grids) ? a.grids : []).filter((g: any) => g && typeof g.id === 'string' && GRID_RE.test(g.id)).slice(0, 6)
    .map((g: any) => ({
      id: g.id, ...(g.shown === true ? { shown: true } : {}), arranged: ['ai', 'chat'].includes(g.arranged) ? g.arranged : 'default',
      groups: (Array.isArray(g.groups) ? g.groups : []).slice(0, 6).map((x: any) => ({ title: typeof x?.title === 'string' ? x.title.replace(/[<>]/g, ' ').slice(0, 40) : '', cards: Number.isInteger(x?.cards) ? Math.max(0, Math.min(99, x.cards)) : 0, ...(x?.folded === true ? { folded: true } : {}) })),
    }));
  return { sections, on_demand, ...(a.book === true ? { book: true } : {}), ...(grids.length ? { grids } : {}) };
}

const ID_RE = /^[\w:.|>@-]{1,80}$/;
const RUN_ID_RE = /^[0-9a-f-]{36}$/;

/** Only plain, short values from the browser; anything else is dropped. */
export function cleanPicked(p: any): Picked {
  if (!p || typeof p !== 'object') return {};
  const id = (v: any) => (typeof v === 'string' && ID_RE.test(v) ? v : undefined);
  const list = (v: any) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[a-z0-9]{1,12}$/.test(x)).slice(0, 6) : undefined);
  return clean({ flight_id: id(p.flight_id), hotel_id: id(p.hotel_id), plan_key: id(p.plan_key), open_step: id(p.open_step), flight_filters: list(p.flight_filters), hotel_filters: list(p.hotel_filters), hotel_sort: id(p.hotel_sort) }) as Picked;
}
export function cleanTurns(t: any): Turn[] {
  if (!Array.isArray(t)) return [];
  return t.filter((x) => x && (x.role === 'traveler' || x.role === 'itinera') && typeof x.text === 'string')
    .slice(-SNAP_MAX.turns).map((x) => ({ role: x.role, text: x.text.replace(/\s+/g, ' ').trim().slice(0, SNAP_MAX.turnChars) }));
}
/**
 * North-star #7: the conversation before recent_turns (a trip reopened later, a long chat), as the page
 * sums it up in one short line (code-made: what they said, what was done). Plain text, capped.
 */
export function cleanEarlier(v: any): string {
  return typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SNAP_MAX.earlier) : '';
}
export function cleanChanges(c: any): Change[] {
  if (!Array.isArray(c)) return [];
  const kinds = ['swap', 'filter', 'brief', 'trip', 'view']; // view: the one page's show (ITINERA_ONE_PAGE)
  return c.filter((x) => x && typeof x.what === 'string').slice(-6)
    .map((x) => ({ when: str(x.when, 24), what: str(x.what, 100), kind: kinds.includes(x.kind) ? x.kind : '', run_id: typeof x.run_id === 'string' && RUN_ID_RE.test(x.run_id) ? x.run_id : '', from_run: typeof x.from_run === 'string' && RUN_ID_RE.test(x.from_run) ? x.from_run : '' }));
}

/** The page digest from the browser, checked: types, sizes, ids. Text is what the traveler sees (no HTML). */
export function cleanPage(p: any): Page | null {
  if (!p || typeof p !== 'object' || !Array.isArray(p.sections)) return null;
  const line = (v: any, max: number) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const sections: PageSection[] = [];
  for (const s of p.sections.slice(0, 40)) {
    if (!s || typeof s !== 'object') continue;
    const items: PageItem[] = (Array.isArray(s.items) ? s.items : []).filter((i: any) => i && (i.kind === 'flight' || i.kind === 'hotel') && typeof i.id === 'string' && ID_RE.test(i.id))
      .slice(0, 80).map((i: any) => clean({ kind: i.kind, id: i.id, text: line(i.text, 140), trade: line(i.trade, 120), in_view: i.in_view === true ? true : null }) as PageItem);
    const lines = [...new Set((Array.isArray(s.lines) ? s.lines : []).map((l: any) => line(l, 180)).filter(Boolean))].slice(0, 60) as string[];
    if (!items.length && !lines.length) continue;
    sections.push({ title: line(s.title, 80), ...(s.in_view === true ? { in_view: true } : {}), items, lines });
  }
  const iv = p.in_view && typeof p.in_view === 'object' ? { section: line(p.in_view.section, 80), ids: (Array.isArray(p.in_view.ids) ? p.in_view.ids : []).filter((x: any) => typeof x === 'string' && ID_RE.test(x)).slice(0, 12) } : null;
  const arrangement = cleanArrangement(p.arrangement);
  const controls = cleanControls(p.controls);
  const extra = { ...(arrangement ? { arrangement } : {}), ...(controls.length ? { controls } : {}) };
  if (arrangement || controls.length) return { sections, in_view: iv, ...extra };
  return sections.length ? { sections, in_view: iv } : null;
}

const planFlights = (p: any) => (Array.isArray(p.flights) ? p.flights : p.flight ? [p.flight] : []).filter(Boolean);
const planStays = (p: any) => (Array.isArray(p.stays) ? p.stays : p.stay ? [p.stay] : []).filter(Boolean);

/** CABIN-3: the result's cabin fallback, short (the asked cabin, how many came back in it, how many in economy, per leg on 2 cities). */
function cabinFallbackFacts(fb: any) {
  const n = (v: any) => (Number.isFinite(v) ? v : 0);
  return clean({
    asked_cabin: str(fb.asked_cabin, 20), found: n(fb.found), fallback: 'economy', fallback_found: n(fb.fallback_found),
    legs: Array.isArray(fb.legs) ? fb.legs.slice(0, 3).map((l: any) => clean({ from: str(l.leg?.from, 30), to: str(l.leg?.to, 30), found: n(l.found), fallback_found: n(l.fallback_found) })) : null,
  });
}

/** Every plan, short: the ids point into facts. */
export function planFacts(result: any) {
  return (result?.plans || []).slice(0, 6).map((p: any) => clean({
    key: String(p.key), label: str(p.label, 40), total: fin(p.total), per_person: fin(p.per_person), delta: fin(p.delta),
    tradeoff: p.tradeoff && !p.closest ? str(p.tradeoff.line, 140) : '', // against Lowest price (roadmap #2, backlog 5)
    flight_ids: planFlights(p).map((f: any) => String(f.id)), hotel_ids: planStays(p).map((s: any) => String(s.id)),
    fare_not_confirmed: planFlights(p).some((f: any) => f && f.price_unconfirmed === true) ? true : null, // B5
    // NOPLAN-1: a plan none of whose checks all pass says so, with what it misses in plain words (its caveats).
    misses_checks: p.closest ? (Array.isArray(p.caveats) ? p.caveats : []).slice(0, 4).map((c: any) => str(c, 100)) : null,
  }));
}

/** The items "on screen" when the page sent no digest: the plans' flights and hotels, the picked ones, then the best of the rest. */
export function shownItems(result: any, picked: Picked) {
  const { flights, hotels } = resultPool(result);
  const fIds: string[] = [];
  const hIds: string[] = [];
  const addF = (id: any) => { const k = String(id); if (id && flights.has(k) && !fIds.includes(k) && fIds.length < SNAP_MAX.flights) fIds.push(k); };
  const addH = (id: any) => { const k = String(id); if (id && hotels.has(k) && !hIds.includes(k) && hIds.length < SNAP_MAX.hotels) hIds.push(k); };
  for (const p of (result?.plans || []).slice(0, SNAP_MAX.plans)) { planFlights(p).forEach((f: any) => addF(f.id)); planStays(p).forEach((s: any) => addH(s.id)); }
  addF(picked.flight_id); addH(picked.hotel_id);
  const price = (o: any) => (Number.isFinite(o.total) ? o.total : Infinity);
  const passing = (o: any) => !(o.failures || []).length;
  for (const f of [...flights.values()].filter(passing).sort((a, b) => price(a) - price(b))) addF(f.id);
  const tier = (s: any) => (tierCost(s, null) ? 1 : 0); // STAY-1: the well rated first
  for (const s of [...hotels.values()].filter(passing).sort((a, b) => tier(a) - tier(b) || price(a) - price(b))) addH(s.id);
  return { flightIds: fIds, hotelIds: hIds, pool: { flights: flights.size, hotels: hotels.size } };
}

/** Our facts for every id the snapshot names, keyed by id (one copy each, however often the page shows it). */
function factsFor(result: any, flightIds: string[], hotelIds: string[]) {
  const { flights, hotels } = resultPool(result);
  const tags = new Map<string, string[]>();
  for (const p of result?.plans || []) for (const o of [...planFlights(p), ...planStays(p)]) tags.set(String(o.id), [...(tags.get(String(o.id)) || []), p.key]);
  const strip = (o: any) => { const { id, ...rest } = o; return rest; };
  return clean({
    flights: Object.fromEntries(flightIds.filter((id) => flights.has(id)).map((id) => [id, strip(flightFacts(flights.get(id), tags.get(id) || []))])),
    hotels: Object.fromEntries(hotelIds.filter((id) => hotels.has(id)).map((id) => [id, strip(hotelFacts(hotels.get(id), tags.get(id) || []))])),
  });
}

/** Snapshot size cap (tokens, ~3 characters each). Over it, the least relevant parts are trimmed first. */
export const SNAP_CAP_TOKENS = 6000;
export const estTokens = (v: unknown) => Math.ceil(JSON.stringify(v).length / 3);

/**
 * Trim a page digest until the snapshot fits: what's in view is kept longest. Steps, in order:
 * card texts out of view → long out-of-view lists to their top 10 (+ a count) and their trade lines → out-of-view lines
 * to 8 → out-of-view lists to 4 and lines to 3 → out-of-view sections to their titles.
 */
function trimSteps(page: Page): (() => void)[] {
  const out = () => page.sections.filter((s) => !s.in_view);
  const cut = (s: PageSection, items: number, lines: number) => {
    if (s.items.length > items) { s.items_more = (s.items_more || 0) + s.items.length - items; s.items = s.items.slice(0, items); }
    if (s.lines.length > lines) { s.lines_more = (s.lines_more || 0) + s.lines.length - lines; s.lines = s.lines.slice(0, lines); }
  };
  return [
    () => { for (const s of page.sections) for (const i of s.items) if (!i.in_view) delete i.text; },
    () => { for (const s of out()) { cut(s, 10, 1e9); for (const i of s.items) delete i.trade; } },
    () => { for (const s of out()) cut(s, 1e9, 8); },
    () => { for (const s of out()) cut(s, 4, 3); },
    () => { for (const s of page.sections) cut(s, s.in_view ? 12 : 0, s.in_view ? 12 : 0); },
  ];
}

/**
 * The whole snapshot. `result` and `brief` are trusted (from the store, or the browser brief after
 * type checks on Home / Check your trip); `page` is what the traveler's page drew, checked by
 * cleanPage (its figures are the page's own). Deterministic for the same inputs; ≤ SNAP_CAP_TOKENS.
 */
export function askSnapshot(o: { profile?: string; total?: BarTotal | null; starred?: Starred[] | null; waiting?: { label: string; sub: string; start: string; end: string }[] | null; stays?: Stay[] | null; versions?: VersionsView | null; versionsLeft?: number; screen: AskScreen; today: string; searchesLeft: number; brief: any; result: any; places: any; picked: Picked; subject: { kind: string; id: string } | null; changes: Change[]; turns: Turn[]; runId: string | null; page?: Page | null; pendingProposal?: string; pendingConfirm?: string; cap?: number; tripCheck?: TripCheck | null; searching?: boolean; now?: { where: string; you_can: string[] } | null; earlier?: string }) {
  const page: Page | null = o.page ? JSON.parse(JSON.stringify(o.page)) : null;
  const cap = o.cap ?? SNAP_CAP_TOKENS;
  const turns = [...o.turns];
  let earlier = o.earlier || '';
  const build = () => {
    let flightIds: string[] = [];
    let hotelIds: string[] = [];
    let pool: { flights: number; hotels: number } | null = null;
    if (o.result) {
      const shown = shownItems(o.result, o.picked);
      pool = shown.pool;
      const fromPlans = (o.result.plans || []).flatMap((p: any) => [...planFlights(p).map((f: any) => ['f', String(f.id)]), ...planStays(p).map((s: any) => ['h', String(s.id)])]);
      const fromPage = page ? page.sections.flatMap((s) => s.items.map((i) => [i.kind === 'flight' ? 'f' : 'h', i.id])) : [];
      const picked = [['f', o.picked.flight_id], ['h', o.picked.hotel_id]].filter((x) => x[1]);
      const all = page ? [...fromPlans, ...picked, ...fromPage] : [...shown.flightIds.map((id) => ['f', id]), ...shown.hotelIds.map((id) => ['h', id])];
      flightIds = [...new Set(all.filter((x) => x[0] === 'f').map((x) => String(x[1])))];
      hotelIds = [...new Set(all.filter((x) => x[0] === 'h').map((x) => String(x[1])))];
    }
    return clean({
      screen: o.screen,
      now: o.now || null,
      today: o.today,
      searches_left_today: o.searchesLeft,
      // Compare plans (#97): the trip's versions (figures from the page's code), and version searches left today.
      versions: o.versions || null,
      versions_left_today: o.versions ? o.versionsLeft ?? null : null,
      // UX-2 (H6): the versions the last reply proposed, waiting for their yes (one yes runs them all).
      waiting_for_yes: o.waiting && o.waiting.length ? o.waiting.map((w) => clean({ label: w.label, sub: w.sub, dates: `${w.start} to ${w.end}` })) : null,
      // STAR-1: their starred hotels in this trip's cities: which came back priced for these dates (the page's figures).
      starred_hotels: o.starred && o.starred.length ? o.starred : null,
      // UX-4: "what's the total?" = this, the pinned bar's figure for the picks on screen (per person, what it covers, each part).
      your_total: o.total || null,
      // PROFILE-1: their saved profile (≤ 400 characters, owner-only), facts this trip's words override.
      profile: o.profile || null,
      run: o.runId ? (o.result?.sample ? 'sample' : 'live') : null,
      brief: briefFacts(o.brief, o.places, o.result && o.stays && o.stays.length ? o.stays : null),
      plans: o.result ? planFacts(o.result) : null,
      // CABIN-3: the asked cabin came back short, so economy fares were searched too (counts; flights say their cabin).
      cabin_fallback: o.result && o.result.cabin_fallback ? cabinFallbackFacts(o.result.cabin_fallback) : null,
      in_view: page && page.in_view && (page.in_view.section || page.in_view.ids.length) ? clean(page.in_view) : null,
      page: page ? page.sections : null,
      page_sections: page && page.arrangement ? page.arrangement.sections : null,
      controls: page && page.controls && page.controls.length ? controlsDigest(page.controls) : null,
      on_demand: page && page.arrangement ? page.arrangement.on_demand : null,
      card_grids: page && page.arrangement && page.arrangement.grids ? page.arrangement.grids : null,
      facts: o.result ? factsFor(o.result, flightIds, hotelIds) : null,
      pool,
      picked: Object.keys(o.picked).length ? o.picked : null,
      subject: o.subject,
      changes_this_trip: o.changes,
      pending_proposal: o.pendingProposal || null,
      pending_confirm: o.pendingConfirm || null,
      trip_check: o.tripCheck || null,
      search_running: o.searching ? true : null,
      earlier_in_chat: earlier || null,
      recent_turns: turns,
    });
  };
  let snap = build();
  const steps = page ? trimSteps(page) : [];
  for (const step of steps) {
    if (estTokens(snap) <= cap) break;
    step();
    snap = build();
  }
  // Still over: the controls keep what is in view and what needs a yes (the rest is one scroll away).
  if (estTokens(snap) > cap && page && page.controls && page.controls.length > 40) { page.controls = page.controls.filter((c) => c.in_view || c.effect).slice(0, 40); snap = build(); }
  // The earlier summary goes before the recent turns do (they carry the words in full).
  if (estTokens(snap) > cap && earlier) { earlier = ''; snap = build(); }
  while (estTokens(snap) > cap && turns.length > 2) { turns.shift(); snap = build(); }
  return snap;
}
