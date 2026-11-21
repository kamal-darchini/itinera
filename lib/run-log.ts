// ============================================================================
// THE RUN LOG (backlog L7-T2, decision #54): what every search records so the
// spec §6 metrics, and later the RL layer, can be computed from runs alone.
//
//   rl          which team configuration ("arm") ran, and the probability it
//               had of being picked (propensity). One fixed arm today, so
//               propensity is 1. Off-policy evaluation divides by it later,
//               so it is never dropped (ORCHESTRATION "RL hooks").
//   cost        provider calls by source, Anthropic $ and ms for this run.
//   critic_score, critic
//               roadmap #8: the 0–1 critic score of the plan set and its parts
//               (src/curation/critic.js), set when the run finishes.
//   rating      empty (null) until the traveler rates.
//   thresholds  the rules actually used: config after the tapped relaxations,
//               plus the trip's own values (walk limit), with config.version.
//   summary     the §6 facts of the result: counts, drops per check, soft
//               wishes set aside, R8 rows offered, wish yes / no / not stated…
//   intake      who read the trip (Claude or keywords), its cost and time,
//               when the page sends the intake_id it got from /api/trips.
//
// Logging only: nothing here changes a search or a plan.
// ============================================================================

import type { Budget, Provider } from './cost.ts';
import type { IntakeRecord, RunRL, RunCost, Store, RunRecord } from './store/types.ts';
import { timingSafeEqual } from 'node:crypto';
import { walkLimit } from '../src/curation/checks.js';
import { criticScore } from '../src/curation/critic.js';

// ---- Team configurations (arms) ---------------------------------------------
/**
 * The in-product team configurations a run can use. v0 has one: the plain
 * code pipeline (intake → flights → live check → stays → curation). A later
 * bandit adds arms here with weights; the pick and its propensity stay honest.
 */
export const TEAM_CONFIGS: { id: string; weight: number }[] = [{ id: 'v0-code-pipeline', weight: 1 }];

/** Pick an arm with probability weight / total and say what that probability was. */
export function pickTeamConfig(rand: () => number = Math.random, arms = TEAM_CONFIGS): RunRL {
  const total = arms.reduce((t, a) => t + a.weight, 0);
  let x = rand() * total;
  const arm = arms.find((a) => (x -= a.weight) < 0) || arms[arms.length - 1];
  return { team_config: arm.id, propensity: arm.weight / total, policy: arms.length === 1 ? 'fixed' : 'weighted_random' };
}

// ---- Cost per run -----------------------------------------------------------
/**
 * The run's own view of the cost guard: every call still goes through the real
 * Budget (caps and kill switch unchanged); this only counts what this run used.
 */
export function meterBudget(budget: Budget) {
  const calls: Record<string, number> = { travelpayouts: 0, ignav: 0, liteapi: 0, anthropic: 0 };
  let llmUsd = 0;
  const metered = Object.create(budget) as Budget;
  metered.allowCall = async (provider: Provider) => {
    const d = await budget.allowCall(provider);
    if (d.ok) calls[provider] = (calls[provider] || 0) + 1;
    return d;
  };
  metered.settleLlm = async (reservedMicro: number, actualUsd: number) => {
    calls.anthropic += 1;
    llmUsd += actualUsd;
    return budget.settleLlm(reservedMicro, actualUsd);
  };
  const cost = (ms: number, intake: IntakeRecord | null = null): RunCost => ({
    calls: { ...calls },
    llm_usd: Math.round(llmUsd * 1e6) / 1e6,
    intake_usd: intake ? intake.usd : null,
    ms,
  });
  return { budget: metered, cost };
}

// ---- Thresholds used ----------------------------------------------------------
export function thresholdsUsed(config: any, brief: any, relaxations: string[] = []) {
  return {
    config_version: config.version,
    relaxations,
    flight_checks: config.flight_checks,
    stay_checks: config.stay_checks,
    toggles: config.toggles,
    plans: config.plans,
    // Per-trip values on the brief (R61, decision #57); config defaults when not said.
    trip: brief?.toggles?.walkable?.on ? { walk_max_min: walkLimit(brief, config) } : {},
  };
}

/** The fields every run record starts with, so even a failed run keeps its arm and propensity. */
export function runLogStart(rl: RunRL, config: any, brief: any, relaxations: string[] | undefined, intake: IntakeRecord | null): Partial<RunRecord> {
  return { rl, critic_score: null, rating: null, thresholds: thresholdsUsed(config, brief, relaxations || []), intake };
}

// ---- The §6 summary of a result ------------------------------------------------
const tally = (xs: string[]) => xs.reduce((m: Record<string, number>, x) => { m[x] = (m[x] || 0) + 1; return m; }, {});

/** Toggles that were on, with how they were read ("read", "inferred", "set", soft or hard). */
function togglesOn(brief: any) {
  const out: Record<string, any> = {};
  for (const [k, t] of Object.entries<any>(brief?.toggles || {})) {
    if (t && t.on) out[k] = { mark: t.mark, strength: t.strength || (t.mark === 'inferred' ? 'soft' : 'hard'), ...(k === 'must_haves' ? { items: t.items } : {}) };
  }
  return out;
}

/** Per stay wish: how many stays the source said yes / no / didn't say (spec §6 Loop 4). */
function wishShares(stays: any[]) {
  const out: Record<string, { yes: number; no: number; unknown: number }> = {};
  for (const s of stays) {
    for (const [w, v] of Object.entries<any>(s.wish_states || {})) {
      out[w] = out[w] || { yes: 0, no: 0, unknown: 0 };
      out[w][v === 'yes' || v === 'no' ? v : 'unknown'] += 1;
    }
  }
  return out;
}

export function runSummary(result: any, brief: any) {
  const flights: any[] = result.flights || [];
  const stays: any[] = result.stays || [];
  const plans: any[] = result.plans || [];
  return {
    multi_city: Boolean(result.multi),
    plans_shown: plans.length,
    plan_keys: plans.map((p) => p.key),
    plan_totals: plans.map((p) => p.total),
    fewer: (result.fewer || []).map((f: any) => ({ key: f.key, code: f.code })),
    qualified: result.qualified || [],
    counts: result.counts || null,
    dropped: (result.dropped || []).map((d: any) => ({ kind: d.kind, check: d.check, count: d.count })),
    f3_causes: tally(flights.filter((f) => f.failures && f.failures.includes('F3') && f.f3_cause).map((f) => f.f3_cause)),
    estimated_bags: { flights: flights.length, estimated: flights.filter((f) => f.bags && f.bags.status === 'estimated').length },
    toggles_on: togglesOn(brief),
    set_aside: result.set_aside || [],
    blocking: result.blocking ? { kind: result.blocking.kind, check: result.blocking.check } : null,
    relaxations_offered: (result.relaxations || []).map((r: any) => ({ id: r.id, plans: r.plans, from: r.from })),
    dead_end: Boolean(result.dead_end),
    notes: (result.notes || []).map((n: any) => n.code),
    unchecked_wishes: brief?.wishes || [],
    travelers: { adults: brief?.travelers?.adults ?? null, children: (brief?.travelers?.children || []).length, rooms: brief?.travelers?.adults ? Math.ceil(brief.travelers.adults / 2) : null },
    // §6 Loop 1: of the stays that passed, how many list a hotel class.
    listed_class: { good: stays.filter((s) => s.failures && s.failures.length === 0).length, listed: stays.filter((s) => s.failures && s.failures.length === 0 && typeof s.stars === 'number').length },
    stays_by_rooms: tally(stays.map((s) => String(s.room?.rooms ?? 1))),
    wish_states: wishShares(stays),
    price_changes: (result.price_changes || []).length,
    live: result.live ? result.live.status : null,
  };
}

// ---- Critic (roadmap #8) ------------------------------------------------------------
/** critic_score and its parts for a finished run. Logging only: never throws, never changes the result. */
export function criticFields(result: any, brief: any, intake: IntakeRecord | null): Pick<RunRecord, 'critic_score' | 'critic'> {
  try {
    const c: any = criticScore(result, brief, { intakeSource: intake ? intake.source : null });
    return { critic_score: c.score, critic: c };
  } catch (e: any) {
    console.warn(`critic failed: ${e?.message || e}`);
    return { critic_score: null, critic: null };
  }
}

// ---- Rating, later (API only) ----------------------------------------------------
/**
 * A traveler's rating of a plan set: 1–5, and/or which plan they would book
 * (roadmap #7: a plan key of this run, or 'none'). Either may come alone (the
 * page sends each on its own tap); what isn't sent keeps its earlier value.
 * `plan_key` is the older field (a plan key only); `chosen_plan` wins when both come.
 */
export function checkRating(body: any, run: RunRecord): { value: number | null; plan_key: string | null; chosen_plan: string | null | undefined } {
  const keys = Array.isArray(run.plans) ? (run.plans as any[]).map((p) => p.key) : [];
  const hasValue = body?.rating !== undefined && body?.rating !== null;
  const value = body?.rating;
  if (hasValue && (!Number.isInteger(value) || value < 1 || value > 5)) throw new Error('rating must be a whole number from 1 to 5');
  const plan = body?.plan_key ?? null;
  if (plan !== null && !keys.includes(plan)) throw new Error('plan_key is not a plan of this run');
  const chosenRaw = body?.chosen_plan !== undefined ? body.chosen_plan : plan !== null ? plan : undefined;
  if (chosenRaw !== undefined && chosenRaw !== null && chosenRaw !== 'none' && !keys.includes(chosenRaw)) throw new Error('chosen_plan is not a plan of this run (or "none")');
  if (!hasValue && chosenRaw === undefined) throw new Error('rating must be a whole number from 1 to 5');
  const keyOf = (c: any) => (c && c !== 'none' ? c : null);
  return { value: hasValue ? value : null, plan_key: keyOf(chosenRaw) ?? plan, chosen_plan: chosenRaw };
}

/** Read the intake the page links to (an id from /api/trips), or null. Untrusted id: shape-checked. */
export async function linkedIntake(store: Store, id: unknown): Promise<IntakeRecord | null> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return null;
  return store.getIntake(id);
}

/**
 * The store as this run sees it: every finishRun also writes the run's cost
 * (and usd = Anthropic $ of the search plus its linked intake). Everything
 * else is the real store.
 */
export function withRunCost(store: Store, meter: ReturnType<typeof meterBudget>, intake: IntakeRecord | null, elapsedMs: () => number): Store {
  const s = Object.create(store) as Store;
  s.finishRun = (runId: string, patch: Partial<RunRecord>) => {
    const cost = meter.cost(elapsedMs(), intake);
    return store.finishRun(runId, { ...patch, cost, usd: Math.round((cost.llm_usd + (cost.intake_usd || 0)) * 1e6) / 1e6 });
  };
  return s;
}

/**
 * POST /api/runs/:id/rating, as a plain function (the route only adapts it).
 * Allowed with `Authorization: Bearer <ITINERA_ADMIN_TOKEN>`, or (roadmap #7)
 * from the page while `ITINERA_RATING_OPEN=true` (opts.open). In open mode a
 * request a browser marks as cross-site (Sec-Fetch-Site) is refused. Sets the
 * run's rating and chosen plan (the last answer wins); never touches rl, cost
 * or the plans.
 */
export async function rateRun(store: Store, adminToken: string | null, runId: string, auth: string | null, body: any, now: Date = new Date(),
  opts: { open?: boolean; fetchSite?: string | null } = {}): Promise<{ status: number; body: any }> {
  const given = (auth || '').replace(/^Bearer\s+/i, '');
  const tokenOk = Boolean(adminToken && given && sameSecret(given, adminToken));
  if (!tokenOk) {
    if (!opts.open) {
      if (!adminToken) return { status: 403, body: { message: 'Rating is off (no admin token set).' } };
      return { status: 401, body: { message: 'Not allowed.' } };
    }
    if (opts.fetchSite && !['same-origin', 'none'].includes(opts.fetchSite)) return { status: 403, body: { message: 'Rate from the Itinera page.' } };
  }
  if (!/^[0-9a-f-]{36}$/.test(runId)) return { status: 404, body: { message: 'No such run.' } };
  const run = await store.getRun(runId);
  if (!run) return { status: 404, body: { message: 'No such run.' } };
  if (run.status !== 'done') return { status: 409, body: { message: 'Only a finished run can be rated.' } };
  let r;
  try { r = checkRating(body, run); } catch (e: any) { return { status: 400, body: { message: e.message } }; }
  const prev = run.rating || null;
  const value = r.value ?? (prev ? prev.value : null);
  const rating = value === null ? null : { value, plan_key: r.plan_key ?? (prev ? prev.plan_key : null), at: now.toISOString() };
  const chosen_plan = r.chosen_plan !== undefined ? r.chosen_plan : (run.chosen_plan ?? null);
  await store.finishRun(runId, { rating, chosen_plan });
  return { status: 200, body: { run_id: runId, rating, chosen_plan } };
}

/** Constant-time comparison, so the token can't be guessed by timing. */
function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Save one intake reading (/api/trips) and return its id, or null if the store failed: logging never breaks the intake. */
export async function recordIntake(store: Store, r: { source: 'claude' | 'keywords'; usd: number; ms: number; reason?: string | null }, now: Date = new Date(), newId: () => string = () => crypto.randomUUID()): Promise<string | null> {
  const id = newId();
  try {
    await store.recordIntake({ id, created_at: now.toISOString(), source: r.source, usd: r.usd || 0, ms: r.ms || 0, reason: r.reason ? String(r.reason).slice(0, 200) : null });
    return id;
  } catch (e: any) {
    console.warn(`intake record failed: ${e?.message || e}`);
    return null;
  }
}

// ---- §6 metrics from runs alone (proof that the log is enough) -------------------
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const share = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 1000 : null);

/**
 * The spec §6 metrics that the run log supports, computed from finished run
 * records only. Metrics that need page events (clicks, edits, opens) are not
 * here; docs/build-notes/l7-t2.md lists them.
 */
export function metricsFromRuns(runs: RunRecord[]) {
  const done = runs.filter((r) => r.status === 'done' && r.summary);
  const S = (r: RunRecord) => r.summary as any;
  const sum = (f: (r: RunRecord) => number) => done.reduce((t, r) => t + f(r), 0);
  const addInto = (into: Record<string, number>, from: Record<string, number>) => { for (const [k, v] of Object.entries(from || {})) into[k] = (into[k] || 0) + v; return into; };
  const drops: Record<string, number> = {};
  const aside: Record<string, number> = {};
  const r8: Record<string, number> = { single: 0, pair: 0, dead_end: 0 };
  const wishes: Record<string, { yes: number; no: number; unknown: number }> = {};
  const calls: Record<string, number> = {};
  const intake: Record<string, number> = {};
  for (const r of done) {
    for (const d of S(r).dropped || []) drops[`${d.kind}:${d.check}`] = (drops[`${d.kind}:${d.check}`] || 0) + d.count;
    for (const a of S(r).set_aside || []) aside[a] = (aside[a] || 0) + 1;
    const offered = S(r).relaxations_offered || [];
    if (offered.length) r8[offered.some((o: any) => String(o.id).includes('+')) ? 'pair' : 'single'] += 1;
    if (S(r).dead_end) r8.dead_end += 1;
    for (const [w, v] of Object.entries<any>(S(r).wish_states || {})) {
      wishes[w] = wishes[w] || { yes: 0, no: 0, unknown: 0 };
      for (const k of ['yes', 'no', 'unknown'] as const) wishes[w][k] += v[k] || 0;
    }
    addInto(calls, r.cost?.calls || {});
    const src = r.intake?.source || 'not_linked';
    intake[src] = (intake[src] || 0) + 1;
  }
  const rated = done.filter((r) => r.rating && Number.isInteger((r.rating as any).value));
  const flightsSeen = sum((r) => S(r).estimated_bags?.flights || 0);
  return {
    runs: runs.length,
    finished: done.length,
    // Cost
    calls_per_search: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, share(v, done.length)])),
    llm_usd_per_run: share(sum((r) => (r.cost?.llm_usd || 0) + (r.cost?.intake_usd || 0)), done.length),
    ms_p50: median(done.map((r) => r.cost?.ms ?? r.ms ?? 0)),
    // Quality
    share_with_a_plan: share(done.filter((r) => S(r).plans_shown >= 1).length, done.length),
    share_with_2_plans: share(done.filter((r) => S(r).plans_shown >= 2).length, done.length),
    plans_shown_avg: share(sum((r) => S(r).plans_shown), done.length),
    drops_per_check: drops,
    estimated_bags_share: share(sum((r) => S(r).estimated_bags?.estimated || 0), flightsSeen),
    critic_score_avg: share(sum((r) => r.critic_score || 0), done.filter((r) => typeof r.critic_score === 'number').length),
    // Value
    rating_avg: share(rated.reduce((t, r) => t + (r.rating as any).value, 0), rated.length),
    rated_runs: rated.length,
    // Roadmap #7: "Which would you book?" over the finished runs that answered.
    chosen_plan: done.reduce((m: Record<string, number>, r) => { const c = r.chosen_plan ?? (r.rating as any)?.plan_key ?? null; if (c) m[c] = (m[c] || 0) + 1; return m; }, {}),
    // Loop 2 / 4
    set_aside: aside,
    r8_rows: r8,
    wish_states: wishes,
    intake_source: intake,
    // RL: every run must carry its arm and propensity.
    missing_propensity: runs.filter((r) => !(r.rl && typeof r.rl.propensity === 'number' && r.rl.propensity > 0)).length,
  };
}
