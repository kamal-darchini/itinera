// ============================================================================
// THE CRITIC (roadmap #8): a 0–1 score for one plan set, in code, no LLM.
//
// A proxy reward: Kamal compares it with the traveler's own rating
// (`npm run rl:report`) to learn how far a cheap, automatic score tracks a
// real one. It never changes a search or a plan; it is only logged on the run
// (`critic_score`, and every part in `critic`).
//
// Parts (each 0–1) and weights, CRITIC_VERSION critic-v1:
//   checks    0.35  share of plans that pass every check (closest plans, #65, don't)
//   honesty   0.25  of the things the page must say for this result, the share it says
//                   (live check failed, wish set aside, over budget, fewer than 3 plans,
//                   no plan, a closest plan's misses, 2-city one-way pricing)
//   caveats   0.20  1 / (1 + caveats per plan): fewer "but…" lines is better
//   spread    0.10  the price spread between the plans, (max − min) / min, full at 25 %:
//                   the options are a real choice (a guess the ratings will test)
//   intake    0.10  1 when Claude read the trip, 0 for keywords or not linked
// No plan at all: checks, caveats and spread are 0.
//
// Same input → same score (no clock, no randomness, sorted iteration only).
// Works on the engine result and on its serialized JSON (the share-link
// snapshot), so old runs can be scored again offline.
// ============================================================================

import { planWarnings } from './present.js';

export const CRITIC_VERSION = 'critic-v1';
export const CRITIC_WEIGHTS = { checks: 0.35, honesty: 0.25, caveats: 0.2, spread: 0.1, intake: 0.1 };
export const SPREAD_FULL = 0.25;

const round3 = (x) => Math.round(x * 1000) / 1000;

/** Every offer of a plan: one flight + one stay, or (2-city) its flights and stays. */
function offers(plan) {
  if (plan.multi || Array.isArray(plan.flights)) return [...(plan.flights || []), ...(plan.stays || [])];
  return [plan.flight, plan.stay].filter(Boolean);
}

function passesEverything(plan) {
  if ((plan.misses || []).length) return false;
  return offers(plan).every((o) => !(o.failures || []).length);
}

/** The "but…" lines a plan carries. 1-city: the page's own list (present.js); 2-city: its caveats and unconfirmed wishes. */
function caveatCount(plan, brief) {
  if (!plan.multi && plan.flight && plan.stay) {
    try {
      return planWarnings(plan, { children: (brief?.travelers?.children || []).length }).length;
    } catch {
      /* a plan shape the page helper can't read: fall back to the plain count */
    }
  }
  const unconfirmed = offers(plan).reduce((n, o) => n + (o.unconfirmed || []).length, 0);
  return (plan.caveats || []).length + unconfirmed;
}

const ASIDE_CODES = new Set(['soft_aside', 'overnight_fallback', 'class_fallback', 'unstated_ok']);

/** What the page must say for this result, and whether the result says it. */
export function honestyItems(result) {
  const plans = result.plans || [];
  const codes = (result.notes || []).map((n) => n.code);
  const has = (c) => codes.includes(c);
  const items = [];
  if (result.live && result.live.status === 'failed') items.push({ id: 'live_failed', present: has('live_failed') });
  if ((result.set_aside || []).length) items.push({ id: 'set_aside', present: codes.some((c) => ASIDE_CODES.has(c)) });
  if (result.over_budget > 0) items.push({ id: 'over_budget', present: has('over_budget') });
  if (plans.length > 0 && plans.length < 3 && !result.closest && !result.multi) items.push({ id: 'fewer_why', present: (result.fewer || []).length > 0 });
  if (plans.length === 0) items.push({ id: 'no_plan_why', present: Boolean(result.blocking) || Boolean(result.dead_end) });
  const missing = plans.filter((p) => (p.misses || []).length);
  if (missing.length) items.push({ id: 'misses_named', present: missing.every((p) => (p.caveats || []).length > 0 || Boolean(p.caveat_line)) });
  if (result.multi && plans.length) items.push({ id: 'one_way_priced', present: has('multi_one_way') });
  return items;
}

/**
 * Score one plan set. `intakeSource` is the run's intake reading ('claude' |
 * 'keywords' | null). Returns { version, score, parts: { name: { value, weight, ...detail } } }.
 * @param {any} result
 * @param {any} brief
 * @param {{ intakeSource?: string | null }} [opts]
 */
export function criticScore(result, brief, { intakeSource = null } = {}) {
  const plans = (result && result.plans) || [];
  const n = plans.length;

  const passed = plans.filter(passesEverything).length;
  const checks = { value: n ? passed / n : 0, passed, plans: n };

  const items = honestyItems(result || {});
  const said = items.filter((i) => i.present).length;
  const honesty = { value: items.length ? said / items.length : 1, required: items.map((i) => i.id), missing: items.filter((i) => !i.present).map((i) => i.id) };

  const counts = plans.map((p) => caveatCount(p, brief));
  const perPlan = n ? counts.reduce((a, b) => a + b, 0) / n : 0;
  const caveats = { value: n ? 1 / (1 + perPlan) : 0, per_plan: round3(perPlan), counts };

  const totals = plans.map((p) => p.total).filter((t) => Number.isFinite(t) && t > 0);
  const rel = totals.length >= 2 ? (Math.max(...totals) - Math.min(...totals)) / Math.min(...totals) : 0;
  const spread = { value: Math.min(1, rel / SPREAD_FULL), relative: round3(rel) };

  const intake = { value: intakeSource === 'claude' ? 1 : 0, source: intakeSource || null };

  const parts = { checks, honesty, caveats, spread, intake };
  let score = 0;
  for (const k of Object.keys(CRITIC_WEIGHTS).sort()) {
    parts[k].value = round3(parts[k].value);
    parts[k].weight = CRITIC_WEIGHTS[k];
    score += CRITIC_WEIGHTS[k] * parts[k].value;
  }
  return { version: CRITIC_VERSION, score: round3(score), parts };
}

// ---- Critic against rating (npm run rl:report) ------------------------------

function ranks(xs) {
  const idx = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; // ties share their mean rank
    i = j + 1;
  }
  return r;
}

export function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? round3(sxy / Math.sqrt(sxx * syy)) : null;
}

export const spearman = (xs, ys) => (xs.length < 2 ? null : pearson(ranks(xs), ranks(ys)));

/**
 * Pairs (critic, rating) from run records: finished, live (sample runs are
 * counted apart), with both a critic score and a 1–5 rating.
 */
/** Roadmap #7: "Which would you book?" (a plan key or 'none'); older runs only have rating.plan_key. */
const chosenOf = (r) => (r.chosen_plan !== undefined && r.chosen_plan !== null ? r.chosen_plan : (r.rating && r.rating.plan_key) || null);

export function criticVsRating(runs) {
  const done = runs.filter((r) => r && r.status === 'done');
  const scored = done.filter((r) => typeof r.critic_score === 'number');
  const rated = scored.filter((r) => r.rating && Number.isInteger(r.rating.value));
  const live = rated.filter((r) => !r.sample);
  const pairs = live.map((r) => ({ id: r.id, created_at: r.created_at, critic: r.critic_score, rating: r.rating.value, chosen_plan: chosenOf(r), parts: r.critic ? Object.fromEntries(Object.entries(r.critic.parts || {}).map(([k, v]) => [k, v.value])) : null }))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
  const byRating = {};
  for (let v = 1; v <= 5; v++) {
    const xs = pairs.filter((p) => p.rating === v).map((p) => p.critic);
    byRating[v] = { runs: xs.length, critic_avg: xs.length ? round3(xs.reduce((a, b) => a + b, 0) / xs.length) : null };
  }
  // Which plan the traveler would book, over every finished live run that answered (rated or not).
  const chosen = {};
  for (const r of done.filter((x) => !x.sample && chosenOf(x))) chosen[chosenOf(r)] = (chosen[chosenOf(r)] || 0) + 1;
  const sortedChosen = Object.fromEntries(Object.entries(chosen).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const c = pairs.map((p) => p.critic);
  const r = pairs.map((p) => p.rating);
  return {
    runs: runs.length, finished: done.length, scored: scored.length, rated: rated.length,
    sample_rated: rated.length - live.length, pairs, chosen: sortedChosen,
    by_rating: byRating, pearson: pearson(c, r), spearman: spearman(c, r),
  };
}
