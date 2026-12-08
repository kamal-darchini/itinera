// STUCK-2 (Kamal, live on 00264): a stuck question (a failed flight search, no flights) is one thing with one lifecycle.
// Answered by any path (typed words that lead to a proposal or a search, a popup tap, Close, Try again), or any new
// search of the trip: the page's notice and its buttons go and the popup closes; the chat keeps the history. Drawn in
// tests/fake-dom.js with the local backend (sample data, no network) and a scripted chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, opAskHooks } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><footer class="foot opfoot"></footer><div class="srlive" id="announce" aria-live="polite"></div>';
let runs = 0;
const nextRun = () => `11111111-2222-4333-8444-${String(++runs).padStart(12, '0')}`; // a popup is asked once per run
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const SF = { what: 'flights', source: 'Ignav', reason: 'timeout', airport: { airport: 'LIS', city: 'Lisbon' }, options: [{ airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.2481, lng: -8.6814, minutes: 180, mode: 'train' }], ask: { line: 'The Lisbon search timed out. Search Porto instead?', ask_as: 'popup' } };
const SEARCH_PORTO = { type: 'search', ops: [{ field: 'flight_airport', value: { airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.2481, lng: -8.6814, minutes: 180, mode: 'train', for: 'lisbon' } }], what: 'Flights to Porto' };

/** The trip searched once: the search fails (the AI asked as a popup); later searches never end unless `then` says. */
async function failedTrip(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const s = runSample(LISBON_TEXT, LISBON_DATES);
  const searches = [];
  b.search = (brief) => {
    searches.push(JSON.parse(JSON.stringify(brief)));
    if (searches.length === 1) return Promise.resolve({ runId: nextRun(), result: { ...s.result, plans: [], search_failed: SF }, sample: true, now: NOW });
    return o.then ? o.then() : new Promise(() => {});
  };
  const asks = [];
  b.ask = async (body) => { asks.push(body); return { ok: true, body: { parts: [{ text: 'Done.', source: 'trip' }], cites: [], actions: [], proposal: null, tools: [], ...(o.script ? o.script(asks.length - 1) : {}) } }; };
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', { brief: s.brief, now: NOW, text: LISBON_TEXT, sample: true });
  OP.ready = true;
  opAskHooks().searchWith([], 'Find plans', false);
  await until(() => document.querySelector('#sec-plans [data-opretry]') && document.getElementById('aqDlg'), 'the failed search: notice, buttons and popup');
  return { dom, S, OP, searches, asks, sample: s };
}
const stuckGone = (what) => {
  assert.equal(document.querySelector('[data-opretry]'), null, `${what}: no Try again on the page`);
  assert.equal(document.querySelector('[data-opalt]'), null, `${what}: no other-airport button on the page`);
  assert.equal(document.querySelector('[data-stuck]'), null, `${what}: no stuck notice on the page`);
  assert.equal(document.getElementById('aqDlg'), null, `${what}: the popup is closed`);
};
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => t.textContent);
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}

test('STUCK-2: typed words that lead to a proposal take the notice, its buttons and the popup away; the yes searches and nothing comes back', async () => {
  const x = await failedTrip({ script: (i) => (i === 0
    ? { parts: [{ text: 'Search again with flights to Porto?', source: 'trip' }], proposal: { id: 'p1', chips: ['Flights to Porto'], yes: 'Yes, search Porto' } }
    : { parts: [{ text: 'Searching Porto.', source: 'trip' }], actions: [SEARCH_PORTO] }) });
  try {
    send('try Porto');
    await until(() => x.asks.length === 1 && !document.querySelector('[data-opretry]'), 'the proposal');
    stuckGone('after the proposal');
    assert.match(document.getElementById('sec-plans').textContent, /We couldn't finish this search\s*What to try next is in the chat\./);
    assert.ok(turns().some((t) => /Search again with flights to Porto\?/.test(t)), 'the chat keeps the history');
    send('yes');
    await until(() => x.searches.length === 2, 'the Porto search starts');
    assert.equal(x.S.searchState, 'running');
    stuckGone('while Porto is searched');
    assert.equal(document.getElementById('sec-plans'), null, 'only the progress while it runs');
  } finally { x.dom.restore(); }
});

test('STUCK-2: typed words that search at once take it all away too', async () => {
  const x = await failedTrip({ script: () => ({ parts: [{ text: 'Searching Porto.', source: 'trip' }], actions: [SEARCH_PORTO] }) });
  try {
    send('search Porto instead');
    await until(() => x.searches.length === 2, 'the Porto search starts');
    stuckGone('typed answer, search started');
  } finally { x.dom.restore(); }
});

test('STUCK-2: a popup tap (the other airport) searches it and the page\'s notice is gone; Close alone takes it away too', async () => {
  const x = await failedTrip();
  try {
    const alt = [...document.querySelectorAll('#aqDlg [data-aqopt]')].find((b) => /Porto/.test(b.textContent));
    assert.ok(alt, 'the popup offers Porto');
    alt.click();
    await until(() => x.searches.length === 2, 'the Porto search starts');
    assert.equal(x.searches[1].gateway && x.searches[1].gateway.airport, 'OPO');
    stuckGone('popup tap');
  } finally { x.dom.restore(); }
  const y = await failedTrip();
  try {
    document.querySelector('#aqDlg [data-aq="close"]').click();
    stuckGone('popup Close');
    assert.match(document.getElementById('sec-plans').textContent, /What to try next is in the chat\./);
    assert.equal(y.searches.length, 1, 'Close searches nothing');
  } finally { y.dom.restore(); }
});

test('STUCK-2: Try again on the page: gone (popup too) while it searches; the plans that land carry no stale notice', async () => {
  let land = null;
  const x = await failedTrip({ then: () => new Promise((r) => { land = r; }) });
  try {
    document.querySelector('#sec-plans [data-opretry]').click();
    await until(() => x.searches.length === 2, 'searched once more');
    stuckGone('Try again, searching');
    land({ runId: '22222222-2222-4333-8444-555555555555', result: { ...x.sample.result, search_failed: SF }, sample: true, now: NOW });
    await until(() => x.S.result && x.S.searchState === 'idle' && document.getElementById('sec-plans'), 'the plans land');
    assert.ok(x.S.result.plans.length > 0);
    stuckGone('plans landed');
    assert.doesNotMatch(document.getElementById('sec-plans').textContent, /couldn't finish/);
  } finally { x.dom.restore(); }
});
