// Pick plans (spec §4). A plan is one good round-trip flight + one good stay.
//
//   Cheapest good  lowest total trip cost; ties go to the shorter journey.
//   Fastest        the good flight with the shortest total journey, with the
//                  Cheapest good stay. Shown only if it saves ≥ 2 h.
//   Best located   the Cheapest good flight, with the good stay closest to the
//                  anchor (ties go to the cheaper). Shown only if ≥ 10 min closer.
//
// Alternatives must cost ≤ 1.3 × Cheapest good and stay within the budget;
// if the best one breaks the cap we use the best one that fits. Never pad to 3.

import { partySize } from './normalize.js';

/**
 * Stays can be one list (all flights share the trip dates) or a function
 * flight → good stays priced for that flight's stay window (spec §4 Stay
 * dates: check-in on the landing date). Both shapes become a function here.
 */
const staysFor = (stays) => (typeof stays === 'function' ? stays : () => stays);

export const PLAN_LABELS = {
  cheapest: 'Cheapest good',
  fastest: 'Fastest',
  best_located: 'Best located',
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
  const fit = byJourney.find((f) => sameStay(f) && f.total + sameStay(f).total <= cap);
  if (!fit) return null;
  const saving = cheapest.flight.journey_total_min - fit.journey_total_min;
  if (saving < config.plans.fastest_min_saving_min) return null;
  const plan = makePlan('fastest', fit, sameStay(fit), brief);
  plan.saving_min = saving;
  return plan;
}

export function pickBestLocated(stays, cheapest, brief, config) {
  const cap = alternativeCap(cheapest.total, brief, config);
  const byDistance = [...staysFor(stays)(cheapest.flight)].sort((a, b) => a.minutes_to_anchor - b.minutes_to_anchor || a.total - b.total);
  const fit = byDistance.find((s) => cheapest.flight.total + s.total <= cap);
  if (!fit) return null;
  const closer = cheapest.stay.minutes_to_anchor - fit.minutes_to_anchor;
  if (closer < config.plans.best_located_min_closer_min) return null;
  const plan = makePlan('best_located', cheapest.flight, fit, brief);
  plan.closer_min = closer;
  return plan;
}

/**
 * Pick up to three plans from good flights and good stays.
 * Returns { plans, fewer: ['no_faster' | 'no_closer'], over_budget }.
 */
export function pickPlans(goodFlights, goodStays, brief, config) {
  const cheapest = pickCheapest(goodFlights, goodStays, brief);
  if (!cheapest) return { plans: [], fewer: [], over_budget: 0 };

  const plans = [cheapest];
  const fewer = [];
  const fastest = pickFastest(goodFlights, cheapest, brief, config, goodStays);
  if (fastest) plans.push(fastest); else fewer.push('no_faster');
  const located = pickBestLocated(goodStays, cheapest, brief, config);
  if (located) plans.push(located); else fewer.push('no_closer');

  for (const p of plans) p.delta = p.total - cheapest.total;

  const budget = brief.budget && brief.budget.amount;
  const over = budget && cheapest.total > budget ? cheapest.total - budget : 0;
  return { plans, fewer, over_budget: over };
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
