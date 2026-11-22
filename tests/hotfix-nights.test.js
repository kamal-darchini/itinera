// Hotfix (Kamal, live on rev 00162, 2026-11-22), the page side: a search the server refuses (400) is said
// plainly ("The search didn't run", with its real reason, never "didn't read clearly"), and afterwards a trip
// change never starts a search by itself: the next search waits for the traveler's go-ahead in the chat.
// The page runs in tests/fake-dom.js with the local backend; ask() is a scripted stub; the first search the
// page runs is refused with the server's own 400 message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><form class="signout"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}: ${JSON.stringify(typeof document !== 'undefined' && document.getElementById('askLog') ? [...document.querySelectorAll('#askLog .askturn')].map((t) => t.textContent) : [])}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const state = () => document.getElementById('op').dataset.state;

test('Hotfix · a refused search says it did not run and why; a later trip change does not search by itself; the go-ahead searches once', async () => {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  const search = b.search.bind(b);
  const searches = [];
  b.search = (brief, opts, onProgress) => {
    searches.push(JSON.parse(JSON.stringify(brief)));
    // The first search is refused as the server refused it live (POST /api/search 400).
    if (searches.length === 1) return Promise.reject(new Error("This trip can't be searched: nights per city missing."));
    return search(brief, opts, onProgress);
  };
  const PROP = '44444444-5555-4666-8777-888888888888';
  const script = [
    { text: 'Lisbon 5 nights and Porto 3, ending Mar 11. Search again with that?', proposal: { id: PROP, chips: ['7 → 8 nights', 'Nights in Lisbon and Porto: 4 + 3 → 5 + 3'] } },
    { text: 'Searching again.', actions: [{ type: 'search', what: '7 → 8 nights; Nights in Lisbon and Porto: 4 + 3 → 5 + 3', ops: [{ field: 'dates', value: { start: '2027-03-03', end: '2027-03-11' } }, { field: 'city_nights', value: [5, 3] }], proposal_id: PROP }] },
    { text: 'Lisbon 5 nights and Porto 2, 7 nights in all. Search again with those nights?', source: 'trip', actions: [{ type: 'brief', what: 'Nights in Lisbon and Porto: 5 + 3 → 5 + 2', ops: [{ field: 'dates', value: { start: '2027-03-03', end: '2027-03-10' } }, { field: 'city_nights', value: [5, 2] }] }] },
    { text: 'Finding the plans.', actions: [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }] },
  ];
  const asks = [];
  b.ask = async (body) => {
    asks.push(body);
    const s = script[Math.min(asks.length - 1, script.length - 1)];
    return { ok: true, body: { parts: [{ text: s.text, source: s.source || 'our_data' }], cites: [], actions: s.actions || [], proposal: s.proposal || null, tools: [], heard: 'change' } };
  };
  const { brief, result } = twoCity();
  try {
    onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, sample: true, checkedAt: new Date(NOW).toISOString() });
    assert.equal(state(), 'results');
    send('move my stay in Lisbon one day longer');
    await until(() => asks.length === 1 && /Search again/.test(turns().at(-1)), 'the proposal');
    assert.equal(searches.length, 0, 'no search before the yes');
    send('yes');
    await until(() => searches.length === 1 && /didn't run/.test(turns().at(-1) || ''), 'the refused search, said');
    const line = turns().at(-1);
    assert.match(line, /^The search didn't run\. The nights in each city aren't set\./, line);
    assert.doesNotMatch(turns().join(' | '), /didn't read clearly/);
    // Step 3: a trip change after the refused search applies, and searches nothing by itself.
    send('lisbon 5 nights, porto 2 nights');
    await until(() => asks.length === 3, 'the change');
    await tick(30);
    assert.equal(searches.length, 1, 'no search without the typed yes');
    // Their go-ahead: one search.
    send('yes');
    await until(() => searches.length === 2, 'the search after the go-ahead');
    assert.deepEqual(searches[1].cities.map((c) => c.nights), [5, 2]);
    assert.equal(searches[1].dates.nights, 7);
    await until(() => state() === 'results', 'results');
  } finally { dom.restore(); }
});
