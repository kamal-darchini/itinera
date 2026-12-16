// Roadmap #15 and #16 on the Plan page: the booking hand-off and the day-by-day
// trip timeline. View models only (plain data, no HTML), like present.js.
//
//   handoffBlocks(plan, ctx)             1 city: one block for the flight, one for the stay
//   multiHandoffBlocks(plan, ctx)        2 cities: one block per flight leg and per stay
//   tripDays(plan, ctx)                  1 city: Day 1 … Day N, the nights between collapsed
//   multiTripDays(plan, ctx)             2 cities: both stays and the day between them
//   planTransfers(plan, ctx)             #24: airport to each hotel, in a straight line
//   beforeYouGo(plan, ctx)               #28: the Before you go checklist
//
// Every line comes from the plan's offers. A field the source didn't give drops its
// line: never "unknown", "undefined" or "missing" (decision #57: facts stay facts).
// No new calls; the leave-home time is the same estimate the summary strip shows.
//
// ctx = { brief, config, airports, places, now, sample, transferNotes }

import { known, fmtMoney, fmtTime, fmtDay, localDate, nightsBetween, addDays } from './time.js';
import { bookLink, priceLabel, cityKeyName } from './labels.js';
import { partySize } from './normalize.js';
import { flightCabinLabel } from './cabin-label.js';
import { cancellationText, askHotelText, offerAirline, directionAirline, priceSource, hotelHint } from './present.js';
import { leaveHomeTime, minusMinutes } from './journey.js';
import { multiParts } from '../trip/present.js';
import { placeTransfer, arrivalOf, groundText } from './airport.js';

export const HANDOFF_PRICE_NOTE = 'Prices may differ there; check the total before paying.';

const hoText = (v) => (known(v) && String(v).trim() && !/^(unknown|undefined|null|missing)$/i.test(String(v).trim()) ? String(v).trim() : '');
const hoClock = (v) => (hoText(v) && /^\d{1,2}:\d\d/.test(hoText(v)) ? fmtTime(hoText(v).slice(0, 5)) : '');
const hoCity = (code, airports) => (airports && airports[code] ? airports[code].city : code);
const hoAirport = (code, airports) => (airports && airports[code] ? `${airports[code].city} (${code})` : code);
const hoNights = (n) => `${n} night${n === 1 ? '' : 's'}`;
/** A city key's name from the place list, else the key said as a name ("lisbon" → "Lisbon"). */
const hoPlaceName = (key, ctx) => (key && ctx && ctx.places && ctx.places.cities && ctx.places.cities[key] ? ctx.places.cities[key].name : cityKeyName(key));
/** Whole days from one "YYYY-MM-DD" to another (0 = same day). */
const hoDaysAfter = (fromDate, toDate) => nightsBetween(fromDate, toDate);

/**
 * The cabin of a flight: its fare brand or the cabin the source states, else its own (#73 cabin flights),
 * else the search's (the brief's, Economy when unsaid). Kamal round 6: the same label as the flight cards.
 */
export function cabinOf(flight, brief) {
  return flightCabinLabel(flight, brief);
}

/** "Live, Ignav, 4 min ago" / "Cached, Aviasales, 3 h ago" / "Estimate, Itinera"; sample data says so. */
function sawLine(offer, ctx) {
  if (ctx.sample) return `Sample data, ${priceSource(offer)}`;
  if (!ctx.config || !ctx.now) return priceSource(offer) ? `From ${priceSource(offer)}` : '';
  return priceLabel(offer, ctx.now, ctx.config).badge;
}

/**
 * What the button says and where it goes (Designer audit): "Book flight on Ignav", "Book stay";
 * a search link: "Find this flight on Aviasales", "Find this stay on StaySite". No link: null
 * (the card says HANDOFF_NO_LINK_TEXT).
 */
export const HANDOFF_NO_LINK_TEXT = 'Booking link not available yet';
export function handoffButton(offer, city = '') {
  const l = bookLink(offer, city);
  if (!l) return null;
  // G1 (review 5): no booking link from the source: "Book with the hotel" (its own site, else a search for it).
  if (l.hotel) return { text: l.text, url: l.url, is_search: l.is_search, hotel: l.hotel };
  const src = hoText(offer.source);
  const what = offer.kind === 'flight' ? 'flight' : 'stay';
  if (l.is_search) return { text: src ? `Find this ${what} on ${src}` : `Find this ${what}`, url: l.url, is_search: true };
  // PRICE-TRUST: a fare the source didn't confirm is checked on the seller's site before anyone pays.
  if (offer.kind === 'flight' && l.unconfirmed) return { text: 'Check the fare and book', url: l.url, is_search: false, unconfirmed: true };
  if (offer.kind === 'flight') return { text: src ? `Book flight on ${src}` : 'Book flight', url: l.url, is_search: false };
  return { text: 'Book stay', url: l.url, is_search: false };
}

/** One direction: "United UA 1288 · TAP TP 200" and "7:05 am Seattle (SEA) → 8:15 am Lisbon (LIS), next day". */
function directionLines(d, label, airports) {
  const nos = d.segments.map((s) => hoText(s.flight_no)).filter(Boolean);
  const airline = directionAirline(d);
  const who = [airline === 'airline not listed' ? '' : airline, nos.join(', ')].filter(Boolean).join(' · ');
  const plus = hoDaysAfter(localDate(d.dep), localDate(d.arr));
  const when = `${fmtTime(d.dep)} ${hoAirport(d.from, airports)} → ${fmtTime(d.arr)} ${hoAirport(d.to, airports)}${plus > 0 ? ` (+${plus}, ${fmtDay(localDate(d.arr))})` : ''}`;
  return [{ label: `${label} · ${fmtDay(localDate(d.dep))}`, text: who || 'Flight', sub: when }];
}

/**
 * A flight's hand-off block: what to pick on the other site.
 * dirLabels: one label per direction ("Outbound", "Return"), or the leg name.
 */
export function flightHandoff(f, ctx, title, dirLabels) {
  const n = partySize(ctx.brief);
  const lines = [];
  f.directions.forEach((d, i) => lines.push(...directionLines(d, dirLabels[i] || `Flight ${i + 1}`, ctx.airports)));
  const cabin = cabinOf(f, ctx.brief);
  if (cabin) lines.push({ label: 'Cabin', text: cabin, sub: '' });
  // Kamal round 11: some fares (Basic) don't allow seat selection; when the traveler wants seats, say what to pick.
  const seatsPref = ctx && ctx.brief && ctx.brief.prefs && ctx.brief.prefs.seats;
  if (seatsPref && seatsPref.value === 'choose') lines.push({ label: 'Seats', text: 'Choose a fare that includes seat selection (not Basic)', sub: 'Seat fees are set by the airline' });
  const bags = f.bags && f.bags.status === 'estimated' && f.bags.total > 0 ? `Includes about ${fmtMoney(f.bags.total)} for bags, paid to the airline` : '';
  const btn = handoffButton(f);
  const look = btn && btn.is_search ? lookForFlight(f) : '';
  return {
    kind: 'flight',
    title,
    lines,
    // PRICE-TRUST: the total is for the whole party; airline sites often show one person's fare, so say both.
    price: { main: `${fmtMoney(f.total)} for ${n}`, subs: [sawLine(f, ctx), n > 1 && Number.isFinite(f.total) ? `About ${fmtMoney(Math.round(f.total / n))} a person` : '', bags].filter(Boolean) },
    note: HANDOFF_PRICE_NOTE,
    button: btn,
    // Review 6 (P3): the status line above already says "Not confirmed by the airline"; no second sentence here.
    hint: look,
  };
}

function lookForFlight(f) {
  const d = f.directions[0];
  const no = hoText(d.segments[0] && d.segments[0].flight_no);
  return no ? `It opens a search for your dates; look for ${no} at ${fmtTime(d.dep)}.` : `It opens a search for your dates; look for the ${fmtTime(d.dep)} departure.`;
}

/** A stay's hand-off block: hotel, room, dates, nights, cancellation, price we saw. */
export function stayHandoff(s, ctx, title, city = '') {
  const lines = [];
  const name = hoText(s.name);
  if (name) lines.push({ label: 'Hotel', text: name, sub: '' });
  const room = hoText(s.room && s.room.type);
  if (room) lines.push({ label: 'Room', text: room, sub: s.room && s.room.rooms > 1 ? `Choose ${s.room.rooms} rooms on the site; the link doesn't set the room count.` : '' });
  // Decision #78: the room's beds from the hotel's details ("Double bed"), else what its rooms have ("Rooms have: …").
  const beds = hoText(s.room && s.room.beds);
  if (beds) lines.push({ label: 'Beds', text: beds, sub: hoText(s.source) ? `As ${s.source} lists it` : '' });
  const inAt = hoClock(s.check_in);
  const outAt = hoClock(s.check_out);
  if (hoText(s.check_in_date)) lines.push({ label: 'Check-in', text: fmtDay(s.check_in_date), sub: inAt ? `From ${inAt}` : '' });
  if (hoText(s.check_out_date)) lines.push({ label: 'Check-out', text: fmtDay(s.check_out_date), sub: outAt ? `By ${outAt}` : '' });
  if (Number.isFinite(s.nights) && s.nights > 0) lines.push({ label: 'Nights', text: hoNights(s.nights), sub: '' });
  // Roadmap #20: the meal plan in the source's words ("Breakfast Included"); none given, no line.
  if (hoText(s.board)) lines.push({ label: 'Meals', text: hoText(s.board), sub: hoText(s.source) ? `As ${s.source} lists it` : '' });
  if (s.cancellation) lines.push({ label: 'Cancellation', text: cancellationText(s), sub: hoText(s.source) ? `As ${s.source} lists it` : '' });
  for (const w of s.unconfirmed || []) lines.push({ label: 'Ask first', text: askHotelText(name || 'the hotel', w), sub: '' });
  const btn = handoffButton(s, city);
  return {
    kind: 'stay',
    title,
    lines,
    price: { main: `${fmtMoney(s.total)} in all${Number.isFinite(s.nights) && s.nights > 0 ? ` · ${hoNights(s.nights)}` : ''}`, subs: [sawLine(s, ctx)].filter(Boolean) },
    note: HANDOFF_PRICE_NOTE,
    button: btn,
    hint: btn && btn.hotel ? `${hotelHint(s, btn)}.` : btn && btn.is_search && name ? `It opens a search for your dates; look for ${name}.` : '',
  };
}

/** 1 city: the flight (round trip, one ticket), then the stay. */
export function handoffBlocks(plan, ctx) {
  const f = plan.flight;
  const labels = f.directions.length === 2 ? ['Outbound', 'Return'] : f.directions.map((_, i) => (i === 0 ? 'Outbound' : `Flight ${i + 1}`));
  const airline = offerAirline(f);
  const fb = flightHandoff(f, ctx, `1 · Flight${airline !== 'airline not listed' && airline !== 'mixed airlines' ? ` · ${airline}` : ''}`, labels);
  // NOAIR-2: Book repeats where the flight lands when it isn't the place asked ("This flight lands in Nice, not Toulon.").
  const arr = ctx.brief && ctx.places ? arrivalOf(ctx.brief, ctx.places, ctx.airports) : null;
  if (arr && f.directions[0] && f.directions[0].to === arr.airport) fb.lines.unshift({ label: 'Lands', text: arr.book, sub: arr.minutes ? `${arr.place} is ${groundText(arr)} away (AI estimate)` : '' });
  return [
    fb,
    stayHandoff(plan.stay, ctx, `2 · Stay${hoText(plan.stay.name) ? ` · ${plan.stay.name}` : ''}`, hoPlaceName(ctx.brief && ctx.brief.destination && ctx.brief.destination.value, ctx)),
  ];
}

/** 2 cities: each flight leg (one-way tickets) in trip order, then each stay. */
export function multiHandoffBlocks(plan, ctx) {
  const { legs, cities } = multiParts(plan, ctx.brief, ctx.places);
  const blocks = [];
  let step = 0;
  for (const l of legs.filter((x) => x.flight)) blocks.push(flightHandoff(l.flight, ctx, `${++step} · ${l.label}`, l.round ? [l.out, l.back] : [l.short]));
  plan.stays.forEach((s, i) => blocks.push(stayHandoff(s, ctx, `${++step} · Stay in ${cities[i].name}`, cities[i].name)));
  return blocks;
}

// ---- #16: day by day ---------------------------------------------------------------------

/**
 * Day = { kind: 'day', n, date, heading, events: [{ time, text, plus }] }
 *     | { kind: 'stay', heading, sub }   (the days between, collapsed)
 * Each event sits on the day it happens: an outbound that lands the next day opens a new
 * day for the arrival and the check-in (Designer audit). `plus` shows once, on the flight
 * home's arrival when it lands after the last day ("+1").
 */
function dayOf(n, date) {
  return { kind: 'day', n, date, heading: `Day ${n} · ${fmtDay(date)}`, events: [] };
}

function tdEvent(day, local, text) {
  return { time: local ? fmtTime(local) : '', text, plus: local ? Math.max(0, hoDaysAfter(day.date, localDate(local))) : 0 };
}

function tdIntl(d, airports) {
  return Boolean(airports && airports[d.from] && airports[d.to] && airports[d.from].country !== airports[d.to].country);
}

function tdBuffer(d, ctx) {
  const j = ctx.config.journey;
  return tdIntl(d, ctx.airports) ? j.airport_buffer_international_min : j.airport_buffer_domestic_min;
}

function tdFlightNos(d) {
  const nos = d.segments.map((s) => hoText(s.flight_no)).filter(Boolean);
  return nos.length ? ` · ${nos.join(', ')}` : '';
}

/** The day for a later date: a new day pushed onto `days`; the same day when the date is not later. */
function tdDayFor(days, day, date) {
  if (!date || date <= day.date) return day;
  const next = dayOf(0, date);
  days.push(next);
  return next;
}

/**
 * Depart, then arrive. split: an arrival on a later date opens its own day (the trip out
 * and between cities); otherwise it stays on this day with "+1" (the flight home).
 * Returns the day the flight lands on.
 */
function tdFlight(days, day, d, ctx, arriveWord, split) {
  day.events.push(tdEvent(day, d.dep, `Depart ${hoAirport(d.from, ctx.airports)}${tdFlightNos(d)}`));
  const at = split ? tdDayFor(days, day, localDate(d.arr)) : day;
  at.events.push(tdEvent(at, d.arr, `${arriveWord} ${hoAirport(d.to, ctx.airports)}`));
  return at;
}

/** Check in on the landing day (or on the hotel's own later check-in date, as a day of its own). */
function tdCheckIn(days, day, s) {
  const at = tdDayFor(days, day, hoText(s.check_in_date));
  const t = hoClock(s.check_in);
  at.events.push({ time: t ? `from ${t}` : '', text: `Check in at ${hoText(s.name) || 'the stay'}`, plus: 0 });
  return at;
}

/**
 * Check out. Before a flight: at the time to leave for the airport (departure − airport
 * buffer − the transfer when the source gives one), as the journey rows do; otherwise by
 * the hotel's check-out time when it lists one.
 */
function tdCheckOut(day, s, d, ctx) {
  const name = hoText(s.name) || 'the stay';
  if (d) {
    const transfer = known(s.airport_transfer_min) ? s.airport_transfer_min : 0;
    day.events.push(tdEvent(day, minusMinutes(d.dep, tdBuffer(d, ctx) + transfer), `Check out of ${name} and leave for the airport`));
    return;
  }
  const at = hoClock(s.check_out);
  day.events.push({ time: at ? `by ${at}` : '', text: `Check out of ${name}`, plus: 0 });
}

/** The collapsed row; tdNumber heads it with the days it covers once the days are numbered. */
function tdNights(s, city) {
  return { kind: 'stay', stay: s, city, heading: '', sub: '' };
}

/** Leave home: first departure − airport buffer − ground time (the summary strip's same estimate). */
function tdLeave(out, ctx) {
  const ground = ctx.brief.ground_time_min || ctx.config.journey.default_ground_time_to_airport_min;
  return leaveHomeTime(out.dep, tdIntl(out, ctx.airports), ground, ctx.config);
}

/**
 * Number the days from Day 1's date, then head each collapsed row with the days strictly
 * between its neighbours, so the numbering has no gap: "Days 3–7 in Lisbon · 6 nights ·
 * Hotel" (dates under it). No day between: "1 night in Lisbon · Hotel".
 */
function tdNumber(days, day1) {
  for (const d of days) if (d.kind === 'day') { d.n = hoDaysAfter(day1, d.date) + 1; d.heading = `Day ${d.n} · ${fmtDay(d.date)}`; }
  days.forEach((x, i) => {
    if (x.kind !== 'stay') return;
    const { stay: s, city } = x;
    const prev = days[i - 1];
    const next = days[i + 1];
    const name = hoText(s.name);
    const nights = Number.isFinite(s.nights) && s.nights > 0 ? hoNights(s.nights) : '';
    const from = prev.n + 1;
    const to = next.n - 1;
    if (to >= from) {
      x.heading = [`${to > from ? `Days ${from}–${to}` : `Day ${from}`} in ${city}`, nights, name].filter(Boolean).join(' · ');
      x.sub = to > from ? `${fmtDay(addDays(prev.date, 1))} to ${fmtDay(addDays(next.date, -1))}` : fmtDay(addDays(prev.date, 1));
    } else {
      x.heading = `${nights ? `${nights} in` : 'In'} ${city}${name ? ` · ${name}` : ''}`;
      x.sub = `${fmtDay(s.check_in_date)} to ${fmtDay(s.check_out_date)}`;
    }
    delete x.stay;
    delete x.city;
  });
  return days;
}

// ---- Roadmap #24: airport to hotel, in a line ----------------------------------------------
// The distance is ours: straight-line km from the airport's and the hotel's coordinates
// (data/airports.json lat/lng; the stay's own lat/lng), rounded, and it says "in a
// straight line". How visitors usually go is the AI's (layout transfer_notes, no digits),
// labelled "AI note". No coordinates → no line. A local arrival 22:00–05:00 adds the
// late-night hint (code-built, from the flight's own time).

export const LATE_ARRIVAL_TEXT = 'Arriving late: check the late-night options before you fly.';

function xferKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const xferPoint = (o) => (o && Number.isFinite(o.lat) && Number.isFinite(o.lng) ? { lat: o.lat, lng: o.lng } : null);

/** A local arrival at or after 22:00, or at or before 05:00 ("2027-03-12T23:40"). */
export function lateArrival(local) {
  const m = /T(\d\d):(\d\d)/.exec(String(local || ''));
  if (!m) return false;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min >= 22 * 60 || min <= 5 * 60;
}

/**
 * One transfer: airport code + the stay + the local arrival → { line, ai, late }, or null
 * without coordinates. line: "Lisbon airport (LIS) to Graça: about 6 km in a straight line".
 */
/** @param {any} code @param {any} s @param {any} arr @param {any} ctx @param {string|null} [cityKey] @returns {any} */
export function transferLine(code, s, arr, ctx, cityKey = null) {
  // NOAIR-1: a place with no airport of its own: the airport to the place, the AI's estimate ("about 1h 15m by train").
  const far = ctx.brief && ctx.places ? placeTransfer(ctx.brief, ctx.places, code, cityKey) : null;
  if (far) return { line: far.line, ai: '', late: lateArrival(arr), est: far.est };
  const ap = ctx.airports && ctx.airports[code];
  const from = xferPoint(ap);
  const to = xferPoint(s);
  if (!from || !to) return null;
  const area = hoText(s.area);
  // A district reads as a place; a street address (it has numbers) doesn't: then the hotel's name (live, rev 00079).
  const where = area && area !== 'Address not listed' && area.length <= 40 && !/\d/.test(area) ? area : hoText(s.name) || 'your stay';
  const km = xferKm(from, to);
  const dist = km < 1 ? 'under 1 km' : `about ${Math.round(km)} km`;
  const notes = ctx.transferNotes || {};
  const words = typeof notes[s.name] === 'string' && !/\d/.test(notes[s.name]) ? notes[s.name] : '';
  return {
    line: `${ap.city} airport (${code}) to ${where}: ${dist} in a straight line`,
    ai: words ? `most visitors take ${words}` : '',
    late: lateArrival(arr),
  };
}

/** One text: "…in a straight line; most visitors take the metro or a taxi (AI note)". */
export const transferText = (t) => (t ? `${t.line}${t.est ? ' (AI estimate)' : ''}${t.ai ? `; ${t.ai} (AI note)` : ''}` : '');

/** Each stay's transfer, in stay order (1 city: one; 2 cities: the first landing, then the hop). null where none. */
export function planTransfers(plan, ctx) {
  if (plan.stays) {
    // Each searched stop's transfer from the flight that lands it (none after a hop by land or with no flight there).
    const { legs, stops } = multiParts(plan, ctx.brief, ctx.places);
    return stops.filter((s) => !s.own).map((s) => {
      const l = legs.find((x) => x.into === stops.indexOf(s) && x.flight);
      const d = l && l.flight.directions[0];
      return d ? transferLine(d.to, plan.stays[s.si], d.arr, ctx, s.key || null) : null;
    });
  }
  const out = plan.flight && plan.flight.directions[0];
  return [out ? transferLine(out.to, plan.stay, out.arr, ctx) : null];
}

/** Day by day: the transfer (and the late hint) right after the arrival. */
function tdTransfer(day, t) {
  if (!t) return;
  day.events.push({ time: '', text: transferText(t), plus: 0 });
  if (t.late) day.events.push({ time: '', text: LATE_ARRIVAL_TEXT, plus: 0 });
}

/** 1 city: Day 1 depart; the landing day arrive → check in; the days between; the last day check out → depart → home. */
export function tripDays(plan, ctx) {
  const [out, back] = plan.flight.directions;
  const s = plan.stay;
  const city = ctx.places && ctx.places.cities[ctx.brief.destination.value] ? ctx.places.cities[ctx.brief.destination.value].name : hoCity(out.to, ctx.airports);
  // Kamal round 10: no "Leave home" line; Day 1 is the departure day.
  const first = dayOf(1, localDate(out.dep));
  const days = [first];
  const landed = tdFlight(days, first, out, ctx, 'Arrive in', true);
  tdTransfer(landed, planTransfers(plan, ctx)[0]);
  tdCheckIn(days, landed, s);
  days.push(tdNights(s, city));
  const last = dayOf(0, s.check_out_date);
  tdCheckOut(last, s, back, ctx);
  if (back) tdFlight(days, last, back, ctx, 'Arrive home in', false);
  days.push(last);
  return tdNumber(days, first.date);
}

/**
 * Any trip but a round trip to one place (trip model P5): Day 1 (the flight out, or the first check-in), each stop's
 * days, each change day (a flight, or by land / on their own: not in this plan), the way home when it flies back.
 */
export function multiTripDays(plan, ctx) {
  const { legs, stops } = multiParts(plan, ctx.brief, ctx.places);
  const into = (i) => legs.find((l) => l.into === i) || null;
  // Roadmap #7: a round-trip fare's way home is its second direction.
  const round = legs.find((l) => l.round && l.flight);
  const home = legs.find((l) => l.key === 'home') || (round ? { short: 'Home', flight: round.flight } : null);
  const hd = home && home.flight ? (round ? home.flight.directions[1] || null : home.flight.directions[0]) : null;
  const out = into(0) && into(0).flight ? into(0).flight.directions[0] : null;
  const stayAt = (s) => (s.si >= 0 ? plan.stays[s.si] : null);
  const first = dayOf(1, out ? localDate(out.dep) : (stayAt(stops[0]) || {}).check_in_date || stops[0].checkIn);
  // Kamal round 10: no "Leave home" line; Day 1 is the departure day.
  const days = [first];
  const xfer = planTransfers(plan, ctx);
  let day = first;
  stops.forEach((s, i) => {
    const l = into(i);
    const d = l && l.flight ? l.flight.directions[0] : null;
    if (d) {
      day = tdFlight(days, day, d, ctx, 'Arrive in', true);
      if (s.si >= 0) tdTransfer(day, xfer[s.si]);
    } else if (l && l.none) {
      day.events.push({ time: '', text: `Get to ${s.name} ${l.mode === 'ground' ? 'by train or bus' : 'on your own'} (not in this plan)`, plus: 0 });
    }
    const st = stayAt(s);
    if (st) { tdCheckIn(days, day, st); days.push(tdNights(st, s.name)); }
    else {
      day.events.push({ time: '', text: `Stay at your own place in ${s.name}`, plus: 0 });
      // A one-way's last stop at their own place may have 0 nights: the trip ends there (no nights to draw).
      if (s.nights !== 0) days.push(tdNights({ name: 'your own place', nights: s.nights, check_in_date: s.checkIn, check_out_date: s.checkOut }, s.name));
    }
    const last = i === stops.length - 1;
    const leave = dayOf(0, st ? st.check_out_date : s.checkOut);
    const next = last ? hd : into(i + 1) && into(i + 1).flight ? into(i + 1).flight.directions[0] : null;
    if (!last) days.push(leave);
    if (st) tdCheckOut(leave, st, next, ctx);
    if (last) {
      if (hd) tdFlight(days, leave, hd, ctx, home.short === 'Home' ? 'Arrive home in' : 'Arrive in', false);
      if (hd || leave.date !== day.date) days.push(leave);
    }
    day = leave;
  });
  return tdNumber(days, first.date);
}

// ---- Roadmap #28: Before you go -------------------------------------------------------------
// A short checklist. It says "check", never "you need", and states no entry or visa facts:
// the entry line links to an official source for the destination country. Lines are tailored
// from structured facts only (the brief's children, the plan's flight length and arrival time).

/** Official, generic entry-rule pages, by destination country (the countries in data/places.json). */
export const ENTRY_SOURCES = {
  PT: { name: 'Portugal', url: 'https://vistos.mne.gov.pt/en/', by: 'Portugal’s official visa portal' },
  FR: { name: 'France', url: 'https://france-visas.gouv.fr/en/', by: 'France-Visas, the French government' },
  JP: { name: 'Japan', url: 'https://www.mofa.go.jp/j_info/visit/visa/index.html', by: 'Japan’s Ministry of Foreign Affairs' },
  MX: { name: 'Mexico', url: 'https://www.inm.gob.mx/', by: 'Mexico’s National Migration Institute' },
  US: { name: 'the United States', url: 'https://travel.state.gov/content/travel/en/us-visas.html', by: 'the U.S. Department of State' },
};
/** North-star #9: the line under an entry page Claude named (lib/entry-sources.ts checked it is a government site). */
export const ENTRY_AI_SUB = 'Check the official source (found by AI, checked to be a government site), and your own government’s travel advice.';

const regionName = (cc) => {
  try {
    const n = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) : null;
    return n && n !== cc ? n : null;
  } catch { return null; }
};

/**
 * The entry line for one destination country: a hand-checked page (ENTRY_SOURCES), else the
 * page Claude named and code checked (places.entry_sources, labelled as found by AI), else a
 * neutral line with no link. `pending: CC` = not asked yet; the page may ask once (GET /api/entry/CC).
 * It points to the official page only: never a rule in our words.
 */
export function entryItem(cc, places) {
  const id = `entry:${cc}`;
  const src = ENTRY_SOURCES[cc];
  if (src) return { id, text: `Entry rules for ${src.name}`, sub: 'Check the official source, and your own government’s travel advice.', link: { url: src.url, text: src.by } };
  const got = places && places.entry_sources && places.entry_sources[cc];
  if (got && got.url && /^https:\/\//.test(got.url)) return { id, text: `Entry rules for ${got.name}`, sub: ENTRY_AI_SUB, link: { url: got.url, text: got.by }, ai: true };
  const name = (got && got.name) || regionName(cc);
  return { id, text: name ? `Entry rules for ${name}` : 'Entry rules', sub: name ? `Check your country’s travel advice for ${name}.` : 'Check your country’s travel advice.', ...(got ? {} : { pending: cc }) };
}

/** A default: a direction this long or longer adds the Long flight line. */
export const BYG_LONG_FLIGHT_MIN = 8 * 60;

const bygCountry = (key, ctx) => {
  const c = key && ctx.places && ctx.places.cities && ctx.places.cities[key];
  return c ? c.country : null;
};

/**
 * The checklist: [{ id, text, sub, link? }], link = { url, text }.
 * ids: passport, entry:XX (one per destination country abroad), transfer, late, flight, insurance.
 */
export function beforeYouGo(plan, ctx) {
  const b = ctx.brief || {};
  const home = bygCountry(b.origin && b.origin.value, ctx);
  const keys = plan.stays && Array.isArray(b.cities) ? b.cities.map((c) => c.value) : [b.destination && b.destination.value];
  const dest = keys.map((k) => bygCountry(k, ctx));
  const abroad = [...new Set(dest.filter((c) => c && c !== home))];
  const unsure = !home || dest.some((c) => !c);
  const kids = ((b.travelers && b.travelers.children) || []).length;
  const out = [];
  if (abroad.length || unsure) {
    out.push(kids
      ? { id: 'passport', text: 'Passports for everyone, children’s too: valid 6 months past your return?', sub: 'Check your country’s rules, including for children.' }
      : { id: 'passport', text: 'Passport valid 6 months past your return?', sub: 'Check your country’s rules.' });
    for (const cc of abroad) out.push(entryItem(cc, ctx.places));
  } else {
    out.push({ id: 'passport', text: kids ? 'ID for everyone on the flight, children too?' : 'ID for the flight?', sub: 'Check the airline’s rules.' });
  }
  const xfers = planTransfers(plan, ctx);
  const first = xfers.find(Boolean);
  out.push({ id: 'transfer', text: 'Airport transfer', sub: first ? `${transferText(first)}. Check how you’ll get there.` : 'Check how you’ll get from the airport to your stay.' });
  if (xfers.some((t) => t && t.late)) out.push({ id: 'late', text: 'Arriving late', sub: 'Check the late-night options before you fly.' });
  const dirs = plan.stays ? (plan.flights || []).filter(Boolean).flatMap((f) => f.directions || []) : (plan.flight && plan.flight.directions) || [];
  const longest = Math.max(0, ...dirs.map((d) => (known(d.journey_min) ? d.journey_min : 0)));
  if (longest >= BYG_LONG_FLIGHT_MIN) out.push({ id: 'flight', text: 'Long flight', sub: kids ? 'Check seats together and what the fare includes.' : 'Check your seat and what the fare includes.' });
  out.push({ id: 'insurance', text: 'Travel insurance', sub: kids ? 'Check what your cover includes for the whole family.' : 'Check what your cover includes.' });
  return out;
}
