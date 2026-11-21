// Ask Itinera (b): the 7 tools the model may call; we run them. None can search, book or hold.
// They read the stored run and reuse the page's own code: rank.js filters, compare.js, the
// present.js "why" line, setBriefField for the preview, lib/hotel-details.ts and lib/city-guide.ts
// (their own kill switch, caps and caches). A proposal exists only as the preview made here (G2):
// it is kept in this message's `proposals` and the reply may point at it by id.

import { flightFacts, hotelFacts, resultPool, staysForFlight, type AskScreen, type Picked } from './snapshot.ts';
import { ASK_FLIGHT_FILTERS, ASK_HOTEL_FILTERS, ASK_HOTEL_SORTS, ASK_TOOL_NAMES } from './schema.ts';
import { hotelDetails } from '../hotel-details.ts';
import { cityGuide, briefCities } from '../city-guide.ts';
import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import type { Store } from '../store/types.ts';
import type { FetchLike } from '../http.ts';
import { filterFlights, filterHotels, sortHotels, sortFlights } from '../../src/curation/rank.js';
import { compareFlights } from '../../src/curation/compare.js';
import { whyText } from '../../src/curation/present.js';
import { missCaveat } from '../../src/curation/options.js';
import { setBriefField, CABINS, CABIN_LABELS } from '../../src/intake/parse.js';
import { fmtMoney, fmtDateRange, addDays, fmtDuration, fmtTime } from '../../src/curation/time.js';
import { walkLimit } from '../../src/curation/checks.js';

export const MAX_TOOL_CALLS = 4;

export type Proposal = {
  id: string; kind: 'filter' | 'brief'; cost: 'free' | 'paid';
  chips: string[];
  view?: { flight_filters: string[]; hotel_filters: string[]; hotel_sort: string; max_total_usd: number; flights: number; hotels: number };
  ops?: { field: string; value: any }[];
  searches_left?: number;
};

export type ToolCtx = {
  screen: AskScreen; runId: string | null; result: any; brief: any; picked: Picked; sample: boolean;
  data: { places: any; airports: any; config: any; offers?: any };
  settings: Settings; budget: Budget; store: Store; fetch: FetchLike; sources: any; now?: () => number;
  searchesLeft: number;
  proposals: Map<string, Proposal>;
  /** Tests and the run log: what the tools reached for this message. */
  log: { name: string; ok: boolean; paid?: string }[];
};

export type ToolOut = { content: any; is_error?: boolean; label: string };
const err = (reason: string, label: string): ToolOut => ({ content: { error: reason }, is_error: true, label });

/** What the page says while a tool runs (named by code, never by the model). */
export const TOOL_LABELS: Record<string, string> = {
  get_flight: 'Checking the flight…', get_hotel: "Checking the hotel's listing…", city_guide: 'Reading the city guide…',
  explain_plan: 'Reading how we picked…', compare: 'Comparing them…', filter_current_results: 'Looking through what we found…',
  propose_brief_change: 'Preparing the change…',
};

const noResults = (label: string) => err('There are no search results on this screen yet. Answer from the trip itself or general knowledge.', label);
const known = (v: any) => v !== undefined && v !== null && v !== 'missing' && v !== '';
const ctxFor = (c: ToolCtx) => ({ brief: c.brief, config: c.data.config, now: c.now ? c.now() : Date.now(), airports: c.data.airports, places: c.data.places });

function getFlight(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.get_flight;
  if (!c.result) return noResults(label);
  const f = resultPool(c.result).flights.get(String(input.id));
  if (!f) return err(`No flight with id "${input.id}" in these results.`, label);
  const seg = (s: any) => Object.fromEntries(Object.entries({
    flight_no: s.flight_no, airline: s.airline, from: s.from, to: s.to, dep: s.dep, arr: s.arr,
    dep_terminal: known(s.dep_terminal) ? s.dep_terminal : 'not listed', arr_terminal: known(s.arr_terminal) ? s.arr_terminal : 'not listed',
    duration_min: s.duration_min, aircraft: known(s.aircraft) ? s.aircraft : 'not listed',
  }).filter(([, v]) => v !== undefined));
  return {
    label,
    content: {
      ...flightFacts(f),
      directions: (f.directions || []).map((d: any, i: number) => ({ direction: i === 0 ? 'out' : 'back', segments: (d.segments || []).map(seg), layovers: d.layovers || [], overnight: d.overnight === true })),
      fare_brand: known(f.fare_brand) ? f.fare_brand : 'not listed',
      seat_choice: f.seat_choice || 'unknown',
      change_fee: 'not listed: the airline or booking site has it',
      bag_fees: f.bag_fees || null,
      fare_per_traveler: f.fare_per_traveler || null,
      booked_on: f.source || 'not listed',
      ticketing: f.ticketing || 'not listed',
    },
  };
}

function findStayCtx(c: ToolCtx, id: string) {
  return resultPool(c.result).hotels.get(String(id)) || null;
}

async function getHotel(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.get_hotel;
  if (!c.result) return noResults(label);
  const s = findStayCtx(c, input.id);
  if (!s) return err(`No hotel with id "${input.id}" in these results.`, label);
  const content: any = {
    ...hotelFacts(s),
    type: known(s.type) ? s.type : 'not listed',
    room: s.room || 'not listed',
    amenities: s.amenities || [],
    board: known(s.board) ? s.board : 'not listed',
    cancellation: s.cancellation || 'not listed',
    check_in: known(s.check_in) ? s.check_in : 'not listed',
    check_out: known(s.check_out) ? s.check_out : 'not listed',
    terrain: known(s.terrain_note) ? s.terrain_note : '',
    airport_transfer_min: s.airport_transfer_min ?? null,
    booked_on: s.source || 'not listed',
  };
  // The hotel's own listing (check-in/out, beds): only for a live LiteAPI stay; ≤ 1 call on a miss, 0 on a hit.
  if (c.runId && s.source === 'LiteAPI' && known(s.hotel_id)) {
    const r = await hotelDetails(c.runId, String(s.hotel_id), { settings: c.settings, budget: c.budget, store: c.store, fetch: c.fetch, sources: c.sources, data: c.data as any, now: c.now, waitMs: 0 });
    c.log.push({ name: 'hotel_details', ok: r.status === 200, paid: r.status === 200 && !r.body.cached ? 'liteapi' : undefined });
    if (r.status === 200) {
      const d = r.body;
      if (d.check_in) content.check_in = d.check_in;
      if (d.check_out) content.check_out = d.check_out;
      if (d.bed_types) content.bed_types = d.bed_types;
      if (d.rooms) content.rooms = d.rooms;
      content.from_listing = true;
    } else content.listing = 'not reachable just now';
  }
  return { label, content };
}

async function getGuide(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.city_guide;
  if (!c.runId || !c.brief) return err('The city guide opens once a trip has been searched.', label);
  const city = String(input.city || '').toLowerCase();
  if (!briefCities(c.brief).includes(city)) return err(`"${input.city}" is not a city of this trip; the guide covers ${briefCities(c.brief).join(', ')}. General knowledge is fine for other places.`, label);
  const r = await cityGuide(c.runId, city, { settings: c.settings, budget: c.budget, store: c.store, fetch: c.fetch, data: c.data, sources: c.sources, now: c.now, waitMs: 0 });
  c.log.push({ name: 'city_guide_read', ok: r.status === 200, paid: r.status === 200 && !r.body.cached ? 'anthropic' : undefined });
  if (r.status !== 200) return err('The city guide is not available just now. General knowledge is fine, marked general.', label);
  const { checked_at, cached, ...g } = r.body;
  return { label, content: g };
}

function explainPlan(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.explain_plan;
  if (!c.result) return noResults(label);
  const p = (c.result.plans || []).find((x: any) => String(x.key) === String(input.key));
  if (!p) return err(`No plan "${input.key}"; the plans are ${(c.result.plans || []).map((x: any) => x.key).join(', ') || 'none'}.`, label);
  const misses = (o: any) => (o.failures || []).map((id: string) => { let text = id; try { text = missCaveat(id, o, c.brief, c.data.config) || id; } catch { /* the id stays */ } return { check: id, text }; });
  let why = '';
  try { why = whyText(p, c.brief, c.data.airports) || ''; } catch { why = ''; }
  const nearFlights = [...resultPool(c.result).flights.values()].filter((f) => (f.failures || []).length === 1).slice(0, 3).map((f) => ({ id: String(f.id), airline: f.airline, price: f.total, missed: misses(f) }));
  return {
    label,
    content: {
      key: p.key, label: p.label, total: p.total, per_person: p.per_person ?? null, delta_vs_lowest: p.delta ?? 0, why,
      flight: p.flight ? { id: String(p.flight.id), airline: p.flight.airline, price: p.flight.total, checks_missed: misses(p.flight), passed_every_check: !(p.flight.failures || []).length } : null,
      hotel: p.stay ? { id: String(p.stay.id), name: p.stay.name, price: p.stay.total, checks_missed: misses(p.stay), passed_every_check: !(p.stay.failures || []).length } : null,
      counts: c.result.counts || null,
      near_misses: nearFlights,
      how_we_rank: 'Up to 3 plans: the lowest total that passes every check, then the fastest and the best located when they differ.',
    },
  };
}

function compare(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.compare;
  if (!c.result) return noResults(label);
  const ids: string[] = [...new Set<string>((input.ids || []).map(String))].slice(0, 3);
  if (ids.length < 2) return err('Compare needs 2 or 3 ids.', label);
  const pool = resultPool(c.result);
  const fl = ids.map((id) => pool.flights.get(id));
  const ho = ids.map((id) => pool.hotels.get(id));
  if (fl.every(Boolean)) {
    const pairs = ids.slice(1).map((_, i) => [fl[0], fl[i + 1]]);
    try {
      return { label, content: { kind: 'flight', comparisons: pairs.map(([a, b]) => { const m = compareFlights(a, b, ctxFor(c)); return { cols: m.cols, rows: m.rows.map((r: any) => ({ label: r.label, values: r.values, differs: r.differs })), diff: m.diff }; }) } };
    } catch {
      return { label, content: { kind: 'flight', items: fl.map((f) => flightFacts(f)) } };
    }
  }
  if (ho.every(Boolean)) {
    // The hotel rows the Compare view shows, from the same facts (the page's card builder needs the DOM's context).
    const rows = (h: any[]) => {
      const facts = h.map((s) => hotelFacts(s));
      const keys = ['price', 'nights', 'stars', 'rating10', 'reviews', 'walk_min', 'to_anchor_min', 'free_cancellation', 'area'] as const;
      return keys.map((k) => ({ label: k, values: facts.map((f: any) => (f[k] ?? 'not listed')), differs: new Set(facts.map((f: any) => JSON.stringify(f[k] ?? null))).size > 1 }));
    };
    const cheap = [...ho].sort((a, b) => (a.total ?? Infinity) - (b.total ?? Infinity));
    const d = Number.isFinite(cheap[0].total) && Number.isFinite(cheap[1].total) ? cheap[1].total - cheap[0].total : null;
    return { label, content: { kind: 'hotel', cols: ho.map((s) => ({ id: String(s.id), name: s.name })), rows: rows(ho), diff: d === null ? 'One of these has no price for these dates' : `${cheap[1].name} costs ${fmtMoney(d)} more than ${cheap[0].name} for the stay` } };
  }
  return err('Compare takes ids of one kind: all flights or all hotels from these results.', label);
}

let seq = 0;
const newId = (c: ToolCtx) => `p${c.proposals.size + 1}_${(++seq).toString(36)}`;

function filterResults(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.filter_current_results;
  if (!c.result) return noResults(label);
  if (c.result.multi) return err('Filtering by chat is not ready for 2-city trips yet; the filters on the page work.', label);
  const ff = (input.flight_filters || []).filter((k: string) => (ASK_FLIGHT_FILTERS as readonly string[]).includes(k));
  const hf = (input.hotel_filters || []).filter((k: string) => (ASK_HOTEL_FILTERS as readonly string[]).includes(k));
  const sort = (ASK_HOTEL_SORTS as readonly string[]).includes(input.hotel_sort) ? input.hotel_sort : 'rec';
  const max = Number.isInteger(input.max_total_usd) && input.max_total_usd > 0 ? input.max_total_usd : -1;
  const ok = (o: any) => Number.isFinite(o.total) && !(o.failures || []).length;
  let walkMax = 15;
  try { walkMax = walkLimit(c.brief, c.data.config, c.result.suspended_toggles || []) || 15; } catch { /* default */ }
  const flights = sortFlights(filterFlights((c.result.flights || []).filter(ok), ff), 'price');
  const pickedF = resultPool(c.result).flights.get(String(c.picked.flight_id || '')) || (c.result.plans?.[0]?.flight) || flights[0];
  const stays = sortHotels(filterHotels(staysForFlight(c.result, pickedF).filter(ok), hf, walkMax), sort === 'rec' ? 'price' : sort);
  // Flight + hotel under the traveler's total: each flight with the cheapest hotel of its own window.
  let pairs: any[] = [];
  if (max > 0) {
    for (const f of flights) {
      const hs = sortHotels(filterHotels(staysForFlight(c.result, f).filter(ok), hf, walkMax), 'price');
      for (const s of hs) if (f.total + s.total <= max) pairs.push({ flight_id: String(f.id), hotel_id: String(s.id), total: f.total + s.total });
    }
    pairs = pairs.sort((a, b) => a.total - b.total);
  }
  const id = newId(c);
  const chips = [
    ...ff.map((k: string) => ({ nonstop: 'Nonstop only', max1: 'Max 1 stop', morning: 'Morning departures', noredeye: 'Hide red-eyes' } as any)[k]),
    ...hf.map((k: string) => ({ five: '5★ only', four: '4★+', freecancel: 'Free cancellation', walk: `Under ${walkMax} min walk` } as any)[k]),
    ...(sort !== 'rec' ? [`Hotels by ${({ price: 'price', rating: 'rating', walk: 'walk' } as any)[sort]}`] : []),
    ...(max > 0 ? [`Up to ${fmtMoney(max)} in all`] : []),
  ];
  // Something is left for every filter asked for (a flight-only filter with no flight left is nothing to show).
  const count = (ff.length ? flights.length : 1) && (hf.length || sort !== 'rec' ? stays.length : 1) && (max > 0 ? pairs.length : 1) ? 1 : 0;
  if (count > 0) c.proposals.set(id, { id, kind: 'filter', cost: 'free', chips, view: { flight_filters: ff, hotel_filters: hf, hotel_sort: sort, max_total_usd: max, flights: flights.length, hotels: stays.length } });
  return {
    label,
    content: {
      flight_filters: ff, hotel_filters: hf, hotel_sort: sort, max_total_usd: max,
      flights_matching: flights.length, hotels_matching: stays.length,
      top_flights: flights.slice(0, 3).map((f: any) => flightFacts(f)),
      top_hotels: stays.slice(0, 3).map((s: any) => hotelFacts(s)),
      ...(max > 0 ? { pairs_under_max: pairs.length, top_pairs: pairs.slice(0, 3) } : {}),
      proposal_id: count > 0 ? id : '',
      note: count > 0 ? 'Free: these come from the results already found.' : 'Nothing we found matches. The same route and dates would return the same flights, so a new search would not help; a change to the trip might.',
    },
  };
}

/**
 * A city key from the traveler's words: places' key or name (learned cities are in places too, #88).
 * → { key } or { options } when the words name more than one city ("Portland").
 */
export function cityKey(places: any, words: string): { key?: string; options?: string[] } {
  const w = String(words || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!w) return {};
  const cities = places?.cities || {};
  if (cities[w.replace(/ /g, '_')]) return { key: w.replace(/ /g, '_') };
  const exact: string[] = [];
  const short: string[] = [];
  for (const [k, v] of Object.entries<any>(cities)) {
    const names = [v.name, ...(v.aliases || [])].filter(Boolean).map((n: string) => n.toLowerCase());
    if (names.includes(w)) exact.push(k);
    else if (names.some((n: string) => n.split(',')[0].trim() === w)) short.push(k);
  }
  const found = exact.length ? exact : short;
  if (found.length === 1) return { key: found[0] };
  return found.length ? { options: found.map((k) => cities[k].name) } : {};
}

const cityError = (words: string, r: { options?: string[] }, label: string) => err(r.options
  ? `"${words}" could be ${r.options.join(' or ')}. Ask which one, or use the full name.`
  : `We don't have "${words}" on our map; the traveler can write it in Edit trip, which can look it up.`, label);

const travelersText = (t: any) => {
  const kids = (t.children || []).filter((a: any) => a !== null);
  return `${t.adults} adult${t.adults === 1 ? '' : 's'}${kids.length ? `, ${kids.length} child${kids.length === 1 ? '' : 'ren'} (${kids.join(', ')})` : ''}`;
};
const cityName = (places: any, k: string) => places?.cities?.[k]?.name || k || 'not set';

function proposeChange(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.propose_brief_change;
  const b0 = c.brief;
  if (!b0 || !b0.destination) return err('There is no trip yet to change. Ask the traveler to write their trip on Home first.', label);
  const places = c.data.places;
  const ops: { field: string; value: any }[] = [];
  const chips: string[] = [];
  let b = b0;
  const apply = (field: string, value: any) => { b = setBriefField(b, field, value, places); ops.push({ field, value }); };
  try {
    if (typeof input.origin_city === 'string' && input.origin_city.trim()) {
      const r = cityKey(places, input.origin_city);
      if (!r.key) return cityError(input.origin_city, r, label);
      const k = r.key;
      if (k !== b.origin?.value) { chips.push(`From ${cityName(places, b.origin?.value)} → ${cityName(places, k)}`); apply('origin', k); }
    }
    if (typeof input.destination_city === 'string' && input.destination_city.trim()) {
      const r = cityKey(places, input.destination_city);
      if (!r.key) return cityError(input.destination_city, r, label);
      const k = r.key;
      if (k !== b.destination?.value) { chips.push(`To ${cityName(places, b.destination?.value)} → ${cityName(places, k)}`); apply('destination', k); }
    }
    const d = b.dates || {};
    let start = /^\d{4}-\d{2}-\d{2}$/.test(input.start || '') ? input.start : d.start;
    let end = /^\d{4}-\d{2}-\d{2}$/.test(input.end || '') ? input.end : d.end;
    if (Number.isInteger(input.nights) && input.nights > 0) {
      if (!start) return err('The trip has no start date yet, so nights alone can\'t be set; ask for the dates.', label);
      end = addDays(start, input.nights);
    } else if (input.start && !input.end && d.start && d.end && start !== d.start) {
      end = addDays(start, d.nights || 1); // a new start keeps the length
    }
    if (start && end && (start !== d.start || end !== d.end)) {
      if (end <= start) return err('The end date must be after the start date.', label);
      const n = Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
      if (n > 21) return err('Trips are up to 21 nights.', label);
      if (start < (b.today || '0000')) return err('That start date has passed.', label);
      const before = d.start ? `${fmtDateRange(d.start, d.end)}, ${d.nights} night${d.nights === 1 ? '' : 's'}` : 'no dates';
      chips.push(d.nights && n !== d.nights && start === d.start ? `${d.nights} → ${n} nights` : `${before} → ${fmtDateRange(start, end)}, ${n} night${n === 1 ? '' : 's'}`);
      apply('dates', { start, end });
    }
    const t0 = b.travelers || { adults: 1, children: [] };
    let adults = Number.isInteger(input.adults) && input.adults > 0 ? input.adults : t0.adults;
    let kids = [...(t0.children || [])];
    const ages = (input.children_ages || []).filter((a: any) => Number.isInteger(a) && a >= 0 && a <= 17);
    if (input.children_mode === 'set') kids = ages;
    else if (input.children_mode === 'add') kids = [...kids, ...ages];
    else if (input.children_mode === 'none') kids = [];
    if (adults !== t0.adults || JSON.stringify(kids) !== JSON.stringify(t0.children || [])) {
      if (adults + kids.length > 6) return err('Up to 6 travelers.', label);
      chips.push(`${travelersText(t0)} → ${travelersText({ adults, children: kids })}`);
      apply('travelers', { adults, children: kids });
    }
    if (input.cabin && input.cabin !== 'unchanged' && CABINS.includes(input.cabin) && input.cabin !== b.cabin?.value) {
      chips.push(`${CABIN_LABELS[b.cabin?.value] || 'Economy'} → ${CABIN_LABELS[input.cabin]}`);
      apply('cabin', input.cabin);
    }
    if (Number.isInteger(input.budget_usd) && input.budget_usd >= 0) {
      const was = b.budget?.amount || null;
      const now = input.budget_usd > 0 ? input.budget_usd : null;
      if (was !== now) { chips.push(`${was ? `Budget ${fmtMoney(was)}` : 'No budget'} → ${now ? `Budget ${fmtMoney(now)}` : 'No budget'}`); apply('budget', now); }
    }
    if (typeof input.area === 'string' && input.area.trim()) {
      const before = b.anchor?.value || 'the centre';
      const next = setBriefField(b, 'pref:area', input.area.trim(), places);
      if (!next.prefs || !next.prefs.area) return err(`We don't know an area called "${input.area}" in ${cityName(places, b.destination?.value)}; the area chips in Edit trip list the ones we know.`, label);
      if (next.anchor?.value !== before) { chips.push(`Near ${before} → near ${next.anchor.value}`); b = next; ops.push({ field: 'pref:area', value: input.area.trim() }); }
    }
  } catch (e: any) {
    return err('That change could not be previewed; the traveler can make it in Edit trip.', label);
  }
  if (!ops.length) return err('That is already the trip: nothing would change.', label);
  // On Check your trip nothing has been searched yet, so a change is free (Find plans searches as today).
  const paid = c.screen === 'plans' || c.screen === 'plan';
  const id = newId(c);
  c.proposals.set(id, { id, kind: 'brief', cost: paid ? 'paid' : 'free', chips, ops, searches_left: c.searchesLeft });
  return {
    label,
    content: {
      proposal_id: id, changes: chips, needs_search: paid, searches_left_today: c.searchesLeft,
      note: paid ? 'This needs a new search; the traveler confirms with one tap (it uses one of today\'s searches). You cannot start it.' : 'Free: the trip on Check your trip changes when the traveler applies it; Find plans then searches as usual.',
    },
  };
}

/** Run one tool call. Unknown tools (e.g. a "search") are refused: no tool can search. Never throws. */
export async function runTool(name: string, input: any, c: ToolCtx): Promise<ToolOut> {
  const inp = input && typeof input === 'object' ? input : {};
  let out: ToolOut;
  try {
    if (!ASK_TOOL_NAMES.includes(name)) out = err(`There is no tool "${name}". Itinera can't search, book or hold from the chat; propose_brief_change lets the traveler confirm a new search.`, 'Thinking…');
    else if (name === 'get_flight') out = getFlight(c, inp);
    else if (name === 'get_hotel') out = await getHotel(c, inp);
    else if (name === 'city_guide') out = await getGuide(c, inp);
    else if (name === 'explain_plan') out = explainPlan(c, inp);
    else if (name === 'compare') out = compare(c, inp);
    else if (name === 'filter_current_results') out = filterResults(c, inp);
    else out = proposeChange(c, inp);
  } catch (e: any) {
    out = err('That lookup failed. Answer with what you have.', TOOL_LABELS[name] || 'Thinking…');
  }
  c.log.push({ name, ok: !out.is_error });
  return out;
}

/** A cited item's chip text, built by code from the stored data ("United · 1 stop · 4 h 15 m at EWR · $1,766"). */
export function citeChip(c: { result: any; brief: any; places: any }, kind: string, id: string): { kind: string; id: string; text: string; url?: string; source?: string } | null {
  const pool = c.result ? resultPool(c.result) : null;
  if (kind === 'flight' && pool) {
    const f = pool.flights.get(id);
    if (!f) return null;
    const lay = (f.directions || [])[0]?.layovers || [];
    const longest = lay.reduce((m: any, l: any) => (!m || l.minutes > m.minutes ? l : m), null);
    const out = (f.directions || [])[0];
    const text = [f.airline, out ? `${fmtTime(out.dep)} → ${fmtTime(out.arr)}` : '', f.stops_max === 0 ? 'Nonstop' : `${f.stops_max} stop${f.stops_max === 1 ? '' : 's'}`, longest ? `${fmtDuration(longest.minutes)} at ${longest.airport}` : '', Number.isFinite(f.total) ? fmtMoney(f.total) : ''].filter(Boolean).join(' · ');
    const url = known(f.item_url) ? f.item_url : known(f.search_url) ? f.search_url : undefined;
    return { kind, id, text, ...(url ? { url, source: f.source } : {}) };
  }
  if (kind === 'hotel' && pool) {
    const s = pool.hotels.get(id);
    if (!s) return null;
    const text = [s.name, known(s.area) ? s.area : '', s.review && Number.isFinite(s.review.score10) ? `${s.review.score10}/10` : '', Number.isFinite(s.walk_min) ? `${s.walk_min} min walk` : '', Number.isFinite(s.total) ? `${fmtMoney(s.total)} for ${s.nights} night${s.nights === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
    const url = known(s.item_url) ? s.item_url : known(s.search_url) ? s.search_url : undefined;
    return { kind, id, text, ...(url ? { url, source: s.source } : {}) };
  }
  if (kind === 'plan' && c.result) {
    const p = (c.result.plans || []).find((x: any) => String(x.key) === id);
    return p ? { kind, id, text: `${p.label} · ${fmtMoney(p.total)}` } : null;
  }
  if (kind === 'city') {
    const name = c.places?.cities?.[id]?.name;
    return name ? { kind, id, text: name } : null;
  }
  return null;
}
