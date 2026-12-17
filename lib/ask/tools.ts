// Ask Itinera (b): the tools the model may call; we run them. None can book or hold, and none
// searches except run_search, which only starts the change the model proposed in its previous
// reply after the traveler said yes in words (code checks the proposal exists, is unused and
// fits today's searches; the page then runs its own search through POST /api/search).
// They read the stored run and reuse the page's own code: rank.js filters, compare.js, the
// present.js "why" line, setBriefField for the preview, lib/hotel-details.ts and lib/city-guide.ts
// (their own kill switch, caps and caches). Free changes (filter, choose, undo, a trip change on
// Check your trip) come back as code-made `actions` the page applies right away (no buttons, Kamal).

import { randomUUID } from 'node:crypto';
import { flightFacts, hotelFacts, fareStatus, resultPool, staysForFlight, stepIds, type AskScreen, type Picked, type Change, type View, type TripCheck, type Control } from './snapshot.ts';
import { ASK_FLIGHT_FILTERS, ASK_HOTEL_FILTERS, ASK_HOTEL_SORTS, ASK_TOOL_NAMES, ASK_TOOL_NAMES_ONE_PAGE, ASK_TOGGLES, ASK_PREFS, ASK_SHARE_AS, ASK_SEATS, TRIP_LIMITS } from './schema.ts';
import type { Arrangement } from './snapshot.ts';
import { showApply, arrangementDigest, OP_FIXED, OP_THEMES, sectionName } from '../../src/ui/onepage.js';
import { normStep, drawStep, isDefaultDraw, isScope, scopeKind, isPlanPart, arrangeWords } from '../../src/curation/arrange.js';
import { stepFromResult } from '../../src/curation/arrange-steps.js';
import { SHELF_KEYS } from '../../src/curation/shelves.js';
import { hotelDetails } from '../hotel-details.ts';
import { cityGuide, briefCities } from '../city-guide.ts';
import { cabinPriced } from '../cabin.ts';
import { learnCities, knownCity, lower, type Learned } from '../places-learned.ts';
import { capTake, capGive } from '../user-caps.ts';
import { writePrefs, readPrefs, profileConfirm, profileYes } from '../prefs.ts';
import { profileField, valueFromTool, fieldText, profileValue, profileBlock } from '../../src/curation/profile.js';
import { discover, rehome, DISCOVER_PER_ROUND, DISCOVER_MORE_MAX, DISCOVER_SHOWN_MAX } from '../discover.ts';
import { resolveStayArea } from '../stay-area.ts';
import { CARD_FACT_KEYS, CARD_FACTS_MAX, CARD_FACT_NAMES, cleanFactKeys, cleanFactPlace } from '../../src/curation/card-facts.js';
import { readStayStyle, styleArea } from '../stay-style.ts';
import { STYLE_KINDS, styleWant, styleChipText } from '../../src/curation/style.js';
import { findArea, stayAreaText, gatewayOf } from '../../src/curation/prefs.js';
import { findAirport, airportChoice, airportChoicesOf, flightAirportOf } from '../../src/curation/airport.js';
import { rankAirports } from '../no-flights.ts';
import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import type { Store } from '../store/types.ts';
import type { FetchLike } from '../http.ts';
import { packJson, snapshotResult } from '../trip.ts';
import { filterFlights, filterHotels, sortHotels, sortFlights } from '../../src/curation/rank.js';
import { compareFlights } from '../../src/curation/compare.js';
import { whyText } from '../../src/curation/present.js';
import { missCaveat } from '../../src/curation/options.js';
import { setBriefField, CABINS, CABIN_LABELS } from '../../src/intake/parse.js';
import { toTrip, views, editTrip, staysOf, TRIP_LIMITS as LIMITS } from '../../src/trip/model.js';
import { fmtMoney, fmtDateRange, addDays } from '../../src/curation/time.js';
import { walkLimit, tierCost } from '../../src/curation/checks.js';
import { validateBrief, BadBrief } from '../validate.ts';
import { versionLabel, versionsAsk, VERSION_ROWS, VERSIONS_MAX, VERSION_BATCH_MAX } from '../../src/ui/versions.js';

export const MAX_TOOL_CALLS = 4;
/** A proposed search waits this long for the traveler's yes. */
export const PROPOSAL_TTL_MS = 30 * 60 * 1000;

/** A change the page applies (code-made; the model only chose to call the tool). */
export type AskAction =
  { type: 'filter'; what: string; view: { flight_filters: string[]; hotel_filters: string[]; hotel_sort: string; max_total_usd: number } }
  | { type: 'choose'; what: string; kind: 'flight' | 'hotel' | 'plan'; id: string }
  | { type: 'brief'; what: string; ops: { field: string; value: any }[]; guessed?: boolean }
  | { type: 'search'; what: string; ops: { field: string; value: any }[]; proposal_id: string; recheck?: boolean }
  | { type: 'undo'; what: string }
  // The one page (ITINERA_ONE_PAGE): an arrangement of the view (checked against the page), "share this",
  // a move of the page (go_to: a place code checked, e.g. start, hotel_porto + map) and a trip to plan (plan_trip).
  | { type: 'show'; what: string; steps: { do: string; section: string; items: string[]; order: string[] }[] }
  | { type: 'share'; what: string; as: string }
  | { type: 'go'; what: string; place: string; view: string; then?: string; back?: number }
  | { type: 'plan'; what: string; agreed: string; ready: boolean; idea?: string; places?: string[]; fresh?: boolean }
  // Anything else on the page, by the ref of a control the page drew (src/ui/act.js): paid only after a typed
  // yes (run_search), confirmed after a yes to the question (confirm_id), a link to another site only when asked.
  | { type: 'act'; what: string; steps: ActStep[]; paid?: boolean; confirmed?: boolean; external?: boolean; proposal_id?: string }
  // Approved item 6: a card grid arranged as the traveler asked (checked here and again on the page), or the plan's parts.
  | { type: 'arrange'; what: string; scope: string; arrange?: any; reset?: boolean; plan?: { move: string; before: string; fold: string[]; unfold: string[] }; card_facts?: { keys: string[]; place: any } }
  // Compare plans (#97): versions of the trip. add (after the typed yes: run_search) searches each version's brief;
  // board, close, choose and remove only change what the page shows (free).
  | { type: 'versions'; what: string; do: 'add' | 'board' | 'close' | 'choose' | 'remove'; version?: string; rows?: string[]; add?: VersionAdd[]; proposal_id?: string }
  // CABIN-2: the flights named shown in another cabin, as the page's cabin control does (a fare check per flight
  // not priced yet, only after their typed yes: run_search; free when every one is priced). legs [] on 1 city.
  | { type: 'cabin'; what: string; cabin: string; legs: string[]; mode?: 'show' | 'compare' | 'version'; proposal_id?: string }
  // DISCOVER-1: places suggested for their words, as versions on the board (free; a pick fills the brief).
  | { type: 'discover'; what: string; ideas: any }
  // DEMO-1: their home airport city, once they confirm or state it (kept per user in prefs; free).
  | { type: 'home'; what: string; city: string; name: string }
  /** PROFILE-1: a profile change they said yes to (the server kept it; the page reads it again). */
  | { type: 'profile'; what: string };
/** One version to add: the trip's brief with these ops (dates, a place), and its code-built label. */
export type VersionAdd = { ops: { field: string; value: any }[]; label: string; sub: string; start: string; end: string; dest: string; from?: string; input?: VersionItem; retry?: boolean };
/** UX-2 (Kamal: compare places): what the model asked for one version (dates, and another place or home city). */
export type VersionItem = { start: string; end: string; destination_city: string; cities: string[]; origin_city: string };

/**
 * One version from the model's item: the trip with these dates and, when asked, another place (1 city: destination_city;
 * 2 cities: another city pair, cities; or destination_city to make it one city) or another home city (origin_city).
 * Checked as a search would be. → the version, or the reason in plain words.
 */
export function versionFromItem(c: ToolCtx, it: any): (VersionAdd & { brief: any }) | string {
  const item: VersionItem = {
    start: String(it?.start || ''), end: String(it?.end || ''),
    destination_city: typeof it?.destination_city === 'string' ? it.destination_city.trim() : '',
    cities: Array.isArray(it?.cities) ? it.cities.filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()).slice(0, LIMITS.stays) : [],
    origin_city: typeof it?.origin_city === 'string' ? it.origin_city.trim() : '',
  };
  const multi = Array.isArray(c.brief?.cities) && c.brief.cities.length > 1;
  if (item.cities.length && !multi) return 'Other stops are for a trip of several stops; name the one place instead (destination_city).';
  if (item.cities.length && item.cities.length !== c.brief.cities.length) return 'Name every stop, in visiting order.';
  const r = briefOps(c.brief, { start: item.start, end: item.end, destination_city: item.cities.length ? '' : item.destination_city, origin_city: item.origin_city }, c.data.places, c.data.config);
  if ('error' in r) return r.error;
  const ops = r.ops.filter((o) => ['dates', 'destination', 'origin'].includes(o.field));
  let next = r.brief;
  if (item.cities.length >= 2) {
    const keys = item.cities.map((w) => cityKey(c.data.places, w));
    const bad = keys.findIndex((k) => !k.key);
    if (bad >= 0) return keys[bad].options ? `"${item.cities[bad]}" could be ${keys[bad].options.join(' or ')}: ask which.` : placeUnknown(item.cities[bad]);
    const pair = keys.map((k) => k.key as string);
    if (new Set(pair).size !== pair.length) return 'Each stop must be a different city.';
    if (pair.join('+') !== c.brief.cities.map((x: any) => x.value).join('+')) {
      const op = { field: 'cities', value: pair.map((k) => ({ value: k })) };
      try { next = setBriefField(next, op.field, op.value, c.data.places); } catch { return 'That pair of cities could not be planned.'; }
      ops.push(op);
    }
  }
  if (!ops.length) return 'Those are the dates and places of the trip on screen: nothing would change.';
  const why = searchBlocker(c, next);
  if (why) return blocked(why);
  const cities = Array.isArray(next.cities) && next.cities.length > 1 ? next.cities.map((x: any) => x.value).join('+') : String(next.destination?.value || '');
  const l = versionLabel(c.brief, next, c.data.places);
  return { ops, label: l.label, sub: l.sub, start: String(next.dates?.start || ''), end: String(next.dates?.end || ''), dest: cities, from: String(next.origin?.value || ''), input: item, brief: next };
}
export type ActStep = { ref: string; op: string; value: string; label: string };
/** A proposed trip change on Plans / Plan, kept in the store until the traveler's yes (or 30 min). recheck: the same trip, fresh prices. */
export type Proposal = { id: string; chips: string[]; ops: { field: string; value: any }[]; run_id: string | null; at: number; used: boolean; recheck?: boolean; act?: ActStep[]; versions?: VersionAdd[]; note?: string; input?: any; dates?: ProposalDates | null; kind?: 'cabin'; cabin?: { cabin: string; legs: string[]; mode?: 'show' | 'compare' | 'version' } };
/**
 * UX-2 (Kamal: "when user directs AI to search for new dates, AI opens a calendar for user to visualize the dates"): a
 * proposal that moves the dates carries them, code-made, so the page draws them on a calendar under the reply: the
 * trip on screen and each proposed range (its label). The traveler may adjust a range there (amendProposal) before the yes.
 */
export type ProposalDates = { current: { start: string; end: string }; proposed: { start: string; end: string; label: string; index?: number }[]; kind: 'versions' | 'trip' };
/** A destructive control the model asked about (remove a trip, clear the list, sign out), kept until the traveler's yes (or 30 min). */
export type Confirm = { id: string; steps: ActStep[]; what: string; at: number; used: boolean };

export type ToolCtx = {
  screen: AskScreen; runId: string | null; result: any; brief: any; picked: Picked; sample: boolean;
  data: { places: any; airports: any; config: any; offers?: any };
  settings: Settings; budget: Budget; store: Store; fetch: FetchLike; sources: any; now?: () => number;
  searchesLeft: number;
  /** DEMO-1 (#111): the signed-in user (a guest's discoveries count against its own cap) and the env it is read from. */
  user?: string | null;
  env?: Record<string, string | undefined>;
  /** Compare plans (#97): version searches left today (ITINERA_VERSIONS_PER_DAY). */
  versionsLeft?: number;
  /** UX-2 (H6): the versions the previous reply proposed, still waiting for the traveler's yes (a follow-up adds to them). */
  waitingVersions?: VersionAdd[] | null;
  /** The proposal_id of the previous reply, if it proposed a search (from the tab), and the chat's changes. */
  lastProposalId: string;
  changes: Change[];
  /** Made this message: the page's actions, and a new proposal (the latest wins). */
  actions: AskAction[];
  proposal: Proposal | null;
  /** Tests and the run log: what the tools reached for this message. */
  log: { name: string; ok: boolean; paid?: string }[];
  /** ITINERA_ONE_PAGE: the one page's tools, and its sections as the page sent them. */
  onePage?: boolean;
  arrangement?: Arrangement | null;
  /** One page: the first search is running; a trip change is a proposal (a typed yes restarts it). */
  searching?: boolean;
  /** One page: the page's own state (lib/ask/snapshot.ts cleanView) and the trip check as it stands. */
  view?: View | null;
  tripCheck?: TripCheck | null;
  /** One page: the controls the page drew (act), the traveler's latest words, the confirmation the previous reply asked for, and one made now. */
  controls?: Control[] | null;
  message?: string;
  lastConfirmId?: string;
  confirm?: { id: string; what: string } | null;
  /** UX-3 (H12): a tool looked a place up in this message (the honest-reply guard checks a reply about a place has one). */
  placeTool?: boolean;
  placeQs?: Record<string, string>;
  /** UX-3 (H12): the code-made Compare / Replace question for a place (#102), shown with its two reply buttons. */
  placeAsk?: { question: string; choices: string[]; place?: PlaceAsked } | null;
  /** UX-3 (H12): cities looked up in this message (the page adds them to its lists, as after a reading). */
  learned?: Learned | null;
  /**
   * CHAT-SPEED: something on screen asked them a question just before this message (the previous reply asked one, or
   * the search found nothing to plan with and the page asks what to search instead), so an answer can be the yes.
   */
  asked?: boolean;
  /** CHAT-SPEED: their answer was the yes, and the search started with no second confirmation. */
  answeredYes?: boolean;
};

/** UX-4 (H14): the place a Compare / Replace question is about, as city keys (what its buttons act on). */
export type PlaceAsked = { destination_city?: string; cities?: string[]; origin_city?: string };

export type ToolOut = { content: any; is_error?: boolean; label: string };
const err = (reason: string, label: string): ToolOut => ({ content: { error: reason }, is_error: true, label });

/** What the page says while a tool runs (named by code, never by the model). */
export const TOOL_LABELS: Record<string, string> = {
  get_flight: 'Checking the flight…', get_hotel: "Checking the hotel's listing…", city_guide: 'Reading the city guide…',
  explain_plan: 'Reading how we picked…', compare: 'Comparing them…', filter_current_results: 'Looking through what we found…',
  choose_option: 'Changing your pick…', undo_last_change: 'Undoing the last change…', propose_brief_change: 'Preparing the change…', run_search: 'Starting the search…',
  show: 'Arranging the page…', share_link: 'Getting it ready…', go_to: 'Moving the page…', plan_trip: 'Planning your trip…', act: 'Doing it on the page…',
  arrange: 'Arranging the page…', versions: 'Lining up the versions…', cabin_fares: 'Checking the cabins…',
  discover: 'Finding places that fit…', profile: 'Checking your profile…',
};

const noResults = (label: string) => err('There are no search results on this screen yet. Answer from the trip itself or general knowledge.', label);
const known = (v: any) => v !== undefined && v !== null && v !== 'missing' && v !== '';
const ctxFor = (c: ToolCtx) => ({ brief: c.brief, config: c.data.config, now: c.now ? c.now() : Date.now(), airports: c.data.airports, places: c.data.places });
const planFlights = (p: any) => (Array.isArray(p.flights) ? p.flights : p.flight ? [p.flight] : []).filter(Boolean);
const planStays = (p: any) => (Array.isArray(p.stays) ? p.stays : p.stay ? [p.stay] : []).filter(Boolean);
const choosable = (o: any) => Number.isFinite(o && o.total);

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

/**
 * HOTEL-1 (Kamal: "the chat can't find hotels beyond the visible page"): every hotel of these results by name, the
 * ones under Show more and See all too. One row per hotel: the offer a plan with the chosen flight can use (its dates),
 * else the cheapest priced one. Case, accents and punctuation are ignored; every word asked must be in the name.
 */
export function findHotelsByName(c: { result: any; picked?: Picked }, words: string, max = 6): any[] {
  const norm = (t: any) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const want = norm(words).split(' ').filter((w) => w.length > 1 && !['hotel', 'the', 'and'].includes(w));
  if (!want.length || !c.result) return [];
  const { hotels, flights } = resultPool(c.result);
  const f = !c.result.multi ? flights.get(String((c.picked && c.picked.flight_id) || '')) || c.result.plans?.[0]?.flight : null;
  const here = new Set(f ? staysForFlight(c.result, f).map((s: any) => String(s.id)) : []);
  const rank = (x: any) => (here.has(String(x.id)) ? 0 : 2) + (choosable(x) ? 0 : 1);
  const byHotel = new Map<string, any>();
  for (const s of hotels.values()) {
    const name = ` ${norm(s.name)} `;
    if (!want.every((w) => name.includes(` ${w} `) || name.includes(w))) continue;
    const k = known(s.hotel_id) ? `${s.source}|${s.hotel_id}` : String(s.id);
    const cur = byHotel.get(k);
    if (!cur || rank(s) < rank(cur) || (rank(s) === rank(cur) && (Number.isFinite(s.total) ? s.total : Infinity) < (Number.isFinite(cur.total) ? cur.total : Infinity))) byHotel.set(k, s);
  }
  const cityOf = (s: any) => (c.result.cities || []).find((x: any) => (Array.isArray(x.stays) ? x.stays : Object.values(x.stays || {}).flat()).some((y: any) => y && y.id === s.id));
  return [...byHotel.values()].sort((a, b) => norm(a.name).length - norm(b.name).length || String(a.id).localeCompare(String(b.id))).slice(0, max)
    .map((s) => { const city = c.result.multi ? cityOf(s) : null; return { ...hotelFacts(s), ...(city ? { city: city.city } : {}) }; });
}

async function getHotel(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.get_hotel;
  if (!c.result) return noResults(label);
  let s = findStayCtx(c, input.id);
  if (!s) {
    // HOTEL-1: a name (or part of one): every hotel of these results is searched, not only the cards in view.
    const hits = findHotelsByName(c, String(input.id || ''));
    if (!hits.length) return err(`No hotel called or with id "${String(input.id).slice(0, 60)}" in these results (${resultPool(c.result).hotels.size} hotels searched).`, label);
    if (hits.length > 1) return { label, content: { matches: hits, note: 'Several hotels of these results match: use one id (choose_option, get_hotel), or ask which one they mean.' } };
    s = findStayCtx(c, hits[0].id);
  }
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
      flights: planFlights(p).map((f: any) => ({ id: String(f.id), airline: f.airline, price: f.total, ...(fareStatus(f) ? { fare: fareStatus(f) } : {}), checks_missed: misses(f), passed_every_check: !(f.failures || []).length })),
      hotels: planStays(p).map((s: any) => ({ id: String(s.id), name: s.name, price: s.total, checks_missed: misses(s), passed_every_check: !(s.failures || []).length })),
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


function filterResults(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.filter_current_results;
  if (!c.result) return noResults(label);
  const ff = (input.flight_filters || []).filter((k: string) => (ASK_FLIGHT_FILTERS as readonly string[]).includes(k));
  const hf = (input.hotel_filters || []).filter((k: string) => (ASK_HOTEL_FILTERS as readonly string[]).includes(k));
  const sort = (ASK_HOTEL_SORTS as readonly string[]).includes(input.hotel_sort) ? input.hotel_sort : 'rec';
  const max = Number.isInteger(input.max_total_usd) && input.max_total_usd > 0 ? input.max_total_usd : -1;
  const ok = (o: any) => Number.isFinite(o.total) && !(o.failures || []).length;
  let walkMax = 15;
  try { walkMax = walkLimit(c.brief, c.data.config, c.result.suspended_toggles || []) || 15; } catch { /* default */ }
  if (c.result.multi) return filterMulti(c, ff, hf, sort, max, walkMax, label);
  const flights = sortFlights(filterFlights((c.result.flights || []).filter(ok), ff), 'price');
  const pickedF = resultPool(c.result).flights.get(String(c.picked.flight_id || '')) || (c.result.plans?.[0]?.flight) || flights[0];
  const ranked = (s: any) => s.total + tierCost(s, c.brief); // STAY-1: cheapest among the well rated first, the others after
  const stays = sortHotels(filterHotels(staysForFlight(c.result, pickedF).filter(ok), hf, walkMax), sort, ranked);
  // Flight + hotel under the traveler's total: each flight with the hotels of its own window.
  let pairs: any[] = [];
  if (max > 0) {
    for (const f of flights) {
      const hs = sortHotels(filterHotels(staysForFlight(c.result, f).filter(ok), hf, walkMax), 'price');
      for (const s of hs) if (f.total + s.total <= max) pairs.push({ flight_id: String(f.id), hotel_id: String(s.id), total: f.total + s.total, low: tierCost(s, null) ? 1 : 0 });
    }
    pairs = pairs.sort((a, b) => a.low - b.low || a.total - b.total).map(({ low, ...p }) => p);
  }
  const words = [
    ...ff.map((k: string) => FLIGHT_WORDS[k]),
    ...hf.map((k: string) => hotelWords(walkMax)[k]),
    ...(sort !== 'rec' ? [`hotels by ${({ price: 'price', rating: 'rating', walk: 'walk' } as any)[sort]}`] : []),
    ...(max > 0 ? [`up to ${fmtMoney(max)} in all`] : []),
  ];
  // Something is left for every filter asked for (a flight-only filter with no flight left is nothing to show).
  const any = (ff.length ? flights.length : 1) && (hf.length || sort !== 'rec' ? stays.length : 1) && (max > 0 ? pairs.length : 1);
  if (any && words.length) c.actions.push({ type: 'filter', what: `Showing ${words.join(', ')}`, view: { flight_filters: ff, hotel_filters: hf, hotel_sort: sort, max_total_usd: max } });
  return {
    label,
    content: {
      flight_filters: ff, hotel_filters: hf, hotel_sort: sort, max_total_usd: max,
      flights_matching: flights.length, hotels_matching: stays.length,
      top_flights: flights.slice(0, 3).map((f: any) => flightFacts(f)),
      top_hotels: stays.slice(0, 3).map((s: any) => hotelFacts(s)),
      ...(max > 0 ? { pairs_under_max: pairs.length, top_pairs: pairs.slice(0, 3) } : {}),
      applied: Boolean(any && words.length),
      note: any ? 'Shown on the page now (free: the results already found). Say so in one sentence.' : 'Nothing we found matches, so the page is unchanged. The same route and dates would return the same flights; a change to the trip might help.',
    },
  };
}

const FLIGHT_WORDS: Record<string, string> = { nonstop: 'nonstop only', max1: 'max 1 stop', morning: 'morning departures', noredeye: 'no red-eyes' };
const hotelWords = (walkMax: number): Record<string, string> => ({ five: '5★ only', four: '4★+', freecancel: 'free cancellation', walk: `under ${walkMax} min walk` });

/**
 * A 2-city trip: the same filters on every leg's flight list and every city's hotel list (the
 * page's own lists, mixf0… and mixh0…). Applied only when each list keeps at least one option;
 * otherwise nothing changes and the counts per leg and city say where nothing matches.
 */
function filterMulti(c: ToolCtx, ff: string[], hf: string[], sort: string, max: number, walkMax: number, label: string): ToolOut {
  const priced = (o: any) => Number.isFinite(o && o.total);
  const legs = (c.result.legs || []).map((l: any) => {
    const list = sortFlights(filterFlights(((l && l.flights) || []).filter(priced), ff), 'price');
    return { leg: `${cityName(c.data.places, l.from)} → ${cityName(c.data.places, l.to)}`, flights_matching: list.length, top_flights: list.slice(0, 2).map((f: any) => flightFacts(f)) };
  });
  const cities = (c.result.cities || []).map((x: any) => {
    const all = Array.isArray(x && x.stays) ? x.stays : Object.values((x && x.stays) || {}).flat();
    const list = sortHotels(filterHotels((all as any[]).filter(priced), hf, walkMax), sort, (s: any) => s.total + tierCost(s, null));
    return { city: cityName(c.data.places, x.city), hotels_matching: list.length, top_hotels: list.slice(0, 2).map((s: any) => hotelFacts(s)) };
  });
  const words = [...ff.map((k) => FLIGHT_WORDS[k]), ...hf.map((k) => hotelWords(walkMax)[k]), ...(sort !== 'rec' ? [`hotels by ${({ price: 'price', rating: 'rating', walk: 'walk' } as any)[sort]}`] : [])];
  const any = (!ff.length || legs.every((l: any) => l.flights_matching > 0)) && (!(hf.length || sort !== 'rec') || cities.every((x: any) => x.hotels_matching > 0));
  const applied = Boolean(any && words.length);
  if (applied) c.actions.push({ type: 'filter', what: `Showing ${words.join(', ')} on every leg and city`, view: { flight_filters: ff, hotel_filters: hf, hotel_sort: sort, max_total_usd: -1 } });
  return {
    label,
    content: {
      flight_filters: ff, hotel_filters: hf, hotel_sort: sort, legs, cities, applied,
      ...(max > 0 ? { max_total_usd: 'not used on a 2-city trip: each plan total is on the page' } : {}),
      note: applied ? 'Shown on the page now, on every leg and city (free: the results already found). Say so in one sentence.'
        : 'Nothing changed on the page: at least one leg or city has no option that matches (see the counts). Say which, in words.',
    },
  };
}

function chooseOption(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.choose_option;
  if (!c.result || (c.screen !== 'plans' && c.screen !== 'plan')) return err('Choosing works on the Plans page, once there are results.', label);
  const pool = resultPool(c.result);
  let id = String(input.id || '');
  if (c.onePage && input.kind === 'plan') {
    const p = (c.result.plans || []).find((x: any) => String(x.key) === id);
    if (!p) return err(`No plan "${id}"; the plans are ${(c.result.plans || []).map((x: any) => x.key).join(', ') || 'none'}.`, label);
    if (c.picked.plan_key === id) return err('That plan is already the one chosen.', label);
    c.actions.push({ type: 'choose', what: `Plan: ${p.label}`, kind: 'plan', id });
    return { label, content: { chosen: { key: p.key, label: p.label, total: p.total }, note: 'Chosen on the page now: the plan builds below the table (free, can be undone). Say so in one sentence.' } };
  }
  const kind = input.kind === 'flight' ? 'flight' : 'hotel';
  let o = kind === 'flight' ? pool.flights.get(id) : pool.hotels.get(id);
  // HOTEL-1: a hotel named instead of its id, from any part of these results (one match only).
  if (!o && kind === 'hotel') { const hits = findHotelsByName(c, id); if (hits.length === 1) { o = pool.hotels.get(hits[0].id); id = hits[0].id; } }
  if (!o) return err(`No ${kind} with id "${id}" in these results.`, label);
  if (!choosable(o)) return err(`That ${kind} has no price for these dates, so it can't be chosen.`, label);
  if (kind === 'hotel' && !c.result.multi) {
    const f = pool.flights.get(String(c.picked.flight_id || '')) || c.result.plans?.[0]?.flight;
    if (f && !staysForFlight(c.result, f).some((s: any) => String(s.id) === id)) return err('That hotel is for other dates than the chosen flight; choose a matching flight first.', label);
  }
  const was = kind === 'flight' ? c.picked.flight_id : c.picked.hotel_id;
  if (was === id) return err(`That ${kind} is already the one chosen.`, label);
  const name = kind === 'flight' ? `${o.airline} flight` : o.name;
  c.actions.push({ type: 'choose', what: `${kind === 'flight' ? 'Flight' : 'Hotel'}: ${name}`, kind, id });
  return { label, content: { chosen: kind === 'flight' ? flightFacts(o) : hotelFacts(o), note: 'Chosen on the page now (free, can be undone). Say so in one sentence.' } };
}

function undoLast(c: ToolCtx): ToolOut {
  const label = TOOL_LABELS.undo_last_change;
  const last = [...c.changes].reverse().find((x) => x.kind);
  if (!last) return err('No change has been made from this chat yet, so there is nothing to undo. The page\'s own controls change other things.', label);
  if (last.kind === 'brief' && !last.from_run) return err('The results before that search are not available to reopen.', label);
  c.actions.push({ type: 'undo', what: `Undid: ${last.what}` });
  return { label, content: { undoing: last.what, kind: last.kind, note: last.kind === 'brief' ? 'The results from before that search reopen from the store (no new search).' : 'Undone on the page now.' } };
}

/** A city key from the traveler's words: places' key or name (learned cities are in places too, #88); several → options. */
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

/** UX-3 (H12): a place that was looked up and couldn't be placed: said plainly, never "write it in Edit trip" (the one page has none). */
export const placeUnknown = (words: string, ask = '') => (ask
  ? `We looked "${words}" up: it is too broad or unclear for one airport. Ask them one short question (for example: ${ask}).`
  : `We looked "${words}" up and couldn't place it as somewhere to fly to. Say so plainly and ask which place they mean (with its country).`);
/** PLACE-1: the question the lookup worded for a place too broad or unclear ('' when it had none). */
const placeAskOf = (c: ToolCtx, words: string) => (c.placeQs && c.placeQs[lower(String(words || ''))]) || '';

/**
 * UX-3 (H12): places the chat names that we don't have yet are looked up once, as the reading does (#88: one Haiku call
 * per new city, ever, within the $ caps; a city learned joins the page's lists through the reply's `learned`).
 */
export async function learnPlaces(c: ToolCtx, words: string[]): Promise<void> {
  const todo = [...new Set(words.map((w) => String(w || '').trim()).filter(Boolean))].filter((w) => { const k = cityKey(c.data.places, w); return !k.key && !k.options; });
  if (!todo.length || !c.settings || !c.budget || !c.fetch) return;
  try {
    const l = await learnCities(todo, { settings: c.settings, budget: c.budget, fetch: c.fetch, store: c.store, data: c.data });
    if (Object.keys(l.asks).length) c.placeQs = { ...(c.placeQs || {}), ...l.asks };
    if (Object.keys(l.added.cities).length) {
      const was = c.learned || { cities: {}, airports: {} };
      c.learned = { cities: { ...was.cities, ...l.added.cities }, airports: { ...was.airports, ...l.added.airports }, ...(l.added.entry || was.entry ? { entry: { ...(was.entry || {}), ...(l.added.entry || {}) } } : {}) };
    }
  } catch { /* it stays unknown: the tool says so */ }
}

/**
 * UX-3 (H12, decision #102): another place whose words say neither compare nor replace. Looked up (learnPlaces), then
 * the one question the page shows with two reply buttons; nothing changes. → { question, choices } or { error, say }
 * (error for the model, say for the traveler when code has to answer itself).
 */
export async function placeQuestion(c: ToolCtx, it: any): Promise<{ question: string; choices: string[] } | { error: string; say: string }> {
  const dest = typeof it?.destination_city === 'string' ? it.destination_city.trim() : '';
  const pair = Array.isArray(it?.cities) ? it.cities.filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()).slice(0, LIMITS.stays) : [];
  const from = typeof it?.origin_city === 'string' ? it.origin_city.trim() : '';
  const words = [dest, ...pair, from].filter(Boolean);
  if (!words.length) return { error: 'Name the place (destination_city, cities or origin_city).', say: 'Which place would you like to look at?' };
  c.placeTool = true;
  await learnPlaces(c, words);
  const names: string[] = [];
  const keys: string[] = [];
  for (const w of words) {
    const k = cityKey(c.data.places, w);
    if (k.options) return { error: `"${w}" could be ${k.options.join(' or ')}. Ask which one.`, say: `"${w}" could be ${k.options.join(' or ')}. Which one do you mean?` };
    if (!k.key) { const q = placeAskOf(c, w); return { error: placeUnknown(w, q), say: q || `I couldn't place "${w}" as somewhere to fly to. Which place do you mean, and in which country?` }; }
    names.push(cityName(c.data.places, k.key));
    keys.push(k.key);
  }
  const b = c.brief || {};
  const two = Array.isArray(b.cities) && b.cities.length > 1;
  const trip = two ? andList(b.cities.map((x: any) => cityName(c.data.places, x.value))) : cityName(c.data.places, b.destination?.value);
  const q = from && !dest && !pair.length
    ? `Compare flying from ${names[0]} with your trip from ${cityName(c.data.places, b.origin?.value)}, or replace it?`
    : `Compare ${andList(names.slice(0, pair.length || 1))} with your ${trip} trip, or replace it?`;
  // UX-4 (H14): the place itself goes with the question, so its two buttons are answered by code (placeTap), never by
  // sending the bare word "Compare" to the model (live: it opened the board of the date versions and dropped Paris).
  const place: PlaceAsked = dest ? { destination_city: keys[0] } : pair.length ? { cities: keys.slice(0, pair.length) } : { origin_city: keys[0] };
  c.placeAsk = { question: q, choices: ['Compare', 'Replace'], place };
  return { question: q, choices: ['Compare', 'Replace'] };
}

const travelersText = (t: any) => {
  const kids = (t.children || []).filter((a: any) => a !== null);
  return `${t.adults} adult${t.adults === 1 ? '' : 's'}${kids.length ? `, ${kids.length} child${kids.length === 1 ? '' : 'ren'} (${kids.join(', ')})` : ''}`;
};
const cityName = (places: any, k: string) => places?.cities?.[k]?.name || k || 'not set';
const andList = (l: string[]) => (l.length <= 2 ? l.join(' and ') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
/** flights / stays from a tool's input ('yes' | 'no'; '' = not said), or null when neither is said. */
export function bookingOf(input: any): { flights: string; stays: string } | null {
  const one = (v: any) => (v === 'yes' || v === 'no' ? v : '');
  const o = { flights: one(input && input.flights), stays: one(input && input.stays) };
  return o.flights || o.stays ? o : null;
}
/** Trip model P5: a trip's shape in words for the change chip ("Lisbon 4 · Porto 3 (own place), one way"). */
const tripWords = (t: any, places: any) => {
  const st = staysOf(t).map((s: any) => `${cityName(places, s.place)} ${s.nights}${s.book === 'own' ? ' (own place)' : ''}`).join(' · ');
  return `${st}${!t.start ? ', no flights' : !t.end ? ', one way' : t.end.place !== t.start.place ? `, ending in ${cityName(places, t.end.place)}` : ''}`;
};


const TOGGLE_NAMES: Record<string, string> = {
  nonstop_only: 'Nonstop only', no_overnight: 'No overnight flights', depart_after: 'Depart after', arrive_before: 'Arrive before', checked_bags: 'Checked bags',
  walkable: 'Walkable', free_cancellation_only: 'Free cancellation only', separate_beds: 'Separate beds',
};
const PREF_NAMES: Record<string, string> = { stay_max_min: 'Minutes to the centre', max_stops: 'Max stops', journey_ratio: 'Journey vs fastest', max_layover_min: 'Longest layover (min)', min_review: 'Lowest review score' };
const toggleText = (name: string, t: any) => {
  if (!t || !t.on) return 'off';
  const soft = t.strength === 'soft' ? ' if possible' : '';
  if (name === 'depart_after' || name === 'arrive_before') return `${t.value || ''}${soft}`.trim();
  if (name === 'walkable') return t.transit_ok ? 'by transit' : `${Number.isFinite(t.max_walk_min) ? t.max_walk_min : 'usual'} min walk${soft}`;
  return `on${soft}`;
};

/** Every brief field the traveler can change in words, as setBriefField ops on a copy. → { ops, chips } or an error. */
export function briefOps(b0: any, input: any, places: any, config: any): { ops: { field: string; value: any }[]; chips: string[]; brief: any } | { error: string } {
  const ops: { field: string; value: any }[] = [];
  const chips: string[] = [];
  let b = b0;
  const apply = (field: string, value: any) => { b = setBriefField(b, field, value, places); ops.push({ field, value }); };
  const city = (words: string) => {
    const r = cityKey(places, words);
    if (r.key) return r.key;
    throw new Error(r.options ? `"${words}" could be ${r.options.join(' or ')}. Ask which one, or use the full name.` : placeUnknown(words));
  };
  try {
    if (typeof input.origin_city === 'string' && input.origin_city.trim()) {
      const k = city(input.origin_city);
      if (k !== b.origin?.value) { chips.push(`From ${cityName(places, b.origin?.value)} → ${cityName(places, k)}`); apply('origin', k); }
    }
    // SWAP-1 (Kamal, live: "Porto first, then Lisbon" on a Lisbon + Porto trip became a Porto-only search): every stop
    // in trip order (2 to 4) is one change that keeps the stops, each with its own nights, and the same dates.
    const pairIn = Array.isArray(input.cities) ? input.cities.filter((w: any) => typeof w === 'string' && w.trim()) : [];
    if (pairIn.length) {
      const cur = Array.isArray(b.cities) ? b.cities : null;
      if (pairIn.length < 2 || pairIn.length > LIMITS.stays || (cur && pairIn.length !== cur.length)) throw new Error('Name every stop in trip order (cities); for one place use destination_city; to add or drop a stop use stops.');
      const keys = pairIn.map(city);
      if (new Set(keys).size !== keys.length) throw new Error('Each stop must be a different city.');
      if (!cur || cur.map((x: any) => x.value).join('>') !== keys.join('>')) {
        const nightsOf = (k: string) => { const x = cur && cur.find((y: any) => y.value === k); return x && Number.isInteger(x.nights) ? x.nights : null; };
        const was = cur ? cur.map((x: any) => `${cityName(places, x.value)}${Number.isInteger(x.nights) ? ` (${x.nights})` : ''}`).join(' then ') : cityName(places, b.destination?.value);
        const next = keys.map((k: string) => ({ value: k, nights: nightsOf(k) }));
        chips.push(`${was} → ${next.map((x: any) => `${cityName(places, x.value)}${Number.isInteger(x.nights) ? ` (${x.nights})` : ''}`).join(' then ')}`);
        apply('cities', next);
      }
    }
    if (!pairIn.length && typeof input.destination_city === 'string' && input.destination_city.trim()) {
      const k = city(input.destination_city);
      // PL follow-up to AI-6 (b): on a 2-city trip, naming its first city restates the trip, it doesn't drop the
      // second (live: "To Lisbon → Lisbon" made Lisbon + Porto a Lisbon-only trip, twice). Keeping only the first city
      // is said with its nights alone (city_nights [n]); the second city or another one is the one destination now.
      const restated = Array.isArray(b.cities) && k === b.destination?.value;
      const onlyIt = restated && Array.isArray(input.city_nights) && input.city_nights.filter((n: any) => Number.isInteger(n) && n > 0).length === 1;
      if (onlyIt || (!restated && (k !== b.destination?.value || Array.isArray(b.cities)))) { chips.push(`To ${Array.isArray(b.cities) ? b.cities.map((c: any) => cityName(places, c.value)).join(' + ') : cityName(places, b.destination?.value)} → ${cityName(places, k)}`); apply('destination', k); }
    }
    // Hotfix (Kamal, live 2026-11-22): the dates and the nights per city change together, dates first, so
    // the brief stays searchable ("Lisbon one day longer" = 5 + 3, and the trip ends a day later). The model
    // reads what they meant; code keeps the trip consistent (setBriefField drops a split that doesn't add up).
    // Trip model P5: any number of stops (2 to 4), one night count per stop in trip order (it was 2 cities only, so
    // "4 nights in Barcelona" on a 3-stop trip changed nothing, and new dates wiped every stop's nights).
    const multi = Array.isArray(b.cities) && b.cities.length >= 2;
    const nightsList = (input.city_nights || []).filter((n: any) => Number.isInteger(n) && n > 0);
    const split0 = multi ? b.cities.map((c: any) => c.nights) : [];
    const splitNew = multi && nightsList.length === b.cities.length && JSON.stringify(split0) !== JSON.stringify(nightsList) ? nightsList : null;
    const sumOf = (l: number[]) => l.reduce((n, x) => n + x, 0);
    const d = b.dates || {};
    const datesAsked = /^\d{4}-\d{2}-\d{2}$/.test(input.start || '') || /^\d{4}-\d{2}-\d{2}$/.test(input.end || '') || (Number.isInteger(input.nights) && input.nights > 0);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(input.start || '') ? input.start : d.start;
    let end = /^\d{4}-\d{2}-\d{2}$/.test(input.end || '') ? input.end : d.end;
    if (Number.isInteger(input.nights) && input.nights > 0) {
      if (!start) throw new Error('The trip has no start date yet, so nights alone can\'t be set; ask for the dates.');
      end = addDays(start, input.nights);
    } else if (input.start && !input.end && d.start && d.end && start !== d.start) end = addDays(start, d.nights || 1); // a new start keeps the length
    // A new split alone: the trip keeps its start and takes the split's length (the nights add up).
    if (splitNew && !datesAsked && start) end = addDays(start, sumOf(splitNew));
    if (start && end && (start !== d.start || end !== d.end)) {
      if (end <= start) throw new Error('The end date must be after the start date.');
      const n = Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
      if (n > 21) throw new Error('Trips are up to 21 nights.');
      if (start < (b.today || '0000')) throw new Error('That start date has passed.');
      const before = d.start ? `${fmtDateRange(d.start, d.end)}, ${d.nights} night${d.nights === 1 ? '' : 's'}` : 'no dates';
      chips.push(d.nights && n !== d.nights && start === d.start ? `${d.nights} → ${n} nights` : `${before} → ${fmtDateRange(start, end)}, ${n} night${n === 1 ? '' : 's'}`);
      apply('dates', { start, end });
    }
    if (splitNew) {
      const n = b.dates?.nights;
      const sum = sumOf(splitNew);
      if (b.dates?.start && Number.isInteger(n) && sum !== n) throw new Error(`Those nights per city (${splitNew.join(' + ')} = ${sum}) don't add up to the trip's ${n} nights. Ask which they mean: other dates, or another split.`);
      const names = b.cities.map((c: any) => cityName(places, c.value));
      const was = split0.every((x: any) => Number.isInteger(x)) ? split0.join(' + ') : 'not set';
      chips.push(`Nights in ${andList(names)}: ${was} → ${splitNew.join(' + ')}`);
      apply('city_nights', splitNew);
    } else if (multi && split0.every((x: any) => Number.isInteger(x)) && b.cities.some((c: any) => c.nights === null)) {
      // New dates of another length on a trip of 2+ stops: the old split no longer adds up, so it is open again.
      throw new Error(`With ${b.dates?.nights} nights, the split (${split0.join(' + ')} in ${andList(b.cities.map((c: any) => cityName(places, c.value)))}) no longer adds up. Ask how many nights in each city, then propose the dates and city_nights together.`);
    }
    // Trip model P5 (decision 122): the trip by block (add / drop a stop, their own place, where it ends), each through
    // editTrip on the Trip and back to the brief (setBriefField 'trip'); the limits are the Trip's own (validateTrip).
    const stopEdits = Array.isArray(input.stops) ? input.stops.filter((e: any) => e && typeof e.op === 'string' && e.op !== 'way') : [];
    if (stopEdits.length) {
      let trip: any = toTrip(b, places);
      const was = tripWords(trip, places);
      for (const e of stopEdits) {
        const stays = staysOf(trip);
        const find = (w: string) => {
          const k = city(w);
          const s = stays.find((x: any) => x.place === k);
          if (!s) throw new Error(`${cityName(places, k)} isn't a stop of this trip. Say so and ask what to change.`);
          return s;
        };
        let op: any = null;
        if (e.op === 'add') {
          if (!Number.isInteger(e.nights) || e.nights < 1) throw new Error(`Ask how many nights in ${e.city}, then add the stop.`);
          const after = typeof e.after === 'string' && e.after.trim() ? find(e.after).id : stays.length ? stays[stays.length - 1].id : '';
          op = { op: 'stop:add', after, place: city(e.city), nights: e.nights };
        } else if (e.op === 'drop') op = { op: 'stop:remove', id: find(e.city).id, keep_dates: true };
        else if (e.op === 'own' || e.op === 'hotel') op = { op: 'stop:set', id: find(e.city).id, book: e.op === 'own' ? 'own' : 'search' };
        else if (e.op === 'end') {
          const w = String(e.city || '').trim().toLowerCase();
          op = { op: 'trip:set', end: !w || w === 'home' ? 'same' : w === 'one_way' ? '' : city(e.city) };
        }
        if (!op) continue;
        const r: any = editTrip(trip, op, places);
        if (r.error) throw new Error(`That change can't be made (${r.error}). Say so plainly and ask what to change instead.`);
        trip = r.trip;
      }
      const now = tripWords(trip, places);
      if (now !== was) { chips.push(`${was} → ${now}`); apply('trip', { ...views(trip), dates: trip.dates }); }
    }
    // Kamal's chat-rules review (2026-12-16): flights / hotels wanted or not, as the model read their words.
    const booking = bookingOf(input);
    if (booking) {
      if (booking.flights === 'no' && booking.stays === 'no') throw new Error('With no flights and no hotels there is nothing to plan: ask what they want planned.');
      const was = tripWords(toTrip(b, places), places);
      const nb = setBriefField(b, 'booking', booking, places);
      const now = tripWords(toTrip(nb, places), places);
      if (now !== was) { chips.push(`${was} → ${now}`); apply('booking', booking); }
    }
    // PL follow-up to AI-6 (c): "fly between the cities" said in the trip check is recorded (live: the reply said it
    // and nothing changed, so the question was asked again and the trip check never closed).
    const between = ['flight', 'ground', 'self'].includes(input.between_mode) ? input.between_mode : null;
    // The way into one named stop ("train from Porto to Barcelona": between_mode ground, stops [{op: way, city:
    // Barcelona}]), on a trip of any number of stops; without it, between_mode is the first way not answered.
    const word = (m: any) => ({ flight: 'by plane', ground: 'by train, bus or car', self: 'their own way' } as Record<string, string>)[m] || 'not said';
    const ways = (Array.isArray(input.stops) ? input.stops : []).filter((e: any) => e && e.op === 'way');
    if (ways.length && !between) throw new Error('Say the way (between_mode) with the stop it goes to.');
    for (const e of ways) {
      const at = Array.isArray(b.cities) ? b.cities.findIndex((x: any) => x.value === city(e.city)) : -1;
      if (at < 1) throw new Error(`${e.city} isn't a stop after the first on this trip. Ask which way between which stops they mean.`);
      const h = b.between && b.between[at - 1];
      if (h && h.mode === between) continue;
      chips.push(`${cityName(places, b.cities[at - 1].value)} to ${cityName(places, b.cities[at].value)}: ${word(h && h.mode)} → ${word(between)}`);
      apply('between', { mode: between, at: at - 1 });
    }
    // Trip model P5: the first way not answered yet (a stop just added), else the first.
    const hopAt = Array.isArray(b.between) ? Math.max(0, b.between.findIndex((h: any) => !h || !h.mode)) : 0;
    const hop = Array.isArray(b.between) ? b.between[hopAt] : null;
    if (between && !ways.length && Array.isArray(b.cities) && b.cities.length >= 2 && !(hop && hop.mode === between)) {
      const pair = b.cities.length === 2 ? 'Between the cities' : `${cityName(places, b.cities[hopAt].value)} to ${cityName(places, b.cities[hopAt + 1].value)}`;
      chips.push(`${pair}: ${word(hop && hop.mode)} → ${word(between)}`);
      apply('between', between);
    }
    const t0 = b.travelers || { adults: 1, children: [] };
    const adults = Number.isInteger(input.adults) && input.adults > 0 ? input.adults : t0.adults;
    let kids = [...(t0.children || [])];
    const ages = (input.children_ages || []).filter((a: any) => Number.isInteger(a) && a >= 0 && a <= 17);
    if (input.children_mode === 'set') kids = ages;
    else if (input.children_mode === 'add') kids = [...kids, ...ages];
    else if (input.children_mode === 'none') kids = [];
    if (adults !== t0.adults || JSON.stringify(kids) !== JSON.stringify(t0.children || [])) {
      if (adults + kids.length > 6) throw new Error('Up to 6 travelers.');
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
      // (c): "no budget" on a trip whose budget wasn't said yet is an answer too: it is recorded (and the question closes).
      if (was !== now || (now === null && b.budget?.mark !== 'set')) { chips.push(`${was ? `Budget ${fmtMoney(was)}` : 'No budget'} → ${now ? `Budget ${fmtMoney(now)}` : 'No budget'}`); apply('budget', now); }
    }
    // HOTEL-1: or a place Claude read from their words (resolveStayArea: a point, a radius, maybe "away from the centre").
    const areaIn = input.area && typeof input.area === 'object' ? input.area : typeof input.area === 'string' && input.area.trim() ? input.area.trim() : null;
    if (areaIn) {
      const before = b.anchor?.value || 'the centre';
      const next = setBriefField(b, 'pref:area', areaIn, places);
      if (!next.prefs || !next.prefs.area) throw new Error(`We can't search "${typeof areaIn === 'string' ? areaIn : areaIn.said || areaIn.name}" as a part of ${cityName(places, b.destination?.value)}. Say so plainly. Ask which part of town they mean (a neighbourhood or a landmark), or keep the centre.`);
      const after = next.prefs.area.ai ? stayAreaText(next.prefs.area) : `near ${next.anchor.value}`;
      if (next.anchor?.value !== before || next.prefs.area.ai) { chips.push(`Near ${before} → ${after}`); b = next; ops.push({ field: 'pref:area', value: next.prefs.area.ai ? next.prefs.area : areaIn }); }
    }
    for (const t of Array.isArray(input.toggles) ? input.toggles : []) {
      if (!t || !(ASK_TOGGLES as readonly string[]).includes(t.name) || !b.toggles?.[t.name]) continue;
      const v: any = t.state === 'off' ? { on: false } : { on: true, strength: t.state === 'if_possible' ? 'soft' : 'hard' };
      if (t.state !== 'off' && (t.name === 'depart_after' || t.name === 'arrive_before') && /^\d{2}:\d{2}$/.test(t.time || '')) v.value = t.time;
      if (t.state !== 'off' && t.name === 'walkable') Object.assign(v, { transit_ok: false, ...(Number.isInteger(t.walk_min) && t.walk_min >= 5 && t.walk_min <= 45 ? { max_walk_min: t.walk_min } : { max_walk_min: config?.toggles?.walkable_max_walk_min ?? 15 }) });
      if (t.state === 'off' && t.name === 'walkable') v.transit_ok = false;
      const before = toggleText(t.name, b.toggles[t.name]);
      const after = toggleText(t.name, { ...b.toggles[t.name], ...v });
      if (before !== after) { chips.push(`${TOGGLE_NAMES[t.name]}: ${before} → ${after}`); apply(`toggle:${t.name}`, v); }
    }
    if (Number.isInteger(input.hotel_min_stars) && input.hotel_min_stars >= 0) {
      const hc = b.toggles?.hotel_class || {};
      const v = input.hotel_min_stars >= 2 && input.hotel_min_stars <= 5 ? { on: true, min_stars: input.hotel_min_stars, budget: false, strength: 'hard' } : { on: false, budget: false, strength: 'hard' };
      const was = hc.on ? `${hc.min_stars}★ or more` : 'any class';
      const now = v.on ? `${v.min_stars}★ or more` : 'any class';
      if (was !== now) { chips.push(`Hotel class: ${was} → ${now}`); apply('toggle:hotel_class', v); }
    }
    if (typeof input.stay_style === 'string' && input.stay_style && input.stay_style !== 'unchanged') {
      const kind = input.stay_style.replace(/\?$/, '');
      const was = styleWant(b);
      const text = (t: any) => (t ? styleChipText({ ...t, mark: 'read', said: '' }) : 'any kind of stay');
      if (STYLE_KINDS.includes(kind) && !(Array.isArray(b.cities) && b.cities.length > 1)) { // RESORT-2: resort search is for one destination (said by proposeBriefChange)
        const v = { on: true, kind, strength: input.stay_style.endsWith('?') ? 'soft' : 'hard' };
        if (!was || was.kind !== v.kind || was.strength !== v.strength || was.lean) { chips.push(`Stays: ${text(was)} → ${text(v)}`); apply('toggle:stay_style', v); }
      } else if (kind === 'any' && was) {
        chips.push(`Stays: ${text(was)} → any kind of stay`);
        apply('toggle:stay_style', { on: false });
        if (b.prefs?.area?.spread) apply('pref:area', null);
      }
    }
    // The stay areas the AI read for that kind (checked like any area); an area they named themselves stays.
    if (input.style_area && (!b.prefs?.area || b.prefs.area.ai)) { const was = stayAreaText(b.prefs?.area); apply('pref:area', input.style_area); if (input.style_gateway) apply('gateway', input.style_gateway); const at = stayAreaText(b.prefs?.area); if (at && at !== was) chips.push(`Along ${at}`); }
    // NOAIR-1: the airport the flights go to for a place with none of its own (found by proposeChange, checked again here).
    if (input.flight_airport && typeof input.flight_airport === 'object') {
      const before = gatewayOf(b, places);
      const next = setBriefField(b, 'flight_airport', input.flight_airport, places);
      const g = gatewayOf(next, places);
      if (!g) throw new Error('That airport can\'t be used for this place. Ask which airport they mean.');
      if (!before || before.airport !== g.airport) { chips.push(`Flights to ${before ? `${before.city} (${before.airport})` : 'the closest airport'} → ${g.city} (${g.airport})`); b = next; ops.push({ field: 'flight_airport', value: g }); }
    }
    if (typeof input.seats === 'string' && (ASK_SEATS as readonly string[]).includes(input.seats) && input.seats !== 'unchanged') {
      const was = b.prefs?.seats?.value || null;
      if (was !== input.seats) { chips.push(`Seats: ${was === 'choose' ? 'choose them' : was === 'any' ? 'any seat' : 'not said'} → ${input.seats === 'choose' ? 'choose them' : 'any seat'}`); apply('pref:seats', input.seats); }
    }
    for (const p of Array.isArray(input.prefs) ? input.prefs : []) {
      if (!p || !(ASK_PREFS as readonly string[]).includes(p.key) || typeof p.value !== 'number') continue;
      const value = p.value < 0 ? null : p.value;
      const was = b.prefs?.[p.key]?.value ?? null;
      if (was !== value) { chips.push(`${PREF_NAMES[p.key]}: ${was ?? 'our usual'} → ${value ?? 'our usual'}`); apply(`pref:${p.key}`, value); }
    }
  } catch (e: any) {
    return { error: e?.message && !/undefined|null|Cannot/.test(e.message) ? e.message : 'That change could not be previewed. Ask them to say it another way; the chat is how the trip changes.' };
  }
  return { ops, chips, brief: b };
}

const propId = (id: string) => `askprop_${id}`;
/** B4 (#127): a proposal or confirmation keeps its owner, so "Delete my data" finds it. */
const ownerOf = (c: { user?: string | null }) => (c.user ? { owner: c.user } : {});

/** The proposal's own input, kept so a range adjusted on the calendar rebuilds the same change with new dates. */
function keptInput(input: any) {
  try { return JSON.parse(JSON.stringify(input || {})); } catch { return {}; }
}

/**
 * UX-2: the dates a proposal would search, for the calendar under the reply (code-made, from the proposal itself):
 * versions → each version's range; a trip change → the range after its ops. null when the dates don't move.
 */
export function proposalDates(brief: any, p: Proposal, places: any = null): ProposalDates | null {
  const d = brief && brief.dates;
  if (!d || !d.start || !d.end) return null;
  const current = { start: String(d.start), end: String(d.end) };
  if (Array.isArray(p.versions) && p.versions.length) {
    // The calendar is for new dates only (Kamal): a version of another place on the same dates has none.
    const proposed = p.versions.map((v, index) => ({ v, index })).filter(({ v }) => v.start && v.end && !(v.start === current.start && v.end === current.end)).map(({ v, index }) => ({ start: v.start, end: v.end, label: v.label, ...(index ? { index } : {}) }));
    return proposed.length ? { current, proposed, kind: 'versions' } : null;
  }
  const dated = (p.ops || []).some((o) => o.field === 'dates' || o.field === 'nights');
  // UX-4 (H15): a change of place shows no calendar (live: "instead of Lisbon, Madrid" got one, and a night less).
  if (!dated || placeOps(p.ops || []).length) return null;
  let next: any = brief;
  try { for (const o of p.ops || []) next = setBriefField(next, o.field, o.value, places); } catch { return null; }
  const nd = next && next.dates;
  if (!nd || !nd.start || !nd.end || (nd.start === current.start && nd.end === current.end)) return null;
  return { current, proposed: [{ start: String(nd.start), end: String(nd.end), label: fmtDateRange(nd.start, nd.end) }], kind: 'trip' };
}

/**
 * UX-2: the traveler moved a proposed range on the calendar (before the yes). The same change with these dates, checked
 * as a search would be (the server's own check, the duplicates, the limits), kept as a new proposal waiting for the yes.
 * index: which version (versions); 0 for a trip change. → the new proposal, or the reason in plain words.
 */
export async function amendProposal(c: ToolCtx, p: Proposal, index: number, start: string, end: string): Promise<Proposal | string> {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!day.test(start) || !day.test(end) || end <= start) return 'Pick a day to leave and a later day to come home.';
  if (!c.brief) return 'There is no trip to change.';
  const at = c.now ? c.now() : Date.now();
  let next: Proposal;
  if (Array.isArray(p.versions) && p.versions.length) {
    const v0 = p.versions[index];
    if (!v0) return 'That version is not in the proposal.';
    const got = versionFromItem(c, { ...(v0.input || { destination_city: '', cities: [], origin_city: '' }), start, end });
    if (typeof got === 'string') return got.replace(/^Those are the dates and places/, 'Those are the dates');
    const { brief: _b, ...t } = got;
    const list: any[] = (c.view && c.view.versions && c.view.versions.list) || [];
    const placeName = t.dest.split('+').map((k) => cityName(c.data.places, k)).join(' + ').toLowerCase();
    const same = list.find((x: any) => x.dates === `${t.start} to ${t.end}` && (!x.place || String(x.place).toLowerCase() === placeName));
    if (same) return `${same.label} is already a version of this trip.`;
    if (p.versions.some((x, i) => i !== index && x.start === t.start && x.end === t.end && x.dest === t.dest && x.from === t.from)) return 'Those dates are already in this proposal.';
    const versions = p.versions.map((x, i) => (i === index ? t : x));
    const left = Math.min(c.searchesLeft, c.versionsLeft ?? c.searchesLeft);
    next = { ...p, id: randomUUID(), at, used: false, versions, chips: versions.map((x) => `${x.label}${x.sub && x.sub !== 'Same dates' ? `, ${x.sub.toLowerCase()}` : ''}`), note: versionsAsk(versions.map((x) => x.label), Math.max(0, left - versions.length)) };
  } else {
    if (!(p.ops || []).some((o) => o.field === 'dates' || o.field === 'nights')) return 'This change does not move the dates.';
    const r = briefOps(c.brief, { ...(p.input || {}), start, end, nights: -1, hotel_nights: -1 }, c.data.places, c.data.config);
    if ('error' in r) return r.error;
    if (!r.ops.length) return 'Those are the dates of the trip on screen.';
    const why = searchBlocker(c, r.brief);
    if (why) return `That would leave the trip unsearchable: ${why}.`;
    next = { ...p, id: randomUUID(), at, used: false, ops: r.ops, chips: r.chips, input: { ...(p.input || {}), start, end, nights: -1, hotel_nights: -1 } };
  }
  next.dates = proposalDates(c.brief, next, c.data.places);
  try {
    await c.store.saveResult({ run_id: propId(next.id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(next)) });
    // The one it replaces can't run any more (only the newest proposal waits for the yes).
    await c.store.saveResult({ run_id: propId(p.id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify({ ...p, used: true })) });
  } catch { return 'The new dates could not be kept just now; try again in a moment.'; }
  return next;
}

/** A proposal from the store by id (null: unknown, used or too old). */
export async function loadProposal(store: Store, id: string, now: number): Promise<Proposal | null> {
  if (!id) return null;
  let p: Proposal | null = null;
  try { const snap = await store.getResult(propId(id)); p = snap ? snapshotResult(snap) : null; } catch { p = null; }
  if (!p || p.id !== id || p.used || now - p.at > PROPOSAL_TTL_MS) return null;
  return p;
}

/**
 * UX-2 (H6): the versions still waiting for the traveler's yes (the previous reply's proposal), so a follow-up
 * ("and the week after too") adds to them instead of replacing them. Unused, fresh, a versions proposal; else null.
 */
export async function waitingVersions(store: Store, id: string, now: number): Promise<VersionAdd[] | null> {
  const p = await loadProposal(store, id, now);
  return p && Array.isArray(p.versions) && p.versions.length ? p.versions : null;
}

/** The server's own reasons a trip can't be searched (lib/validate.ts), in plain words for the model to pass on. */
const BLOCK_WORDS: Record<string, string> = {
  'nights per city missing': 'the nights in each city are not set',
  'nights per city must add up to the trip': 'the nights in each city don\'t add up to the trip\'s length',
  'how to get between the cities is not answered': 'how they get between the two cities is not answered',
  'answer the questions about the two cities first': 'a question about the two cities is still open',
  'bad dates': 'the dates don\'t work (the trip must start after today and end after it starts)',
  'nights out of range': 'trips are 1 to 21 nights',
  'too many travelers': 'up to 6 travelers can go on one trip',
  'bad adults': 'at least one adult must travel',
  'origin equals destination': 'the trip starts and ends in the same city',
};

/**
 * Hotfix (Kamal, live 2026-11-22: a nights change was offered, the yes searched, and the search was refused
 * with 400): the exact check POST /api/search runs, on the trip a search would use. '' = searchable; else
 * the reason in plain words. A 2-city run on the page was searched, so 2 cities are on for it.
 */
export function searchBlocker(c: ToolCtx, brief: any): string {
  if (!brief) return 'there is no trip yet';
  const today = new Date(c.now ? c.now() : Date.now()).toISOString().slice(0, 10);
  try {
    validateBrief(brief, c.data.places, today, { multiCity: c.settings.multiCity || Boolean(c.result && c.result.multi) || Array.isArray(brief.cities) });
    return '';
  } catch (e: any) {
    const why = e instanceof BadBrief ? String(e.message) : 'the trip could not be checked';
    return BLOCK_WORDS[why] || (why.startsWith('not supported') ? 'this kind of trip can\'t be planned yet' : `the trip can't be searched yet (${why})`);
  }
}
const blocked = (why: string) => `That would leave the trip unsearchable: ${why}. Nothing has changed and nothing was searched. Tell the traveler that in plain words and ask only for what is missing; then propose the whole change together.`;

/** Brief fields that change only what the page shows, never what a search finds: they apply at once, also after the search. */
const FREE_FIELDS = ['pref:seats'];

/**
 * Decision #101: "nights" are the model's to read. Nights at the hotel ("5 nights in Lisbon", hotel_nights) count from
 * the day they land, which the page knows once the flights are on screen (view.stays): code sets the return day from it.
 * Before the flights (no landing day yet) they are nights away from the start. A 2-city trip says nights per city
 * (city_nights, already hotel nights). An end date the model gave wins.
 */
export function hotelNightsInput(c: ToolCtx, input: any): any {
  const n = input && Number.isInteger(input.hotel_nights) ? input.hotel_nights : -1;
  if (n < 1 || n > 30 || (Array.isArray(c.brief?.cities) && c.brief.cities.length > 1)) return input;
  if (typeof input.end === 'string' && input.end) return input;
  const stays = c.view && Array.isArray(c.view.stays) ? c.view.stays : [];
  const start = typeof input.start === 'string' && input.start ? input.start : c.brief?.dates?.start;
  const land = stays.length === 1 && stays[0].check_in && !input.start ? stays[0].check_in : start;
  if (!land) return { ...input, nights: n };
  return { ...input, nights: -1, end: addDays(land, n) };
}

async function proposeChange(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.propose_brief_change;
  if (!c.brief || !c.brief.destination) return err(c.onePage ? 'There is no trip yet to change. If they want one planned, call plan_trip; otherwise answer in words.' : 'There is no trip yet to change. Ask the traveler to write their trip on Home first.', label);
  input = hotelNightsInput(c, input);
  // UX-3 (H12): a place we don't have yet is looked up first (as the reading does), never sent to "Edit trip".
  const places = [input.destination_city, input.origin_city, ...(Array.isArray(input.stops) ? input.stops.map((e: any) => e && e.op !== 'end' ? e.city : '') : [])].filter((x: any) => typeof x === 'string' && x.trim());
  if (places.length) { c.placeTool = true; await learnPlaces(c, places); }
  // UX-4 (H15): another place keeps the trip's dates and nights unless their words also move them (the model's reading:
  // dates_asked). Live, "instead of Lisbon let's do Madrid" came with Lisbon's 6 hotel nights read back as the trip's.
  const keyOf = (w: any) => (typeof w === 'string' && w.trim() ? cityKey(c.data.places, w).key || '' : '');
  const moves = (keyOf(input.destination_city) && keyOf(input.destination_city) !== c.brief.destination?.value) || (keyOf(input.origin_city) && keyOf(input.origin_city) !== c.brief.origin?.value);
  if (c.onePage && c.result && moves && input.dates_asked !== true) input ={ ...input, start: '', end: '', nights: -1, hotel_nights: -1, city_nights: [] };
  // HOTEL-1: an area not in the city's list ("the suburbs", "near Sagrada Família") is placed by Claude first, checked by code.
  if (typeof input.area === 'string' && input.area.trim() && c.brief.destination?.value && !findArea(c.data.places, c.brief.destination.value, input.area.trim()) && c.settings && c.budget && c.fetch) {
    const a = await resolveStayArea(input.area, c.brief.destination.value, { settings: c.settings, budget: c.budget, fetch: c.fetch, places: c.data.places });
    if (a.area) input = { ...input, area: a.area };
  }
  // RESORT-1: the kind of stay they now want, or a new place under the kind they said: Claude names the stay areas there,
  // code checks them (briefOps). A failure keeps the place's own centre.
  const styleIn = typeof input.stay_style === 'string' ? input.stay_style.replace(/\?$/, '') : '';
  const was = styleWant(c.brief);
  const kind = STYLE_KINDS.includes(styleIn) ? styleIn : moves && was && !was.lean && styleIn !== 'any' ? was.kind : '';
  if (kind && !(typeof input.area === 'object') && !Array.isArray(c.brief.cities) && c.settings && c.budget && c.fetch) {
    const to = keyOf(input.destination_city) || c.brief.destination?.value;
    const place = to && c.data.places.cities[to];
    if (place) {
      const r = await readStayStyle(`${kind.replace('_', ' ')} stays in ${place.name}`, { settings: c.settings, budget: c.budget, fetch: c.fetch });
      const area = r.style && styleArea(r.style, c.data.places, to);
      if (area) input = { ...input, style_area: area, style_gateway: r.style!.gateway || null }; // RESORT-2: the region (hotels) and its airport (flights), one decision
    }
  }
  // NOAIR-1: an airport named for a place with none of its own: one the AI offered, one we know within reach, or a place
  // looked up for it (its airport); briefOps checks it again. Another place in the same change is settled first.
  const airWords = typeof input.flights_to_airport === 'string' ? input.flights_to_airport.trim().slice(0, 60) : '';
  let airCaveat = '';
  if (airWords && !keyOf(input.destination_city) && !Array.isArray(c.brief.cities)) {
    // NOAIR-3 (Kamal: "If AI suggests a big airport, traveler may suggest another airport"): the AI offers big-ish airports,
    // but one the traveler names is honored (searched as asked); at most one short caveat when it shows no sign of service.
    const p = airportChoicesOf(c.brief, c.data.places, c.data.airports);
    if (!p) return err(`We don't know ${cityName(c.data.places, c.brief.destination?.value)} well enough to pick another airport; nothing changed. Say so in one line.`, label);
    let g = findAirport(c.brief, c.data.places, c.data.airports, airWords);
    if (!g) {
      await learnPlaces(c, [airWords]);
      const k = cityKey(c.data.places, airWords).key;
      const pc = k ? c.data.places.cities[k] : null;
      const ap = pc && !pc.no_airport ? c.data.airports[pc.airport] : null;
      if (ap) g = airportChoice(c.brief, c.data.places, { airport: pc.airport, city: ap.city, country: ap.country, tz: ap.tz, lat: ap.lat, lng: ap.lng, minutes: 0, mode: '', named: true });
    }
    const cur = flightAirportOf(c.brief, c.data.places, c.data.airports);
    if (g && cur && g.airport === cur.airport && (cur.own || gatewayOf(c.brief, c.data.places))) return err(`Flights already go to ${cur.city} (${cur.airport}); nothing changed. Say so in one line (they can say "try again" to search it once more).`, label);
    // Their own pick (not one the AI offered): a free cached-fare check from their origin; none found = one caveat line.
    if (g && g.named && c.budget && c.fetch) {
      const r = await rankAirports([g], c.brief, { nearby: c.sources && c.sources.nearby ? c.sources.nearby : null, budget: c.budget, fetch: c.fetch, now: c.now ? c.now() : Date.now(), data: c.data });
      if (r.checked && r.options[0] && r.options[0].fares === 0) airCaveat = `${g.city} (${g.airport}) shows few or no flights from ${cityName(c.data.places, c.brief.origin?.value)}; searching it anyway, as they asked.`;
      console.log(`[ask] airport named by the traveler: ${g.airport} check=${r.line}`);
    }
    const offered = p.options.map((o: any) => `${o.city} (${o.airport})`).join(', ');
    if (!g) return err(`"${airWords}" isn't an airport we know; nothing changed. Say so in one line and offer ${offered}, or ask them for another.`, label);
    input = { ...input, flight_airport: g };
  }
  const r = briefOps(c.brief, input, c.data.places, c.data.config);
  if ('error' in r) return err(r.error, label);
  // RESORT-2 (Kamal: "Resort can be one destination, non-resort multiple city"): a resort wish on a 2-city trip is never
  // ignored silently: one line and the offer to plan just one place.
  if (Array.isArray(r.brief.cities) && r.brief.cities.length > 1) {
    const two = r.brief.cities.map((x: any) => cityName(c.data.places, x.value));
    if (STYLE_KINDS.includes(styleIn)) return err(`Resort search works for one destination, and this trip has two (${two.join(' and ')}); nothing changed. Say that in one line and offer to plan just ${two.join(' or just ')} with resorts. On their yes, propose destination_city (that place) with city_nights [its nights] and stay_style "${input.stay_style}".`, label);
    if (was && !was.lean) r.chips.push('Stays: resort search works for one destination, so these two are searched as cities');
  }
  // One page: "check the prices again" is the same trip searched once more (a search, so a proposal).
  const recheck = c.onePage === true && input.recheck === true;
  if (recheck && !c.result) return err('Nothing has been searched yet, so there are no prices to check again.', label);
  if (!r.ops.length && !recheck) return err('That is already the trip: nothing would change.', label);
  // CABIN-2 (Kamal, live: the chat's cabin change ran a whole new search): on a searched trip a cabin alone is a
  // fare check per flight (cabin_fares), never a new search.
  if (c.onePage && c.result && !recheck && r.ops.length && r.ops.every((o) => o.field === 'cabin')) return cabinFaresTool(c, { cabin: r.ops[0].value, flights: [] });
  // On Check your trip nothing has been searched yet: the change applies at once; Find plans then searches as usual.
  // A change to what the page shows only (seats) applies at once after the search too.
  const free = r.ops.length > 0 && r.ops.every((o) => FREE_FIELDS.includes(o.field));
  if (((c.screen === 'trip' || c.screen === 'home') && !c.searching) || (c.onePage && free && !recheck)) {
    c.actions.push({ type: 'brief', what: r.chips.join('; '), ops: r.ops, ...(c.onePage && input.guessed === true ? { guessed: true } : {}) });
    // Hotfix: what a search would still need (the page asks it); never offer a search the server would refuse.
    const open = c.onePage && !free ? searchBlocker(c, r.brief) : '';
    return { label, content: { changes: r.chips, applied: true, ...(airCaveat ? { airport_caveat: airCaveat, caveat_note: 'Say this caveat in one short line at most; never refuse their airport.' } : {}), ...(open ? { still_needed_before_a_search: open } : {}), note: open ? 'Applied to the trip on the page now (free), but it can\'t be searched yet: say the change, then ask only for what is still needed.' : 'Applied to the trip on the page now (free). Say so in one sentence.' } };
  }
  // Hotfix: the trip this search would run must pass the server's own check, before the search is offered.
  const why = searchBlocker(c, r.brief);
  if (why) return err(blocked(why), label);
  const id = randomUUID();
  const at = c.now ? c.now() : Date.now();
  const chips = r.ops.length ? r.chips : ['Same trip, prices checked again'];
  const p: Proposal = { id, chips, ops: r.ops, run_id: c.runId, at, used: false, ...(recheck && !r.ops.length ? { recheck: true } : {}), input: keptInput(input) };
  p.dates = proposalDates(c.brief, p, c.data.places);
  // UX-4 (H15): the page's own question under the reply names the new place plainly, with the dates it keeps.
  const placeLine = c.onePage ? replaceLine(c, r.brief, r.ops) : '';
  if (placeLine) p.note = placeLine;
  try {
    await c.store.saveResult({ run_id: propId(id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(p)) });
  } catch {
    return err('The change could not be kept just now. Say so, and ask them to try again in a moment.', label);
  }
  // CHAT-SPEED (roadmap 9; live: "try Madrid" answering the page's own "which airport should I search?" asked for a
  // second yes): when the model reads their message as the yes to a search just offered (answer_is_yes) and something
  // on screen did ask, it searches now, as run_search would. A new place keeps its confirmation (its dates line).
  if (c.onePage === true && input.answer_is_yes === true && c.asked === true && !placeLine && c.searchesLeft > 0) {
    try {
      await c.store.saveResult({ run_id: propId(id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify({ ...p, used: true })) });
    } catch {
      return err('The search could not start just now. Say so, and ask them to try again in a moment.', label);
    }
    c.actions.push({ type: 'search', what: chips.join('; '), ops: p.ops, proposal_id: id, ...(p.recheck ? { recheck: true } : {}) });
    c.answeredYes = true;
    return { label, content: { started: true, changes: chips, ...(airCaveat ? { airport_caveat: airCaveat, caveat_note: 'Say this caveat in one short line at most; never refuse their airport.' } : {}), note: 'Their message was the yes to this search, so it runs now. Say so in one sentence.' } };
  }
  c.proposal = p;
  return {
    label,
    content: {
      proposal_id: id, changes: chips, needs_search: true, searches_left_today: c.searchesLeft,
      ...(airCaveat ? { airport_caveat: airCaveat, caveat_note: 'Say this caveat in one short line at most; never refuse their airport.' } : {}), // NOAIR-3
      ...(placeLine ? { asks: placeLine } : {}),
      note: placeLine
        ? `Nothing has changed yet. In one sentence say the new place by name and that the trip on screen stays until their yes; don't ask the question yourself: the page adds its own ("${placeLine}") with a Yes button. If their next message says yes, call run_search with this proposal_id.`
        : `Nothing has changed yet. Say the change in words and ask whether to search again (it uses one of today's searches).${p.dates ? ' The page shows the new dates on a calendar under your reply; they can move them there.' : ''} If their next message says yes, call run_search with this proposal_id.`,
    },
  };
}

/** UX-4 (H15): the ops of a change that move the trip somewhere else (the destination, the city pair, the home city). */
export const placeOps = <T extends { field: string }>(ops: T[]): T[] => ops.filter((o) => o.field === 'destination' || o.field === 'origin' || o.field === 'cities');

/**
 * UX-4 (H15): a replacement in plain words, code-made: "Replace Lisbon with Madrid, same dates (Oct 1 – 8, 7 nights)? This
 * runs a new search." ('' when the change moves no place.)
 */
export function replaceLine(c: ToolCtx, next: any, ops: { field: string; value: any }[]): string {
  const moves = placeOps(ops);
  if (!moves.length || !c.brief) return '';
  const b = c.brief;
  const placeOf = (x: any) => (Array.isArray(x?.cities) && x.cities.length > 1 ? x.cities.map((y: any) => cityName(c.data.places, y.value)).join(' and ') : cityName(c.data.places, x?.destination?.value));
  const dated = ops.some((o) => o.field === 'dates' || o.field === 'nights');
  const d = (dated ? next?.dates : b.dates) || {};
  const when = d.start && d.end ? `${fmtDateRange(d.start, d.end)}, ${d.nights || 0} night${d.nights === 1 ? '' : 's'}` : '';
  const datesWords = when ? (dated ? `for ${fmtDateRange(d.start, d.end)} (${d.nights || 0} night${d.nights === 1 ? '' : 's'})` : `same dates (${when})`) : '';
  const home = moves.some((o) => o.field === 'origin') && !moves.some((o) => o.field !== 'origin');
  const what = home
    ? `Fly from ${cityName(c.data.places, next?.origin?.value)} instead of ${cityName(c.data.places, b.origin?.value)}`
    : `Replace ${placeOf(b)} with ${placeOf(next)}`;
  return `${what}${datesWords ? `, ${datesWords}` : ''}? This runs a new search.`;
}

/**
 * UX-4 (H14, M19): the Compare / Replace buttons under a place question, answered by code (no model call): Compare = that
 * place as a version beside the trip on its dates (the versions proposal, one yes); Replace = the trip with that place
 * (the replacement's proposal, the same dates and nights). → { text, proposal } or { text } (why not, in plain words).
 */
export async function placeTap(c: ToolCtx, choice: string, place: any): Promise<{ text: string }> {
  if (!c.result || !c.brief || !c.brief.dates) return { text: 'There is no trip on screen to compare it with yet.' };
  const clean = (k: any) => { const r = cityKey(c.data.places, String(k || '')); return r.key || ''; };
  const dest = clean(place?.destination_city);
  const pair = Array.isArray(place?.cities) ? place.cities.slice(0, 2).map(clean).filter(Boolean) : [];
  const from = clean(place?.origin_city);
  if (!dest && pair.length < 2 && !from) return { text: 'Which place would you like to look at?' };
  const name = dest ? cityName(c.data.places, dest) : pair.length ? pair.map((k: string) => cityName(c.data.places, k)).join(' and ') : `flying from ${cityName(c.data.places, from)}`;
  c.placeTool = true;
  if (choice === 'compare') {
    const item = { start: c.brief.dates.start, end: c.brief.dates.end, destination_city: dest, cities: pair, origin_city: from };
    const out = await versionsTool(c, { do: 'add', add: [item], keep_waiting: false });
    if (out.is_error || !c.proposal) return { text: String(out.content?.error || `${name} couldn't be set up next to this trip.`) };
    const trip = Array.isArray(c.brief.cities) && c.brief.cities.length > 1 ? c.brief.cities.map((x: any) => cityName(c.data.places, x.value)).join(' and ') : cityName(c.data.places, c.brief.destination?.value);
    return { text: `${name[0].toUpperCase()}${name.slice(1)} on your trip's dates (${fmtDateRange(c.brief.dates.start, c.brief.dates.end)}) would sit next to your ${trip} trip, which stays as it is.` };
  }
  if (choice === 'replace') {
    if (pair.length) return { text: `Say which two cities, in order, and I'll set up the trip with them instead.` };
    const out = await proposeChange(c, { ...(dest ? { destination_city: dest } : { origin_city: from }), dates_asked: false });
    if (out.is_error || !c.proposal) return { text: String(out.content?.error || `The trip couldn't be changed to ${name} just now.`) };
    return { text: `${name[0].toUpperCase()}${name.slice(1)} instead, keeping your dates. Nothing changes until you say yes.` };
  }
  return { text: 'Say compare or replace.' };
}

/**
 * CABIN-2 (Kamal: "can we get premium economy or business flight fares? … I asked 3 times"): the searched trip's
 * flights in another cabin, without a new search. Per flight (2 cities: the legs named, [] = every one; 1 city:
 * the trip's flight), the search's own cabin and a cabin priced in the last 3 h are free and switch at once; each
 * other is one fare check (one Ignav call), only after their typed yes (a proposal; run_search). Code counts them.
 */
async function cabinFaresTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.cabin_fares;
  if (!c.result || !c.runId) return err('Cabins are priced on a searched trip. Before the search, the cabin is part of the trip: propose_brief_change.', label);
  const cabin = (CABINS as readonly string[]).includes(input.cabin) ? String(input.cabin) : '';
  if (!cabin) return err('Name the cabin: economy, premium_economy, business or first.', label);
  if (c.sample || c.result.sample) return err('These are sample prices, so another cabin can\'t be priced here. Say so plainly.', label);
  if (!c.settings.searchEnabled) return err('Live prices are off right now, so another cabin can\'t be priced. Say so plainly.', label);
  const multi = Boolean(c.result.multi);
  const all: any[] = multi && Array.isArray(c.result.legs) ? c.result.legs : [];
  const keys = all.map((l) => String(l.key));
  const asked = Array.isArray(input.flights) ? input.flights.map(String).filter((k: string) => keys.includes(k)) : [];
  const legs = multi ? (asked.length ? keys.filter((k) => asked.includes(k)) : keys) : [];
  const name = CABIN_LABELS[cabin] || cabin;
  const base = (c.brief && c.brief.cabin && c.brief.cabin.value) || 'economy';
  const city = (k: string) => c.data.places?.cities?.[k]?.name || k;
  const route = (k: string) => { const l = all.find((x) => String(x.key) === k); return l ? `${city(l.from)} → ${city(l.to)}` : k; };
  // Kamal: "AI chat said cannot compare economy and premium economy": compare keeps the flights and prices both;
  // version puts that cabin beside the trip on the board (same dates and hotels).
  const mode: 'show' | 'compare' | 'version' = input.mode === 'compare' || input.mode === 'version' ? input.mode : 'show';
  if (mode !== 'show' && cabin === base) return err(`${name} is the trip's own cabin: name the other cabin to compare with it (premium_economy, business…).`, label);
  const where = multi ? legs.map(route).join(', ') : 'your flight';
  const what = (mode === 'version' ? `${name} beside your trip (same dates and hotels)` : mode === 'compare' ? `${name} prices next to ${CABIN_LABELS[base] || 'Economy'} on ${where}` : `${name} on ${where}`).slice(0, 200);
  const need: string[] = [];
  for (const k of multi ? legs : ['']) if (cabin !== base && !(await cabinPriced(c, c.runId, cabin, k || undefined))) need.push(k);
  if (!need.length) {
    c.actions.push({ type: 'cabin', what, cabin, legs, ...(mode !== 'show' ? { mode } : {}) });
    return { label, content: { done: what, fare_checks: 0, note: 'Already priced: the page shows it now (free). Say so in one sentence.' } };
  }
  const n = need.length;
  const line = `This checks ${name.toLowerCase()} fares on ${multi ? `${n} flight${n === 1 ? '' : 's'}` : 'your flight'} (${n} search${n === 1 ? '' : 'es'}).`;
  const id = randomUUID();
  const at = c.now ? c.now() : Date.now();
  const p: Proposal = { id, chips: [what], ops: [], run_id: c.runId, at, used: false, kind: 'cabin', cabin: { cabin, legs, mode }, note: line };
  try { await c.store.saveResult({ run_id: propId(id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(p)) }); } catch { return err('That could not be prepared just now.', label); }
  c.proposal = p;
  return { label, content: { proposal_id: id, needs_yes: true, fare_checks: n, flights: multi ? need.map(route) : ['your flight'], note: `Nothing has been checked yet. ${line} The rest of the trip stays as it is. Say that and ask whether to go ahead; if their next message says yes, call run_search with this proposal_id.` } };
}

async function runSearch(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.run_search;
  const id = String(input.proposal_id || '');
  // G1: only the proposal of the immediately previous reply, made by propose_brief_change, not used yet.
  if (!id || id !== c.lastProposalId) return err('There is no search waiting for a yes: propose the change first and ask the traveler.', label);
  let p: Proposal | null = null;
  try { const snap = await c.store.getResult(propId(id)); p = snap ? snapshotResult(snap) : null; } catch { p = null; }
  const now = c.now ? c.now() : Date.now();
  if (!p || p.id !== id) return err('That proposal is not known; propose the change again.', label);
  if (p.used) return err('That search already ran.', label);
  if (now - p.at > PROPOSAL_TTL_MS) return err('That proposal is too old; propose the change again.', label);
  if (p.cabin) {
    // CABIN-2: fare checks for the flights named (one Ignav call each not priced yet), not a search: the trip stays.
    try { await c.store.saveResult({ run_id: propId(id), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify({ ...p, used: true })) }); } catch { return err('The fare check could not start just now.', label); }
    c.actions.push({ type: 'cabin', what: p.chips.join('; '), cabin: p.cabin.cabin, legs: p.cabin.legs, ...(p.cabin.mode && p.cabin.mode !== 'show' ? { mode: p.cabin.mode } : {}), proposal_id: id });
    return { label, content: { started: true, done: p.chips, note: 'The page checks those fares now and shows them on each flight (a flight with none in that cabin says so and keeps its own). Say so in one sentence.' } };
  }
  if (c.searchesLeft <= 0) return err("Today's search limit is reached; it resets at midnight UTC. The trip is unchanged.", label);
  // Hotfix: the same check POST /api/search runs, on the trip the page will search (its brief + the ops, in order).
  if (c.brief && !p.act && !p.versions) {
    let next: any = c.brief;
    try { for (const o of p.ops || []) next = setBriefField(next, o.field, o.value, c.data.places); } catch { next = null; }
    const why = searchBlocker(c, next);
    if (why) return err(`The search did not start: ${why}. Nothing was searched. Say so in plain words and ask only for what is missing.`, label);
  }
  try { await c.store.saveResult({ run_id: propId(id), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify({ ...p, used: true })) }); } catch { return err('The search could not start just now.', label); }
  // UX-4 (M18): the yes to a place's proposal is the tool behind that place (live: the yes started Barcelona, then the
  // place guard asked "Compare Barcelona … or replace it?" in the same reply).
  if (placeOps(p.ops || []).length || (p.versions || []).some((v) => (v.ops || []).some((o) => o.field !== 'dates'))) c.placeTool = true;
  if (p.versions && p.versions.length) {
    // Compare plans (#97): the versions named in the proposal, each a normal search of its own brief (≤ 2 at once on the page).
    if (c.searchesLeft < p.versions.length || (c.versionsLeft ?? Infinity) < p.versions.length) return err("Today's search limit wouldn't cover these versions; it resets at midnight UTC. Nothing was searched.", label);
    c.actions.push({ type: 'versions', do: 'add', what: p.chips.join('; '), add: p.versions, proposal_id: id });
    // UX-2 (H6): the reply may claim exactly these (versions_said, checked in code), never one more.
    return { label, content: { started: true, versions: p.versions.map((v) => ({ label: v.label, sub: v.sub, start: v.start, end: v.end })), note: `The page adds ${p.versions.length === 1 ? 'this version' : `these ${p.versions.length} versions`} beside this trip now and searches ${p.versions.length === 1 ? 'it' : 'them'}; the trip on screen stays as it is. Say so in one sentence, naming exactly ${p.versions.length === 1 ? 'it' : 'these'}; versions_said = exactly these.` } };
  }
  if (p.act && p.act.length) {
    // A control that costs money (Check prices again, a cabin's fares …): the page presses it now, as the traveler would.
    c.actions.push({ type: 'act', what: p.chips.join('; '), steps: p.act, paid: true, proposal_id: id });
    return { label, content: { started: true, done: p.chips, note: 'The page does it now. Say so in one sentence.' } };
  }
  c.actions.push({ type: 'search', what: p.chips.join('; '), ops: p.ops, proposal_id: id, ...(p.recheck ? { recheck: true } : {}) });
  return { label, content: { started: true, changes: p.chips, note: 'The page now shows the changed trip and runs the search. Say so in one sentence.' } };
}

/**
 * Compare plans (#97): versions of the trip. add: each version is the trip with other dates (or, on 1 city, the
 * same dates in another place), checked as a search would be, labelled by code, and kept as one proposal (one yes
 * covers up to 3); at most 4 versions a trip and today's limits, refused in words before anything is spent.
 * board / close / choose / remove: what the page shows (free), checked against the versions the page drew.
 */
async function versionsTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.versions;
  if (!c.result || !c.brief) return err('Versions start once this trip has its plans: there is nothing to compare yet.', label);
  const vs = (c.view && c.view.versions) || { board: false, list: [] as any[] };
  const list: any[] = vs.list || [];
  const named = (x: any) => `${x.label}${x.sub ? ` (${String(x.sub).toLowerCase()})` : ''}`;
  const what = String(input.do || '');
  if (what === 'place') {
    // UX-3 (H12, #102): another place, neither compare nor replace in their words: looked up, then one question with
    // two reply buttons (Compare / Replace). Nothing changes and nothing is searched.
    const q = await placeQuestion(c, (Array.isArray(input.add) ? input.add : [])[0] || {});
    if ('error' in q) return err(q.error, label);
    return { label, content: { question: q.question, choices: q.choices, note: `Nothing changes yet. Your reply asks exactly this question, nothing else: "${q.question}" (the page shows the two choices as buttons; choices = ${JSON.stringify(q.choices)}). On "Compare": versions add with this place on the trip's dates; on "Replace": propose_brief_change.` } };
  }
  if (what === 'add') {
    const asked = (Array.isArray(input.add) ? input.add : []).slice(0, VERSION_BATCH_MAX + 1);
    // UX-3 (H12): another place in a version is looked up first (a city we don't have yet), as the reading does.
    const placesNamed = asked.flatMap((x: any) => [x?.destination_city, ...(Array.isArray(x?.cities) ? x.cities : []), x?.origin_city]).filter((x: any) => typeof x === 'string' && x.trim());
    if (placesNamed.length) { c.placeTool = true; await learnPlaces(c, placesNamed); }
    // UX-2 (H6): versions still waiting for a yes stay in the proposal ("…the week after too": one proposal names
    // both), unless the traveler's words replace them (the model says so: keep_waiting false). Code merges them.
    const waiting = input.keep_waiting === false ? [] : (c.waitingVersions || []);
    const fromWaiting = waiting.map((w) => w.input || { start: w.start, end: w.end, destination_city: '', cities: [], origin_city: '' });
    const key = (x: any) => `${x?.start || ''}|${x?.end || ''}|${String(x?.destination_city || '').trim()}|${(Array.isArray(x?.cities) ? x.cities : []).join('+')}|${String(x?.origin_city || '').trim()}`;
    const items = [...fromWaiting, ...asked.filter((x: any) => !fromWaiting.some((w) => key(w) === key(x)))];
    if (!asked.length) return err('Say the dates (or the place) of each version to add.', label);
    if (items.length > VERSION_BATCH_MAX) return err(`One yes covers up to ${VERSION_BATCH_MAX} new versions${fromWaiting.length ? ` (${fromWaiting.length} already wait for their yes: ${waiting.map((w) => w.label).join(', ')})` : ''}. Ask which ${VERSION_BATCH_MAX} to search first.`, label);
    const have = Math.max(1, list.length);
    if ((c.versionsLeft ?? Infinity) < items.length) return err(`Today's limit for versions is reached (${c.versionsLeft} left); it resets at midnight UTC. Nothing was searched.`, label);
    if (c.searchesLeft < items.length) return err("Today's search limit is reached; it resets at midnight UTC. Nothing was searched.", label);
    const out: VersionAdd[] = [];
    for (const it of items) {
      // UX-2 (Kamal: compare places): dates, another place (1 city, or another pair on 2 cities) or another home city.
      const v = versionFromItem(c, it);
      if (typeof v === 'string') return err(v.startsWith('That would leave') ? v : v, label);
      const placeName = v.dest.split('+').map((k) => cityName(c.data.places, k)).join(' + ').toLowerCase();
      const same = list.find((x: any) => x.dates === `${v.start} to ${v.end}` && (!x.place || String(x.place).toLowerCase() === placeName));
      // UX-2 follow-up: a version that couldn't search (a provider failed) is searched again in its own place.
      if (same && same.state !== 'failed') return err(`${named(same)} is already a version of this trip. Say "go with ${same.label}" to see it, or name other dates.`, label);
      if (out.some((x) => x.start === v.start && x.end === v.end && x.dest === v.dest && x.from === v.from)) continue; // named twice (or already waiting): once
      const { brief: _b, ...keep } = v;
      out.push(same ? { ...keep, retry: true } : keep);
    }
    if (out.length > VERSION_BATCH_MAX) return err(`One yes covers up to ${VERSION_BATCH_MAX} new versions. Ask which ${VERSION_BATCH_MAX} to search first.`, label);
    const fresh = out.filter((x) => !x.retry).length;
    if (have + fresh > VERSIONS_MAX) {
      const drop = list.filter((x: any) => !x.on_screen).map(named);
      return err(`This trip has ${have} version${have === 1 ? '' : 's'}; at most ${VERSIONS_MAX} fit side by side, so ${fresh === 1 ? 'this one' : 'these'} would be one too many. Nothing was searched. Say which to drop first${drop.length ? ` (${drop.join(', ')})` : ''}.`, label);
    }
    const id = randomUUID();
    const at = c.now ? c.now() : Date.now();
    const left = Math.min(c.searchesLeft, c.versionsLeft ?? c.searchesLeft);
    // UX-2 (M10): the page's own question under the reply: what a yes adds beside the trip, and what it runs.
    const note = versionsAsk(out.map((x) => x.label), Math.max(0, left - out.length));
    const p: Proposal = { id, chips: out.map((x) => `${x.label}${x.sub && x.sub !== 'Same dates' ? `, ${x.sub.toLowerCase()}` : ''}`), ops: [], run_id: c.runId, at, used: false, versions: out, note };
    p.dates = proposalDates(c.brief, p, c.data.places);
    try {
      await c.store.saveResult({ run_id: propId(id), checked_at: new Date(at).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(p)) });
    } catch {
      return err('The versions could not be kept just now; ask again in a moment.', label);
    }
    c.proposal = p;
    return {
      label,
      content: {
        proposal_id: id,
        versions: out.map((x) => ({ label: x.label, sub: x.sub, dates: fmtDateRange(x.start, x.end), ...(x.dest !== (Array.isArray(c.brief.cities) && c.brief.cities.length > 1 ? c.brief.cities.map((y: any) => y.value).join('+') : c.brief.destination?.value) ? { place: x.dest.split('+').map((k) => cityName(c.data.places, k)).join(' + ') } : {}), ...(x.from && x.from !== c.brief.origin?.value ? { from: cityName(c.data.places, x.from) } : {}) })),
        new_searches: out.length, searches_left_today: left,
        ...(c.waitingVersions && c.waitingVersions.length && input.keep_waiting !== false ? { kept_waiting: c.waitingVersions.map((w) => w.label) } : {}),
        note: `Nothing is searched yet. In one or two sentences name every version above (its dates, and the place if it changes; all of them, the ones that were already waiting too) and say they sit next to the trip on screen, which stays as it is. Don't ask the question yourself and never say "search again": the page adds its own question under your reply ("${note}") and a calendar of the dates, where they can move them before their yes. versions_said = exactly these versions. If their next message says yes, call run_search with this proposal_id.`,
      },
    };
  }
  if (list.length < 2) return err('This trip has one version so far. To compare, add one first (other dates, or another place).', label);
  if (what === 'board') {
    const rows = (Array.isArray(input.rows) ? input.rows : []).filter((k: any) => (VERSION_ROWS as readonly string[]).includes(k)).slice(0, VERSION_ROWS.length);
    c.actions.push({ type: 'versions', do: 'board', what: 'Side by side', ...(rows.length ? { rows } : {}) });
    return { label, content: { applied: true, versions: list, note: 'The versions are side by side on the page now. In one or two sentences, say the trade-off between them, with figures copied from versions (total, delta_vs_on_screen, total_per_person). Never a figure that is not there.' } };
  }
  if (what === 'close') {
    if (!vs.board) return err('The versions are not side by side now; nothing to close.', label);
    c.actions.push({ type: 'versions', do: 'close', what: 'Back to the trip' });
    return { label, content: { applied: true, note: 'Back to the trip on screen. Say so in one sentence.' } };
  }
  const v = list.find((x: any) => x.id === String(input.version || ''));
  if (!v) return err(`There is no version "${input.version}"; the versions are ${list.map((x: any) => `${x.id} = ${named(x)}`).join(', ')}.`, label);
  if (what === 'choose') {
    if (v.on_screen && !vs.board) return err(`${named(v)} is the version on screen already.`, label);
    if (v.state !== 'landed') return err(v.state === 'searching' ? `${named(v)} is still searching; it can be chosen once it lands.` : `${named(v)} has no plan to carry on with${v.state === 'empty' ? ': no plans fit those dates' : ''}.`, label);
    c.actions.push({ type: 'versions', do: 'choose', version: v.id, what: `Version: ${v.label}` });
    return { label, content: { applied: true, chosen: v, note: 'The page switches to this version now (free, no search): the picks that still fit are kept, and the page says which. Say so in one sentence, with its total copied from chosen.' } };
  }
  if (what === 'remove') {
    c.actions.push({ type: 'versions', do: 'remove', version: v.id, what: `Dropped ${v.label}` });
    return { label, content: { applied: true, dropped: named(v), note: `Dropped from the versions (free; "undo" brings it back)${v.on_screen ? '; the page moves to the first version left' : ''}. Say so in one sentence.` } };
  }
  return err('Say add, place, board, close, choose or remove.', label);
}

/**
 * The one page's `show` (docs/design/one-page.md §6): checked against the sections the page sent
 * (unknown ids, fixed sections, mixed kinds, > 3 steps → is_error and nothing changes), then the
 * page applies the same steps with the same code (src/ui/onepage.js). View only: no data, no call.
 */
function showTool(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.show;
  const a = c.arrangement;
  if (!a) return err('The page did not send its sections, so nothing can be arranged.', label);
  const rows = a.sections.filter((x) => !OP_FIXED.includes(x.id));
  const arr = { order: rows.map((x) => x.id), hidden: rows.filter((x) => x.hidden).map((x) => x.id), collapsed: rows.filter((x) => x.folded).map((x) => x.id), open: rows.filter((x) => x.open).map((x) => x.id), compare: [], moved: [] };
  const pool = c.result ? resultPool(c.result) : null;
  const refOk = (ref: string) => {
    const [kind, ...rest] = String(ref).split(':');
    const id = rest.join(':');
    if (kind === 'plan') return Boolean(c.result && (c.result.plans || []).some((p: any) => String(p.key) === id));
    if (kind === 'flight') return Boolean(pool && pool.flights.has(id));
    if (kind === 'hotel') return Boolean(pool && pool.hotels.has(id));
    return false;
  };
  const cities: Record<string, string> = {};
  for (const [k, v] of Object.entries<any>(c.data.places?.cities || {})) cities[k] = v.name;
  const page = { present: arr.order.filter((id) => !arr.open.includes(id)), available: a.on_demand, refOk, cities, canBook: a.book === true };
  const steps = (Array.isArray(input.steps) ? input.steps : []).map((x: any) => ({ do: String(x?.do || ''), section: String(x?.section || ''), items: Array.isArray(x?.items) ? x.items.map(String).slice(0, 3) : [], order: Array.isArray(x?.order) ? x.order.map(String).slice(0, 20) : [] }));
  const r: any = showApply(arr, steps, page);
  if (!r.ok) return err(r.error, label);
  const what = r.said.length ? r.said.join('; ') : 'Showed it on the page';
  c.actions.push({ type: 'show', what, steps });
  return { label, content: { applied: true, page_sections: arrangementDigest(r.arr, { available: a.on_demand.filter((x) => !r.arr.order.includes(x)), canBook: a.book === true }).sections, note: 'Shown on the page now (free, view only, undone by "undo"). Say the change in one sentence.' } };
}

/**
 * Approved item 6 (the AI owns the page): one card grid, or the plan's parts, arranged as the traveler asked.
 * Checked here against the results (the grid exists, its basis and cards fit: src/curation/arrange.js, the same
 * code the page draws with, and checks again), then the page draws it. View only: no data, price or pick changes.
 */
/**
 * HOTEL-2 (decision 116): "show breakfast and distance to the beach on cards": the facts every hotel card shows (max 4).
 * A place they name is the city's own area when it is one (free), else placed by one short Haiku call and checked like a
 * stay area (lib/stay-area.ts: within 30 km of the city's centre). The page draws it and saves it for them (prefs).
 */
async function cardFactsTool(c: ToolCtx, input: any, scope: string): Promise<ToolOut> {
  const label = TOOL_LABELS.arrange;
  if (!/^hotels-[a-z0-9_]+$/.test(scope)) return err('Card facts are for a hotel step: use its scope (hotels-<city>).', label);
  const keys = cleanFactKeys(input.card_facts);
  if (!keys.length) return err(`Name the facts to show (up to ${CARD_FACTS_MAX}): ${CARD_FACT_KEYS.join(', ')}.`, label);
  const city = scope.replace(/^hotels-/, '');
  const words = typeof input.card_place === 'string' ? input.card_place.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  let place: any = null;
  if (keys.includes('place') && words) {
    const own = findArea(c.data.places, city, words);
    if (own) place = cleanFactPlace({ ...own, city });
    else if (c.settings && c.budget && c.fetch) {
      const r = await resolveStayArea(words, city, { settings: c.settings, budget: c.budget, fetch: c.fetch, places: c.data.places });
      if (r.usd) c.log.push({ name: 'card_place', ok: Boolean(r.area), paid: 'anthropic' });
      if (r.area) place = cleanFactPlace({ name: r.area.name, lat: r.area.lat, lng: r.area.lng, city });
    }
    if (!place) return err(`We can't place "${words}" in ${cityOf(c, city)}. Say so plainly, and ask which part of town or landmark they mean.`, label);
  }
  const names = keys.map((k) => (k === 'place' ? `distance to ${place ? place.name : 'where you stay near'}` : CARD_FACT_NAMES[k as keyof typeof CARD_FACT_NAMES].toLowerCase()));
  const what = `Hotel cards now show ${names.join(', ')}`;
  c.actions.push({ type: 'arrange', what, scope, card_facts: { keys, place } });
  return { label, content: { applied: true, done: what, note: 'Shown on every hotel card now and kept for next time (free). A hotel that does not say reads "not stated". Say it in one sentence.' } };
}

async function arrangeTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.arrange;
  const a = c.arrangement;
  if (!a || !c.result) return err('There are no results on the page to arrange yet.', label);
  const scope = String(input.scope || '').trim();
  if (Array.isArray(input.card_facts) && input.card_facts.length) return cardFactsTool(c, input, scope);
  const s = (v: any) => (typeof v === 'string' ? v.trim() : '');
  const list = (v: any) => (Array.isArray(v) ? v.map(s).filter(Boolean).slice(0, 6) : []);
  if (scope === 'plan') {
    const ids = a.sections.map((x) => x.id).filter((id) => !OP_FIXED.includes(id));
    if (!ids.some((id) => isPlanPart(id))) return err('Your plan is not on the page yet: open it first (go_to plan), then arrange it.', label);
    const parts = ids.filter((id) => isPlanPart(id));
    const move = s(input.move);
    const before = s(input.before);
    const fold = list(input.fold);
    const unfold = list(input.unfold);
    const bad = [move, before, ...fold, ...unfold].filter((x) => x && !parts.includes(x));
    if (bad.length) return err(`There is no "${bad[0]}" on this plan; its parts are ${parts.join(', ')}.`, label);
    if (!move && !fold.length && !unfold.length) return err('Say which part to move (move, before) or which parts to fold or open.', label);
    const cities: Record<string, string> = {};
    for (const [k, v] of Object.entries<any>(c.data.places?.cities || {})) cities[k] = v.name;
    const said = [move ? `Moved ${sectionName(move, cities)}${before ? ` above ${sectionName(before, cities)}` : ' to the end'}` : '', fold.length ? `Folded ${fold.map((x) => sectionName(x, cities)).join(', ')}` : '', unfold.length ? `Opened ${unfold.map((x) => sectionName(x, cities)).join(', ')}` : ''].filter(Boolean).join('; ');
    c.actions.push({ type: 'arrange', what: said, scope: 'plan', plan: { move, before, fold, unfold } });
    return { label, content: { applied: true, done: said, note: 'Shown on the page now (free, view only, undone by "undo"). Say the change in one sentence.' } };
  }
  const grids = a.grids || [];
  if (!isScope(scope) || !grids.some((g) => g.id === scope)) return err(`There is no card grid "${scope}" on this trip; its grids are ${grids.map((g) => g.id).join(', ') || 'not on the page yet'}.`, label);
  const kind = scopeKind(scope) as 'flight' | 'hotel';
  const thing = kind === 'flight' ? 'flights' : `${cityOf(c, scope.replace(/^hotels-/, ''))} hotels`;
  if (input.reset === true) {
    c.actions.push({ type: 'arrange', what: `Put the ${thing} back as we arranged them`, scope, reset: true });
    return { label, content: { applied: true, note: 'Shown on the page now. Say so in one sentence.' } };
  }
  const norm = normStep(input, kind);
  if (!norm) return err(`Say how to arrange it: groups (each with a basis; a neighbourhood is a group with basis any, titled by the neighbourhood, its cards by ref), group_by (${kind === 'flight' ? 'stops, airline, depart' : 'stars'}), or featured cards.`, label);
  const step = stepFromResult(c.result, c.brief, c.data.config, scope, { stories: (c.result.layout && c.result.layout.stories) || {} });
  let groups: any[] = [];
  if (step) {
    const d = drawStep({ ...norm, by: 'chat' }, step);
    // A group they asked for that no card fits is said, not drawn around (live: "put the nonstops first" on a trip
    // with no nonstop came back "nonstops first" over a 1-stop group).
    const none = d.dropped.filter((x: string) => /^group:/.test(x)).map((x: string) => x.slice(6)).find((b: string) => b !== 'any' && b !== 'pick');
    // Cards it named that are not in this grid (another city's, a name instead of a ref): said, so the next try fits.
    const lost = d.dropped.filter((x: string) => /^card:/.test(x)).map((x: string) => x.slice(5));
    if (isDefaultDraw(d) && lost.length) return err(`${lost.slice(0, 3).join(', ')} ${lost.length === 1 ? 'is' : 'are'} not in the ${thing}: name its cards by their refs from the page (${kind}:<id>).`, label);
    if (isDefaultDraw(d) || none) {
      const basis = none || (norm.groups[0] || {}).basis;
      return err(`None of these ${kind === 'flight' ? 'flights' : 'hotels'} fits${basis && basis !== 'any' ? ` "${basis}"` : ' that'}, so nothing changed. Say so, and offer what there is.`, label);
    }
    groups = d.groups.map((g: any) => ({ title: g.title, cards: g.count, ...(g.fold ? { folded: true } : {}) }));
    const what = `Arranged the ${thing}: ${arrangeWords(d)}`;
    c.actions.push({ type: 'arrange', what, scope, arrange: norm });
    return { label, content: { applied: true, groups, note: 'Shown on the page now (free, view only, undone by "undo"); every option is still there. Say the new arrangement in one sentence.' } };
  }
  c.actions.push({ type: 'arrange', what: `Arranged the ${thing}`, scope, arrange: norm });
  return { label, content: { applied: true, note: 'Shown on the page now. Say the change in one sentence.' } };
}

const cityOf = (c: ToolCtx, k: string) => c.data.places?.cities?.[k]?.name || k;
/** A city's stays in these results (1 city: every window; 2 cities: that city's). */
function cityStays(c: ToolCtx, key: string): any[] {
  const r = c.result;
  if (!r) return [];
  if (r.multi) {
    const i = (c.brief?.cities || []).findIndex((x: any) => x.value === key);
    const x = (r.cities || [])[i];
    return Array.isArray(x && x.stays) ? x.stays : Object.values((x && x.stays) || {}).flat();
  }
  return [...(r.stays || []), ...Object.values(r.stays_by_window || {}).flat()];
}

const PAGES: Record<string, string> = { your_trips: 'Your trips', how_we_pick: 'How we pick', about: 'About', profile: 'Your preferences' };

/**
 * The one page's go_to (decision #93): one tool to move the page, checked against what this trip
 * has (its steps, its cities, its options by id, the saved trips the page listed). Free: no search,
 * no provider call; the page moves with its own code and keeps the way back (undo_last_change).
 */
async function goTo(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.go_to;
  const place = String(input.place || '').trim().replace(/^hotel-/, 'hotel_');
  const view = String(input.view || '').trim().toLowerCase();
  const v = c.view || null;
  const state = v ? v.state : c.result ? 'results' : c.searching ? 'searching' : c.brief ? 'asking' : 'empty';
  const plans = Boolean(c.result && (c.result.plans || []).length);
  // #94: what is left to do on the page it moves to; the page asks again with that page's controls.
  const then = typeof input.then === 'string' ? input.then.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
  const go = (what: string, note = 'Done on the page now (free, undone by "undo"). Say so in one sentence.'): ToolOut => {
    c.actions.push({ type: 'go', what, place, view, ...(then ? { then } : {}) });
    if (then) note = `The page moves now; then you get its controls to finish: ${then}. Say in one short sentence that you are opening it; don't claim the rest is done.`;
    return { label, content: { moved: place, ...(view ? { view } : {}), note } };
  };
  if (place === 'back') {
    const n = Math.max(1, Math.min(7, parseInt(view, 10) || 1));
    // BACK-1 (PL, 2026-11-22): on a trip, "go back N steps" means the journey's own steps (the steps bar:
    // flights → each city's hotel → their plan), whatever path led here (a jump by the chat included),
    // stopping at the flights: it never leaves the trip (only start over / Home does).
    if (plans && (state === 'results' || state === 'plan')) {
      const steps = stepIds(c.brief);
      const at = state === 'plan' ? 'plan' : String((c.picked && c.picked.open_step) || 'flights').replace(':', '_');
      const i = Math.max(0, steps.indexOf(at));
      const stepName = (s: string) => (s === 'flights' ? 'the flights' : s === 'plan' ? 'your plan' : `the ${cityOf(c, s.slice(6))} hotel`);
      if (i === 0) return { label, content: { moved: 'none', note: 'They are on the flights, the first step of this trip: there is no step before it, so the page stays as it is (only "start over" leaves the trip). Say so in one calm sentence; nothing changed.' } };
      const to = steps[Math.max(0, i - n)];
      const out = await goTo(c, { place: to, view: '' });
      const last = c.actions[c.actions.length - 1];
      if (!out.is_error && last && last.type === 'go') last.what = `Back to ${stepName(to)}`;
      if (!out.is_error && i - n < 0) out.content = { ...out.content, note: `${out.content.note} The flights are the first step of this trip, so the page stopped there.` };
      return out;
    }
    // Off the trip (another page, the first page): where they were, from the page's own trail (oldest first, the last is where they are).
    const trail = (v && v.trail) || [];
    const to = trail[trail.length - 1 - n];
    if (!to) return err(trail.length > 1 ? `They have been to only ${trail.length - 1} other place${trail.length === 2 ? '' : 's'} on this page: ${trail.slice(0, -1).map((x) => x.label).join(', ')}.` : 'They have not been anywhere else on this page yet.', label);
    const out = await goTo(c, { place: to.place, view: '' });
    const last = c.actions[c.actions.length - 1];
    if (!out.is_error && last && last.type === 'go') { (last as any).back = n; last.what = `Back to ${to.label}`; }
    return out;
  }
  if (view && !/^(hotel_|hotel:|theme$)/.test(place)) return err(`view is only for hotel_<city>, hotel:<id> and theme; leave it "" for ${place}.`, label);
  if (place === 'start') return go('A fresh start', c.result || v?.back_to ? 'The page is back to its first box now; the trip stays in Your trips and "go back" returns to it. Say so in one sentence.' : undefined);
  if (place === 'results') {
    if (v && v.back_to && !c.result) return go(`Back to your ${v.back_to.title}`);
    if (!plans) return err('There are no results to go back to on this page.', label);
    return go('Back to your picks');
  }
  if (place === 'trip_check') {
    if (state !== 'searching') return err('No search is running.', label);
    return go('Stopped the search', 'The search is stopped; nothing was booked or charged. The trip is still on the page. Say so in one sentence.');
  }
  if (PAGES[place]) return go(`Opened ${PAGES[place]}`);
  if (place === 'sign_out') {
    // Signing out needs their yes (it ends the session): the Sign out control asks first.
    const so = (c.controls || []).find((x) => x.effect === 'confirm' && /sign out/i.test(x.label));
    if (so) return actTool(c, { steps: [{ ref: so.ref, op: 'click', value: '' }] });
    return err('Signing out needs their yes first, and the Sign out control is not on this page; they can use it in the footer.', label);
  }
  if (place === 'theme') {
    if (!view) return go('Opened the theme picker', 'The picker is in the chat now. Say so in one short sentence.');
    const t = OP_THEMES.find((x: any) => x.id === view);
    if (!t) return err(`There is no theme "${view}". The themes are ${OP_THEMES.map((x: any) => `${x.id} (${x.name})`).join(', ')}.`, label);
    return go(`Theme: ${t.name}`);
  }
  if (/^trip_[0-9a-f-]{36}$/.test(place)) {
    const id = place.slice(5);
    const t = v && v.trips.find((x) => x.id === id);
    if (!t) return err('That trip is not in their saved trips on this page.', label);
    const out = go(`Opened your ${t.title}`, 'The page opens that trip now (from the store, no search); further go_to calls in this message apply to it (its steps, its hotels). Say so in one sentence.');
    // The rest of this message works on that trip ("open my Lisbon trip and show the hotel").
    try {
      const run = await c.store.getRun(id);
      const snap = run && run.status === 'done' ? await c.store.getResult(id) : null;
      if (run && snap) { Object.assign(c, { result: snapshotResult(snap), brief: run.brief, runId: id, picked: {}, screen: 'plans', arrangement: null, controls: null, view: { ...(v as View), state: 'results', back_to: undefined, categories: [] } }); }
    } catch { /* the page still opens it */ }
    return out;
  }
  if (!plans) return err('The steps and options open once there are results with plans.', label);
  const ref = /^(flight|hotel):(.+)$/.exec(place);
  if (ref) {
    const pool = resultPool(c.result);
    const o = ref[1] === 'flight' ? pool.flights.get(ref[2]) : pool.hotels.get(ref[2]);
    if (!o) return err(`No ${ref[1]} with id "${ref[2]}" in these results.`, label);
    if (view && !(ref[1] === 'hotel' && view === 'details')) return err('view for an option is "details" (a hotel\'s photos and details) or "".', label);
    return go(ref[1] === 'flight' ? `Showed the ${o.airline} flight` : view === 'details' ? `Opened ${o.name}: photos and details` : `Showed ${o.name}`);
  }
  const steps = stepIds(c.brief);
  if (!steps.includes(place)) return err(`There is no place "${input.place}" on this trip. The steps are ${steps.join(', ')}; the other places: start, results, your_trips, how_we_pick, about, theme.`, label);
  if (place === 'flights') return go('Back to the flights', 'The page shows the flights now; the other picks are kept where they still fit. Say so in one sentence.');
  if (place === 'plan') return go('Opened your plan', 'The plan opens once every pick is made; if one is missing, the page shows that step. Say what the page shows in one sentence.');
  const city = place.slice(6);
  if (view) {
    const cats = ['rec', ...SHELF_KEYS];
    if (view === 'map') {
      if (!cityStays(c, city).some((x: any) => Number.isFinite(x.lat) && Number.isFinite(x.lng))) return err(`We don't have map positions for the ${cityOf(c, city)} hotels, so the map can't open. The cards name each area.`, label);
    } else if (view !== 'grid' && !cats.includes(view)) return err(`"${view}" is not a view of the hotel step: map, grid${v && v.categories.length ? `, or a category: ${v.categories.map((x) => x.key).join(', ')}` : ''}.`, label);
    else if (view !== 'grid' && v && v.categories.length && !v.categories.some((x) => x.key === view)) return err(`That category is not on this hotel step; it has ${v.categories.map((x) => `${x.key} (${x.label})`).join(', ')}.`, label);
  }
  const how = view === 'map' ? ' on a map' : view === 'grid' ? ' as cards' : view ? `: ${((v && v.categories.find((x) => x.key === view)) || { label: view }).label}` : '';
  return go(`Opened the ${cityOf(c, city)} hotels${how}`, 'The page shows that hotel step now; the other picks are kept where they still fit. Say so in one sentence.');
}

/** GUARD-1: the hard limits of a trip we can plan, said as facts for the model to explain in its own words (#57). */
const LIMIT_WHY: Record<string, string> = { travelers: `more than ${LIMITS.travelers} travelers`, nights: `more than ${LIMITS.nights} nights (or a stop with no nights)`, destinations: 'more than one place read and none picked', cities: `more than ${LIMITS.stays} stops` };
export const limitFact = (reason: string) => `${TRIP_LIMITS} This trip has ${LIMIT_WHY[reason] || 'a shape we can\'t plan yet'}.`;

/**
 * The one page's plan_trip (Kamal, 2026-11-22: "only when traveler is ready to search, the chat does
 * the search"): the model decided the traveler wants a trip planned. The page reads the traveler's own
 * words from this conversation, plus what they agreed to and the places the model understood; it searches
 * only once nothing is left to settle and ready is true. Free here; the page's reading is the usual one.
 * GUARD-1 (Kamal: "don't try to control AI a lot"): the model's flow decision stands; code keeps only the hard
 * limits (<= 4 stops, a search after the trip questions and their go-ahead) and checks the places are real.
 */
/**
 * DEMO-1 (Kamal: "why does the AI keep asking 'From Seattle?'"): the home the model read from their words (#57: it
 * judges "I moved to Vancouver" = home, "flying from Vancouver this time" = this trip only). A known city is kept per
 * user (prefs, owner-only) and the page is told; anything else is ignored. Never throws, never a paid call.
 */
async function keepHome(c: ToolCtx, input: any): Promise<string | null> {
  const said = plainText(input && input.home_city, 60);
  if (!said || !c.user) return null;
  const city = knownCity(c.data.places, said);
  if (!city) return null;
  const name = c.data.places.cities[city]?.name || said;
  if (c.view && c.view.home && c.view.home.saved && c.view.home.city === city) return name;
  try { await writePrefs(c.store, c.user, { home: { city, name } }); } catch { return null; }
  c.actions.push({ type: 'home', what: `Home: ${name}`, city, name });
  if (c.view) c.view.home = { city, name, saved: true };
  return name;
}

/**
 * PROFILE-1 (docs/specs/profile.md §4, #110 (3)): the chat changes the saved profile only after the traveler's yes.
 * remember / forget keep the change waiting (askconf_<id>, with its owner) and say the question to ask; yes applies
 * the one the previous reply asked (confirm_id = pending_confirm), or the page's own "Remember …?". The model fills
 * the value template (#58); code checks it against the field's allowed values. Never a paid call.
 */
async function profileTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.profile;
  if (!c.user) return err('A profile is kept only for a signed-in traveler.', label);
  const doing = String(input.do || '');
  if (doing === 'yes') {
    const cid = String(input.confirm_id || '');
    if (!cid || cid !== c.lastConfirmId) return err('Nothing is waiting for their yes: call profile remember or forget first, ask them, then yes after they agree.', label);
    const r = await profileYes(c.store, c.user, cid, c.now ? c.now() : Date.now());
    if ('error' in r) return err(r.error, label);
    c.actions.push({ type: 'profile', what: r.what });
    return { label, content: { done: r.what, note: 'Saved now (they said yes). Say so in one short sentence.' } };
  }
  const f = profileField(String(input.field || ''));
  if (!f || !['remember', 'forget'].includes(doing)) return err('do is remember, forget or yes, with a profile field.', label);
  let now: any = null;
  try { now = (await readPrefs(c.store, c.user))?.profile || null; } catch { now = null; }
  let change: any;
  if (doing === 'forget') {
    if (!profileValue(now, f.key)) return { label, content: { nothing_saved: f.label, note: `Nothing is saved for ${f.label.toLowerCase()}: say so in one sentence.` } };
    change = { key: f.key, forget: true };
  } else {
    const value = valueFromTool(f.key, String(input.value || ''), (name: string) => knownCity(c.data.places, name), now);
    if (value === null) return err(`That is not a value for ${f.label.toLowerCase()}.${f.options ? ` Use ids: ${f.options.map((o: any) => o.value).join(', ')}.` : ''}`, label);
    change = { key: f.key, value, src: 'said' };
  }
  const k = await profileConfirm(c.store, c.user, change, c.now ? c.now() : Date.now());
  if (!k) return err('That could not be prepared just now.', label);
  c.confirm = k;
  const q = doing === 'forget' ? `Forget ${fieldText(f.key, profileValue(now, f.key), c.data.places)}?` : `${k.what.replace(/^Remember /, 'Remember ')}?`;
  return { label, content: { confirm_id: k.id, needs_yes: true, note: `Nothing is saved yet. Ask in one short question ("${q}"). If their next message says yes, call profile do yes with confirm_id ${k.id}.` } };
}

async function planTrip(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.plan_trip;
  await keepHome(c, input);
  const state = c.view ? c.view.state : c.result ? 'results' : c.brief ? 'asking' : 'empty';
  const agreed = typeof input.agreed === 'string' ? input.agreed.replace(/[<>()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  const ready = input.ready_to_search === true;
  const fresh = input.new_trip === true;
  const names = [...new Set((Array.isArray(input.places) ? input.places : []).map((x: any) => plainText(x, 60)).filter(Boolean))] as string[];
  c.placeTool = true; // UX-3 (H12): a new trip is a tool's answer behind a reply about a place
  if (state === 'reading') return err('The page is reading their trip right now; answer, or wait for its question.', label);
  if (names.length > LIMITS.stays) return err(`${TRIP_LIMITS} They named ${names.length} places: explain that in your words and ask which ${LIMITS.stays} or fewer.`, label);
  // The places the model understood are looked up (a real place, its airport) and handed to the page as keys.
  const keyOf = (n: string) => cityKey(c.data.places, n).key || cityKey(c.data.places, n.split(',')[0]).key || '';
  const unknown = names.filter((n) => !keyOf(n));
  if (unknown.length) await learnPlaces(c, unknown);
  const keys = names.map(keyOf).filter(Boolean);
  if (names.length && keys.length < names.length) {
    const miss = names.filter((n) => !keyOf(n));
    return err(miss.map((n) => placeUnknown(n, placeAskOf(c, n))).join(' '), label);
  }
  const ideas = state === 'empty' && c.view && c.view.ideas ? c.view.ideas : null;
  if (ideas) {
    const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const said = names.length ? names.map(fold) : [fold(`${c.message || ''} ${agreed}`)];
    const byKey = keys.length === 1 && Array.isArray(ideas.keys) ? ideas.names[ideas.keys.indexOf(keys[0])] || '' : '';
    const idea = byKey || (names.length <= 1 ? ideas.names.find((n) => said.some((w) => w.includes(fold(n)))) || '' : '');
    if (idea) {
      c.actions.push({ type: 'plan', what: `Planning ${idea}`, agreed, ready, idea });
      return { label, content: { planning: true, idea, ready_to_search: ready, note: 'The page reads that idea as their trip and asks what is missing itself. Say so in one short sentence.' } };
    }
  }
  if (state === 'asking' && !fresh && !keys.length) {
    if (!ready) return err('A trip is being checked on the page. To change it use propose_brief_change; to plan a different trip call plan_trip with new_trip true (and its places); ready_to_search true is their go-ahead to search.', label);
    // A hard limit: a trip we can't plan is never searched. The model explains it from the facts.
    if (c.brief && c.brief.unsupported) return err(`The search can't start. ${limitFact(c.brief.unsupported)} Nothing is searching: explain it in your words and ask how they want it.`, label);
    c.actions.push({ type: 'plan', what: 'Finding the plans', agreed: '', ready: true });
    return { label, content: { ready_to_search: true, note: 'The page searches as soon as nothing is left to settle (it asks first if something is). Say so in one sentence.' } };
  }
  const where = andList(keys.map((k) => cityName(c.data.places, k)));
  const booking = bookingOf(input);
  if (booking && booking.flights === 'no' && booking.stays === 'no') return err('With no flights and no hotels there is nothing to plan: ask what they want planned.', label);
  const fresher = Boolean(c.result) || state === 'searching' || state === 'asking';
  c.actions.push({ type: 'plan', what: fresher ? `Planning a new trip${where ? ` to ${where}` : ''} (the last one stays in Your trips)` : `Planning ${where || 'your trip'}`, agreed, ready, ...(keys.length ? { places: keys } : {}), ...(booking ? { booking } : {}), ...(state === 'asking' ? { fresh: true } : {}) });
  return { label, content: { planning: true, ready_to_search: ready, ...(keys.length ? { places: keys.map((k) => cityName(c.data.places, k)) } : {}), note: 'The page reads their trip now and asks what is still missing itself. Say in one short sentence that you are on it; ask nothing yourself.' } };
}

const confId = (id: string) => `askconf_${id}`;
const ACT_OPS_BY_KIND: Record<string, string[]> = { button: ['click'], link: ['open', 'click'], checkbox: ['toggle', 'click'], radio: ['click', 'toggle'], select: ['select'], input: ['type'], tab: ['click'], disclosure: ['toggle', 'click'], row: ['click'] };
const normWords = (t: string) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * act (Kamal: "make the AI do literally anything … anything in the page"): the catch-all next to the tools
 * that carry meaning. Each step names a control the page drew (controls, by ref) and what to do with it.
 * Code checks, never trust: the ref is on the page now and enabled; the op fits its kind; a paid control is
 * a proposal (a search only after their typed yes, run_search); a destructive one waits for their yes to the
 * question (confirm_id); a link to another site opens in a new tab only when their words asked for it.
 * The page then does exactly what a click, a tick, a pick or typing does, and keeps the way back (undo).
 */
async function actTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.act;
  const controls = c.controls || [];
  if (!controls.length) return err('The page did not send its controls, so act can\'t do anything here. Use the other tools, or say what they can tap.', label);
  const byRef = new Map(controls.map((x) => [x.ref, x]));
  const now = c.now ? c.now() : Date.now();
  // The traveler's yes to a confirmation asked in the previous reply.
  const cid = String(input.confirm_id || '');
  if (cid) {
    if (cid !== c.lastConfirmId) return err('There is nothing waiting for their yes: ask them first (call act without confirm_id), then act on their answer.', label);
    let k: Confirm | null = null;
    try { const snap = await c.store.getResult(confId(cid)); k = snap ? snapshotResult(snap) : null; } catch { k = null; }
    if (!k || k.id !== cid || !Array.isArray(k.steps) || (k as any).profile) return err('That confirmation is not known; ask them again.', label);
    if (k.used) return err('That was already done.', label);
    if (now - k.at > PROPOSAL_TTL_MS) return err('That question is too old; ask them again.', label);
    const gone = k.steps.filter((x) => !byRef.has(x.ref));
    if (gone.length) return err(`"${gone[0].label}" is not on the page any more, so nothing was done.`, label);
    try { await c.store.saveResult({ run_id: confId(cid), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify({ ...k, used: true })) }); } catch { return err('That could not be done just now.', label); }
    c.actions.push({ type: 'act', what: k.what, steps: k.steps, confirmed: true });
    return { label, content: { done: k.what, note: 'Done on the page now (they said yes). Say so in one sentence.' } };
  }
  const raw = Array.isArray(input.steps) ? input.steps : [];
  if (!raw.length) return err('Name at least one control: steps [{ ref, op }].', label);
  if (raw.length > 3) return err('At most 3 steps at a time.', label);
  const steps: ActStep[] = [];
  const effects: string[] = [];
  for (const x of raw) {
    const ref = String(x?.ref || '').trim();
    const ctl = byRef.get(ref);
    if (!ctl) return err(`There is no control "${ref}" on the page now. Use a ref from controls (they change as the page changes).`, label);
    if ((ctl.state || []).includes('disabled')) return err(`"${ctl.label}" can't be used right now (it is disabled on the page).`, label);
    const allowed = ACT_OPS_BY_KIND[ctl.kind] || ['click'];
    const op = allowed.includes(String(x?.op)) ? String(x.op) : '';
    if (!op) return err(`"${ctl.label}" is a ${ctl.kind}: op ${allowed.join(' or ')}.`, label);
    const value = typeof x?.value === 'string' ? x.value.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    if (op === 'select' && !(ctl.options || []).some((o) => o.toLowerCase() === value.toLowerCase())) return err(`"${value}" is not one of the options of "${ctl.label}": ${(ctl.options || []).join(', ')}.`, label);
    if (op === 'type' && !value) return err('Say what to type (value).', label);
    steps.push({ ref, op, value, label: ctl.label });
    effects.push(ctl.effect || '');
  }
  const what = steps.map((x) => `${x.op === 'type' ? `Typed "${x.value}" in` : x.op === 'select' ? `Picked "${x.value}" in` : x.op === 'toggle' ? 'Switched' : x.op === 'open' ? 'Opened' : 'Pressed'} ${x.label}`).join('; ').slice(0, 200);
  const special = effects.filter(Boolean);
  if (special.length && steps.length > 1) return err('A control that costs money, removes something, signs out or leaves Itinera goes alone, in a step of its own.', label);
  if (special[0] === 'paid') {
    // A search or a fare check: the proposal path (G1). Nothing happens before their typed yes.
    if (c.searchesLeft <= 0) return err("Today's search limit is reached; it resets at midnight UTC.", label);
    const id = randomUUID();
    const p: Proposal = { id, chips: [`${steps[0].label} (uses one of today's searches)`], ops: [], run_id: c.runId, at: now, used: false, act: steps };
    try { await c.store.saveResult({ run_id: propId(id), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(p)) }); } catch { return err('That could not be prepared just now.', label); }
    c.proposal = p;
    return { label, content: { proposal_id: id, needs_search: true, searches_left_today: c.searchesLeft, note: `Nothing has been done yet: "${steps[0].label}" costs one of today's searches. Say what it does and ask whether to go ahead. If their next message says yes, call run_search with this proposal_id.` } };
  }
  if (special[0] === 'confirm') {
    // Removing something or signing out: their yes to this question, in their next message.
    const id = randomUUID();
    const k: Confirm = { id, steps, what: steps[0].label, at: now, used: false };
    try { await c.store.saveResult({ run_id: confId(id), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], ...ownerOf(c), json: packJson(JSON.stringify(k)) }); } catch { return err('That could not be prepared just now.', label); }
    c.confirm = { id, what: steps[0].label };
    return { label, content: { confirm_id: id, needs_yes: true, note: `Nothing has been done yet. Ask them in one short question whether to ${steps[0].label.toLowerCase()} (it can't be undone from the chat). If their next message says yes, call act with confirm_id ${id}.` } };
  }
  if (special[0] === 'external') {
    // Another site opens only when their own words asked for it (quoted in asked, checked against their message).
    const asked = normWords(String(input.asked || ''));
    if (steps[0].op !== 'open') return err('A link to another site takes op open.', label);
    if (asked.length < 3 || !normWords(c.message || '').includes(asked)) return err('A link to another site opens only when the traveler asked for it: copy their words asking for it into asked. Otherwise name the link in words and let them tap it.', label);
    c.actions.push({ type: 'act', what: `Opened ${steps[0].label} in a new tab`, steps, external: true });
    return { label, content: { done: `Opened ${steps[0].label} in a new tab`, note: 'The page opens it in a new tab now (if the browser blocks it, the link shows in the chat). Say so in one sentence.' } };
  }
  c.actions.push({ type: 'act', what, steps });
  return { label, content: { done: what, note: 'Done on the page now (free, undone by "undo"). Say what you did in one sentence.' } };
}

function shareTool(c: ToolCtx, input: any): ToolOut {
  const label = TOOL_LABELS.share_link;
  if (!c.runId) return err('A trip can be shared once it has been searched.', label);
  const as = (ASK_SHARE_AS as readonly string[]).includes(input.as) ? input.as : 'link';
  if (as !== 'link' && c.screen !== 'plan') return err('The calendar file and printing come with a chosen plan; the link works now.', label);
  c.actions.push({ type: 'share', what: as === 'calendar' ? 'Made the calendar file' : as === 'print' ? 'Opened printing' : 'Shared the link', as });
  return { label, content: { shared: as, note: as === 'link' ? 'The page copies the link and says so under your reply. Say in one sentence that the link is ready.' : as === 'calendar' ? 'The page hands over the calendar file now. Say so in one sentence.' : 'The page opens printing now. Say so in one sentence.' } };
}

/** Run one tool call. Unknown tools are refused. Never throws. */
const DISCOVER_SAY: Record<string, string> = {
  llm_cap: 'Ideas are paused for today (the AI budget is used up). Say so in one plain sentence; a trip to a place they name still works.',
  paused: 'Live lookups are off right now, so no ideas can be checked. Say so plainly.',
  unavailable: 'Ideas are unavailable right now. Say so plainly.',
  no_home: 'We could not place where they fly from. Ask which city (with its country), in one short question.',
};
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const plainText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * DISCOVER-1 (docs/specs/discover.md): places for their words. The model read the words (#57); lib/discover.ts
 * asks Haiku for the places, checks each one and fills every number. The page draws them as versions on the board.
 */
async function discoverTool(c: ToolCtx, input: any): Promise<ToolOut> {
  const label = TOOL_LABELS.discover;
  await keepHome(c, input);
  const words = plainText(input.words, 600);
  if (!words && input.from_only !== true) return err('Copy what they want (their words) into words.', label);
  // COMPARE-2 (Kamal, live 2026-12-02: ideas asked on the trip page opened a separate board, and the comparison on
  // screen went): with a trip open, the ideas join this trip's board as versions, a proposal searched after their yes.
  const onTrip = Boolean(c.result && c.brief) && input.new_trip !== true && input.from_only !== true;
  const room = onTrip ? ideasRoom(c) : 0;
  if (onTrip && room <= 0) return err(`This trip's board is full (${VERSIONS_MAX} versions side by side${(c.waitingVersions || []).length ? ', counting the ones waiting for their yes' : ''}). Nothing was suggested. Ask which version to drop first, then suggest again.`, label);
  const trip = onTrip ? tripQuery(c) : null;
  const home = c.view && c.view.home ? c.view.home : null;
  const from = plainText(input.from_city, 60) || (trip ? trip.from : '') || (home ? home.name : '');
  if (!from) return err('Ask where they fly from, in one short question; nothing is suggested yet.', label);
  // DEMO-1: a stored home is theirs (said once): never asked again.
  const fromSaid = Boolean(trip) || input.from_said === true || !home || home.saved === true || from.toLowerCase() !== home.name.toLowerCase();
  const shown = trip ? trip.places : c.view && c.view.ideas ? c.view.ideas.names : [];
  const more = !trip && input.more === true && shown.length > 0;
  const drop = more && Array.isArray(input.drop) ? input.drop.filter((x: any) => typeof x === 'string').map((x: string) => x.trim().toLowerCase()) : [];
  const kept = shown.filter((x) => !drop.includes(x.toLowerCase()));
  const n = trip ? Math.min(DISCOVER_PER_ROUND, room) : more ? Math.min(DISCOVER_MORE_MAX, DISCOVER_SHOWN_MAX - kept.length) : DISCOVER_PER_ROUND;
  if (n <= 0) return err(`The board holds ${DISCOVER_SHOWN_MAX}: ask which of ${shown.join(', ')} to let go, then call discover more with drop.`, label);
  // COMPARE-2: on a trip, the versions keep its dates (the same dates in another place).
  const start = trip ? trip.start : typeof input.start === 'string' && DAY_RE.test(input.start) ? input.start : '';
  const end = trip ? trip.end : start && typeof input.end === 'string' && DAY_RE.test(input.end) && input.end > start ? input.end : '';
  // Code checks the month is possible: live, "in March" (read in November) came as last March; it is the next one.
  const thisMonth = new Date(c.now ? c.now() : Date.now()).toISOString().slice(0, 7);
  let month = typeof input.month === 'string' && MONTH_RE.test(input.month) ? input.month : start ? start.slice(0, 7) : '';
  while (month && month < thisMonth) month = `${Number(month.slice(0, 4)) + 1}${month.slice(4)}`;
  const nights = Number.isInteger(input.nights) && input.nights > 0 && input.nights <= 60 ? input.nights : end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) : -1;
  const adults = Number.isInteger(input.adults) && input.adults > 0 && input.adults <= 9 ? input.adults : trip ? trip.adults : -1;
  const children = Array.isArray(input.children_ages) && input.children_ages.length ? input.children_ages.filter((a: any) => Number.isInteger(a) && a >= 0 && a < 18).slice(0, 8) : trip ? trip.children : [];
  const drive = typeof input.drive_limit_h === 'number' && input.drive_limit_h > 0 && input.drive_limit_h <= 12 ? input.drive_limit_h : null;
  const driveSaid = plainText(input.drive_said, 120);
  // Live fix (rev 00218): "yes, from seattle" with ideas on the page only updates them: no reading, no plan.
  const ideasNow = c.view && c.view.ideas ? c.view.ideas : null;
  if (input.from_only === true && ideasNow) {
    const sameHome = Boolean(ideasNow.from) && knownCity(c.data.places, from) === ideasNow.from;
    const r = sameHome ? null : await rehome(ideasNow.keys, { words, from, fromSaid: true, month, start, end, nights, adults, children, driveLimitH: drive, driveSaid, n: 0, exclude: [], today: new Date(c.now ? c.now() : Date.now()).toISOString().slice(0, 10) },
      { settings: c.settings, budget: c.budget, fetch: c.fetch, store: c.store, data: c.data, nearby: c.sources && c.sources.nearby ? c.sources.nearby : null, now: c.now ? c.now() : Date.now() });
    if (r && 'error' in r) return err(DISCOVER_SAY.no_home, label);
    const home = r ? r.from : { key: ideasNow.from, name: c.data.places.cities[ideasNow.from]?.name || from, airport: c.data.places.cities[ideasNow.from]?.airport || '' };
    c.actions.push({ type: 'discover', what: `From ${home.name}`, ideas: { id: ideasNow.id, from_only: true, from: { ...home, said: true }, cards: r ? r.cards : [] } });
    return { label, content: { from: home.name, updated: r ? 'travel lines for the same ideas' : 'nothing (the same home)', note: `Noted, from ${home.name}. Say so in a few words; nothing is planned or searched until they pick one of ${ideasNow.names.join(', ')}.` } };
  }
  const at = c.now ? c.now() : Date.now();
  // DEMO-1 (#111), B2 (#127): the person's own discoveries a day (guest 10, member 5); refused, nothing is called.
  const guestCount = await capTake(c.store, c.user, 'discover', at, c.env || process.env);
  if (!guestCount.ok) return err(guestCount.message!, label);
  // PROFILE-1: their saved profile, as facts for the ideas (the words win).
  let profile = '';
  if (c.user) { try { profile = profileBlock((await readPrefs(c.store, c.user))?.profile || null, c.data.places); } catch { profile = ''; } }
  const out = await discover({ words, from, fromSaid, month, start, end, nights, adults, children, driveLimitH: drive, driveSaid, n, exclude: shown, today: new Date(at).toISOString().slice(0, 10), ...(profile ? { profile } : {}) },
    { settings: c.settings, budget: c.budget, fetch: c.fetch, store: c.store, data: c.data, nearby: c.sources && c.sources.nearby ? c.sources.nearby : null, now: at });
  if ('error' in out) { await capGive(c.store, guestCount.key); return err(DISCOVER_SAY[out.error] || DISCOVER_SAY.unavailable, label); }
  if (out.haiku) c.log.push({ name: 'discover_read', ok: true, paid: 'anthropic' });
  if (out.learned) {
    const was = c.learned || { cities: {}, airports: {} };
    c.learned = { cities: { ...was.cities, ...out.learned.cities }, airports: { ...was.airports, ...out.learned.airports }, ...(out.learned.entry || was.entry ? { entry: { ...(was.entry || {}), ...(out.learned.entry || {}) } } : {}) };
  }
  if (!out.cards.length) return err('None of the places we thought of passed our checks (a real place with an airport within their drive). Say so plainly, and ask whether a longer drive is fine or how else to describe it.', label);
  if (trip) return ideasAsVersions(c, out, label);
  c.placeTool = true;
  const id = more && c.view && c.view.ideas ? c.view.ideas.id : randomUUID();
  c.actions.push({ type: 'discover', what: more ? 'More ideas' : 'Ideas for your trip', ideas: {
    id, more, drop: more ? shown.filter((x) => drop.includes(x.toLowerCase())) : [], words, from: { ...out.from, said: fromSaid }, month, start, end, nights, adults, children, drive_limit_h: drive, drive_said: driveSaid, cards: out.cards,
  } });
  return { label, content: {
    ideas: out.cards.map((x) => ({ name: x.name, area: x.area, country: x.country_name, kind: x.kind, why: x.why })),
    dropped_by_checks: out.dropped, from: out.from.name, home_assumed: !fromSaid,
    note: `The page shows each place, its why and code's travel and flight numbers. Reply in 1-2 short sentences with only the main trade-off between them (don't describe them one by one), no prices, times or distances.${!fromSaid ? ` End by checking the home: "From ${out.from.name}?"` : ''} Nothing is searched until they pick one and say yes.`,
  } };
}

/** COMPARE-2: how many ideas still fit beside the trip (one yes covers 3; 4 in all, the ones waiting for a yes counted). */
function ideasRoom(c: ToolCtx): number {
  const list: any[] = (c.view && c.view.versions && c.view.versions.list) || [];
  const waiting = (c.waitingVersions || []).length;
  return Math.min(VERSION_BATCH_MAX - waiting, VERSIONS_MAX - Math.max(1, list.length) - waiting);
}

/** COMPARE-2: the open trip as the discovery's facts: where from, its dates, who goes, and the places already on its board. */
function tripQuery(c: ToolCtx): { from: string; start: string; end: string; adults: number; children: number[]; places: string[] } {
  const b = c.brief || {};
  const d = b.dates || {};
  const t = b.travelers || {};
  const dest: string[] = Array.isArray(b.cities) && b.cities.length > 1 ? b.cities.map((x: any) => x.value) : [b.destination?.value].filter(Boolean);
  const list: any[] = (c.view && c.view.versions && c.view.versions.list) || [];
  const places = [...dest.map((k) => cityName(c.data.places, k)), ...list.map((x: any) => String(x.place || '')).filter(Boolean)];
  return {
    from: b.origin?.value ? cityName(c.data.places, b.origin.value) : '', start: DAY_RE.test(String(d.start || '')) ? d.start : '', end: DAY_RE.test(String(d.end || '')) ? d.end : '',
    adults: Number.isInteger(t.adults) && t.adults > 0 ? t.adults : -1, children: Array.isArray(t.children) ? t.children.filter((a: any) => Number.isInteger(a)) : [], places: [...new Set(places)],
  };
}

/**
 * COMPARE-2: the ideas for an open trip become versions on its board (the same dates in each place), through the
 * versions tool's own add: one proposal, labelled and checked by code, searched only after their yes (#97, #102).
 * No ideas board and no new trip: the trip and its versions stay on screen.
 */
async function ideasAsVersions(c: ToolCtx, out: { cards: any[] }, label: string): Promise<ToolOut> {
  const d = (c.brief && c.brief.dates) || {};
  const fit: any[] = [];
  const left: string[] = [];
  for (const card of out.cards) {
    const it = { start: String(d.start || ''), end: String(d.end || ''), destination_city: card.key, cities: [], origin_city: '' };
    if (typeof versionFromItem(c, it) === 'string') left.push(card.name); else fit.push({ card, it });
  }
  if (!fit.length) return err(`None of the ideas (${out.cards.map((x) => x.name).join(', ')}) could sit beside this trip on its dates. Say so plainly; nothing was searched.`, label);
  const r = await versionsTool(c, { do: 'add', add: fit.map((x) => x.it), keep_waiting: true });
  if (r.is_error) return { ...r, label };
  return { label, content: {
    ...r.content,
    ideas: fit.map((x) => ({ name: x.card.name, area: x.card.area, country: x.card.country_name, kind: x.card.kind, why: x.card.why })),
    ...(left.length ? { not_added: left } : {}),
    note: `These ideas join this trip's board as versions (the same dates, each place); the trip on screen and its versions stay. ${r.content.note} Add the main trade-off between the places in a few words (from why), no figures.`,
  } };
}

export async function runTool(name: string, input: any, c: ToolCtx): Promise<ToolOut> {
  const inp = input && typeof input === 'object' ? input : {};
  let out: ToolOut;
  try {
    if (!(c.onePage ? ASK_TOOL_NAMES_ONE_PAGE : ASK_TOOL_NAMES).includes(name)) out = err(`There is no tool "${name}". Itinera can't book or hold from the chat; a new search runs only through propose_brief_change and the traveler's yes.`, 'Thinking…');
    else if (name === 'get_flight') out = getFlight(c, inp);
    else if (name === 'get_hotel') out = await getHotel(c, inp);
    else if (name === 'city_guide') out = await getGuide(c, inp);
    else if (name === 'explain_plan') out = explainPlan(c, inp);
    else if (name === 'compare') out = compare(c, inp);
    else if (name === 'filter_current_results') out = filterResults(c, inp);
    else if (name === 'choose_option') out = chooseOption(c, inp);
    else if (name === 'undo_last_change') out = undoLast(c);
    else if (name === 'propose_brief_change') out = await proposeChange(c, inp);
    else if (name === 'show') out = showTool(c, inp);
    else if (name === 'share_link') out = shareTool(c, inp);
    else if (name === 'go_to') out = await goTo(c, inp);
    else if (name === 'plan_trip') out = await planTrip(c, inp);
    else if (name === 'act') out = await actTool(c, inp);
    else if (name === 'arrange') out = await arrangeTool(c, inp);
    else if (name === 'versions') out = await versionsTool(c, inp);
    else if (name === 'cabin_fares') out = await cabinFaresTool(c, inp);
    else if (name === 'discover') out = await discoverTool(c, inp);
    else if (name === 'profile') out = await profileTool(c, inp);
    else out = await runSearch(c, inp);
  } catch (e: any) {
    out = err('That lookup failed. Answer with what you have.', TOOL_LABELS[name] || 'Thinking…');
  }
  c.log.push({ name, ok: !out.is_error });
  return out;
}

/** Is a cited id one of these results (or a plan / a city of the trip)? Unknown cites are dropped (G3). */
export function knownCite(c: { result: any; places: any }, kind: string, id: string): boolean {
  const pool = c.result ? resultPool(c.result) : null;
  if (kind === 'flight') return Boolean(pool && pool.flights.has(id));
  if (kind === 'hotel') return Boolean(pool && pool.hotels.has(id));
  if (kind === 'plan') return Boolean(c.result && (c.result.plans || []).some((p: any) => String(p.key) === id));
  return Boolean(c.places?.cities?.[id]);
}
