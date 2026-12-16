// ============================================================================
// THE ORCHESTRATOR: one search, start to finish. Plain code, not an LLM.
//
//   0. Cost guard: count the search against the daily cap (refuse if over).
//   1. Flights   from the chosen source (sample, Travelpayouts or Ignav).
//   2. Live check (Ignav) fills in connections and current prices for cached
//      fares. If it fails, say so and keep the cached fares (AC24).
//  2b. Re-check (decision #86, lib/flight-recheck.ts): a flight the last search
//      of this brief offered that this one didn't list is re-checked by its
//      Ignav id (≤ 2 calls; 0 when nothing is missing) and added back if priced.
//   3. Stays     searched per stay window: the landing date → the return date
//      of the flights (spec §4 Stay dates), the most common windows first,
//      at most ITINERA_STAY_WINDOWS_PER_SEARCH of them (each costs calls).
//   4. Curation  checks + plan picking (src/curation/engine.js).
//   5. Trace     every step to the store (runs/{id}/steps), and streamed to
//      the page as it happens.
//
// Roadmap #1 (lib/result-cache.ts): before step 0, the same live brief within
// 3 h is answered from its saved result: no provider or layout call, no search
// counted. `fresh: true` ("Check prices again") skips that.
//
// Every provider call goes through the cost guard inside its adapter. A whole
// run is cut off after ITINERA_RUN_TIMEOUT_MS.
// ============================================================================

import { configWithRelaxations } from '../src/curation/engine.js';
import { effectiveConfig } from '../src/curation/prefs.js';
import { isMultiCity, multiCityDates } from '../src/intake/parse.js';
import { briefChain } from '../src/trip/compose.js';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import type { Store, RunStep, RunRecord } from './store/types.ts';
import type { FetchLike } from './http.ts';
import type { Sources } from './providers/index.ts';
import type { SourceContext } from './providers/types.ts';
import { composeLayout, layoutLogLine, composeArrangement, arrangeLogLine, type Arrangement, type ArrangeLog } from './layout.ts';
import { candidateStays } from './layout.ts';
import { judgeStories, mergeStories } from './hotel-stories.ts';
import { flightStep, stepFromResult, resultScopes, resultPlanParts } from '../src/curation/arrange-steps.js';
import { saveSnapshot, snapshotResult } from './trip.ts';
import { loadPrevious, compareWith, priceRecord, type Previous } from './price-watch.ts';
import { applyLayoutChoice } from '../src/curation/options.js';
import { pickTeamConfig, meterBudget, linkedIntake, withRunCost, runLogStart, runSummary, criticFields } from './run-log.ts';
import { briefKey, lookup, remember, type CacheHit } from './result-cache.ts';
import { partCacheFor, partLogLine, type PartCache } from './part-cache.ts';
import { findNearbyDates, type NearbyResult } from './nearby-dates.ts';
import { loadPicks, stickOn, recordPicks, rememberPicks, type PriorPicks } from './sticky.ts';
import { withRecheckLinks } from './flight-recheck.ts';
import { holdVersion, countVersion, VERSION_TEXT, type VersionAsk } from './versions.ts';
import { capTake, capGive } from './user-caps.ts';
import { memWatch } from './mem.ts';
import { runHome } from './run-alive.ts';
import { tripOf } from '../src/trip/model.js';
import { pipelinePlan, runTripPipeline, chainPlan, runTripChain } from './trip-search.ts';

export type SearchEvent =
  | { type: 'step'; step: string; status: 'running' | 'done' | 'failed' | 'skipped'; looked?: number; passed?: number; note?: string; source?: string; part?: string }
  | { type: 'blocked'; reason: string; message: string; cap?: 'searches' | 'versions' }
  // Roadmap #1: `cached` when the result is a saved one (run_id is then the run that searched).
  // Roadmap #14: `prices_at` when some parts were reused from a recent search: the oldest one's check time.
  | { type: 'result'; run_id: string; sample: boolean; result: any; cached?: { checked_at: string; of_run: string }; price_change?: any; prices_at?: string }
  // Polish 3: the AI layout arrives after the plans, as its own event; `result` is the same plans re-chosen by it.
  | { type: 'layout'; run_id: string; layout: any; result: any }
  // Roadmap #3: cheaper nearby dates (cached fares), after the plans; sent only when there is one.
  | { type: 'nearby'; run_id: string; nearby: NearbyResult }
  // North-star #6, part 2: the first results, the flights alone before the hotels (part 'trip' or 'leg:<key>').
  | { type: 'flights'; run_id: string; part: string; looked: number; passed: number; closest: boolean; picks: any[] }
  | { type: 'error'; run_id: string; message: string };

export type SearchDeps = {
  settings: Settings;
  budget: Budget;
  store: Store;
  sources: Sources;
  fetch: FetchLike;
  data: { places: any; airports: any; offers: any; config: any };
  now?: () => number;
  newId?: () => string;
  /** Tests: the server's switches (ITINERA_ONE_PAGE); else process.env. */
  env?: Record<string, string | undefined>;
};

/** Backlog 3: the one page keeps the plans it drew; a late AI layout adds its words, not a new choice of plans. */
const keepsPlans = (deps: SearchDeps) => (deps.env || process.env).ITINERA_ONE_PAGE === 'true';

/**
 * Approved item 6 (the AI owns the page): the arrangement calls run on the one page only, with the AI layout
 * (ITINERA_AI_LAYOUT or the request's layout: 'ai') and paid calls on; never on sample data.
 */
const arrangesPage = (deps: SearchDeps, opts: { layout?: 'ai'; lazy?: boolean }, sample: boolean) => keepsPlans(deps) && (deps.settings.aiLayout || opts.layout === 'ai') && deps.settings.searchEnabled && !sample && !opts.lazy;

/** An arrangement call in flight: its result once it has landed (the plans don't wait for it). */
type EarlyArrange = { promise: Promise<{ arrange: Arrangement | null; log: ArrangeLog } | null>; done: boolean; value: Arrangement | null; log: ArrangeLog | null };
function startArrange(run: () => Promise<{ arrange: Arrangement | null; log: ArrangeLog }>, runId: string): EarlyArrange {
  const me: EarlyArrange = { promise: Promise.resolve(null), done: false, value: null, log: null };
  me.promise = run().then((r) => { me.done = true; me.value = r.arrange; me.log = r.log; console.log(arrangeLogLine(runId, r.log)); return r; })
    .catch((e: any) => { me.done = true; console.warn(`[run ${runId}] arrange failed: ${e?.message || e}`); return null; });
  return me;
}

/** The arrangement kept with the result: each grid's and the plan's, the later call adding to the earlier. */
function withArrange(result: any, a: Arrangement | null) {
  if (!a) return false;
  const cur = result.arrange || { steps: {} };
  result.arrange = { steps: { ...(cur.steps || {}), ...(a.steps || {}) }, ...(a.plan || cur.plan ? { plan: a.plan || cur.plan } : {}) };
  return true;
}

const BLOCKED_TEXT: Record<string, string> = {
  daily_search_cap: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer).",
};



/**
 * North-star #6, part 2: the flights that fit, judged by the same code the plans use, as soon as they
 * are in (code only, no call). null when they can't be judged on their own; the search goes on as before.
 */

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** The engine result as JSON for the page: functions dropped, stays per window kept for swaps. */
export function serializeResult(result: any) {
  if (result.multi) return { ...result }; // Loop 7: a 2-city result has no functions to drop (a copy: the layout may follow)
  const staysByWindow: Record<string, any[]> = {};
  for (const f of result.flights) {
    const k = f.stay_window.key;
    if (!(k in staysByWindow)) staysByWindow[k] = result.staysFor(f);
  }
  // Decision #65: better-cabin flights land on searched windows only, but say so per flight.
  for (const f of result.upgrade_flights || []) {
    const k = f.stay_window.key;
    if (!(k in staysByWindow)) staysByWindow[k] = result.staysFor(f);
  }
  const { staysFor, ...rest } = result;
  return { ...rest, stays_by_window: staysByWindow };
}

/**
 * Decision #59 (docs/specs/ai-pages.md), Polish 3: after the plans were sent, one
 * Haiku call composes the page, behind ITINERA_AI_LAYOUT or the request's
 * layout: 'ai' (honoured only with paid calls on). A checked layout goes out as
 * a second event with the plans re-chosen by it; the page applies it only if the
 * traveler hasn't started reading. Nothing is sent or logged when it isn't asked
 * for (AP1). Never throws: a layout failure leaves the plans as sent.
 */
async function layoutAfterResult(result: any, brief: any, opts: { layout?: 'ai'; lazy?: boolean }, d: { settings: Settings; budget: Budget; fetch: FetchLike; store?: Store | null; now: () => number; sample: boolean; onLayout?: () => void; keepPlans?: boolean; config?: any; arrange?: { early: EarlyArrange | null } | null }, runId: string, emit: (e: SearchEvent) => void) {
  const s = d.settings;
  // Compare plans (#97): a version's layout and arrangement wait until it is first opened (layoutLater).
  if (opts.lazy) return null;
  if (!((s.aiLayout || opts.layout === 'ai') && s.searchEnabled && !d.sample && result.plans.length)) return null;
  try {
    // Approved item 6: each city's hotel grid is arranged alongside the layout (neither waits for the other).
    const hotelSteps = d.arrange ? resultScopes(result, brief).filter((x: string) => x.startsWith('hotels-')).map((x: string) => stepFromResult(result, brief, d.config, x)).filter(Boolean) : [];
    const hotels = hotelSteps.length ? startArrange(() => composeArrangement(hotelSteps, brief, null, { settings: s, budget: d.budget, fetch: d.fetch, now: d.now }), runId) : null;
    // HOTEL-1: Historic & unique is decided once per hotel and kept (lib/hotel-stories.ts), alongside the layout.
    // RESORT-1: a trip about a kind of stay judged its hotels before the plans: what was kept is read, nothing asked again.
    const judging = judgeStories(candidateStays(result), { keptOnly: Boolean(result.style_judged), settings: s, budget: d.budget, fetch: d.fetch, store: d.store, now: d.now }).catch(() => null);
    const l = await composeLayout(result, brief, { settings: s, budget: d.budget, fetch: d.fetch, now: d.now });
    const judged = await judging;
    // The Flights step's arrangement normally came with the plans; one that landed after them comes now.
    const early = d.arrange && d.arrange.early ? await d.arrange.early.promise : null;
    const lateEarly = Boolean(early && early.arrange && !result.arrange) && withArrange(result, early!.arrange);
    const hot = hotels ? await hotels.promise : null;
    const arranged = withArrange(result, hot && hot.arrange) || lateEarly;
    if (l.layout) {
      result.layout = l.layout;
      // Backlog 3 (b): on the one page the traveler is already picking from the plans sent: they stay (its
      // caveat lines still apply to them); elsewhere the layout's own choice of alternatives replaces them.
      applyLayoutChoice(result, d.keepPlans ? { ...l.layout, alternatives: [] } : l.layout, brief);
      d.onLayout?.(); // the picks again: the layout may reorder the plans or stress the walk
    }
    const stories = judged ? mergeStories(l.layout && l.layout.stories, judged.stories) : null;
    if (stories) {
      if (l.layout) l.layout.stories = stories;
      result.layout = { ...(result.layout || {}), stories };
    }
    const told = Boolean(stories && Object.keys(stories).length);
    if (l.layout || arranged || told) emit({ type: 'layout', run_id: runId, layout: l.layout || (told ? { stories } : {}), result: serializeResult(result) });
    console.log(layoutLogLine(runId, l.log)); // one timing line per layout call: ms, tokens, usd, ok or why not
    const logs = [early && early.log, hot && hot.log].filter(Boolean) as ArrangeLog[];
    const sl = judged && judged.log.asked ? { stories: judged.log, usd: Math.round((l.log.usd + judged.log.usd) * 1e6) / 1e6 } : {};
    return logs.length ? { ...l.log, ...sl, arrange: logs } : { ...l.log, ...sl }; // the run's own cost counts every call (the cost guard's meter)
  } catch (e: any) {
    console.warn(`[run ${runId}] layout failed: ${e?.message || e}`);
    return { source: 'default' as const, plan: null, ms: 0, usd: 0, reason: 'error' };
  }
}

/**
 * Roadmap #3 (lib/nearby-dates.ts): after the plans were sent, cheaper dates ±2 days
 * from Aviasales' cached month fares, as one {type:"nearby"} event. 1 call (2 when
 * the range crosses a month), each through the Travelpayouts daily cap. Skipped
 * steps are not logged; a run step records calls and what was found. Never throws.
 */
async function nearbyAfterResult(result: any, brief: any, d: { sources: Sources; ctx: SourceContext; data: SearchDeps['data']; now: () => number }, runId: string, emit: (e: SearchEvent) => void, log: (s: Omit<RunStep, 'at'>) => Promise<void>) {
  const t0 = d.now();
  try {
    const r = await findNearbyDates(brief, result, { source: d.sources.nearby, sample: d.sources.sample, ctx: d.ctx, config: d.data.config, places: d.data.places, now: d.now() });
    if (r.nearby) emit({ type: 'nearby', run_id: runId, nearby: r.nearby });
    if (r.calls || (r.reason && r.reason.startsWith('paused'))) {
      await log({ step: 'nearby_dates', status: r.reason === 'error' ? 'failed' : 'done', ms: d.now() - t0, source: d.sources.nearby?.name || 'Aviasales', calls: r.calls, looked: r.looked, passed: r.nearby ? r.nearby.options.length : 0,
        ...(r.reason ? { note: r.reason } : {}), ...(r.nearby ? { details: { options: r.nearby.options.map((o) => ({ start: o.start, end: o.end, saving: o.saving })) } } : {}) });
    }
  } catch (e: any) {
    console.warn(`[run ${runId}] nearby dates failed: ${e?.message || e}`);
  }
}

// Roadmap #23: compareTo / pick, sent with fresh ("Check prices again"): the run on screen and the pair kept on it.
// onRun (north-star #6): told the run id once the run is in the store, so the page can resume by id.
// version / lazy (compare plans, #97): a version of the trip `version.trip`, checked against the version limits
// (lib/versions.ts), its AI layout and arrangement left for when it is first opened (layoutLater).
type SearchOpts = { relaxations?: string[]; intakeId?: string; layout?: 'ai'; fresh?: boolean; compareTo?: string | null; pick?: any; onRun?: (runId: string) => void; version?: VersionAsk | null; lazy?: boolean; user?: string | null };

/** The sources in the cache key: a sample result never answers a live search, nor one source another's. */
export function sourcesTag(s: Sources): string {
  return [s.sample ? 'sample' : 'live', s.flights.name, s.liveCheck?.name || '-', s.stays.name, s.upgrade?.name || '-'].join('|');
}

/**
 * Same picks on a repeat search (lib/sticky.ts): the earlier picks go on the result as
 * `sticky` (before it is sent, and again after the layout). 0 provider calls.
 */
function stickTo(result: any, brief: any, config: any, prior: PriorPicks) {
  if (!prior) return;
  const s = stickOn(serializeResult(result), brief, config, prior);
  if (s) result.sticky = s; else delete result.sticky;
}

/** Keep this run's picks with its snapshot and point the brief at them. */
async function keepPicks(store: Store, kept: any, brief: any, config: any, prior: PriorPicks, runId: string, checkedAt: number, sample: boolean) {
  const picks = recordPicks(kept, brief, config, prior);
  await rememberPicks(store, brief, runId, checkedAt, sample, picks);
  return picks;
}

/**
 * Roadmap #1: answer from a saved result. The run log still gets a run (cache: 'hit',
 * cache_of: the run that searched, cost 0 calls); the page gets that run's id, so its
 * share link is the saved trip, and `cached.checked_at` for "Prices checked …".
 */
async function answerFromCache(hit: CacheHit, key: string, brief: any, config: any, opts: SearchOpts, deps: SearchDeps, runId: string, started: number, emit: (e: SearchEvent) => void): Promise<void> {
  const now = deps.now || Date.now;
  const meter = meterBudget(deps.budget);
  const intake = await linkedIntake(deps.store, opts.intakeId);
  const store = withRunCost(deps.store, meter, intake, () => now() - started);
  const of = hit.entry.run_id;
  await store.createRun({ id: runId, created_at: new Date(started).toISOString(), text: brief.text, brief, config_version: config.version, status: 'running', sample: false, steps: [], usd: 0, cache: 'hit', cache_of: of, brief_key: key, ...versionFields(opts), ...runLogStart(pickTeamConfig(), config, brief, opts.relaxations, intake) });
  const ageMin = Math.round(hit.ageMs / 60000);
  await store.addStep(runId, { step: 'cache', status: 'done', ms: now() - started, calls: 0, note: `Same search as run ${of}, ${ageMin} min ago: its result is shown.`, details: { of_run: of, checked_at: hit.entry.checked_at, age_min: ageMin }, at: new Date(now()).toISOString() });
  emit({ type: 'result', run_id: of, sample: false, result: hit.result, cached: { checked_at: hit.entry.checked_at, of_run: of } });
  console.log(`[run ${runId}] cache hit: run ${of}, ${ageMin} min old`);
  // Roadmap #3: no nearby dates on a saved answer: a cache hit makes 0 provider calls (roadmap #1).
  await store.finishRun(runId, {
    status: 'done', ms: now() - started, result_ms: now() - started,
    plans: (hit.result.plans || []).map((p: any) => ({ key: p.key, total: p.total })),
    ...criticFields(hit.result, brief, intake),
  });
}

/**
 * Roadmap #14: when parts were reused, one log line and one run step (calls and ages only), and the run's
 * "Prices checked" time is the oldest reused part's, so the page and the share link never call old prices new.
 */
async function partsDone(parts: PartCache, doneAt: number, runId: string, log: (s: Omit<RunStep, 'at'>) => Promise<void>): Promise<number> {
  if (!parts.reused.length) return doneAt;
  console.log(partLogLine(runId, parts));
  await log({ step: 'parts', status: 'done', ms: 0, calls: 0, note: `${parts.reused.length} part${parts.reused.length === 1 ? '' : 's'} reused from a recent search; ${parts.ran} searched again.`, details: { reused: parts.reused.map((u) => ({ call: u.call, age_min: u.age_min })), ran: parts.ran } });
  return parts.checkedAt(doneAt);
}
const pricesAt = (checkedAt: number, doneAt: number) => (checkedAt < doneAt ? { prices_at: new Date(checkedAt).toISOString() } : {});

/** Compare plans (#97): what a version's run record carries. */
// B4 (#127): `owner` (the signed-in user) lets "Delete my data" find the runs they started.
const versionFields = (opts: SearchOpts) => ({ ...(opts.version ? { version_of: opts.version.trip } : {}), ...(opts.lazy ? { lazy_layout: true } : {}), ...(opts.user ? { owner: opts.user } : {}) });

/**
 * One search. A version (opts.version) first checks the trip's limits: at most 4 versions, at most 2 of them
 * searching at once (lib/versions.ts); a refusal is a `blocked` event and spends nothing.
 */
export async function runSearch(brief: any, opts: SearchOpts, deps: SearchDeps, emit: (e: SearchEvent) => void): Promise<void> {
  if (!opts.version) return searchOnce(brief, opts, deps, emit);
  const hold = await holdVersion(deps.store, opts.version);
  if (!hold.ok) { emit({ type: 'blocked', reason: hold.reason, message: hold.message }); return; }
  try { await searchOnce(brief, opts, deps, emit); } finally { hold.release(); }
}

async function searchOnce(brief: any, opts: SearchOpts, deps: SearchDeps, emit: (e: SearchEvent) => void): Promise<void> {
  const now = deps.now || Date.now;
  const runId = (deps.newId || (() => crypto.randomUUID()))();
  const started = now();
  const { settings, budget, data } = deps;
  let sources = deps.sources;
  let store = deps.store;
  const steps: RunStep[] = [];
  const log = async (s: Omit<RunStep, 'at'>) => {
    const step = { ...s, at: new Date(now()).toISOString() };
    steps.push(step);
    await store.addStep(runId, step);
  };

  // Roadmap #1: the same live search within the cache time is answered from its saved result.
  const config = configWithRelaxations(data.config, opts.relaxations || []);
  const cacheTtl = settings.limits.resultCacheMin * 60_000;
  const cacheKey = !sources.sample && cacheTtl > 0
    ? briefKey(brief, { configVersion: config.version, relaxations: opts.relaxations || [], sources: sourcesTag(sources), revision: process.env.K_REVISION })
    : null;
  if (cacheKey && !opts.fresh) {
    const hit = await lookup(store, cacheKey, started, cacheTtl);
    if (hit) return answerFromCache(hit, cacheKey, brief, config, opts, deps, runId, started, emit);
  }
  const cacheLog = cacheKey ? { cache: 'miss' as const, brief_key: cacheKey, ...(opts.fresh ? { fresh: true } : {}) } : {};
  // Kept only when nothing failed along the way (a failed part may load next time).
  let cacheable = Boolean(cacheKey);
  // Roadmap #14 (lib/part-cache.ts): an edited trip re-runs only the flight and hotel calls whose own inputs changed;
  // the others reuse their answer from a search in the same cache time. "Check prices again" reuses nothing.
  const parts = partCacheFor(deps.sources, { store: deps.store, ttlMs: (settings.limits.partCacheMin ?? settings.limits.resultCacheMin) * 60_000, at: started, fresh: opts.fresh, runId });
  sources = parts.sources;

  // 0. Cost guard: the daily search cap.
  // Loop 7 (R49), trip model P5: a trip on one-way fares needs one Ignav call per flight; stop before any call if they
  // don't fit today (a round trip to one place is one call, checked by the source's own guard).
  const chainShape = isMultiCity(brief) || Boolean(brief.own_stays || brief.trip_end || brief.trip_start);
  const chainDays = chainShape && !sources.sample ? multiCityDates(brief) : null;
  if (chainDays) {
    const legs = briefChain(brief, chainDays).legs.length;
    if (legs > 1 && (await budget.callsLeft('ignav')) < legs) {
      emit({ type: 'blocked', reason: 'provider_cap', message: `Itinera has reached today's flight-search limit. This trip needs ${legs} flight searches; the limit resets at midnight UTC (4 pm Pacific, 5 pm in summer).` });
      return;
    }
  }
  // DEMO-1 (#111), B2 (#127): the person's own daily caps (a guest 5 searches, 2 of them versions; a member 3 and 1;
  // an owner none); a saved answer above is free.
  const capEnv = deps.env || process.env;
  const capReason = (role: string | null) => (role === 'guest' ? 'guest_cap' : 'user_cap');
  const guestSearch = await capTake(store, opts.user, 'searches', now(), capEnv);
  if (!guestSearch.ok) { emit({ type: 'blocked', reason: capReason(guestSearch.role), cap: 'searches', message: guestSearch.message! }); return; }
  const guestVersion = opts.version ? await capTake(store, opts.user, 'versions', now(), capEnv) : { ok: true, key: null, role: null, message: '' };
  if (!guestVersion.ok) { await capGive(store, guestSearch.key); emit({ type: 'blocked', reason: capReason(guestVersion.role), cap: 'versions', message: guestVersion.message! }); return; }
  const giveGuest = async () => { await capGive(store, guestSearch.key); await capGive(store, guestVersion.key); };
  // Compare plans (#97): a version that really searches counts against ITINERA_VERSIONS_PER_DAY (a saved answer doesn't).
  const versionDay = opts.version ? await countVersion(store, settings, now()) : null;
  if (versionDay && !versionDay.ok) {
    await giveGuest();
    emit({ type: 'blocked', reason: 'version_day_cap', message: VERSION_TEXT.day_cap });
    return;
  }
  const gate = await budget.startSearch();
  if (!gate.ok) {
    await giveGuest();
    if (versionDay) await store.increment(versionDay.key, -1).catch(() => 0); // nothing searched: the version isn't counted
    emit({ type: 'blocked', reason: gate.reason!, message: BLOCKED_TEXT[gate.reason!] || 'Searches are paused.' });
    return;
  }

  // L7-T2 run log (lib/run-log.ts): the arm and its propensity, a per-run
  // meter on the cost guard, and the intake reading the page links to.
  const rl = pickTeamConfig();
  const meter = meterBudget(budget);
  const intake = await linkedIntake(store, opts.intakeId);
  store = withRunCost(deps.store, meter, intake, () => now() - started);
  await store.createRun({ id: runId, created_at: new Date(started).toISOString(), text: brief.text, brief, config_version: config.version, status: 'running', sample: sources.sample, steps: [], usd: 0, ...runHome(), ...cacheLog, ...versionFields(opts), ...runLogStart(rl, config, brief, opts.relaxations, intake) });
  try { opts.onRun?.(runId); } catch { /* the stream is only told; the run goes on */ }
  // MEM-1: one memory line per search: the heap's peak, and what the stay windows read (counts only, no trip details).
  const mw = memWatch();
  const tally = { windows: 0, hotels: 0, rate_entries: 0, stays: 0, rates_mb: 0, cut: 0 };
  const ctx: SourceContext = {
    budget: meter.budget, fetch: deps.fetch, timeoutMs: settings.timeouts.providerMs, flightTimeoutMs: settings.timeouts.flightMs, now: started,
    data: { ...data, hotelsPerCall: settings.limits.hotelsPerRatesCall, hotelsPerSearch: settings.limits.hotelsPerSearch } as any,
    tally: (st) => {
      tally.windows += 1; tally.hotels += st.rate_hotels; tally.rate_entries += st.rate_entries; tally.stays += st.stays;
      tally.rates_mb += st.rates_mb || 0; if (st.rates_cut) tally.cut += 1;
      mw.mark();
    },
  };
  const memLine = () => {
    const m = mw.done();
    console.log(`[run ${runId}] memory: peak_heap_mb=${m.peak_heap_mb} heap_mb=${m.heap_mb} heap_limit_mb=${m.heap_limit_mb} rss_mb=${m.rss_mb} windows=${tally.windows} rate_hotels=${tally.hotels} rate_entries=${tally.rate_entries} rates_mb=${Math.round(tally.rates_mb * 10) / 10} stays=${tally.stays}${tally.cut ? ` rates_cut=${tally.cut}` : ''} ms=${now() - started}`);
  };

  // Loop 10 (R68): the trip's own limits and the thresholds this run uses, for later evaluation (RL log, #54).
  const eff = effectiveConfig(config, brief);
  await log({ step: 'prefs', status: 'done', ms: 0, details: {
    reader: brief.reader || null, prefs: brief.prefs || {}, config_version: config.version,
    effective: {
      F1_max_stops: eff.flight_checks.F1_max_stops, F2_max_journey_ratio: eff.flight_checks.F2_max_journey_ratio,
      F3_max_layover_min: eff.flight_checks.F3_max_layover_min, F4_earliest_departure: eff.flight_checks.F4_earliest_departure,
      S1_max_minutes_to_anchor: eff.stay_checks.S1_max_minutes_to_anchor, S2_min_score_out_of_10: eff.stay_checks.S2_min_score_out_of_10,
      walkable_max_walk_min: eff.toggles.walkable_max_walk_min,
    },
  } });

  const keep = async (checkedAt: number, kept: boolean) => {
    if (kept && cacheable && cacheKey) await remember(deps.store, cacheKey, runId, checkedAt);
  };
  // Roadmap #23: "Check prices again" reads the earlier run's stored record while this one searches (0 calls).
  const previous = opts.fresh && opts.compareTo && opts.compareTo !== runId ? loadPrevious(deps.store, opts.compareTo, opts.pick || null) : Promise.resolve(null);
  // Same picks on a repeat search: the last search of this brief's picks, read while this one searches (0 calls).
  const priorPicks = loadPicks(deps.store, brief, { sample: sources.sample, compareTo: opts.fresh ? opts.compareTo : null, runId });
  // Decision #86: the airline links a re-check by id gave for flights it couldn't bring back (by flight key).
  let recheckLinks: Record<string, string> = {};
  // Approved item 6: the Flights step's arrangement, started once the flights are judged.
  let earlyArr: EarlyArrange | null = null;
  // Live rev 00083: 2-city searches price 100 hotels per window (4 windows, one at a time) so they finish in time.
  // Trip model P4 (decision 122): every trip is searched as units (lib/trip-search.ts), the one path. A round trip to one
  // place: runTripPipeline; any other shape: runTripChain.
  const trip = tripOf(brief, data.places).trip;
  const unitPlan = pipelinePlan(trip, settings);
  if (!unitPlan) {
    const chain = chainPlan(trip, settings, brief);
    if (!chain) {
      console.log(`[run ${runId}] trip pipeline: this shape can't be searched`);
      await store.finishRun(runId, { status: 'failed', ms: now() - started, error: 'unsupported trip shape' });
      emit({ type: 'error', run_id: runId, message: "This trip's shape can't be searched yet. Say what to change." });
      memLine();
      return;
    }
    try { return await runChainSearch(brief, config, { ...deps, store, sources }, { ...ctx, data: { ...ctx.data, hotelsPerSearch: Math.min(settings.limits.hotelsPerSearch, settings.limits.hotelsPerSearchMulti) } as any }, runId, started, log, emit, opts, { fail: () => { cacheable = false; }, keep, intake, previous, priorPicks, parts, chain: { trip, ...chain } }); } finally { memLine(); }
  }

  // A round trip to one place: one round-trip fare and one stay (lib/trip-search.ts runTripPipeline).
  const search = () => runTripPipeline(brief, trip, unitPlan, {
    sources, ctx, data, settings, config, started, now, runId, store: deps.store, budget: meter.budget, fetch: deps.fetch, log, emit, priorPicks,
    fail: () => { cacheable = false; },
    onRecheckLinks: (links) => { recheckLinks = links; },
    onFlightsJudged: (judged) => {
      if (!arrangesPage(deps, opts, sources.sample)) return;
      const step = flightStep('flights', judged.flights, brief, config);
      earlyArr = startArrange(() => composeArrangement([step], brief, resultPlanParts({ multi: false }, brief), { settings, budget: meter.budget, fetch: deps.fetch, now }), runId);
    },
  });

  try {
    const result = await withTimeout(search(), settings.timeouts.runMs, 'The search');
    const doneAt = now();
    const checkedAt = await partsDone(parts, doneAt, runId, log);
    const prior = withRecheckLinks(await priorPicks, recheckLinks);
    stickTo(result, brief, config, prior);
    // Approved item 6: the Flights step's arrangement goes with the plans when it has landed (it normally has).
    { const ea = earlyArr as EarlyArrange | null; if (ea && ea.done) withArrange(result, ea.value); }
    const shown = serializeResult(result);
    const compared = compareWith(await previous, shown, brief, { checkedAt, sample: sources.sample });
    // Polish 3: the plans go out first, in the default layout; the AI layout follows.
    emit({ type: 'result', run_id: runId, sample: sources.sample, result: shown, ...(compared ? { price_change: compared.change } : {}), ...pricesAt(checkedAt, doneAt) });
    const resultMs = doneAt - started;
    // Backlog 3 (a): the run is done as soon as its plans exist (the default layout): the chat, a share link and
    // a reload can use it at once (chat moves were refused for ~13 s while the layout was on its way). The share
    // link's result is kept as shown now; the AI layout follows and, when it lands, keeps the result again.
    const finish = (extra: Partial<RunRecord> = {}) => {
      const kept = serializeResult(result); // taken now: a layout landing later can't change what this one keeps
      const fields = { plans: result.plans.map((p: any) => ({ key: p.key, flight: p.flight.id, stay: p.stay.id, total: p.total })), summary: runSummary(result, brief), ...criticFields(result, brief, intake) };
      const prices = priceRecord(kept, brief, { runId, checkedAt, sample: sources.sample }, compared);
      return (async () => {
        const picks = await keepPicks(deps.store, kept, brief, config, prior, runId, checkedAt, sources.sample);
        await keep(checkedAt, await saveSnapshot(store, runId, kept, { checkedAt, sample: sources.sample, relaxations: opts.relaxations, prices, picks }));
        await store.finishRun(runId, { status: 'done', ms: now() - started, result_ms: resultMs, ...fields, ...extra });
      })();
    };
    const done = finish();
    // Roadmap #3: nearby dates run alongside the AI layout; neither waits for the other.
    const nearbyDone = nearbyAfterResult(result, brief, { sources, ctx, data, now }, runId, emit, log);
    const layoutLog = await layoutAfterResult(result, brief, opts, { settings, budget: meter.budget, fetch: deps.fetch, store: deps.store, now, sample: sources.sample, keepPlans: keepsPlans(deps), onLayout: () => stickTo(result, brief, config, prior), config, arrange: arrangesPage(deps, opts, sources.sample) ? { early: earlyArr } : null }, runId, emit);
    await nearbyDone;
    await done;
    // NOPLAN-1: closest plans carry the AI's note; when it didn't come, the page's neutral code line stands, and the log says why.
    if (result.closest) console.log(`[run ${runId}] closest note: ${result.layout && result.layout.closest_note ? 'ai' : `code line (${layoutLog ? (layoutLog as any).reason || 'ai_no_note' : 'layout_off'})`}`);
    // The share link keeps the result with the layout, when one was applied (and the run log its layout line).
    if (layoutLog) await finish({ layout: layoutLog });
  } catch (e: any) {
    await store.finishRun(runId, { status: 'failed', ms: now() - started, error: String(e.message || e) });
    emit({ type: 'error', run_id: runId, message: String(e.message || e) });
  } finally {
    memLine();
  }
}

// ============================================================================
// A trip with more than a round trip to one place (2+ stays, open-jaw, one-way, flight-only, stay-only), searched as
// its units in trip order (lib/trip-search.ts runTripChain: one one-way fare per flight, one stay search per hotel
// window; SPEED-1's side-by-side scheduling and gating live there). This wraps the run: the gated budget (no new paid
// call once the run is over), the result, the kept snapshot, the layout.
// ============================================================================
async function runChainSearch(brief: any, config: any, deps: SearchDeps, ctx: SourceContext, runId: string, started: number, log: (s: any) => Promise<void>, emit: (e: SearchEvent) => void, opts: { layout?: 'ai'; relaxations?: string[]; lazy?: boolean } = {},
  reuse: { fail: () => void; keep: (checkedAt: number, kept: boolean) => Promise<void>; intake?: any; previous?: Promise<Previous>; priorPicks?: Promise<PriorPicks>; parts?: PartCache; chain: any }): Promise<void> {
  const now = deps.now || Date.now;
  const { settings, store, sources, data } = deps;
  let recheckLinks: Record<string, string> = {};
  let earlyArr: EarlyArrange | null = null; // approved item 6: each leg's flights, arranged while the hotels are searched
  // SPEED-1: once the run is over, the parts still working send nothing and start no new paid call.
  let stopped = false;
  const gated = Object.create(ctx.budget) as Budget;
  gated.allowCall = async (p: any) => (stopped ? { ok: false, reason: 'run_stopped' } : ctx.budget.allowCall(p));
  const pctx: SourceContext = { ...ctx, budget: gated };
  const say = (e: SearchEvent) => { if (!stopped) emit(e); };
  // SPEED-1: when each part ran (ms from the run's start), for one timing line per run.
  const timeline: Record<string, [number, number]> = {};
  const mark = (k: string, edge: 0 | 1) => { const v = timeline[k] || [0, 0]; v[edge] = now() - started; timeline[k] = v; };
  const priorP = reuse.priorPicks || Promise.resolve(null);
  // The trip's units, searched in trip order (lib/trip-search.ts runTripChain).
  const vc = reuse.chain;
  const search = () => runTripChain(brief, vc.trip, vc, {
    sources, ctx: pctx, data, settings, config, started, now, runId, log, say, mark, timeline, stopped: () => stopped, priorPicks: priorP,
    budget: deps.budget, fetch: deps.fetch,
    fail: reuse.fail,
    onRecheckLinks: (links) => { recheckLinks = links; },
    onLegsJudged: (judged) => {
      if (!arrangesPage(deps, opts, sources.sample)) return;
      const steps = judged.map((j, i) => flightStep(`flights-${i + 1}`, j.flights, brief, config));
      earlyArr = startArrange(() => composeArrangement(steps, brief, resultPlanParts({ multi: true }, brief), { settings, budget: ctx.budget, fetch: deps.fetch, now }), runId);
    },
  });
  try {
    const result = await withTimeout(search(), settings.timeouts.runMs, 'The search');
    const doneAt = now();
    const checkedAt = reuse.parts ? await partsDone(reuse.parts, doneAt, runId, log) : doneAt;
    const prior = withRecheckLinks(await (reuse.priorPicks || Promise.resolve(null)), recheckLinks);
    stickTo(result, brief, config, prior);
    { const ea = earlyArr as EarlyArrange | null; if (ea && ea.done) withArrange(result, ea.value); } // approved item 6: with the plans when it has landed
    const shown = serializeResult(result);
    const compared = compareWith(await (reuse.previous || Promise.resolve(null)), shown, brief, { checkedAt, sample: sources.sample });
    emit({ type: 'result', run_id: runId, sample: sources.sample, result: shown, ...(compared ? { price_change: compared.change } : {}), ...pricesAt(checkedAt, doneAt) });
    const resultMs = doneAt - started;
    // Backlog 3 (a): done as soon as the plans exist (as the 1-city run above); the layout keeps the result again.
    const finish = (extra: Partial<RunRecord> = {}) => {
      const kept = serializeResult(result);
      const fields = { plans: result.plans.map((p: any) => ({ key: p.key, flights: p.flights.map((f: any) => f.id), stays: p.stays.map((s: any) => s.id), total: p.total })), summary: runSummary(result, brief), ...criticFields(result, brief, reuse.intake || null) };
      const prices = priceRecord(kept, brief, { runId, checkedAt, sample: sources.sample }, compared);
      return (async () => {
        const picks = await keepPicks(store, kept, brief, config, prior, runId, checkedAt, sources.sample);
        await reuse.keep(checkedAt, await saveSnapshot(store, runId, kept, { checkedAt, sample: sources.sample, relaxations: opts.relaxations, prices, picks }));
        await store.finishRun(runId, { status: 'done', ms: now() - started, result_ms: resultMs, ...fields, ...extra });
      })();
    };
    const done = finish();
    // Polish 3: a 2-city trip gets the same one Haiku call (#59), with the 2-city row ids.
    const layoutLog = await layoutAfterResult(result, brief, opts, { settings, budget: ctx.budget, fetch: deps.fetch, store: deps.store, now, sample: sources.sample, keepPlans: keepsPlans(deps), onLayout: () => stickTo(result, brief, config, prior), config, arrange: arrangesPage(deps, opts, sources.sample) ? { early: earlyArr } : null }, runId, emit);
    await done;
    if (layoutLog) await finish({ layout: layoutLog });
  } catch (e: any) {
    stopped = true; // SPEED-1: the parts still working send nothing more and start no new paid call
    await store.finishRun(runId, { status: 'failed', ms: now() - started, error: String(e.message || e) });
    emit({ type: 'error', run_id: runId, message: String(e.message || e) });
  }
}

/**
 * Compare plans (#97, AC-V12): a version's AI layout and arrangement, when the version is first opened (a version
 * that is never opened never spends them, ≈ $0.002). The same calls a search makes after its plans (the Flights
 * step's and Your plan's arrangement, the layout, each city's hotels), on the stored result; the result is kept
 * again with them. Once per run (a second opening, or two tabs at once, read the kept result: 0 calls).
 * → 200 { layout, result } (layout null when nothing was arranged) | 404 | 409.
 */
export async function layoutLater(runId: string, deps: SearchDeps): Promise<{ status: number; body: any }> {
  const now = deps.now || Date.now;
  if (!/^[0-9a-f-]{36}$/.test(runId)) return { status: 404, body: { reason: 'missing' } };
  const run = await deps.store.getRun(runId);
  if (!run) return { status: 404, body: { reason: 'missing' } };
  if (run.status !== 'done') return { status: 409, body: { reason: 'unfinished' } };
  const snap = await deps.store.getResult(runId);
  if (!snap) return { status: 409, body: { reason: 'not_kept' } };
  let kept: any;
  try { kept = snapshotResult(snap); } catch { return { status: 409, body: { reason: 'not_kept' } }; }
  // Not a version, or already arranged: what is kept (0 calls).
  if (!run.lazy_layout || kept.layout_done) return { status: 200, body: { layout: kept.layout_done ? kept.layout || {} : null, result: kept.layout_done ? kept : null, calls: 0 } };
  const once = await deps.store.incrementIfBelow(`layout_later_${runId}`, 1, 1);
  if (!once.ok) return { status: 200, body: { layout: null, result: null, calls: 0, reason: 'in_progress' } };
  const brief: any = run.brief;
  const config = configWithRelaxations(deps.data.config, snap.relaxations || []);
  const result = kept.multi ? kept : { ...kept, staysFor: (f: any) => ((kept.stays_by_window || {})[f && f.stay_window && f.stay_window.key] || []) };
  const sample = snap.sample === true;
  const flightSteps = arrangesPage(deps, {}, sample) ? resultScopes(result, brief).filter((x: string) => x.startsWith('flights')).map((x: string) => stepFromResult(result, brief, config, x)).filter(Boolean) : [];
  const early = flightSteps.length ? startArrange(() => composeArrangement(flightSteps, brief, resultPlanParts(result, brief), { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, now }), runId) : null;
  let event: any = null;
  const log = await layoutAfterResult(result, brief, {}, { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, store: deps.store, now, sample, keepPlans: keepsPlans(deps), config, arrange: arrangesPage(deps, {}, sample) ? { early } : null }, runId, (e) => { if (e.type === 'layout') event = e; });
  const next = { ...serializeResult(result), layout_done: true };
  await saveSnapshot(deps.store, runId, next, { checkedAt: Date.parse(snap.checked_at) || now(), sample, relaxations: snap.relaxations, prices: snap.prices || null, picks: snap.picks || null });
  if (log) await deps.store.finishRun(runId, { layout: log as any });
  return { status: 200, body: { layout: event ? event.layout : null, result: event ? event.result : null, calls: log ? 1 : 0 } };
}
