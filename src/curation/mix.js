// ============================================================================
// MIX AND MATCH (decision #72, Kamal round 7): "start by a few flight options,
// then a few hotel options … maybe I want to mix a flight with a hotel."
//
//   mixOneCity(result, ctx)          → { flights, hotels, suggestions, pick }
//   mixTwoCity(result, brief, dates) → { legs: [{ flights }], cities: [{ hotels }], suggestions, pick }
//   hotelPrice(...)                  → the hotel priced for the chosen flight's dates, or why not
//   cabinFlightList / cabinButton    → decision #73: the cabin choice above the flight cards
//
// Plain code from offers already found: no call, no model. The suggested plans
// (Lowest price, More comfort …) come first, in their order (the AI layout's
// choice when there is one); then offers that pass every check. A hotel's price
// depends on the stay window, which the flight's landing day sets: a flight that
// moves the window re-prices each hotel from the windows already fetched, and a
// hotel with no price for those dates says so (it is never guessed).
// ============================================================================

import { known, fmtMoney, fmtDuration, fmtTime, fmtDay, fmtDateRange, localDate, fmtAge } from './time.js';
import { priceLabel, ageMin, SAMPLE_LABEL } from './labels.js';
import { offerAirline, directionAirline, classCell, cancellationText, stayDistanceText, stayExtras, priceBadge, bathroomNote, sleepsNote } from './present.js';
import { hasScore, pickableStays } from './checks.js';
import { missCaveat, isNearMiss } from './options.js';
import { dayPlus } from './present.js';
import { kindsText, inSpread } from './style.js';
import { flightCabinLabel } from './cabin-label.js';
import { alsoSoldText } from './codeshare.js';

export const MIXED_AIRLINES_SHORT = 'Mixed airlines: may be separate tickets';

export const MIX_FLIGHTS = 5; // per trip (1 city) or per leg (2 cities)
export const MIX_HOTELS = 6; // per city

/** Decision #72: a plain Google Maps search link for a hotel (no API, no key). */
export function mapsUrl(name, place) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, place].filter(Boolean).join(', '))}`;
}

const mixPasses = (o) => (o.failures || []).length === 0;
const mixByTotal = (a, b) => a.total - b.total;
const mixScoreOf = (s) => (s.review && Number.isFinite(s.review.score10) ? s.review.score10 : -1);

/** Push unique offers (by id) up to `max`. */
function mixUniq(list, max) {
  const out = [];
  for (const o of list) if (o && !out.some((x) => x.id === o.id) && out.length < max) out.push(o);
  return out;
}

/** A varied hotel list: the suggested stays first, then the cheapest, the best rated and the closest in turn. */
export function variedHotels(first, pool, max = MIX_HOTELS) {
  const rest = pickableStays(pool.filter(mixPasses)); // STAY-1: the well-rated ones while any
  const lists = [[...rest].sort(mixByTotal), [...rest].sort((a, b) => mixScoreOf(b) - mixScoreOf(a) || mixByTotal(a, b)), [...rest].sort((a, b) => a.minutes_to_anchor - b.minutes_to_anchor || mixByTotal(a, b))];
  const order = [...first];
  for (let i = 0; i < rest.length; i++) for (const l of lists) if (l[i]) order.push(l[i]);
  return mixUniq(order, max);
}

/** Kamal round 9: each connection with its wait, "JFK (2 h 10 m layover)" / "JFK (1 h 5 m), LHR (3 h)". */
export function layoverText(layovers) {
  const ok = layovers.filter((l) => l && l.airport);
  if (ok.length === 1) return `${ok[0].airport}${Number.isFinite(ok[0].minutes) ? ` · ${fmtDuration(ok[0].minutes)} layover` : ''}`;
  return ok.map((l) => `${l.airport}${Number.isFinite(l.minutes) ? ` (${fmtDuration(l.minutes)})` : ''}`).join(', ');
}

/**
 * Kamal round 11: the shape of one direction for the visual line: flying parts and waiting
 * parts as shares of the whole journey (by the segments' own durations), each wait with its
 * airport and length. Without segment times the stops are spaced evenly.
 * [{ kind: 'fly', pct } | { kind: 'wait', pct, code, wait }]
 */
export function flightTrack(d) {
  const segs = d.segments || [];
  const lays = d.layovers || [];
  const total = Number.isFinite(d.journey_min) && d.journey_min > 0 ? d.journey_min : null;
  const timed = total && segs.length === lays.length + 1 && segs.every((x) => Number.isFinite(x.duration_min)) && lays.every((l) => Number.isFinite(l.minutes));
  const parts = [];
  if (!lays.length || !timed) {
    const n = Math.max(d.stops || 0, lays.length);
    for (let i = 0; i <= n; i++) {
      parts.push({ kind: 'fly', pct: 100 / (n + 1) });
      if (i < n) { const l = lays[i] || {}; parts.push({ kind: 'wait', pct: 0, code: l.airport || '', wait: Number.isFinite(l.minutes) ? fmtDuration(l.minutes) : '' }); }
    }
    return parts;
  }
  segs.forEach((x, i) => {
    parts.push({ kind: 'fly', pct: (x.duration_min / total) * 100 });
    if (i < lays.length) parts.push({ kind: 'wait', pct: (lays[i].minutes / total) * 100, code: lays[i].airport, wait: fmtDuration(lays[i].minutes) });
  });
  return parts;
}

// ---- Kamal: "ask if user wants the price of the fare with seat selection" -------------------
// Only facts from the fare data: a fare that says it includes seat choice gets a badge, a fare that
// says it doesn't gets a calm caveat. No guessed seat price is ever added. When no flight carries seat
// data (Ignav today), the flight step says once that the airline sets seat fees.
export const SEAT_INCLUDED_TEXT = 'Includes seat choice';
export const SEAT_NOT_INCLUDED_TEXT = 'Seat choice not included (Basic fare); the airline charges for it';
export const SEAT_FEES_TEXT = 'Pick a fare that includes seat selection: Basic fares often don\'t allow it, and seat fees are set by the airline.'; // Kamal round 11
const wantsSeats = (brief) => Boolean(brief && brief.prefs && brief.prefs.seats && brief.prefs.seats.value === 'choose');

/** One flight's seat line for a traveler who wants seat choice: { kind: 'included' | 'caveat', text } or null. */
export function seatLine(f, brief) {
  if (!wantsSeats(brief) || !f) return null;
  if (f.seat_choice === 'included') return { kind: 'included', text: f.fare_brand ? `${SEAT_INCLUDED_TEXT} · ${f.fare_brand}` : SEAT_INCLUDED_TEXT };
  if (f.seat_choice === 'not_included') return { kind: 'caveat', text: SEAT_NOT_INCLUDED_TEXT };
  return null;
}

/** The flight step's one note when the traveler wants seat choice and no flight says anything about seats. */
export function seatStepNote(flights, brief) {
  if (!wantsSeats(brief)) return null;
  return (flights || []).some((f) => f && (f.seat_choice === 'included' || f.seat_choice === 'not_included')) ? null : SEAT_FEES_TEXT;
}

/** Decision #86: the quiet line on a flight that a re-check by its id brought back (lib/flight-recheck.ts). */
export const RECHECKED_TEXT = "Re-checked: offered in your last search; the search didn't list it this time.";

const apCity = (ctx, code) => {
  const a = ctx && ctx.airports && code ? ctx.airports[code] : null;
  return a && typeof a.city === 'string' && a.city !== code ? a.city : '';
};

/** One flight as a card: airline, stops, out and back times, journey, fare for the party, price tag, caveats. */
export function flightCard(f, ctx) {
  const dirs = f.directions.map((d, i) => ({
    label: f.directions.length > 1 ? (i === 0 ? 'Out' : 'Back') : '',
    airline: directionAirline(d),
    times: `${fmtTime(d.dep)} → ${fmtTime(d.arr)}`,
    dep: fmtTime(d.dep),
    arr: fmtTime(d.arr),
    arrPlus: dayPlus(localDate(d.dep), localDate(d.arr)),
    day: fmtDay(localDate(d.dep)),
    arrDay: localDate(d.arr) !== localDate(d.dep) ? fmtDay(localDate(d.arr)) : '',
    arrDate: fmtDay(localDate(d.arr)), // Kamal round 11: each end shows its own date under its time
    route: `${d.from} → ${d.to}`,
    stops: d.stops === 0 ? 'nonstop' : `${d.stops} stop${d.stops === 1 ? '' : 's'}${d.layovers.length ? ` via ${layoverText(d.layovers)}` : ''}`,
    journey: fmtDuration(d.journey_min),
    from: d.from,
    to: d.to,
    // Kamal: the city under each airport code ("NCE", then "Nice"), from the airports we know (no call); '' when unknown.
    fromCity: apCity(ctx, d.from),
    toCity: apCity(ctx, d.to),
    track: flightTrack(d),
  }));
  const air = offerAirline(f);
  return {
    id: f.id,
    airline: air.charAt(0).toUpperCase() + air.slice(1),
    // Roadmap Now #1: the same plane sold under other airlines, one card ("also sold as United").
    also: alsoSoldText(f),
    stops: f.stops_max === 0 ? 'Nonstop' : `${f.stops_max} stop${f.stops_max === 1 ? '' : 's'}`,
    dirs,
    total: f.total,
    price: fmtMoney(f.total),
    badge: priceBadge(f, ctx),
    // PRICE-TRUST-2: the card says it under its price (labels.js unconfirmedLine).
    price_unconfirmed: f.price_unconfirmed === true,
    // Cards and rows say it short; the Plan page keeps the full sentence (Kamal round 10).
    caveats: [...new Set((f.failures || []).map((id) => (id === 'F3' && f.f3_mixed_only !== false ? MIXED_AIRLINES_SHORT : missCaveat(id, f, ctx.brief, ctx.config))))],
    seat: seatLine(f, ctx.brief),
    // Kamal round 6: the cabin, one quiet label ("Economy", "Business", the fare brand when the source names one).
    cabin: flightCabinLabel(f, ctx.brief),
    // Decision #86: brought back by a re-check of its id after this search didn't list it.
    recheck: f.rechecked === true ? RECHECKED_TEXT : '',
  };
}

/**
 * Audit 1: a card or row in suggested plans says so once, quietly ("In 2 suggested plans"); the plan
 * names themselves stay on the Suggested chips. → '' when it is in none.
 */
export function inPlansText(labels) {
  const n = (labels || []).length;
  return n ? (n === 1 ? 'In a suggested plan' : `In ${n} suggested plans`) : '';
}

/**
 * Audit 7: one freshness line per section instead of a badge on every card: "Checked 2 h ago"
 * (the oldest price shown), with the providers for a tooltip. Sample data says so.
 * → { text, title }.
 */
export function sectionChecked(offers, ctx) {
  const list = (offers || []).filter((o) => o && Number.isFinite(o.total));
  if (ctx.sample) return { text: SAMPLE_LABEL, title: `Sample prices${list.length ? ` from ${[...new Set(list.map((o) => o.source).filter(Boolean))].join(', ')}` : ''}` };
  if (!list.length) return { text: '', title: '' };
  const labs = list.map((o) => ({ o, l: priceLabel(o, ctx.now, ctx.config), age: ageMin(o, ctx.now) }));
  const timed = labs.filter((x) => Number.isFinite(x.age) && x.l.type !== 'estimate');
  const oldest = timed.length ? Math.max(...timed.map((x) => x.age)) : null;
  const seen = labs.some((x) => x.l.type === 'cached');
  const changed = labs.some((x) => x.l.may_have_changed && x.l.type !== 'estimate');
  const text = oldest === null ? 'Our estimate' : `${seen ? 'Seen' : 'Checked'} ${fmtAge(oldest)} ago${changed ? ' · may have changed' : ''}`;
  const by = [...new Set(labs.map((x) => `${x.o.source}${x.l.type === 'live_quote' ? ' (live)' : x.l.type === 'cached' ? ' (cached)' : ''}`))];
  return { text, title: `Prices from ${by.join(', ')}` };
}

/** Roadmap #9: the district as written, only when it reads as a place name (a street address has numbers). */
export function districtOf(s) {
  const a = known(s.area) ? String(s.area).trim() : '';
  return a && a !== 'Address not listed' && a.length <= 32 && !/\d/.test(a) ? a : '';
}

/**
 * One hotel as a card (its price filled per flight by hotelPrice). notes = the AI layout's area_notes by
 * hotel name; stories = its stories ("Stays with a story": "former royal palace"), by hotel name.
 */
export function hotelCard(s, anchor, place, notes = {}, stories = {}) {
  const x = stayExtras(s);
  const cls = classCell(s);
  return {
    id: s.id,
    name: s.name,
    type: x.type,
    photo: x.photo,
    description: x.description,
    stars: cls.main,
    stars_sub: cls.sub,
    rating: hasScore(s) ? `${s.review.score10.toFixed(1)}/10` : 'No score',
    // STAY-1: an unstated bathroom is said on the card, never a reason to hide the stay.
    bathroom: bathroomNote(s),
    sleeps: sleepsNote(s),
    reviews: s.review && Number.isFinite(s.review.count) ? `${s.review.count.toLocaleString('en-US')} reviews` : '',
    walk: stayDistanceText(s, anchor).replace(/^about /, 'About ').replace(/^in /, 'In '),
    spread: inSpread(s), // RESORT-1: the walk line is the area the AI read, not our estimate of minutes
    // RESORT-1: what the hotel is, only where it was judged for this trip (labelled AI) and only what was judged.
    kinds: Array.isArray(s.stay_kinds) ? (kindsText(s) || {}).text || '' : '',
    // RESORT-2: what a stay let in on a resort trip misses ("Not listed as a resort"), and the ride from the airport (our estimate).
    missed: Array.isArray(s.missed_text) ? s.missed_text : [],
    transfer: inSpread(s) && Number.isFinite(s.airport_transfer_min) ? `About ${s.airport_transfer_min} min by road from the airport` : '',
    cancel: cancellationText(s),
    // Roadmap #20: check-in and check-out times and the meal plan, each only when the source gives it.
    facts: x.facts,
    district: districtOf(s),
    area_note: (notes && notes[s.name]) || '',
    story: (stories && typeof stories[s.name] === 'string' && !/\d/.test(stories[s.name]) && stories[s.name]) || '',
    lat: Number.isFinite(s.lat) ? s.lat : null,
    lng: Number.isFinite(s.lng) ? s.lng : null,
    // The street address (roadmap #5) and the city, else the area and the city.
    maps: mapsUrl(s.name, [known(s.address) ? s.address : known(s.area) ? s.area : '', place].filter(Boolean).join(', ')),
  };
}

/**
 * The hotel priced for `pool` (the passing stays of one window), or
 * { unpriced: reason }: 'not_searched' when that window has no stays at all,
 * 'not_available' when the hotel isn't in it.
 */
export function hotelPrice(hotel, pool, ctx) {
  if (!pool || !pool.length) return { unpriced: 'not_searched' };
  const s = pool.find((o) => o.id === hotel.id) || pool.find((o) => known(o.hotel_id) && o.hotel_id === hotel.hotel_id && o.source === hotel.source);
  if (!s || !mixPasses(s)) return { unpriced: 'not_available' };
  return { offer: s, total: s.total, price: fmtMoney(s.total), nights: s.nights, badge: priceBadge(s, ctx), fees: s.fees_known ? '' : 'excl. possible local fees' };
}

export const UNPRICED_TEXT = {
  not_searched: "We didn't search hotels for these dates.",
  not_available: 'Not available for these dates.',
};

/** Roadmap #19: hotels were priced for these dates, but none passes every check. */
export const NO_HOTEL_PASSES_TEXT = 'None of the hotels priced for these dates passes every check. "See all" lists each one and what it misses.';

/**
 * Roadmap #19: the line above a hotel step. win: "Mar 12 – 16, 4 nights" (or ''); priced: how many
 * stays that window has; multi: the dates come from several flights. With none, it names the next step.
 */
export function hotelWindowLine(win, priced, multi) {
  const by = multi ? 'the dates your flights give' : 'the dates this flight gives';
  if (priced) return win ? `Priced for ${win}, ${by}.` : '';
  return `We didn't search hotels for ${win ? `${win}, ${by}` : 'these dates'}. ${multi ? 'Choose other flights' : 'Choose another flight'}, or check prices again.`;
}

/** The server's Hotel list (#72 item 2) as offers of one window: by its offer id there, else the source's hotel id. */
export function fromServerHotels(list, pool) {
  return list.map((h) => {
    const ids = Object.values(h.windows || {}).map((w) => w.offer_id);
    return pool.find((s) => ids.includes(s.id)) || pool.find((s) => known(s.hotel_id) && s.hotel_id === h.hotel_id) || null;
  }).filter(Boolean);
}

/** 1 city: the flight and hotel options, the suggested pairs and the preselected pair. */
export function mixOneCity(result, ctx, place) {
  const plans = result.plans;
  const base = plans[0];
  const staysFor = typeof ctx.staysFor === 'function' ? ctx.staysFor : () => [];
  // The server's own picks when the run has them (result.flight_choices / result.hotels, #72 item 2); else built here.
  const serverFlights = Array.isArray(result.flight_choices) && result.flight_choices.length
    ? result.flight_choices.map((fc) => (result.flights || []).find((f) => f.id === fc.id) || fc) : null;
  const flights = mixUniq([...plans.map((p) => p.flight), ...(serverFlights || [...(result.flights || [])].filter(mixPasses).sort(mixByTotal))], Math.max(MIX_FLIGHTS, plans.length));
  const pool = staysFor(base.flight) || [];
  const first = plans.map((p) => pool.find((s) => s.id === p.stay.id) || p.stay);
  const serverHotels = Array.isArray(result.hotels) && result.hotels.length ? fromServerHotels(result.hotels, pool) : null;
  const hotels = serverHotels ? mixUniq([...first, ...serverHotels], MIX_HOTELS) : variedHotels(first, pool);
  return {
    flights,
    hotels,
    staysFor,
    suggestions: plans.map((p) => ({ key: p.key, label: p.label, flightId: p.flight.id, stayId: p.stay.id, total: p.total })),
    pick: { flightId: base.flight.id, stayId: base.stay.id },
    anchor: ctx.brief.anchor.value,
    place,
  };
}

/** The stay window a 2-city part needs: city 1 from the out leg's landing day; city 2 from the between leg's (or the change day). */
export function cityWindowFor(i, flights, dates, between) {
  const land = (f) => localDate(f.directions[f.directions.length - 1].arr);
  // Trip model P5: `between` is the trip's chain (briefChain) for any shape: the i-th searched stop's window comes from
  // the flight that lands it, or its fixed check-in day (after a hop by land, or with no flight there).
  if (between && typeof between === 'object' && Array.isArray(between.stays)) {
    const st = between.stays.filter((x) => !x.own)[i];
    return { check_in: st.leg !== null && flights[st.leg] ? land(flights[st.leg]) : st.fixedIn, check_out: st.checkOut };
  }
  if (i === 0) return { check_in: land(flights[0]), check_out: dates.change };
  return { check_in: between ? land(flights[1]) : dates.change, check_out: dates.end };
}

/** 2 cities: flights per leg and hotels per city, from the parts already found. */
export function mixTwoCity(result, dates) {
  const plans = result.plans;
  const base = plans[0];
  const between = dates && dates.chain ? dates.chain : base.flights.length === 3; // P5: the chain, when the page gives it
  const legs = (result.legs || []).map((l, i) => ({
    key: l.key, from: l.from, to: l.to,
    all: l.flights || [], // decision #74: every flight the leg found, for "See all"
    flights: mixUniq([...plans.map((p) => p.flights[i]), ...(Array.isArray(l.flight_choices) && l.flight_choices.length
      ? l.flight_choices.map((fc) => (l.flights || []).find((f) => f.id === fc.id) || fc)
      : [...(l.flights || [])].filter(mixPasses).sort(mixByTotal))], Math.max(MIX_FLIGHTS - 1, plans.length)),
  }));
  const cities = (result.cities || []).map((c, i) => {
    const w = cityWindowFor(i, base.flights, dates, between);
    const pool = (c.stays || []).filter((s) => s.check_in_date === w.check_in && s.check_out_date === w.check_out);
    const first = plans.map((p) => p.stays[i]);
    const server = Array.isArray(c.hotels) && c.hotels.length ? fromServerHotels(c.hotels, pool) : null;
    return { city: c.city, stays: c.stays || [], hotels: server ? mixUniq([...first, ...server], MIX_HOTELS) : variedHotels(first, pool) };
  });
  return {
    legs, cities, between,
    suggestions: plans.map((p) => ({ key: p.key, label: p.label, flightIds: p.flights.map((f) => f.id), stayIds: p.stays.map((s) => s.id), total: p.total })),
    pick: { flightIds: base.flights.map((f) => f.id), stayIds: base.stays.map((s) => s.id) },
  };
}

/** 2 cities: the passing stays of a city for the window the chosen flights give. */
export function cityPool(city, w) {
  return city.stays.filter((s) => mixPasses(s) && s.check_in_date === w.check_in && s.check_out_date === w.check_out);
}

/** "Oct 2 – 8 · 6 nights" for the window a hotel is priced for. */
export function windowText(checkIn, checkOut, nights) {
  return `${fmtDateRange(checkIn, checkOut)} · ${nights} night${nights === 1 ? '' : 's'}`;
}

// ---- Decision #73 (Kamal): the cabin choice above "Choose your flight" -----------------------
// Economy (or the cabin the traveler asked for) comes from the search; the better cabin
// from the upgrade search when it ran (#65); any other cabin from one Ignav call made only
// when the traveler taps it (POST /api/cabin). Prices are the fare for the whole party.

export const CABIN_CHOICES = ['economy', 'premium_economy', 'business'];
export const CABIN_TEXT = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };

/** The search's own cabin (the brief's, Economy when it says nothing). */
export function baseCabin(brief) {
  return (brief && brief.cabin && brief.cabin.value) || 'economy';
}

/** The cabins the control offers: Economy, Premium economy, Business, and the brief's own if it is another (First). */
export function cabinOptions(brief) {
  const base = baseCabin(brief);
  return CABIN_CHOICES.includes(base) ? [...CABIN_CHOICES] : [...CABIN_CHOICES, base];
}

/**
 * A cabin's flights for the cards: those that pass every check, cheapest first; when
 * none does, the near misses (each card says what it misses), with closest: true.
 */
export function cabinFlightList(flights, brief, max = MIX_FLIGHTS) {
  const list = (flights || []).filter(Boolean);
  const pass = list.filter(mixPasses).sort(mixByTotal);
  if (pass.length) return { flights: mixUniq(pass, max), closest: false };
  return { flights: mixUniq(list.filter((f) => isNearMiss(f, brief)).sort(mixByTotal), max), closest: true };
}

/**
 * One cabin button's words. entry: undefined (not loaded) | { status: 'loading' | 'error' }
 * | { status: 'ready', flights }. → { name, sub, text }, e.g. "Premium economy · from $2,940".
 */
export function cabinButton(cabin, entry, o = {}) {
  const name = CABIN_TEXT[cabin] || cabin;
  let sub = 'See price';
  if (entry && entry.status === 'loading') sub = 'Loading…';
  else if (entry && entry.status === 'ready') {
    // UX-3 (M12): "from" is the cheapest flight the cards show: one that passes the trip's checks (live: "from $948"
    // came from a fare that failed them, while the cards started at $982); when none passes, the closest ones shown.
    const all = (entry.flights || []).filter((f) => f && Number.isFinite(f.total));
    const shown = all.some(mixPasses) ? all.filter(mixPasses) : all;
    const totals = shown.map((f) => f.total);
    const party = Number.isInteger(o.party) && o.party > 1 ? ` for ${o.party}` : '';
    // CABIN-2: fares came back but none fits the trip's checks ("None fit"), or none came back at all.
    sub = totals.length ? `from ${fmtMoney(Math.min(...totals))}${party}` : entry.looked > 0 ? 'None fit' : 'None found';
  }
  return { name, sub, text: `${name} · ${sub}` };
}

/** The plain failure line under the control. */
export function cabinErrorText(cabin) {
  return `Couldn't load ${CABIN_TEXT[cabin] || cabin} prices. Try again`;
}
