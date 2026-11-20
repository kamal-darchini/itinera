// ============================================================================
// THE ORCHESTRATOR: one search, start to finish. Plain code, not an LLM.
//
//   0. Cost guard: count the search against the daily cap (refuse if over).
//   1. Flights   from the chosen source (sample, Travelpayouts or Ignav).
//   2. Live check (Ignav) fills in connections and current prices for cached
//      fares. If it fails, say so and keep the cached fares (AC24).
//   3. Stays     searched per stay window: the landing date → the return date
//      of the flights (spec §4 Stay dates), the most common windows first,
//      at most ITINERA_STAY_WINDOWS_PER_SEARCH of them (each costs calls).
//   4. Curation  checks + plan picking (src/curation/engine.js).
//   5. Trace     every step to the store (runs/{id}/steps), and streamed to
//      the page as it happens.
//
// Every provider call goes through the cost guard inside its adapter. A whole
// run is cut off after ITINERA_RUN_TIMEOUT_MS.
// ============================================================================

import { runCuration, configWithRelaxations } from '../src/curation/engine.js';
import { searchNote } from '../src/curation/present.js';
import { normalizeFlight, stayWindow } from '../src/curation/normalize.js';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import type { Store, RunStep } from './store/types.ts';
import type { FetchLike } from './http.ts';
import type { Sources } from './providers/index.ts';
import type { SourceContext, StayWindow } from './providers/types.ts';
import { BudgetRefused, SourceUnsupported } from './providers/types.ts';
import { multiRoomNote, multiRoomMissing } from './stay-notes.ts';

export type SearchEvent =
  | { type: 'step'; step: string; status: 'running' | 'done' | 'failed' | 'skipped'; looked?: number; passed?: number; note?: string; source?: string }
  | { type: 'blocked'; reason: string; message: string }
  | { type: 'result'; run_id: string; sample: boolean; result: any }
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
};

const BLOCKED_TEXT: Record<string, string> = {
  daily_search_cap: "Itinera has reached today's search limit. Try again tomorrow.",
};

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** The engine result as JSON for the page: functions dropped, stays per window kept for swaps. */
export function serializeResult(result: any) {
  const staysByWindow: Record<string, any[]> = {};
  for (const f of result.flights) {
    const k = f.stay_window.key;
    if (!(k in staysByWindow)) staysByWindow[k] = result.staysFor(f);
  }
  const { staysFor, ...rest } = result;
  return { ...rest, stays_by_window: staysByWindow };
}

export async function runSearch(brief: any, opts: { relaxations?: string[] }, deps: SearchDeps, emit: (e: SearchEvent) => void): Promise<void> {
  const now = deps.now || Date.now;
  const runId = (deps.newId || (() => crypto.randomUUID()))();
  const started = now();
  const { settings, budget, store, sources, data } = deps;
  const steps: RunStep[] = [];
  const log = async (s: Omit<RunStep, 'at'>) => {
    const step = { ...s, at: new Date(now()).toISOString() };
    steps.push(step);
    await store.addStep(runId, step);
  };

  // 0. Cost guard: the daily search cap.
  const gate = await budget.startSearch();
  if (!gate.ok) {
    emit({ type: 'blocked', reason: gate.reason!, message: BLOCKED_TEXT[gate.reason!] || 'Searches are paused.' });
    return;
  }

  const config = configWithRelaxations(data.config, opts.relaxations || []);
  await store.createRun({ id: runId, created_at: new Date(started).toISOString(), text: brief.text, brief, config_version: config.version, status: 'running', sample: sources.sample, steps: [], usd: 0 });
  const ctx: SourceContext = {
    budget, fetch: deps.fetch, timeoutMs: settings.timeouts.providerMs, now: started,
    data: { ...data, hotelsPerCall: settings.limits.hotelsPerRatesCall } as any,
  };

  const work = async () => {
    // 1. Flights.
    emit({ type: 'step', step: 'flights', status: 'running', source: sources.flights.name });
    let t = now();
    let rawFlights: any[];
    try {
      rawFlights = await sources.flights.search(brief, ctx);
    } catch (e: any) {
      const note = e instanceof BudgetRefused ? `${sources.flights.name} paused: ${e.reason}.`
        : e instanceof SourceUnsupported ? e.message
        : `${sources.flights.name} didn't respond.`;
      await log({ step: 'flights', status: 'failed', ms: now() - t, source: sources.flights.name, note });
      emit({ type: 'step', step: 'flights', status: 'failed', note, source: sources.flights.name });
      throw new Error(note);
    }
    await log({ step: 'flights', status: 'done', ms: now() - t, source: sources.flights.name, looked: rawFlights.length, calls: sources.sample ? 0 : 1 });

    // 2. Live check on the cached fares.
    let liveFailed: string | null = null;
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
        const note = e instanceof BudgetRefused
          ? `${liveFailed} paused (${e.reason}). Using saved prices.`
          : `${liveFailed} didn't respond. Using saved prices.`;
        await log({ step: 'live_check', status: 'failed', ms: now() - t, source: liveFailed, note });
        emit({ type: 'step', step: 'live_check', status: 'failed', note });
      }
    }
    emit({ type: 'step', step: 'flights', status: 'done', looked: rawFlights.length, source: sources.flights.name });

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
    const stayCtx: SourceContext = { ...ctx, onStats: (st) => { windowStats.push(st); console.log(`[run ${runId}] stays ${st.source} ${st.check_in}→${st.check_out}: query=${st.query} hotels=${st.hotels} with_coords=${st.with_coords} rate_hotels=${st.rate_hotels} rate_entries=${st.rate_entries} stays=${st.stays} retries=${st.retries || 0}${st.rooms ? ` rooms=${st.rooms} multi_room_missing=${st.multi_room_missing || 0} multi_room_fallback=${st.multi_room_fallback || 0}` : ''}`); } };
    if (!windows.length) console.log(`[run ${runId}] stays: no stay window (no flight gave a landing date and return date)`);
    const settled = await Promise.allSettled(windows.map((w) => sources.stays.search(brief, w, stayCtx).then((list) => stayCache.set(w.key, list))));
    settled.forEach((s, i) => { if (s.status === 'rejected') console.log(`[run ${runId}] stays ${windows[i].key} failed: ${String((s.reason && s.reason.message) || s.reason)}`); });
    const failedStays = settled.filter((s) => s.status === 'rejected');
    const stayCount = [...stayCache.values()].reduce((n, l) => n + l.length, 0);
    if (windows.length && failedStays.length === windows.length) {
      const note = `${sources.stays.name} didn't respond.`;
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

    // 4. Curation: checks and plans (code, no LLM).
    t = now();
    const result = runCuration({
      brief, config, airports: data.airports, now: started,
      flights: rawFlights,
      stays: [],
      searchStays: (w: StayWindow) => stayCache.get(w.key) || [],
      liveCheck: liveFailed ? { status: 'failed', source: liveFailed } : null,
    });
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
    emit({ type: 'step', step: 'flights', status: 'done', looked: result.counts.flights.looked, passed: result.counts.flights.passed, ...(fNote ? { note: fNote } : {}) });
    emit({ type: 'step', step: 'stays', status: 'done', looked: result.counts.stays.looked, passed: result.counts.stays.passed, ...(sNote ? { note: sNote } : roomsNote ? { note: roomsNote } : {}) });
    await log({ step: 'plans', status: 'done', ms: now() - t, looked: result.counts.flights.looked + result.counts.stays.looked, passed: result.plans.length });
    emit({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
    return result;
  };

  try {
    const result = await withTimeout(work(), settings.timeouts.runMs, 'The search');
    await store.finishRun(runId, {
      status: 'done', ms: now() - started,
      plans: result.plans.map((p: any) => ({ key: p.key, flight: p.flight.id, stay: p.stay.id, total: p.total })),
    });
    emit({ type: 'result', run_id: runId, sample: sources.sample, result: serializeResult(result) });
  } catch (e: any) {
    await store.finishRun(runId, { status: 'failed', ms: now() - started, error: String(e.message || e) });
    emit({ type: 'error', run_id: runId, message: String(e.message || e) });
  }
}
