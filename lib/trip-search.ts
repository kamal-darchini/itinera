// ============================================================================
// TRIP SEARCH, phase 2 (docs/specs/trip-model.md §4, decision 122): a trip searched as units.
//
//   planUnits(trip) → run each unit → judge per unit → composePlans → today's result shape
//
// Behind ITINERA_TRIP_MODEL. P2 runs the 1-city trip (resort, gateway and no-airport included) here; 2 cities stay
// on runMultiSearch until P3. The units (src/trip/units.js):
//   f1  the round-trip fare: the flight search (cabin fallback inside the source), the cached-fare fallback, the
//       live check, the re-check by id (decision #86) and the better-cabin search beside it (#65). Judged as soon
//       as it is in (previewFlights): the first flights go to the page, and the Flights step's arrangement starts.
//   s1  the hotel stay, after f1: its windows come from f1's landing days, searched side by side. Judged per unit:
//       what kind of stay each hotel is (RESORT-1), before the checks.
// Then the composer (today's 1-city one, so N = 1 gives today's plans, prices and labels) and the result's own
// facts (the mix-and-match lists, failed parts, NOAIR-2's airport switch or no-flights ask), as the old path does.
// Every call, event and log line is the old path's, in the same order (tests/phase1/trip-pipeline.test.ts).
// ============================================================================

import { previewFlights, stayDropsLine, flightDropsLine } from '../src/curation/engine.js';
import { firstFlights } from '../src/curation/rank.js';
import { searchNote } from '../src/curation/present.js';
import { planUnits, onPipeline, stayWindowsFor, composePlans, toPlanResult } from '../src/trip/units.js';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import type { Store, RunStep } from './store/types.ts';
import type { FetchLike } from './http.ts';
import type { Sources } from './providers/index.ts';
import type { SourceContext, StayWindow, CabinFallbackFact } from './providers/types.ts';
import { BudgetRefused, SourceUnsupported } from './providers/types.ts';
import type { SearchEvent } from './orchestrator.ts';
import type { PriorPicks } from './sticky.ts';
import { multiRoomNote, multiRoomMissing } from './stay-notes.ts';
import { judgeStories, storyKey } from './hotel-stories.ts';
import { styleWant, styleRank } from '../src/curation/style.js';
import { upgradeCabin, usableOffer } from '../src/curation/options.js';
import { noFlightsFact, arrivalOf, groundText } from '../src/curation/airport.js';
import { recordFailure } from './provider-health.ts';
import { varietyHotels, flightChoices } from '../src/curation/hotels.js';
import { recheckMissing } from './flight-recheck.ts';

export type TripPipelineDeps = {
  sources: Sources;
  ctx: SourceContext;
  data: { places: any; airports: any; offers: any; config: any };
  settings: Settings;
  /** The run's config (relaxations applied). */
  config: any;
  started: number;
  now: () => number;
  runId: string;
  /** The search's own store (the hotel kinds are kept there), the run's metered budget and fetch. */
  store: Store | null;
  budget: Budget;
  fetch: FetchLike;
  log: (s: Omit<RunStep, 'at'>) => Promise<void>;
  emit: (e: SearchEvent) => void;
  priorPicks: Promise<PriorPicks>;
  /** A part failed: the result is not kept for reuse. */
  fail: () => void;
  onRecheckLinks: (links: Record<string, string>) => void;
  /** The fare unit judged (previewFlights' answer): the orchestrator starts the Flights step's arrangement. */
  onFlightsJudged: (judged: { flights: any[]; good: any[] }) => void;
};

/** The units a 1-city brief's Trip books, or null when the pipeline doesn't run this shape yet (it then runs the old way). */
export function pipelinePlan(trip: any, settings: Settings) {
  if (!trip) return null;
  const plan = planUnits(trip, { windows: settings.limits.stayWindowsPerSearch });
  return onPipeline(plan) ? plan : null;
}

/** Counts only: the units and what each gave (no place, date or name). */
export function pipelineLogLine(runId: string, plan: any, windows: number, result: any, trip: any): string {
  const view = toPlanResult(result, trip, plan);
  return `[run ${runId}] trip pipeline: units=${plan.units.map((u: any) => `${u.id}:${u.kind === 'fare' ? u.fare : 'stay'}`).join(',')} windows=${windows} plans=${view ? view.plans.length : 0}`;
}

function noteFailure(source: string, e: unknown, at: number) {
  if (e instanceof BudgetRefused || e instanceof SourceUnsupported) return;
  recordFailure(source, e, at);
}

function earlyFlights(judge: () => { flights: any[]; good: any[] }, brief: any, config: any): ReturnType<typeof firstFlights> | null {
  try { return firstFlights(judge(), brief, config); } catch (e: any) { console.warn(`first flights not judged: ${e?.message || e}`); return null; }
}

type FareUnit = {
  raws: any[];
  source: string;
  liveFailed: string | null;
  fallbackNote: string | null;
  cabinFallback: CabinFallbackFact | null;
  upgrade: Promise<any[]>;
  upCabin: string | null;
};

/** f1, the round-trip fare: every flight call of the old path, in its order. Throws when no flight source answered. */
async function runFareUnit(brief: any, p: TripPipelineDeps): Promise<FareUnit> {
  const { sources, ctx, now, runId, log, emit, data, config, started } = p;
  // Decision #65: one extra search in a better cabin, beside the main one, when the reading says they'd pay for it.
  const upCabin = sources.upgrade ? upgradeCabin(brief) : null;
  const upgrade = upCabin ? (async () => {
    const t0 = now();
    try {
      const raws = await sources.upgrade!.search({ ...brief, cabin: { value: upCabin, mark: 'read' } }, ctx);
      console.log(`[run ${runId}] upgrade search (${upCabin}): ${raws.length} fares`);
      await log({ step: 'upgrade_flights', status: 'done', ms: now() - t0, source: sources.upgrade!.name, looked: raws.length, calls: 1, details: { cabin: upCabin } });
      return raws;
    } catch (e: any) {
      p.fail();
      noteFailure(sources.upgrade!.name, e, now());
      await log({ step: 'upgrade_flights', status: 'failed', ms: now() - t0, source: sources.upgrade!.name, note: e instanceof BudgetRefused ? `paused: ${e.reason}` : String(e.message || e).slice(0, 120), details: { cabin: upCabin } });
      return [];
    }
  })() : Promise.resolve([] as any[]);

  emit({ type: 'step', step: 'flights', status: 'running', source: sources.flights.name });
  let t = now();
  let raws: any[];
  let liveFailed: string | null = null;
  let source = sources.flights.name;
  let fallbackNote: string | null = null;
  let cabinFallback = null as CabinFallbackFact | null; // CABIN-3
  try {
    raws = await sources.flights.search(brief, ctx, { onCabinFallback: (f) => { cabinFallback = f; } });
  } catch (e: any) {
    noteFailure(sources.flights.name, e, now());
    const note = e instanceof BudgetRefused ? `${sources.flights.name} paused: ${e.reason}.`
      : e instanceof SourceUnsupported ? e.message
      : `${sources.flights.name} didn't respond.`;
    await log({ step: 'flights', status: 'failed', ms: now() - t, source: sources.flights.name, note });
    // Roadmap #6: the cached fares when the live source failed, labelled as cached and never kept for reuse.
    const fb = sources.fallbackFlights;
    const fbRaws = fb && !(e instanceof SourceUnsupported) ? await (async () => {
      const t1 = now();
      try {
        const r = await fb.search(brief, ctx);
        await log({ step: 'flights_fallback', status: 'done', ms: now() - t1, source: fb.name, looked: r.length, calls: 1, note: `${note} Using ${fb.name} cached fares (up to 48 h old).` });
        return r;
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
    p.fail();
    liveFailed = sources.flights.name;
    source = fb!.name;
    raws = fbRaws;
    fallbackNote = `Cached fare, up to 48 h old; live check failed (${sources.flights.name} didn't respond).`;
  }
  if (source === sources.flights.name) await log({ step: 'flights', status: 'done', ms: now() - t, source: sources.flights.name, looked: raws.length, calls: sources.sample ? 0 : cabinFallback ? 2 : 1, ...(cabinFallback ? { details: { cabin_fallback: cabinFallback } } : {}) });

  // The live check on cached fares.
  if (sources.liveCheck && raws.length) {
    emit({ type: 'step', step: 'live_check', status: 'running', source: sources.liveCheck.name });
    t = now();
    try {
      const r = await sources.liveCheck.enrich(brief, raws, ctx);
      raws = r.flights;
      const note = `${r.matched} of ${raws.length} fares confirmed live; ${r.updatedPrices} prices changed.`;
      await log({ step: 'live_check', status: 'done', ms: now() - t, source: sources.liveCheck.name, looked: raws.length, passed: r.matched, calls: 1, note });
      emit({ type: 'step', step: 'live_check', status: 'done', looked: raws.length, passed: r.matched, note });
    } catch (e: any) {
      liveFailed = sources.liveCheck.name;
      p.fail();
      noteFailure(liveFailed, e, now());
      const note = e instanceof BudgetRefused ? `${liveFailed} paused (${e.reason}). Using saved prices.` : `${liveFailed} didn't respond. Using saved prices.`;
      await log({ step: 'live_check', status: 'failed', ms: now() - t, source: liveFailed, note });
      emit({ type: 'step', step: 'live_check', status: 'failed', note });
    }
  }
  // Decision #86: last search's flights this one didn't list, re-checked by id before the stays (not when Ignav just failed).
  if (!liveFailed) {
    const rc = await recheckMissing(brief, [{ part: 'trip', raws }], await p.priorPicks, { recheck: sources.recheck, sample: sources.sample, ctx, config, airports: data.airports, now, log, runId });
    if (rc.added[0].length) raws = [...raws, ...rc.added[0]];
    p.onRecheckLinks(rc.links);
  }
  // Judged as soon as it is in: the flights that fit go to the page now, while the hotels are searched (no call).
  let judged: any = null;
  const early = fallbackNote ? null : earlyFlights(() => (judged = previewFlights({ brief, config, airports: data.airports, now: started, flights: raws })), brief, config);
  emit({ type: 'step', step: 'flights', status: 'done', looked: early ? early.looked : raws.length, ...(early ? { passed: early.passed } : {}), source, ...(fallbackNote ? { note: fallbackNote } : {}) });
  if (early && early.picks.length) emit({ type: 'flights', run_id: runId, part: 'trip', ...early });
  if (judged) p.onFlightsJudged(judged);
  return { raws, source, liveFailed, fallbackNote, cabinFallback, upgrade, upCabin };
}

type StayUnit = { windows: StayWindow[]; byWindow: Map<string, any[]>; settled: PromiseSettledResult<any>[]; roomsNote: string | null; count: number };

/** s1, the hotel stay: its windows from f1's landing days, searched side by side. Throws when every window failed. */
async function runStayUnit(unit: any, fare: FareUnit, brief: any, p: TripPipelineDeps): Promise<StayUnit> {
  const { sources, ctx, now, runId, log, emit, data, config } = p;
  const windows = stayWindowsFor(fare.raws, brief, config, data.airports, unit.windows) as StayWindow[];
  emit({ type: 'step', step: 'stays', status: 'running', source: sources.stays.name });
  const t = now();
  const byWindow = new Map<string, any[]>();
  const windowStats: any[] = [];
  const stayCtx: SourceContext = { ...ctx, onStats: (st) => { windowStats.push(st); console.log(`[run ${runId}] stays ${st.source} ${st.check_in}→${st.check_out}: query=${st.query} hotels=${st.hotels} with_coords=${st.with_coords} rate_hotels=${st.rate_hotels} rate_entries=${st.rate_entries} stays=${st.stays} retries=${st.retries || 0} pool=${st.pool ?? '-'} rate_calls=${st.rate_calls ?? '-'}${st.rates_capped ? ' rates_capped' : ''}${st.rates_mb ? ` rates_mb=${st.rates_mb}` : ''}${st.rates_cut ? ` rates_cut=${st.rates_cut}` : ''}${st.rates_skipped ? ` rates_skipped=${st.rates_skipped}` : ''}${st.rooms ? ` rooms=${st.rooms} multi_room_missing=${st.multi_room_missing || 0} multi_room_fallback=${st.multi_room_fallback || 0}` : ''}`); } };
  if (!windows.length) console.log(`[run ${runId}] stays: no stay window (no flight gave a landing date and return date)`);
  const settled = await Promise.allSettled(windows.map((w) => sources.stays.search(brief, w, stayCtx).then((list) => byWindow.set(w.key, list))));
  settled.forEach((s, i) => {
    if (s.status !== 'rejected') return;
    console.log(`[run ${runId}] stays ${windows[i].key} failed: ${String((s.reason && s.reason.message) || s.reason)}`);
    noteFailure(sources.stays.name, s.reason, now());
  });
  const failed = settled.filter((s) => s.status === 'rejected');
  if (failed.length) p.fail();
  const count = [...byWindow.values()].reduce((n, l) => n + l.length, 0);
  if (windows.length && failed.length === windows.length) {
    const note = `Hotels in ${data.places?.cities?.[unit.place]?.name || unit.place} didn't load from ${sources.stays.name}. Please try again in a minute.`;
    await log({ step: 'stays', status: 'failed', ms: now() - t, source: sources.stays.name, note });
    emit({ type: 'step', step: 'stays', status: 'failed', note });
    throw new Error(note);
  }
  const noteWin = windows.length
    ? windowStats.map((st) => `${st.check_in}→${st.check_out}: ${st.hotels} hotels, ${st.rate_entries} rates, ${st.stays} stays`).join('; ') || `${windows.length} stay window(s)`
    : 'No stay window: no flight gave landing and return dates';
  const roomsNote = count === 0 ? multiRoomNote(windowStats, sources.stays.name) : null; // L7-T3
  await log({ step: 'stays', status: 'done', ms: now() - t, source: sources.stays.name, looked: count, note: roomsNote ? `${noteWin}. ${roomsNote}` : noteWin, details: { windows: windows.map((w) => w.key), counts: windowStats, failed: failed.length, multi_room_missing: multiRoomMissing(windowStats) } });
  if (!sources.sample && count === 0) emit({ type: 'step', step: 'stays', status: 'done', looked: 0, note: roomsNote || `${sources.stays.name} returned no stays (${noteWin}).` });
  return { windows, byWindow, settled, roomsNote, count };
}

/** s1 judged: what kind of stay each hotel is (RESORT-1), once per hotel, before the checks. → the brief the checks use. */
async function judgeStayUnit(stays: StayUnit, brief: any, p: TripPipelineDeps): Promise<{ brief: any; judged: boolean }> {
  const want = p.sources.sample ? null : styleWant(brief);
  if (!want || !stays.count) return { brief, judged: false };
  const { now, runId, log, settings } = p;
  const t1 = now();
  const all = () => [...stays.byWindow.values()].flat();
  const byHotel = new Map<string, any>();
  for (const raw of all()) { const k = storyKey(raw); if (k && !byHotel.has(k)) byHotel.set(k, raw); }
  const toJudge = [...byHotel.values()].sort((a, b) => styleRank({ type: b.type }, want.kind) - styleRank({ type: a.type }, want.kind));
  const j = await judgeStories(toJudge, { kinds: true, settings, budget: p.budget, fetch: p.fetch, store: p.store as any, now }).catch(() => null);
  const kinds = j ? j.kinds : {};
  for (const raw of all()) {
    const k = storyKey(raw);
    if (k && kinds[k]) raw.stay_kinds = kinds[k];
    if (k && raw.near_area && j && j.areas[k]) raw.near_area = { name: j.areas[k] };
  }
  if (!j || j.log.reason) console.log(`[run ${runId}] stay kinds not all judged before the checks: ${j ? j.log.reason : 'failed'} judged=${Object.keys(kinds).length}/${toJudge.length}`);
  // RESORT-2: "only" with nothing judged (a cap, a failure) orders only, by the source's own types.
  const known = Object.keys(kinds).length > 0;
  const out = !known && want.strength === 'hard' ? { ...brief, toggles: { ...brief.toggles, stay_style: { ...want, strength: 'soft' } } } : brief;
  const types: Record<string, number> = {};
  for (const h of toJudge) types[h.type] = (types[h.type] || 0) + 1;
  await log({ step: 'stay_style', status: 'done', ms: now() - t1, looked: toJudge.length, passed: toJudge.filter((h) => styleRank(h, want.kind) === 2).length, details: { kind: want.kind, strength: want.strength, judged: Object.keys(kinds).length, asked: j ? j.log.asked : 0, usd: j ? j.log.usd : 0, ...(j && j.log.reason ? { reason: j.log.reason } : {}), types } });
  return { brief: out, judged: Boolean(j) };
}

/**
 * One 1-city search on the pipeline. Returns today's result (the engine's, with the same facts the old path adds);
 * throws as the old path does (no flight source answered, every stay window failed).
 */
export async function runTripPipeline(brief: any, trip: any, plan: any, p: TripPipelineDeps): Promise<any> {
  const { sources, data, config, started, now, runId, log, emit } = p;
  const [, stayU] = plan.units;
  const fare = await runFareUnit(brief, p);
  const stays = await runStayUnit(stayU, fare, brief, p);
  const style = await judgeStayUnit(stays, brief, p);

  // §4 step 4: compose (code, no LLM).
  const upgradeFlights = await fare.upgrade;
  const t = now();
  const result: any = composePlans(plan, {
    brief: style.brief, config, airports: data.airports, now: started,
    flights: fare.raws, upgradeFlights, upgradeCabin: fare.upCabin,
    stayUnit: stays.byWindow,
    liveCheck: fare.liveFailed ? { status: 'failed', source: fare.liveFailed } : null,
  });
  console.log(`[run ${runId}] ${stayDropsLine(result.stay_drops)}${(result.notes as any[]).some((n) => n.code === 'stays_closest') ? ' closest=shown' : ''} plans=${result.plans.length}`);
  console.log(`[run ${runId}] ${flightDropsLine(result.flights)}${result.closest ? ` closest=${result.only_found ? 'only_found' : 'near'}` : ''}`);
  console.log(pipelineLogLine(runId, plan, stays.windows.length, result, trip));

  // Today's result shape: the facts the old path adds after the engine, in its order.
  result.hotels = varietyHotels(stays.windows.flatMap((w) => result.staysFor({ stay_window: w })), { plans: result.plans, brief: style.brief });
  if (style.judged) result.style_judged = true;
  if (fare.cabinFallback) result.cabin_fallback = fare.cabinFallback;
  result.flight_choices = flightChoices(result.flights);
  if (fare.liveFailed && result.plans.length && !(result.notes as any[]).some((n) => n.code === 'live_failed')) {
    (result.notes as any[]).push({ code: 'live_failed', source: fare.liveFailed });
  }
  const failedWins = stays.windows.filter((_, i) => stays.settled[i].status === 'rejected');
  if (failedWins.length && result.plans.length) {
    (result.notes as any[]).push({ code: 'stay_window_failed', source: sources.stays.name, others: stays.windows.length - failedWins.length,
      windows: failedWins.map((w) => ({ check_in: w.check_in, check_out: w.check_out })) });
  }
  const fNote = searchNote(result, 'flight');
  const sNote = searchNote(result, 'stay');
  emit({ type: 'step', step: 'flights', status: 'done', looked: result.counts.flights.looked, passed: result.counts.flights.passed, ...(fNote ? { note: fNote } : fare.fallbackNote ? { note: fare.fallbackNote } : {}) });
  emit({ type: 'step', step: 'stays', status: 'done', looked: result.counts.stays.looked, passed: result.counts.stays.passed, ...(sNote ? { note: sNote } : stays.roomsNote ? { note: stays.roomsNote } : {}) });
  // UX-2: no plan because a part failed is "the search couldn't run as asked", not "No plans fit".
  if (!result.plans.length && (fare.source !== sources.flights.name || failedWins.length)) {
    const flightsFailed = fare.source !== sources.flights.name;
    result.search_failed = { what: flightsFailed ? 'flights' : 'stays', source: flightsFailed ? sources.flights.name : sources.stays.name };
  }
  // NOAIR-2: plans landing elsewhere after "no flights" to the trip's airport carry the fact.
  const arr = result.plans.length && Array.isArray(brief.no_flights) && brief.no_flights.length ? arrivalOf(brief, data.places, data.airports) : null;
  if (arr) {
    const tried = brief.no_flights.map((c: string) => ({ airport: c, city: (data.airports[c] && data.airports[c].city) || c }));
    result.airport_switch = { place: arr.place, tried, flights_to: { airport: arr.airport, city: arr.city, minutes: arr.minutes, mode: arr.mode }, ...(groundText(arr) ? { ride: `${groundText(arr)} (AI estimate)` } : {}) };
    console.log(`[run ${runId}] airport switch: tried=${brief.no_flights.join(',')} flights_to=${arr.airport} plans=${result.plans.length}`);
  }
  // NOAIR-2: no usable flight to the trip's airport is never a bare "no plan": the page asks first.
  if (!result.plans.length && !result.search_failed && !(result.flights as any[]).some(usableOffer)) {
    const nf = noFlightsFact(brief, data.places, data.airports);
    if (nf) {
      result.no_flights = nf;
      console.log(`[run ${runId}] no usable flights: tried=${nf.tried.map((x: any) => x.airport).join(',')} offered=${nf.options.map((o: any) => o.airport).join(',') || '-'} flights=${(result.flights as any[]).length}`);
    }
  }
  await log({ step: 'plans', status: 'done', ms: now() - t, looked: result.counts.flights.looked + result.counts.stays.looked, passed: result.plans.length });
  emit({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
  return result;
}
