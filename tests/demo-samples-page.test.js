// DEMO-2 on the one path (after trip model P4 removed the old paths): the stored guest samples open and draw on the
// page as the server serves them (GET /api/runs/<id>/trip from the seeded store), and the "Somewhere warm" ideas open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers } from './helpers.js';
import { MemoryStore } from '../lib/store/memory.ts';
import { ensureSamples, SAMPLE_IDS, SAMPLE_TRIP, sampleHome } from '../lib/samples.ts';
import { readTrip } from '../lib/trip.ts';

const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const DATA = { config, places, airports, offers, demo: { guest: true, ...sampleHome() } };

test('DEMO-2: each stored sample run opens from its link and draws its plans (Lisbon + Porto), with no search', async () => {
  const store = new MemoryStore();
  await ensureSamples(store);
  assert.ok(SAMPLE_IDS.has(SAMPLE_TRIP));
  for (const id of SAMPLE_IDS) {
    const served = await readTrip(store, id, { places });
    assert.equal(served.status, 200, id);
    const body = JSON.parse(JSON.stringify(served.body)); // as the wire carries it
    const dom = installFakeDom(PAGE);
    askReset();
    localStorage.setItem('itinera.theme', 'classic');
    let searches = 0;
    const b = { ...localBackend(DATA), sample: false, search: async () => { searches += 1; return { ok: false }; },
      loadRun: async (rid) => (rid === id ? { ok: true, run: { ...body, result: Object.assign(body.result, body.result.stays_by_window ? { staysFor: (f) => body.result.stays_by_window[f.stay_window.key] || [] } : {}) } } : { ok: false, reason: 'missing' }) };
    try {
      const { S } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${id}`);
      await until(() => S.result && document.querySelector('#mixWrap'), `sample ${id} on the page`);
      await tick(20);
      const text = document.getElementById('app').textContent;
      assert.ok(S.result.plans.length >= 1, 'plans');
      assert.match(text, /Lisbon/);
      assert.match(text, /Porto/);
      assert.doesNotMatch(text, /undefined|NaN|\[object Object\]/);
      assert.equal(searches, 0, 'opening a sample never searches');
    } finally { dom.restore(); }
  }
});

test('DEMO-2: the sample "Somewhere warm" ideas open on a guest\'s page', async () => {
  const dom = installFakeDom(PAGE);
  askReset();
  try {
    onePageTestStart({ data: DATA, backend: { ...localBackend(DATA), sample: false } }, '#/');
    await until(() => document.getElementById('dsSample'), 'the sample ideas link');
    document.getElementById('dsSample').click();
    const names = DATA.demo.ideas.cards.map((c) => c.name);
    await until(() => names.every((n) => document.getElementById('app').textContent.includes(n)), 'the idea cards');
    assert.doesNotMatch(document.getElementById('app').textContent, /undefined|NaN|\[object Object\]/);
  } finally { dom.restore(); }
});
