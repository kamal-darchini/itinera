// Roadmap #15 and #16 on the Plan page: the booking hand-off and the day-by-day
// trip timeline. View models only (plain data, no HTML), like present.js.
//
//   handoffBlocks(plan, ctx)             1 city: one block for the flight, one for the stay
//   multiHandoffBlocks(plan, ctx)        2 cities: one block per flight leg and per stay
//   tripDays(plan, ctx)                  1 city: Day 1 … Day N, the nights between collapsed
//   multiTripDays(plan, ctx)             2 cities: both stays and the day between them
//
// Every line comes from the plan's offers. A field the source didn't give drops its
// line: never "unknown", "undefined" or "missing" (decision #57: facts stay facts).
// No new calls; the leave-home time is the same estimate the summary strip shows.
//
// ctx = { brief, config, airports, places, now, sample }

import { known, fmtMoney, fmtTime, fmtDay, localDate, nightsBetween } from './time.js';
import { bookLink, priceLabel } from './labels.js';
import { partySize } from './normalize.js';
import { CABIN_NAMES } from './options.js';
import { cancellationText, askHotelText, offerAirline, directionAirline, priceSource } from './present.js';
import { leaveHomeTime, minusMinutes } from './journey.js';
import { multiParts } from './present-multi.js';

export const HANDOFF_PRICE_NOTE = 'Prices may differ there; check the total before paying.';

const hoText = (v) => (known(v) && String(v).trim() && !/^(unknown|undefined|null|missing)$/i.test(String(v).trim()) ? String(v).trim() : '');
const hoClock = (v) => (hoText(v) && /^\d{1,2}:\d\d/.test(hoText(v)) ? fmtTime(hoText(v).slice(0, 5)) : '');
const hoCity = (code, airports) => (airports && airports[code] ? airports[code].city : code);
const hoAirport = (code, airports) => (airports && airports[code] ? `${airports[code].city} (${code})` : code);
const hoCap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const hoNights = (n) => `${n} night${n === 1 ? '' : 's'}`;
/** Whole days from one "YYYY-MM-DD" to another (0 = same day). */
const hoDaysAfter = (fromDate, toDate) => nightsBetween(fromDate, toDate);

/** The cabin of a flight: its own (#73 cabin flights), else the search's (the brief's, Economy when unsaid). */
export function cabinOf(flight, brief) {
  const c = flight.cabin || (brief && brief.cabin && brief.cabin.value) || 'economy';
  return hoCap(CABIN_NAMES[c] || hoText(c));
}

/** "Live, Ignav, 4 min ago" / "Cached, Aviasales, 3 h ago" / "Estimate, Itinera"; sample data says so. */
function sawLine(offer, ctx) {
  if (ctx.sample) return `Sample data, ${priceSource(offer)}`;
  if (!ctx.config || !ctx.now) return priceSource(offer) ? `From ${priceSource(offer)}` : '';
  return priceLabel(offer, ctx.now, ctx.config).badge;
}

/** What the button says and where it goes: "Open on Ignav", "Open hotel booking", "Open a search on …". */
export function handoffButton(offer) {
  const l = bookLink(offer);
  if (!l) return null;
  const src = hoText(offer.source);
  if (l.is_search) return { text: src ? `Open a search on ${src}` : 'Open a search', url: l.url, is_search: true };
  if (offer.kind === 'flight') return { text: src ? `Open on ${src}` : 'Open the flight', url: l.url, is_search: false };
  return { text: 'Open hotel booking', url: l.url, is_search: false };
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
  const bags = f.bags && f.bags.status === 'estimated' && f.bags.total > 0 ? `Includes about ${fmtMoney(f.bags.total)} for bags, paid to the airline` : '';
  const btn = handoffButton(f);
  const look = btn && btn.is_search ? lookForFlight(f) : '';
  return {
    kind: 'flight',
    title,
    lines,
    price: { main: `${fmtMoney(f.total)} for ${n}`, subs: [sawLine(f, ctx), bags].filter(Boolean) },
    note: HANDOFF_PRICE_NOTE,
    button: btn,
    hint: look,
  };
}

function lookForFlight(f) {
  const d = f.directions[0];
  const no = hoText(d.segments[0] && d.segments[0].flight_no);
  return no ? `It opens a search for your dates; look for ${no} at ${fmtTime(d.dep)}.` : `It opens a search for your dates; look for the ${fmtTime(d.dep)} departure.`;
}

/** A stay's hand-off block: hotel, room, dates, nights, cancellation, price we saw. */
export function stayHandoff(s, ctx, title) {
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
  const btn = handoffButton(s);
  return {
    kind: 'stay',
    title,
    lines,
    price: { main: `${fmtMoney(s.total)} in all${Number.isFinite(s.nights) && s.nights > 0 ? ` · ${hoNights(s.nights)}` : ''}`, subs: [sawLine(s, ctx)].filter(Boolean) },
    note: HANDOFF_PRICE_NOTE,
    button: btn,
    hint: btn && btn.is_search && name ? `It opens a search for your dates; look for ${name}.` : '',
  };
}

/** 1 city: the flight (round trip, one ticket), then the stay. */
export function handoffBlocks(plan, ctx) {
  const f = plan.flight;
  const labels = f.directions.length === 2 ? ['Outbound', 'Return'] : f.directions.map((_, i) => (i === 0 ? 'Outbound' : `Flight ${i + 1}`));
  const airline = offerAirline(f);
  return [
    flightHandoff(f, ctx, `1 · Flight${airline !== 'airline not listed' && airline !== 'mixed airlines' ? ` · ${airline}` : ''}`, labels),
    stayHandoff(plan.stay, ctx, `2 · Stay${hoText(plan.stay.name) ? ` · ${plan.stay.name}` : ''}`),
  ];
}

/** 2 cities: each flight leg (one-way tickets) in trip order, then each stay. */
export function multiHandoffBlocks(plan, ctx) {
  const { legs, cities } = multiParts(plan, ctx.brief, ctx.places);
  const blocks = [];
  let step = 0;
  for (const l of legs.filter((x) => x.flight)) blocks.push(flightHandoff(l.flight, ctx, `${++step} · ${l.label}`, [l.short]));
  plan.stays.forEach((s, i) => blocks.push(stayHandoff(s, ctx, `${++step} · Stay in ${cities[i].name}`)));
  return blocks;
}

// ---- #16: day by day ---------------------------------------------------------------------

/**
 * Day = { kind: 'day', n, date, heading, events: [{ time, text, plus }] }
 *     | { kind: 'stay', heading, sub }   (the nights between, collapsed)
 * `plus`: days after the day's own date ("+1" on an overnight arrival).
 */
function dayOf(n, date) {
  return { kind: 'day', n, date, heading: `Day ${n} · ${fmtDay(date)}`, events: [] };
}

function tdEvent(day, local, text) {
  return { time: local ? fmtTime(local) : '', text, plus: local ? hoDaysAfter(day.date, localDate(local)) : 0 };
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

/** Depart and arrive for one direction, into one day. */
function tdFlight(day, d, ctx, arriveWord) {
  day.events.push(tdEvent(day, d.dep, `Depart ${hoAirport(d.from, ctx.airports)}${tdFlightNos(d)}`));
  day.events.push(tdEvent(day, d.arr, `${arriveWord} ${hoAirport(d.to, ctx.airports)}`));
}

function tdCheckIn(day, s) {
  const at = hoClock(s.check_in);
  const plus = hoDaysAfter(day.date, s.check_in_date);
  day.events.push({ time: at ? `from ${at}` : '', text: `Check in at ${hoText(s.name) || 'the stay'}`, plus });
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

function tdNights(s, city) {
  const name = hoText(s.name);
  return { kind: 'stay', heading: `${hoNights(s.nights)} in ${city}${name ? ` · ${name}` : ''}`, sub: `${fmtDay(s.check_in_date)} to ${fmtDay(s.check_out_date)}` };
}

/** Leave home: first departure − airport buffer − ground time (the summary strip's same estimate). */
function tdLeave(out, ctx) {
  const ground = ctx.brief.ground_time_min || ctx.config.journey.default_ground_time_to_airport_min;
  return leaveHomeTime(out.dep, tdIntl(out, ctx.airports), ground, ctx.config);
}

function tdNumber(days, day1) {
  for (const d of days) if (d.kind === 'day') { d.n = hoDaysAfter(day1, d.date) + 1; d.heading = `Day ${d.n} · ${fmtDay(d.date)}`; }
  return days;
}

/** 1 city: Day 1 leave → depart → arrive → check in; the nights; last day check out → depart → home. */
export function tripDays(plan, ctx) {
  const [out, back] = plan.flight.directions;
  const s = plan.stay;
  const city = ctx.places && ctx.places.cities[ctx.brief.destination.value] ? ctx.places.cities[ctx.brief.destination.value].name : hoCity(out.to, ctx.airports);
  // Kamal round 10: no "Leave home" line; Day 1 is the departure day.
  const first = dayOf(1, localDate(out.dep));
  tdFlight(first, out, ctx, 'Arrive in');
  tdCheckIn(first, s);
  const days = [first, tdNights(s, city)];
  const last = dayOf(0, s.check_out_date);
  tdCheckOut(last, s, back, ctx);
  if (back) tdFlight(last, back, ctx, 'Arrive home in');
  days.push(last);
  return tdNumber(days, first.date);
}

/** 2 cities: Day 1 to city 1; its nights; the change day (between leg or on your own); city 2's nights; home. */
export function multiTripDays(plan, ctx) {
  const { legs, cities, mode } = multiParts(plan, ctx.brief, ctx.places);
  const out = legs[0].flight.directions[0];
  const [s1, s2] = plan.stays;
  // Kamal round 10: no "Leave home" line; Day 1 is the departure day.
  const first = dayOf(1, localDate(out.dep));
  tdFlight(first, out, ctx, 'Arrive in');
  tdCheckIn(first, s1);
  const change = dayOf(0, s1.check_out_date);
  const hop = legs[1].flight ? legs[1].flight.directions[0] : null;
  tdCheckOut(change, s1, hop, ctx);
  if (hop) {
    tdFlight(change, hop, ctx, 'Arrive in');
  } else {
    change.events.push({ time: '', text: `Get to ${cities[1].name} ${mode === 'ground' ? 'by train or bus' : 'on your own'} (not in this plan)`, plus: 0 });
  }
  tdCheckIn(change, s2);
  const home = legs[2].flight ? legs[2].flight.directions[0] : null;
  const last = dayOf(0, s2.check_out_date);
  tdCheckOut(last, s2, home, ctx);
  if (home) tdFlight(last, home, ctx, 'Arrive home in');
  return tdNumber([first, tdNights(s1, cities[0].name), change, tdNights(s2, cities[1].name), last], first.date);
}
