// Decision #73 (Kamal): the cabin choice on the Plans page, "on tap" only.
//
// POST /api/cabin { run_id, cabin } → the flights of one finished 1-city run in
// another cabin, as the flight cards need them (each with its stay window, so the
// page re-prices hotels from the windows it already has; a window the search
// didn't cover says so, never guessed).
//
// Cost (#64): at most ONE Ignav call per tap, and only on a miss:
//   - kill switch        ITINERA_SEARCH_ENABLED off → refused, no call
//   - Ignav daily cap    the call goes through the cost guard inside the Ignav adapter
//   - cache              per (brief hash, cabin) for ITINERA_RESULT_CACHE_MIN (3 h),
//                        like lib/result-cache.ts: 0 provider calls on a hit
//   - same tap twice     a request already in flight for that key is shared
// It does not count as a search against the daily search cap (it is one flight
// call, not a search). The run's brief and checks are reused: same flight checks
// (src/curation/engine.js judgeCabinFlights), same set-aside wishes, same F2 base.
//
// CABIN-2 (Kamal: "can we get premium economy or business flight fares? … I asked 3 times"): 2-city
// trips choose the cabin per leg. POST /api/cabin { run_id, cabin, leg } → that leg's flights in that
// cabin: ONE Ignav one-way call on a miss, cached per (brief, cabin, leg) for 3 h, judged as the search
// judged the leg (src/curation/multi.js previewLeg). "Business everywhere" is one call per leg, each its
// own request (the page states the count before any runs). A leg with no fares in that cabin answers
// with no flights, and the page says so on that leg. The hotels re-price from the windows the search
// has; a flight that lands on another day says its hotels aren't priced, never guessed.

import { packJson, snapshotResult } from './trip.ts';
import { configWithRelaxations, judgeCabinFlights } from '../src/curation/engine.js';
import { cabinFlightList } from '../src/curation/mix.js';
import { previewLeg, multiLegs } from '../src/trip/compose.js';
import { isMultiCity, multiCityDates } from '../src/intake/parse.js';
import { briefKey, lookup, remember } from './result-cache.ts';
import { sourcesTag, type SearchDeps } from './orchestrator.ts';
import { BudgetRefused } from './providers/types.ts';
import { recordFailure } from './provider-health.ts';
import { sampleCabin } from './samples.ts';
import { capTake } from './user-caps.ts';

export const CABINS = ['economy', 'premium_economy', 'business', 'first'];
const NAMES: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };

export type CabinAnswer = { status: number; body: any };

const inFlight = new Map<string, Promise<CabinAnswer>>();

const refuse = (status: number, reason: string, message: string): CabinAnswer => ({ status, body: { reason, message } });

/** One cabin's cache key for a run (per leg on 2 cities): the same brief, checks, sources and revision. */
const cabinCacheKey = (brief: any, configVersion: any, relaxations: string[], cabin: string, legKey: string, sources: any) =>
  briefKey(brief, { configVersion, relaxations, sources: `cabin:${cabin}${legKey ? `:${legKey}` : ''}|${sourcesTag(sources)}`, revision: process.env.K_REVISION });

/**
 * CABIN-2: is this cabin (on this leg) priced for the run in the last 3 h? Then showing it costs nothing (the
 * chat switches at once instead of asking). A read of the cache only; false on any doubt (the chat then asks).
 */
export async function cabinPriced(deps: { store: SearchDeps['store']; settings: SearchDeps['settings']; sources: any; data: any; now?: () => number }, runId: string, cabin: string, legKey?: string): Promise<boolean> {
  if (sampleCabin(runId, cabin, legKey)) return true;
  try {
    const run = await deps.store.getRun(runId);
    if (!run || !run.brief) return false;
    const snap = await deps.store.getResult(runId);
    const relaxations = snap?.relaxations || [];
    const config = configWithRelaxations(deps.data.config, relaxations);
    const key = cabinCacheKey(run.brief, config.version, relaxations, cabin, legKey || '', deps.sources);
    return Boolean(await lookup(deps.store, key, (deps.now || Date.now)(), deps.settings.limits.resultCacheMin * 60_000));
  } catch {
    return false;
  }
}

/** POST /api/cabin as a plain function (the route only parses JSON). Never throws. */
/** How long a tap waits for a run that is still finishing (its AI layout takes up to 15 s). */
export const CABIN_WAIT_MS = 20_000;

export async function cabinFlights(body: any, deps: SearchDeps & { waitMs?: number; user?: string | null }): Promise<CabinAnswer> {
  const now = deps.now || Date.now;
  const runId = typeof body?.run_id === 'string' ? body.run_id : '';
  const cabin = typeof body?.cabin === 'string' ? body.cabin : '';
  if (!/^[A-Za-z0-9-]{1,64}$/.test(runId)) return refuse(400, 'bad_run', 'No such trip.');
  if (!CABINS.includes(cabin)) return refuse(400, 'bad_cabin', 'Choose Economy, Premium economy or Business.');
  const name = NAMES[cabin];
  const failText = `Couldn't load ${name} prices. Try again`;

  // DEMO-2: a sample trip's recorded cabin fares (no call, with their check date).
  const recorded = sampleCabin(runId, cabin, body?.leg);
  if (recorded) return { status: 200, body: { ...recorded, cached: { checked_at: recorded.checked_at } } };

  // Kill switch first: no paid call, and no answer that could look live.
  if (!deps.settings.searchEnabled || deps.sources.sample) return refuse(503, 'kill_switch', `Live prices are off, so ${name} can't be priced now.`);
  const source = deps.sources.upgrade;
  if (!source) return refuse(503, 'no_source', `${name} prices need Ignav, which isn't set up.`);

  let run;
  try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store', failText); }
  // Live (rev 00058): the plans show before the AI layout (≤ 15 s) and the run is marked done after it,
  // so a quick tap found a 'running' run. Wait for it, up to CABIN_WAIT_MS, before giving up.
  const waitUntil = Date.now() + (deps.waitMs ?? CABIN_WAIT_MS);
  while (run && run.status === 'running' && Date.now() < waitUntil) {
    await new Promise((r) => setTimeout(r, 750));
    try { run = await deps.store.getRun(runId); } catch { return refuse(502, 'store', failText); }
  }
  if (!run || run.status !== 'done' || !run.brief) return refuse(404, 'missing', 'No such trip.');
  const brief: any = run.brief;
  // CABIN-2: a 2-city trip names the leg ('out', 'between', 'home'); one call for that leg only.
  const multi = isMultiCity(brief);
  let leg: any = null;
  if (multi) {
    let legs: any[] = [];
    try { const dates = multiCityDates(brief); legs = dates ? multiLegs(brief, dates) : []; } catch { legs = []; }
    leg = legs.find((l: any) => l.key === body?.leg) || null;
    if (!leg) return refuse(400, 'bad_leg', 'Choose which flight: out, between the cities, or home.');
    if (!source.searchOneWay) return refuse(503, 'no_source', `${name} prices need Ignav, which isn't set up.`);
  }

  // The run's own result: its relaxations, its fastest journeys (F2) and its set-aside wishes.
  let snap: { json: string; relaxations: string[] } | null = null;
  let result: any = null;
  try { snap = await deps.store.getResult(runId); result = snap ? snapshotResult(snap) : null; } catch { result = null; }
  const relaxations = snap?.relaxations || [];
  const config = configWithRelaxations(deps.data.config, relaxations);

  const ttl = deps.settings.limits.resultCacheMin * 60_000;
  const key = cabinCacheKey(brief, config.version, relaxations, cabin, leg ? leg.key : '', deps.sources);
  const started = now();
  const hit = await lookup(deps.store, key, started, ttl);
  if (hit) return { status: 200, body: { ...hit.result, cached: { checked_at: hit.entry.checked_at } } };
  // CABIN-2: a cabin version reopened asks for the 3 h copy only: never a call.
  if (body?.cached_only === true) return refuse(404, 'not_cached', `${name} prices are no longer kept; ask to check them again.`);

  const pending = inFlight.get(key);
  if (pending) return pending;
  const work = (async (): Promise<CabinAnswer> => {
    // DEMO-1 (#111), B2 (#127): the person's own cabin fare checks a day (guest 4, member 2), counted only on a miss (a
    // kept copy above is free; a second tap while this one is in flight shares it).
    const guestCount = await capTake(deps.store, deps.user, 'cabin', started);
    if (!guestCount.ok) return refuse(429, guestCount.role === 'guest' ? 'guest_cap' : 'user_cap', guestCount.message!);
    const ctx = {
      budget: deps.budget, fetch: deps.fetch, timeoutMs: deps.settings.timeouts.providerMs, flightTimeoutMs: deps.settings.timeouts.flightMs, now: started,
      data: { ...deps.data, hotelsPerCall: deps.settings.limits.hotelsPerRatesCall, hotelsPerSearch: deps.settings.limits.hotelsPerSearch } as any,
    };
    const step = async (status: 'done' | 'failed', extra: any) => {
      try { await deps.store.addStep(runId, { step: 'cabin_flights', status, ms: now() - started, source: source.name, details: { cabin, ...(leg ? { leg: leg.key } : {}) }, at: new Date(now()).toISOString(), ...extra }); } catch { /* the trace is best effort */ }
    };
    let raws: any[];
    try {
      const asked = { ...brief, cabin: { value: cabin, mark: 'set' } };
      raws = leg ? await source.searchOneWay!(asked, leg, ctx) : await source.search(asked, ctx);
    } catch (e: any) {
      if (e instanceof BudgetRefused) {
        await step('failed', { calls: 0, note: `paused: ${e.reason}` });
        return e.reason === 'kill_switch'
          ? refuse(503, 'kill_switch', `Live prices are off, so ${name} can't be priced now.`)
          : refuse(429, 'provider_cap', `Itinera has reached today's flight-search limit, so ${name} can't be priced. It resets at midnight UTC (4 pm Pacific, 5 pm in summer).`);
      }
      recordFailure(source.name, e, now());
      await step('failed', { calls: 1, note: String(e?.message || e).slice(0, 120) });
      console.warn(`[run ${runId}] cabin ${cabin}${leg ? ` (${leg.key})` : ''} failed: ${e?.message || e}`);
      return refuse(502, 'provider', failText);
    }
    // A cabin other than the search's: ids are prefixed, so they never match a plan's flight by accident.
    const base = (brief.cabin && brief.cabin.value) || 'economy';
    const tagged = cabin === base ? raws : raws.map((r) => ({ ...r, id: `${cabin}:${r.id}` }));
    let flights: any[];
    if (leg) {
      // CABIN-2: the leg judged as the search judged it (its checks, its own soft fallback), in this cabin.
      flights = previewLeg({ brief, config, airports: deps.data.airports, now: started }, { ...leg, raws: tagged }).flights;
      if (cabin !== base) for (const f of flights) f.cabin = cabin;
    } else {
      const main = Array.isArray(result?.flights) ? result.flights : [];
      flights = judgeCabinFlights(tagged, {
        brief, config, airports: deps.data.airports, now: started,
        fastest: main.length ? main[0].fastest_journey_min : null,
        suspended: new Set(Array.isArray(result?.suspended_toggles) ? result.suspended_toggles : []),
        cabin: cabin === base ? undefined : cabin,
      });
    }
    const list = cabinFlightList(flights, brief);
    const checkedAt = now();
    const answer = {
      cabin, ...(leg ? { leg: leg.key } : {}), run_id: runId, checked_at: new Date(checkedAt).toISOString(), source: source.name,
      looked: flights.length, passed: flights.filter((f: any) => !(f.failures || []).length).length,
      closest: list.closest, flights: list.flights,
    };
    await step('done', { calls: 1, looked: answer.looked, passed: answer.passed });
    console.log(`[run ${runId}] cabin ${cabin}${leg ? ` (${leg.key})` : ''}: ${answer.looked} fares, ${answer.passed} pass`);
    // Kept for 3 h under its own id (not a run: #/trip/<id> can't open it).
    try {
      const snapId = crypto.randomUUID();
      await deps.store.saveResult({ run_id: snapId, checked_at: answer.checked_at, sample: false, relaxations, json: packJson(JSON.stringify(answer)) });
      await remember(deps.store, key, snapId, checkedAt);
    } catch (e: any) {
      console.warn(`[run ${runId}] cabin ${cabin} not cached: ${e?.message || e}`);
    }
    return { status: 200, body: answer };
  })();
  inFlight.set(key, work);
  try { return await work; } finally { inFlight.delete(key); }
}
