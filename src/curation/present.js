// Present: turn engine results into table view models (spec R7, R14; design §5).
//
// These functions return plain data (rows and cells of strings), not HTML,
// so the copy and the minimum columns can be unit-tested (AC18, AC21, AC29)
// and the UI stays a thin renderer.

import { known, fmtMoney, fmtDuration, fmtTime, fmtDay, fmtShortDate, fmtDateRange, timeOfDayMin, localDate, clockToMin, fmtAge, minutesBetween } from './time.js';
import { priceLabel, viewLink, bookLink, hotelLink, cityKeyName, SAMPLE_LABEL, priceKeyLine, keyTypeOf, ageMin } from './labels.js';
import { failName, hasScore, sleepsUnstated } from './checks.js';
import { partySize } from './normalize.js';
import { swapOptions } from './pick.js';
import { wishName, wishNoun, wishConfirm, wishIf } from './checks.js';
import { prefLines } from './prefs.js';
import { nearAreaText, inSpread } from './style.js';

import { CABIN_NAMES, CLOSEST_HEADER } from './options.js';
import { limitState, blockedKind } from './limits.js';

// ---- Small text helpers ----------------------------------------------------

export function stopsText(dir, airports) {
  if (dir.stops === 0) return { main: 'Nonstop', sub: '' };
  const l = dir.layovers[0];
  const city = airports[l.airport] ? airports[l.airport].city : l.airport;
  return { main: `${dir.stops} · ${city}`, sub: fmtDuration(l.minutes) };
}

/**
 * Loop 9c: the minutes we show for a stay. While Walkable is checked
 * (`walk_shown`), always the walk; otherwise the quicker of walk and transit (S1).
 */
export function anchorMinutes(stay) {
  if (inSpread(stay)) return { min: 'missing', mode: null, transit: null }; // RESORT-1: no centre to measure to
  if (stay.walk_shown) return { min: stay.walk_min, mode: 'walk', transit: stay.not_walkable && known(stay.transit_min) ? stay.transit_min : null };
  return { min: stay.minutes_to_anchor, mode: stay.anchor_mode, transit: null };
}

/** Where we measure to, by name ("Chiado"). */
export function anchorName(brief) {
  return (brief.anchor || {}).value;
}

/**
 * R61: when the traveler named the place another way ("touristy areas",
 * "city center"), say what we measured to, so the minutes aren't read as
 * minutes to somewhere else: 'Chiado = the centre / main sights; you said "touristy areas"'.
 */
export function anchorAbout(brief) {
  const a = brief.anchor || {};
  const said = typeof a.said === 'string' ? a.said.trim() : '';
  if (!said || !a.value || said.replace(/^the /i, '').toLowerCase() === String(a.value).toLowerCase()) return '';
  return `${a.value} = the centre / main sights; you said "${said}"`;
}

/**
 * The chip (R61, AC126c): 'Walk to Chiado · up to 10 min (you said "very walkable")',
 * '… · up to 15 min' with the default, '… · up to 20 min (you set it)' after a pick.
 */
export function walkChipText(brief, config) {
  const w = brief.toggles.walkable || {};
  const why = w.mark === 'set' ? ' (you set it)' : w.said ? ` (you said "${w.said}")` : '';
  if (w.transit_ok) return `Within ${config.stay_checks.S1_max_minutes_to_anchor} min of ${brief.anchor.value} by transit${why}`;
  const min = Number.isFinite(w.max_walk_min) ? w.max_walk_min : config.toggles.walkable_max_walk_min;
  return `Walk to ${brief.anchor.value} · up to ${min} min${why}`;
}

/** The presets the walk chip's menu offers (AC126c); no number input. */
export const WALK_PRESETS = [5, 10, 15, 20, 30];

/**
 * The walk chip's menu rows (R61-F1, AC126c): the presets, the trip's own value
 * as its own row when it isn't one, then transit and no check. Each row says
 * what it sets on toggles.walkable; a pick is the traveler's (mark "set", hard).
 */
export function walkMenuItems(brief, config) {
  const w = brief.toggles.walkable || {};
  const usual = config.toggles.walkable_max_walk_min;
  const cur = w.on && !w.transit_ok ? (Number.isFinite(w.max_walk_min) ? w.max_walk_min : usual) : null;
  const quote = w.mark !== 'set' && w.said ? ` (you said "${w.said}")` : '';
  const mins = [...new Set([...WALK_PRESETS, ...(cur !== null ? [cur] : [])])].sort((a, b) => a - b);
  const rows = mins.map((n) => ({
    label: `Up to ${n} min walk${n === usual ? ' (our usual)' : ''}${n === cur ? quote : ''}`,
    current: n === cur,
    value: { on: true, max_walk_min: n, transit_ok: false, strength: 'hard' },
  }));
  rows.push({ label: `Up to ${config.stay_checks.S1_max_minutes_to_anchor} min by transit`, current: Boolean(w.on && w.transit_ok), value: { on: true, transit_ok: true, strength: 'hard' } });
  rows.push({ label: 'Any distance (no walk check)', current: !w.on, value: { on: false, transit_ok: false } });
  return rows;
}

/** Loop 5 (R33, L4-D7): minutes to the anchor are our map estimate, so they read "about". */
export function stayDistanceText(stay, anchor) {
  const { min, mode, transit } = anchorMinutes(stay);
  // RESORT-1: a trip spread over an island or a coast: the beach or area it is in, never minutes to a centre.
  if (inSpread(stay)) return nearAreaText(stay);
  if (!known(min)) return 'Distance unknown';
  // R61: a stay let in by transit still says how far the walk is.
  if (transit !== null) return `about ${min} min walk, about ${transit} min by transit to ${anchor}`;
  return mode === 'walk'
    ? `about ${min} min walk to ${anchor}`
    : `about ${min} min by transit to ${anchor}`;
}

/** A terrain note worth showing ("steep climb"); a note that only says "estimate" is covered by "our estimate". */
export function terrainNote(stay) {
  return known(stay.terrain_note) && !/estimate/i.test(stay.terrain_note) ? stay.terrain_note : '';
}

/** How we pick, "Time to your place" row (R33). Mirrors lib/geo.ts. */
export const TIME_TO_PLACE_TEXT = 'Our estimate from the map: straight-line distance × 1.3 at walking pace (4.8 km/h); transit adds 8 min for the walk to the stop and the wait. Not from the hotel.';

/** Loop 5 (R33, L4-D9): bags we estimate at $0 (carry-on only on a full-service carrier). */
export const isZeroBagEstimate = (flight) => flight.bags.status === 'estimated' && flight.bags.total === 0;
export const ZERO_BAGS_TEXT = 'Carry-on only, $0 (our estimate)';

export function bagsText(flight) {
  if (isZeroBagEstimate(flight)) return { main: ZERO_BAGS_TEXT, sub: '' };
  if (flight.bags.status === 'estimated') return { main: `${fmtMoney(flight.bags.total)} estimated`, sub: 'Fare excl. bags' };
  return { main: fmtMoney(flight.bags.total), sub: 'From the airline' };
}

export function cancellationText(stay) {
  if (!stay.cancellation.free) return 'Non-refundable';
  return known(stay.cancellation.deadline) ? `Free until ${fmtShortDate(stay.cancellation.deadline)}` : 'Free cancellation';
}

/**
 * Hotel class as the source lists it (R21): "4★ (as listed on LiteAPI)", or
 * "Class not listed". Itinera never estimates a class; stars are not reviews.
 */
export function classText(stay) {
  return known(stay.stars) ? `${stay.stars}★ (as listed on ${stay.source})` : 'Class not listed';
}

/**
 * D-3: the same label split for narrow table cells: main "4★", sub "as listed
 * on LiteAPI" (a small grey subline), so the cell doesn't wrap to 3 lines on a
 * phone. "Class not listed" stays one line. The source is still shown.
 */
export function classCell(stay) {
  return known(stay.stars) ? { main: `${stay.stars}★`, sub: `as listed on ${stay.source}` } : { main: 'Class not listed', sub: '' };
}

/** Short class for the More comfort "why" cell: "5★", or "class not listed". */
const shortClass = (stars) => (known(stars) ? `${stars}★` : 'class not listed');
const score10 = (n) => (Number.isFinite(n) ? `${n.toFixed(1)}/10` : 'no score');

export function reviewText(stay) {
  // STAY-1: a hotel with no score is shown, and says so.
  const n = Number.isFinite(stay.review.count) ? `${stay.review.count.toLocaleString('en-US')} reviews` : '';
  return hasScore(stay) ? { main: `${stay.review.score} / ${stay.review.scale}`, sub: n } : { main: 'No score', sub: n };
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
  // Decision #65: what an alternative misses comes first (the layout call's checked line, else ours).
  if (plan.caveat_line) w.push(plan.caveat_line);
  else w.push(...(plan.caveats || []));
  // R25: a wish the source doesn't state, let in by the traveler or the fallback.
  for (const wish of s.unconfirmed || []) w.push(notConfirmedText(wish));
  for (const line of s.missed_text || []) w.push(line); // RESORT-2
  // PM-10: children searched and priced as adults (Ignav's child search is thin).
  if (f.children_as_adults) w.push(childAsAdultShort(Number.isFinite(opts.children) ? opts.children : 1));
  // R24: a plan that only exists because F3 or F4 was relaxed says so, with the
  // fact. Measured against the default rules (opts.config = the PM's config,
  // not the relaxed copy), so these can't appear in a plan built on the defaults.
  if (opts.config) {
    const fc = opts.config.flight_checks;
    const city = (code) => (opts.airports && opts.airports[code] ? opts.airports[code].city : code);
    // R45: a journey over the default F2 limit (only after "Allow journeys up to 2× the fastest").
    f.directions.forEach((d, i) => {
      const fastest = (f.fastest_journey_min || [])[i];
      const limit = Number.isFinite(fastest) ? fc.F2_max_journey_ratio * fastest : Infinity;
      if (d.journey_min > limit) w.push(`Journey ${fmtDuration(d.journey_min)}, longer than our usual limit (${fc.F2_max_journey_ratio} × the fastest, ${fmtDuration(Math.round(limit))})`);
    });
    for (const d of f.directions) {
      for (const l of d.layovers) {
        if (l.minutes > fc.F3_max_layover_min) w.push(`${Math.floor(l.minutes / 60)} h ${String(l.minutes % 60).padStart(2, '0')} min connection in ${city(l.airport)}`);
      }
      if (timeOfDayMin(d.dep) < clockToMin(fc.F4_earliest_departure)) w.push(`Leaves ${city(d.from)} at ${d.dep.slice(11, 16)}`);
      if (timeOfDayMin(d.arr) < clockToMin(fc.F4_earliest_arrival)) w.push(`Lands in ${city(d.to)} at ${d.arr.slice(11, 16)}`);
    }
  }
  // R61: let in only by transit.
  if (s.not_walkable && known(s.walk_min)) w.push(`Not walkable: about ${s.walk_min} min walk to ${opts.anchor || 'the center'}`);
  if (f.bags.status === 'estimated' && !isZeroBagEstimate(f)) w.push('Fare excl. bags'); // R33: not at $0
  if (!s.fees_known) w.push('Excl. possible local fees');
  if (!s.cancellation.free) w.push('Non-refundable');
  if (f.directions.some((d) => timeOfDayMin(d.arr) >= 22 * 60)) w.push('Lands after 10 pm');
  if (!opts.hideOvernight && f.directions.some((d) => d.overnight)) w.push('Overnight flight');
  if (f.price_type === 'estimate' || s.price_type === 'estimate') w.push('Ranked on estimated prices');
  return w;
}

/** "+$82" or "−$30": the difference from Lowest price (decision #65: a near miss can cost less). */
const signedDelta = (d) => `${d < 0 ? '−' : '+'}${fmtMoney(Math.abs(d))}`;

/**
 * Decision #65: the why line of a closest plan (1- and 2-city). The first plan
 * misses the fewest checks, not always the lowest total, so it never says "Lowest".
 */
/** Join "Good to know" items; a sentence's own full stop is dropped before the separator. */
export const joinItems = (items, sep) => items.map((x, i) => (i < items.length - 1 ? x.replace(/\.$/, '') : x)).join(sep);

/**
 * Polish 5: a plan's caveats lead "Good to know" on their own line (cav), the
 * rest follows (rest). A closest-mode column whose caveats match the first
 * column's says "Same" instead of repeating them (R30, cavSame).
 */
export function caveatSplit(plan, items, first, i) {
  const n = plan.caveat_line ? 1 : (plan.caveats || []).length;
  if (!n) return {};
  const same = i > 0 && plan.closest && first && JSON.stringify(first.caveats || []) === JSON.stringify(plan.caveats || []) && !plan.caveat_line && !first.caveat_line;
  return { cav: items.slice(0, n), rest: items.slice(n), cavSame: Boolean(same), base: first ? first.label : '' };
}

export function closestWhy(plan) {
  const n = plan.caveats.length;
  if (plan.key === 'cheapest') return `Comes closest: it misses ${n} check${n === 1 ? '' : 's'}.`;
  return `${signedDelta(plan.delta)}: also close, ${n} caveat${n === 1 ? '' : 's'}`;
}

/** "Why this one" (spec §4): one fact plus a price. */
export function whyText(plan, brief, airports) {
  // Roadmap #2: an alternative says its trade-off against Lowest price, built from the data.
  if (plan.tradeoff && !plan.closest) return plan.tradeoff.line;
  // PLAN-1 (Kamal: "The Plan page is blank"): a plan with one part swapped (the traveler's own picks, swapPart) keeps
  // its key but none of the named plan's facts (comfort, saving_min, closer_min): it is their own pairing. Reading
  // plan.comfort.stars on a swapped "more_comfort" threw and left Your plan blank.
  if (plan.swapped && !plan.closest) return plan.delta ? `${signedDelta(plan.delta)}: your own pairing` : 'Your own pairing';
  // R30: the saving is out plus back, which travelers read as one way unless told.
  if (plan.key === 'fastest' && Number.isFinite(plan.saving_min)) return `${signedDelta(plan.delta)}: ${fmtDuration(plan.saving_min)} less travel, both ways combined`;
  if (plan.key === 'best_located' && Number.isFinite(plan.closer_min)) return `${signedDelta(plan.delta)}: ${plan.closer_min} min closer to ${brief.anchor.value}`;
  if (plan.key === 'more_comfort' && plan.comfort) {
    // R18: "+$900: 5★, 9.0/10 vs 4★, 8.6/10"; same class: "+$200: 9.3/10 vs 8.6/10, both 4★".
    const c = plan.comfort;
    const sameClass = shortClass(c.stars) === shortClass(c.base_stars);
    if (sameClass) {
      const both = known(c.stars) ? `both ${c.stars}★` : 'class not listed for either';
      return `${signedDelta(plan.delta)}: ${score10(c.score)} vs ${score10(c.base_score)}, ${both}`;
    }
    return `${signedDelta(plan.delta)}: ${shortClass(c.stars)}, ${score10(c.score)} vs ${shortClass(c.base_stars)}, ${score10(c.base_score)}`;
  }
  // Decision #65: the other alternatives.
  if (plan.key === 'upgrade') return `${signedDelta(plan.delta)}: ${CABIN_NAMES[plan.cabin] || 'a better cabin'} both ways`;
  if (plan.key === 'nonstop') return `${signedDelta(plan.delta)}: nonstop both ways`;
  if (plan.key === 'free_cancel') return `${signedDelta(plan.delta)}: free cancellation on the stay`;
  if (plan.closest) return closestWhy(plan);
  if (plan.runner_up) return `${signedDelta(plan.delta)}: the next lowest total, ${plan.flight.id === plan.base_flight_id ? 'another stay' : plan.stay.id === plan.base_stay_id ? 'another flight' : 'another flight and stay'}`;
  const gives = [];
  const out = plan.flight.directions[0];
  if (out.stops > 0) {
    const l = out.layovers[0];
    const city = airports[l.airport] ? airports[l.airport].city : l.airport;
    gives.push(`${out.stops} stop, ${fmtDuration(l.minutes)} in ${city}`);
  }
  if (known(anchorMinutes(plan.stay).min) && anchorMinutes(plan.stay).min > 10) gives.push(stayDistanceText(plan.stay, anchorName(brief)));
  if (!plan.stay.cancellation.free) gives.push('non-refundable stay');
  // Designer loop-1 copy: "Lowest total. Trade-off: <fact>."
  if (gives.length) return `Lowest total. Trade-off: ${gives.join('; ')}.`;
  // Nothing given up: still state one checkable fact with a number (AC18).
  const stops = plan.flight.stops_max === 0 ? 'nonstop' : `${plan.flight.stops_max} stop`;
  return `Lowest total: ${[stops, stayDistanceText(plan.stay, anchorName(brief))].filter(Boolean).join(', ')}.`;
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
  const badge = priceBadge(offer, ctx);
  return compact ? { main: label.compact, sub: '', label, sample, badge } : { main: label.main, sub: label.sub, label, sample, badge };
}

/** Roadmap #4: whose number a price is: the site's, or Itinera's own for an estimate. */
export const priceSource = (offer) => (offer.price_type === 'estimate' ? 'Itinera' : offer.source);

/** Roadmap #4: "Live, Ignav, 4 min ago" / "Cached, Aviasales, up to 48 h old"; sample data says "Sample", never "Live". */
export function priceBadge(offer, ctx) {
  if (ctx.sample) return `Sample, ${offer.source}`;
  return priceLabel(offer, ctx.now, ctx.config).badge;
}

/** Short lower-case phrase for "As if: …" in sample mode: "flight seen 3 h ago", "flight checked live 12 min ago" (R32). */
function shortFreshness(offer, ctx) {
  return priceLabel(offer, ctx.now, ctx.config).short;
}

/** R32: the key line under the comparison, for the price types on the page. */
export function comparisonKeyLine(plans, ctx) {
  return priceKeyLine(plans.flatMap((p) => [keyTypeOf(priceLabel(p.flight, ctx.now, ctx.config)), keyTypeOf(priceLabel(p.stay, ctx.now, ctx.config))]));
}

/**
 * R43 (PM-9): a refundable offer at the same hotel as a non-refundable plan stay:
 * same source and hotel_id, the same stay window (the plan flight's good stays,
 * so it passed every check still on) and the same number of rooms, costing more.
 * Returns { extra, deadline } or null. Changes no plan, total or ranking.
 */
export function refundableAtSameHotel(plan, staysFor) {
  const s = plan.stay;
  if (s.cancellation.free || !known(s.hotel_id) || typeof staysFor !== 'function') return null;
  const same = (staysFor(plan.flight) || []).filter((o) => o.id !== s.id && o.source === s.source && o.hotel_id === s.hotel_id
    && o.room.rooms === s.room.rooms && o.cancellation.free && Math.round(o.total) > Math.round(s.total));
  if (!same.length) return null;
  const best = same.reduce((a, b) => (b.total < a.total ? b : a));
  return { extra: Math.round(best.total) - Math.round(s.total), deadline: known(best.cancellation.deadline) ? best.cancellation.deadline : null };
}

/** R43 sub line (L7-D1): "+$50 for a refundable rate here, free to cancel until Feb 18". */
export function refundableText(refund) {
  if (!refund) return '';
  return `+${fmtMoney(refund.extra)} for a refundable rate here${refund.deadline ? `, free to cancel until ${fmtShortDate(refund.deadline)}` : ''}`;
}

/** R43 cell: main "No" with the same-hotel refundable fact as its sub (L7-D1). */
export function cancelCell(stay, refund) {
  if (stay.cancellation.free) return { main: known(stay.cancellation.deadline) ? `Yes, until ${fmtShortDate(stay.cancellation.deadline)}` : 'Yes' };
  return refund ? { main: 'No', sub: refundableText(refund) } : { main: 'No' };
}

/**
 * R30 (L4-D2): what an alternative changes against Lowest price (plans[0]),
 * as its column header sub-line. Empty for Lowest price itself.
 */
export function differsText(plan, base) {
  if (plan === base) return '';
  const flight = plan.flight.id !== base.flight.id;
  const stay = plan.stay.id !== base.stay.id;
  if (flight && stay) return 'Other flight and stay';
  if (flight) return 'Other flight, same stay';
  if (stay) return 'Same flight, other stay';
  return '';
}

// ---- Plan comparison (one column per plan) --------------------------------

/**
 * ctx = { brief, config, airports, now, sample, priceChanges }
 * Returns { columns: [{ key, label, sub }], rows: [{ id, label, cells: [{ main, sub, sub2, old, same }] }] }
 */
export function comparisonTable(plans, ctx) {
  const { brief, airports } = ctx;
  const n = partySize(brief);
  const changed = new Map((ctx.priceChanges || []).map((c) => [c.id, c]));
  const cell = (fn) => plans.map(fn);
  // "Overnight flight" only tells plans apart when some plan has a daytime flight.
  const isOvernight = (p) => p.flight.directions.some((d) => d.overnight);
  const hideOvernight = Boolean(ctx.overnightFallback) || plans.every(isOvernight);
  // R30 (L4-D2): a Details cell for a part an alternative shares with Lowest price reads "Same…" in ash.
  const base = plans[0];
  const same = (p, part) => p !== base && p[part].id === base[part].id;
  const sameOr = (p, part, full) => (same(p, part) ? { main: 'Same', sub: '', same: true } : full());

  // Plan table fix (Designer `plan-table-fix.md`, decision #51): one table read
  // top to bottom: cost → why → the flight → the stay → what to watch → when we
  // checked prices. The page puts the "See this plan" buttons in a footer row.
  // Roadmap #4: each price line names its source too ("Flight price: checked live 4 min ago · Ignav").
  const pricePart = (offer, whose) => `${freshness(offer, ctx, true).main.replace(/^(Flight|Stay):/, `${whose} price:`)} · ${priceSource(offer)}`;
  const rows = [
    { id: 'total', label: `Total for ${n}`, cells: cell((p) => {
      const c = changed.get(p.flight.id);
      return {
        main: fmtMoney(p.total),
        sub: n > 1 ? `${fmtMoney(p.per_person)} each` : '',
        sub2: p.key === 'cheapest' && ctx.overBudget ? `Over your budget by ${fmtMoney(ctx.overBudget)}` : '',
        old: c ? fmtMoney(p.total - (c.after - c.before)) : '',
      };
    }) },
    { id: 'why', label: 'Why this one', cells: cell((p) => ({ main: whyText(p, brief, airports), tradeoff: p.closest ? null : p.tradeoff || null })) },
    { id: 'flight', label: 'Flight', cells: cell((p) => {
      const [o, b] = p.flight.directions;
      const stops = p.flight.stops_max === 0 ? 'nonstop' : `${p.flight.stops_max} stop`;
      // The offer's own airline(s), from every segment: "mixed airlines" when they differ (R62 follow-up).
      const airline = offerAirline(p.flight);
      if (same(p, 'flight')) return { main: 'Same flight', sub: `${airline}, ${stops}`, same: true };
      return { main: `${airline.charAt(0).toUpperCase()}${airline.slice(1)}, ${stops}`, sub: `${fmtDuration(o.journey_min)} out${b ? ` · ${fmtDuration(b.journey_min)} back` : ''}` };
    }) },
    { id: 'bags', label: 'Bags', cells: cell((p) => sameOr(p, 'flight', () => ({
      main: isZeroBagEstimate(p.flight) ? ZERO_BAGS_TEXT : p.flight.bags.status === 'estimated' ? `${fmtMoney(p.flight.bags.total)} estimated` : `${fmtMoney(p.flight.bags.total)} from the airline`,
    }))) },
    { id: 'stay', label: 'Stay', cells: cell((p) => (same(p, 'stay')
      ? { main: 'Same stay', sub: p.stay.name, same: true }
      // R61: with Walkable on, lead with the walk, as the Plan page Stay row does ("about 9 min walk to Chiado"; R33 keeps "about").
      : { main: p.stay.name, sub: p.stay.walk_shown ? `about ${p.stay.walk_min} min walk to ${anchorName(brief)}` : stayDistanceText(p.stay, anchorName(brief)) })) },
    { id: 'class', label: 'Hotel class', cells: cell((p) => sameOr(p, 'stay', () => ({ ...classCell(p.stay), muted: !known(p.stay.stars) }))) },
    { id: 'reviews', label: 'Reviews', cells: cell((p) => sameOr(p, 'stay', () => (hasScore(p.stay) ? { main: `${p.stay.review.score10.toFixed(1)}`, sub: `(${(p.stay.review.count || 0).toLocaleString('en-US')})` } : { main: 'No score' }))) },
    { id: 'cancel', label: 'Free cancellation', cells: cell((p) => sameOr(p, 'stay', () => cancelCell(p.stay, refundableAtSameHotel(p, ctx.staysFor)))) },
    { id: 'warnings', label: 'Good to know', cells: cell((p, i) => { const w = planWarnings(p, { hideOvernight, config: ctx.baseConfig, airports, anchor: anchorName(ctx.brief), children: childCount(ctx.brief) }); return { main: w.length ? joinItems(w, ', ') : 'None', muted: w.length === 0, ...caveatSplit(p, w, plans[0], i) }; }) },
    // R32: the last fact row; each line names whose price it is, so it can't read as a flight detail.
    { id: 'prices', label: 'Prices checked', cells: cell((p) => {
      if (ctx.sample) return { main: 'Sample data', sub: `As if: ${shortFreshness(p.flight, ctx)}, ${shortFreshness(p.stay, ctx)}` };
      return { main: pricePart(p.flight, 'Flight'), sub: pricePart(p.stay, 'Stay') };
    }) },
  ];
  return { columns: plans.map((p) => ({ key: p.key, label: p.label, sub: differsText(p, plans[0]) })), rows };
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
      // R62 bug fix: each direction names its own airline(s), not the outbound's.
      airline: directionAirline(d),
      // plan-table-fix §5: the direction leads ("Out · TP 202 · UA 65").
      numbers: `${i === 0 ? 'Out' : 'Back'} · ${d.segments.map((s) => s.flight_no).join(' · ')}`,
      depart: { main: fmtTime(d.dep), sub: `${d.from} · ${fmtDay(localDate(d.dep))}` },
      arrive: { main: fmtTime(d.arr), sub: `${d.to} · ${fmtDay(localDate(d.arr))}` },
      stops: st,
      // #65: the short row's stop line ("1 stop via Newark", "nonstop").
      via: d.stops === 0 ? 'nonstop' : `${stopsWord(d.stops)}${d.layovers[0] ? ` via ${cityText(d.layovers[0].airport, airports)}` : ''}`,
      journey: fmtDuration(d.journey_min),
    };
  });
  return {
    id: offer.id,
    tag,
    directions: dirs,
    bags,
    source: { main: fresh.main, sub: fresh.sub, link, sample: fresh.sample, badge: fresh.badge },
    fare: {
      main: fmtMoney(offer.total),
      // L4-D10: no "Fare $X" line when it repeats the amount above it.
      sub: fmtMoney(offer.fare_total) === fmtMoney(offer.total) ? '' : `Fare ${fmtMoney(offer.fare_total)}`,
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
  // #65: each other flight carries its own timeline, opened from its short row.
  const others = swapOptions(plan, plans, 'flight', ctx.staysFor).map((o) => ({
    ...flightBody(o.offer, `In ${o.in_plans.join(', ')}`, ctx, o.delta, true, changes.get(o.offer.id)),
    timeline: flightTimeline(o.offer, ctx),
  }));
  // R62: the plan's own flight reads as a timeline; `current` keeps its fare, bags and price facts.
  return { current, others, headers: flightHeaders(ctx), timeline: flightTimeline(plan.flight, ctx) };
}

// ---- R62: the plan's flight as a timeline ------------------------------------

/**
 * R62 bug fix: the airline of one direction, from its own segments. One name
 * when every segment is flown by the same airline, "mixed airlines" when not.
 */
export function directionAirline(dir) {
  const names = [...new Set(dir.segments.map((s) => (known(s.airline) ? s.airline : s.carrier)).filter(known))];
  if (!names.length) return 'airline not listed';
  return names.length === 1 ? names[0] : 'mixed airlines';
}

/** The whole offer's airline: one name when both directions agree, else "mixed airlines" (R62 bug fix). */
export function offerAirline(offer) {
  const names = [...new Set(offer.directions.map(directionAirline))];
  return names.length === 1 ? names[0] : 'mixed airlines';
}

/** "Newark (EWR)", or just "EWR" when we don't know the airport. */
const airportText = (code, airports) => (airports && airports[code] ? `${airports[code].city} (${code})` : code);
const cityText = (code, airports) => (airports && airports[code] ? airports[code].city : code);
/** 300 → "5 h", 330 → "5 h 30 m": a rule's limit reads like the traveler would say it. */
const limitText = (min) => (min % 60 === 0 ? `${min / 60} h` : fmtDuration(min));
const stopsWord = (n) => (n === 0 ? 'nonstop' : `${n} stop${n === 1 ? '' : 's'}`);
const dayTime = (local) => `${fmtDay(localDate(local))} · ${fmtTime(local)}`;

/** "United UA 1288", or just "UA 1288" when the airline is only its code. */
function flightName(seg) {
  const no = known(seg.flight_no) ? seg.flight_no : '';
  const airline = known(seg.airline) ? seg.airline : '';
  if (!airline || no.startsWith(`${airline} `) || no === airline) return no || airline || 'Flight';
  return no ? `${airline} ${no}` : airline;
}

/**
 * R62 (AC128): what a traveler should know about one connection: changing
 * airports, changing terminals, waiting past midnight, and a layover only
 * allowed because the traveler relaxed our usual limit.
 */
export function layoverNotes(layover, inSeg, outSeg, ctx) {
  const notes = [];
  if (layover.airport_change || inSeg.to !== outSeg.from) notes.push(`change airports: ${inSeg.to} → ${outSeg.from}`);
  else if (layover.terminal_change) notes.push('change terminals');
  if (localDate(outSeg.dep) > localDate(inSeg.arr)) notes.push('overnight');
  // Measured against the PM's default rules (baseConfig), like planWarnings: only a relaxed F3 shows it.
  const base = (ctx.baseConfig || ctx.config || {}).flight_checks;
  if (base && Number.isFinite(base.F3_max_layover_min) && layover.minutes > base.F3_max_layover_min) {
    notes.push(`longer than our usual ${limitText(base.F3_max_layover_min)}`);
  }
  return notes;
}

/**
 * R62 (AC127–AC129): one table per direction, one row per event in order:
 * Depart · Arrive · Layover · Depart · Arrive. Every Depart and Arrive row
 * carries its day, so a date change is never hidden behind "+1".
 * Row = { step, when, airport, terminal, details, kind: 'depart'|'arrive'|'layover'|'stop' }.
 * The fare, bags and price facts follow once, under the last direction:
 * one ticket covers the round trip, so its fare is shown once.
 */
export function flightTimeline(offer, ctx) {
  const { airports } = ctx;
  const count = offer.directions.length;
  const label = (i) => (i === 0 ? 'Out' : count === 2 ? 'Back' : i === count - 1 ? 'Home' : `Flight ${i + 1}`);
  const terminal = (t) => (known(t) ? `Terminal ${t}` : '');
  const directions = offer.directions.map((d, i) => {
    const rows = [];
    d.segments.forEach((s, j) => {
      if (j > 0) {
        const l = d.layovers[j - 1] || { minutes: minutesBetween(d.segments[j - 1].arr, d.segments[j - 1].arr_tz, s.dep, s.dep_tz), airport: d.segments[j - 1].to };
        rows.push({ kind: 'layover', step: 'Layover', when: fmtDuration(l.minutes), airport: airportText(l.airport, airports), terminal: '', details: layoverNotes(l, d.segments[j - 1], s, ctx).join(' · ') });
      }
      // A cached fare (connections_known false) has one synthetic segment for the whole direction: no flight time we could vouch for.
      const flown = d.connections_known === false ? '' : ` · ${fmtDuration(s.duration_min)} flight`;
      rows.push({ kind: 'depart', step: 'Depart', when: dayTime(s.dep), airport: airportText(s.from, airports), terminal: terminal(s.dep_terminal), details: `${flightName(s)}${flown}` });
      if (d.connections_known === false && d.stops > 0) {
        rows.push({ kind: 'stop', step: d.stops === 1 ? 'Stop' : 'Stops', when: '', airport: '', terminal: '', details: `${stopsWord(d.stops)}; ${offer.source || 'the source'} doesn't list the connection` });
      }
      rows.push({ kind: 'arrive', step: 'Arrive', when: dayTime(s.arr), airport: airportText(s.to, airports), terminal: terminal(s.arr_terminal), details: '' });
    });
    return {
      label: label(i),
      caption: `${label(i)} · ${cityText(d.from, airports)} → ${cityText(d.to, airports)} · ${fmtDuration(d.journey_min)}, ${stopsWord(d.stops)}`,
      // Decision #72: outbound and return are separate blocks, each with its own head.
      head: `${i === 0 ? 'Outbound' : 'Return'} · ${fmtDay(localDate(d.dep))}`,
      sub: `${cityText(d.from, airports)} → ${cityText(d.to, airports)} · ${fmtDuration(d.journey_min)}, ${stopsWord(d.stops)}`,
      airline: directionAirline(d),
      rows,
      line: timelineLine(d, offer, ctx),
    };
  });
  return { directions };
}

/**
 * Decision #65 (round 5): one direction as a horizontal line. Airports are
 * nodes, flights are segments (flight number and flight time), layovers are
 * gaps (wait and any warning). Every node carries its own day.
 * Item = { kind: 'node', code, city, time, day, terminal, dep? } (dep: the
 *        next departure from the same airport after a layover)
 *      | { kind: 'seg', flight, dur, note }
 *      | { kind: 'gap', dur, airport, notes: [] }.
 */
/** Whole days from one local date (YYYY-MM-DD) to another: 0, 1, 2 … (Kamal round 10: the "+1" mark). */
export function dayPlus(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  return Math.max(0, Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000));
}

export function timelineLine(d, offer, ctx) {
  const { airports } = ctx;
  // Kamal round 10: a time on a later day than this direction's first departure carries "+1".
  const start = localDate(d.segments[0].dep);
  const plus = (local) => dayPlus(start, localDate(local));
  const node = (code, local, term) => ({ kind: 'node', code, city: cityText(code, airports), time: fmtTime(local), plus: plus(local), day: fmtDay(localDate(local)), terminal: known(term) ? `Terminal ${term}` : '' });
  const items = [];
  d.segments.forEach((s, j) => {
    if (j > 0) {
      const prev = d.segments[j - 1];
      const l = d.layovers[j - 1] || { minutes: minutesBetween(prev.arr, prev.arr_tz, s.dep, s.dep_tz), airport: prev.to };
      items.push({ kind: 'gap', dur: fmtDuration(l.minutes), airport: cityText(l.airport, airports), notes: layoverNotes(l, prev, s, ctx) });
      // An airport change gets its own departure node; otherwise the arrival node is also the departure node.
      if (prev.to !== s.from) items.push(node(s.from, s.dep, s.dep_terminal));
      else items[items.length - 2].dep = { time: fmtTime(s.dep), plus: plus(s.dep), day: fmtDay(localDate(s.dep)), terminal: known(s.dep_terminal) ? `Terminal ${s.dep_terminal}` : '' };
    } else {
      items.push(node(s.from, s.dep, s.dep_terminal));
    }
    const unknownLegs = d.connections_known === false;
    items.push({
      kind: 'seg',
      flight: flightName(s),
      // A cached fare has one synthetic segment for the whole direction: no flight time we could vouch for.
      dur: unknownLegs ? '' : fmtDuration(s.duration_min),
      note: unknownLegs && d.stops > 0 ? `${stopsWord(d.stops)}; ${offer.source || 'the source'} doesn't list the connection` : '',
    });
    items.push(node(s.to, s.arr, s.arr_terminal));
  });
  return items;
}

/**
 * R62 bug fix: the plan subline names the hotel, not its street:
 * "6 nights at My Story Hotel Tejo, Feb 21 – 27".
 */
const PARTY_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/** Polish 4 (P4-1): the plan bar's line under the total. One traveler: "for 1" (Designer audit), no "each". */
export function partyTotalLine(n, perPerson) {
  const who = PARTY_WORDS[n] || String(n);
  return n === 1 ? 'for 1' : `for ${who} · ${fmtMoney(perPerson)} each`;
}

/** Roadmap #7: flight sources whose price says it includes taxes (Travelpayouts / Aviasales: "incl. taxes"). Ignav's doesn't say. */
const TAXES_IN_FARE = new Set(['Aviasales']);
const PART_COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/**
 * Roadmap #7: what a plan's total covers, in one quiet line, from the offers' own facts only (never a guess):
 *   "Round-trip flights for 2 with carry-on and checked bags (estimated) · 6 hotel nights, taxes and fees included ·
 *    Not stated: flight taxes"
 * Flights: round trip (one fare out and home) or one-way, for the party, the cabin when it isn't the trip's own; the
 * bags the total counts (estimated when the airline doesn't list them). Taxes on a fare only when the source says so.
 * Hotels: the plan's own hotel nights (#100); "taxes and fees included" only when the rate lists its taxes and fees
 * (LiteAPI's taxesAndFees: the included ones are in its total, the ones paid at the hotel are added to ours, and
 * said). What the data doesn't say is "Not stated"; what the total leaves out is "Not included".
 */
export function planIncludes(plan, brief = null, cabins = '', short = false) {
  if (!plan) return '';
  const flights = (Array.isArray(plan.flights) ? plan.flights : [plan.flight]).filter(Boolean);
  const stays = (Array.isArray(plan.stays) ? plan.stays : [plan.stay]).filter(Boolean);
  const n = brief && brief.travelers ? partySize(brief) : Number.isFinite(plan.per_person) && plan.per_person > 0 && Number.isFinite(plan.total) ? Math.round(plan.total / plan.per_person) : 0;
  const parts = [];
  const heads = []; // the short form's parts
  const unstated = [];
  const excluded = [];
  if (flights.length) {
    const dirs = (f) => (Array.isArray(f.directions) ? f.directions.length : 1);
    const round = flights.length === 1 && dirs(flights[0]) === 2;
    const what = round ? 'Round-trip flights' : flights.length === 1 ? 'One-way flight' : `${PART_COUNT[flights.length] || flights.length} one-way flights`;
    const bags = flights.map((f) => f.bags || {});
    const checked = bags.every((x) => x.checked_included === true);
    const est = bags.some((x) => x.status === 'estimated');
    const bagText = bags.some((x) => Number.isFinite(x.total)) ? ` with ${checked ? 'carry-on and checked bags' : 'carry-on bags'}${est ? ' (estimated)' : ''}` : '';
    const taxed = flights.every((f) => TAXES_IN_FARE.has(f.source));
    parts.push(`${what.charAt(0).toUpperCase()}${what.slice(1)}${n ? ` for ${n}` : ''}${cabins ? ` (${cabins})` : ''}${bagText}${taxed ? ', taxes included' : ''}`);
    heads.push(`${what.charAt(0).toUpperCase()}${what.slice(1)}${cabins ? ` (${cabins})` : ''}`);
    if (!taxed) unstated.push('flight taxes');
    if (bagText && !checked) excluded.push('checked bags');
  }
  if (stays.length) {
    const nights = stays.reduce((t, x) => t + (Number.isInteger(x.nights) ? x.nights : 0), 0);
    const listed = stays.every((x) => x.fees_known === true);
    const atHotel = stays.reduce((t, x) => t + (x.fees_known && Number.isFinite(x.fees_total) ? x.fees_total : 0), 0);
    const where = stays.length > 1 ? `${nights} nights in ${stays.length} hotels` : `${nights} hotel night${nights === 1 ? '' : 's'}`;
    parts.push(`${where}${listed ? `, taxes and fees included${atHotel > 0 ? ` (${fmtMoney(atHotel)} paid at the hotel)` : ''}` : ''}`);
    heads.push(where);
    if (!listed) unstated.push('hotel taxes and fees');
  }
  // The selection bar's short form (one line beside the total): the parts and what isn't stated, nothing else.
  if (short) {
    return `${heads.join(' + ')}${unstated.length ? ` · ${unstated.join(', ')} not stated` : ''}`;
  }
  if (unstated.length) parts.push(`Not stated: ${unstated.join(', ')}`);
  if (excluded.length) parts.push(`Not included: ${excluded.join(', ')}`);
  return parts.join(' · ');
}

/**
 * UX-2 (M4): what the plan's total covers (roadmap #7: planIncludes), and how it sits against their budget when they
 * gave one ("$994 under your $4,000"). Transfers, food and activities are never in it (the breakdown says so).
 */
export function totalCovers(plan, budget, cabins = '', brief = null, short = false) {
  if (!plan) return '';
  const what = planIncludes(plan, brief, cabins, short);
  const b = budget && Number.isFinite(budget.amount) && budget.amount > 0 ? budget.amount : null;
  if (b === null || !Number.isFinite(plan.total)) return what;
  const d = Math.round(b - plan.total);
  return `${what} · ${d >= 0 ? `${fmtMoney(d)} under` : `${fmtMoney(-d)} over`} your ${fmtMoney(b)}`;
}

/** Polish 4 (P4-4): the Plans lead without the stutter ("Lowest price: Lowest total. …" → "Lowest price · …"). */
export function leadParts(label, why) {
  return { label, text: String(why || '').replace(/^Lowest total[.:]\s*/, '') };
}

export function staySubline(stay) {
  return `${stay.nights} night${stay.nights === 1 ? '' : 's'} at ${stay.name}, ${fmtDateRange(stay.check_in_date, stay.check_out_date)}`;
}

/**
 * Column heads for the Plan page tables (plan-table-fix §5): "Price checked"
 * (not "Source"), same order as before, so the price stays pinned on the right.
 */
export function flightHeaders(ctx) {
  return ['Flight', 'Depart', 'Arrive', 'Stops', 'Journey', 'Bags', 'Price checked', `Fare for ${partySize(ctx.brief)}`];
}
export function stayHeaders(ctx, nights) {
  return ['Stay', 'Hotel class', 'Area', `To ${anchorName(ctx.brief)}`, 'Reviews', 'Room and beds', 'Cancellation', 'Price checked', `${nights} nights, incl. taxes`];
}

/** "private bathroom", or "private bathroom (assumed, hotel)" when the source didn't say (decision #39). */
export function bathroomText(offer) {
  if (offer.bathroom_assumed) return 'private bathroom (assumed, hotel)';
  return known(offer.room.bathroom) ? `${offer.room.bathroom} bathroom` : 'bathroom not stated';
}
/** STAY-1: "Sleeps: not stated" when the source doesn't say how many the room sleeps, or ''. Never a claim that it fits. */
export const sleepsNote = (offer) => (sleepsUnstated(offer) ? 'Sleeps: not stated' : '');
/** STAY-1: the card's note when the source doesn't state the bathroom (and the type isn't one we assume private), or ''. */
export const bathroomNote = (offer) => (offer.room && offer.room.bathroom === 'missing' && !offer.bathroom_assumed ? 'Bathroom not stated' : '');

function stayRow(offer, tag, ctx, delta, choosable) {
  const fresh = freshness(offer, ctx, false);
  const shown = anchorMinutes(offer);
  const anchorText = inSpread(offer) ? nearAreaText(offer) || 'Not measured' : known(shown.min) ? `${shown.min} min ${shown.mode === 'walk' ? 'walk' : 'by transit'}` : 'Unknown';
  const transitSub = shown.transit !== null ? `${shown.transit} min by transit` : null;
  const room = offer.room;
  return {
    id: offer.id,
    tag,
    ...stayExtras(offer),
    // R61: with Walkable on, the stay leads with the walk ("Hotel · 9 min walk to Chiado").
    stay: { main: offer.name, sub: offer.walk_shown ? `${offer.type} · ${shown.min} min walk to ${ctx.brief.anchor.value}` : offer.type },
    class: classText(offer),
    class_cell: classCell(offer), // D-3: what the Stay table shows
    area: offer.area,
    // R33: our estimate, said where the minutes are (L4-D7).
    to_anchor: { main: anchorText, sub: known(shown.min) ? [transitSub, 'our estimate', terrainNote(offer), anchorAbout(ctx.brief)].filter(Boolean).join(' · ') : '' },
    reviews: reviewText(offer),
    room: { main: room.type, sub: [known(room.beds) ? room.beds : null, bathroomText(offer), sleepsNote(offer)].filter(Boolean).join(' · ') },
    cancellation: cancellationText(offer),
    source: { main: fresh.main, sub: fresh.sub, link: viewLink(offer) || hotelLink(offer, cityKeyName(ctx.brief && ctx.brief.destination && ctx.brief.destination.value)), sample: fresh.sample, badge: fresh.badge, no_link: offer.unlinked_test_mode && !hotelLink(offer) ? NO_LINK_TEST_TEXT : '' }, // G1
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
  // R43: the same-hotel refundable fact, as a sub line under the cancellation.
  current.cancellation_sub = cancelCell(plan.stay, refundableAtSameHotel(plan, ctx.staysFor)).sub || '';
  const others = swapOptions(plan, plans, 'stay', ctx.staysFor).map((o) => stayRow(o.offer, `In ${o.in_plans.join(', ')}`, ctx, o.delta, true));
  return { current, others, nights: plan.stay.nights, headers: stayHeaders(ctx, plan.stay.nights) };
}

/**
 * Decision #65 (round 5): one stay as a two-column fact sheet (label | value),
 * grouped Hotel · Location · Room · Cancellation · Price, so the Plan page needs
 * no wide table. Same facts and honesty labels as the old 9-column row.
 * `anchorLabel` heads the minutes ("To Chiado", or "To your place" for 2 cities);
 * `priceLabel` heads the total ("6 nights, incl. taxes").
 * Item = { label, main, sub } or { label, source } (rendered as the price-checked cell).
 */
export function stayFacts(row, anchorLabel, priceLabel) {
  // Decision #71 (round 6): five columns side by side, Ratings · Location · Room · Cancellation · Price.
  // The hotel's name heads the stay (with its photo), so it is not a fact here.
  const c = row.cancellation;
  const freeCancel = c === 'Non-refundable' ? 'No' : c === 'Free cancellation' ? 'Yes' : c.replace(/^Free until /, 'Until ');
  const d = row.dates;
  return [
    { group: 'Ratings', items: [
      { label: 'Hotel class', main: row.class_cell.main, sub: row.class_cell.sub },
      { label: 'Reviews', main: row.reviews.main, sub: row.reviews.sub },
    ] },
    { group: 'Location', items: [
      { label: 'Area', main: row.area, sub: '' },
      { label: anchorLabel, main: row.to_anchor.main, sub: row.to_anchor.sub },
    ] },
    { group: 'Room', items: [
      { label: 'Room and beds', main: row.room.main, sub: row.room.sub },
      // Decision #71: the check-in and check-out days moved here from the Journey.
      ...(d ? [{ label: 'Check-in', main: d.in, sub: d.in_sub }, { label: 'Check-out', main: d.out, sub: d.out_sub }] : []),
      // Roadmap #20: the meal plan in the source's words; no board, no row.
      ...(row.board ? [{ label: 'Meals', main: row.board, sub: row.source_name ? `As ${row.source_name} lists it` : '' }] : []),
    ] },
    { group: 'Cancellation', items: [
      { label: 'Free cancellation', main: freeCancel, sub: row.cancellation_sub || '' },
    ] },
    { group: 'Price', items: [
      { label: priceLabel, main: row.total.main, sub: row.total.sub },
      { label: 'Price checked', source: row.source },
    ] },
  ];
}

/**
 * Decision #71: what the stay header and the "Photos and details" pop-up need:
 * the name and type, the source's photo (https URLs only, from normalize.js;
 * sample stays draw a placeholder), the hotel's own description as plain text,
 * and the check-in and check-out days with the hotel's times when it gives them.
 */
export function stayExtras(s) {
  const ph = s.photo || {};
  return {
    name: s.name,
    type: known(s.type) ? s.type : '',
    photo: { main: known(ph.main) ? ph.main : null, thumb: known(ph.thumb) ? ph.thumb : null, credit: known(ph.credit) ? ph.credit : '', sample: Boolean(ph.sample), ...(Array.isArray(ph.more) && ph.more.length ? { more: ph.more } : {}) },
    description: known(s.description) ? s.description : '',
    address: known(s.address) ? s.address : '',
    dates: s.check_in_date ? {
      in: fmtDay(s.check_in_date), in_sub: hotelClock(s.check_in) ? `from ${hotelClock(s.check_in)}` : '',
      out: fmtDay(s.check_out_date), out_sub: hotelClock(s.check_out) ? `by ${hotelClock(s.check_out)}` : '',
    } : null,
    // Roadmap #20: the meal plan in the source's words, '' when not given.
    board: boardOf(s),
    source_name: known(s.source) && String(s.source).trim() ? String(s.source).trim() : '',
    facts: hotelFacts(s),
  };
}

/** A hotel's "15:00" / "15:00:00" as "3:00 pm"; '' when absent or not a clock time. */
export function hotelClock(v) {
  const t = known(v) ? String(v).trim() : '';
  return /^\d{1,2}:\d\d(?::\d\d)?$/.test(t) ? fmtTime(t.slice(0, t.indexOf(':') + 3).padStart(5, '0')) : '';
}

/** The meal plan as the source words it ("Breakfast Included", "Room Only"), else ''. */
export const boardOf = (s) => (s && known(s.board) && String(s.board).trim() ? String(s.board).trim() : '');

/**
 * Roadmap #20: a hotel's small facts for cards and list rows, each from the offer
 * and in the source's words: check-in and check-out times, the meal plan. A field
 * the source didn't give drops its item (never "Unknown"). Cancellation has its
 * own line already (cancellationText, with the hotel's local date).
 * Returns [{ key, label, text }].
 */
export function hotelFacts(s) {
  const out = [];
  const inAt = hotelClock(s && s.check_in);
  const outAt = hotelClock(s && s.check_out);
  if (inAt) out.push({ key: 'check_in', label: 'Check-in', text: `from ${inAt}` });
  if (outAt) out.push({ key: 'check_out', label: 'Check-out', text: `by ${outAt}` });
  const board = boardOf(s);
  if (board) out.push({ key: 'board', label: 'Meals', text: board });
  return out;
}

/** Decision #71: the description shortened at a word near `max` chars, with whether there is more. */
export function shortDescription(text, max = 600) {
  const t = String(text || '');
  if (t.length <= max) return { short: t, more: false };
  const cut = t.slice(0, max);
  const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return { short: `${cut.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:.]+$/, '')}…`, more: true };
}

// ---- Breakdown and Book ----------------------------------------------------

export function breakdownRows(plan) {
  return [
    { item: 'Flights, fare incl. taxes', amount: fmtMoney(plan.flight.fare_total) },
    { item: 'Bags', amount: isZeroBagEstimate(plan.flight) ? ZERO_BAGS_TEXT : plan.flight.bags.status === 'estimated' ? `${fmtMoney(plan.flight.bags.total)} estimated` : fmtMoney(plan.flight.bags.total) },
    { item: `Stay, ${plan.stay.nights} nights incl. taxes`, amount: fmtMoney(plan.stay.total) + (plan.stay.fees_known ? '' : ' (excl. possible local fees)') },
    { item: 'Transfers, food, activities', amount: 'Not included' },
  ];
}

/**
 * Loop 6b: one stay window (check-in date) didn't load, so the plans come
 * from the others: "Stays for Feb 21 – 27 didn't load from LiteAPI; plans use
 * the other check-in date."
 */
export function stayWindowFailedText(note) {
  const ranges = note.windows.map((w) => fmtDateRange(w.check_in, w.check_out));
  const list = ranges.length <= 1 ? ranges.join('') : `${ranges.slice(0, -1).join(', ')} and ${ranges[ranges.length - 1]}`;
  return `Stays for ${list} didn't load from ${note.source}; plans use the other check-in date${note.others === 1 ? '' : 's'}.`;
}

/** L4-D13: a Searching step that finished with nothing passing. */
/** R53 (L7-D6): How we pick, Connections row: why separate tickets are left out. */
export const SEPARATE_TICKETS_TEXT = "Separate tickets: if the first flight is late, the second airline doesn't have to rebook you, so we leave these out.";
export const ZERO_PASSED_TEXT = "None passed. Next we'll show why, and any change that would work."; // R38, L7-D2: no promise of a fix

/** PM-10 copy (Engineer draft; Designer to review). */
// R53 (L7-D7, §E5): a short form for Good to know, the full sentence in the Book panel.
export const CHILD_AS_ADULT_TEXT = 'Child priced as an adult (may cost less)';
export const childAsAdultShort = (children) => (children > 1 ? 'Children priced as adults (may cost less)' : CHILD_AS_ADULT_TEXT);
export const childAsAdultFull = (children) => (children > 1
  ? `We priced your ${children} children at the adult fare. The airline's child fares may be lower; check on the site.`
  : "We priced your child at the adult fare. The airline's child fare may be lower; check on the site.");
const childCount = (brief) => (brief && brief.travelers && Array.isArray(brief.travelers.children) ? brief.travelers.children.length : 1);

/** R25 copy (PM draft; Designer to review). */
const capFirst = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
export const notConfirmedText = (wish) => `${capFirst(wishName(wish))} not confirmed: ask the hotel`;
export const askHotelText = (stayName, wish) => `Ask ${stayName} about ${wishName(wish)} before you book.`;

/** G1: what "Book with the hotel" opens, and the dates to choose there ("Opens a web search for Moov Hotel; book Apr 23 – 26 on the hotel's own site"). */
export function hotelHint(s, l) {
  const when = known(s.check_in_date) && known(s.check_out_date) ? ` ${fmtDateRange(s.check_in_date, s.check_out_date)}` : ' your dates';
  return l && l.hotel === 'site' ? `Opens the hotel's own site; choose${when} there` : `Opens a web search for ${s.name}; book${when} on the hotel's own site`;
}

/** Book table (R12, AC27): flight first, one link per part, new tab. The stay row adds R25's "Ask … before you book." */
export function bookRows(plan, brief) {
  const fl = bookLink(plan.flight);
  const st = bookLink(plan.stay, cityKeyName(brief && brief.destination && brief.destination.value));
  return [
    { part: `Flight · ${plan.flight.airline}`, order: 'First — fares move faster', link: fl },
    { part: `Stay · ${plan.stay.name}`, order: [`Second, for ${fmtDateRange(plan.stay.check_in_date, plan.stay.check_out_date)}`, ...(plan.stay.unconfirmed || []).map((w) => askHotelText(plan.stay.name, w))].join('. '), link: st, no_link: st ? '' : NO_LINK_TEST_TEXT, ask: (plan.stay.unconfirmed || []).map((w) => askHotelText(plan.stay.name, w)) },
  ];
}

// ---- Book panel (Loop 6, Designer L4-D3) -----------------------------------------

export const BOOK_LEAD = "You book two parts on two sites: the flight first, then the stay. Itinera doesn't take payment or hold a price.";
export const BOOK_PANEL_NOTE = 'Prices on each site can differ from what we saw. Check the flight first; if its price changed a lot, search again here before you book the stay.';

/** "We saw" sub-line for one part, by price type (L4-D3). */
export function sawText(offer, ctx) {
  const l = priceLabel(offer, ctx.now, ctx.config);
  const age = fmtAge(ageMin(offer, ctx.now));
  if (l.type === 'cached') return `Seen ${age} ago · may have changed`;
  if (l.type === 'live_quote') return `Checked live ${age} ago${l.may_have_changed ? ' · may have changed' : ''}`;
  return 'Our estimate, not a live price';
}

/**
 * L4-D3: the Book panel as a table, one row per part in booking order:
 * Step · What · We saw (price and age) · Link (with a hint saying what it opens).
 * "Book on" only on a live quote with an item page (bookLink); otherwise a
 * search, with what to look for. ctx = { brief, config, now, sample }
 */
export function bookPanel(plan, ctx) {
  const n = partySize(ctx.brief);
  const f = plan.flight;
  const s = plan.stay;
  const [out, back] = f.directions;
  const fl = bookLink(f);
  const st = bookLink(s, cityKeyName(ctx.brief && ctx.brief.destination && ctx.brief.destination.value));
  const flightHint = !fl ? '' : fl.is_search
    ? `Opens a search for your dates; look for ${out.segments[0].flight_no} at ${fmtTime(out.dep)}`
    : 'Opens this flight';
  const stayHint = !st ? '' : st.hotel ? hotelHint(s, st) : st.is_search ? `Opens a search for your dates; look for ${s.name}` : 'Opens this stay';
  // R40 / L7-D3: the link carries the party, not the room count; its own sub line.
  const roomsHint = st && known(s.room.rooms) && s.room.rooms > 1 ? `Choose ${s.room.rooms} rooms on the site; the link doesn't set the room count.` : '';
  const bagsLine = f.bags.status === 'estimated' && f.bags.total > 0 ? [`Includes about ${fmtMoney(f.bags.total)} for bags, paid to the airline`] : [];
  return {
    lead: BOOK_LEAD,
    rows: [
      {
        step: '1 · Flight',
        what: { main: `${offerAirline(f)} · ${out.segments.map((x) => x.flight_no).join(', ')}`, subs: [`Out ${fmtDay(localDate(out.dep))}${back ? ` · back ${fmtDay(localDate(back.dep))}` : ''}`] },
        saw: { main: `${fmtMoney(f.total)} for ${n}`, subs: [ctx.sample ? 'Sample data' : sawText(f, ctx), ...bagsLine, ...(f.children_as_adults ? [childAsAdultFull(childCount(ctx.brief))] : [])] },
        link: fl, hint: flightHint, no_link: fl ? '' : NO_LINK_TEST_TEXT,
      },
      {
        step: '2 · Stay',
        // Loop 4 (R25): wishes the source can't confirm stay with the stay: "Ask … before you book."
        what: { main: s.name, subs: [`${fmtDateRange(s.check_in_date, s.check_out_date)} · ${s.room.type}`, ...(s.unconfirmed || []).map((w) => askHotelText(s.name, w))] },
        saw: { main: `${fmtMoney(s.total)} · ${s.nights} night${s.nights === 1 ? '' : 's'}`, subs: [ctx.sample ? 'Sample data' : sawText(s, ctx)] },
        link: st, hint: stayHint, hint2: roomsHint, no_link: st ? '' : NO_LINK_TEST_TEXT,
      },
    ],
    note: BOOK_PANEL_NOTE,
  };
}

/**
 * L4-D12: one line per direction for phones, above the Flight table:
 * "Out · Wed Feb 24 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m".
 */
export function flightSummaryLines(flight, airports) {
  return flight.directions.map((d, i) => {
    const days = Math.round((Date.parse(localDate(d.arr)) - Date.parse(localDate(d.dep))) / 86400000);
    const plus = days > 0 ? ` (+${days})` : '';
    let stops = 'Nonstop';
    if (d.stops > 0) {
      const l = d.layovers[0];
      const city = airports[l.airport] ? airports[l.airport].city : l.airport;
      stops = `${d.stops} stop${d.stops === 1 ? '' : 's'}, ${city} ${fmtDuration(l.minutes)}`;
    }
    return `${i === 0 ? 'Out' : 'Back'} · ${fmtDay(localDate(d.dep))} · ${fmtTime(d.dep)} → ${fmtTime(d.arr)}${plus} · ${stops} · ${fmtDuration(d.journey_min)}`;
  });
}

/** Shown instead of a link on a stay kept in test mode (ITINERA_ALLOW_UNLINKED_STAYS). */
export const NO_LINK_TEST_TEXT = 'No booking link: book with the hotel directly'; // DEMO-1: no test-time words on the live site

export const R13_LABEL = 'Flight + stay, combined by Itinera — booked separately with each provider';
export const BOOK_NOTE = 'Booked separately with each provider. Confirm the final price on their site; Itinera never takes payment.';
export const FOOTER_NOTE = "Prices and availability aren't guaranteed. Confirm the final price with each provider.";
export const TOTALS_NOTE = "Totals: flights including bags (estimated where the source doesn't say) plus the stay including taxes. Airport transfers, food and activities aren't included.";

// ---- Notes and How we picked -------------------------------------------------

export function noteText(note, brief) {
  switch (note.code) {
    case 'overnight_fallback': return 'No daytime flights on this route; showing overnight options.';
    case 'class_fallback': return `No ${note.min_stars}★ or higher stay passed our checks near ${brief.anchor.value}; showing all hotel classes.`;
    case 'stays_closest': return `No stay for your dates passed every check (${note.checks.join(', ')}); these come closest, and each says what it misses.`; // RESORT-2
    case 'style_none': return `No ${note.many} passed our checks for your dates; these stays come closest.`; // RESORT-1
    case 'soft_aside': return softAsideText(note, brief);
    // Loop 7 (multi-city), copy from docs/design/multi-city.md §A.
    case 'multi_one_way': return note.count === 1 ? 'Priced as a one-way flight.' : `Priced as ${note.count} one-way flights. One ticket for the whole trip can cost less; we didn't search for one.`;
    // Trip model P5: a stop at their own place.
    case 'own_stay': return `${note.city}: your own place, ${note.nights} night${note.nights === 1 ? '' : 's'}. No hotel searched there.`;
    case 'multi_between': return note.mode === 'self'
      ? `You get from ${note.from} to ${note.to} on ${fmtDay(note.date)} on your own. This plan has no transport that day.`
      : `You take a train or bus from ${note.from} to ${note.to} on ${fmtDay(note.date)}. We don't search those yet, so this plan has no transport that day.`;
    case 'soft_aside_leg': return note.toggle === 'nonstop_only'
      ? `No nonstop flights from ${note.from} to ${note.to} for your dates; showing flights with 1 stop.`
      : `No flights from ${note.from} to ${note.to} with ${(TOGGLE_NAMES[note.toggle] || note.toggle).toLowerCase()} for your dates; showing ones without it.`;
    case 'city_note': return `${note.city}: ${noteText(note.note, { ...brief, anchor: { value: note.anchor } })}`;
    case 'stay_shorter': return `You land on ${fmtDay(note.land)}, so the stay is ${note.nights} night${note.nights === 1 ? '' : 's'} (${fmtDateRange(note.land, note.out)}).`;
    case 'stay_window_failed': return stayWindowFailedText(note);
    case 'unstated_ok': return `No stay confirms ${wishConfirm(note.wish)} for your dates; showing stays that don't say.`; // R53 (E4)
    case 'repicked': return 'A live check changed a price, so we re-picked the plans.';
    case 'live_failed': return `Built from saved prices; ${note.source} didn't respond.`;
    case 'over_budget': return `Over your budget by ${fmtMoney(note.amount)}`;
    default: return '';
  }
}

/** Plain name of a toggle, as on its chip ("Nonstop", "Free cancellation"). */
export const TOGGLE_NAMES = {
  nonstop_only: 'Nonstop', no_overnight: 'No overnight flights', depart_after: 'Depart after', arrive_before: 'Arrive before',
  walkable: 'Walkable', free_cancellation_only: 'Free cancellation', separate_beds: 'Separate beds', must_haves: 'Your must-haves', hotel_class: 'Hotel class',
};

/**
 * R22 note for a soft wish that was set aside (Designer loop-2 §B3 pattern
 * "No <wish> <scope>; showing <what instead>."). Overnight and hotel class keep
 * their §3.3 notes (codes overnight_fallback, class_fallback).
 */
function softAsideText(note, brief) {
  if (note.wish) return `No stays with ${wishName(note.wish)} for your dates; showing ones without it.`;
  switch (note.toggle) {
    case 'nonstop_only': return 'No nonstop flights on this route for your dates; showing flights with 1 stop.';
    case 'walkable': return `No stays within a ${note.walk_min} min walk of ${anchorName(brief)} for your dates; showing stays up to a ${note.max_min} min walk.`;
    case 'free_cancellation_only': return 'No free-cancellation stays for your dates; showing non-refundable stays too.';
    default: {
      const scope = note.kind === 'flight' ? 'flights' : 'stays';
      return `No ${scope} with ${(TOGGLE_NAMES[note.toggle] || note.toggle).toLowerCase()} for your dates; showing ones without it.`;
    }
  }
}

/** Short Searching-row note for a set-aside wish ("No nonstop flights; looking at 1 stop."). */
export function searchNote(result, kind) {
  const names = (result.set_aside || []).filter((n) => (kind === 'flight') === ['nonstop_only', 'no_overnight', 'depart_after', 'arrive_before'].includes(n));
  const short = {
    nonstop_only: 'No nonstop flights; looking at 1 stop.',
    no_overnight: 'No daytime flights; looking at overnight ones.',
    walkable: 'No stays within a short walk; looking a little further on foot.',
    free_cancellation_only: 'No free-cancellation stays; looking at non-refundable ones too.',
    hotel_class: 'No stays of that hotel class; looking at all classes.',
  };
  const wishShort = (n) => (n.startsWith('unstated:') ? `No stay confirms ${wishConfirm(n.slice(9))}; including stays that don't say.`
    : n.startsWith('must_haves:') ? `No stays with ${wishName(n.slice(11))}; looking without it.` : null);
  return names.map((n) => short[n] || wishShort(n) || `${TOGGLE_NAMES[n] || n} set aside.`).join(' ');
}

/** Plain words for a toggle set aside (review D-05, AC38a, R22: "<Toggle> if possible was relaxed: …"). */
const SUSPENDED_TEXT = {
  no_overnight: () => 'No overnight flights was relaxed: no daytime flights on this route.',
  hotel_class: (b) => `Hotel class ${b && b.toggles.hotel_class ? b.toggles.hotel_class.min_stars : ''}★ or more was relaxed: no stay of that class passed our checks.`,
  nonstop_only: () => 'Nonstop if possible was relaxed: no nonstop flight on this route for your dates.',
  walkable: (b) => `Walkable to ${b ? b.anchor.value : 'the center'} if possible was relaxed: no stay within a short walk passed our checks.`,
  free_cancellation_only: () => 'Free cancellation if possible was relaxed: no free-cancellation stay passed our checks.',
};

// ---- Why fewer than 3 plans (R20, Loop 1) ------------------------------------

/**
 * One phrase per missing plan type (spec R20, Loop 2 wording, Designer D-2).
 * A cap phrase only when the cap blocked a plan that would otherwise qualify:
 * "within your budget", or "for under $X" (X = 1.3 × Lowest price, down to $5).
 */
function fewerPhrase(f, config, brief) {
  const within = f.cap === 'budget' ? 'within your budget' : `for under ${fmtMoney(f.cap_amount)}`;
  const capPart = f.capped ? ` ${within}` : '';
  const place = brief && brief.anchor && brief.anchor.value ? ` to ${brief.anchor.value}` : '';
  switch (f.code) {
    case 'no_faster': return `no flight is ${config.plans.fastest_min_saving_min / 60} h faster${capPart}`;
    case 'no_closer': return `no stay is ${config.plans.best_located_min_closer_min} min closer${place}${capPart}`;
    case 'no_comfort': return f.cap === 'budget' ? 'no higher-class or better-rated stay fits your budget' : `no higher-class or better-rated stay for under ${fmtMoney(f.cap_amount)}`;
    case 'comfort_budget_stay': return 'you asked for a budget stay';
    case 'comfort_no_class': return 'no stay lists its hotel class';
    default: return '';
  }
}

/**
 * R20: one plain line under the Plans title naming every plan type that isn't
 * shown and why: "Only 2 plans: no flight is 2 h faster, and no stay is 10 min
 * closer within your budget." Empty with 3 plans or with none (R8 applies).
 */
export function fewerLine(result, config, brief) {
  config = result.effective_config || config; // Loop 10 (R65): the run's own thresholds
  if (result.closest) return CLOSEST_HEADER; // decision #65: nothing passes every check (1- and 2-city)
  // Loop 7: a 2-city trip has Lowest price only for now (multi-city.md §A4).
  if (result.multi) return result.plans.length && result.plans.length < 3 ? `Only ${result.plans.length} plan${result.plans.length === 1 ? '' : 's'}: no other flight or stay set differs from Lowest price.` : '';
  if (result.closest) return CLOSEST_HEADER; // decision #65: nothing passes every check
  const n = result.plans.length;
  if (n === 0 || n >= 3) return '';
  const head = `Only ${n} plan${n === 1 ? '' : 's'}: `;
  const over = (result.fewer || []).find((f) => f.code === 'over_budget');
  if (over) return `${head}it is over your budget by ${fmtMoney(over.amount)}, so no other plan fits within it.`;
  const parts = (result.fewer || []).map((f) => fewerPhrase(f, config, brief)).filter(Boolean);
  if (!parts.length) return '';
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
  return `${head}${list}.`;
}

/** Designer loop-1 §3.4: "<F> of <f> flights and <S> of <s> places to stay passed every check." */
export function countsLine(result) {
  if (result.multi && result.parts) {
    // Loop 7 (multi-city.md §A4): per flight and per city.
    const legs = result.parts.filter((p) => p.type === 'leg');
    const cities = result.parts.filter((p) => p.type === 'city');
    const legName = (p, i) => (i === legs.length - 1 ? 'home' : `to ${p.toName || p.to}`);
    return `Flights that passed: ${legs.map((p, i) => `${p.passed} of ${p.looked} ${legName(p, i)}`).join(', ')}. Stays: ${cities.map((p) => `${p.passed} of ${p.looked} in ${p.cityName || p.city}`).join(', ')}.`;
  }
  const c = result.counts;
  // Roadmap #19: what we did first, then what passed ("We checked 32 flights and 197 places to stay: …").
  const nf = (n, w, ws) => `${n} ${n === 1 ? w : ws}`;
  return `We checked ${nf(c.flights.looked, 'flight', 'flights')} and ${nf(c.stays.looked, 'place to stay', 'places to stay')}: ${nf(c.flights.passed, 'flight', 'flights')} and ${nf(c.stays.passed, 'stay', 'stays')} passed every check.`;
}

// ---- Wishes we can't check yet (R17, Loop 1) ---------------------------------

/**
 * One note per wish the brief has no field or toggle for, quoted as written:
 * 'We can't check "boutique" yet, so the plans don't take it into account.'
 * At most 3, then "And N more: …". Nothing about the search changes.
 */
export function uncheckedNotes(brief) {
  const wishes = (brief && Array.isArray(brief.wishes) ? brief.wishes : []).filter((w) => typeof w === 'string' && w.trim());
  const notes = wishes.slice(0, 3).map((w) => `We can't check "${w}" yet, so the plans don't take it into account.`);
  const rest = wishes.slice(3);
  if (rest.length) notes.push(`And ${rest.length} more: ${rest.map((w) => `"${w}"`).join(', ')}.`);
  return notes;
}

export function howWePicked(result, brief) {
  const c = result.counts;
  const assumed = result.bathroom_assumed || 0;
  return {
    summary: [
      `We looked at ${c.flights.looked} flights and ${c.stays.looked} stays.`,
      `${c.flights.passed} flights and ${c.stays.passed} stays passed every check.`,
      // Decision #39: say when the bathroom check rested on the property type.
      ...(assumed ? [`${assumed} of those stays: bathroom assumed private (hotel), because the source doesn't say.`] : []),
      // Loop 10 (R66): each limit that differs from our usual one, with why.
      ...(brief && brief.prefs ? prefLines(brief, result.effective_config || null) : []),
    ],
    rows: result.dropped.map((d) => ({ check: d.label, dropped: d.count })),
    rules: `Rules ${result.config_version}.` + result.suspended_toggles.map((t) => ` ${SUSPENDED_TEXT[t] ? SUSPENDED_TEXT[t](brief)
      : t.startsWith('unstated:') ? `No stay confirms ${wishConfirm(t.slice(9))}, so we included stays that don't say.` // R53 (E4)
      : t.startsWith('must_haves:') ? `${capFirst(wishName(t.slice(11)))} if possible was relaxed: no stay has it.`
      : `${TOGGLE_NAMES[t] || t} if possible was relaxed.`}`).join('')
      + (result.unlinked_test_mode ? ' Stays without a booking link are kept: book those with the hotel directly.' : ''),
  };
}

/**
 * R23: when no one-tap change finds a plan, one line instead of the table.
 * Polish 1 (P1-3): the blocking sentence above it already names the check, so
 * this line just says what to do: "Nothing we found fits every check. Change
 * the dates, the airport or a preference and we'll search again."
 * R25: the airport advice is for flights only; stays name a stay wish instead.
 */
export function deadEndLine(result) {
  const d = result && result.dead_end;
  if (!d) return '';
  // Loop 7 (R51): the part of a 2-city trip, after "we found".
  const where = d.part ? (d.part.city ? ` in ${d.part.city}` : ` from ${d.part.from} to ${d.part.to}`) : '';
  const next = d.kind === 'flight' ? 'Change the dates, the airport or a preference' : 'Change the dates or a stay wish';
  return `Nothing we found${where} fits every check. ${next} and we'll search again.`;
}

// ---- Polish 3: the Searching screen and failures --------------------------------

/**
 * Kamal, round 5: how long the server lets one search run (ITINERA_RUN_TIMEOUT_MS, lib/settings.ts), in
 * seconds, for the words on the page. A test keeps the two the same.
 */
export const SEARCH_LIMIT_S = 240;

/** When a search counts as "taking longer than usual": a 1-city run is usually 20–40 s, a 2-city one 1–1.5 min (Cloud Run logs). */
export function searchSlowAfterMs(multi) {
  return multi ? 120_000 : 60_000;
}

/**
 * The time hint under the Searching title. Honest: a live 1-city search takes ~20–40 s, a 2-city one
 * a minute or two (its legs and cities run one after another). Past that (elapsedMs), it says the
 * sites are slow and how long we keep trying (round 5: the limit went from 90 s to 4 minutes).
 */
export function searchTimeHint(sample, multi, elapsedMs = 0) {
  if (sample) return 'Sample data, so this takes a few seconds.';
  if (elapsedMs >= searchSlowAfterMs(multi)) return `Taking longer than usual: some flight and hotel sites are slow right now. We keep looking for up to ${Math.round(SEARCH_LIMIT_S / 60)} minutes.`;
  return multi ? 'Usually a minute or two: we search each flight and each city.' : 'Usually under a minute.';
}

const STEP_NOUN = { flights: ['flight', 'flights'], stays: ['place', 'places'], live_check: ['price', 'prices'] };
const stepNoun = (kind, n) => (STEP_NOUN[kind] || ['', ''])[n === 1 ? 0 : 1];
const STEP_WHAT = { flights: 'flights', stays: 'places to stay', live_check: 'live prices' };

/**
 * One Searching row's own short line, by state:
 * waiting → "Waiting"; working → "Searching flights on Ignav…"; done → "Checked 43 flights · 7 fit";
 * failed → the step's note or "Didn't load". kind: 'flights' | 'stays' | 'live_check' | 'plans'.
 */
export function searchStepLine(kind, state, e = {}) {
  const ev = e || {};
  if (state === 'todo') return 'Waiting';
  if (state === 'failed') return ev.note || "Didn't load";
  if (state === 'now') {
    if (kind === 'plans') return 'Comparing what passed…';
    if (typeof ev.looked === 'number') return `Found ${ev.looked} ${stepNoun(kind, ev.looked)} so far…`;
    return `Searching ${STEP_WHAT[kind] || ''}${ev.source ? ` on ${ev.source}` : ''}…`;
  }
  if (kind === 'plans') return typeof ev.passed === 'number' ? (ev.passed ? `${ev.passed} plan${ev.passed === 1 ? '' : 's'}` : 'None pass') : 'Done';
  if (typeof ev.looked === 'number' && typeof ev.passed === 'number') return `Checked ${ev.looked} ${stepNoun(kind, ev.looked)} · ${ev.passed} ${kind === 'live_check' ? 'confirmed' : 'fit'}`;
  if (typeof ev.looked === 'number') return `Found ${ev.looked} ${stepNoun(kind, ev.looked)}`;
  return 'Done';
}

/**
 * North-star #6, part 2: the chat's calm lines while a search runs, at most one per stage (flights,
 * stays), each updated in place as the stage moves on. Built from the same rows the page's progress
 * draws (one source of truth for the stage), with the events' own counts: nothing guessed, no
 * percentages. A stage with no event yet says nothing; a failed one is left to the outcome line.
 *   rows:  progressRows() of the page ({ key, state: now|done|failed|todo|skip, looked, passed });
 *          1 city: flights, live_check, stays, plans; 2 cities: leg:<key>, city:<key>, live_check, plans.
 *   words: { from, to, anchor } (1 city) or { legs: { out: { from, to }, … }, cities: { <key>: { name, anchor } } }.
 * → [{ key: 'flights' | 'stays', text, live }] (live: still working, the line ends in "…").
 */
export function searchChatLines(rows, words = {}) {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const fit = (p) => (p === null ? '' : p === 0 ? '; none fits every check' : `; ${p} fit your trip`);
  const out = [];
  const by = (k) => rows.find((r) => r.key === k) || null;
  // Trip model P5: a chain is any shape drawn part by part (leg:/city: rows), a stay-only or flight-only one included.
  // A part not searched (a hop by land, their own place) is no stage: it says nothing and never holds a line back.
  const chain = rows.some((r) => /^(leg|city):/.test(String(r.key || '')));
  const legs = rows.filter((r) => String(r.key || '').startsWith('leg:') && r.state !== 'skip');
  const cities = rows.filter((r) => String(r.key || '').startsWith('city:') && r.state !== 'skip');
  if (!chain) {
    // One city.
    const f = by('flights');
    const lc = by('live_check');
    if (f && f.state === 'now') {
      // NOAIR-3 (Kamal: "search the flight first"): the airport searched is named, so the search is seen to happen.
      out.push({ key: 'flights', live: true, text: lc && lc.state === 'now' ? 'Checking live prices on the flights we found…' : words.toAirport ? `Searching flights to ${words.toAirport}…` : `Looking at flights from ${words.from} to ${words.to}…` });
    } else if (f && f.state === 'done' && num(f.looked) !== null) {
      const k = num(f.looked);
      out.push({ key: 'flights', live: false, text: k === 0 ? `No flights came back${words.toAirport ? ` to ${words.toAirport}` : ''} for these dates.` : `Found ${n(k, 'flight', 'flights')}${fit(num(f.passed))}.` });
    }
    const s = by('stays');
    const near = words.anchor ? ` near ${words.anchor}` : words.to ? ` in ${words.to}` : '';
    if (s && s.state === 'now') out.push({ key: 'stays', live: true, text: `Checking hotels${near}…` });
    else if (s && s.state === 'done' && num(s.looked) !== null) {
      const k = num(s.looked);
      const p = num(s.passed);
      out.push({ key: 'stays', live: false, text: k === 0 ? `No places to stay came back${near}.` : `Found ${n(k, 'place', 'places')} to stay${near}${p === null ? '' : p === 0 ? '; none fits every check' : `; ${p} fit`}.` });
    }
    return out;
  }
  // A chain (2+ cities, or one stop with no flight or no hotel): one line for every flight leg, one for the cities' stays. SPEED-1: the legs are searched side
  // by side and a city's hotels start once its leg is in, so both lines can be working at once; each says
  // what is working now (one leg by its route, several by their number; one city or both by name).
  const leg = (r) => (words.legs || {})[r.key.slice(4)] || {};
  const sum = (list, k) => (list.every((r) => num(r[k]) !== null) ? list.reduce((t, r) => t + r[k], 0) : null);
  const flying = legs.filter((r) => r.state === 'now');
  const landed = legs.filter((r) => r.state === 'done' && num(r.looked) !== null);
  if (flying.length === 1) out.push({ key: 'flights', live: true, text: `Looking at flights from ${leg(flying[0]).from} to ${leg(flying[0]).to}…` });
  else if (flying.length) {
    const which = flying.length < legs.length ? `${flying.length} more legs` : legs.length === 2 ? 'both legs' : `all ${legs.length} legs`;
    out.push({ key: 'flights', live: true, text: `Looking at flights for ${which}…` });
  } else if (landed.length && landed.length === legs.length) {
    const k = sum(landed, 'looked');
    out.push({ key: 'flights', live: false, text: `Found ${n(k, 'flight', 'flights')} across ${n(legs.length, 'leg', 'legs')}${fit(sum(landed, 'passed'))}.` });
  } else if (landed.length) out.push({ key: 'flights', live: true, text: `Found ${n(sum(landed, 'looked'), 'flight', 'flights')} so far…` });
  const city = (r) => (words.cities || {})[r.key.slice(5)] || {};
  const andList = (xs) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const staying = cities.filter((r) => r.state === 'now');
  const checked = cities.filter((r) => r.state === 'done' && num(r.looked) !== null);
  if (staying.length === 1) {
    const c = city(staying[0]);
    out.push({ key: 'stays', live: true, text: `Checking hotels in ${c.name}${c.anchor && c.anchor !== c.name ? `, near ${c.anchor}` : ''}…` });
  } else if (staying.length) {
    out.push({ key: 'stays', live: true, text: `Checking hotels in ${andList(staying.map((r) => city(r).name))}…` });
  } else if (checked.length && checked.length === cities.length) {
    const k = sum(checked, 'looked');
    const p = sum(checked, 'passed');
    out.push({ key: 'stays', live: false, text: `Found ${n(k, 'place', 'places')} to stay in ${andList(checked.map((r) => city(r).name))}${p === null ? '' : p === 0 ? '; none fits every check' : `; ${p} fit`}.` });
  }
  return out;
}

/**
 * Polish 3: what a failed or refused search shows. kind:
 *   'cap'      the daily search limit (server "blocked"): no Try again, it would be refused too;
 *   'paused'   searches switched off;
 *   'timeout'  the run was cut off;
 *   'provider' a source didn't answer (its own message names it), or anything else.
 * Every kind offers "Edit trip"; all but cap and paused offer "Try again", which re-runs the same brief.
 */
export function searchFailure({ blocked = false, reason = '', message = '', cap = '', now } = {}) {
  const msg = String(message || '').trim();
  // Roadmap #6 (#127): every kind also carries its designed state (src/curation/limits.js): what happened, what
  // still works, when it resets, and one action. The one page draws `state`; title/message/help stay for the classic flow.
  const withState = (f, kind, o = {}) => ({ ...f, state: limitState(kind, { title: f.title, now, ...o }) });
  const noRetryWords = (s) => String(s || '').replace(/\s*(Please )?[Tt]ry again[^.]*\.?$/, '').trim();
  // Roadmap #19: a trip the server can't search as written gets a named message and its next step.
  const brief = /^This trip can't be searched: (.*?)\.?$/.exec(msg);
  if (brief) {
    const f = briefProblem(brief[1]);
    return withState(f, 'provider', { detail: f.message, still: 'Everything else in your trip stays as it is.', action: { label: 'Change the trip', act: 'chat' } });
  }
  // The connection dropped before the server answered (the browser's own words, never shown).
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    const st = limitState('offline', { now, detail: 'The connection dropped before the search finished.' });
    return { kind: 'offline', title: st.title, message: 'Your connection may have dropped before the search finished.', help: 'Check your connection, then Try again runs the same trip. Nothing you entered is lost.', retry: true, state: st };
  }
  if (blocked) {
    const k = blockedKind(reason, cap, msg);
    const st = limitState(k, { now });
    if (k === 'paused') return { kind: 'paused', title: st.title, message: "Itinera isn't running new searches right now.", help: `${st.still} Edit it now, and search again later.`, retry: false, state: st };
    return { kind: 'cap', title: st.title, message: st.resets, help: `${st.still} Edit it now and search again once the limit resets.`, retry: false, state: st };
  }
  if (/took longer than/i.test(msg)) {
    const secs = Number((msg.match(/(\d+)\s*s\b/) || [])[1]) || 0;
    const waited = !secs ? 'a while' : secs >= 120 && secs % 60 === 0 ? `${secs / 60} minutes` : `${secs} seconds`;
    const f = { kind: 'timeout', title: 'This search took too long.', message: `We stopped waiting after ${waited}. The flight and hotel sites may be busy.`, help: 'Try again runs the same trip.', retry: true };
    return withState(f, 'timeout', { title: `This search ran past ${waited}, so we stopped it.`, still: 'Your trip stays as it is. The flight and hotel sites may be busy; a second try often works.' });
  }
  if (/didn't (load|respond)|paused|timed out/i.test(msg)) {
    const f = { kind: 'provider', title: "Part of this search didn't load.", message: msg, help: 'Try again runs the same trip. Nothing you entered is lost.', retry: true };
    return withState(f, 'provider', { detail: noRetryWords(travelerMessage(msg)) });
  }
  const f = { kind: 'provider', title: "We couldn't finish this search.", message: travelerMessage(msg) || 'The search stopped before it finished.', help: 'Try again runs the same trip. Nothing you entered is lost.', retry: true };
  return withState(f, 'provider', { detail: noRetryWords(f.message) });
}

/**
 * Roadmap #19: a server or browser message is shown only when it reads as a sentence for a
 * traveler; one with codes, ids, stack words or a bare status ("http_502", "TypeError: …",
 * "The server answered 500.") is replaced by the calm default (the logs keep the detail).
 */
export function travelerMessage(msg) {
  const m = String(msg || '').trim();
  if (!m) return '';
  if (/\b(undefined|null|NaN)\b|\[object|http_|https?:\/\/|[A-Za-z]+Error\b|\bE[A-Z]{3,}\b|[{}<>]|\b[a-z]+_[a-z_]+\b|\b[A-Z]{4,}\b|server answered|\b[45]\d\d\b/.test(m)) return '';
  return m;
}

/** Roadmap #19: the named message for a trip the server refused to search, from its reason. */
export function briefProblem(why) {
  const r = String(why || '').toLowerCase();
  const fix = (kind, title, message, help) => ({ kind, title, message, help, retry: false });
  if (r === 'bad dates') return fix('dates', "These dates don't work for a search.", 'The trip has to start after today and end after the day it starts.', 'Pick new dates under Edit trip, and we\'ll search again.');
  if (r === 'nights out of range') return fix('dates', 'This trip is longer than we plan for.', 'Itinera plans trips of 1 to 21 nights.', 'Shorten the dates under Edit trip, or plan the trip in two parts.');
  if (r === 'too many travelers') return fix('party', "That's more travelers than we plan for.", 'Itinera plans for up to 6 travelers on one trip.', 'Edit the travelers, or plan the group as two trips.');
  if (r === 'unknown origin' || r === 'unknown destination' || r === 'origin equals destination' || r === 'bad cities') return fix('place', "We can't search this route yet.", 'Itinera covers a set list of cities, and the trip needs two different ones.', 'Choose a city from the list under Edit trip.');
  if (r.startsWith('not supported')) return fix('place', "We can't plan this kind of trip yet.", 'Itinera plans one or two cities, with flights and hotels.', 'Edit the trip to one or two cities, and we\'ll search again.');
  // Hotfix (Kamal, live 2026-11-22): the 2-city reasons by name, not the generic line.
  if (r === 'nights per city missing') return fix('nights', "The nights in each city aren't set.", 'Say how many nights in each city, and we can search.', 'Pick the nights in each city under Edit trip.');
  if (r === 'nights per city must add up to the trip') return fix('nights', "The nights in each city don't add up to the trip.", 'Say how many nights in each city, or the dates of the whole trip.', 'Fix the nights in each city under Edit trip.');
  if (r === 'how to get between the cities is not answered') return fix('between', 'How you get between the two cities is still open.', 'Say whether you fly, take the train or bus, or make your own way.', 'Answer how you get between the cities under Edit trip.');
  if (r === 'answer the questions about the two cities first') return fix('trip', 'A question about the two cities is still open.', 'Answer it, and we can search.', 'Answer the questions about the two cities under Edit trip.');
  if (r === 'bad adults' || r === 'bad children') return fix('party', "Who's travelling needs a second look.", 'The trip needs at least one adult, and children\'s ages from 0 to 17.', 'Edit the travelers, and we\'ll search again.');
  if (r === 'bad budget') return fix('trip', "The budget doesn't read as an amount.", 'Say a total in dollars, or no budget.', 'Edit the budget, and we\'ll search again.');
  return fix('trip', "Part of this trip didn't read clearly.", 'Something in the trip details needs a second look before we can search.', 'Open Edit trip, check the chips, and search again.');
}

// ---- No plan: the flights we did find (R31, Loop 5) ---------------------------


/** "Wed Feb 24, 7:05 am" / "lands Thu Feb 25, 8:15 am · 17 h 10 m" for one direction. */
function dirCell(d) {
  const sameDay = localDate(d.arr) === localDate(d.dep);
  return {
    main: `${fmtDay(localDate(d.dep))}, ${fmtTime(d.dep)}`,
    sub: `lands ${sameDay ? '' : `${fmtDay(localDate(d.arr))}, `}${fmtTime(d.arr)} · ${fmtDuration(d.journey_min)}`,
  };
}

/**
 * R31 (Designer L4-D4): on the no-plan page, what we did find.
 *   stays blocked, flights passed → "Flights that passed", cheapest 3
 *   flights blocked               → "Closest flights", fewest failed checks then cheapest, with "Misses"
 * Never says "Book": these aren't plans. Null when there are plans or no flights.
 * ctx = { brief, config, now, sample }
 */
export function nearFlightsTable(result, ctx) {
  if (!result || result.plans.length > 0) return null;
  const flights = result.flights || [];
  if (!flights.length) return null;
  const passed = flights.filter((f) => f.failures.length === 0);
  const blockedByFlights = result.blocking ? result.blocking.kind === 'flight' : passed.length === 0;
  const pool = blockedByFlights ? [...flights] : passed;
  if (!pool.length) return null;
  pool.sort((a, b) => (blockedByFlights ? a.failures.length - b.failures.length : 0) || a.total - b.total);
  const n = partySize(ctx.brief);
  const rows = pool.slice(0, 3).map((f) => {
    const [out, back] = f.directions;
    const stops = f.stops_max === 0 ? 'nonstop' : `${f.stops_max} stop${f.stops_max === 1 ? '' : 's'}`;
    const label = priceLabel(f, ctx.now, ctx.config);
    return {
      id: f.id,
      flight: { main: `${f.airline} · ${stops}`, sub: f.directions.flatMap((d) => d.segments.map((s) => s.flight_no)).join(' · ') },
      out: dirCell(out),
      back: back ? dirCell(back) : { main: 'One way', sub: '' },
      misses: blockedByFlights ? [...new Set(f.failures.map((id) => capFirst(failName(id, ctx.config, ctx.brief))))].join(' · ') : '',
      fare: { main: fmtMoney(f.total), sub: ctx.sample ? 'Sample data' : label.full },
      link: viewLink(f),
    };
  });
  const head = blockedByFlights ? 'Closest flights' : 'Flights that passed';
  return {
    variant: blockedByFlights ? 'closest' : 'passed',
    head,
    sub: blockedByFlights
      ? 'No flight passed every check. These came closest; each row says what it misses.'
      : "These flights passed every check. No place to stay did, so they aren't a plan yet.",
    fare_head: `Fare for ${n}`,
    rows,
    more: pool.length > 3 ? `${blockedByFlights ? 'Closest' : 'Cheapest'} 3 of ${pool.length} shown.` : '',
  };
}

/** R8: "Nonstop only ruled out every flight." (design §8). */
export function blockingSentence(blocking) {
  if (!blocking) return '';
  // Loop 7 (R51): a 2-city trip names the part that blocks.
  const wish = blocking.check || '';
  const inCity = blocking.part && blocking.part.city ? ` in ${blocking.part.city}` : '';
  // R53 (L7-D5, §E2): a stay wish says whether the stays said nothing or said no (2-city: "in Porto").
  if (blocking.kind === 'stay' && wish.startsWith('T_unstated:')) return `No stay we found${inCity} confirms ${wishConfirm(wish.slice(11))}.`;
  if (blocking.kind === 'stay' && wish.startsWith('T_no:')) return `Every stay we found${inCity} says no to ${wishNoun(wish.slice(5))}.`;
  if (blocking.part && blocking.kind === 'stay') return `No stay in ${blocking.part.city} passed our checks.`;
  if (blocking.part) return `${blocking.name} ruled out every flight from ${blocking.part.from} to ${blocking.part.to}.`;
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
  walk_wider: 'stays up to a {walk} min walk from {anchor}',
  walkable_off: 'stays up to 30 min by transit from {anchor}',
  free_cancel_off: 'non-refundable stays allowed',
  separate_beds_off: 'any bed setup',
  s1_45: 'stays up to 45 min from {anchor}',
  s2_75: 'reviews from 7.5 / 10',
  hotel_class_lower: 'stays of {stars}★ and up',
  hotel_class_off: 'any hotel class',
  stay_style_off: 'any kind of stay',
  f2_200: 'journeys up to 2× the fastest',
  f3_360: 'connections up to 6 h',
  f4_off: 'flights at any hour',
};

/** The note after "Try this", without the Undo control the page adds. */
export function relaxedNote(ids, brief) {
  const stars = brief.toggles.hotel_class ? String(brief.toggles.hotel_class.min_stars) : '';
  const dyn = (id) => (id.startsWith('unstated:') ? `stays that don't say if ${wishIf(id.slice(9))}` : id.startsWith('drop:') ? `${wishName(id.slice(5))} not required` : null);
  const walk = brief.toggles.walkable && Number.isFinite(brief.toggles.walkable.max_walk_min) ? String(brief.toggles.walkable.max_walk_min) : '30';
  const parts = ids.map((id) => (RELAXED_TEXT[id] || dyn(id) || id).replace('{anchor}', brief.anchor.value).replace('{stars}', stars).replace('{walk}', walk));
  return parts.length ? `Showing plans with ${parts.join(' and ')}` : '';
}

export function titleFor(count, closest = false) {
  // Designer loop-1 §3.4 titles; closest plans (none passes every check) get an honest title.
  if (closest && count) return count === 1 ? 'The closest option.' : `The ${['', 'one', 'two', 'three'][count]} closest options.`;
  return ['No plan passes every check.', 'One plan passed every check.', 'Two ways to go.', 'Three ways to go.'][count];
}

// ---- Roadmap #3: nearby dates (±2 days) --------------------------------------

/** Below this, a nearby date is not worth a suggestion (the server drops it too: lib/nearby-dates.ts). */
export const NEARBY_MIN_SAVING = 50;

/**
 * The nearby-date suggestions as plain lines for the flight step: at most 2, never
 * for another cabin or a 2-city trip. The saving is rounded down to $10 ("about");
 * the fare is cached and per adult, multiplied for the party, and the copy says so.
 * nearby: the {type:"nearby"} event's payload; cabin: the cabin shown.
 * → [{ start, end, text, sub, aria }]
 */
export function nearbyLines(nearby, brief, cabin = 'economy') {
  if (!nearby || !Array.isArray(nearby.options) || !brief || !brief.dates) return [];
  if (cabin !== 'economy' || (brief.cabin && brief.cabin.value !== 'economy')) return [];
  if (Array.isArray(brief.cities) && brief.cities.length > 1) return [];
  const age = Number.isFinite(nearby.age_max_h) ? nearby.age_max_h : 48;
  const n = Number.isInteger(nearby.travelers) && nearby.travelers > 0 ? nearby.travelers : partySize(brief);
  const kids = Number.isInteger(nearby.children) ? nearby.children : 0;
  const who = n === 1 ? 'For 1 traveler' : `For ${n} travelers${kids ? ', children at the adult fare' : ''}`;
  return nearby.options
    .filter((o) => o && o.start && o.end && Number.isFinite(o.saving) && o.saving >= NEARBY_MIN_SAVING && o.start !== brief.dates.start)
    .slice(0, 2)
    .map((o) => {
      const about = fmtMoney(Math.floor(o.saving / 10) * 10);
      const when = `${fmtDay(o.start)} – ${fmtDay(o.end)}`;
      return {
        start: o.start,
        end: o.end,
        text: `Fly ${when} instead: about ${about} less (cached fare, up to ${age} h old)`,
        sub: `${who}, flights only, before bags. Search these dates to see live prices and hotels.`,
        aria: `Search ${when}, about ${about} less on flights`,
      };
    });
}
