// ============================================================================
// TRIP SEARCH, phases 2 and 3 (docs/specs/trip-model.md §4, decision 122): a trip searched as units.
//
//   planUnits(trip) → run each unit → judge per unit → composePlans → today's result shape
//
// Behind ITINERA_TRIP_MODEL. P2 runs the 1-city trip (resort, gateway and no-airport included) here; P3 adds 2 cities
// (runTripChain, below). The 1-city units (src/trip/units.js):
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
import { planUnits, tripUnits, onPipeline, pipelineShape, chainOf, stayWindowsFor, composePlans, toPlanResult } from '../src/trip/units.js';
import { briefChain, cityBrief, previewLeg } from '../src/trip/compose.js';
import { multiCityDates } from '../src/intake/parse.js';
import { normalizeFlight } from '../src/curation/normalize.js';
import { limiter } from './concurrency.ts';
import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import type { Store, RunStep } from './store/types.ts';
import type { FetchLike } from './http.ts';
import type { Sources } from './providers/index.ts';
import type { SourceContext, StayWindow, CabinFallbackFact, FlightTrouble } from './providers/types.ts';
import { BudgetRefused, SourceUnsupported } from './providers/types.ts';
import type { SearchEvent } from './orchestrator.ts';
import type { PriorPicks } from './sticky.ts';
import { multiRoomNote, multiRoomMissing } from './stay-notes.ts';
import { judgeStories, storyKey } from './hotel-stories.ts';
import { styleWant, styleRank } from '../src/curation/style.js';
import { upgradeCabin, usableOffer } from '../src/curation/options.js';
import { arrivalOf, groundText } from '../src/curation/airport.js';
import { settleNoFlights } from './no-flights.ts';
import { recordFailure } from './provider-health.ts';
import { varietyHotels, flightChoices } from '../src/curation/hotels.js';
import { recheckMissing, recheckMayAdd } from './flight-recheck.ts';
import { fareCheckIds, checkFares, applyFareCheck } from './fare-check.ts';
import { reusedPart } from './part-cache.ts';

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
  trouble: FlightTrouble[];
  upgrade: Promise<any[]>;
  upCabin: string | null;
  /** B5 fare truth: the raw flights once the top fares are checked (lib/fare-check.ts); never rejects. */
  checked: Promise<any[]>;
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
      await log({ step: 'upgrade_flights', status: 'done', ms: now() - t0, source: sources.upgrade!.name, looked: raws.length, calls: reusedPart(raws) ? 0 : 1, details: { cabin: upCabin } });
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
  const trouble: FlightTrouble[] = []; // NOAIR-3: a timed-out or failed flight call, so an empty answer isn't "no flights"
  try {
    raws = await sources.flights.search(brief, ctx, { onCabinFallback: (f) => { cabinFallback = f; }, onTrouble: (x) => { trouble.push(x); } });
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
  if (source === sources.flights.name) await log({ step: 'flights', status: 'done', ms: now() - t, source: sources.flights.name, looked: raws.length, calls: sources.sample || reusedPart(raws) ? 0 : cabinFallback ? 2 : 1, ...(cabinFallback ? { details: { cabin_fallback: cabinFallback } } : {}) });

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
  // B5 fare truth: the fares the Flights step leads with, checked by id while the hotels are searched; the plans are
  // composed on what the checks said, and the Flights step's arrangement starts once they have (it sees the flags).
  const ids = early ? fareCheckIds([early.picks.map((x: any) => x.offer)], p.settings.limits.fareChecks) : [];
  const searched = raws;
  const checked = (async () => {
    let out = searched;
    try {
      const fc = await checkFares(ids, searched, brief, { checker: sources.fareCheck, sample: sources.sample, ctx, now, log, runId });
      if (Object.keys(fc.picks).length) {
        const at = new Date(now()).toISOString();
        out = searched.map((r: any) => applyFareCheck(r, fc, brief, at));
        if (judged) judged = previewFlights({ brief, config, airports: data.airports, now: started, flights: out });
      }
    } catch (e: any) {
      console.warn(`[run ${runId}] fare checks not applied: ${e?.message || e}`);
    }
    if (judged) p.onFlightsJudged(judged);
    return out;
  })();
  return { raws, source, liveFailed, fallbackNote, cabinFallback, upgrade, upCabin, trouble, checked };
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
  fare.raws = await fare.checked; // B5: the checked fares (the checks ran while the hotels were searched)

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
  // NOAIR-3: a failed search is not "no flights"; the other airports are fact-checked (cached fares, free) first.
  await settleNoFlights(result, brief, { runId, trouble: fare.trouble, flightSource: fare.source, liveSource: sources.flights.name, nearby: sources.nearby || null, budget: p.budget, fetch: p.fetch, now: now(), data, settings: p.settings });
  await log({ step: 'plans', status: 'done', ms: now() - t, looked: result.counts.flights.looked + result.counts.stays.looked, passed: result.plans.length });
  emit({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
  return result;
}

// ============================================================================
// P3: 2 cities on the pipeline (docs/specs/trip-model.md §4, decision 122), behind the same flag.
//
//   chainPlan(trip) → runTripChain: the fare units, the stay units → composePlans (today's per-part checks, Lowest
//   price from the beam over the stays) → today's 2-city result
//
// The units of a 2-city trip: f1 out, f2 between (when flown), f3 home, all one-way fares; s1 after f1, s2 after f2
// (or after a hop by land, from the change day: a line, no fare). The scheduler is SPEED-1's, read from the units:
// every fare unit at once, each judged as it lands and its first flights sent in trip order; a stay unit's windows wait
// for the fare unit that lands it (and its first flights), queue after the stay before it, and wait for the re-check
// when it could add a flight; at most `staysConcurrency` hotel searches at a time; once the run is over nothing more
// is sent and no new paid call starts. Every call, event and log line is runMultiSearch's, in its order
// (tests/phase1/trip-pipeline.test.ts); runMultiSearch keeps its own copy until P4 removes it.
// ============================================================================

/** A promise settled from outside (a fare unit's first flights sent). Never an unhandled rejection. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/**
 * The units of any trip that isn't a round trip to one place (trip model P5), all on one-way fares, or null when the
 * pipeline can't run it: a way between stops not answered, an unknown date, or legs and stops that aren't exactly
 * the brief's own (briefChain), so the search never runs a different trip than the brief says.
 */
export function chainPlan(trip: any, settings: Settings, brief: any) {
  if (!trip) return null;
  // Roadmap #7: a flight-only round trip keeps its one round-trip fare; every other chain is on one-way fares.
  const plan = tripUnits(trip, { windows: settings.limits.stayWindowsPerSearch });
  const chain: any = pipelineShape(plan) === 'chain' ? chainOf(plan, trip) : null;
  const dates = chain ? multiCityDates(brief) : null;
  if (!chain || !dates) return null;
  const today = briefChain(brief, dates);
  // The brief's way out and way home, as the one round-trip leg the chain searches.
  if (chain.legs.length === 1 && chain.legs[0].round) {
    const [o, h] = today.legs;
    if (today.legs.length !== 2 || o.key !== 'out' || h.key !== 'home' || h.from !== o.to || h.to !== o.from) return null;
    today.legs = [{ key: 'round', from: o.from, to: o.to, date: o.date }];
    if (chain.legs[0].return_date !== h.date) return null;
  }
  const searched = today.stays.filter((s: any) => !s.own);
  const same = JSON.stringify(chain.legs.map(({ key, from, to, date }: any) => ({ key, from, to, date }))) === JSON.stringify(today.legs)
    && chain.stays.length === searched.length
    && chain.stays.every((s: any, i: number) => s.city === searched[i].city && s.checkOut === searched[i].checkOut && s.leg === searched[i].leg && (s.leg !== null || s.fixedIn === searched[i].fixedIn));
  return same ? { plan, chain, dates } : null;
}

export type TripChainDeps = {
  sources: Sources;
  /** The run's context with the gated budget (no new paid call once the run is over). */
  ctx: SourceContext;
  data: { places: any; airports: any; offers: any; config: any };
  settings: Settings;
  config: any;
  started: number;
  now: () => number;
  runId: string;
  log: (s: any) => Promise<void>;
  /** emit, quiet once the run is over. */
  say: (e: SearchEvent) => void;
  /** SPEED-1: when each part ran, for the run's timing line. */
  mark: (k: string, edge: 0 | 1) => void;
  timeline: Record<string, [number, number]>;
  stopped: () => boolean;
  priorPicks: Promise<PriorPicks>;
  fail: () => void;
  onRecheckLinks: (links: Record<string, string>) => void;
  /** Every fare unit judged (each one's previewLeg answer, in trip order): the orchestrator starts the arrangement. */
  onLegsJudged: (judged: any[]) => void;
  /** NOAIR per stop (P5): the run's metered budget and fetch, for the other airports' fact check. */
  budget?: Budget;
  fetch?: FetchLike;
};

/**
 * One 2-city search on the pipeline. Returns today's 2-city result (runMultiCuration's, with the same facts the old
 * path adds); throws as the old path does (a fare unit failed, every window of a stay failed).
 */
export async function runTripChain(brief: any, trip: any, cp: { plan: any; chain: any; dates: any }, p: TripChainDeps): Promise<any> {
  const { sources, ctx: pctx, data, settings, config, started, now, runId, log, say, mark, timeline } = p;
  const { plan: units, chain, dates } = cp;
  // Stay windows per searched stop: the setting for 1–2 stops, else 1 (the 400-hotel rule, spec §4).
  const perStay = (units.units.find((u: any) => u.kind === 'stay') || { windows: settings.limits.stayWindowsPerSearch }).windows;
  const legs = chain.legs.map(({ key, from, to, date, from_airport, to_airport, round, return_date }: any) => ({ key, from, to, date, ...(from_airport ? { from_airport } : {}), ...(to_airport ? { to_airport } : {}), ...(round ? { round: true, return_date } : {}) }));
  const parallel = settings.parallelSearch;
  const legJudged: any[] = [];
  const priorP = p.priorPicks;
  // 1. The fare units, one one-way search each (each call through the cost guard inside the source).
  if (legs.some((l: any) => !l.round) && !sources.flights.searchOneWay) throw new Error(`${sources.flights.name} can't search one-way flights.`);
  const legRaws: any[][] = legs.map(() => []);
  const legFallback: (CabinFallbackFact | null)[] = legs.map(() => null); // CABIN-3: per leg that came back short
  const legTrouble: any[] = []; // NOAIR-3: a timed-out or failed flight call, so an empty answer isn't "no flights"
  const part = (pt: string, status: 'running' | 'done' | 'failed', extra: any = {}) => say({ type: 'step', step: 'part', part: pt, status, ...extra });
  // North-star #6, part 2: each fare unit's first flights, sent in trip order. shown[i]: unit i's are out.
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
      const hooks = { onCabinFallback: (f: CabinFallbackFact) => { legFallback[i] = f; }, onTrouble: (x: any) => { legTrouble.push(x); } };
      // Roadmap #7: a flight-only round trip is one round-trip search (the trip's own), priced as one fare.
      raws = leg.round ? await sources.flights.search(brief, pctx, hooks) : await sources.flights.searchOneWay!(brief, leg, pctx, hooks);
    } catch (e: any) {
      noteFailure(sources.flights.name, e, now());
      const note = e instanceof BudgetRefused ? `${sources.flights.name} paused: ${e.reason}.` : `${sources.flights.name} didn't respond for ${leg.from} → ${leg.to}.`;
      await log({ step: 'flight_leg', status: 'failed', ms: now() - t, source: sources.flights.name, note, details: { from: leg.from, to: leg.to, date: leg.date } });
      say({ type: 'step', step: 'flights', status: 'failed', note });
      part(`leg:${leg.key}`, 'failed', { note });
      const err = new Error(note);
      shown.forEach((s) => s.reject(err)); // a stay waiting on a fare unit stops too
      throw err;
    }
    mark(`leg:${leg.key}`, 1);
    legRaws[i] = raws;
    // Judged as soon as it is in, as the plans will judge it (code only, no call).
    const ef = earlyFlights(() => (legJudged[i] = previewLeg({ brief, config, airports: data.airports, now: pctx.now }, { ...leg, raws })), brief, config);
    part(`leg:${leg.key}`, 'done', { looked: raws.length, ...(ef ? { passed: ef.passed } : {}) });
    early[i] = ef && ef.picks.length ? { type: 'flights', run_id: runId, part: `leg:${leg.key}`, ...ef } : null;
    flush();
  };
  // SPEED-1: every fare unit at once; with ITINERA_PARALLEL_SEARCH=false one after another.
  const legDone: Promise<void>[] = [];
  let line: Promise<void> = Promise.resolve();
  legs.forEach((l: any, i: number) => {
    if (parallel) legDone.push(searchLeg(l, i));
    else legDone.push(line = line.then(() => searchLeg(l, i)));
  });
  const allLegs = Promise.all(legDone);
  // B5 fare truth: each leg's leading fares checked by id (in turn across the legs, ≤ ITINERA_FARE_CHECKS in all) while
  // the hotels are searched; the plans are composed on what they said. Never rejects.
  const fareChecked = allLegs.then(async () => {
    try {
      const ids = fareCheckIds(early.map((e: any) => (e && Array.isArray(e.picks) ? e.picks.map((x: any) => x.offer) : [])), settings.limits.fareChecks);
      const fc = await checkFares(ids, legRaws.flat(), brief, { checker: sources.fareCheck, sample: sources.sample, ctx: pctx, now, log, runId });
      if (!Object.keys(fc.picks).length) return;
      const at = new Date(now()).toISOString();
      legs.forEach((l: any, i: number) => {
        legRaws[i] = legRaws[i].map((r: any) => applyFareCheck(r, fc, brief, at));
        if (legJudged[i]) legJudged[i] = previewLeg({ brief, config, airports: data.airports, now: pctx.now }, { ...l, raws: legRaws[i] });
      });
    } catch (e: any) {
      console.warn(`[run ${runId}] fare checks not applied: ${e?.message || e}`);
    }
  }, () => undefined);
  // Approved item 6: the arrangement once every fare unit is judged (and its leading fares checked), while the hotels are searched.
  const arranging = Promise.all([allLegs, fareChecked]).then(() => {
    if (legs.every((_: any, i: number) => Boolean(legJudged[i]))) p.onLegsJudged(legJudged);
  });
  // Decision #86: per fare unit, last search's flights this one didn't list, re-checked by id (≤ 2 calls in all).
  const rechecked = allLegs.then(async () => {
    const rc = await recheckMissing(brief, legs.map((l: any, i: number) => ({ part: l.key, raws: legRaws[i], ...(l.round ? {} : { leg: l }) })), await priorP,
      { recheck: sources.recheck, sample: sources.sample, ctx: pctx, config, airports: data.airports, now, log, runId });
    rc.added.forEach((a, i) => { if (a.length) legRaws[i] = [...legRaws[i], ...a]; });
    p.onRecheckLinks(rc.links);
  });
  // 2. The stay units: each from its fare unit's landing days (or its fixed check-in after a hop by land) to its end.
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
    return [...counts.values()].sort((a, b) => b.n - a.n || a.w.key.localeCompare(b.w.key)).slice(0, perStay).map((c) => c.w);
  };
  const cities: { city: string; leg: number | null; checkOut: string; fixedIn?: string }[] = chain.stays.map((s: any) => ({ city: s.city, leg: s.leg, checkOut: s.checkOut, ...(s.leg === null ? { fixedIn: s.fixedIn } : {}) }));
  const plan = cities.map((c) => ({ city: c.city, windows: [] as StayWindow[] }));
  const cache = new Map<string, any[]>();
  const failed = new Set<string>();
  const slots = limiter(parallel ? settings.limits.staysConcurrency : 1);
  let staysBegun = false;
  // In trip order: a stay whose dates come from a fare unit queues its hotel searches after the stay before it.
  const queued = cities.map(() => deferred());
  const searchCity = async (c: typeof cities[number], ci: number) => {
    try {
      if (!parallel) await Promise.all([allLegs, rechecked]);
      else if (c.leg !== null) {
        await legDone[c.leg];
        await shown[c.leg].promise; // its fare unit's first flights are out before its hotels start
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
      if (p.stopped()) return;
      begin();
      try { cache.set(`${c.city}|${w.key}`, await sources.stays.search(cb, w, pctx)); }
      catch (e: any) { p.fail(); noteFailure(sources.stays.name, e, now()); failed.add(`${c.city}|${w.key}`); console.error(`[run ${runId}] stays ${c.city} ${w.key} failed: ${e?.message || e}`); }
    }));
    queued[ci].resolve();
    await Promise.all(searched);
    mark(`city:${c.city}`, 1);
    const got = windows.filter((w) => cache.has(`${c.city}|${w.key}`));
    if (windows.length && !got.length) part(`city:${c.city}`, 'failed', { note: `${sources.stays.name} didn't respond.` });
    else part(`city:${c.city}`, 'done', { looked: got.reduce((n, w) => n + cache.get(`${c.city}|${w.key}`)!.length, 0) });
  };
  const cityDone = cities.map((c, i) => searchCity(c, i));
  await Promise.all([allLegs, rechecked, fareChecked, arranging, ...cityDone]);
  const lost = plan.filter((x) => x.windows.length && x.windows.every((w) => failed.has(`${x.city}|${w.key}`)));
  if (lost.length) {
    const names = lost.map((x) => data.places.cities[x.city]?.name || x.city).join(' and ');
    throw new Error(`Hotels in ${names} didn't load from ${sources.stays.name}. Please try again in a minute.`);
  }

  // 3. Compose (code, no LLM): today's per-part checks, Lowest price from the beam over the stays.
  const t = now();
  const result: any = composePlans(units, {
    brief, config, airports: data.airports, places: data.places, now: pctx.now, dates,
    legs: legs.map((l: any, i: number) => ({ ...l, raws: legRaws[i] })),
    cityStays: (city: string, w: StayWindow) => cache.get(`${city}|${w.key}`) || [],
    maxWindows: perStay,
  });
  console.log(`[run ${runId}] ${stayDropsLine(result.stay_drops)} cities=${cities.length} plans=${result.plans.length}`); // STAY-1
  console.log(pipelineLogLine(runId, units, plan.reduce((n, x) => n + x.windows.length, 0), result, trip));
  // Today's result shape: the facts the old path adds after the curation, in its order.
  (result.cities || []).forEach((c: any, i: number) => { c.hotels = varietyHotels(c.stays, { plans: result.plans, cityIndex: i }); });
  if (!result.plans.length && failed.size) result.search_failed = { what: 'stays', source: sources.stays.name };
  const fbLegs = legFallback.filter(Boolean) as CabinFallbackFact[];
  if (fbLegs.length) result.cabin_fallback = { asked_cabin: fbLegs[0].asked_cabin, found: fbLegs.reduce((n, f) => n + f.found, 0), fallback: 'economy', fallback_found: fbLegs.reduce((n, f) => n + f.fallback_found, 0), legs: fbLegs };
  (result.legs || []).forEach((l: any) => { l.flight_choices = flightChoices(l.flights); });
  for (const pt of result.parts) {
    if (pt.type === 'leg') {
      const fb = fbLegs.find((f) => f.leg && f.leg.from === pt.from && f.leg.to === pt.to);
      await log({ step: 'flight_leg', status: 'done', ms: 0, source: sources.flights.name, looked: pt.looked, passed: pt.passed, calls: sources.sample || (pt.key && reusedPart(legRaws[legs.findIndex((l: any) => l.key === pt.key)])) ? 0 : fb ? 2 : 1, details: { from: pt.from, to: pt.to, date: pt.date, ...(fb ? { cabin_fallback: fb } : {}) } });
      part(`leg:${pt.key}`, 'done', { looked: pt.looked, passed: pt.passed });
    } else {
      const wins = plan.find((x) => x.city === pt.city)!.windows;
      const cityFailed = wins.filter((w) => failed.has(`${pt.city}|${w.key}`)).map((w) => w.key);
      await log({ step: 'stays_city', status: 'done', ms: 0, source: sources.stays.name, looked: pt.looked, passed: pt.passed, details: { city: pt.city, windows: wins.map((w) => w.key), failed: cityFailed } });
      part(`city:${pt.city}`, 'done', { looked: pt.looked, passed: pt.passed, ...(cityFailed.length ? { note: `${sources.stays.name} didn't respond for ${cityFailed.length} check-in date${cityFailed.length === 1 ? '' : 's'}.` } : {}) });
    }
  }
  const tl = { ...timeline, plans: [t - started, now() - started] as [number, number] };
  console.log(`[run ${runId}] 2-city timeline (${parallel ? `parallel, ${settings.limits.staysConcurrency} hotel searches at once` : 'one at a time'}): ${Object.entries(tl).map(([k, [a, b]]) => `${k} ${a}→${b}`).join(', ')} ms`);
  await log({ step: 'plans', status: 'done', ms: now() - t, passed: result.plans.length, details: { timeline: tl, parallel } });
  say({ type: 'step', step: 'flights', status: 'done', looked: result.counts.flights.looked, passed: result.counts.flights.passed });
  say({ type: 'step', step: 'stays', status: 'done', looked: result.counts.stays.looked, passed: result.counts.stays.passed });
  say({ type: 'step', step: 'plans', status: 'done', passed: result.plans.length });
  // NOAIR per stop (trip model P5): no plan and a flight with no usable offer → ask about the other airports of that stop
  // (the first such flight in trip order; a stop is asked about once at a time), as NOAIR-3/4 does for one place.
  if (!result.plans.length && p.budget && p.fetch) {
    const dry = (result.legs || []).find((l: any) => !(l.flights || []).some(usableOffer));
    const stopKeys = chain.stays.map((s: any) => s.city);
    const at = dry ? (stopKeys.includes(dry.to) ? dry.to : dry.from) : null;
    if (at && stopKeys.length > 1) {
      const view: any = { plans: [], flights: dry.flights || [], ...(result.search_failed ? { search_failed: result.search_failed } : {}) };
      const asked = brief.airport_for === at ? brief : { ...brief, airport_for: at, no_flights: undefined, airport_options: undefined, airport_offer: undefined };
      await settleNoFlights(view, asked, { runId, trouble: legTrouble, flightSource: sources.flights.name, liveSource: sources.flights.name, nearby: (sources as any).nearby || null, budget: p.budget, fetch: p.fetch, now: now(), data, settings: p.settings });
      if (view.no_flights) result.no_flights = { ...view.no_flights, for: at };
      else if (view.search_failed && view.search_failed.options) result.search_failed = { ...view.search_failed, for: at };
    }
  }
  return result;
}
