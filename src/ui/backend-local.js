// Local backend (Phase 0 prototype): everything runs in the page on sample
// data. No network, no cost. Same interface as backend-remote.js.

import { parseTrip, sampleRouteFor, isMultiCity } from '../intake/parse.js';
import { searchSample } from '../search/sample-adapter.js';
import { runCuration } from '../curation/engine.js';
import { searchNote } from '../curation/present.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export function localBackend(data) {
  return {
    sample: true,

    async read(text, today) {
      return { brief: parseTrip(text, data.places, today), note: '' };
    },

    canSearch(brief) {
      // Loop 7a: two cities are read and asked about, but not searched yet.
      if (isMultiCity(brief)) return { ok: false, why: 'Two-city search is coming next', note: "We read both cities. Searching a two-city trip comes in the next build." };
      if (sampleRouteFor(brief, data.places)) return { ok: true };
      return {
        ok: false,
        why: 'No sample data for this route',
        note: 'Phase 0 has sample flights and stays only for Seattle → Lisbon, Denver → Mexico City and Boston → Osaka. Tap the route chip to pick one.',
      };
    },

    async search(brief, opts, onProgress) {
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
        ['stays', { looked: result.counts.stays.looked, passed: result.counts.stays.passed, note: searchNote(result, 'stay') || (toggleDrop ? `Set aside ${toggleDrop.count} stay${toggleDrop.count === 1 ? '' : 's'}: ${toggleDrop.label.replace(/^Stays: /, '').toLowerCase()}.` : '') }],
        ['plans', { passed: result.plans.length }],
      ];
      for (const [step, info] of steps) {
        onProgress({ step, status: 'running' });
        await pause(wait);
        onProgress({ step, status: 'done', ...info });
      }
      await pause(wait);
      return { result, sample: true, now };
    },
  };
}
