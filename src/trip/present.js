// Present, 2-city trips (Loop 8, spec R54–R58, design docs/design/multi-city.md §B).
//
// View models only (plain data, no HTML), like present.js. The 2-city result
// comes from src/curation/multi.js (Engineer A):
//   plan = { key, label, multi: true, flights: [out, between?, home], stays: [city1, city2], total, per_person }
//   result.parts, result.legs, result.cities (every offer with its failures).
// The flights list has 2 entries when the traveler gets between the cities on
// their own (brief.between[0].mode 'ground' | 'self'). Nothing here reads the
// traveler's words (decision #58): every fact is a brief or result field.

import { known, fmtMoney, fmtDuration, fmtTime, fmtDay, fmtDateRange, localDate, addDays, nightsBetween } from '../curation/time.js';
import { priceLabel, viewLink, bookLink, hotelLink } from '../curation/labels.js';
import { partySize } from '../curation/normalize.js';
import { hasScore } from '../curation/checks.js';
import {
  stopsText, stayDistanceText, terrainNote, isZeroBagEstimate, ZERO_BAGS_TEXT, classCell, reviewText, bathroomText, sleepsNote,
  cancellationText, refundableAtSameHotel, refundableText, freshness, sawText, notConfirmedText, askHotelText,
  CHILD_AS_ADULT_TEXT, NO_LINK_TEST_TEXT, timelineLine, directionAirline, closestWhy, joinItems, caveatSplit, stayExtras, priceSource, hotelHint,
} from '../curation/present.js';
import { leaveHomeTime, minusMinutes } from '../curation/journey.js';
import { tripStopsOf, ownStaysOf, flyFromOf, tripEndOf, stopDates } from './stops.js';

const MC_COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/**
 * The trip's parts in order (trip model P5: up to 4 stops, any shape): names, modes and the plan's flight per leg (null
 * for a hop with no flight).
 *   cities  the searched stops, in order (plan.stays[i] is cities[i]'s stay)
 *   stops   every stop, with own: their own place (no hotel), si: its index in plan.stays (-1 when own), its dates
 *   legs    out (when the trip flies there), each hop between stops (none: by land or their own way), home (when it
 *           flies back; to another city on an open-jaw trip)
 *   order   the trip in order: { leg } and { stop } items
 */
export function multiParts(plan, brief, places) {
  const cityName = (k) => (places.cities[k] ? places.cities[k].name : k);
  const own = ownStaysOf(brief);
  const list = tripStopsOf(brief);
  const dates = stopDates(brief);
  const changes = (dates && dates.changes) || [];
  let si = 0;
  const stops = list.map((c, i) => {
    const bc = Array.isArray(brief.cities) ? brief.cities.find((x) => x.value === c.value) : null;
    const anchor = (bc && bc.anchor && bc.anchor.value) || (!bc && brief.anchor && brief.anchor.value) || (places.cities[c.value] && places.cities[c.value].anchor) || cityName(c.value);
    const mine = own.has(c.value);
    return { key: c.value, name: cityName(c.value), anchor, own: mine, si: mine ? -1 : si++, nights: c.nights,
      checkIn: i === 0 ? (dates && dates.start) || '' : changes[i - 1] || '', checkOut: i === list.length - 1 ? (dates && dates.end) || '' : changes[i] || '' };
  });
  const hops = Array.isArray(brief.between) ? brief.between : [];
  const mode = hops[0] ? hops[0].mode : 'flight';
  const fl = plan ? plan.flights || [] : [];
  let k = 0;
  const take = () => fl[k++] || null;
  const from = flyFromOf(brief);
  const end = tripEndOf(brief);
  const legs = [];
  const order = [];
  // Roadmap #7: a flight-only round trip (one stop, their own place, home again) is one round-trip fare: one leg that
  // flies out and home. A plan kept before it, with two one-way fares, reads as it was priced.
  const round = stops.length === 1 && stops[0].own && from && end === from && (!plan || fl.length === 1);
  if (round) {
    const s = stops[0];
    const l = { key: 'round', label: 'Round-trip flights', short: 'Round trip', flight: take(), into: 0, round: true, end: cityName(end), out: `To ${s.name}`, back: 'Home' };
    legs.push(l); order.push({ leg: l }); order.push({ stop: s });
    return { cities: [], stops, mode, legs, order, flights: legs, origin: cityName(from) };
  }
  stops.forEach((s, i) => {
    if (i === 0 && from) {
      const l = { key: 'out', label: `Flight to ${s.name}`, short: `To ${s.name}`, flight: take(), into: 0 };
      legs.push(l); order.push({ leg: l });
    } else if (i > 0) {
      const m = hops[i - 1] ? hops[i - 1].mode : 'flight';
      const fly = m === 'flight';
      const l = { key: i === 1 ? 'between' : `between${i}`, label: fly ? `Flight to ${s.name}` : `${stops[i - 1].name} to ${s.name}`, short: `To ${s.name}`, flight: fly ? take() : null, into: i, ...(fly ? {} : { none: true, mode: m }) };
      legs.push(l); order.push({ leg: l });
    }
    order.push({ stop: s });
  });
  if (from && end && stops.length) {
    const home = end === from;
    const l = { key: 'home', label: home ? 'Flight home' : `Flight to ${cityName(end)}`, short: home ? 'Home' : `To ${cityName(end)}`, flight: take(), into: -1, end: cityName(end) };
    legs.push(l); order.push({ leg: l });
  }
  return { cities: stops.filter((s) => !s.own).map(({ key, name, anchor }) => ({ key, name, anchor })), stops, mode, legs, order, flights: legs.filter((l) => !l.none), origin: from ? cityName(from) : '' };
}

/**
 * Roadmap #7: a leg's flights as flown, each { short, label, d }: one per one-way fare; a round-trip fare is two (the
 * way out, then home), on one fare.
 */
export function legFlights(l) {
  if (!l || !l.flight) return [];
  if (!l.round) return [{ short: l.short, label: l.label, d: l.flight.directions[0], first: true }];
  return l.flight.directions.map((d, i) => ({ short: i === 0 ? l.out : l.back, label: i === 0 ? `Flight to ${l.out.replace(/^To /, '')}` : 'Flight home', d, first: i === 0 }));
}

/** "Lisbon", "Lisbon and Porto", "Lisbon, Porto and Madrid". */
export const namesText = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** "three flights and two stays", "one flight and a stay", "two stays" (what a plan books). */
export function planPartsText(flights, stays) {
  const w = (n) => MC_COUNT[n] || String(n);
  const f = flights ? `${w(flights)} flight${flights === 1 ? '' : 's'}` : '';
  const s = stays ? (stays === 1 ? (flights ? 'a stay' : 'one stay') : `${w(stays)} stays`) : '';
  return [f, s].filter(Boolean).join(' and ');
}

const mcStopsWord = (f) => (f.stops_max === 0 ? 'nonstop' : `${f.stops_max} stop${f.stops_max === 1 ? '' : 's'}`);
const MC_NO_HOP = { self: 'You arrange it', ground: 'Train or bus, not searched' };

/** "Lowest total. Trade-off: 1 stop to Lisbon, 4 h 15 m in Newark." (B3 row 2). */
export function multiWhy(plan, brief, places, airports) {
  if (plan.closest) return closestWhy(plan); // decision #65: nothing passes every check
  if (plan.tradeoff) return plan.tradeoff.line; // roadmap #2: the trade-off against Lowest price
  // Decision #65: an alternative says what it gives for the difference ("+$640: Lisbon 5★, 9.2/10").
  if (plan.key !== 'cheapest' && plan.gain) return `${plan.delta < 0 ? '−' : '+'}${fmtMoney(Math.abs(plan.delta))}: ${plan.gain}`;
  const { legs, cities } = multiParts(plan, brief, places);
  const gives = [];
  for (const x of legs.filter((y) => y.flight).flatMap(legFlights)) {
    const d = x.d;
    if (d.stops > 0) {
      const lay = d.layovers[0];
      const city = airports[lay.airport] ? airports[lay.airport].city : lay.airport;
      gives.push(`${d.stops} stop ${x.label === 'Flight home' ? 'home' : `to ${x.label.replace('Flight to ', '')}`}, ${fmtDuration(lay.minutes)} in ${city}`);
    }
  }
  plan.stays.forEach((s, i) => { if (!s.cancellation.free) gives.push(`non-refundable stay in ${cities[i].name}`); });
  return gives.length ? `Lowest total. Trade-off: ${gives.join('; ')}.` : 'Lowest total.';
}

/** "Flight prices: seen 5 h ago" when every flight has the same price type (the oldest age), else one line per flight (B3 rule). */
function mcPriceLines(offers, names, kind, ctx) {
  const labels = offers.map((o) => priceLabel(o, ctx.now, ctx.config));
  const sameType = labels.every((l) => l.type === labels[0].type);
  const oldest = offers.reduce((a, b) => (Date.parse(b.retrieved_at) < Date.parse(a.retrieved_at) ? b : a));
  const head = kind === 'flight' ? 'Flight' : 'Stay';
  // Roadmap #4: each line names its source(s) too.
  const sources = [...new Set(offers.map(priceSource))].join(', ');
  if (sameType) return [`${priceLabel(oldest, ctx.now, ctx.config).compact.replace(new RegExp(`^${head}:`), `${head} prices:`)} · ${sources}`];
  return labels.map((l, i) => `${l.compact.replace(new RegExp(`^${head}:`), `${names[i]}:`)} · ${priceSource(offers[i])}`);
}

/** Sample mode: "As if: flights seen 3 h ago, stays seen 2 h ago". */
function mcAsIf(offers, kind, ctx) {
  const labels = offers.map((o) => priceLabel(o, ctx.now, ctx.config));
  const oldest = offers.reduce((a, b) => (Date.parse(b.retrieved_at) < Date.parse(a.retrieved_at) ? b : a));
  if (labels.every((l) => l.type === labels[0].type)) return priceLabel(oldest, ctx.now, ctx.config).short.replace(new RegExp(`^${kind}`), `${kind}s`);
  return labels.map((l) => l.short).join(', ');
}

/** Good to know for a 2-city plan: each part-specific item led by its part (B3 row 12). */
export function multiWarnings(plan, brief, places) {
  const { legs, cities } = multiParts(plan, brief, places);
  // Decision #65: what an alternative misses comes first.
  const items = plan.caveat_line ? [plan.caveat_line] : [...(plan.caveats || [])];
  // Polish 2: "fare excl. bags" on every flight is said once ("All flights: fare excl. bags").
  const flown = legs.filter((x) => x.flight);
  const exclBags = (f) => f.bags.status === 'estimated' && !isZeroBagEstimate(f);
  const allExcl = flown.length > 1 && flown.every((l) => exclBags(l.flight));
  if (allExcl) items.push('All flights: fare excl. bags');
  for (const l of flown) {
    const f = l.flight;
    const w = [];
    if (!allExcl && exclBags(f)) w.push('fare excl. bags');
    if (f.directions.some((d) => d.overnight)) w.push('overnight');
    if (f.directions.some((d) => Number(d.arr.slice(11, 13)) >= 22)) w.push('lands after 10 pm');
    if (f.children_as_adults) w.push(CHILD_AS_ADULT_TEXT.toLowerCase().replace(/^child/, 'child'));
    if (f.price_type === 'estimate') w.push('estimated price');
    if (w.length) items.push(`${l.label}: ${w.join(', ')}`);
  }
  plan.stays.forEach((s, i) => {
    const w = [];
    for (const wish of s.unconfirmed || []) w.push(notConfirmedText(wish).replace(/^./, (c) => c.toLowerCase()).replace(': ', ', '));
    if (!s.fees_known) w.push('excl. possible local fees');
    if (!s.cancellation.free) w.push('non-refundable');
    if (s.price_type === 'estimate') w.push('estimated price');
    if (w.length) items.push(`${cities[i].name} stay: ${w.join(', ')}`);
  });
  return items;
}

/** Good stays in a city for the plan stay's own window, for PM-9 (R43) per city. */
function mcGoodStaysLike(result, cityIndex, stay) {
  const c = result && result.cities && result.cities[cityIndex];
  if (!c) return [];
  return (c.stays || []).filter((o) => (o.failures || []).length === 0 && o.check_in_date === stay.check_in_date && o.check_out_date === stay.check_out_date);
}

/**
 * R56 (L8-D3): the comparison for 2-city plans. Row ids, in order:
 * total, why, flight:0, flight:1 | between, flight:2, bags, stay:0, stay:1,
 * class, reviews, cancel, warnings, prices. Two-line cells carry `lines`.
 * ctx = { brief, places, airports, config, now, sample, overBudget, result }
 */
export function multiComparisonTable(plans, ctx) {
  const { brief, places, airports } = ctx;
  const n = partySize(brief);
  const cell = (fn) => plans.map(fn);
  const P = (p) => multiParts(p, brief, places);
  const base = multiParts(plans[0], brief, places);
  const rows = [
    { id: 'total', label: `Total for ${n}`, cells: cell((p) => ({
      main: fmtMoney(p.total), sub: n > 1 ? `${fmtMoney(p.per_person)} each` : '',
      sub2: p.key === 'cheapest' && ctx.overBudget ? `Over your budget by ${fmtMoney(ctx.overBudget)}` : '',
    })) },
    { id: 'why', label: 'Why this one', cells: cell((p) => ({ main: multiWhy(p, brief, places, airports), tradeoff: p.closest ? null : p.tradeoff || null })) },
  ];
  base.legs.forEach((l, i) => {
    if (l.none) {
      rows.push({ id: l.key, label: l.label, cells: cell(() => ({ main: 'Not in this plan', sub: MC_NO_HOP[l.mode] || '', muted: true })) });
      return;
    }
    rows.push({ id: `flight:${i}`, label: l.label, cells: cell((p) => {
      const f = P(p).legs[i].flight;
      const air = directionAirline(f.directions[0]); // Polish 5: "Mixed airlines" when the segments differ, as 1-city
      // Roadmap #7: a round-trip fare names both days ("Tue, Mar 3 – Tue, Mar 10 · 13 h 5 m out").
      const sub = l.round && f.directions.length > 1
        ? `${fmtDay(localDate(f.directions[0].dep))} – ${fmtDay(localDate(f.directions[f.directions.length - 1].dep))} · round trip`
        : `${fmtDay(localDate(f.directions[0].dep))} · ${fmtDuration(f.directions[0].journey_min)}`;
      return { main: `${air.charAt(0).toUpperCase()}${air.slice(1)}, ${mcStopsWord(f)}`, sub };
    }) });
  });
  if (base.flights.length) rows.push({ id: 'bags', label: 'Bags', cells: cell((p) => {
    const parts = P(p).flights;
    if (parts.every((l) => isZeroBagEstimate(l.flight))) return { main: ZERO_BAGS_TEXT };
    const total = parts.reduce((s, l) => s + l.flight.bags.total, 0);
    // Polish 2: when every leg's bags are our estimate, say so once, up front.
    const allEst = parts.every((l) => l.flight.bags.status === 'estimated');
    const each = parts.map((l) => `${l.short} ${fmtMoney(l.flight.bags.total)}${!allEst && l.flight.bags.status === 'estimated' ? ' (our estimate)' : ''}`).join(' · ');
    return { main: fmtMoney(total), sub: allEst ? `Our estimate: ${each}` : each };
  }) });
  // Polish 4 (P4-5): a column whose bags read exactly like Lowest price's says "Same", as the 1-city row does.
  const bagsRow = rows.find((x) => x.id === 'bags') || { cells: [] };
  bagsRow.cells = bagsRow.cells.map((c, i) => (i > 0 && c.main === bagsRow.cells[0].main && c.sub === bagsRow.cells[0].sub ? { main: 'Same', sub: '', same: true } : c));
  base.cities.forEach((c, i) => rows.push({ id: `stay:${i}`, label: `Stay in ${c.name}`, cells: cell((p) => ({ main: p.stays[i].name, sub: stayDistanceText(p.stays[i], c.anchor) })) }));
  const perCity = (fn) => cell((p) => ({ lines: base.cities.map((c, i) => ({ lead: c.name, ...fn(p.stays[i], i) })) }));
  rows.push({ id: 'class', label: 'Hotel class', cells: perCity((s) => ({ text: classCell(s).main, muted: !known(s.stars) })) });
  rows.push({ id: 'reviews', label: 'Reviews', cells: perCity((s) => ({ text: hasScore(s) ? `${s.review.score10.toFixed(1)} (${(s.review.count || 0).toLocaleString('en-US')})` : 'No score' })) });
  rows.push({ id: 'cancel', label: 'Free cancellation', cells: perCity((s, i) => {
    if (s.cancellation.free) return { colon: true, text: known(s.cancellation.deadline) ? `Yes, until ${fmtDateRange(s.cancellation.deadline, s.cancellation.deadline).split(' – ')[0]}` : 'Yes' };
    const refund = refundableAtSameHotel({ stay: s, flight: null }, () => mcGoodStaysLike(ctx.result, i, s));
    return { colon: true, text: 'No', sub: refundableText(refund) };
  }) });
  rows.push({ id: 'warnings', label: 'Good to know', cells: cell((p, i) => { const w = multiWarnings(p, brief, places); return { main: w.length ? joinItems(w, ' · ') : 'None', muted: w.length === 0, ...caveatSplit(p, w, plans[0], i) }; }) });
  rows.push({ id: 'prices', label: 'Prices checked', cells: cell((p) => {
    const parts = P(p);
    const fl = parts.flights.map((l) => l.flight);
    if (ctx.sample) return { main: 'Sample data', sub: `As if: ${[fl.length ? mcAsIf(fl, 'flight', ctx) : '', p.stays.length ? mcAsIf(p.stays, 'stay', ctx) : ''].filter(Boolean).join(', ')}` };
    return { lines: [
      ...(fl.length ? mcPriceLines(fl, parts.flights.map((l) => l.label), 'flight', ctx) : []).map((text) => ({ text })),
      ...(p.stays.length ? mcPriceLines(p.stays, parts.cities.map((c) => `${c.name} stay`), 'stay', ctx) : []).map((text) => ({ text, muted: true })),
    ] };
  }) });
  return { columns: plans.map((p, i) => ({ key: p.key, label: p.label, sub: i === 0 ? '' : multiDiffers(p, plans[0]) })), rows };
}

/** Polish 4 (P4-5): what a 2-city column changes against Lowest price, like the 1-city heads. */
export function multiDiffers(p, base) {
  const ids = (xs) => xs.map((x) => x.id).join('|');
  const otherFlights = ids(p.flights) !== ids(base.flights);
  const otherStays = ids(p.stays) !== ids(base.stays);
  if (otherFlights && otherStays) return 'Other flights and stays';
  if (otherFlights) return 'Other flights, same stays';
  if (otherStays) return 'Same flights, other stays';
  return '';
}

/** R56: "Each plan is three flights and two stays. Lowest price first." */
export function multiPlansSub(plan) {
  // Decision #65: closest plans are ordered by what they miss, then price.
  return `Each plan is ${planPartsText(plan.flights.length, plan.stays.length)}. ${plan.closest ? 'Closest first.' : 'Lowest price first.'}`;
}

/** R56: notes in order: the one-way pricing note (once), the no-transport note, then the rest. */
export function multiNotesOrder(notes) {
  const rank = (n) => (n.code === 'multi_one_way' ? 0 : n.code === 'multi_between' ? 1 : 2);
  return [...notes].map((n, i) => ({ n, i })).sort((a, b) => rank(a.n) - rank(b.n) || a.i - b.i).map((x) => x.n);
}

// ---- Plan page (R57, L8-D4) ----------------------------------------------------

/** Header and meta: "Seattle to Lisbon and Porto, Mar 3 – 10"; "2 adults · 3 nights in Lisbon (Graça), Mar 4 – 7 · …". */
export function multiPlanHeader(plan, brief, places, travelers) {
  const { cities, stops, origin } = multiParts(plan, brief, places);
  const stays = plan.stays.map((s, i) => `${s.nights} night${s.nights === 1 ? '' : 's'} in ${cities[i].name} (${s.area}), ${fmtDateRange(s.check_in_date, s.check_out_date)}`);
  // A one-way's last stop at their own place may have 0 nights: it is where the trip ends, not a stay.
  const own = stops.filter((s) => s.own && s.nights !== 0).map((s) => `${s.nights} night${s.nights === 1 ? '' : 's'} in ${s.name} (your own place)`);
  const where = namesText(stops.map((s) => s.name));
  return { title: `${origin ? `${origin} to ${where}` : where}, ${fmtDateRange(brief.dates.start, brief.dates.end)}`, meta: [travelers, ...stays, ...own] };
}

/** One row group per flight, its sub led by the part ("To Lisbon · UA 1288 · UA 64"). */
export function multiFlightGroups(plan, brief, places, ctx) {
  return multiParts(plan, brief, places).flights.flatMap((l) => legFlights(l).map((x) => {
    const f = l.flight;
    const d = x.d;
    const fresh = freshness(f, ctx, false);
    // Roadmap #7: a round-trip fare's price and bags are said once, on the way out; the way home is on the same fare.
    if (!x.first) {
      return {
        key: l.key, part: x.short, id: f.id, airline: f.airline, round_back: true,
        numbers: `${x.short} · ${d.segments.map((s) => s.flight_no).join(' · ')}`,
        depart: { main: fmtTime(d.dep), sub: `${d.from} · ${fmtDay(localDate(d.dep))}` },
        arrive: { main: fmtTime(d.arr), sub: `${d.to} · ${fmtDay(localDate(d.arr))}` },
        stops: stopsText(d, ctx.airports), journey: fmtDuration(d.journey_min),
        bags: { main: 'With the fare above', sub: '' },
        source: { main: fresh.main, sub: fresh.sub, link: viewLink(f), sample: fresh.sample },
        fare: { main: 'In the round-trip fare', sub: '' },
        caption: `${x.short} · ${fmtDay(localDate(d.dep))} · ${fmtDuration(d.journey_min)}, ${d.stops === 0 ? 'nonstop' : `${d.stops} stop${d.stops === 1 ? '' : 's'}`}`,
        leg_airline: directionAirline(d),
        line: timelineLine(d, f, ctx),
      };
    }
    return {
      key: l.key, part: x.short, id: f.id,
      airline: f.airline,
      numbers: `${x.short} · ${d.segments.map((s) => s.flight_no).join(' · ')}`,
      depart: { main: fmtTime(d.dep), sub: `${d.from} · ${fmtDay(localDate(d.dep))}` },
      arrive: { main: fmtTime(d.arr), sub: `${d.to} · ${fmtDay(localDate(d.arr))}` },
      stops: stopsText(d, ctx.airports),
      journey: fmtDuration(d.journey_min),
      bags: isZeroBagEstimate(f) ? { main: ZERO_BAGS_TEXT, sub: '' } : f.bags.status === 'estimated' ? { main: `${fmtMoney(f.bags.total)} estimated`, sub: 'Fare excl. bags' } : { main: fmtMoney(f.bags.total), sub: 'From the airline' },
      source: { main: fresh.main, sub: fresh.sub, link: viewLink(f), sample: fresh.sample },
      fare: { main: fmtMoney(f.total), sub: [l.round ? 'Round trip' : '', fmtMoney(f.fare_total) === fmtMoney(f.total) ? '' : `Fare ${fmtMoney(f.fare_total)}`].filter(Boolean).join(' · ') },
      // Decision #65: the leg as a horizontal timeline, like the 1-city Plan page.
      caption: `${x.short} · ${fmtDay(localDate(d.dep))} · ${fmtDuration(d.journey_min)}, ${d.stops === 0 ? 'nonstop' : `${d.stops} stop${d.stops === 1 ? '' : 's'}`}`,
      leg_airline: directionAirline(d),
      line: timelineLine(d, f, ctx),
    };
  }));
}

/** R42 for 2 cities: one phone summary line per flight, led by its part. */
export function multiFlightSummary(plan, brief, places, airports) {
  return multiParts(plan, brief, places).flights.flatMap(legFlights).map((x) => {
    const l = x;
    const d = x.d;
    const days = nightsBetween(localDate(d.dep), localDate(d.arr));
    let stops = 'Nonstop';
    if (d.stops > 0) {
      const lay = d.layovers[0];
      stops = `${d.stops} stop${d.stops === 1 ? '' : 's'}, ${airports[lay.airport] ? airports[lay.airport].city : lay.airport} ${fmtDuration(lay.minutes)}`;
    }
    return `${l.short} · ${fmtDay(localDate(d.dep))} · ${fmtTime(d.dep)} → ${fmtTime(d.arr)}${days > 0 ? ` (+${days})` : ''} · ${stops} · ${fmtDuration(d.journey_min)}`;
  });
}

/** One Stays row per city, led by the city; the anchor column is "To your place" (B4). */
export function multiStayRows(plan, brief, places, ctx) {
  const { cities } = multiParts(plan, brief, places);
  return plan.stays.map((s, i) => {
    const fresh = freshness(s, ctx, false);
    const refund = refundableAtSameHotel({ stay: s, flight: null }, () => mcGoodStaysLike(ctx.result, i, s));
    const mins = known(s.minutes_to_anchor) ? stayDistanceText(s, cities[i].anchor) : 'Unknown';
    return {
      id: s.id, city: cities[i].name, anchor: cities[i].anchor,
      ...stayExtras(s), // decision #71: photo, description, check-in and check-out
      stay: { main: `${cities[i].name} · ${s.name}`, sub: s.type },
      class_cell: classCell(s),
      area: s.area,
      to_anchor: { main: mins.replace(/^about /, '').replace(/ to .*$/, ''), sub: [`to ${cities[i].anchor} · our estimate`, terrainNote(s)].filter(Boolean).join(' · ') },
      reviews: reviewText(s),
      room: { main: s.room.type, sub: [known(s.room.beds) ? s.room.beds : null, bathroomText(s), sleepsNote(s)].filter(Boolean).join(' · ') },
      cancellation: cancellationText(s),
      cancellation_sub: refundableText(refund),
      source: { main: fresh.main, sub: fresh.sub, link: viewLink(s) || hotelLink(s, cities[i].name), sample: fresh.sample, no_link: s.unlinked_test_mode && !hotelLink(s) ? NO_LINK_TEST_TEXT : '' }, // G1
      total: { main: fmtMoney(s.total), sub: `${s.nights} night${s.nights === 1 ? '' : 's'}, incl. taxes${s.fees_known ? '' : ' · excl. possible local fees'}` },
    };
  });
}

/** Price breakdown per part (B4). */
export function multiBreakdown(plan, brief, places) {
  const { legs, cities, stops } = multiParts(plan, brief, places);
  const rows = [];
  for (const l of legs) {
    if (l.none) rows.push({ item: l.label, amount: `Not included (${l.mode === 'ground' ? 'train or bus' : 'you arrange it'})` });
    else rows.push({ item: l.label, amount: fmtMoney(l.flight.fare_total) });
  }
  const fl = legs.filter((l) => l.flight).map((l) => l.flight);
  const bags = fl.reduce((s, f) => s + f.bags.total, 0);
  if (fl.length) rows.push({ item: 'Bags (all flights)', amount: fl.every(isZeroBagEstimate) ? ZERO_BAGS_TEXT : `${fmtMoney(bags)}${fl.some((f) => f.bags.status === 'estimated') ? ' estimated' : ''}` });
  plan.stays.forEach((s, i) => rows.push({ item: `Stay in ${cities[i].name}, ${s.nights} night${s.nights === 1 ? '' : 's'} incl. taxes`, amount: fmtMoney(s.total) + (s.fees_known ? '' : ' (excl. possible local fees)') }));
  for (const s of stops.filter((x) => x.own)) rows.push({ item: `Your own place in ${s.name}`, amount: 'Not included' });
  rows.push({ item: 'Transfers, food, activities', amount: 'Not included' });
  return rows;
}

/**
 * Journey for 2 cities (B4): leave home, the flight to city 1, its free days,
 * the change day ("Check out of … Fly TP 1940 to Porto … Check in at …" or
 * "Get to Porto on your own (not in this plan)"), city 2's free days, home.
 */
export function multiJourneyRows(plan, brief, config, airports, places) {
  const { legs, cities } = multiParts(plan, brief, places);
  const rows = [];
  const out = legs[0].flight.directions[0];
  const ground = brief.ground_time_min || config.journey.default_ground_time_to_airport_min;
  const intl = (d) => Boolean(airports[d.from] && airports[d.to] && airports[d.from].country !== airports[d.to].country);
  const buffer = (d) => (intl(d) ? config.journey.airport_buffer_international_min : config.journey.airport_buffer_domestic_min);
  const leave = leaveHomeTime(out.dep, intl(out), ground, config);
  rows.push({ day: fmtDay(localDate(leave)), time: fmtTime(leave), icon: 'leave', text: `Leave home. ${ground} min to ${out.from}, ${buffer(out) / 60} h before ${intl(out) ? 'an international' : 'a domestic'} flight.` });
  out.segments.forEach((s, i) => rows.push({ day: fmtDay(localDate(s.dep)), time: fmtTime(s.dep), icon: i === 0 ? 'depart' : 'connect', text: i === 0 ? `${s.flight_no} ${s.from} → ${s.to}, lands ${fmtTime(s.arr)}.` : `${s.flight_no} ${s.from} → ${s.to}, after ${fmtDuration(out.layovers[i - 1].minutes)} to connect.` }));
  const [s1, s2] = plan.stays;
  rows.push({ day: fmtDay(localDate(out.arr)), time: fmtTime(out.arr), icon: 'arrive', text: `Land in ${cities[0].name}. Check in at ${s1.name} · ${s1.nights} night${s1.nights === 1 ? '' : 's'}.` });
  const free = (from, to, i, s) => {
    if (from > to) return;
    const how = s.anchor_mode === 'walk' ? `about ${s.minutes_to_anchor} min walk` : `about ${s.minutes_to_anchor} min by transit`;
    rows.push({ day: from === to ? fmtDay(from) : fmtDateRange(from, to), time: '—', text: `Free ${from === to ? 'day' : 'days'} near ${cities[i].anchor}, ${how}.`, free: true, icon: 'free' });
  };
  const change = s1.check_out_date;
  free(addDays(localDate(out.arr), 1), addDays(change, -1), 0, s1);
  const hop = legs[1];
  if (hop.flight) {
    const d = hop.flight.directions[0];
    rows.push({ day: fmtDay(localDate(d.dep)), time: fmtTime(d.dep), icon: 'depart', text: `Check out of ${s1.name}. Fly ${d.segments.map((x) => x.flight_no).join(' · ')} to ${cities[1].name} (${fmtDuration(d.journey_min)}). Check in at ${s2.name}.` });
  } else {
    rows.push({ day: fmtDay(change), time: '—', icon: 'stay', text: `Check out of ${s1.name}. Get to ${cities[1].name} on your own (not in this plan). Check in at ${s2.name}.` });
  }
  const home = legs[2].flight.directions[0];
  free(addDays(s2.check_in_date, 1), addDays(localDate(home.dep), -1), 1, s2);
  const leaveStay = minusMinutes(home.dep, buffer(home));
  rows.push({ day: fmtDay(localDate(leaveStay)), time: fmtTime(leaveStay), icon: 'leave', text: `Check out of ${s2.name} and leave for the airport.` });
  const path = [home.segments[0].from, ...home.segments.map((s) => s.to)].join(' → ');
  rows.push({ day: fmtDay(localDate(home.dep)), time: fmtTime(home.dep), icon: 'depart', text: `${home.segments.map((s) => s.flight_no).join(' · ')} ${path}, lands ${fmtTime(home.arr)}${localDate(home.arr) !== localDate(home.dep) ? ` on ${fmtDay(localDate(home.arr))}` : ''}.` });
  return rows;
}

// ---- Book panel (R58, L8-D5) ---------------------------------------------------------

export const MULTI_BOOK_NOTE = 'Prices on each site can differ from what we saw. Book the flights first; if a price changed a lot, search again here before you book the stays.';

/** 5 rows (4 without the between flight): the flights first, then the stays, each in trip order. */
export function multiBookPanel(plan, brief, places, ctx) {
  const n = partySize(brief);
  const { legs, cities, stops } = multiParts(plan, brief, places);
  const flights = legs.filter((l) => l.flight);
  const parts = flights.length + plan.stays.length;
  const rows = [];
  let step = 0;
  for (const l of flights) {
    const f = l.flight;
    const d = f.directions[0];
    const ds = legFlights(l).map((x) => x.d); // roadmap #7: a round-trip fare is one row, out and home
    const link = bookLink(f);
    const hint = !link ? '' : link.is_search ? `Opens a search for your dates; look for ${d.segments[0].flight_no} at ${fmtTime(d.dep)}` : 'Opens this flight';
    rows.push({
      step: `${++step} · ${l.label}`,
      what: { main: `${f.airline} · ${ds.map((x) => x.segments.map((s) => s.flight_no).join(', ')).join(' / ')}`, subs: ds.map((x) => `${fmtDay(localDate(x.dep))}, ${mcCityOf(x.from, places, ctx.airports)} → ${mcCityOf(x.to, places, ctx.airports)}`) },
      saw: { main: `${fmtMoney(f.total)} for ${n}`, subs: [ctx.sample ? 'Sample data' : sawText(f, ctx), ...(f.bags.status === 'estimated' && f.bags.total > 0 ? [`Includes about ${fmtMoney(f.bags.total)} for bags, paid to the airline`] : []), ...(f.children_as_adults ? [CHILD_AS_ADULT_TEXT] : [])] },
      link, hint, hint2: '', no_link: link ? '' : NO_LINK_TEST_TEXT,
    });
  }
  plan.stays.forEach((s, i) => {
    const link = bookLink(s, cities[i].name);
    rows.push({
      step: `${++step} · Stay in ${cities[i].name}`,
      what: { main: s.name, subs: [`${fmtDateRange(s.check_in_date, s.check_out_date)} · ${s.room.type}`, ...(s.unconfirmed || []).map((w) => askHotelText(s.name, w))] },
      saw: { main: `${fmtMoney(s.total)} · ${s.nights} night${s.nights === 1 ? '' : 's'}`, subs: [ctx.sample ? 'Sample data' : sawText(s, ctx)] },
      link,
      hint: !link ? '' : link.hotel ? hotelHint(s, link) : link.is_search ? `Opens a search for your dates; look for ${s.name}` : 'Opens this stay',
      hint2: link && known(s.room.rooms) && s.room.rooms > 1 ? `Choose ${s.room.rooms} rooms on the site; the link doesn't set the room count.` : '',
      no_link: link ? '' : NO_LINK_TEST_TEXT,
    });
  });
  const word = (k) => MC_COUNT[k] || String(k);
  const roundFare = flights.length === 1 && flights[0].round;
  const fw = roundFare ? 'the round-trip flights' : flights.length === 1 ? 'the flight' : `the ${word(flights.length)} flights`;
  const sw = plan.stays.length === 1 ? 'the stay' : `the ${word(plan.stays.length)} stays`;
  const lead = flights.length && plan.stays.length ? `You book ${word(parts)} parts on their own sites: ${fw} first, then ${sw}.`
    : parts === 1 ? `You book ${flights.length ? fw : sw} on ${roundFare ? 'their' : 'its'} own site.` : `You book ${word(parts)} parts on their own sites: ${flights.length ? fw : sw}.`;
  // A hop by land or their own way, and a stop at their own place, aren't booked here: said once each, in trip order.
  const hopDay = (l) => { const prev = stops[l.into - 1]; const st = prev && prev.si >= 0 ? plan.stays[prev.si] : null; return st ? st.check_out_date : prev ? prev.checkOut : ''; };
  const notBooked = [
    ...legs.filter((l) => l.none).map((l) => `${l.label} on ${fmtDay(hopDay(l))} (${l.mode === 'ground' ? 'train or bus' : 'you arrange it'})`),
    ...stops.filter((s) => s.own).map((s) => `your own place in ${s.name}`),
  ];
  return {
    lead: `${lead} Itinera doesn't take payment or hold a price.`,
    rows,
    not_booked: notBooked.length ? `Not booked here: ${notBooked.join('; ')}.` : '',
    note: MULTI_BOOK_NOTE,
  };
}

function mcCityOf(code, places, airports) {
  return airports && airports[code] ? airports[code].city : code;
}

// ---- Searching (R55, L8-D2) ------------------------------------------------------------

/**
 * One row per part, in trip order, from the brief (rows exist before any event).
 * progress[key]: the latest event for a part ('leg:out', 'leg:between', 'leg:home', 'city:<key>'),
 * or the generic 'flights' / 'stays' / 'plans' / 'live_check' events.
 * result: when the search is done, its `parts` fill any row an event didn't.
 */
export function multiSearchRows(brief, places, dates, progress, result) {
  const parts = multiParts(null, brief, places);
  const part = (k) => (result && result.parts ? result.parts.find((p) => (p.type === 'leg' ? `leg:${p.key}` : `city:${p.city}`) === k) : null);
  const row = (key, name, sub, generic) => {
    const e = progress[key];
    const r = part(key);
    const g = progress[generic];
    const state = e ? (e.status === 'running' ? 'now' : e.status === 'failed' ? 'failed' : 'done') : r ? 'done' : g && g.status === 'running' ? 'now' : g && g.status === 'failed' ? 'failed' : 'todo';
    return { key, name, sub, state, looked: e && e.looked !== undefined ? e.looked : r ? r.looked : '', passed: e && e.passed !== undefined ? e.passed : r ? r.passed : '', note: e && e.note ? e.note : '' };
  };
  // A city's window comes from its flights: once the result has it, show it (a range when 2 windows).
  const win = (cityKey, from, to) => {
    const r = part(`city:${cityKey}`);
    const keys = r && r.windows && r.windows.length ? r.windows : null;
    if (keys) {
      const ins = keys.map((k) => k.split('>')[0]).sort();
      return fmtDateRange(ins[0], keys[0].split('>')[1]);
    }
    return from && to ? fmtDateRange(from, to) : '';
  };
  const rows = [];
  for (const it of parts.order) {
    if (it.leg) {
      const l = it.leg;
      const prev = parts.stops[l.into - 1];
      const at = l.key === 'out' || l.round ? dates && dates.start : l.key === 'home' ? dates && dates.end : prev && prev.checkOut;
      const route = l.round ? `${parts.origin} → ${parts.stops[0].name} → ${parts.origin}` : l.key === 'out' ? `${parts.origin} → ${parts.stops[0].name}` : l.key === 'home' ? `${parts.stops[parts.stops.length - 1].name} → ${l.end}` : `${prev.name} → ${parts.stops[l.into].name}`;
      if (l.none) rows.push({ key: `leg:${l.key}`, name: l.label, sub: dates ? fmtDay(at) : '', state: 'skip', looked: '—', passed: l.mode === 'ground' ? 'Not searched: train or bus' : 'Not searched: you arrange it', note: '' });
      else rows.push(row(`leg:${l.key}`, l.label, `${route}${dates ? ` · ${l.round ? fmtDateRange(dates.start, dates.end) : fmtDay(at)}` : ''}`, 'flights'));
    } else {
      const c = it.stop;
      if (c.own) rows.push({ key: `city:${c.key}`, name: `Your own place in ${c.name}`, sub: dates ? fmtDateRange(c.checkIn, c.checkOut) : '', state: 'skip', looked: '—', passed: 'Not searched: your own place', note: '' });
      else rows.push(row(`city:${c.key}`, `Places to stay in ${c.name}`, `Near ${c.anchor}${dates ? ` · ${win(c.key, c.checkIn, c.checkOut)}` : ''}`, 'stays'));
    }
  }
  // North-star #6, part 2 (one stage, one truth): a part is working only once its own running event says so
  // (SPEED-1: the legs run side by side and a city once its leg is in, so several can; a city waiting for its
  // flights or a free slot has none yet). While the generic "flights" or "stays" step runs with no part's own
  // event, the first one not started is shown working. The others wait (the chat names the same parts).
  for (const kind of ['leg:', 'city:']) {
    const mine = rows.filter((r) => r.key.startsWith(kind) && r.state !== 'skip');
    const own = (r) => Boolean(progress[r.key]);
    const busy = mine.some((r) => own(r) && r.state === 'now');
    let first = !busy;
    for (const r of mine) {
      if (own(r) || r.state !== 'now') continue;
      if (first) { first = false; continue; }
      r.state = 'todo';
    }
  }
  return rows;
}

/** "Finding plans for your Lisbon and Porto week." */
export function multiSearchTitle(brief, places) {
  const names = tripStopsOf(brief).map((c) => places.cities[c.value].name);
  const n = brief.dates.nights;
  return `Finding plans for your ${namesText(names)} ${n === 7 ? 'week' : `${n}-night trip`}.`;
}
