// ============================================================================
// ALWAYS 3 OPTIONS (decision #65). Kamal: "always give 3 options, even if the
// other 2 are not 'good' put them and say the caveats."
//
// pick.js still picks Lowest price and the alternatives that meet our usual
// rules (≥ 2 h faster, ≥ 10 min closer, the 1.3× cap). Those rules are now
// preferences: this module builds every candidate alternative whether or not
// it meets them, with a caveat line for what it misses, and fills the plan
// list up to 3.
//
//   Candidates   more_comfort, best_located, fastest, upgrade (a better cabin,
//                only when the extra search was made), nonstop, free_cancel.
//   Pools        offers that passed every check first; then "near misses":
//                offers that miss exactly one preference check (never a fact
//                or safety check: link, price, fare, party fit, bathroom,
//                risky connection). A near miss is never Lowest price and
//                always names the check it misses.
//   Choice       the layout call (lib/layout.ts) may name up to 2 candidate
//                keys; otherwise the fixed order below. Plain code either way:
//                no LLM sets a price or a check.
// ============================================================================

import { makePlan, alternativeCap, comfortCap, alternativeOrder } from './pick.js';
import { fmtDuration, fmtMoney } from './time.js';
import { walkLimit } from './checks.js';

export const OPTION_KEYS = ['more_comfort', 'best_located', 'fastest', 'upgrade', 'nonstop', 'free_cancel'];
export const OPTION_LABELS = { upgrade: 'Better cabin', nonstop: 'Nonstop', free_cancel: 'Free cancellation', other: 'Next lowest price' };
/** Runner-ups fill the list last when no candidate type is left (keys other_1 … other_4; never chosen by the model). */
const RUNNER_UPS = 4;
export const CABIN_UP = { economy: 'premium_economy', premium_economy: 'business', business: 'first' };
export const CABIN_NAMES = { economy: 'economy', premium_economy: 'premium economy', business: 'business', first: 'first' };

// Preference checks an alternative may miss (and say so). Everything else is a fact or safety check.
const TOGGLE_OF = { T_nonstop: 'nonstop_only', T_no_overnight: 'no_overnight', T_depart_after: 'depart_after', T_arrive_before: 'arrive_before', T_walkable: 'walkable', T_free_cancel: 'free_cancellation_only', T_hotel_class: 'hotel_class' };
export const NEAR_MISS_CHECKS = ['F1', 'F2', 'F4', 'S1', 'S2', ...Object.keys(TOGGLE_OF)];

/** F3 counts as a preference only for mixed airlines with no stated ticketing (never too short, airport change, separate tickets). */
const softCheck = (id, offer) => NEAR_MISS_CHECKS.includes(id) || (id === 'F3' && offer.f3_mixed_only === true);
// Polish 5: calm, not alarming; the same facts (may be separate tickets, a missed connection isn't covered).
export const MIXED_AIRLINES_CAVEAT = 'Mixed airlines, possibly on separate tickets. If one flight runs late, the next may not wait, so confirm with the airline before booking.';

/** An offer that misses exactly one preference check (a toggle said firmly, strength 'hard', never counts). */
export function isNearMiss(offer, brief) {
  const f = offer.failures || [];
  if (f.length !== 1 || !softCheck(f[0], offer)) return false;
  const t = TOGGLE_OF[f[0]] && brief.toggles[TOGGLE_OF[f[0]]];
  return !(t && t.strength === 'hard');
}

/** The caveat for a missed check, in the traveler's terms, from the offer's own facts. */
export function missCaveat(id, o, brief, config) {
  const anchor = brief.anchor.value;
  const fc = config.flight_checks;
  switch (id) {
    case 'F1': { const n = o.stops_max - fc.F1_max_stops; return `${n} stop${n === 1 ? '' : 's'} more than our usual limit`; }
    case 'T_nonstop': return `${o.stops_max} stop${o.stops_max === 1 ? '' : 's'} more than you asked`;
    case 'F2': return `Long journey: ${fmtDuration(Math.max(...o.directions.map((d) => d.journey_min)))}`;
    case 'F4': return 'Leaves or lands at night';
    case 'F3': return MIXED_AIRLINES_CAVEAT;
    case 'T_no_overnight': return 'Overnight flight';
    case 'T_depart_after': return `Departs before ${brief.toggles.depart_after.value}`;
    case 'T_arrive_before': return `Arrives after ${brief.toggles.arrive_before.value}`;
    case 'S1': return `${o.minutes_to_anchor} min from ${anchor}`;
    case 'S2': return o.review && Number.isFinite(o.review.score10) ? `Rated ${o.review.score10.toFixed(1)}/10 from ${o.review.count} reviews` : 'Few reviews';
    case 'T_walkable': return Number.isFinite(o.walk_min) ? `About ${o.walk_min} min walk to ${anchor}, over the ${walkLimit(brief, config)} min you asked` : `Walk to ${anchor} unknown`;
    case 'T_free_cancel': return 'No free cancellation';
    case 'T_hotel_class': return `${Number.isFinite(o.stars) ? `${o.stars}★` : 'Class not listed'}, under the ${brief.toggles.hotel_class.min_stars}★ you asked`;
    default: return 'Misses one of our checks'; // roadmap #19: never a raw check id
  }
}

const optStarsOf = (s) => (Number.isFinite(s.stars) ? s.stars : 0);
const optScoreOf = (s) => (s.review && Number.isFinite(s.review.score10) ? s.review.score10 : -1);
const optComfortOrder = (a, b) => optStarsOf(b) - optStarsOf(a) || optScoreOf(b) - optScoreOf(a) || a.total - b.total;
const budgetOf = (brief) => (brief.budget && brief.budget.amount) || null;

/**
 * Every candidate alternative, best first per type. Each is a plan with
 *   caveats: [string]  what it misses (empty when it meets every preference)
 *   misses:  [checkId] the checks its flight or stay fails (near misses only)
 *   meets:   true when it meets our usual rule for its type and passes every check
 * ctx = { cheapest, flights: {good, near}, upgrade: {good, near, cabin} | null,
 *         stays(flight) → {good, near}, brief, config }
 */
export function buildCandidates(ctx) {
  const { cheapest, brief, config } = ctx;
  const p = config.plans;
  const base = cheapest;
  const cap = alternativeCap(base.total, brief, config);
  const budget = budgetOf(brief);
  const out = {};

  // A stay for a flight: the same stay as Lowest price in that window, else the cheapest good one.
  const stayFor = (f) => {
    const { good, near } = ctx.stays(f);
    return good.find((s) => s.id === base.stay.id) || near.find((s) => s.id === base.stay.id) || [...good].sort((a, b) => a.total - b.total)[0] || null;
  };
  // Pools in order: passed everything within the cap, passed everything, near misses within the cap, near misses.
  const tiers = (good, near, fits) => [good.filter(fits), good, near.filter(fits), near];
  const firstFrom = (lists, rank) => { for (const l of lists) { const x = [...l].sort(rank)[0]; if (x) return x; } return null; };
  const notBase = (f, s) => !(f.id === base.flight.id && s.id === base.stay.id);

  const finish = (key, flight, stay, extra, prefCaveats, meetsRule) => {
    const plan = makePlan(key, flight, stay, brief);
    if (!plan.label) plan.label = OPTION_LABELS[key];
    Object.assign(plan, extra);
    const misses = [...(flight.failures || []), ...(stay.failures || [])];
    const caveats = [...prefCaveats, ...misses.map((id) => missCaveat(id, id.startsWith('S') || ['T_walkable', 'T_free_cancel', 'T_hotel_class'].includes(id) ? stay : flight, brief, config))];
    if (budget && plan.total > budget) caveats.push(`${fmtMoney(plan.total - budget)} over your budget`);
    plan.misses = misses;
    plan.caveats = caveats;
    plan.meets = meetsRule && misses.length === 0 && (!budget || plan.total <= budget);
    plan.option = true;
    plan.base_flight_id = base.flight.id;
    plan.base_stay_id = base.stay.id;
    out[key] = plan;
  };

  // Fastest: the quickest flight that saves time, with the same stay.
  {
    const ok = (f) => f.journey_total_min < base.flight.journey_total_min && stayFor(f) && notBase(f, stayFor(f));
    const fits = (f) => f.total + stayFor(f).total <= cap;
    const f = firstFrom(tiers(ctx.flights.good.filter(ok), ctx.flights.near.filter(ok), fits), (a, b) => a.journey_total_min - b.journey_total_min || a.total - b.total);
    if (f) {
      const s = stayFor(f);
      const saving = base.flight.journey_total_min - f.journey_total_min;
      const total = f.total + s.total;
      const pref = saving < p.fastest_min_saving_min ? [`Only ${fmtDuration(saving)} faster, both ways combined`] : [];
      finish('fastest', f, s, { saving_min: saving }, pref, !pref.length && total <= cap);
    }
  }

  // Stays with the Lowest price flight.
  const { good: sGood, near: sNear } = ctx.stays(base.flight);
  const stayCand = (key, ok, rank, capFor, prefOf, extraOf) => {
    const fits = (s) => base.flight.total + s.total <= capFor;
    const s = firstFrom(tiers(sGood.filter(ok), sNear.filter(ok), fits), rank);
    if (!s) return;
    const pref = prefOf(s);
    finish(key, base.flight, s, extraOf(s), pref, !pref.length && fits(s));
  };

  // Best located: the closest stay.
  stayCand('best_located', (s) => s.id !== base.stay.id && s.minutes_to_anchor < base.stay.minutes_to_anchor,
    (a, b) => a.minutes_to_anchor - b.minutes_to_anchor || a.total - b.total, cap,
    (s) => (base.stay.minutes_to_anchor - s.minutes_to_anchor < p.best_located_min_closer_min ? [`Only ${base.stay.minutes_to_anchor - s.minutes_to_anchor} min closer to ${brief.anchor.value}`] : []),
    (s) => ({ closer_min: base.stay.minutes_to_anchor - s.minutes_to_anchor }));

  // More comfort: more stars, or the same stars and better reviews (not when a budget stay was asked).
  const hc = brief.toggles && brief.toggles.hotel_class;
  if (!(hc && hc.budget)) {
    stayCand('more_comfort', (s) => s.id !== base.stay.id && optComfortOrder(s, base.stay) < 0 && (optStarsOf(s) > optStarsOf(base.stay) || optScoreOf(s) > optScoreOf(base.stay)),
      optComfortOrder, comfortCap(base.total, brief, config),
      (s) => {
        const more = optStarsOf(s) - optStarsOf(base.stay) >= p.comfort_min_extra_stars;
        const gain = optScoreOf(s) - optScoreOf(base.stay);
        return more || (optStarsOf(s) === optStarsOf(base.stay) && gain >= p.comfort_min_review_gain - 1e-9) ? [] : [`Same class, rated ${gain.toFixed(1)} higher`];
      },
      (s) => ({ comfort: { stars: s.stars, score: optScoreOf(s) < 0 ? null : optScoreOf(s), base_stars: base.stay.stars, base_score: optScoreOf(base.stay) < 0 ? null : optScoreOf(base.stay) } }));
  }

  // Free cancellation: the cheapest refundable stay, when Lowest price is non-refundable.
  if (!base.stay.cancellation.free) {
    stayCand('free_cancel', (s) => s.cancellation && s.cancellation.free, (a, b) => a.total - b.total, cap, () => [], () => ({}));
  }

  // Nonstop: the cheapest nonstop flight, when Lowest price has a stop.
  if (base.flight.stops_max > 0) {
    const ok = (f) => f.stops_max === 0 && stayFor(f);
    const f = firstFrom(tiers(ctx.flights.good.filter(ok), ctx.flights.near.filter(ok), (x) => x.total + stayFor(x).total <= cap), (a, b) => a.total - b.total);
    if (f) finish('nonstop', f, stayFor(f), {}, [], f.total + stayFor(f).total <= cap);
  }

  // Better cabin: the cheapest fare from the extra cabin search (made only when the reading asked for it, #64).
  if (ctx.upgrade) {
    const ok = (f) => stayFor(f);
    const ucap = budget || Infinity;
    const f = firstFrom(tiers(ctx.upgrade.good.filter(ok), ctx.upgrade.near.filter(ok), (x) => x.total + stayFor(x).total <= ucap), (a, b) => a.total - b.total);
    // Asked for, so it may cost more than 1.3×; only the budget (when given) is a caveat.
    if (f) finish('upgrade', f, stayFor(f), { cabin: ctx.upgrade.cabin, label: `${CABIN_NAMES[ctx.upgrade.cabin][0].toUpperCase()}${CABIN_NAMES[ctx.upgrade.cabin].slice(1)}` }, [], true);
  }

  // Runner-ups: the next lowest totals of offers that passed every check, so 3
  // distinct flight + stay combinations always make 3 plans.
  const combos = [];
  for (const f of [...ctx.flights.good].sort((a, b) => a.total - b.total).slice(0, 10)) {
    for (const s of [...ctx.stays(f).good].sort((a, b) => a.total - b.total).slice(0, 10)) if (notBase(f, s)) combos.push({ f, s, total: f.total + s.total });
  }
  combos.sort((a, b) => a.total - b.total || a.f.journey_total_min - b.f.journey_total_min);
  const runners = combos.slice(0, RUNNER_UPS).map((c, i) => {
    finish(`other_${i + 1}`, c.f, c.s, { label: OPTION_LABELS.other, runner_up: true }, [], true);
    return out[`other_${i + 1}`];
  });
  return [...OPTION_KEYS.filter((k) => out[k]).map((k) => out[k]), ...runners];
}

/** The fixed order when the layout call doesn't choose: the R19 order, then the rest; a better cabin early when asked. */
export function defaultOptionOrder(brief) {
  const r19 = alternativeOrder(brief);
  const up = brief.prefs && brief.prefs.upgrade_interest ? ['upgrade'] : [];
  return [...up, ...r19, ...OPTION_KEYS.filter((k) => !r19.includes(k) && !up.includes(k))];
}

/**
 * Up to `n` alternatives from the candidates: the keys asked for first (the
 * layout call's choice), then those that meet every preference, then those
 * with caveats, each in the fixed order. Never a flight + stay already shown.
 */
export function chooseOptions(candidates, brief, shown, n, asked = []) {
  const order = defaultOptionOrder(brief);
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  const seq = [
    ...asked.filter((k) => byKey.has(k) && !byKey.get(k).runner_up),
    ...order.filter((k) => byKey.has(k) && byKey.get(k).meets),
    ...order.filter((k) => byKey.has(k) && !byKey.get(k).meets),
    ...candidates.filter((c) => c.runner_up).map((c) => c.key),
  ];
  const out = [];
  const taken = [...shown];
  for (const k of seq) {
    if (out.length >= n) break;
    const c = byKey.get(k);
    if (out.includes(c) || taken.some((p) => p.key === c.key || (p.flight.id === c.flight.id && p.stay.id === c.stay.id))) continue;
    out.push(c);
    taken.push(c);
  }
  return out;
}

/** Lowest price + 2 alternatives, from the layout call's keys (decision #65). Returns the new plan list. */
export function plansWithAlternatives(cheapest, candidates, brief, asked) {
  const plans = [cheapest, ...chooseOptions(candidates, brief, [cheapest], 2, asked)];
  for (const p of plans) {
    p.delta = p.total - cheapest.total;
    if (p !== cheapest) p.tradeoff = tradeOff(p, cheapest, brief); // roadmap #2
  }
  return plans;
}

// ---- Roadmap #2: say the trade-off ----------------------------------------------------
// One code-built line per alternative against Lowest price: "+$496 for a 5★ rated 9.8;
// same flight". Every number comes from the two plans; only what differs is named.

const sOf = (n) => (n === 1 ? '' : 's');
const score10Of = (s) => (s.review && Number.isFinite(s.review.score10) ? s.review.score10 : null);

/** What a flight changes against the base flight: cabin, stops, travel time; else "another flight". */
export function flightTradeBits(f, b, cabin) {
  const bits = [];
  if (cabin) bits.push(CABIN_NAMES[cabin] || cabin);
  if (f.stops_max !== b.stops_max) bits.push(f.stops_max === 0 ? 'nonstop' : `${f.stops_max} stop${sOf(f.stops_max)}`);
  const saved = b.journey_total_min - f.journey_total_min;
  // R30: a round trip's saving is out plus back, and says so.
  if (Math.abs(saved) >= 10) bits.push(`${fmtDuration(Math.abs(saved))} ${saved > 0 ? 'less' : 'more'} travel${f.directions.length > 1 ? ', both ways combined' : ''}`);
  return bits.length ? bits : ['another flight'];
}

/** What a stay changes against the base stay: class and rating, minutes to the anchor, free cancellation; else "another stay". */
export function stayTradeBits(s, b, anchor) {
  const bits = [];
  const starsDiff = (Number.isFinite(s.stars) ? s.stars : null) !== (Number.isFinite(b.stars) ? b.stars : null);
  const sc = score10Of(s);
  const scoreDiff = sc !== score10Of(b);
  if (starsDiff || scoreDiff) {
    const cls = starsDiff && Number.isFinite(s.stars) ? `${s.stars}★` : 'stay';
    bits.push(`a ${cls}${scoreDiff && sc !== null ? ` rated ${sc.toFixed(1)}` : ''}`);
  }
  if (Number.isFinite(s.minutes_to_anchor) && Number.isFinite(b.minutes_to_anchor) && s.minutes_to_anchor !== b.minutes_to_anchor) {
    const d = b.minutes_to_anchor - s.minutes_to_anchor;
    bits.push(d > 0 ? `${d} min closer to ${anchor}` : `${-d} min farther from ${anchor}`);
  }
  if (Boolean(s.cancellation && s.cancellation.free) !== Boolean(b.cancellation && b.cancellation.free)) bits.push(s.cancellation.free ? 'free cancellation' : 'no free cancellation');
  return bits.length ? bits : ['another stay'];
}

/** "+$496", "−$40", or "Same price"; then "for" (costs more) or "with" what changes. */
export function tradeLine(delta, groups, same) {
  const price = delta === 0 ? 'Same price' : `${delta > 0 ? '+' : '−'}${fmtMoney(Math.abs(delta))}`;
  const what = groups.filter(Boolean).join(' · ');
  return `${price}${what ? `${delta > 0 ? ' for ' : ' with '}${what}` : ''}${same ? `; same ${same}` : ''}`;
}

/** The trade-off of a 1-city alternative against Lowest price: { line, delta, same: 'flight' | 'stay' | null }. */
export function tradeOff(plan, base, brief) {
  const sameFlight = plan.flight.id === base.flight.id;
  const sameStay = plan.stay.id === base.stay.id;
  const delta = plan.total - base.total;
  const groups = [
    sameFlight ? '' : flightTradeBits(plan.flight, base.flight, plan.cabin).join(', '),
    sameStay ? '' : stayTradeBits(plan.stay, base.stay, brief.anchor.value).join(', '),
  ];
  const same = sameFlight ? 'flight' : sameStay ? 'stay' : null;
  return { line: tradeLine(delta, groups, same), delta, same };
}


/**
 * The better cabin to search, or null (decision #65, #64: 1 extra flight
 * search, so only when the intake reading says the traveler would pay for it).
 * The meaning lives in the reading's `upgrade` pref description, not here.
 */
export function upgradeCabin(brief) {
  const want = brief.prefs && brief.prefs.upgrade_interest && brief.prefs.upgrade_interest.value === true;
  return want ? CABIN_UP[(brief.cabin && brief.cabin.value) || 'economy'] || null : null;
}

/** Apply the layout call's choice: its 2 alternatives (checked keys) and its checked caveat lines. */
export function applyLayoutChoice(result, layout, brief) {
  if (!layout || !Array.isArray(result.options) || !result.plans.length) return;
  const asked = layout.alternatives || [];
  if (asked.length) {
    result.plans = plansWithAlternatives(result.plans[0], result.options, brief, asked);
    if (result.plans.length >= 3) result.fewer = [];
  }
  for (const p of result.plans) {
    const line = layout.caveat_lines && layout.caveat_lines[p.key];
    if (line && p.caveats && p.caveats.length) p.caveat_line = line;
  }
}

// ---- Nothing passes every check (rev 00044: 11 flights, all failed F3) ------------

/**
 * Closest mode stays narrow (PL, rev 00044): a flight may miss only a long
 * journey (F2), night hours (F4) or mixed airlines with no stated ticketing;
 * the stay must pass every check. Toggles the traveler set and every other
 * check keep the R8 "Try this" rows and the R23 line.
 */
const CLOSEST_FLIGHT = (f, maxRatio) => (f.failures || []).every((id) => (id === 'F2' && withinRatio(f, maxRatio)) || id === 'F4' || (id === 'F3' && f.f3_mixed_only === true));
/** A long journey counts only up to the widest "Allow journeys up to N×" row the PM offers (2× today). */
const withinRatio = (f, r) => f.directions.every((d, i) => !Number.isFinite((f.fastest_journey_min || [])[i]) || d.journey_min <= r * f.fastest_journey_min[i]);
const maxJourneyRatio = (config) => Math.max(config.flight_checks.F2_max_journey_ratio,
  ...(config.relaxations || []).map((r) => (r.set && r.set['flight_checks.F2_max_journey_ratio']) || 0));
const softness = (o) => (o.failures || []).length;
/** A flight closest mode may show (passing flights count too); shared with the 2-city build (multi.js). */
export const closestFlightOk = (f, config) => CLOSEST_FLIGHT(f, maxJourneyRatio(config));

export const CLOSEST_HEADER = 'No plan passes every check. These come closest; each says what it misses.';

/**
 * Decision #65: when no plan passes every check, up to 3 plans from the
 * closest offers: the fewest and softest failures first, then the lowest
 * total. Too-short connections, airport changes, stated separate tickets,
 * unknown fares and prices stay out (safety and facts). Each plan's caveats
 * say what it misses; the first is shown as Lowest price with them at the top.
 */
export function buildClosest({ flights, staysIn, brief, config }) {
  const ratio = maxJourneyRatio(config);
  const usable = flights.filter((f) => CLOSEST_FLIGHT(f, ratio));
  const budget = budgetOf(brief);
  const combos = [];
  for (const f of usable) {
    const { stays } = staysIn(f.stay_window);
    for (const s of stays.filter((x) => x.failures.length === 0)) combos.push({ f, s, rank: [softness(f), f.total + s.total] });
  }
  combos.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);
  const plans = [];
  const usedFlights = new Set();
  // Different flights first (the flights are what failed), then other stays.
  for (const pass of [true, false]) {
    for (const c of combos) {
      if (plans.length >= 3) break;
      if (plans.some((p) => p.flight.id === c.f.id && p.stay.id === c.s.id) || (pass && usedFlights.has(c.f.id))) continue;
      const key = plans.length === 0 ? 'cheapest' : `close_${plans.length + 1}`;
      const plan = makePlan(key, c.f, c.s, brief);
      plan.label = plans.length ? 'Also close' : 'Closest'; // never "Lowest price" here: a later option can cost less
      if (plans.length) { plan.runner_up = true; plan.base_flight_id = plans[0].flight.id; plan.base_stay_id = plans[0].stay.id; }
      plan.misses = [...c.f.failures, ...c.s.failures];
      plan.caveats = [...new Set(plan.misses.map((id) => missCaveat(id, c.f.failures.includes(id) ? c.f : c.s, brief, config)))];
      if (budget && plan.total > budget) plan.caveats.push(`${fmtMoney(plan.total - budget)} over your budget`);
      plan.closest = true;
      plans.push(plan);
      usedFlights.add(c.f.id);
    }
  }
  for (const p of plans) p.delta = p.total - plans[0].total;
  return plans;
}
