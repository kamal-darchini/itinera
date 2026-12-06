// Compare plans, phase 1 (decision #97, docs/specs/compare-plans.md): the pure parts of a trip's versions,
// kept out of app.js so the server (the chat's tool) and the tests use the same code.
//
// A version is the same trip with other dates (both ends, one end, another length) or, on 1 city, the same
// dates in another place. Code owns every figure here: the label and its line ("3 days earlier"), each
// version's plan (the traveler's picks where they still fit, else that version's Recommended), the totals and
// the change against the version on screen, the board's rows, which values are the same as on screen, the
// best in each row, and what folds into "Same in all". The AI may only order the rows (checked here) and say
// the trade-off in the chat (checked like every AI line).

import { fmtMoney, fmtDateRange, fmtDay, fmtDuration, fmtAge, nightsBetween, fmtShortDate } from '../curation/time.js';
import { landDate } from '../curation/nights.js';

export const VERSIONS_MAX = 4;
export const VERSION_BATCH_MAX = 3;
/** The board's rows the AI may order (all are drawn; an unknown or missing key keeps the default order). */
export const VERSION_ROWS = ['total', 'dates', 'flight_out', 'flight_back', 'hotel', 'split', 'cancel', 'checked'];
export const VERSION_ROW_NAMES = { total: 'Total', dates: 'Dates', flight_out: 'Flights out', flight_back: 'Flights back', hotel: 'Hotel', split: 'Flights and hotel', cancel: 'Cancellation', checked: 'Prices checked' };
export const VERSION_COPY = {
  board: 'Side by side',
  close: 'Close',
  closeOne: 'Close this version', // SMALL-1: the × on a tile or a board column (free, undoable)
  closed: (label) => `Closed ${label}`,
  undo: 'Undo',
  searching: 'Searching…',
  noPlans: 'No plans fit',
  noPlansSub: 'The chat offers what would',
  failed: "Couldn't search",
  failedSub: 'Try again', // UX-3 (L14): "charged" read as if searches cost them; the tile was cut off at 1280
  onScreen: 'On screen',
  first: 'First search',
  sameIn: 'Same in all',
};

const vrKnown = (v) => v !== undefined && v !== null && v !== 'missing' && v !== '';
const vrFin = (n) => typeof n === 'number' && Number.isFinite(n);
const vrPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const vrCityName = (places, k) => (k && places && places.cities && places.cities[k] ? places.cities[k].name : k || '');

/** "−$312" (ink) / "+$312" (terra) / "" when the same. Whole dollars. */
export function deltaText(d) {
  if (!vrFin(d) || Math.round(d) === 0) return '';
  return `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))}`;
}

/** The trip a brief is: its dates and its one destination (2 cities: the first city, and the cities joined). */
function vrTripOf(b) {
  const d = (b && b.dates) || {};
  const cities = Array.isArray(b && b.cities) && b.cities.length > 1 ? b.cities.map((c) => c.value) : null;
  return { start: d.start || '', end: d.end || '', nights: vrFin(d.nights) ? d.nights : (d.start && d.end ? nightsBetween(d.start, d.end) : 0), dest: cities ? cities.join('+') : (b && b.destination && b.destination.value) || '', from: (b && b.origin && b.origin.value) || '' };
}

/**
 * A version's label and its line, from its brief against the trip's first one (code-built, never the AI's words):
 * dates → { label: 'Sep 28 – Oct 5', sub: '3 days earlier' }; a place → { label: 'Barcelona', sub: 'Same dates' | 'Oct 1 – 8' }.
 */
export function versionLabel(base, next, places) {
  const a = vrTripOf(base);
  const b = vrTripOf(next);
  const range = b.start && b.end ? fmtDateRange(b.start, b.end) : 'Other dates';
  // UX-2 (Kamal: compare places): a version from another home city.
  if (b.from && a.from && b.from !== a.from && b.dest === a.dest) return { label: `From ${vrCityName(places, b.from)}`, sub: a.start === b.start && a.end === b.end ? 'Same dates' : range };
  if (b.dest && a.dest && b.dest !== a.dest) {
    const name = b.dest.split('+').map((k) => vrCityName(places, k)).join(' + ');
    return { label: name || 'Another place', sub: a.start === b.start && a.end === b.end ? 'Same dates' : range };
  }
  if (!a.start || !b.start) return { label: range, sub: '' };
  const ds = nightsBetween(a.start, b.start);
  const de = nightsBetween(a.end, b.end);
  let sub = 'Same dates';
  const days = (n) => vrPlural(Math.abs(n), 'day');
  if (ds === de && ds !== 0) {
    const w = Math.abs(ds) / 7;
    if (Number.isInteger(w) && w >= 1 && w <= 3) sub = `${w === 1 ? 'The week' : w === 2 ? 'Two weeks' : 'Three weeks'} ${ds > 0 ? 'after' : 'before'}`;
    else sub = `${days(ds)} ${ds > 0 ? 'later' : 'earlier'}`;
  } else if (ds === 0 && de !== 0) sub = `Back ${days(de)} ${de > 0 ? 'later' : 'earlier'}`;
  else if (de === 0 && ds !== 0) sub = `Leave ${days(ds)} ${ds > 0 ? 'later' : 'earlier'}`;
  else if (ds !== 0) sub = vrPlural(b.nights, 'night');
  return { label: range, sub };
}

// ---- One version's plan: the picks on screen where they still fit, else its Recommended ----------------

/** A flight's flight numbers, both ways ("UA 1288+UA 64|UA 65+UA 2131"); '' when the source doesn't list them. */
export function versionFlightKey(f) {
  if (!f || !Array.isArray(f.directions)) return '';
  const k = f.directions.map((d) => (d.segments || []).map((s) => String(s.flight_no || '').replace(/\s+/g, '')).join('+')).join('|');
  return /[A-Z0-9]/i.test(k.replace(/[|+]/g, '')) ? k : '';
}
/** A hotel's key: the source's hotel id when it lists one, else the stay's id. */
export function versionHotelKey(s) {
  if (!s) return '';
  return vrKnown(s.hotel_id) ? `h:${s.hotel_id}` : `id:${s.id}`;
}
const vrFlightsOf = (r) => [...((r && r.flights) || []), ...((r && r.upgrade_flights) || [])];
function vrStaysFor(r, f) {
  if (!r || !f) return [];
  if (typeof r.staysFor === 'function') { try { return r.staysFor(f) || []; } catch { return []; } }
  const k = f.stay_window && f.stay_window.key;
  return (k && r.stays_by_window && r.stays_by_window[k]) || [];
}
const vrPriced = (o) => o && vrFin(o.total);
const vrParty = (b) => ((b && b.travelers && b.travelers.adults) || 1) + (((b && b.travelers && b.travelers.children) || []).length);

/**
 * The plan a version gives when the traveler switches to it: their picks where the same ones are there (the
 * same flight numbers on the new dates, the same hotel), else that version's Recommended (its first plan).
 * picks = { flights: [the flights on screen], stays: [the hotels on screen] } (1 city: one of each).
 * → { flights, stays, total, per, kept: { flight, hotel }, basis } | null when the version has no plan.
 */
export function versionPlan(result, brief, picks, o = {}) {
  const plans = (result && result.plans) || [];
  if (!plans.length) return null;
  const base = plans[0];
  const want = picks || { flights: [], stays: [] };
  // UX-3 (H11): the version on screen is the page's own picks, as the bar prices them (a cabin chosen per flight
  // included: the board and the tile said "$3,873 · Economy" beside a bar at $4,659 with premium economy out).
  if (o.exact) {
    const n = result.multi ? (result.legs || []).length || base.flights.length : 1;
    const m = result.multi ? (result.cities || []).length || base.stays.length : 1;
    const fs = (want.flights || []).filter(vrPriced);
    const ss = (want.stays || []).filter(vrPriced);
    if (fs.length === n && ss.length === m) {
      const total = fs.reduce((t, f) => t + f.total, 0) + ss.reduce((t, s) => t + s.total, 0);
      return { flights: fs, stays: ss, total, per: Math.round(total / vrParty(brief)), kept: { flight: true, hotel: true }, basis: 'Your picks' };
    }
  }
  if (!result.multi) {
    const fk = versionFlightKey((want.flights || [])[0]);
    const hk = versionHotelKey((want.stays || [])[0]);
    const f = (fk && vrFlightsOf(result).find((x) => vrPriced(x) && versionFlightKey(x) === fk)) || null;
    const flight = f || base.flight;
    const pool = vrStaysFor(result, flight);
    const h = hk ? pool.find((x) => vrPriced(x) && versionHotelKey(x) === hk) : null;
    const stay = h || (flight === base.flight ? base.stay : pool.filter(vrPriced).sort((x, y) => x.total - y.total)[0] || base.stay);
    const total = flight.total + stay.total;
    return { flights: [flight], stays: [stay], total, per: Math.round(total / vrParty(brief)), kept: { flight: Boolean(f), hotel: Boolean(h) }, basis: vrBasisText(Boolean(f), Boolean(h), { moved: vrMoved(o.onBrief, brief), stays: 1 }) };
  }
  // 2 cities: each leg's flight by its numbers, each city's hotel by its key within that city's stays.
  const legs = result.legs || [];
  const wantF = want.flights || [];
  const found = legs.map((l, i) => { const k = versionFlightKey(wantF[i]); return (k && (l.flights || []).find((x) => vrPriced(x) && versionFlightKey(x) === k)) || null; });
  const allF = found.every(Boolean) && found.length === base.flights.length;
  const flights = allF ? found : base.flights;
  const wantS = want.stays || [];
  const stays = (result.cities || []).map((c, i) => {
    const k = versionHotelKey(wantS[i]);
    const rec = base.stays[i];
    const pool = (c.stays || []).filter((s) => vrPriced(s) && rec && s.check_in_date === rec.check_in_date && s.check_out_date === rec.check_out_date);
    return (!allF && k && pool.find((s) => versionHotelKey(s) === k)) || (allF && k && (c.stays || []).find((s) => vrPriced(s) && versionHotelKey(s) === k)) || rec;
  });
  const keptH = stays.length > 0 && stays.every((s, i) => wantS[i] && versionHotelKey(s) === versionHotelKey(wantS[i]));
  const total = flights.reduce((t, f) => t + f.total, 0) + stays.reduce((t, s) => t + s.total, 0);
  return { flights, stays, total, per: Math.round(total / vrParty(brief)), kept: { flight: allF, hotel: keptH }, basis: vrBasisText(allF, keptH, { moved: vrMoved(o.onBrief, brief), stays: stays.length }) };
}
/** UX-3 (H11): do a version's dates differ from the trip on screen's (unknown: assume they do, as a dates version). */
const vrMoved = (a, b) => { if (!a || !a.dates || !b || !b.dates) return true; return a.dates.start !== b.dates.start || a.dates.end !== b.dates.end; };
function vrBasisText(f, h, o = {}) {
  const hotel = (o.stays || 1) > 1 ? 'hotels' : 'hotel';
  // UX-3 (H11): "new dates" only when the dates moved (a Business version on the same dates said "Same picks, new dates").
  if (f && h) return o.moved === false ? `Same flights and ${hotel}` : 'Same picks, new dates'; // UX-2 (L10)
  if (h) return `Your ${hotel} · new flights`;
  if (f) return `Your flights · new ${hotel}`;
  return 'Recommended';
}

// ---- UX-3 (H11): the cabin each flight flies in, in the board's and the tile's words ----------------------
const VR_CABIN = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };
const VR_CABIN_RANK = { economy: 0, premium_economy: 1, business: 2, first: 3 };
const vrBaseCabin = (b) => (b && b.cabin && b.cabin.value) || 'economy';
/** The cabin each flight of a plan flies in (a flight that doesn't say is in the trip's own cabin). */
export function planCabins(plan, brief) {
  // CABIN-3: a fare the source states in another cabin (economy, when the asked cabin came back short) is said as it is.
  return ((plan && plan.flights) || []).map((f) => (f && typeof f.cabin === 'string' && VR_CABIN[f.cabin] ? f.cabin : f && typeof f.provider_cabin === 'string' && VR_CABIN[f.provider_cabin] ? f.provider_cabin : vrBaseCabin(brief)));
}
/** Each flight of a plan by its route ("Seattle → Lisbon"); 1 city: [''] (one round trip). */
function vrLegNames(brief, places, n) {
  const cities = Array.isArray(brief && brief.cities) && brief.cities.length > 1 ? brief.cities.map((c) => vrCityName(places, c.value)) : null;
  if (!cities || n < 2) return Array(n).fill('');
  const home = vrCityName(places, brief.origin && brief.origin.value) || 'home';
  const stops = n === cities.length + 1 ? [home, ...cities, home] : null;
  if (stops) return stops.slice(0, -1).map((a, i) => `${a} → ${stops[i + 1]}`);
  // A train between (2 flights): out to the first city, home from the last.
  return [`${home} → ${cities[0]}`, ...Array(Math.max(0, n - 2)).fill(''), `${cities[cities.length - 1]} → ${home}`];
}
/**
 * A plan's cabins in words (code-made). One cabin: { word: 'Economy', mixed: false }. Mixed: the best cabin and how many
 * flights fly it, and which flights are in which cabin: { word: 'Business on 2 of 3 flights', detail: 'Business: Seattle →
 * Lisbon, Porto → Seattle · Economy: Lisbon → Porto', on: 'On 2 of 3 flights' }. null without flights.
 */
export function cabinWords(plan, brief, places) {
  const cabins = planCabins(plan, brief);
  const n = cabins.length;
  if (!n) return null;
  const kinds = [...new Set(cabins)].sort((a, b) => VR_CABIN_RANK[b] - VR_CABIN_RANK[a]);
  if (kinds.length === 1) return { key: kinds[0], word: VR_CABIN[kinds[0]], detail: '', on: n > 1 ? 'On every flight' : '', mixed: false, cabins };
  const top = kinds[0];
  const k = cabins.filter((c) => c === top).length;
  const names = vrLegNames(brief, places, n);
  const detail = names.every(Boolean) ? kinds.map((c) => `${VR_CABIN[c]}: ${names.filter((_, i) => cabins[i] === c).join(', ')}`).join(' · ') : '';
  return { key: cabins.join('|'), word: `${VR_CABIN[top]} on ${k} of ${n} flights`, detail, on: `On ${k} of ${n} flights`, mixed: true, cabins };
}

/** What a switch kept, in one status line ("Kept your hotel and flights: Casa Graça, the same United flights"). */
export function keptLine(plan) {
  if (!plan) return '';
  const air = vrAirlineOf(plan.flights);
  const hotel = plan.stays.map((s) => s.name).filter(Boolean).join(' and ');
  if (plan.kept.flight && plan.kept.hotel) return `Kept your hotel and flights: ${hotel}, the same ${air} flights`;
  if (plan.kept.hotel) return `Kept your hotel, ${hotel}; new flights for these dates`;
  if (plan.kept.flight) return `Kept the same ${air} flights; a new hotel for these dates`;
  return 'Our recommended picks for these dates: your earlier ones aren\'t here';
}

// ---- What the tile and the board say ---------------------------------------------------------------

const vrAirlineOf = (flights) => [...new Set((flights || []).map((f) => f && f.airline).filter(Boolean))].join(' + ') || 'the';
const vrStopsOf = (d) => (d && vrFin(d.stops) ? d.stops : Math.max(0, ((d && d.segments) || []).length - 1));
const vrStopsWord = (n) => (n === 0 ? 'nonstop' : vrPlural(n, 'stop'));
const vrViaOf = (d) => { const l = d && (d.layovers || [])[0]; return l ? l.city || l.airport || '' : ''; };
const vrJourneyOf = (f) => (f && Array.isArray(f.directions) ? f.directions.reduce((t, d) => t + (vrFin(d.journey_min) ? d.journey_min : 0), 0) : 0);
const vrStopsTotal = (f) => (f && Array.isArray(f.directions) ? f.directions.reduce((t, d) => t + vrStopsOf(d), 0) : 0);
const vrRatingOf = (s) => (s && s.review && vrFin(s.review.score10) ? s.review.score10 : null);
const vrWalkOf = (s) => (s && vrFin(s.walk_min) ? s.walk_min : s && vrFin(s.minutes_to_anchor) ? s.minutes_to_anchor : null);
const vrSameFlights = (a, b) => a.length === b.length && a.every((f, i) => versionFlightKey(f) && versionFlightKey(f) === versionFlightKey(b[i]));
const vrSameHotels = (a, b) => a.length === b.length && a.every((s, i) => versionHotelKey(s) === versionHotelKey(b[i]));

/**
 * The tile's one line of what differs from the version on screen (code-built). UX-3 (H11): from what really differs:
 * the cabin of each flight (a flight's numbers are the same in every cabin), the dates, the hotels.
 * o: { brief, onBrief, places, cabin } (cabin: a cabin version, the trip on screen in that cabin).
 */
export function diffLine(plan, onPlan, o = {}) {
  if (!plan) return '';
  if (!onPlan) return '';
  const cw = cabinWords(plan, o.brief, o.places);
  const ow = cabinWords(onPlan, o.onBrief || o.brief, o.places);
  const hotel = plan.stays.length > 1 ? 'hotels' : 'hotel';
  // A cabin version: which flights fly in it (the label names the cabin), never "same flights".
  if (o.cabin && cw) return vrCabinLine(cw, o.brief, o.places);
  const sf = vrSameFlights(plan.flights, onPlan.flights);
  const sh = vrSameHotels(plan.stays, onPlan.stays);
  if (cw && ow && cw.key !== ow.key) return `${cw.mixed ? cw.word : `All ${cw.word.toLowerCase()}`} · ${sh ? 'same' : 'new'} ${hotel}`;
  if (sf && sh) return `Same flights and ${hotel}`; // the tile's label says the dates
  const d = plan.flights[0] && plan.flights[0].directions && plan.flights[0].directions[0];
  const via = vrViaOf(d);
  const air = vrAirlineOf(plan.flights);
  const fl = vrStopsOf(d) === 0 ? `${air} nonstop` : via ? `${air} via ${via}` : air;
  if (sf) return `Same flights · new ${hotel}`;
  if (sh) return fl;
  return `${air} · new ${hotel}`;
}
/** A cabin version's one line: 1 city "Both ways"; every flight "Every flight"; mixed: one upgraded end flight "On the flight out" / "On the flight home", else the flights in another cabin ("Lisbon → Porto in economy"). */
function vrCabinLine(cw, brief, places) {
  if (!cw.mixed) return cw.cabins.length > 1 ? 'Every flight' : 'Both ways';
  const names = vrLegNames(brief, places, cw.cabins.length);
  const top = cw.cabins.reduce((a, c) => (VR_CABIN_RANK[c] > VR_CABIN_RANK[a] ? c : a), cw.cabins[0]);
  // G10 (review 5): name the flights that fly the tile's cabin ("On the flight out"); the economy legs first read backwards.
  const ups = cw.cabins.map((c, i) => (c === top ? i : -1)).filter((i) => i >= 0);
  const n = cw.cabins.length;
  if (ups.length === 1 && ups[0] === 0) return 'On the flight out';
  if (ups.length === 1 && ups[0] === n - 1) return 'On the flight home';
  const rest = [...new Set(cw.cabins.filter((c) => c !== top))];
  const others = names.filter((_, i) => cw.cabins[i] !== top);
  return rest.length === 1 && others.every(Boolean) ? `${others.join(', ')} in ${VR_CABIN[rest[0]].toLowerCase()}` : cw.on;
}
/** UX-3 (H11): the board's third line in a column head: what the column is against the picks on screen. */
function vrColBasis(c, onCol, places) {
  if (c.on) return 'Your picks';
  if (!c.plan) return '';
  const cw = cabinWords(c.plan, c.brief, places);
  if (c.cabin && cw) return cw.mixed ? cw.word : `${cw.word}${cw.cabins.length > 1 ? ' on every flight' : ' both ways'}`;
  const ow = onCol && onCol.plan ? cabinWords(onCol.plan, onCol.brief, places) : null;
  const cab = cw && ow && cw.key !== ow.key ? ` · ${cw.mixed ? cw.word.toLowerCase() : `all ${cw.word.toLowerCase()}`}` : '';
  return `${c.plan.basis}${cab}`;
}

/** One direction of a flight in the board's words: main "Air Canada · 1 stop", sub "via Vancouver · 14 h 05 m · leaves 10:15 am". */
function vrDirectionCell(f, i) {
  const d = f && f.directions && f.directions[i];
  if (!d) return { main: 'Not listed', sub: '', key: '' };
  const n = vrStopsOf(d);
  const via = vrViaOf(d);
  const time = typeof d.dep === 'string' && d.dep.length > 10 ? d.dep.slice(11, 16) : '';
  const clock = time ? (() => { let [h, m] = time.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 === 0 ? 12 : h % 12; return `${h}:${String(m).padStart(2, '0')} ${ap}`; })() : '';
  const sub = [n && via ? `via ${via}` : '', vrFin(d.journey_min) ? fmtDuration(d.journey_min) : '', clock ? `leaves ${clock}` : ''].filter(Boolean).join(' · ');
  return { main: `${f.airline || 'Flight'} · ${vrStopsWord(n)}`, sub, key: `${versionFlightKey(f)}|${i}` };
}

function vrCancelText(stays, names = []) {
  const one = (s) => {
    const c = s && s.cancellation;
    if (c && c.free === true) return c.deadline ? `Free until ${fmtShortDate(c.deadline)}` : 'Free cancellation';
    if (c && c.free === false) return 'Non-refundable';
    return 'Not listed';
  };
  // UX-2 (L10, Kamal: compare places): on 2 cities each hotel's terms say whose they are.
  if ((stays || []).length > 1) return stays.map((x, i) => `${names[i] ? `${names[i]}: ` : ''}${one(x).replace(/^Free/, names[i] ? 'free' : 'Free').replace(/^Non/, names[i] ? 'non' : 'Non').replace(/^Not listed/, names[i] ? 'not listed' : 'Not listed')}`).join(' · ');
  return [...new Set((stays || []).map(one))].join(' · ');
}
/** The cities of a version's brief, by name, in visiting order (1 city: its one destination). */
const vrCityNames = (b, places) => (Array.isArray(b && b.cities) && b.cities.length > 1 ? b.cities.map((c) => vrCityName(places, c.value)) : [vrCityName(places, b && b.destination && b.destination.value)]);

/**
 * The side-by-side board (Frame 1 of the mock): one column per version (≤ 4), aligned rows, each cell's value,
 * whether it is the same as on screen (grey), the change against the version on screen, and the best in each
 * row (a quiet mark, only when one column is best). Rows the same in every column fold into "Same in all".
 * cols: [{ id, label, sub, on, state, plan, brief, checkedAt }]; o: { places, now, order: [row keys] }.
 */
export function boardModel(cols, o = {}) {
  const now = vrFin(o.now) ? o.now : Date.now();
  const on = cols.find((c) => c.on) || cols[0];
  const onPlan = on && on.plan;
  const live = cols.filter((c) => c.plan);
  const rows = {};
  // A version with no plan (searching, no plans fit, couldn't search) says so once, in its total; its other cells stay empty.
  const cell = (c, f, say = false) => (c.plan ? f(c) : { main: say ? (c.state === 'searching' ? VERSION_COPY.searching : c.state === 'empty' ? VERSION_COPY.noPlans : c.state === 'failed' ? VERSION_COPY.failed : '') : '—', sub: say && c.state === 'failed' ? VERSION_COPY.failedSub : '', key: `none:${c.id}`, none: true });
  rows.total = cols.map((c) => cell(c, (x) => ({ main: fmtMoney(x.plan.total), sub: `${fmtMoney(x.plan.per)} each`, key: String(Math.round(x.plan.total)), d: x.on || !onPlan ? '' : deltaText(x.plan.total - onPlan.total), up: Boolean(onPlan && x.plan.total > onPlan.total), n: x.plan.total }), true));
  // UX-2 (H8, decision #100): the dates you fly, and the nights at the hotel as the summary says them ("6 nights in
  // Lisbon · land Sat Oct 2"; 2 cities: each city's), never the 7 of the days away (the board said 7 under a 6).
  rows.dates = cols.map((c) => { const t = vrTripOf(c.brief); const n = vrHotelNights(c, o.places); return { main: t.start ? `${fmtDay(t.start)} → ${fmtDay(t.end)}` : 'Not set', sub: n ? n.text : `${vrPlural(t.nights, 'night')} away`, key: `${t.start}|${t.end}|${n ? n.text : ''}` }; });
  if (cols.some((c) => c.brief && on.brief && (vrTripOf(c.brief).dest !== vrTripOf(on.brief).dest || vrTripOf(c.brief).from !== vrTripOf(on.brief).from))) {
    rows.place = cols.map((c) => { const t = vrTripOf(c.brief); const name = t.dest.split('+').map((k) => vrCityName(o.places, k)).join(' + '); return { main: name || 'Not set', sub: t.from ? `from ${vrCityName(o.places, t.from)}` : '', key: `${t.dest}|${t.from}` }; });
  }
  // CABIN-2, UX-3 (H11): the cabin of each column from its own flights ("Business on 2 of 3 flights", and which flights
  // are in which cabin), the picks on screen included. The same in every column folds into "Same in all".
  // A version with no plan yet (searching, none fit) still has its cabin: the one it searches in.
  rows.cabin = cols.map((c) => { const w = c.plan ? cabinWords(c.plan, c.brief, o.places) : null; if (w) return { main: w.word, sub: w.detail, key: w.key }; const k = c.cabin || vrBaseCabin(c.brief); return { main: VR_CABIN[k] || vrCabinWord(c.brief), sub: '', key: k }; });
  const multi = cols.some((c) => c.plan && c.plan.flights.length > 1);
  const cabOf = (x, i) => planCabins(x.plan, x.brief)[i];
  rows.flight_out = cols.map((c) => cell(c, (x) => ({ ...vrDirectionCell(x.plan.flights[0], 0), n: vrJourneyOf(x.plan.flights[0]), stops: vrStopsTotal(x.plan.flights[0]), cab: cabOf(x, 0) })));
  rows.flight_back = cols.map((c) => cell(c, (x) => { const k = x.plan.flights.length - 1; const last = x.plan.flights[k]; return { ...vrDirectionCell(last, multi ? 0 : 1), n: vrJourneyOf(last), stops: vrStopsTotal(last), cab: cabOf(x, k) }; }));
  // A flight row whose columns fly in different cabins names each one's cabin (the same flight numbers, another price).
  for (const k of ['flight_out', 'flight_back']) {
    const cabs = new Set(rows[k].filter((x) => !x.none).map((x) => x.cab));
    if (cabs.size > 1) for (const x of rows[k]) if (!x.none) { x.main = `${x.main} · ${VR_CABIN[x.cab] || x.cab}`; x.key = `${x.key}|${x.cab}`; }
  }
  rows.hotel = cols.map((c) => cell(c, (x) => {
    const s = x.plan.stays;
    const r = vrRatingOf(s[0]);
    const w = vrWalkOf(s[0]);
    const stars = s[0] && vrFin(s[0].stars) ? `${s[0].stars}★` : '';
    const names = vrCityNames(c.brief, o.places);
    return { main: s.length > 1 ? s.map((y, i) => `${names[i] ? `${names[i]}: ` : ''}${y.name}`).join(' · ') : [s[0] ? s[0].name : '', stars, r !== null ? String(r) : ''].filter(Boolean).join(' · '), sub: s.length === 1 && w !== null ? `${w} min to ${(c.brief && c.brief.anchor && c.brief.anchor.value) || 'the centre'}` : '', key: s.map(versionHotelKey).join('|'), rating: r, walk: w };
  }));
  rows.split = cols.map((c) => cell(c, (x) => { const fl = x.plan.flights.reduce((t, f) => t + f.total, 0); const st = x.plan.stays.reduce((t, s) => t + s.total, 0); return { main: `Flights ${fmtMoney(fl)} · ${x.plan.stays.length > 1 ? 'Hotels' : 'Hotel'} ${fmtMoney(st)}`, sub: '', key: `${Math.round(fl)}|${Math.round(st)}` }; })); // UX-2 (L10): each part named
  rows.cancel = cols.map((c) => cell(c, (x) => { const t = vrCancelText(x.plan.stays, vrCityNames(c.brief, o.places)); return { main: t, sub: '', key: t }; }));
  rows.checked = cols.map((c) => { const t = Date.parse(c.checkedAt || ''); const m = vrFin(t) ? Math.max(0, (now - t) / 60000) : NaN; const v = vrFin(m) ? (m < 1 ? 'Just now' : `${fmtAge(m)} ago`) : ''; return { main: v, sub: '', key: v || `none:${c.id}`, none: !v }; });

  // Same as on screen: grey (the on-screen column itself is ink). The same value in every column: "Same in all".
  const onIdx = cols.indexOf(on);
  for (const k of Object.keys(rows)) for (const [i, x] of rows[k].entries()) x.same = i !== onIdx && !x.none && !rows[k][onIdx].none && x.key === rows[k][onIdx].key;
  // The best in each row (code's own ranking), only when exactly one column is best and they differ.
  const mark = (k, words, val, better) => {
    const xs = rows[k].map((x, i) => ({ i, v: cols[i].plan ? val(x) : null })).filter((x) => x.v !== null && vrFin(x.v));
    if (xs.length < 2) return;
    const best = xs.reduce((b, x) => (better(x.v, b.v) ? x : b), xs[0]);
    if (xs.filter((x) => x.v === best.v).length > 1) return;
    rows[k][best.i].best = [...(rows[k][best.i].best || []), words];
  };
  mark('total', 'Lowest', (x) => x.n, (a, b) => a < b);
  mark('flight_out', 'Shortest', (x) => x.n || null, (a, b) => a < b);
  mark('flight_back', 'Shortest', (x) => x.n || null, (a, b) => a < b);
  mark('hotel', 'Top rated', (x) => x.rating, (a, b) => a > b);
  mark('hotel', 'Closest', (x) => x.walk, (a, b) => a < b);

  // The order: the AI's for this traveler (vrKnown keys only), then the rest in the default order.
  const keys = Object.keys(rows);
  const order = [...new Set([...(Array.isArray(o.order) ? o.order : []).filter((k) => keys.includes(k)), ...['total', 'place', 'cabin', 'dates', ...VERSION_ROWS].filter((k) => keys.includes(k))])];
  const shown = [];
  const sameIn = [];
  let cabinSame = '';
  for (const k of order) {
    const cells = rows[k];
    const allSame = (k === 'cabin' || live.length === cols.length) && cols.length > 1 && cells.every((x) => !x.none && x.key === cells[0].key);
    if (allSame && k === 'cabin') cabinSame = cells[0].sub ? `${cells[0].main} (${cells[0].sub})` : cells[0].main; // said beside the party, as before
    else if (allSame && k !== 'total') sameIn.push(`${VERSION_ROW_NAMES[k] || { place: 'Place' }[k] || k}: ${cells[0].main}`);
    else shown.push({ key: k, name: k === 'total' ? `Total for ${vrPartyWords(on && on.brief)}` : k === 'place' ? 'Place' : k === 'cabin' ? 'Cabin' : VERSION_ROW_NAMES[k], cells });
  }
  const b = on && on.brief;
  // UX-3 (H11): the cabin is a row like the others (from each column's flights), so "Same in all" never says a cabin
  // the picks don't fly; with no plan on screen yet it is the trip's own.
  const common = b ? [vrPartyWords(b), cabinSame, 'bags estimated', `from ${vrCityName(o.places, b.origin && b.origin.value) || 'home'}`].filter(Boolean) : [];
  return { cols: cols.map((c) => ({ id: c.id, label: c.label, sub: c.on ? VERSION_COPY.onScreen : c.sub, basis: vrColBasis(c, on, o.places), on: Boolean(c.on), state: c.state })), rows: shown, same: [...common, ...sameIn] };
}
/**
 * UX-2 (H8): a version's nights at the hotel for its plan (#100: from the day you land), in the summary's words:
 * 1 city "6 nights in Lisbon · land Sat Oct 2" (the landing only when it is after the day you leave); 2 cities
 * "Lisbon 3 nights · Porto 3 nights". null when the version has no plan yet (it says nights away instead).
 */
function vrHotelNights(c, places) {
  const p = c && c.plan;
  if (!p || !Array.isArray(p.stays) || !p.stays.length) return null;
  const b = c.brief || {};
  const n = (s) => (Number.isInteger(s && s.nights) ? s.nights : s && s.check_in_date && s.check_out_date ? nightsBetween(s.check_in_date, s.check_out_date) : null);
  if (p.stays.length > 1) {
    const cities = Array.isArray(b.cities) ? b.cities.map((x) => vrCityName(places, x.value)) : [];
    if (p.stays.some((s) => n(s) === null)) return null;
    return { nights: p.stays.reduce((t, s) => t + n(s), 0), text: p.stays.map((s, i) => `${cities[i] || s.name} ${vrPlural(n(s), 'night')}`).join(' · ') };
  }
  const k = n(p.stays[0]);
  if (k === null) return null;
  const land = landDate(p.flights && p.flights[0]);
  const out = b.dates && b.dates.start;
  const city = vrCityName(places, b.destination && b.destination.value);
  return { nights: k, text: `${vrPlural(k, 'night')}${city ? ` in ${city}` : ''}${land && out && land > out ? ` · land ${fmtDay(land)}` : ''}` };
}

const vrPartyWords = (b) => {
  const t = (b && b.travelers) || {};
  const kids = (t.children || []).length;
  return `${vrPlural(t.adults || 1, 'adult')}${kids ? `, ${vrPlural(kids, 'child').replace('childs', 'children')}` : ''}`;
};
const vrCabinWord = (b) => ({ economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' })[(b && b.cabin && b.cabin.value) || 'economy'] || 'Economy';

/** The tile's figures: total, change against the version on screen, the line of what differs. */
export function tileModel(v, onPlan, o = {}) {
  if (v.state === 'proposed') return { label: v.label, sub: v.sub, main: '', line: '' };
  if (v.state === 'searching') return { label: v.label, sub: v.sub, main: v.stage || VERSION_COPY.searching, busy: true };
  if (v.state === 'empty') return { label: v.label, sub: v.sub, main: VERSION_COPY.noPlans, line: VERSION_COPY.noPlansSub, quiet: true };
  if (v.state === 'failed') return { label: v.label, sub: v.sub, main: VERSION_COPY.failed, line: VERSION_COPY.failedSub, quiet: true };
  const p = v.plan;
  if (!p) return { label: v.label, sub: v.sub, main: vrFin(v.total) ? fmtMoney(v.total) : '', line: v.on ? VERSION_COPY.onScreen : '' };
  const cw = cabinWords(p, v.brief, o.places);
  return { label: v.label, sub: v.sub, main: fmtMoney(p.total), d: v.on || !onPlan ? '' : deltaText(p.total - onPlan.total), up: Boolean(onPlan && !v.on && p.total > onPlan.total), line: v.on ? VERSION_COPY.onScreen : diffLine(p, onPlan, { brief: v.brief, onBrief: o.onBrief, places: o.places, cabin: v.cabin }), cabins: cw && cw.mixed ? `${cw.word}${cw.detail ? `: ${cw.detail}` : ''}` : cw ? cw.word : '' };
}

/** The versions as the chat's snapshot sees them (figures copied from code, never written by the model). */
export function versionsDigest(list, onId, o = {}) {
  const on = list.find((v) => v.id === onId);
  const onPlan = on && on.plan;
  return list.map((v) => {
    const t = vrTripOf(v.brief);
    const p = v.plan;
    const out = { id: v.id, label: v.label, sub: v.sub, state: v.state, on_screen: v.id === onId };
    if (v.cabin) out.cabin = v.cabin; // CABIN-2: the trip in another cabin (same dates and hotels)
    // UX-2 (H7, H8): the nights the chat says are the hotel nights the board and the summary show (#100).
    const hn = vrHotelNights({ plan: p, brief: v.brief }, o.places);
    if (t.start) Object.assign(out, { dates: `${t.start} to ${t.end}` }, hn ? { nights: hn.nights } : {});
    if (t.dest) out.place = t.dest.split('+').map((k) => vrCityName(o.places, k)).join(' + ');
    if (p) {
      Object.assign(out, { total: Math.round(p.total), total_per_person: p.per, basis: vrColBasis({ ...v, on: v.id === onId, plan: p }, on && { ...on, plan: onPlan }, o.places) });
      if (onPlan && v.id !== onId) out.delta_vs_on_screen = Math.round(p.total - onPlan.total);
      const d0 = p.flights[0] && p.flights[0].directions && p.flights[0].directions[0];
      out.flights = `${vrAirlineOf(p.flights)}, ${vrStopsWord(vrStopsOf(d0))}${vrViaOf(d0) && vrStopsOf(d0) ? ` via ${vrViaOf(d0)}` : ''}`;
      out.hotel = p.stays.map((s) => s.name).join(' + ');
      // UX-3 (H11): the cabin each flight flies in, as the board says it.
      const cw = cabinWords(p, v.brief, o.places);
      if (cw) out.cabins = cw.mixed && cw.detail ? cw.detail : cw.word;
      if (onPlan && v.id !== onId) out.differs = diffLine(p, onPlan, { brief: v.brief, onBrief: on && on.brief, places: o.places, cabin: v.cabin });
    }
    return out;
  });
}

/**
 * UX-2 follow-up: a search with no plan because a provider failed (the server's result.search_failed), in plain words
 * ("Ignav didn't respond", "the hotels didn't load from LiteAPI"); '' for a real empty result ("No plans fit").
 */
export function searchFailedOf(result) {
  const f = result && result.search_failed;
  if (!f || (Array.isArray(result.plans) && result.plans.length)) return '';
  const src = typeof f.source === 'string' && f.source ? f.source : f.what === 'stays' ? 'the hotel source' : 'the flight source';
  return f.what === 'stays' ? `the hotels didn't load from ${src}` : `${src} didn't respond`;
}

/** "2 new searches · 96 left today" (the older line; the proposal now says versionsAsk). */
export function searchesLine(n, left) {
  return `${vrPlural(n, 'new search').replace('searchs', 'searches')}${vrFin(left) ? ` · ${left} left today` : ''}`;
}

/** UX-2 (M10): today's searches are only said when few are left (a count of 30 reads like a quota or a bill). */
export const VERSIONS_FEW_LEFT = 5;

/** "Sep 28 – Oct 5", "Sep 28 – Oct 5 and Oct 8 – 15", "A, B and C". */
const vrAnd = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * UX-2 (M10): the code-made question under a versions proposal: what a yes adds, beside the trip (never "search
 * again", which reads like replacing it), and what it runs. labels: each version's label ("Sep 28 – Oct 5", or a
 * place); left: the searches still possible today after these. "Add Sep 28 – Oct 5 to compare? This runs one more
 * search." · "Add Sep 28 – Oct 5 and Oct 8 – 15 to compare? This runs 2 more searches (3 left today after that)."
 */
export function versionsAsk(labels, left) {
  const n = labels.length;
  const few = vrFin(left) && left <= VERSIONS_FEW_LEFT ? ` (${left} left today after ${n === 1 ? 'it' : 'that'})` : '';
  return `Add ${vrAnd(labels)} to compare? This runs ${n === 1 ? 'one more search' : `${n} more searches`}${few}.`;
}
