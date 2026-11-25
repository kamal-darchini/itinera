// Pick plans (spec §4). A plan is one good round-trip flight + one good stay.
//
//   Cheapest good  lowest total trip cost; ties go to the shorter journey.
//                  (Shown to travelers as "Lowest price"; the key stays `cheapest`.)
//   Fastest        the good flight with the shortest total journey, with the
//                  Cheapest good stay. Shown only if it saves ≥ 2 h.
//   Best located   the Cheapest good flight, with the good stay closest to the
//                  anchor (ties go to the cheaper). Shown only if ≥ 10 min closer.
//   More comfort   the Cheapest good flight, with the good stay that has the most
//                  stars, then the best reviews, then the lower price (Loop 1,
//                  R18). Shown only with more stars, or the same stars and
//                  reviews ≥ 0.5 higher. Ordered, never weighted.
//
// Fastest and Best located must cost ≤ 1.3 × Cheapest good and stay within the
// budget; More comfort may use the whole budget (else 1.3×; config
// plans.comfort_cap). If the best one breaks its cap we use the best one that
// fits. At most 2 alternatives, in the order Fastest, Best located, More
// comfort (More comfort first when the traveler asked for a hotel class), no
// duplicate flight + stay, never padded to 3 (R19).

import { partySize } from './normalize.js';
import { styleSpread } from './style.js';

/**
 * Stays can be one list (all flights share the trip dates) or a function
 * flight → good stays priced for that flight's stay window (spec §4 Stay
 * dates: check-in on the landing date). Both shapes become a function here.
 */
const staysFor = (stays) => (typeof stays === 'function' ? stays : () => stays);

// What travelers read (Designer loop-1 copy pass; PL decision: copy only, keys unchanged).
export const PLAN_LABELS = {
  cheapest: 'Lowest price',
  fastest: 'Fastest',
  best_located: 'Best located',
  more_comfort: 'More comfort',
};

/** Build one plan object from a flight and a stay. */
export function makePlan(key, flight, stay, brief) {
  const total = flight.total + stay.total;
  return {
    key,
    label: PLAN_LABELS[key],
    flight,
    stay,
    total,
    per_person: Math.round(total / partySize(brief)),
  };
}

/** The most an alternative may cost: 1.3 × Cheapest good, and never over the budget. */
export function alternativeCap(cheapestTotal, brief, config) {
  const cap = cheapestTotal * config.plans.alternative_cost_cap_ratio;
  const budget = brief.budget && brief.budget.amount ? brief.budget.amount : Infinity;
  return Math.min(cap, budget);
}

export function pickCheapest(flights, stays, brief) {
  let best = null;
  for (const f of flights) {
    for (const s of staysFor(stays)(f)) {
      const total = f.total + s.total;
      const better = !best || total < best.total ||
        (total === best.total && f.journey_total_min < best.flight.journey_total_min);
      if (better) best = { flight: f, stay: s, total };
    }
  }
  return best ? makePlan('cheapest', best.flight, best.stay, brief) : null;
}

export function pickFastest(flights, cheapest, brief, config, stays = [cheapest.stay]) {
  const cap = alternativeCap(cheapest.total, brief, config);
  // The same stay as Cheapest good, priced for this flight's stay window.
  const sameStay = (f) => staysFor(stays)(f).find((s) => s.id === cheapest.stay.id);
  const byJourney = [...flights].sort((a, b) => a.journey_total_min - b.journey_total_min || a.total - b.total);
  const min = config.plans.fastest_min_saving_min;
  const fit = byJourney.find((f) => sameStay(f) && f.total + sameStay(f).total <= cap);
  if (!fit || cheapest.flight.journey_total_min - fit.journey_total_min < min) {
    // Would a flight 2 h faster exist without the cap? Then the cap blocked it (R20 wording).
    const capped = byJourney.some((f) => sameStay(f) && cheapest.flight.journey_total_min - f.journey_total_min >= min);
    return { plan: null, capped };
  }
  const plan = makePlan('fastest', fit, sameStay(fit), brief);
  plan.saving_min = cheapest.flight.journey_total_min - fit.journey_total_min;
  return { plan, capped: false };
}

export function pickBestLocated(stays, cheapest, brief, config) {
  if (styleSpread(brief)) return { plan: null, capped: false }; // RESORT-1: no one centre to be closer to
  const cap = alternativeCap(cheapest.total, brief, config);
  const byDistance = [...staysFor(stays)(cheapest.flight)].sort((a, b) => a.minutes_to_anchor - b.minutes_to_anchor || a.total - b.total);
  const min = config.plans.best_located_min_closer_min;
  const fit = byDistance.find((s) => cheapest.flight.total + s.total <= cap);
  if (!fit || cheapest.stay.minutes_to_anchor - fit.minutes_to_anchor < min) {
    // Is a stay 10 min closer there at a higher price? Then the cap blocked it (R20 Loop 2 wording).
    const capped = byDistance.some((s) => cheapest.stay.minutes_to_anchor - s.minutes_to_anchor >= min);
    return { plan: null, capped };
  }
  const plan = makePlan('best_located', cheapest.flight, fit, brief);
  plan.closer_min = cheapest.stay.minutes_to_anchor - fit.minutes_to_anchor;
  return { plan, capped: false };
}

// ---- More comfort (Loop 1, R18) ---------------------------------------------

/** Stars as a number for ordering: a class the source doesn't list counts as 0 (never estimated). */
const starsOf = (s) => (Number.isFinite(s.stars) ? s.stars : 0);
/** Review score out of 10, or null when unknown (only test stubs lack it; S2 drops real ones). */
const scoreOf = (s) => (s.review && Number.isFinite(s.review.score10) ? s.review.score10 : null);

/**
 * More comfort may spend the budget's headroom (decision #42, Q7 = a):
 * the budget when one is given, otherwise 1.3 × Cheapest good.
 * config.plans.comfort_cap = 'ratio' switches it to the other alternatives' cap (Q7 = b).
 */
export function comfortCap(cheapestTotal, brief, config) {
  const budget = brief.budget && brief.budget.amount ? brief.budget.amount : null;
  if (config.plans.comfort_cap === 'budget' && budget) return budget;
  return alternativeCap(cheapestTotal, brief, config);
}

/**
 * Which cap applies to an alternative, for the R20 wording: 'budget' ("within
 * your budget") or 'ratio' ("for up to 30% more"): the tighter of the two.
 */
export function capKind(key, cheapestTotal, brief, config) {
  const budget = brief.budget && brief.budget.amount ? brief.budget.amount : null;
  if (!budget) return 'ratio';
  if (key === 'more_comfort' && config.plans.comfort_cap === 'budget') return 'budget';
  return budget <= cheapestTotal * config.plans.alternative_cost_cap_ratio ? 'budget' : 'ratio';
}

/** True when stay `a` is more comfortable than `b`: more stars, then better reviews, then cheaper. */
function comfortOrder(a, b) {
  return starsOf(b) - starsOf(a) || (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1) || a.total - b.total;
}

/**
 * The Cheapest good flight with the most comfortable good stay that fits the cap.
 * Returns { plan } or { plan: null, reason } with reason one of:
 *   'budget_stay'  the traveler asked for a budget stay (R16)
 *   'no_class'     no good stay lists its class, and none rates ≥ 0.5 higher
 *   'none_fits'    no higher-class or better-rated stay fits the cap
 */
export function pickMoreComfort(stays, cheapest, brief, config) {
  const hc = brief.toggles && brief.toggles.hotel_class;
  if (hc && hc.budget) return { plan: null, reason: 'budget_stay' };
  const cap = comfortCap(cheapest.total, brief, config);
  const pool = staysFor(stays)(cheapest.flight);
  const fit = [...pool].filter((s) => cheapest.flight.total + s.total <= cap).sort(comfortOrder)[0];
  const base = cheapest.stay;
  const p = config.plans;
  const gain = fit && scoreOf(fit) !== null && scoreOf(base) !== null ? scoreOf(fit) - scoreOf(base) : -Infinity;
  // A small epsilon: scores are rounded to 0.1, so 9.1 − 8.6 must count as 0.5.
  const better = fit && fit.id !== base.id && (starsOf(fit) - starsOf(base) >= p.comfort_min_extra_stars
    || (starsOf(fit) === starsOf(base) && gain >= p.comfort_min_review_gain - 1e-9));
  if (!better) {
    const anyClass = pool.some((s) => Number.isFinite(s.stars));
    return { plan: null, reason: anyClass ? 'none_fits' : 'no_class' };
  }
  const plan = makePlan('more_comfort', cheapest.flight, fit, brief);
  plan.comfort = { stars: fit.stars, score: scoreOf(fit), base_stars: base.stars, base_score: scoreOf(base) };
  return { plan };
}

/** R19: the order alternatives are taken in. More comfort first when a hotel class is asked. */
export function alternativeOrder(brief) {
  const hc = brief.toggles && brief.toggles.hotel_class;
  return hc && hc.on && !hc.budget ? ['more_comfort', 'fastest', 'best_located'] : ['fastest', 'best_located', 'more_comfort'];
}

/**
 * Pick up to three plans from good flights and good stays (§4, R18–R20).
 * Returns {
 *   plans,                 Cheapest good first, then ≤ 2 alternatives in the R19 order
 *   fewer: [{ key, code, cap }]   every type not shown and why (empty with 3 plans);
 *                          code: 'no_faster' | 'no_closer' | 'no_comfort' |
 *                          'comfort_budget_stay' | 'comfort_no_class' | 'over_budget'
 *   qualified: [key]       alternative types that qualified (metrics, §6)
 *   over_budget            dollars over the budget, or 0
 * }
 */
export function pickPlans(goodFlights, goodStays, brief, config) {
  const cheapest = pickCheapest(goodFlights, goodStays, brief);
  if (!cheapest) return { plans: [], fewer: [], qualified: [], over_budget: 0 };
  cheapest.delta = 0;

  const budget = brief.budget && brief.budget.amount;
  const over = budget && cheapest.total > budget ? cheapest.total - budget : 0;
  // Every alternative must fit the budget, so an over-budget Cheapest good gets none (§4).
  if (over) return { plans: [cheapest], fewer: [{ key: 'all', code: 'over_budget', amount: over }], qualified: [], over_budget: over };

  const candidates = {
    fastest: () => {
      const r = pickFastest(goodFlights, cheapest, brief, config, goodStays);
      return r.plan ? { plan: r.plan } : { plan: null, code: 'no_faster', capped: r.capped };
    },
    best_located: () => {
      const r = pickBestLocated(goodStays, cheapest, brief, config);
      return r.plan ? { plan: r.plan } : { plan: null, code: 'no_closer', capped: r.capped };
    },
    more_comfort: () => {
      const r = pickMoreComfort(goodStays, cheapest, brief, config);
      if (r.plan) return { plan: r.plan };
      return { plan: null, code: { budget_stay: 'comfort_budget_stay', no_class: 'comfort_no_class', none_fits: 'no_comfort' }[r.reason] };
    },
  };

  const plans = [cheapest];
  const fewer = [];
  const qualified = [];
  for (const key of alternativeOrder(brief)) {
    const c = candidates[key]();
    if (!c.plan) {
      const cap = capKind(key, cheapest.total, brief, config);
      // The dollar cap for "for under $X": 1.3 × Lowest price, rounded down to $5 (R20 Loop 2 wording).
      const capAmount = Math.floor((cheapest.total * config.plans.alternative_cost_cap_ratio) / 5) * 5;
      fewer.push({ key, code: c.code, capped: Boolean(c.capped), cap, cap_amount: capAmount });
      continue;
    }
    qualified.push(key);
    // A duplicate flight + stay is shown once, under the earlier name (R19, AC43).
    if (plans.some((p) => p.flight.id === c.plan.flight.id && p.stay.id === c.plan.stay.id)) continue;
    if (plans.length < 3) plans.push(c.plan);
  }
  for (const p of plans) p.delta = p.total - cheapest.total;
  // R20 names missing types only when fewer than 3 plans show.
  return { plans, fewer: plans.length < 3 ? fewer : [], qualified, over_budget: 0 };
}

/**
 * Change one part (R11, AC26): swap in the flight or stay of another shown
 * plan. Returns a new plan object; the other part is unchanged.
 */
/** The flight and stay after swapping one part, the stay priced for the flight's stay window. */
function swapped(plan, part, offer, stays) {
  const flight = part === 'flight' ? offer : plan.flight;
  const pool = stays ? staysFor(stays)(flight) : [];
  const stayId = part === 'stay' ? offer.id : plan.stay.id;
  const stay = pool.find((s) => s.id === stayId) || (part === 'stay' ? offer : plan.stay);
  return { flight, stay };
}

export function swapPart(plan, part, offer, brief, cheapestTotal, stays) {
  const { flight, stay } = swapped(plan, part, offer, stays);
  const next = makePlan(plan.key, flight, stay, brief);
  next.delta = next.total - cheapestTotal;
  next.swapped = part;
  return next;
}

/** Parts the traveler may swap in: only those from the other shown plans (R11). */
export function swapOptions(plan, plans, part, stays) {
  const seen = new Set([plan[part].id]);
  const out = [];
  for (const p of plans) {
    const o = p[part];
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    // Delta = how the plan total would change, with the stay priced for the right dates.
    const next = swapped(plan, part, o, stays);
    const offer = part === 'stay' ? next.stay : o;
    out.push({ offer, delta: next.flight.total + next.stay.total - plan.total, in_plans: plans.filter((q) => q[part].id === o.id).map((q) => q.label) });
  }
  return out;
}
