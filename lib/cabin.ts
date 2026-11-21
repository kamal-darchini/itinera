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
// 2-city trips: not offered (economy-only, the control is hidden). A cabin there
// would cost one Ignav call per leg (2–3) per tap, and the legs' stay windows
// interlock; left for later.

import { packJson, snapshotResult } from './trip.ts';
import { configWithRelaxations, judgeCabinFlights } from '../src/curation/engine.js';
import { cabinFlightList } from '../src/curation/mix.js';
import { isMultiCity } from '../src/intake/parse.js';
import { briefKey, lookup, remember } from './result-cache.ts';
import { sourcesTag, type SearchDeps } from './orchestrator.ts';
import { BudgetRefused } from './providers/types.ts';
import { recordFailure } from './provider-health.ts';

export const CABINS = ['economy', 'premium_economy', 'business', 'first'];
const NAMES: Record<string, string> = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };

export type CabinAnswer = { status: number; body: any };

const inFlight = new Map<string, Promise<CabinAnswer>>();

const refuse = (status: number, reason: string, message: string): CabinAnswer => ({ status, body: { reason, message } });

/** POST /api/cabin as a plain function (the route only parses JSON). Never throws. */
/** How long a tap waits for a run that is still finishing (its AI layout takes up to 15 s). */
export const CABIN_WAIT_MS = 20_000;

export async function cabinFlights(body: any, deps: SearchDeps & { waitMs?: number }): Promise<CabinAnswer> {
  const now = deps.now || Date.now;
  const runId = typeof body?.run_id === 'string' ? body.run_id : '';
  const cabin = typeof body?.cabin === 'string' ? body.cabin : '';
  if (!/^[A-Za-z0-9-]{1,64}$/.test(runId)) return refuse(400, 'bad_run', 'No such trip.');
  if (!CABINS.includes(cabin)) return refuse(400, 'bad_cabin', 'Choose Economy, Premium economy or Business.');
  const name = NAMES[cabin];
  const failText = `Couldn't load ${name} prices. Try again`;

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
  if (isMultiCity(brief)) return refuse(409, 'multi_city', 'Cabin choice is for one-city trips for now.');

  // The run's own result: its relaxations, its fastest journeys (F2) and its set-aside wishes.
  let snap: { json: string; relaxations: string[] } | null = null;
  let result: any = null;
  try { snap = await deps.store.getResult(runId); result = snap ? snapshotResult(snap) : null; } catch { result = null; }
  const relaxations = snap?.relaxations || [];
  const config = configWithRelaxations(deps.data.config, relaxations);

  const ttl = deps.settings.limits.resultCacheMin * 60_000;
  const key = briefKey(brief, { configVersion: config.version, relaxations, sources: `cabin:${cabin}|${sourcesTag(deps.sources)}`, revision: process.env.K_REVISION });
  const started = now();
  const hit = await lookup(deps.store, key, started, ttl);
  if (hit) return { status: 200, body: { ...hit.result, cached: { checked_at: hit.entry.checked_at } } };

  const pending = inFlight.get(key);
  if (pending) return pending;
  const work = (async (): Promise<CabinAnswer> => {
    const ctx = {
      budget: deps.budget, fetch: deps.fetch, timeoutMs: deps.settings.timeouts.providerMs, now: started,
      data: { ...deps.data, hotelsPerCall: deps.settings.limits.hotelsPerRatesCall, hotelsPerSearch: deps.settings.limits.hotelsPerSearch } as any,
    };
    const step = async (status: 'done' | 'failed', extra: any) => {
      try { await deps.store.addStep(runId, { step: 'cabin_flights', status, ms: now() - started, source: source.name, details: { cabin }, at: new Date(now()).toISOString(), ...extra }); } catch { /* the trace is best effort */ }
    };
    let raws: any[];
    try {
      raws = await source.search({ ...brief, cabin: { value: cabin, mark: 'set' } }, ctx);
    } catch (e: any) {
      if (e instanceof BudgetRefused) {
        await step('failed', { calls: 0, note: `paused: ${e.reason}` });
        return e.reason === 'kill_switch'
          ? refuse(503, 'kill_switch', `Live prices are off, so ${name} can't be priced now.`)
          : refuse(429, 'provider_cap', `Itinera has reached today's flight-search limit, so ${name} can't be priced. Try again tomorrow.`);
      }
      recordFailure(source.name, e, now());
      await step('failed', { calls: 1, note: String(e?.message || e).slice(0, 120) });
      console.warn(`[run ${runId}] cabin ${cabin} failed: ${e?.message || e}`);
      return refuse(502, 'provider', failText);
    }
    // A cabin other than the search's: ids are prefixed, so they never match a plan's flight by accident.
    const base = (brief.cabin && brief.cabin.value) || 'economy';
    const tagged = cabin === base ? raws : raws.map((r) => ({ ...r, id: `${cabin}:${r.id}` }));
    const main = Array.isArray(result?.flights) ? result.flights : [];
    const flights = judgeCabinFlights(tagged, {
      brief, config, airports: deps.data.airports, now: started,
      fastest: main.length ? main[0].fastest_journey_min : null,
      suspended: new Set(Array.isArray(result?.suspended_toggles) ? result.suspended_toggles : []),
      cabin: cabin === base ? undefined : cabin,
    });
    const list = cabinFlightList(flights, brief);
    const checkedAt = now();
    const answer = {
      cabin, run_id: runId, checked_at: new Date(checkedAt).toISOString(), source: source.name,
      looked: flights.length, passed: flights.filter((f: any) => !(f.failures || []).length).length,
      closest: list.closest, flights: list.flights,
    };
    await step('done', { calls: 1, looked: answer.looked, passed: answer.passed });
    console.log(`[run ${runId}] cabin ${cabin}: ${answer.looked} fares, ${answer.passed} pass`);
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
