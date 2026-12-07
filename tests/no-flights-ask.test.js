// Live bug (Kamal, rev 00260, Zaragoza): no flights to the place's own airport, the server offered two big airports
// near it, its cached-fare check found 0 fares for both, and the page showed "no plan" without asking. The check only
// orders the airports, never hides them, and the page asks from the server's own options (its copy of a learned place
// may not hold them). Drawn in tests/fake-dom.js on sample data: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer>';
const RUN = '11111111-2222-4333-8444-555555555555';
const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };
// The server's options for Lisbon (the page's places know none for it, as a stale learned copy), both with 0 cached fares.
const OPTS = [
  { airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.2481, lng: -8.6814, minutes: 180, mode: 'train', fares: 0 },
  { airport: 'FAO', city: 'Faro', country: 'PT', tz: 'Europe/Lisbon', lat: 37.0144, lng: -7.9659, minutes: 165, mode: 'car', fares: 0 },
];

test('no flights to the trip\'s airport, both other airports checked at 0 fares: the chat still asks, and Yes searches the first', async () => {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const searches = [];
  b.search = (brief, opts, onProgress) => new Promise((resolve, reject) => { searches.push({ brief, opts, onProgress, resolve, reject }); });
  b.ask = async (body) => (body.screen === 'home' && !body.brief && !body.run_id ? { ok: true, body: PLAN } : { ok: true, body: { parts: [{ text: 'Noted.', source: 'our_data' }], cites: [], actions: [], proposal: null, tools: [] } });
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  try {
    assert.equal((places.cities.lisbon.alt_airports || []).length, 0, 'the page knows no other airport for Lisbon');
    const box = document.getElementById('askIn');
    box.value = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.';
    const e = new Event('keydown', { bubbles: true }); e.key = 'Enter'; e.target = box; box.dispatchEvent(e);
    await until(() => searches.length === 1, 'the search');
    const made = runSample(LISBON_TEXT, LISBON_DATES);
    const result = { ...made.result, plans: [], flights: [], closest: false, relaxations: [], no_flights: { place: 'Lisbon', tried: [{ airport: 'LIS', city: 'Lisbon' }], options: OPTS, checked: true } };
    searches[0].resolve({ result, sample: true, now: NOW, runId: RUN });
    await until(() => /found none/.test(document.getElementById('askLog').textContent), 'the airport question');
    const log = document.getElementById('askLog').textContent;
    // ASK-1: every airport left, the AI's order, each with its ride; one tap each.
    assert.match(log, /Airports nearby, best first: Porto \(OPO\)/);
    assert.match(log, /Which should I search\?/);
    const yesBtn = () => [...document.querySelectorAll('#askLog button, #askLog [role="radio"], #askLog label')].find((x) => /^Porto \(OPO\)/.test(x.textContent.trim()));
    try { await until(() => yesBtn(), 'a Yes button', 1500); } catch (e) { console.log(document.getElementById('askLog').innerHTML.slice(-1500)); throw e; }
    const yes = yesBtn();
    yes.click();
    await until(() => searches.length === 2, 'the search to Porto');
    assert.equal(searches[1].brief.gateway.airport, 'OPO', 'flights to Porto');
    assert.equal(searches[1].brief.destination.value, 'lisbon', 'hotels stay in Lisbon');
  } finally { dom.restore(); }
});
