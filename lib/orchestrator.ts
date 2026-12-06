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

import { runCuration, configWithRelaxations, previewFlights, stayDropsLine, flightDropsLine } from '../src/curation/engine.js';
import { firstFlights } from '../src/curation/rank.js';
import { searchNote } from '../src/curation/present.js';
import { runMultiCuration, multiLegs, cityBrief, previewLeg } from '../src/curation/multi.js';
import { effectiveConfig } from '../src/curation/prefs.js';
import { isMultiCity, multiCityDates } from '../src/intake/parse.js';
import { normalizeFlight, stayWindow } from '../src/curation/normalize.js';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import type { Store, RunStep, RunRecord } from './store/types.ts';
import type { FetchLike } from './http.ts';
import type { Sources } from './providers/index.ts';
import type { SourceContext, StayWindow, CabinFallbackFact, FlightTrouble } from './providers/types.ts';
import { BudgetRefused, SourceUnsupported } from './providers/types.ts';
import { multiRoomNote, multiRoomMissing } from './stay-notes.ts';
import { composeLayout, layoutLogLine, composeArrangement, arrangeLogLine, type Arrangement, type ArrangeLog } from './layout.ts';
import { candidateStays } from './layout.ts';
import { judgeStories, mergeStories, storyKey } from './hotel-stories.ts';
import { styleWant, styleRank } from '../src/curation/style.js';
import { flightStep, stepFromResult, resultScopes, resultPlanParts } from '../src/curation/arrange-steps.js';
import { saveSnapshot, snapshotResult } from './trip.ts';
import { loadPrevious, compareWith, priceRecord, type Previous } from './price-watch.ts';
import { upgradeCabin, applyLayoutChoice, usableOffer } from '../src/curation/options.js';
import { arrivalOf, groundText } from '../src/curation/airport.js';
import { settleNoFlights } from './no-flights.ts';
import { pickTeamConfig, meterBudget, linkedIntake, withRunCost, runLogStart, runSummary, criticFields } from './run-log.ts';
import { briefKey, lookup, remember, type CacheHit } from './result-cache.ts';
import { recordFailure } from './provider-health.ts';
import { varietyHotels, flightChoices } from '../src/curation/hotels.js';
import { findNearbyDates, type NearbyResult } from './nearby-dates.ts';
import { loadPicks, stickOn, recordPicks, rememberPicks, type PriorPicks } from './sticky.ts';
import { recheckMissing, recheckMayAdd, withRecheckLinks } from './flight-recheck.ts';
import { limiter } from './concurrency.ts';
import { holdVersion, countVersion, VERSION_TEXT, type VersionAsk } from './versions.ts';
import { guestTake, guestGive, GUEST_TEXT } from './guest.ts';
import { memWatch } from './mem.ts';
import { runHome } from './run-alive.ts';
import { tripOf } from '../src/trip/model.js';
import { pipelinePlan, runTripPipeline, chainPlan, runTripChain } from './trip-search.ts';

export type SearchEvent =
  | { type: 'step'; step: string; status: 'running' | 'done' | 'failed' | 'skipped'; looked?: number; passed?: number; note?: string; source?: string; part?: string }
  | { type: 'blocked'; reason: string; message: string }
  // Roadmap #1: `cached` when the result is a saved one (run_id is then the run that searched).
  | { type: 'result'; run_id: string; sample: boolean; result: any; cached?: { checked_at: string; of_run: string }; price_change?: any }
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

/** Roadmap #6: a provider failure goes to /api/health (last failure per source). A cap refusal is not a provider failure. */
function noteFailure(source: string, e: unknown, at: number) {
  if (e instanceof BudgetRefused || e instanceof SourceUnsupported) return;
  recordFailure(source, e, at);
}

/** The destination's name for a failure message ("Hotels in Lisbon didn't load"). */
function cityName(data: { places: any }, key: string): string {
  return data.places?.cities?.[key]?.name || key;
}

/**
 * North-star #6, part 2: the flights that fit, judged by the same code the plans use, as soon as they
 * are in (code only, no call). null when they can't be judged on their own; the search goes on as before.
 */
function earlyFlights(judge: () => { flights: any[]; good: any[] }, brief: any, config: any): ReturnType<typeof firstFlights> | null {
  try { return firstFlights(judge(), brief, config); } catch (e: any) { console.warn(`first flights not judged: ${e?.message || e}`); return null; }
}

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

/** Compare plans (#97): what a version's run record carries. */
const versionFields = (opts: SearchOpts) => ({ ...(opts.version ? { version_of: opts.version.trip } : {}), ...(opts.lazy ? { lazy_layout: true } : {}) });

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
  const { settings, budget, sources, data } = deps;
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

  // 0. Cost guard: the daily search cap.
  // Loop 7 (R49): a 2-city search needs one Ignav call per leg; stop before any call if they don't fit today.
  if (isMultiCity(brief) && !sources.sample) {
    const legs = brief.between[0].mode === 'flight' ? 3 : 2;
    if ((await budget.callsLeft('ignav')) < legs) {
      emit({ type: 'blocked', reason: 'provider_cap', message: `Itinera has reached today's flight-search limit. A two-city trip needs ${legs} flight searches; try again tomorrow.` });
      return;
    }
  }
  // DEMO-1 (#111): a guest's own caps (5 searches, 2 of them versions, a day); a saved answer above is free.
  const guestSearch = await guestTake(store, opts.user, 'searches', now());
  if (!guestSearch.ok) { emit({ type: 'blocked', reason: 'guest_cap', message: GUEST_TEXT.searches }); return; }
  const guestVersion = opts.version ? await guestTake(store, opts.user, 'versions', now()) : { ok: true, key: null };
  if (!guestVersion.ok) { await guestGive(store, guestSearch.key); emit({ type: 'blocked', reason: 'guest_cap', message: GUEST_TEXT.versions }); return; }
  const giveGuest = async () => { await guestGive(store, guestSearch.key); await guestGive(store, guestVersion.key); };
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
    budget: meter.budget, fetch: deps.fetch, timeoutMs: settings.timeouts.providerMs, now: started,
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
  if (isMultiCity(brief)) {
    // Trip model P3 (decision 122): with ITINERA_TRIP_MODEL, the 2-city trip is searched as units (lib/trip-search.ts
    // runTripChain): the same calls, events and result as runMultiSearch's own search, which stays as it is with the flag off.
    const viaChain = settings.tripModel ? (() => { const t = tripOf(brief, data.places).trip; const cp = chainPlan(t, settings, brief); return cp ? { trip: t, ...cp } : null; })() : null;
    if (settings.tripModel && !viaChain) console.log(`[run ${runId}] trip pipeline: not this shape yet, searched the old way`);
    try { return await runMultiSearch(brief, config, { ...deps, store }, { ...ctx, data: { ...ctx.data, hotelsPerSearch: Math.min(settings.limits.hotelsPerSearch, settings.limits.hotelsPerSearchMulti) } as any }, runId, started, log, emit, opts, { fail: () => { cacheable = false; }, keep, intake, previous, priorPicks, viaChain }); } finally { memLine(); }
  }

  const work = async () => {
    // 1b. Decision #65 (#64: paid calls sparingly): one extra flight search in a
    // better cabin, only when the intake reading says the traveler would pay for
    // it. Runs alongside the main search; a failure only loses that option.
    const upCabin = sources.upgrade ? upgradeCabin(brief) : null;
    const upgradeSearch = upCabin ? (async () => {
      const t0 = now();
      try {
        const raws = await sources.upgrade!.search({ ...brief, cabin: { value: upCabin, mark: 'read' } }, ctx);
        console.log(`[run ${runId}] upgrade search (${upCabin}): ${raws.length} fares`);
        await log({ step: 'upgrade_flights', status: 'done', ms: now() - t0, source: sources.upgrade!.name, looked: raws.length, calls: 1, details: { cabin: upCabin } });
        return raws;
      } catch (e: any) {
        cacheable = false;
        noteFailure(sources.upgrade!.name, e, now());
        await log({ step: 'upgrade_flights', status: 'failed', ms: now() - t0, source: sources.upgrade!.name, note: e instanceof BudgetRefused ? `paused: ${e.reason}` : String(e.message || e).slice(0, 120), details: { cabin: upCabin } });
        return [];
      }
    })() : Promise.resolve([] as any[]);

    // 1. Flights.
    emit({ type: 'step', step: 'flights', status: 'running', source: sources.flights.name });
    let t = now();
    let rawFlights: any[];
    let liveFailed: string | null = null;
    let flightSource = sources.flights.name;
    let fallbackNote: string | null = null;
    // CABIN-3: the asked cabin with too few fares → one economy request inside the source; the fact rides on the result.
    let cabinFallback = null as CabinFallbackFact | null;
    const trouble: FlightTrouble[] = []; // NOAIR-3: a timed-out or failed flight call, so an empty answer isn't "no flights"
    try {
      rawFlights = await sources.flights.search(brief, ctx, { onCabinFallback: (f) => { cabinFallback = f; }, onTrouble: (x) => { trouble.push(x); } });
    } catch (e: any) {
      noteFailure(sources.flights.name, e, now());
      const note = e instanceof BudgetRefused ? `${sources.flights.name} paused: ${e.reason}.`
        : e instanceof SourceUnsupported ? e.message
        : `${sources.flights.name} didn't respond.`;
      await log({ step: 'flights', status: 'failed', ms: now() - t, source: sources.flights.name, note });
      // Roadmap #6: Ignav failed (after its one retry) → the cached Travelpayouts
      // fares, when a token is set, labelled as cached and never saved for reuse.
      const fb = sources.fallbackFlights;
      const fbRaws = fb && !(e instanceof SourceUnsupported) ? await (async () => {
        const t1 = now();
        try {
          const raws = await fb.search(brief, ctx);
          await log({ step: 'flights_fallback', status: 'done', ms: now() - t1, source: fb.name, looked: raws.length, calls: 1, note: `${note} Using ${fb.name} cached fares (up to 48 h old).` });
          return raws;
        } catch (e2: any) {
          noteFailure(fb.name, e2, now());
          await log({ step: 'flights_fallback', status: 'failed', ms: now() - t1, source: fb.name, note: e2 instanceof SourceUnsupported ? e2.message : `${fb.name} didn't respond.` });
          return null;
        }
      })() : null;
      if (!fbRaws) {
        const msg = fb && !(e instanceof SourceUnsupported) && !(e instanceof BudgetRefused) ? `${sources.flights.name} and ${fb.name} didn't respond.` : note;
        emit({ type: 'step', step: 'flights', status: 'failed', note: msg, source: sources.flights.name });
        throw new Error(msg);
      }
      cacheable = false;
      liveFailed = sources.flights.name; // the plans say "Built from saved prices; Ignav didn't respond."
      flightSource = fb!.name;
      rawFlights = fbRaws;
      fallbackNote = `Cached fare, up to 48 h old; live check failed (${sources.flights.name} didn't respond).`;
    }
    if (flightSource === sources.flights.name) await log({ step: 'flights', status: 'done', ms: now() - t, source: sources.flights.name, looked: rawFlights.length, calls: sources.sample ? 0 : cabinFallback ? 2 : 1, ...(cabinFallback ? { details: { cabin_fallback: cabinFallback } } : {}) });

    // 2. Live check on the cached fares.
    if (sources.liveCheck && rawFlights.length) {
      emit({ type: 'step', step: 'live_check', status: 'running', source: sources.liveCheck.name });
      t = now();
      try {
        const r = await sources.liveCheck.enrich(brief, rawFlights, ctx);
        rawFlights = r.flights;
        const note = `${r.matched} of ${rawFlights.length} fares confirmed live; ${r.updatedPrices} prices changed.`;
        await log({ step: 'live_check', status: 'done', ms: now() - t, source: sources.liveCheck.name, looked: rawFlights.length, passed: r.matched, calls: 1, note });
        emit({ type: 'step', step: 'live_check', status: 'done', looked: rawFlights.length, passed: r.matched, note });
      } catch (e: any) {
        liveFailed = sources.liveCheck.name;
        cacheable = false;
        noteFailure(liveFailed, e, now());
        const note = e instanceof BudgetRefused
          ? `${liveFailed} paused (${e.reason}). Using saved prices.`
          : `${liveFailed} didn't respond. Using saved prices.`;
        await log({ step: 'live_check', status: 'failed', ms: now() - t, source: liveFailed, note });
        emit({ type: 'step', step: 'live_check', status: 'failed', note });
      }
    }
    // 2b. Decision #86: flights the last search of this brief offered and this one didn't list,
    // re-checked by their Ignav id (≤ 2 calls) before the stays, so a flight that comes back gets
    // its stay window and the same checks. Not when Ignav just failed: it would fail the same way.
    if (!liveFailed) {
      const rc = await recheckMissing(brief, [{ part: 'trip', raws: rawFlights }], await priorPicks, { recheck: sources.recheck, sample: sources.sample, ctx, config, airports: data.airports, now, log, runId });
      if (rc.added[0].length) rawFlights = [...rawFlights, ...rc.added[0]];
      recheckLinks = rc.links;
    }
    // North-star #6, part 2: the flights that fit go to the page now, while the hotels are searched (no call).
    let judged: any = null;
    const early = fallbackNote ? null : earlyFlights(() => (judged = previewFlights({ brief, config, airports: data.airports, now: started, flights: rawFlights })), brief, config);
    emit({ type: 'step', step: 'flights', status: 'done', looked: early ? early.looked : rawFlights.length, ...(early ? { passed: early.passed } : {}), source: flightSource, ...(fallbackNote ? { note: fallbackNote } : {}) });
    if (early && early.picks.length) emit({ type: 'flights', run_id: runId, part: 'trip', ...early });
    // Approved item 6: the AI arranges the Flights step (and Your plan's parts) now, while the hotels are
    // searched, so the step is drawn arranged when the plans land. One short call; the plans never wait for it.
    if (judged && arrangesPage(deps, opts, sources.sample)) {
      const step = flightStep('flights', judged.flights, brief, config);
      earlyArr = startArrange(() => composeArrangement([step], brief, resultPlanParts({ multi: false }, brief), { settings, budget: meter.budget, fetch: deps.fetch, now }), runId);
    }

    // 3. Stays, per stay window (landing date → return date).
    const counts = new Map<string, { w: StayWindow; n: number }>();
    for (const raw of rawFlights) {
      try {
        const w = stayWindow(normalizeFlight(raw, brief, config, data.airports), brief) as StayWindow;
        if (w.nights < 1) continue;
        const c = counts.get(w.key) || { w, n: 0 };
        c.n += 1;
        counts.set(w.key, c);
      } catch { /* an offer we can't place on a clock is dropped by the checks anyway */ }
    }
    const windows = [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, settings.limits.stayWindowsPerSearch).map((c) => c.w);
    emit({ type: 'step', step: 'stays', status: 'running', source: sources.stays.name });
    t = now();
    const stayCache = new Map<string, any[]>();
    // Per-window counts from the source (hotels, rates, mapped stays, dates): logged and traced.
    const windowStats: any[] = [];
    const stayCtx: SourceContext = { ...ctx, onStats: (st) => { windowStats.push(st); console.log(`[run ${runId}] stays ${st.source} ${st.check_in}→${st.check_out}: query=${st.query} hotels=${st.hotels} with_coords=${st.with_coords} rate_hotels=${st.rate_hotels} rate_entries=${st.rate_entries} stays=${st.stays} retries=${st.retries || 0} pool=${st.pool ?? '-'} rate_calls=${st.rate_calls ?? '-'}${st.rates_capped ? ' rates_capped' : ''}${st.rates_mb ? ` rates_mb=${st.rates_mb}` : ''}${st.rates_cut ? ` rates_cut=${st.rates_cut}` : ''}${st.rates_skipped ? ` rates_skipped=${st.rates_skipped}` : ''}${st.rooms ? ` rooms=${st.rooms} multi_room_missing=${st.multi_room_missing || 0} multi_room_fallback=${st.multi_room_fallback || 0}` : ''}`); } };
    if (!windows.length) console.log(`[run ${runId}] stays: no stay window (no flight gave a landing date and return date)`);
    const settled = await Promise.allSettled(windows.map((w) => sources.stays.search(brief, w, stayCtx).then((list) => stayCache.set(w.key, list))));
    settled.forEach((s, i) => {
      if (s.status !== 'rejected') return;
      console.log(`[run ${runId}] stays ${windows[i].key} failed: ${String((s.reason && s.reason.message) || s.reason)}`);
      noteFailure(sources.stays.name, s.reason, now());
    });
    const failedStays = settled.filter((s) => s.status === 'rejected');
    if (failedStays.length) cacheable = false;
    const stayCount = [...stayCache.values()].reduce((n, l) => n + l.length, 0);
    if (windows.length && failedStays.length === windows.length) {
      // Roadmap #6: name the city, as the 2-city path does (#66), never "no trips".
      const note = `Hotels in ${cityName(data, brief.destination.value)} didn't load from ${sources.stays.name}. Please try again in a minute.`;
      await log({ step: 'stays', status: 'failed', ms: now() - t, source: sources.stays.name, note });
      emit({ type: 'step', step: 'stays', status: 'failed', note });
      throw new Error(note);
    }
    const noteWin = windows.length
      ? windowStats.map((st) => `${st.check_in}→${st.check_out}: ${st.hotels} hotels, ${st.rate_entries} rates, ${st.stays} stays`).join('; ') || `${windows.length} stay window(s)`
      : 'No stay window: no flight gave landing and return dates';
    // L7-T3: 0 stays because no hotel had rates for all the rooms together → say exactly that.
    const roomsNote = stayCount === 0 ? multiRoomNote(windowStats, sources.stays.name) : null;
    await log({ step: 'stays', status: 'done', ms: now() - t, source: sources.stays.name, looked: stayCount, note: roomsNote ? `${noteWin}. ${roomsNote}` : noteWin, details: { windows: windows.map((w) => w.key), counts: windowStats, failed: failedStays.length, multi_room_missing: multiRoomMissing(windowStats) } });
    // A live search that finds no stay at all is worth saying on the page too.
    if (!sources.sample && stayCount === 0) emit({ type: 'step', step: 'stays', status: 'done', looked: 0, note: roomsNote || `${sources.stays.name} returned no stays (${noteWin}).` });

    // RESORT-1: what each hotel is (resort, beachfront, all-inclusive), judged once per hotel and kept (lib/hotel-stories.ts,
    // the same batched call as Historic & unique), before the plans, so the trip's kind of stay ranks and filters them.
    let styleBrief = brief;
    let styleJudged = false;
    const want = sources.sample ? null : styleWant(brief);
    if (want && stayCount) {
      const t1 = now();
      const byHotel = new Map<string, any>();
      for (const raw of [...stayCache.values()].flat()) { const k = storyKey(raw); if (k && !byHotel.has(k)) byHotel.set(k, raw); }
      const toJudge = [...byHotel.values()].sort((a, b) => styleRank({ type: b.type }, want.kind) - styleRank({ type: a.type }, want.kind));
      const j = await judgeStories(toJudge, { kinds: true, settings, budget: meter.budget, fetch: deps.fetch, store: deps.store, now }).catch(() => null);
      const kinds = j ? j.kinds : {};
      for (const raw of [...stayCache.values()].flat()) {
        const k = storyKey(raw);
        if (k && kinds[k]) raw.stay_kinds = kinds[k];
        if (k && raw.near_area && j && j.areas[k]) raw.near_area = { name: j.areas[k] };
      }
      styleJudged = Boolean(j);
      // STAY-1: the judging (bounded by its own timeout, lib/hotel-stories.ts) ends before the stay checks; not all in: said.
      if (!j || j.log.reason) console.log(`[run ${runId}] stay kinds not all judged before the checks: ${j ? j.log.reason : 'failed'} judged=${Object.keys(kinds).length}/${toJudge.length}`);
      // RESORT-2: "only" filters after the judging: nothing judged (a cap, a failure) orders only, by the source's own types.
      const known = Object.keys(kinds).length > 0;
      if (!known && want.strength === 'hard') styleBrief = { ...brief, toggles: { ...brief.toggles, stay_style: { ...want, strength: 'soft' } } };
      const types: Record<string, number> = {};
      for (const h of toJudge) types[h.type] = (types[h.type] || 0) + 1;
      await log({ step: 'stay_style', status: 'done', ms: now() - t1, looked: toJudge.length, passed: toJudge.filter((h) => styleRank(h, want.kind) === 2).length, details: { kind: want.kind, strength: want.strength, judged: Object.keys(kinds).length, asked: j ? j.log.asked : 0, usd: j ? j.log.usd : 0, ...(j && j.log.reason ? { reason: j.log.reason } : {}), types } });
    }

    // 4. Curation: checks and plans (code, no LLM).
    const upgradeFlights = await upgradeSearch;
    t = now();
    const result = runCuration({
      brief: styleBrief, config, airports: data.airports, now: started,
      flights: rawFlights,
      upgradeFlights, upgradeCabin: upCabin,
      stays: [],
      searchStays: (w: StayWindow) => stayCache.get(w.key) || [],
      liveCheck: liveFailed ? { status: 'failed', source: liveFailed } : null,
    });
    // RESORT-2: which check dropped the stays, one line per run, counts only.
    console.log(`[run ${runId}] ${stayDropsLine(result.stay_drops)}${(result.notes as any[]).some((n) => n.code === 'stays_closest') ? ' closest=shown' : ''} plans=${result.plans.length}`);
    console.log(`[run ${runId}] ${flightDropsLine(result.flights)}${result.closest ? ` closest=${result.only_found ? 'only_found' : 'near'}` : ''}`); // NOPLAN-1
    // Kamal #72: the mix-and-match lists: up to 6 varied good hotels (every searched
    // window) and up to 5 good flights, as plain JSON on the result.
    result.hotels = varietyHotels(windows.flatMap((w) => result.staysFor({ stay_window: w })), { plans: result.plans, brief: styleBrief });
    if (styleJudged) (result as any).style_judged = true;
    if (cabinFallback) (result as any).cabin_fallback = cabinFallback; // CABIN-3: {asked_cabin, found, fallback, fallback_found}
    result.flight_choices = flightChoices(result.flights);
    // Roadmap #6: the engine adds "Built from saved prices" only to plans that pass
    // every check; closest plans (#65) built on cached fares say it too.
    if (liveFailed && result.plans.length && !(result.notes as any[]).some((n) => n.code === 'live_failed')) {
      (result.notes as any[]).push({ code: 'live_failed', source: liveFailed });
    }
    // Loop 6b: a stay window that failed (or timed out twice) while others
    // loaded is named on the page, with its dates and source.
    const failedWins = windows.filter((_, i) => settled[i].status === 'rejected');
    if (failedWins.length && result.plans.length) {
      (result.notes as any[]).push({ code: 'stay_window_failed', source: sources.stays.name, others: windows.length - failedWins.length,
        windows: failedWins.map((w) => ({ check_in: w.check_in, check_out: w.check_out })) });
    }
    // R22: say on the Flights / Stays row when a soft wish was set aside ("No nonstop flights; looking at 1 stop.").
    const fNote = searchNote(result, 'flight');
    const sNote = searchNote(result, 'stay');
    emit({ type: 'step', step: 'flights', status: 'done', looked: result.counts.flights.looked, passed: result.counts.flights.passed, ...(fNote ? { note: fNote } : fallbackNote ? { note: fallbackNote } : {}) });
    emit({ type: 'step', step: 'stays', status: 'done', looked: result.counts.stays.looked, passed: result.counts.stays.passed, ...(sNote ? { note: sNote } : roomsNote ? { note: roomsNote } : {}) });
    // UX-2 follow-up: no plan because a provider failed (Ignav after its retry, so only saved fares with no times, or a
    // stay window that didn't load) is not "No plans fit": the search couldn't run as asked. The page says so, that
    // nothing was charged, and offers to try again; only an empty result after every check says "No plans fit".
    if (!result.plans.length && (flightSource !== sources.flights.name || failedWins.length)) {
      const flightsFailed = flightSource !== sources.flights.name;
      (result as any).search_failed = { what: flightsFailed ? 'flights' : 'stays', source: flightsFailed ? sources.flights.name : sources.stays.name };
    }
    // NOAIR-2 (Kamal, live: Seattle to Toulon had no plan, though flights reach Nice): no usable flight to the trip's
    // airport is never a bare "no plan". The result names the airports tried and the ones near the place still to try;
    // the page asks the traveler (Yes / Another airport) before any other search. One line in the log.
    // NOAIR-2: plans that land elsewhere after "no flights" to the trip's airport carry the fact (the AI's note says it).
    const arr = result.plans.length && Array.isArray((brief as any).no_flights) && (brief as any).no_flights.length ? arrivalOf(brief, data.places, data.airports) : null;
    if (arr) {
      const tried = (brief as any).no_flights.map((c: string) => ({ airport: c, city: (data.airports[c] && data.airports[c].city) || c }));
      (result as any).airport_switch = { place: arr.place, tried, flights_to: { airport: arr.airport, city: arr.city, minutes: arr.minutes, mode: arr.mode }, ...(groundText(arr) ? { ride: `${groundText(arr)} (AI estimate)` } : {}) };
      console.log(`[run ${runId}] airport switch: tried=${(brief as any).no_flights.join(',')} flights_to=${arr.airport} plans=${result.plans.length}`);
    }
    // NOAIR-3: a failed search is not "no flights"; the other airports are fact-checked (cached fares, free) first.
    await settleNoFlights(result, brief, { runId, trouble, flightSource, liveSource: sources.flights.name, nearby: sources.nearby || null, budget: meter.budget, fetch: deps.fetch, now: now(), data });
    await log({ step: 'plans', status: 'done', ms: now() - t, looked: result.counts.flights.looked + result.counts.stays.looked, passed: result.plans.length });
    emit({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
    return result;
  };
  // Trip model P2 (decision 122): with ITINERA_TRIP_MODEL, the 1-city trip is searched as units (lib/trip-search.ts):
  // the same calls, events and result as work() above, which stays as it is with the flag off.
  const viaTrip = settings.tripModel ? (() => { const t = tripOf(brief, data.places).trip; const plan = pipelinePlan(t, settings); return plan ? { trip: t, plan } : null; })() : null;
  if (settings.tripModel && !viaTrip) console.log(`[run ${runId}] trip pipeline: not this shape yet, searched the old way`);
  const search = viaTrip ? () => runTripPipeline(brief, viaTrip.trip, viaTrip.plan, {
    sources, ctx, data, settings, config, started, now, runId, store: deps.store, budget: meter.budget, fetch: deps.fetch, log, emit, priorPicks,
    fail: () => { cacheable = false; },
    onRecheckLinks: (links) => { recheckLinks = links; },
    onFlightsJudged: (judged) => {
      if (!arrangesPage(deps, opts, sources.sample)) return;
      const step = flightStep('flights', judged.flights, brief, config);
      earlyArr = startArrange(() => composeArrangement([step], brief, resultPlanParts({ multi: false }, brief), { settings, budget: meter.budget, fetch: deps.fetch, now }), runId);
    },
  }) : work;

  try {
    const result = await withTimeout(search(), settings.timeouts.runMs, 'The search');
    const checkedAt = now();
    const prior = withRecheckLinks(await priorPicks, recheckLinks);
    stickTo(result, brief, config, prior);
    // Approved item 6: the Flights step's arrangement goes with the plans when it has landed (it normally has).
    { const ea = earlyArr as EarlyArrange | null; if (ea && ea.done) withArrange(result, ea.value); }
    const shown = serializeResult(result);
    const compared = compareWith(await previous, shown, brief, { checkedAt, sample: sources.sample });
    // Polish 3: the plans go out first, in the default layout; the AI layout follows.
    emit({ type: 'result', run_id: runId, sample: sources.sample, result: shown, ...(compared ? { price_change: compared.change } : {}) });
    const resultMs = checkedAt - started;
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
// Loop 7: a 2-city search (spec R49, R52). One one-way flight search per leg,
// one stay search per city window, then src/curation/multi.js. Behind
// ITINERA_MULTI_CITY: validateBrief refuses a 2-city brief while it is off.
//
// Calls per search (the build notes state them): Ignav 3 (2 with no flight
// between the cities); LiteAPI ≤ 2 windows per city × (hotel list + rates
// [+ a hotel-types lookup on a cold cache]) ≈ ≤ 8–10; Anthropic unchanged.
//
// SPEED-1 (ITINERA_PARALLEL_SEARCH, on unless "false"): the parts that don't
// wait on each other run side by side, with the same calls:
//   - the flight legs all at once (each through the cost guard, as before);
//   - each city's hotels as soon as its dates are known: city 1 once the out
//     leg has landed (its landing days are the check-in days), city 2 once the
//     between leg has (or at once when the hop is by train: the change day),
//     unless the re-check (decision #86) could still add a flight to that leg;
//     then after the re-check, as before;
//   - at most ITINERA_STAYS_CONCURRENCY (2) hotel searches in flight, each
//     window's own calls one after another (the LiteAPI sandbox failed with 3);
//   - the Flights step's arrangement once every leg is judged.
// Each part's row says running when its own search starts and done when it
// ends; the first flights go out in trip order, each before its city's hotels.
// Once the run is over (a part failed, or the time limit), nothing more is sent
// and no new paid call starts.
// ============================================================================

/** A promise settled from outside (a leg's first flights sent). Never an unhandled rejection. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

async function runMultiSearch(brief: any, config: any, deps: SearchDeps, ctx: SourceContext, runId: string, started: number, log: (s: any) => Promise<void>, emit: (e: SearchEvent) => void, opts: { layout?: 'ai'; relaxations?: string[]; lazy?: boolean } = {},
  reuse: { fail: () => void; keep: (checkedAt: number, kept: boolean) => Promise<void>; intake?: any; previous?: Promise<Previous>; priorPicks?: Promise<PriorPicks>; viaChain?: any } = { fail: () => {}, keep: async () => {} }): Promise<void> {
  const now = deps.now || Date.now;
  const { settings, store, sources, data } = deps;
  const dates = multiCityDates(brief)!;
  const legs = multiLegs(brief, dates);
  const mode = brief.between[0].mode;
  const parallel = settings.parallelSearch;
  let recheckLinks: Record<string, string> = {};
  let earlyArr: EarlyArrange | null = null; // approved item 6: each leg's flights, arranged while the hotels are searched
  const legJudged: any[] = [];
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
  const work = async () => {
    // 1. Flights, one search per leg (each call through the cost guard inside the source).
    if (!sources.flights.searchOneWay) throw new Error(`${sources.flights.name} can't search one-way flights.`);
    const legRaws: any[][] = legs.map(() => []);
    const legFallback: (CabinFallbackFact | null)[] = legs.map(() => null); // CABIN-3: per leg that came back short
    // Per-part events for the Searching rows (agreed with Engineer B, loop 8): part = 'leg:<key>' | 'city:<cityKey>'.
    const part = (p: string, status: 'running' | 'done' | 'failed', extra: any = {}) => say({ type: 'step', step: 'part', part: p, status, ...extra });
    // North-star #6, part 2: each leg's first flights, sent in trip order (a later leg that lands first waits for
    // the ones before it, so the page never draws a leg above one it already shows). shown[i]: leg i's are out.
    const early: any[] = legs.map(() => undefined);
    const shown = legs.map(() => deferred());
    let next = 0;
    const flush = () => {
      for (; next < legs.length && early[next] !== undefined; next++) {
        if (early[next]) say(early[next]);
        shown[next].resolve();
      }
    };
    const searchLeg = async (leg: any, i: number) => {
      say({ type: 'step', step: 'flights', status: 'running', source: sources.flights.name });
      part(`leg:${leg.key}`, 'running');
      mark(`leg:${leg.key}`, 0);
      const t = now();
      let raws: any[];
      try {
        raws = await sources.flights.searchOneWay!(brief, leg, pctx, { onCabinFallback: (f) => { legFallback[i] = f; } });
      } catch (e: any) {
        noteFailure(sources.flights.name, e, now());
        const note = e instanceof BudgetRefused ? `${sources.flights.name} paused: ${e.reason}.` : `${sources.flights.name} didn't respond for ${leg.from} → ${leg.to}.`;
        await log({ step: 'flight_leg', status: 'failed', ms: now() - t, source: sources.flights.name, note, details: { from: leg.from, to: leg.to, date: leg.date } });
        say({ type: 'step', step: 'flights', status: 'failed', note });
        part(`leg:${leg.key}`, 'failed', { note });
        const err = new Error(note);
        shown.forEach((s) => s.reject(err)); // a city waiting on a leg stops too
        throw err;
      }
      mark(`leg:${leg.key}`, 1);
      legRaws[i] = raws;
      // Polish 3: a leg that answered is done on the Searching screen now. North-star #6, part 2: with its
      // "fit" count and its first flights, judged as the plans will judge them (code only, no call).
      const ef = earlyFlights(() => (legJudged[i] = previewLeg({ brief, config, airports: data.airports, now: ctx.now }, { ...leg, raws })), brief, config);
      part(`leg:${leg.key}`, 'done', { looked: raws.length, ...(ef ? { passed: ef.passed } : {}) });
      early[i] = ef && ef.picks.length ? { type: 'flights', run_id: runId, part: `leg:${leg.key}`, ...ef } : null;
      flush();
    };
    // SPEED-1: every leg at once; with ITINERA_PARALLEL_SEARCH=false one after another, as before.
    const legDone: Promise<void>[] = [];
    let chain: Promise<void> = Promise.resolve();
    legs.forEach((l, i) => {
      if (parallel) legDone.push(searchLeg(l, i));
      else legDone.push(chain = chain.then(() => searchLeg(l, i)));
    });
    const allLegs = Promise.all(legDone);
    // Approved item 6: the AI arranges each leg's flights (and Your plan's parts) once every leg is judged, while
    // the hotels are searched. Its input is the legs as they landed (re-checked flights were never in it).
    const arranging = allLegs.then(() => {
      if (arrangesPage(deps, opts, sources.sample) && legs.every((_, i) => Boolean(legJudged[i]))) {
        const steps = legJudged.map((j, i) => flightStep(`flights-${i + 1}`, j.flights, brief, config));
        earlyArr = startArrange(() => composeArrangement(steps, brief, resultPlanParts({ multi: true }, brief), { settings, budget: ctx.budget, fetch: deps.fetch, now }), runId);
      }
    });
    // 1b. Decision #86: per leg, flights the last search of this brief offered and this one didn't
    // list, re-checked by their Ignav id (≤ 2 calls in all) once every leg is in, before the checks.
    const rechecked = allLegs.then(async () => {
      const rc = await recheckMissing(brief, legs.map((l, i) => ({ part: l.key, raws: legRaws[i], leg: l })), await priorP,
        { recheck: sources.recheck, sample: sources.sample, ctx: pctx, config, airports: data.airports, now, log, runId });
      rc.added.forEach((a, i) => { if (a.length) legRaws[i] = [...legRaws[i], ...a]; });
      recheckLinks = rc.links;
    });
    // 2. Stays per city and window: city 1 from the out leg's landing days to the change day;
    //    city 2 from the between leg's landing days (or the change day) to the end day.
    const landings = (raws: any[]) => raws.map((r) => { try { return normalizeFlight(r, brief, config, data.airports); } catch { return null; } }).filter(Boolean);
    const windowsFor = (raws: any[], checkOut: string, fixedIn?: string) => {
      const counts = new Map<string, { w: StayWindow; n: number }>();
      const add = (checkIn: string) => {
        const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
        if (nights < 1) return;
        const key = `${checkIn}>${checkOut}`;
        const c = counts.get(key) || { w: { check_in: checkIn, check_out: checkOut, nights, key }, n: 0 };
        c.n += 1;
        counts.set(key, c);
      };
      if (fixedIn) add(fixedIn);
      else for (const f of landings(raws) as any[]) add(f.directions[f.directions.length - 1].arr.slice(0, 10));
      return [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, settings.limits.stayWindowsPerSearch).map((c) => c.w);
    };
    const [c1, c2] = brief.cities.map((c: any) => c.value);
    // `leg`: the leg whose landing days are the city's check-in days (null: city 2 after a train, from the change day).
    const cities: { city: string; leg: number | null; checkOut: string; fixedIn?: string }[] = [
      { city: c1, leg: 0, checkOut: dates.change },
      mode === 'flight' ? { city: c2, leg: 1, checkOut: dates.end } : { city: c2, leg: null, checkOut: dates.end, fixedIn: dates.change },
    ];
    const plan = cities.map((c) => ({ city: c.city, windows: [] as StayWindow[] }));
    const cache = new Map<string, any[]>();
    const failed = new Set<string>();
    // SPEED-1: at most this many hotel searches in flight (1 when not parallel: one window at a time, as before).
    const slots = limiter(parallel ? settings.limits.staysConcurrency : 1);
    let staysBegun = false;
    // In trip order: a city whose dates come from a leg queues its hotel searches after the city before it has
    // queued its own (or is waiting on the re-check), so Lisbon goes first when both are ready together (live:
    // the hop and the flight home landed before the out leg, and Porto took both slots).
    const queued = cities.map(() => deferred());
    const searchCity = async (c: typeof cities[number], ci: number) => {
      try {
        if (!parallel) await Promise.all([allLegs, rechecked]); // as before: every leg and the re-check first
        else if (c.leg !== null) {
          await legDone[c.leg];
          await shown[c.leg].promise; // its leg's first flights are out before its hotels start
          const l = legs[c.leg];
          if (ci > 0) await queued[ci - 1].promise;
          if (recheckMayAdd({ part: l.key, raws: legRaws[c.leg], leg: l }, await priorP, brief, { recheck: sources.recheck, sample: sources.sample, config, airports: data.airports })) {
            queued[ci].resolve();
            await rechecked;
          }
        }
      } catch (e) {
        queued[ci].resolve();
        throw e;
      }
      const windows = c.leg === null ? windowsFor([], c.checkOut, c.fixedIn) : windowsFor(legRaws[c.leg], c.checkOut);
      plan[ci].windows = windows;
      const cb = cityBrief(brief, c.city, data.places);
      // Its row runs once its own first hotel search starts (a city waiting for a free slot is still waiting).
      let begun = false;
      const begin = () => {
        if (begun) return;
        begun = true;
        if (!staysBegun) { staysBegun = true; say({ type: 'step', step: 'stays', status: 'running', source: sources.stays.name }); }
        part(`city:${c.city}`, 'running');
        mark(`city:${c.city}`, 0);
      };
      if (!windows.length) begin();
      const searched = windows.map((w) => slots(async () => {
        if (stopped) return;
        begin();
        try { cache.set(`${c.city}|${w.key}`, await sources.stays.search(cb, w, pctx)); }
        catch (e: any) { reuse.fail(); noteFailure(sources.stays.name, e, now()); failed.add(`${c.city}|${w.key}`); console.error(`[run ${runId}] stays ${c.city} ${w.key} failed: ${e?.message || e}`); }
      }));
      queued[ci].resolve();
      await Promise.all(searched);
      mark(`city:${c.city}`, 1);
      // Polish 3: the city's row says right away whether its stays loaded.
      const got = windows.filter((w) => cache.has(`${c.city}|${w.key}`));
      if (windows.length && !got.length) part(`city:${c.city}`, 'failed', { note: `${sources.stays.name} didn't respond.` });
      else part(`city:${c.city}`, 'done', { looked: got.reduce((n, w) => n + cache.get(`${c.city}|${w.key}`)!.length, 0) });
    };
    const cityDone = cities.map((c, i) => searchCity(c, i));
    await Promise.all([allLegs, rechecked, arranging, ...cityDone]);
    // A city whose every window failed: say so plainly instead of showing "no plan" (honesty rule).
    const lost = plan.filter((p) => p.windows.length && p.windows.every((w) => failed.has(`${p.city}|${w.key}`)));
    if (lost.length) {
      const names = lost.map((p) => data.places.cities[p.city]?.name || p.city).join(' and ');
      throw new Error(`Hotels in ${names} didn't load from ${sources.stays.name}. Please try again in a minute.`);
    }

    // 3. Curation per part (code, no LLM).
    const t = now();
    const result: any = runMultiCuration({
      brief, config, airports: data.airports, places: data.places, now: ctx.now, dates,
      legs: legs.map((l, i) => ({ ...l, raws: legRaws[i] })),
      cityStays: (city: string, w: StayWindow) => cache.get(`${city}|${w.key}`) || [],
      maxWindows: settings.limits.stayWindowsPerSearch,
    });
    console.log(`[run ${runId}] ${stayDropsLine(result.stay_drops)} cities=2 plans=${result.plans.length}`); // STAY-1
    // Kamal #72: the mix-and-match lists per city (≤ 6 varied good hotels) and per leg (≤ 5 good flights).
    (result.cities || []).forEach((c: any, i: number) => { c.hotels = varietyHotels(c.stays, { plans: result.plans, cityIndex: i }); });
    // UX-2 follow-up: no plan because a city's stay window didn't load is "couldn't search", never "No plans fit".
    if (!result.plans.length && failed.size) result.search_failed = { what: 'stays', source: sources.stays.name };
    // CABIN-3: the legs whose asked cabin came back short, each with its counts (economy joined those legs).
    const fbLegs = legFallback.filter(Boolean) as CabinFallbackFact[];
    if (fbLegs.length) result.cabin_fallback = { asked_cabin: fbLegs[0].asked_cabin, found: fbLegs.reduce((n, f) => n + f.found, 0), fallback: 'economy', fallback_found: fbLegs.reduce((n, f) => n + f.fallback_found, 0), legs: fbLegs };
    (result.legs || []).forEach((l: any) => { l.flight_choices = flightChoices(l.flights); });
    // R52: each flight leg and each city's stay windows in the run record; and each part's final row.
    for (const pt of result.parts) {
      if (pt.type === 'leg') {
        const fb = fbLegs.find((f) => f.leg && f.leg.from === pt.from && f.leg.to === pt.to);
        await log({ step: 'flight_leg', status: 'done', ms: 0, source: sources.flights.name, looked: pt.looked, passed: pt.passed, calls: sources.sample ? 0 : fb ? 2 : 1, details: { from: pt.from, to: pt.to, date: pt.date, ...(fb ? { cabin_fallback: fb } : {}) } });
        part(`leg:${pt.key}`, 'done', { looked: pt.looked, passed: pt.passed });
      } else {
        const wins = plan.find((p) => p.city === pt.city)!.windows;
        const cityFailed = wins.filter((w) => failed.has(`${pt.city}|${w.key}`)).map((w) => w.key); // in window order, as before
        await log({ step: 'stays_city', status: 'done', ms: 0, source: sources.stays.name, looked: pt.looked, passed: pt.passed, details: { city: pt.city, windows: wins.map((w) => w.key), failed: cityFailed } });
        part(`city:${pt.city}`, 'done', { looked: pt.looked, passed: pt.passed, ...(cityFailed.length ? { note: `${sources.stays.name} didn't respond for ${cityFailed.length} check-in date${cityFailed.length === 1 ? '' : 's'}.` } : {}) });
      }
    }
    // SPEED-1: when each part ran, in the run log and one line per run (ms from the run's start).
    const tl = { ...timeline, plans: [t - started, now() - started] as [number, number] };
    console.log(`[run ${runId}] 2-city timeline (${parallel ? `parallel, ${settings.limits.staysConcurrency} hotel searches at once` : 'one at a time'}): ${Object.entries(tl).map(([k, [a, b]]) => `${k} ${a}→${b}`).join(', ')} ms`);
    await log({ step: 'plans', status: 'done', ms: now() - t, passed: result.plans.length, details: { timeline: tl, parallel } });
    say({ type: 'step', step: 'flights', status: 'done', looked: result.counts.flights.looked, passed: result.counts.flights.passed });
    say({ type: 'step', step: 'stays', status: 'done', looked: result.counts.stays.looked, passed: result.counts.stays.passed });
    say({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
    return result;
  };
  // Trip model P3 (decision 122): with ITINERA_TRIP_MODEL, the same search read from the trip's units (lib/trip-search.ts).
  const vc = reuse.viaChain;
  const search = vc ? () => runTripChain(brief, vc.trip, vc, {
    sources, ctx: pctx, data, settings, config, started, now, runId, log, say, mark, timeline, stopped: () => stopped, priorPicks: priorP,
    fail: reuse.fail,
    onRecheckLinks: (links) => { recheckLinks = links; },
    onLegsJudged: (judged) => {
      if (!arrangesPage(deps, opts, sources.sample)) return;
      const steps = judged.map((j, i) => flightStep(`flights-${i + 1}`, j.flights, brief, config));
      earlyArr = startArrange(() => composeArrangement(steps, brief, resultPlanParts({ multi: true }, brief), { settings, budget: ctx.budget, fetch: deps.fetch, now }), runId);
    },
  }) : work;
  try {
    const result = await withTimeout(search(), settings.timeouts.runMs, 'The search');
    const checkedAt = now();
    const prior = withRecheckLinks(await (reuse.priorPicks || Promise.resolve(null)), recheckLinks);
    stickTo(result, brief, config, prior);
    { const ea = earlyArr as EarlyArrange | null; if (ea && ea.done) withArrange(result, ea.value); } // approved item 6: with the plans when it has landed
    const shown = serializeResult(result);
    const compared = compareWith(await (reuse.previous || Promise.resolve(null)), shown, brief, { checkedAt, sample: sources.sample });
    emit({ type: 'result', run_id: runId, sample: sources.sample, result: shown, ...(compared ? { price_change: compared.change } : {}) });
    const resultMs = checkedAt - started;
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
