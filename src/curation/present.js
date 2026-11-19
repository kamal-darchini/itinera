// Present: turn engine results into table view models (spec R7, R14; design §5).
//
// These functions return plain data (rows and cells of strings), not HTML,
// so the copy and the minimum columns can be unit-tested (AC18, AC21, AC29)
// and the UI stays a thin renderer.

import { known, fmtMoney, fmtDuration, fmtTime, fmtDay, fmtShortDate, fmtDateRange, timeOfDayMin, localDate } from './time.js';
import { priceLabel, viewLink, bookLink, SAMPLE_LABEL } from './labels.js';
import { partySize } from './normalize.js';
import { swapOptions } from './pick.js';

// ---- Small text helpers ----------------------------------------------------

export function stopsText(dir, airports) {
  if (dir.stops === 0) return { main: 'Nonstop', sub: '' };
  const l = dir.layovers[0];
  const city = airports[l.airport] ? airports[l.airport].city : l.airport;
  return { main: `${dir.stops} · ${city}`, sub: fmtDuration(l.minutes) };
}

export function stayDistanceText(stay, anchor) {
  if (!known(stay.minutes_to_anchor)) return 'Distance unknown';
  return stay.anchor_mode === 'walk'
    ? `${stay.minutes_to_anchor} min walk to ${anchor}`
    : `${stay.minutes_to_anchor} min by transit to ${anchor}`;
}

export function bagsText(flight) {
  if (flight.bags.status === 'estimated') return { main: `${fmtMoney(flight.bags.total)} estimated`, sub: 'Fare excl. bags' };
  return { main: fmtMoney(flight.bags.total), sub: 'From the airline' };
}

export function cancellationText(stay) {
  if (!stay.cancellation.free) return 'Non-refundable';
  return known(stay.cancellation.deadline) ? `Free until ${fmtShortDate(stay.cancellation.deadline)}` : 'Free cancellation';
}

export function reviewText(stay) {
  return { main: `${stay.review.score} / ${stay.review.scale}`, sub: `${stay.review.count.toLocaleString('en-US')} reviews` };
}

/**
 * Warnings for a plan (design §8 vocabulary).
 * opts.hideOvernight: the route-level note already says every flight is
 * overnight, so don't repeat it per plan (review D-12).
 */
export function planWarnings(plan, opts = {}) {
  const w = [];
  const f = plan.flight;
  const s = plan.stay;
  if (f.bags.status === 'estimated') w.push('Fare excl. bags');
  if (!s.fees_known) w.push('Excl. possible local fees');
  if (!s.cancellation.free) w.push('Non-refundable');
  if (f.directions.some((d) => timeOfDayMin(d.arr) >= 22 * 60)) w.push('Lands after 10 pm');
  if (!opts.hideOvernight && f.directions.some((d) => d.overnight)) w.push('Overnight flight');
  if (f.price_type === 'estimate' || s.price_type === 'estimate') w.push('Ranked on estimated prices');
  return w;
}

/** "Why this one" (spec §4): one fact plus a price. */
export function whyText(plan, brief, airports) {
  if (plan.key === 'fastest') return `+${fmtMoney(plan.delta)}: ${fmtDuration(plan.saving_min)} less travel`;
  if (plan.key === 'best_located') return `+${fmtMoney(plan.delta)}: ${plan.closer_min} min closer to ${brief.anchor.value}`;
  const gives = [];
  const out = plan.flight.directions[0];
  if (out.stops > 0) {
    const l = out.layovers[0];
    const city = airports[l.airport] ? airports[l.airport].city : l.airport;
    gives.push(`${out.stops} stop, ${fmtDuration(l.minutes)} in ${city}`);
  }
  if (known(plan.stay.minutes_to_anchor) && plan.stay.minutes_to_anchor > 10) gives.push(stayDistanceText(plan.stay, brief.anchor.value));
  if (!plan.stay.cancellation.free) gives.push('non-refundable stay');
  if (gives.length) return `Lowest total that passes every check. Gives up: ${gives.join('; ')}.`;
  // Nothing given up: still state one checkable fact with a number (AC18).
  const stops = plan.flight.stops_max === 0 ? 'nonstop' : `${plan.flight.stops_max} stop`;
  return `Lowest total that passes every check: ${stops}, ${stayDistanceText(plan.stay, brief.anchor.value)}.`;
}

/** Freshness text for a cell. In Phase 0 the sample label leads and the simulated type follows. */
/**
 * Freshness text for a cell: at most two lines (design §5.4, review D-02).
 * In Phase 0 the cell carries `sample: true`, which the page shows as a small
 * "Sample" tag before the simulated label; the banner says the rest.
 */
export function freshness(offer, ctx, compact) {
  const label = priceLabel(offer, ctx.now, ctx.config);
  const sample = Boolean(ctx.sample);
  return compact ? { main: label.compact, sub: '', label, sample } : { main: label.main, sub: label.sub, label, sample };
}

/** Short lower-case phrase for the comparison table: "flight seen 3 h ago", "flight live-checked 12 min ago". */
function shortFreshness(offer, ctx) {
  const l = priceLabel(offer, ctx.now, ctx.config);
  const kind = offer.kind === 'flight' ? 'flight' : 'stay';
  const age = l.compact.replace(/^.*?(\d+ (?:min|h|days)) ago$/, '$1');
  if (l.type === 'live_quote') return `${kind} live-checked ${age} ago`;
  if (l.type === 'cached') return `${kind} seen ${age} ago`;
  return `${kind}: Itinera estimate`;
}

// ---- Plan comparison (one column per plan) --------------------------------

/**
 * ctx = { brief, config, airports, now, sample, priceChanges }
 * Returns { columns: [{ key, label }], rows: [{ id, label, cells: [{ main, sub, old }] }] }
 */
export function comparisonTable(plans, ctx) {
  const { brief, airports } = ctx;
  const n = partySize(brief);
  const changed = new Map((ctx.priceChanges || []).map((c) => [c.id, c]));
  const cell = (fn) => plans.map(fn);
  // "Overnight flight" only tells plans apart when some plan has a daytime flight.
  const isOvernight = (p) => p.flight.directions.some((d) => d.overnight);
  const hideOvernight = Boolean(ctx.overnightFallback) || plans.every(isOvernight);

  const rows = [
    { id: 'total', label: `Total for ${n}`, cells: cell((p) => {
      const c = changed.get(p.flight.id);
      return {
        main: fmtMoney(p.total),
        sub: p.key === 'cheapest' && ctx.overBudget ? `Over your budget by ${fmtMoney(ctx.overBudget)}` : '',
        old: c ? fmtMoney(p.total - (c.after - c.before)) : '',
      };
    }) },
    { id: 'per_person', label: 'Per person', cells: cell((p) => ({ main: fmtMoney(p.per_person) })) },
    { id: 'why', label: 'Why this one', cells: cell((p) => ({ main: whyText(p, brief, airports) })) },
    { id: 'flight', label: 'Flight', cells: cell((p) => {
      const [o, b] = p.flight.directions;
      const stops = p.flight.stops_max === 0 ? 'nonstop' : `${p.flight.stops_max} stop`;
      return { main: `${p.flight.airline}, ${stops}`, sub: `${fmtDuration(o.journey_min)} out${b ? ` · ${fmtDuration(b.journey_min)} back` : ''}` };
    }) },
    { id: 'stay', label: 'Stay', cells: cell((p) => ({ main: p.stay.name, sub: stayDistanceText(p.stay, brief.anchor.value) })) },
    { id: 'reviews', label: 'Reviews', cells: cell((p) => ({ main: `${p.stay.review.score10.toFixed(1)}`, sub: `(${p.stay.review.count.toLocaleString('en-US')})` })) },
    { id: 'cancel', label: 'Free cancellation', cells: cell((p) => ({ main: p.stay.cancellation.free ? (known(p.stay.cancellation.deadline) ? `Yes, until ${fmtShortDate(p.stay.cancellation.deadline)}` : 'Yes') : 'No' })) },
    { id: 'bags', label: 'Bags', cells: cell((p) => ({ main: p.flight.bags.status === 'estimated' ? `${fmtMoney(p.flight.bags.total)} estimated` : `${fmtMoney(p.flight.bags.total)} from the airline` })) },
    { id: 'warnings', label: 'Warnings', cells: cell((p) => { const w = planWarnings(p, { hideOvernight }); return { main: w.length ? w.join(', ') : 'None', muted: w.length === 0 }; }) },
    { id: 'prices', label: 'Prices', cells: cell((p) => {
      if (ctx.sample) return { main: 'Sample data', sub: `Simulates: ${shortFreshness(p.flight, ctx)} · ${shortFreshness(p.stay, ctx)}` };
      return { main: freshness(p.flight, ctx, true).main, sub: freshness(p.stay, ctx, true).main };
    }) },
  ];
  return { columns: plans.map((p) => ({ key: p.key, label: p.label })), rows };
}

// ---- Flight and stay tables ------------------------------------------------

function flightBody(offer, tag, ctx, delta, choosable, priceChange) {
  const { airports } = ctx;
  const bags = bagsText(offer);
  const fresh = freshness(offer, ctx, false);
  const link = viewLink(offer);
  const dirs = offer.directions.map((d, i) => {
    const st = stopsText(d, airports);
    return {
      airline: offer.airline,
      numbers: `${d.segments.map((s) => s.flight_no).join(' · ')} · ${i === 0 ? 'Out' : 'Back'}`,
      depart: { main: fmtTime(d.dep), sub: `${d.from} · ${fmtDay(localDate(d.dep))}` },
      arrive: { main: fmtTime(d.arr), sub: `${d.to} · ${fmtDay(localDate(d.arr))}` },
      stops: st,
      journey: fmtDuration(d.journey_min),
    };
  });
  return {
    id: offer.id,
    tag,
    directions: dirs,
    bags,
    source: { main: fresh.main, sub: fresh.sub, link, sample: fresh.sample },
    fare: {
      main: fmtMoney(offer.total),
      sub: `Fare ${fmtMoney(offer.fare_total)}`,
      old: priceChange ? fmtMoney(priceChange.before) : '',
      delta: delta === null ? '' : `${delta >= 0 ? '+' : '−'}${fmtMoney(Math.abs(delta))} vs. current`,
      choosable,
    },
  };
}

/** Flights table: the current plan's flight, then (on request) the other shown plans' flights. */
export function flightTable(plan, plans, ctx) {
  const changes = new Map((ctx.priceChanges || []).map((c) => [c.id, c]));
  const current = flightBody(plan.flight, 'Current', ctx, null, false, changes.get(plan.flight.id));
  const others = swapOptions(plan, plans, 'flight', ctx.staysFor).map((o) =>
    flightBody(o.offer, `In ${o.in_plans.join(', ')}`, ctx, o.delta, true, changes.get(o.offer.id)));
  return { current, others };
}

/** "private bathroom", or "private bathroom (assumed, hotel)" when the source didn't say (decision #39). */
export function bathroomText(offer) {
  if (offer.bathroom_assumed) return 'private bathroom (assumed, hotel)';
  return known(offer.room.bathroom) ? `${offer.room.bathroom} bathroom` : 'bathroom not stated';
}

function stayRow(offer, tag, ctx, delta, choosable) {
  const fresh = freshness(offer, ctx, false);
  const anchorText = known(offer.minutes_to_anchor)
    ? `${offer.minutes_to_anchor} min ${offer.anchor_mode === 'walk' ? 'walk' : 'by transit'}`
    : 'Unknown';
  const room = offer.room;
  return {
    id: offer.id,
    tag,
    stay: { main: offer.name, sub: offer.type },
    area: offer.area,
    to_anchor: { main: anchorText, sub: known(offer.terrain_note) ? offer.terrain_note : '' },
    reviews: reviewText(offer),
    room: { main: room.type, sub: [known(room.beds) ? room.beds : null, bathroomText(offer)].filter(Boolean).join(' · ') },
    cancellation: cancellationText(offer),
    source: { main: fresh.main, sub: fresh.sub, link: viewLink(offer), sample: fresh.sample, no_link: offer.unlinked_test_mode ? NO_LINK_TEST_TEXT : '' },
    total: {
      main: fmtMoney(offer.total),
      // Per night incl. taxes, so it agrees with the total beside it (review D-06).
      sub: `${fmtMoney(offer.total / offer.nights)} a night` + (offer.fees_known ? '' : ' · excl. possible local fees'),
      delta: delta === null ? '' : `${delta >= 0 ? '+' : '−'}${fmtMoney(Math.abs(delta))} vs. current`,
      choosable,
    },
  };
}

export function stayTable(plan, plans, ctx) {
  const current = stayRow(plan.stay, 'Current', ctx, null, false);
  const others = swapOptions(plan, plans, 'stay', ctx.staysFor).map((o) => stayRow(o.offer, `In ${o.in_plans.join(', ')}`, ctx, o.delta, true));
  return { current, others, nights: plan.stay.nights };
}

// ---- Breakdown and Book ----------------------------------------------------

export function breakdownRows(plan) {
  return [
    { item: 'Flights, fare incl. taxes', amount: fmtMoney(plan.flight.fare_total) },
    { item: 'Bags', amount: plan.flight.bags.status === 'estimated' ? `${fmtMoney(plan.flight.bags.total)} estimated` : fmtMoney(plan.flight.bags.total) },
    { item: `Stay, ${plan.stay.nights} nights incl. taxes`, amount: fmtMoney(plan.stay.total) + (plan.stay.fees_known ? '' : ' (excl. possible local fees)') },
    { item: 'Transfers, food, activities', amount: 'Not included' },
  ];
}

/** Book table (R12, AC27): flight first, one link per part, new tab. */
export function bookRows(plan, brief) {
  const fl = bookLink(plan.flight);
  const st = bookLink(plan.stay);
  return [
    { part: `Flight · ${plan.flight.airline}`, order: 'First — fares move faster', link: fl },
    { part: `Stay · ${plan.stay.name}`, order: `Second, for ${fmtDateRange(plan.stay.check_in_date, plan.stay.check_out_date)}`, link: st, no_link: st ? '' : NO_LINK_TEST_TEXT },
  ];
}

/** Shown instead of a link on a stay kept in test mode (ITINERA_ALLOW_UNLINKED_STAYS). */
export const NO_LINK_TEST_TEXT = 'No booking link (test mode)';

export const R13_LABEL = 'Flight + stay, combined by Itinera — booked separately with each provider';
export const BOOK_NOTE = 'Booked separately with each provider. Confirm the final price on their site; Itinera never takes payment.';
export const FOOTER_NOTE = "Prices and availability aren't guaranteed. Confirm the final price with each provider.";
export const TOTALS_NOTE = "Totals: flights including bags (estimated where the source doesn't say) plus the stay including taxes. Airport transfers, food and activities aren't included.";

// ---- Notes and How we picked -------------------------------------------------

export function noteText(note, brief) {
  switch (note.code) {
    case 'overnight_fallback': return 'No daytime flights on this route; showing overnight options.';
    case 'repicked': return 'A live check changed a price, so we re-picked the plans.';
    case 'live_failed': return `Built from saved prices; ${note.source} didn't respond.`;
    case 'no_faster': return 'No faster flight saves 2 hours or more.';
    case 'no_closer': return brief.budget && brief.budget.amount
      ? `No stay is 10 minutes closer to ${brief.anchor.value} within your budget.`
      : `No stay is 10 minutes closer for up to ${Math.round(((note.cap_ratio || 1.3) - 1) * 100)}% more.`;
    case 'over_budget': return `Over your budget by ${fmtMoney(note.amount)}`;
    default: return '';
  }
}

/** Plain words for a toggle suspended by the overnight fallback (review D-05). */
const SUSPENDED_TEXT = { no_overnight: 'No overnight flights was relaxed: no daytime flights on this route.' };

export function howWePicked(result) {
  const c = result.counts;
  const assumed = result.bathroom_assumed || 0;
  return {
    summary: [
      `We looked at ${c.flights.looked} flights and ${c.stays.looked} stays.`,
      `${c.flights.passed} flights and ${c.stays.passed} stays passed every check.`,
      // Decision #39: say when the bathroom check rested on the property type.
      ...(assumed ? [`${assumed} of those stays: bathroom assumed private (hotel), because the source doesn't say.`] : []),
    ],
    rows: result.dropped.map((d) => ({ check: d.label, dropped: d.count })),
    rules: `Rules ${result.config_version}.` + result.suspended_toggles.map((t) => ` ${SUSPENDED_TEXT[t] || `${t} was relaxed.`}`).join('')
      + (result.unlinked_test_mode ? ' Test mode: stays without a booking link are kept (the "no link" check is off for stays).' : ''),
  };
}

/** R8: "Nonstop only ruled out every flight." (design §8). */
export function blockingSentence(blocking) {
  if (!blocking) return '';
  return `${blocking.name} ruled out every ${blocking.kind}.`;
}

/** Relaxations table rows (R8, design §4.4): Try · Plans · From. */
export function relaxationRows(relaxations) {
  return relaxations.map((r) => ({ id: r.id, try: r.label, plans: String(r.plans), from: fmtMoney(r.from), apply: r.apply }));
}

/** How each relaxation reads once applied: "Showing plans with 1 stop allowed" (design §4.4, review D-09). */
const RELAXED_TEXT = {
  nonstop_off: '1 stop allowed',
  overnight_off: 'overnight flights allowed',
  depart_after_off: 'any departure time',
  arrive_before_off: 'any arrival time',
  walkable_off: 'stays up to 30 min from {anchor}',
  free_cancel_off: 'non-refundable stays allowed',
  separate_beds_off: 'any bed setup',
  s1_45: 'stays up to 45 min from {anchor}',
  s2_75: 'reviews from 7.5 / 10',
};

/** The note after "Try this", without the Undo control the page adds. */
export function relaxedNote(ids, brief) {
  const parts = ids.map((id) => (RELAXED_TEXT[id] || id).replace('{anchor}', brief.anchor.value));
  return parts.length ? `Showing plans with ${parts.join(' and ')}` : '';
}

export function titleFor(count) {
  return ['No plan passes every check.', 'One good way to go.', 'Two good ways to go.', 'Three good ways to go.'][count];
}
