// Roadmap #27 "Shift a night, keep the flights" (2-city trips).
//
// POST /api/split { run_id, nights: [n1, n2], keep?: { f: [flightIds] } } → the trip with one
// or more nights moved between the cities, as a new run (its own share link, #/trip/<id>).
// The pure parts are in src/curation/split.js; this file does the calls and the record.
//
// Cost (#64): only what the new split changes is searched, and only on the traveler's
// "Update hotels and the hop flight" press (never on a stepper tick):
//   - Ignav       1 one-way call for the hop on the new day; 0 when the traveler goes
//                 between the cities by train/bus or on their own
//   - LiteAPI     the two cities' stay windows for the new dates (≤ ITINERA_STAY_WINDOWS_PER_SEARCH
//                 each; no per-call fee; each call through the 1,200/day cap)
//   - Anthropic   none
//   - flights out and home: reused from the run on screen (no call)
// Refused with the kill switch (no call), with the multi-city switch off, and before any
// call when Ignav has no call left today. A request for the split the trip was searched
// with answers with that run (0 calls). Cached per (brief with its split, base run) for
// ITINERA_RESULT_CACHE_MIN (3 h), like lib/result-cache.ts: 0 calls on a hit. The same
// press twice at once shares one request. It doesn't count as a search (daily search cap):
// it is one flight call and the stays, like the cabin choice (#73).
// Every shift is a run: steps split_shift (with its calls) on the new run; a cache hit or a
// return to the searched split logs a split_shift step (calls 0) on the run it came from.

import { snapshotResult, saveSnapshot } from './trip.ts';
import { configWithRelaxations } from '../src/curation/engine.js';
import { normalizeFlight } from '../src/curation/normalize.js';
import { cityBrief } from '../src/trip/compose.js';
import { isMultiCity } from '../src/intake/parse.js';
import { currentSplit, searchedSplit, validSplit, sameSplit, shiftPlan, cityTwoWindows, rebuildSplit, splitShort } from '../src/curation/split.js';
import { briefKey, lookup, remember } from './result-cache.ts';
import { sourcesTag, serializeResult, type SearchDeps } from './orchestrator.ts';
import { meterBudget, withRunCost, runSummary } from './run-log.ts';
import { BudgetRefused } from './providers/types.ts';
import { recordFailure } from './provider-health.ts';
import { varietyHotels, flightChoices } from '../src/curation/hotels.js';
import type { RunStep } from './store/types.ts';

export type SplitAnswer = { status: number; body: any };

const RUN_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
/** How long a press waits for a run that is still finishing (its AI layout takes up to 15 s). */
export const SPLIT_WAIT_MS = 20_000;

const inFlight = new Map<string, Promise<SplitAnswer>>();
const refuse = (status: number, reason: string, message: string): SplitAnswer => ({ status, body: { reason, message } });

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`The update took longer than ${Math.round(ms / 1000)} s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** The answer the page reads: the run to show, its brief and result, and what this press cost. */
function answer(runId: string, ofRun: string, brief: any, result: any, checkedAt: string, sample: boolean, calls: Record<string, number>, extra: any = {}): SplitAnswer {
  return { status: 200, body: { run_id: runId, of_run: ofRun, brief, result, checked_at: checkedAt, sample, calls, ...extra } };
}

/** POST /api/split as a plain function (the route only parses JSON). Never throws. */
export async function shiftSplit(body: any, deps: SearchDeps & { waitMs?: number; user?: string | null }): Promise<SplitAnswer> {
  const now = deps.now || Date.now;
  const newId = deps.newId || (() => crypto.randomUUID());
  const runId = typeof body?.run_id === 'string' ? body.run_id : '';
  const nights = Array.isArray(body?.nights) ? body.nights.map((n: unknown) => Number(n)) : null;
  if (!RUN_ID_RE.test(runId)) return refuse(400, 'bad_run', 'No such trip.');
  if (!nights || nights.length !== 2) return refuse(400, 'bad_split', 'Choose the nights in each city.');
  const keepOut = typeof body?.keep?.f?.[0] === 'string' ? String(body.keep.f[0]).slice(0, 160) : null;
  const failText = "Couldn't update the plans for these nights. Try again";

  // Kill switch first: no paid call, and no answer that could look live.
  if (!deps.settings.searchEnabled) return refuse(503, 'kill_switch', 'Live prices are off, so the nights can\'t be moved now.');
  if (!deps.settings.multiCity) return refuse(409, 'multi_city_off', 'Two-city trips are off right now.');

  // The run on screen; a shifted run points at the search it came from (each shift starts from that one).
  const store = deps.store;
  let run;
  try { run = await store.getRun(runId); } catch { return refuse(502, 'store', failText); }
  const waitUntil = Date.now() + (deps.waitMs ?? SPLIT_WAIT_MS);
  while (run && run.status === 'running' && Date.now() < waitUntil) {
    await new Promise((r) => setTimeout(r, 750));
    try { run = await store.getRun(runId); } catch { return refuse(502, 'store', failText); }
  }
  if (!run || run.status !== 'done' || !run.brief) return refuse(404, 'missing', 'No such trip.');
  const baseId = run.shift_of || runId;
  let base: any = run;
  if (baseId !== runId) { try { base = await store.getRun(baseId); } catch { base = null; } }
  if (!base || base.status !== 'done' || !isMultiCity(base.brief)) return refuse(409, 'not_multi', 'Moving a night is for two-city trips.');
  const baseBrief: any = base.brief;
  const total = baseBrief.dates && baseBrief.dates.nights;
  if (!validSplit(nights, total)) return refuse(400, 'bad_split', `The nights must add up to ${total}, with at least 1 in each city.`);

  let snap;
  let baseResult: any;
  try { snap = await store.getResult(baseId); baseResult = snap ? snapshotResult(snap) : null; } catch { baseResult = null; }
  if (!snap || !baseResult || !baseResult.multi) return refuse(409, 'not_kept', "This trip's plans weren't kept, so search it again to move a night.");
  const relaxations = snap.relaxations || [];
  const config = configWithRelaxations(deps.data.config, relaxations);
  const started = now();
  const note = async (id: string, extra: Partial<RunStep>) => {
    try { await store.addStep(id, { step: 'split_shift', status: 'done', ms: now() - started, calls: 0, at: new Date(now()).toISOString(), ...extra } as RunStep); } catch { /* the trace is best effort */ }
  };

  // Back to the split the trip was searched with: that run, as it was (0 calls).
  if (sameSplit(nights, currentSplit(baseBrief))) {
    await note(runId, { note: `Back to ${splitShort(nights)}: run ${baseId} as searched.`, details: { to: nights, run: baseId, cache: 'base' } });
    return answer(baseId, baseId, baseBrief, baseResult, snap.checked_at, snap.sample, {}, { same: true });
  }

  const plan = shiftPlan(baseBrief, baseResult, nights, { maxWindows: deps.settings.limits.stayWindowsPerSearch, keepOut });
  const brief = plan.brief;
  const mode = brief.between[0].mode;
  const sample = deps.sources.sample;
  const ttl = deps.settings.limits.resultCacheMin * 60_000;
  const key = briefKey(brief, { configVersion: config.version, relaxations, sources: `split:${baseId}|${sourcesTag(deps.sources)}`, revision: process.env.K_REVISION });
  const hit = !sample ? await lookup(store, key, started, ttl) : null;
  if (hit) {
    await note(runId, { note: `${splitShort(nights)} from the saved result of run ${hit.entry.run_id}.`, details: { to: nights, run: hit.entry.run_id, cache: 'hit' } });
    return answer(hit.entry.run_id, baseId, brief, hit.result, hit.entry.checked_at, false, {}, { cached: { checked_at: hit.entry.checked_at } });
  }

  // The hop flight is the one paid call: stop before any call if it doesn't fit today.
  const source = deps.sources.flights;
  if (mode === 'flight') {
    if (!source.searchOneWay) return refuse(503, 'no_source', `${source.name} can't search the flight between the cities.`);
    if (!sample && (await deps.budget.callsLeft('ignav')) < 1) return refuse(429, 'provider_cap', "Itinera has reached today's flight-search limit, so the nights can't be moved. It resets at midnight UTC (4 pm Pacific, 5 pm in summer).");
  }

  const pending = inFlight.get(key);
  if (pending) return pending;
  const work = (async (): Promise<SplitAnswer> => {
    const id = newId();
    const meter = meterBudget(deps.budget);
    const runStore = withRunCost(store, meter, null, () => now() - started);
    const cityName = (k: string) => deps.data.places.cities[k]?.name || k;
    const [c1, c2] = brief.cities.map((c: any) => c.value);
    await runStore.createRun({ id, created_at: new Date(started).toISOString(), text: base.text, brief, config_version: config.version, status: 'running', sample, steps: [], usd: 0, cache: 'miss', brief_key: key, shift_of: baseId, split: nights, ...(deps.user ? { owner: deps.user } : {}) });
    const ctx = {
      budget: meter.budget, fetch: deps.fetch, timeoutMs: deps.settings.timeouts.providerMs, flightTimeoutMs: deps.settings.timeouts.flightMs, now: started,
      data: { ...deps.data, hotelsPerCall: deps.settings.limits.hotelsPerRatesCall, hotelsPerSearch: Math.min(deps.settings.limits.hotelsPerSearch, deps.settings.limits.hotelsPerSearchMulti) } as any,
    };
    const fail = async (a: SplitAnswer, stepNote: string) => {
      await runStore.addStep(id, { step: 'split_shift', status: 'failed', ms: now() - started, calls: meter.cost(0).calls.ignav + meter.cost(0).calls.liteapi, note: stepNote, details: { from: currentSplit(baseBrief), to: nights, of_run: baseId, calls: { ignav: meter.cost(0).calls.ignav, liteapi: meter.cost(0).calls.liteapi } }, at: new Date(now()).toISOString() });
      await runStore.finishRun(id, { status: 'failed', ms: now() - started, error: stepNote });
      return a;
    };
    const go = async (): Promise<SplitAnswer> => {
      // 1. The hop flight on the new day (1 Ignav call), when the traveler flies between the cities.
      let hopRaws: any[] | null = null;
      if (plan.hop) {
        try {
          hopRaws = await source.searchOneWay!(brief, plan.hop, ctx);
        } catch (e: any) {
          if (e instanceof BudgetRefused) {
            return fail(e.reason === 'kill_switch' ? refuse(503, 'kill_switch', "Live prices are off, so the nights can't be moved now.")
              : refuse(429, 'provider_cap', "Itinera has reached today's flight-search limit, so the nights can't be moved. It resets at midnight UTC (4 pm Pacific, 5 pm in summer)."), `paused: ${e.reason}`);
          }
          recordFailure(source.name, e, now());
          return fail(refuse(502, 'provider', `Couldn't load the flight from ${cityName(c1)} to ${cityName(c2)}. Try again`), String(e?.message || e).slice(0, 120));
        }
      }
      const hopFlights = hopRaws ? hopRaws.map((r) => { try { return normalizeFlight(r, brief, config, deps.data.airports); } catch { return null; } }).filter(Boolean) : null;
      // 2. Each city's stay windows for the new dates, one at a time (#66: parallel sandbox calls failed).
      const windows = [plan.windows1, cityTwoWindows(hopFlights, plan.dates, deps.settings.limits.stayWindowsPerSearch)];
      const cache = new Map<string, any[]>();
      const failed: string[] = [];
      for (const [i, city] of [c1, c2].entries()) {
        const cb = cityBrief(brief, city, deps.data.places);
        for (const w of windows[i]) {
          try { cache.set(`${city}|${w.key}`, await deps.sources.stays.search(cb, w, ctx)); } catch (e: any) {
            if (!(e instanceof BudgetRefused)) recordFailure(deps.sources.stays.name, e, now());
            failed.push(`${city}|${w.key}`);
            console.warn(`[split ${id}] stays ${city} ${w.key} failed: ${e?.message || e}`);
          }
        }
      }
      const lost = [c1, c2].filter((city, i) => windows[i].length && windows[i].every((w) => failed.includes(`${city}|${w.key}`)));
      if (lost.length) {
        const msg = `Hotels in ${lost.map(cityName).join(' and ')} didn't load from ${deps.sources.stays.name}. Try again in a minute.`;
        return fail(refuse(502, 'stays', msg), msg);
      }
      // 3. The plans again: the kept flights out and home, the new hop and stays (code, no LLM).
      const result: any = rebuildSplit({
        brief, baseResult, config, airports: deps.data.airports, places: deps.data.places, now: Date.parse(snap!.checked_at) || started,
        dates: plan.dates, hopRaws, windows, maxWindows: deps.settings.limits.stayWindowsPerSearch,
        cityStays: (city: string, w: any) => cache.get(`${city}|${w.key}`) || [],
      });
      // Kamal #72: the mix-and-match lists, as the search builds them.
      (result.cities || []).forEach((c: any, i: number) => { c.hotels = varietyHotels(c.stays, { plans: result.plans, cityIndex: i }); });
      (result.legs || []).forEach((l: any) => { l.flight_choices = flightChoices(l.flights); });
      const calls = { ignav: meter.cost(0).calls.ignav, liteapi: meter.cost(0).calls.liteapi };
      await runStore.addStep(id, {
        step: 'split_shift', status: 'done', ms: now() - started, source: [plan.hop ? source.name : null, deps.sources.stays.name].filter(Boolean).join(' + '),
        calls: calls.ignav + calls.liteapi, passed: result.plans.length,
        note: `${splitShort(currentSplit(baseBrief)!)} → ${splitShort(nights)}: ${plan.hop ? `hop flight ${plan.hop.date}` : `no hop flight (${mode})`}, stays for the new dates.`,
        details: { from: currentSplit(baseBrief), to: nights, searched: searchedSplit(brief), change: plan.dates!.change, of_run: baseId, calls, mode, windows: windows.map((ws) => ws.map((w) => w.key)), failed },
        at: new Date(now()).toISOString(),
      });
      const checkedAt = now();
      const shown = serializeResult(result);
      const kept = await saveSnapshot(runStore, id, shown, { checkedAt, sample, relaxations });
      if (kept && !failed.length && !sample && ttl > 0) await remember(store, key, id, checkedAt);
      await runStore.finishRun(id, {
        status: 'done', ms: now() - started, result_ms: checkedAt - started,
        plans: result.plans.map((p: any) => ({ key: p.key, flights: p.flights.map((f: any) => f.id), stays: p.stays.map((s: any) => s.id), total: p.total })),
        summary: runSummary(result, brief),
      });
      console.log(`[split ${id}] of ${baseId}: ${splitShort(nights)}, ignav=${calls.ignav} liteapi=${calls.liteapi}, ${result.plans.length} plans`);
      return answer(id, baseId, brief, shown, new Date(checkedAt).toISOString(), sample, calls);
    };
    try {
      return await withTimeout(go(), deps.settings.timeouts.runMs);
    } catch (e: any) {
      console.error(`[split ${id}] failed: ${e?.message || e}`);
      return fail(refuse(502, 'error', failText), String(e?.message || e).slice(0, 120));
    }
  })();
  inFlight.set(key, work);
  try { return await work; } finally { inFlight.delete(key); }
}
