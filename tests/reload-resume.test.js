// Found in the backlog-1 live check: a reload while a search ran restored the trip-check draft and
// searched again (a second paid search). Now the run's id goes with the tab's draft as soon as the server
// names it, and a reload picks that run up by id (GET /api/runs/<id>, then its trip: the resume path a
// dropped stream uses). Before the run is named, a reload searches nothing; a new search waits for a
// typed yes. Fake streams and a stub backend: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { remoteBackend } from '../src/ui/backend-remote.js';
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

const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '33333333-2222-4333-8444-555555555555';
const TRIP = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.';
const PLAN = (ready = true) => ({ parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready }], proposal: null, tools: ['plan_trip'], heard: 'trip' });

/** The local backend with a search that waits (the test names the run and ends it), a resume, and the model's plan_trip. */
function backend() {
  const b = localBackend(DATA, {});
  b.sample = false;
  const searches = [];
  const resumes = [];
  b.search = (brief, opts, onProgress) => new Promise((resolve, reject) => { searches.push({ brief, opts, onProgress, resolve, reject }); });
  b.resume = (id) => new Promise((resolve, reject) => { resumes.push({ id, resolve, reject }); });
  b.ask = async (body) => ({ ok: true, body: PLAN(true) }); // every message: plan the trip, ready to search
  return { b, searches, resumes };
}

function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  for (const [k, v] of Object.entries(o.session || {})) sessionStorage.setItem(k, v);
  const be = o.backend || backend();
  const { S } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, o.hash || '#/', {});
  return { dom, S, ...be };
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const state = () => document.getElementById('op').dataset.state;
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => t.textContent.replace(/\s+/g, ' ').trim());
const tab = () => Object.fromEntries([...Array(sessionStorage.length).keys()].map((i) => [sessionStorage.key(i), sessionStorage.getItem(sessionStorage.key(i))]));

test('A reload during a search picks the run up by its id: no second search; the plans land as they would have', async () => {
  const first = start();
  let session;
  try {
    send(TRIP);
    await until(() => first.searches.length === 1, 'the search');
    const c = first.searches[0];
    c.onProgress({ step: 'flights', status: 'running' });
    assert.equal(JSON.parse(sessionStorage.getItem('itinera.op.draft')).run, '', 'the search runs; its run is not named yet');
    c.opts.onRun(RUN); // the stream's {type:"run"}
    const d = JSON.parse(sessionStorage.getItem('itinera.op.draft'));
    assert.equal(d.searching, true);
    assert.equal(d.run, RUN, 'the run id goes with the draft at once');
    session = tab();
  } finally { first.dom.restore(); }
  // The reload.
  const again = start({ session });
  try {
    await until(() => again.resumes.length === 1, 'the run picked up by id');
    assert.equal(again.resumes[0].id, RUN);
    assert.equal(again.searches.length, 0, 'no second search');
    assert.equal(state(), 'searching');
    assert.ok(document.getElementById('stop'), 'Stop is there as for any search');
    const { result } = runSample(LISBON_TEXT, LISBON_DATES);
    again.resumes[0].resolve({ result, sample: false, now: NOW, runId: RUN, resumed: true });
    await until(() => state() === 'results', 'the plans');
    assert.equal(location.hash, `#/trip/${RUN}`);
    assert.equal(sessionStorage.getItem('itinera.op.draft'), null, 'the draft is done');
    assert.match(turns().at(-1), /Pick your flights first/);
  } finally { again.dom.restore(); }
});

test('A run picked up after a reload that failed or was lost says so, and nothing searches until they say so', async () => {
  const session = { 'itinera.op.draft': JSON.stringify({ text: TRIP, readText: TRIP, brief: runSample(LISBON_TEXT, LISBON_DATES).brief, answered: [], aiDone: [], asked: [], answers: [], ready: true, offered: '', searching: true, run: RUN }) };
  const { dom, searches, resumes } = start({ session });
  try {
    await until(() => resumes.length === 1, 'the resume');
    resumes[0].reject(new Error('The search was lost. Please search again.'));
    await until(() => state() === 'asking', 'back to the trip');
    assert.match(turns().at(-1), /The search was lost/);
    assert.equal(searches.length, 0);
    assert.equal(JSON.parse(sessionStorage.getItem('itinera.op.draft')).searching, undefined, 'no search runs now');
  } finally { dom.restore(); }
});

test('A reload before the server named the run searches nothing; the typed yes ("find plans") searches once', async () => {
  const first = start();
  let session;
  try {
    send(TRIP);
    await until(() => first.searches.length === 1, 'the search');
    session = tab(); // no {type:"run"} yet
  } finally { first.dom.restore(); }
  const again = start({ session });
  try {
    await tick(30);
    assert.equal(again.searches.length, 0, 'no search on the reload');
    assert.equal(again.resumes.length, 0);
    assert.equal(state(), 'asking');
    assert.match(turns().at(-1), /The reload stopped your search before it began\. Nothing was charged\. Find plans when you are ready\./);
    send('find plans');
    await until(() => again.searches.length === 1, 'the yes searches');
    await tick(20);
    assert.equal(again.searches.length, 1, 'once');
  } finally { again.dom.restore(); }
});

test('After Stop, a reload doesn\'t search again either', async () => {
  const first = start();
  let session;
  try {
    send(TRIP);
    await until(() => first.searches.length === 1, 'the search');
    first.searches[0].opts.onRun(RUN);
    document.getElementById('stop').click();
    const d = JSON.parse(sessionStorage.getItem('itinera.op.draft'));
    assert.equal(d.searching, undefined);
    assert.equal(d.ready, false);
    session = tab();
  } finally { first.dom.restore(); }
  const again = start({ session });
  try {
    await tick(30);
    assert.equal(again.searches.length + again.resumes.length, 0, 'nothing searched or picked up');
  } finally { again.dom.restore(); }
});

// ---- The remote backend: the run's id as soon as it is named; resume by id ---------------------------

const line = (e) => new TextEncoder().encode(JSON.stringify(e) + '\n');
function withFetch(handler, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), method: (init && init.method) || 'GET' }); return handler(String(url), init, calls); };
  return fn(calls).finally(() => { globalThis.fetch = real; });
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
const FAST = { stallMs: 30, pollMs: 1, resumeMs: 300 };

test('Remote backend: onRun hears the run id from the stream before any progress; resume(id) reads the run and its trip, never POST /api/search', async () => {
  const events = [{ type: 'run', run_id: 'r9' }, { type: 'step', step: 'flights', status: 'running' }, { type: 'result', run_id: 'r9', result: { plans: [] }, now: 1 }];
  let i = 0;
  const body = { getReader: () => ({ read: async () => (i < events.length ? { value: line(events[i++]), done: false } : { done: true }), cancel: async () => {} }) };
  const heard = [];
  await withFetch((url) => (url === '/api/search' ? { ok: true, status: 200, body } : json({})), async () => {
    const order = [];
    await remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, { onRun: (id) => { heard.push(id); order.push('run'); } }, () => order.push('step'));
    assert.deepEqual(heard, ['r9']);
    assert.deepEqual(order, ['run', 'step']);
  });
  const trip = { id: 'r9', status: 'done', checked_at: '2026-11-21T10:00:00.000Z', sample: false, brief: {}, result: { plans: [{ key: 'p1' }] } };
  let polls = 0;
  await withFetch((url) => (url === '/api/runs/r9' ? json(polls++ < 2 ? { status: 'running' } : { status: 'done' }) : url === '/api/runs/r9/trip' ? json(trip) : json({}, 404)), async (calls) => {
    const res = await remoteBackend({ sample: false, data: {}, timing: FAST }).resume('r9');
    assert.equal(res.runId, 'r9');
    assert.deepEqual(res.result.plans, [{ key: 'p1' }]);
    assert.equal(calls.filter((c) => c.url === '/api/search').length, 0, 'no search');
    assert.equal(calls.filter((c) => c.url === '/api/runs/r9').length, 3);
  });
});
