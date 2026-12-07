// Local backend (Phase 0 prototype): everything runs in the page on sample
// data. No network, no cost. Same interface as backend-remote.js.

import { parseTrip, sampleRouteFor, isMultiCity, multiCityDates } from '../intake/parse.js';
import { searchSample, searchSampleOneWay, sampleCityStays } from '../search/sample-adapter.js';
import { runCuration, configWithRelaxations, previewFlights } from '../curation/engine.js';
import { runMultiCuration, multiLegs, cityBrief, previewLeg } from '../trip/compose.js';
import { firstFlights } from '../curation/rank.js';
import { normalizeFlight } from '../curation/normalize.js';
import { currentSplit, validSplit, sameSplit, shiftPlan, cityTwoWindows, rebuildSplit } from '../curation/split.js';
import { searchNote } from '../curation/present.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export function localBackend(data, opts = {}) {
  const multiCity = Boolean(opts.multiCity); // Loop 8: off unless switched on (R59)
  // Polish 3: "?fail=provider|timeout|cap" on the prototype fails the first search once, to check the failure screens.
  let failOnce = opts.fail || '';
  // Polish 3: "?latelayout=1" sends a stay-led layout 1.5 s after the plans, like the live AI layout event.
  const lateLayout = Boolean(opts.lateLayout);
  // Share link: searches kept in this tab, by run id (keepRun below).
  const runs = new Map();
  const newRunId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
  const later = (result, o) => {
    if (!lateLayout || !o.onLayout) return;
    const layout = { plans_page: ['lead', 'notes', 'compare_table', 'how_we_picked'], compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'bags', 'prices'],
      plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'], emphasis: ['walk'], why_lines: {}, alternatives: [], caveat_lines: {} };
    setTimeout(() => o.onLayout({ layout, result: { ...result, layout } }), 1500);
  };
  return {
    sample: true,
    // Roadmap #10: runs live in this tab (no store), so Your trips keeps its list next to them (sessionStorage).
    runsInTab: true,

    async read(text, today) {
      return { brief: parseTrip(text, data.places, today, { multiCity }), note: '' };
    },

    canSearch(brief) {
      // Loop 8: a 2-city trip searches the sample one-way flights and city stays.
      if (isMultiCity(brief)) return multiCity ? { ok: true } : { ok: false, why: 'Two-city search is coming next', note: "We read both cities. Searching a two-city trip comes in the next build." };
      if (sampleRouteFor(brief, data.places)) return { ok: true };
      return {
        ok: false,
        why: 'No sample data for this route',
        note: 'Phase 0 has sample flights and stays only for Seattle → Lisbon, Denver → Mexico City and Boston → Osaka. Tap the route chip to pick one.',
      };
    },

    async search(brief, opts, onProgress) {
      if (failOnce) {
        const kind = failOnce;
        failOnce = '';
        onProgress({ step: 'flights', status: 'running' });
        await pause(600);
        if (kind === 'cap') return { blocked: true, reason: 'daily_search_cap', message: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." };
        if (kind === 'timeout') throw new Error('The search took longer than 240 s');
        if (isMultiCity(brief)) {
          // Like the live 2-city run: each leg searched, Lisbon's stays loaded, Porto's didn't.
          for (const [part, extra] of [['leg:out', { looked: 9 }], ['city:lisbon', { looked: 8 }], ['leg:between', { looked: 4 }], ['leg:home', { looked: 9 }]]) onProgress({ step: 'part', part, status: 'done', ...extra });
          onProgress({ step: 'part', part: 'city:porto', status: 'failed', note: "LiteAPI didn't respond." });
        } else {
          onProgress({ step: 'flights', status: 'done', looked: 12, passed: 5 });
          onProgress({ step: 'stays', status: 'failed', note: "LiteAPI didn't respond." });
        }
        throw new Error(isMultiCity(brief) ? "Hotels in Porto didn't load from LiteAPI. Please try again in a minute." : "Hotels in Lisbon didn't load from LiteAPI. Please try again in a minute.");
      }
      if (isMultiCity(brief) || brief.own_stays || brief.trip_end || brief.trip_start) return searchMulti(brief, opts, onProgress); // trip model P5: any chain
      const now = Date.now();
      const found = searchSample(brief, data.offers, data.airports, now);
      // Stays are searched per stay window (landing date → return departure, spec §4).
      const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config: opts.config, airports: data.airports, now });
      // Replay the steps with a short pause each so the progress table reads
      // like a search (design §4.3); instant with reduced motion.
      const wait = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450;
      const toggleDrop = result.dropped.find((d) => d.kind === 'stay' && d.check.startsWith('T_'));
      const steps = [
        // R22: the Flights or Stays row says briefly when a soft wish was set aside.
        ['flights', { looked: result.counts.flights.looked, passed: result.counts.flights.passed, note: searchNote(result, 'flight') }],
        ['stays', { looked: result.counts.stays.looked, passed: result.counts.stays.passed, note: searchNote(result, 'stay') || (toggleDrop ? `Set aside ${toggleDrop.count} stay${toggleDrop.count === 1 ? '' : 's'}: ${toggleDrop.label.replace(/^Stays: /, '').replace(/^./, (c) => c.toLowerCase())}.` : '') }],
        ['plans', { passed: result.plans.length }],
      ];
      // North-star #6, part 2: the flights that fit go out before the hotels, as the server sends them.
      const early = (() => { try { return firstFlights(previewFlights({ brief, config: opts.config, airports: data.airports, now, flights: found.flights }), brief, opts.config); } catch { return null; } })();
      for (const [step, info] of steps) {
        onProgress({ step, status: 'running' });
        await pause(wait);
        onProgress({ step, status: 'done', ...info });
        if (step === 'flights' && early && early.picks.length && opts.onFlights) opts.onFlights({ type: 'flights', part: 'trip', ...early });
      }
      await pause(wait);
      later(result, opts);
      return { result, sample: true, now, runId: keepRun(brief, opts, result, now, opts.version ? { version_of: opts.version.trip } : {}) };
    },

    /** STAR-1: the starred hotels, kept in this browser (the server keeps them per signed-in traveler). */
    async stars() {
      try { const v = JSON.parse(localStorage.getItem('itinera-stars') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
    },
    async saveStar(change) {
      let list = await this.stars();
      if (change && change.star && change.star.city && change.star.hotel_id) list = [{ ...change.star, at: Date.now() }, ...list.filter((x) => !(x.city === change.star.city && x.hotel_id === change.star.hotel_id))].slice(0, 100);
      else if (change && change.unstar) list = list.filter((x) => !(x.city === change.unstar.city && x.hotel_id === change.unstar.hotel_id));
      else return null;
      try { localStorage.setItem('itinera-stars', JSON.stringify(list)); } catch { /* this tab only */ }
      return list;
    },
    /** Compare plans (#97): the trip's versions, kept in this tab (the prototype has no store). */
    async loadVersions(trip) {
      try { const v = JSON.parse(sessionStorage.getItem(`itinera-versions-${trip}`) || 'null'); return v && Array.isArray(v.versions) ? { ok: true, versions: v.versions, chosen: v.chosen || null, at: v.at || 0 } : { ok: true, versions: [], chosen: null, at: 0 }; } catch { return { ok: true, versions: [], chosen: null, at: 0 }; }
    },
    async saveVersions(trip, body) {
      try { sessionStorage.setItem(`itinera-versions-${trip}`, JSON.stringify(body)); return { ok: true, status: 200 }; } catch { return { ok: false, status: 0 }; }
    },
    /** Sample data has no AI layout: nothing to arrange later. */
    async layoutLater() { return { ok: true, layout: null, result: null }; },

    /** Share link: reopen a search from this tab (no new search). Same answer shape as the remote backend. */
    async loadRun(id) {
      const run = runs.get(id) || readKept(id);
      if (!run) return { ok: false, reason: 'missing' };
      return { ok: true, run: { ...run, result: withStays(JSON.parse(run.json)) } };
    },

    /**
     * Roadmap #27: move a night between the two cities, on sample data (no call). The same steps
     * as POST /api/split: the hop on the new day (when flying between), each city's stays for the
     * new dates, the flights out and home kept from the run. Same answer shape as the remote backend.
     */
    async shiftSplit(runId, nights, keep) {
      const was = runs.get(runId) || readKept(runId);
      const base = was && was.shift_of ? runs.get(was.shift_of) || readKept(was.shift_of) : was;
      if (!base || !isMultiCity(base.brief)) return { ok: false, reason: 'missing', message: '' };
      if (!validSplit(nights, base.brief.dates.nights)) return { ok: false, reason: 'bad_split', message: '' };
      const baseResult = JSON.parse(base.json);
      if (sameSplit(nights, currentSplit(base.brief))) return { ok: true, run: { ...base, of_run: base.id, result: baseResult, calls: {}, same: true } };
      const now = Date.now();
      const plan = shiftPlan(base.brief, baseResult, nights, { maxWindows: 2, keepOut: keep && keep.f ? keep.f[0] : null });
      const brief = plan.brief;
      const hopRaws = plan.hop ? searchSampleOneWay(brief, plan.hop, data.offers, data.airports, now) : null;
      const config = configWithRelaxations(data.config, base.relaxations || []);
      const hopFlights = hopRaws ? hopRaws.map((r) => { try { return normalizeFlight(r, brief, config, data.airports); } catch { return null; } }).filter(Boolean) : null;
      const windows = [plan.windows1, cityTwoWindows(hopFlights, plan.dates, 2)];
      const result = rebuildSplit({
        brief, baseResult, config, airports: data.airports, places: data.places, now: Date.parse(base.checked_at) || now,
        dates: plan.dates, hopRaws, windows, maxWindows: 2,
        cityStays: (city, w) => sampleCityStays(cityBrief(brief, city, data.places), city, w, data.offers, now),
      });
      const id = keepRun(brief, { relaxations: base.relaxations }, result, now, { shift_of: base.id, split: nights });
      return { ok: true, run: { ...runs.get(id), of_run: base.id, result, calls: {} } };
    },
  };

  /**
   * The prototype has no server, so a finished search is kept in this tab
   * (memory, plus sessionStorage when the browser allows it, so a reload works).
   * Stored as JSON, like the server's run_results, so the reopen path is the same.
   */
  function keepRun(brief, opts, result, now, extra = {}) {
    const id = newRunId();
    const run = { id, status: 'done', checked_at: new Date(now).toISOString(), sample: true, relaxations: opts.relaxations || [], text: brief.text || '', brief, json: JSON.stringify(asJson(result)), ...extra };
    runs.set(id, run);
    try { sessionStorage.setItem(`itinera-run-${id}`, JSON.stringify(run)); } catch { /* storage off: memory only */ }
    return id;
  }

  function readKept(id) {
    try { const s = sessionStorage.getItem(`itinera-run-${id}`); return s ? JSON.parse(s) : null; } catch { return null; }
  }

  /** lib/orchestrator.ts serializeResult, in the page: stays per window instead of a function. */
  function asJson(result) {
    if (result.multi || !result.staysFor) return result;
    const byWin = {};
    for (const f of [...result.flights, ...(result.upgrade_flights || [])]) {
      const k = f.stay_window.key;
      if (!(k in byWin)) byWin[k] = result.staysFor(f);
    }
    const { staysFor, ...rest } = result;
    return { ...rest, stays_by_window: byWin };
  }

  function withStays(result) {
    if (result.stays_by_window) result.staysFor = (f) => result.stays_by_window[f.stay_window.key] || [];
    return result;
  }

  /** Loop 8 (R55): the 2-city sample search, replayed part by part like the live one (orchestrator part events). */
  async function searchMulti(brief, opts, onProgress) {
    const now = Date.now();
    const dates = multiCityDates(brief);
    const legs = multiLegs(brief, dates).map((l) => ({ ...l, raws: searchSampleOneWay(brief, l, data.offers, data.airports, now) }));
    const result = runMultiCuration({
      brief, config: opts.config, airports: data.airports, places: data.places, now, dates, legs,
      cityStays: (city, w) => sampleCityStays(cityBrief(brief, city, data.places), city, w, data.offers, now), maxWindows: 2,
    });
    const wait = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300;
    for (const p of result.parts) {
      const part = p.type === 'leg' ? `leg:${p.key}` : `city:${p.city}`;
      onProgress({ step: 'part', part, status: 'running' });
      await pause(wait);
      onProgress({ step: 'part', part, status: 'done', looked: p.looked, passed: p.passed });
      // North-star #6, part 2: each leg's first flights as it lands, as the server sends them.
      if (p.type === 'leg' && opts.onFlights) {
        const leg = legs.find((l) => l.key === p.key);
        try { const early = firstFlights(previewLeg({ brief, config: opts.config, airports: data.airports, now }, leg), brief, opts.config); if (early.picks.length) opts.onFlights({ type: 'flights', part, ...early }); } catch { /* the search goes on */ }
      }
    }
    onProgress({ step: 'plans', status: 'done', passed: result.plans.length });
    await pause(wait);
    later(result, opts);
    return { result, sample: true, now, runId: keepRun(brief, opts, result, now, opts.version ? { version_of: opts.version.trip } : {}) };
  }
}
