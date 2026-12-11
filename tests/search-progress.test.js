// Approved backlog item 1 (north-star #6, part 2): search progress in the chat, the first results on the
// page as they land, the slow line in one voice; and Kamal's Home (the mark and Home: one fresh start in
// every state). The page is drawn in tests/fake-dom.js; the search is a stub the test drives event by
// event (as the server's stream sends them), on sample data: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { countControls } from '../src/ui/onepage.js';
import { searchChatLines, searchTimeHint } from '../src/curation/present.js';
import { runCuration, previewFlights } from '../src/curation/engine.js';
import { firstFlights } from '../src/curation/rank.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { readTrips } from '../src/ui/trips.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { multiSearchRows } from '../src/trip/present.js';

const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };

const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
const RUN2 = '22222222-2222-4333-8444-555555555555';
const TRIP = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.';
const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

/** The sample search for a brief, as the engine builds it, and its first flights as the server sends them. */
function sampleRun(brief, cfg = config) {
  const found = searchSample(brief, offers, airports, NOW);
  const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config: cfg, airports, now: NOW });
  const early = firstFlights(previewFlights({ brief, config: cfg, airports, now: NOW, flights: found.flights }), brief, cfg);
  return { result, early };
}

/**
 * The local backend (sample data, runs kept in the tab) with a search the test drives: each search
 * waits; `ctl()` gives its onProgress, its options and how to end it. ask(): the model's plan_trip for the
 * first words, then the script.
 */
function backend(script = () => ({ text: 'Noted.' }), o = {}) {
  const b = localBackend(DATA, { multiCity: Boolean(o.multiCity) });
  if (o.live) b.sample = false;
  const searches = [];
  b.search = (brief, opts, onProgress) => new Promise((resolve, reject) => { searches.push({ brief, opts, onProgress, resolve, reject }); });
  const asks = [];
  b.ask = async (body) => {
    if (body.screen === 'home' && !body.brief && !body.run_id) return { ok: true, body: PLAN };
    asks.push(body);
    const s = script(body) || { text: 'Noted.' };
    return { ok: true, body: { parts: [{ text: s.text || 'Noted.', source: s.source || 'our_data' }], cites: [], actions: s.actions || [], proposal: null, tools: [], ...(s.heard ? { heard: s.heard } : {}) } };
  };
  const kept = new Map();
  b.loadRun = async (id) => (kept.has(id) ? { ok: true, run: kept.get(id) } : { ok: false, reason: 'missing' });
  return { b, searches, asks, kept, ctl: () => searches[searches.length - 1] };
}

function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = o.width || 1280;
  if (o.reduce) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', o.theme || 'classic');
  for (const [k, v] of Object.entries(o.session || {})) sessionStorage.setItem(k, v);
  const be = o.backend || backend(o.script, o);
  const { S } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, o.state || {});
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
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const lastTurn = () => turns().at(-1) || '';
const progTurn = () => document.querySelector('#askLog [data-prog="live"]');
const lines = () => [...(progTurn() || { querySelectorAll: () => [] }).querySelectorAll('[data-stage]')].map((p) => ({ stage: p.getAttribute('data-stage'), text: p.textContent, live: p.classList.contains('asklive') }));
const line = (stage) => lines().find((l) => l.stage === stage) || null;
const fire = () => { for (const fn of window.listeners.hashchange || []) fn(); };
const click = (el) => { assert.ok(el, 'the control'); el.click(); };
const home = () => document.getElementById('opHome');
const mark = () => document.querySelector('header.site .mark');
const blankStart = (what) => {
  assert.equal(state(), 'empty', `${what}: the first page`);
  const box = document.getElementById('askIn');
  assert.equal(box.value, '', `${what}: the box is blank`);
  assert.equal(document.activeElement, box, `${what}: and focused`);
  const panel = document.getElementById('askPanel');
  assert.ok(panel.parentNode.id === 'opChatSlot' && panel.classList.contains('opcentered'), `${what}: centred, as on a first visit`);
  assert.ok(!document.getElementById('opHero').hidden, `${what}: the headline is back`);
  assert.equal(sessionStorage.getItem('itinera.op.draft'), null, `${what}: no draft to come back on a reload`);
  assert.equal(document.getElementById('sec-plans'), null, `${what}: no results`);
  assert.ok(document.getElementById('opProg').hidden, `${what}: no strip on the first page`);
  assert.ok(document.getElementById('opBook').hidden, `${what}: no Book`);
  assert.ok(document.getElementById('sec-summary').hidden, `${what}: no summary`);
};
/** A reload: a new page on the same tab's storage, at the same address. */
function reload(o = {}) {
  const session = Object.fromEntries([...Array(sessionStorage.length).keys()].map((i) => [sessionStorage.key(i), sessionStorage.getItem(sessionStorage.key(i))]));
  const hash = location.hash || '#/';
  return start(hash, { ...o, session });
}

// ---- The chat's lines: pure ----------------------------------------------------------------------

test('searchChatLines (1 city): one line per stage, from the events\' own counts; nothing for a stage with no event', () => {
  const w = { from: 'Seattle', to: 'Lisbon', anchor: 'Chiado' };
  const rows = (o) => [
    { key: 'flights', state: 'todo', looked: '', passed: '' }, { key: 'live_check', state: 'todo' }, { key: 'stays', state: 'todo', looked: '', passed: '' }, { key: 'plans', state: 'todo' },
  ].map((r) => ({ ...r, ...(o[r.key] || {}) }));
  assert.deepEqual(searchChatLines(rows({}), w), []);
  assert.deepEqual(searchChatLines(rows({ flights: { state: 'now' } }), w), [{ key: 'flights', live: true, text: 'Looking at flights from Seattle to Lisbon…' }]);
  assert.deepEqual(searchChatLines(rows({ flights: { state: 'now' }, live_check: { state: 'now' } }), w)[0].text, 'Checking live prices on the flights we found…');
  assert.deepEqual(searchChatLines(rows({ flights: { state: 'done', looked: 29, passed: 7 }, stays: { state: 'now' } }), w), [
    { key: 'flights', live: false, text: 'Found 29 flights; 7 fit your trip.' },
    { key: 'stays', live: true, text: 'Checking hotels near Chiado…' },
  ]);
  assert.equal(searchChatLines(rows({ flights: { state: 'done', looked: 29, passed: 0 } }), w)[0].text, 'Found 29 flights; none fits every check.');
  assert.equal(searchChatLines(rows({ flights: { state: 'done', looked: 1, passed: '' } }), w)[0].text, 'Found 1 flight.');
  assert.equal(searchChatLines(rows({ flights: { state: 'done', looked: 0 } }), w)[0].text, 'No flights came back for these dates.');
  assert.equal(searchChatLines(rows({ stays: { state: 'done', looked: 140, passed: 12 } }), w)[0].text, 'Found 140 places to stay near Chiado; 12 fit.');
  assert.deepEqual(searchChatLines(rows({ flights: { state: 'failed' }, stays: { state: 'failed' } }), w), [], 'a failure is the outcome\'s to say');
  for (const l of searchChatLines(rows({ flights: { state: 'done', looked: 29, passed: 7 }, stays: { state: 'done', looked: 140, passed: 12 } }), w)) assert.doesNotMatch(l.text, /%/, 'no percentages');
});

test('searchChatLines (2 cities): one line for the legs (the leg flying now, then the sum), one for both cities', () => {
  const w = { legs: { out: { from: 'Seattle', to: 'Lisbon' }, between: { from: 'Lisbon', to: 'Porto' }, home: { from: 'Porto', to: 'Seattle' } }, cities: { lisbon: { name: 'Lisbon', anchor: 'Baixa' }, porto: { name: 'Porto', anchor: 'Porto' } } };
  const rows = (o) => ['leg:out', 'city:lisbon', 'leg:between', 'city:porto', 'leg:home', 'plans'].map((key) => ({ key, state: 'todo', looked: '', passed: '', ...(o[key] || {}) }));
  assert.deepEqual(searchChatLines(rows({ 'leg:out': { state: 'done', looked: 9, passed: 4 }, 'leg:between': { state: 'now' } }), w), [{ key: 'flights', live: true, text: 'Looking at flights from Lisbon to Porto…' }]);
  // SPEED-1: the legs are searched side by side: the line says how many are working, never one route for several.
  assert.deepEqual(searchChatLines(rows({ 'leg:out': { state: 'now' }, 'leg:between': { state: 'now' }, 'leg:home': { state: 'now' } }), w), [{ key: 'flights', live: true, text: 'Looking at flights for all 3 legs…' }]);
  assert.deepEqual(searchChatLines(rows({ 'leg:out': { state: 'done', looked: 9, passed: 4 }, 'leg:between': { state: 'now' }, 'leg:home': { state: 'now' } }), w), [{ key: 'flights', live: true, text: 'Looking at flights for 2 more legs…' }]);
  const all = { 'leg:out': { state: 'done', looked: 9, passed: 4 }, 'leg:between': { state: 'done', looked: 4, passed: 2 }, 'leg:home': { state: 'done', looked: 9, passed: 5 } };
  assert.deepEqual(searchChatLines(rows({ ...all, 'city:lisbon': { state: 'now' } }), w), [
    { key: 'flights', live: false, text: 'Found 22 flights across 3 legs; 11 fit your trip.' },
    { key: 'stays', live: true, text: 'Checking hotels in Lisbon, near Baixa…' },
  ]);
  assert.equal(searchChatLines(rows({ ...all, 'city:lisbon': { state: 'now' }, 'city:porto': { state: 'now' } }), w)[1].text, 'Checking hotels in Lisbon and Porto…');
  // Stages overlap: Lisbon's hotels start once its flight is in, while the other legs are still searched.
  assert.deepEqual(searchChatLines(rows({ 'leg:out': { state: 'done', looked: 9, passed: 4 }, 'city:lisbon': { state: 'now' }, 'leg:between': { state: 'now' }, 'leg:home': { state: 'now' } }), w), [
    { key: 'flights', live: true, text: 'Looking at flights for 2 more legs…' },
    { key: 'stays', live: true, text: 'Checking hotels in Lisbon, near Baixa…' },
  ]);
  assert.equal(searchChatLines(rows({ ...all, 'city:lisbon': { state: 'done', looked: 8 }, 'city:porto': { state: 'now' } }), w)[1].text, 'Checking hotels in Porto…');
  assert.equal(searchChatLines(rows({ ...all, 'city:lisbon': { state: 'done', looked: 8, passed: 6 }, 'city:porto': { state: 'done', looked: 7, passed: 5 } }), w)[1].text, 'Found 15 places to stay in Lisbon and Porto; 11 fit.');
  // A hop by train is no leg.
  const ground = rows({ 'leg:out': { state: 'done', looked: 9, passed: 4 }, 'leg:between': { state: 'skip' }, 'leg:home': { state: 'done', looked: 9, passed: 5 } });
  assert.equal(searchChatLines(ground, w)[0].text, 'Found 18 flights across 2 legs; 9 fit your trip.');
});

test('2-city steps: one part works at a time, the same one the chat names (live: both cities spun while only Lisbon was searched)', () => {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legsDone = { 'leg:out': { status: 'done', looked: 36, passed: 8 }, 'leg:between': { status: 'done', looked: 70, passed: 11 }, 'leg:home': { status: 'done', looked: 21, passed: 0 } };
  const st = (p) => Object.fromEntries(multiSearchRows(b, places, dates, p, null).map((r) => [r.key, r.state]));
  // The hotels started (the generic step), Lisbon's own event in: Porto waits.
  let s = st({ ...legsDone, flights: { status: 'running' }, stays: { status: 'running' }, 'city:lisbon': { status: 'running' } });
  assert.equal(s['city:lisbon'], 'now');
  assert.equal(s['city:porto'], 'todo');
  // Before any city's own event: only the first one works.
  s = st({ ...legsDone, flights: { status: 'running' }, stays: { status: 'running' } });
  assert.deepEqual([s['city:lisbon'], s['city:porto']], ['now', 'todo']);
  // Lisbon done, Porto's own event in.
  s = st({ ...legsDone, stays: { status: 'running' }, 'city:lisbon': { status: 'done', looked: 120 }, 'city:porto': { status: 'running' } });
  assert.deepEqual([s['city:lisbon'], s['city:porto']], ['done', 'now']);
  // The legs: the first leg's own event running, the others wait.
  s = st({ flights: { status: 'running' }, 'leg:out': { status: 'running' } });
  assert.deepEqual([s['leg:out'], s['leg:between'], s['leg:home']], ['now', 'todo', 'todo']);
  const lines = searchChatLines(multiSearchRows(b, places, dates, { ...legsDone, stays: { status: 'running' }, 'city:lisbon': { status: 'running' } }, null), { legs: {}, cities: { lisbon: { name: 'Lisbon', anchor: 'Chiado' }, porto: { name: 'Porto', anchor: 'Ribeira' } } });
  assert.equal(lines.find((l) => l.key === 'stays').text, 'Checking hotels in Lisbon, near Chiado…');
});

test('Roadmap 11: hotels-only, own-place and flights-only trips get the same chat lines, in trip order', () => {
  const two = (extra, mode = 'flight') => {
    let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
    b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', mode, places);
    return { ...b, ...extra };
  };
  const w = { legs: { out: { from: 'Seattle', to: 'Lisbon' }, between: { from: 'Lisbon', to: 'Porto' }, home: { from: 'Porto', to: 'Seattle' } }, cities: { lisbon: { name: 'Lisbon', anchor: 'Lisbon' }, porto: { name: 'Porto', anchor: 'Ribeira' } } };
  const lines = (b, p) => searchChatLines(multiSearchRows(b, places, multiCityDates(b), p, null), w);
  // Hotels only (no flight there or back, by land between): no flight searched, the hotels still speak.
  const stay = two({ trip_start: 'none', trip_end: 'none' }, 'ground');
  assert.deepEqual(multiSearchRows(stay, places, multiCityDates(stay), {}, null).filter((r) => r.state !== 'skip').map((r) => r.key).filter((k) => k.startsWith('leg:')), []);
  assert.deepEqual(lines(stay, { stays: { status: 'running' }, 'city:lisbon': { status: 'running' }, 'city:porto': { status: 'running' } }), [{ key: 'stays', live: true, text: 'Checking hotels in Lisbon and Porto…' }]);
  assert.deepEqual(lines(stay, { 'city:lisbon': { status: 'done', looked: 8, passed: 6 }, 'city:porto': { status: 'done', looked: 7, passed: 5 } }), [{ key: 'stays', live: false, text: 'Found 15 places to stay in Lisbon and Porto; 11 fit.' }]);
  // One stop, hotel only: the chain lines too (not the 1-city ones, which have no rows to read here).
  const one = { ...parseTrip('Lisbon, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true }), trip_start: 'none', trip_end: 'none' };
  const r1 = multiSearchRows(one, places, multiCityDates(one), { 'city:lisbon': { status: 'running' } }, null);
  assert.deepEqual(searchChatLines(r1, { cities: { lisbon: { name: 'Lisbon', anchor: 'Lisbon' } } }), [{ key: 'stays', live: true, text: 'Checking hotels in Lisbon…' }]);
  // Their own place in Porto: no hotel line for it, and it never holds back the finished line for Lisbon.
  const own = two({ own_stays: ['porto'] });
  const legs = { 'leg:out': { status: 'done', looked: 9, passed: 4 }, 'leg:between': { status: 'done', looked: 4, passed: 2 }, 'leg:home': { status: 'done', looked: 9, passed: 5 } };
  assert.deepEqual(lines(own, { ...legs, 'city:lisbon': { status: 'done', looked: 8, passed: 6 } }), [
    { key: 'flights', live: false, text: 'Found 22 flights across 3 legs; 11 fit your trip.' },
    { key: 'stays', live: false, text: 'Found 8 places to stay in Lisbon; 6 fit.' },
  ]);
  // Flights only (both places their own): only the flight line.
  const fly = two({ own_stays: ['lisbon', 'porto'] });
  assert.deepEqual(lines(fly, { 'leg:out': { status: 'running' } }), [{ key: 'flights', live: true, text: 'Looking at flights from Seattle to Lisbon…' }]);
  // Three stops checked: named in trip order.
  const rows3 = ['city:lisbon', 'city:porto', 'city:madrid'].map((key) => ({ key, state: 'now', looked: '', passed: '' }));
  assert.equal(searchChatLines(rows3, { cities: { ...w.cities, madrid: { name: 'Madrid' } } })[0].text, 'Checking hotels in Lisbon, Porto and Madrid…');
});

// ---- The chat while a search runs: the page --------------------------------------------------------

test('Stubbed stream events → one progress turn, one line per stage, updated in place; a question mid-search is answered; nothing after the run ends', async () => {
  const script = (body) => (body.message === 'is Lisbon walkable?' ? { text: 'Yes, central Lisbon is compact but hilly.', source: 'general', heard: 'question' } : { text: 'Noted.' });
  const { dom, S, searches, asks, ctl } = start('#/', { script, theme: 'coastal' });
  try {
    send(TRIP);
    await until(() => state() === 'searching' && searches.length === 1, 'the search');
    const c = ctl();
    const anchor = S.brief.anchor.value;
    assert.deepEqual(lines().map((l) => l.stage), ['head']);
    assert.match(line('head').text, /while the tide comes in/, 'the theme\'s own searching line');
    c.onProgress({ step: 'flights', status: 'running', source: 'Ignav' });
    assert.deepEqual(line('flights'), { stage: 'flights', text: 'Searching flights to Lisbon (LIS)…', live: true });
    const el = progTurn().querySelector('[data-stage="flights"]');
    c.onProgress({ step: 'flights', status: 'done', looked: 29, passed: 7, source: 'Ignav' });
    assert.equal(progTurn().querySelector('[data-stage="flights"]'), el, 'the same line, updated in place');
    assert.deepEqual(line('flights'), { stage: 'flights', text: 'Found 29 flights; 7 fit your trip.', live: false });
    // The page's step and the chat say the same stage (one source of truth).
    assert.match(document.querySelector('#progBody').textContent, /Checked 29 flights · 7 fit/);
    c.onProgress({ step: 'stays', status: 'running', source: 'LiteAPI' });
    assert.deepEqual(line('stays'), { stage: 'stays', text: `Checking hotels near ${anchor}…`, live: true });
    assert.ok(document.querySelector('#progBody .s-now'), 'the steps show a working step too');
    assert.equal(document.querySelectorAll('#askLog [data-prog]').length, 1, 'one progress turn');
    assert.deepEqual(lines().map((l) => l.stage), ['head', 'flights', 'stays'], 'at most one line per stage');
    // A question while it runs is answered below; the progress turn keeps updating where it is.
    send('is Lisbon walkable?');
    await until(() => /compact but hilly/.test(lastTurn()), 'the answer');
    assert.equal(asks.at(-1).searching, true);
    assert.equal(state(), 'searching');
    c.onProgress({ step: 'stays', status: 'done', looked: 140, passed: 12 });
    assert.equal(line('stays').text, `Found 140 places to stay near ${anchor}; 12 fit.`);
    assert.match(lastTurn(), /compact but hilly/, 'the progress turn stays where it is (no flood at the end)');
    c.onProgress({ step: 'plans', status: 'done', passed: 3 });
    const { result } = sampleRun(c.brief, c.opts.config);
    c.resolve({ result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'results');
    // The finished lines stay as facts; the searching line and the working ones went; the outcome is at the end.
    const log = turns();
    assert.equal(log.filter((t) => /tide comes in/.test(t)).length, 0);
    assert.ok(log.some((t) => /Found 29 flights; 7 fit your trip\. Found 140 places to stay near .+; 12 fit\./.test(t)));
    assert.match(lastTurn(), /Pick your flights first/);
    assert.equal(document.querySelector('#askLog [data-prog="live"]'), null);
    const before = JSON.stringify(turns());
    // Nothing after the run ends: a late event from the same search changes nothing in the chat.
    c.onProgress({ step: 'stays', status: 'running' });
    assert.equal(JSON.stringify(turns()), before);
  } finally { dom.restore(); }
});

/** Every flight card on the page (the Flights step's own, or any other drawn from a flight). */
const flightCards = () => [...document.querySelectorAll('#op [data-ref^="flight:"], #op .fcard')];

test('COPY-2: no flight card before the search is complete; the progress keeps its counts; the Flights step comes with its Choose buttons', async () => {
  const { dom, searches, ctl } = start('#/');
  try {
    send(TRIP);
    await until(() => searches.length === 1, 'the search');
    const c = ctl();
    const { result, early } = sampleRun(c.brief, c.opts.config);
    assert.ok(early.picks.length, 'the server would have first flights');
    assert.equal(c.opts.onFlights, undefined, 'the page does not listen for first flights');
    c.onProgress({ step: 'flights', status: 'done', looked: early.looked, passed: early.passed });
    c.onProgress({ step: 'stays', status: 'running' });
    await tick(20);
    assert.equal(state(), 'searching');
    assert.equal(flightCards().length, 0, 'no flight card while the search runs');
    assert.doesNotMatch(document.getElementById('op').textContent, /Flights found so far|Still checking hotels/);
    assert.equal(document.getElementById('sec-early'), null);
    assert.equal(document.getElementById('sec-plans'), null, 'no plans yet');
    assert.equal(line('flights').text, `Found ${early.looked} flights; ${early.passed} fit your trip.`, 'the chat keeps the count');
    c.resolve({ result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'results');
    const step = document.querySelector('#mixWrap .mflights');
    assert.ok(step, 'the Flights step');
    assert.ok(step.querySelectorAll('[data-ref^="flight:"]').length > 0, 'its cards');
    assert.match(step.textContent, /Choose/, 'each with its choice');
  } finally { dom.restore(); }
});

test('COPY-2, 2 cities: no flight card as the legs land; the chat\'s line for the legs still runs', async () => {
  // A 2-city trip with nothing left to settle, kept in the tab (a reload): the search starts by itself.
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = { ...setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places), questions: [] };
  const draft = JSON.stringify({ text: 'Lisbon then Porto', readText: null, brief: b, answered: ['dates', 'city_nights', 'between'], aiDone: [], asked: [], answers: [], ready: true, offered: '' });
  const { dom, searches, ctl } = start('#/', { multiCity: true, session: { 'itinera.op.draft': draft } });
  try {
    await until(() => searches.length === 1, 'the 2-city search');
    const c = ctl();
    assert.equal(c.opts.onFlights, undefined);
    c.onProgress({ step: 'part', part: 'leg:out', status: 'done', looked: 9, passed: 4 });
    c.onProgress({ step: 'flights', status: 'running' });
    c.onProgress({ step: 'part', part: 'leg:between', status: 'running' });
    assert.equal(line('flights').text, 'Looking at flights from Lisbon to Porto…');
    assert.equal(flightCards().length, 0, 'no flight card before the plans');
    assert.equal(document.getElementById('sec-early'), null);
  } finally { dom.restore(); }
});

test('Stop: the working lines go, the finished ones stay, "Stopped" follows; later events are ignored', async () => {
  const { dom, searches, ctl } = start('#/');
  try {
    send(TRIP);
    await until(() => searches.length === 1, 'the search');
    const c = ctl();
    c.onProgress({ step: 'flights', status: 'done', looked: 12, passed: 5 });
    c.onProgress({ step: 'stays', status: 'running' });
    click(document.getElementById('stop'));
    assert.equal(state(), 'asking');
    assert.match(lastTurn(), /Found 12 flights; 5 fit your trip\. Stopped\. Nothing was booked or charged\./);
    assert.doesNotMatch(turns().join(' '), /Checking hotels|Searching now/);
    const before = JSON.stringify(turns());
    c.onProgress({ step: 'stays', status: 'done', looked: 3, passed: 1 });
    assert.equal(JSON.stringify(turns()), before);
  } finally { dom.restore(); }
});

test('A slow run: the chat\'s searching line becomes the status line\'s own slow sentence (one voice, same words)', async () => {
  const { dom, S, searches, ctl } = start('#/', { live: true });
  try {
    send(TRIP);
    await until(() => searches.length === 1, 'the search');
    const c = ctl();
    assert.match(document.getElementById('opSearchHint').textContent, /Usually under a minute/);
    S.searchStartedAt = Date.now() - 61_000; // the search has run past "usually"
    c.onProgress({ step: 'flights', status: 'running' });
    const slow = searchTimeHint(false, false, 61_000);
    assert.equal(line('head').text, slow);
    fire(); // the page redraws its status line (the slow timer does the same)
    assert.equal(document.getElementById('opSearchHint').textContent.replace(/\s*Stop$/, '').trim(), slow);
    assert.equal(turns().filter((t) => t.includes('Taking longer than usual')).length, 1, 'said once, in place');
  } finally { dom.restore(); }
});

test('Reduced motion: a new progress line appears without the fade; with motion it fades in', async () => {
  for (const reduce of [true, false]) {
    const { dom, searches, ctl } = start('#/', { reduce });
    try {
      send(TRIP);
      await until(() => searches.length === 1, 'the search');
      ctl().onProgress({ step: 'flights', status: 'running' });
      const el = progTurn().querySelector('[data-stage="flights"]');
      assert.equal(el.classList.contains('opin'), !reduce, reduce ? 'no fade' : 'fades in');
    } finally { dom.restore(); }
  }
});

test('A reload mid-search: the thread keeps only the finished lines (no stale "Looking at…")', async () => {
  const { dom, searches, ctl } = start('#/');
  let session;
  try {
    send(TRIP);
    await until(() => searches.length === 1, 'the search');
    ctl().onProgress({ step: 'flights', status: 'done', looked: 12, passed: 5 });
    ctl().onProgress({ step: 'stays', status: 'running' });
    session = Object.fromEntries([...Array(sessionStorage.length).keys()].map((i) => [sessionStorage.key(i), sessionStorage.getItem(sessionStorage.key(i))]));
  } finally { dom.restore(); }
  const again = start('#/', { session });
  try {
    await tick(20);
    // The old search's turn kept its finished line only (the draft may start the search again: a new turn of its own).
    const old = [...document.querySelectorAll('#askLog [data-prog="done"]')].map((t) => t.textContent.trim());
    assert.deepEqual(old, ['Found 12 flights; 5 fit your trip.']);
    assert.doesNotMatch(turns().join(' '), /Checking hotels/);
    assert.ok(document.querySelectorAll('#askLog [data-prog="live"]').length <= 1);
  } finally { again.dom.restore(); }
});

// ---- Home (Kamal): the mark and Home are one fresh start, in every state ----------------------------

test('Home is visible past the first page in every state (trip check, searching, every step, the plan), one control, at the left of the strip', async () => {
  const { dom, searches, ctl } = start('#/');
  try {
    assert.equal(home(), null, 'not on the first page (it is home)');
    send('A week in Lisbon with my wife');
    await until(() => state() === 'asking', 'the trip check');
    const strip = document.getElementById('opProg');
    assert.ok(home() && !strip.hidden, 'trip check');
    assert.equal(strip.querySelector('.opprogrow').firstElementChild, home(), 'at the left edge of the strip');
    assert.deepEqual(countControls(strip).list, ['a #/'], 'one control: Home');
    assert.equal(home().getAttribute('data-ref'), 'go:start', 'a stable ref the chat can address');
    assert.match(home().textContent, /Home/);
    assert.ok(home().querySelector('svg'), 'a small house');
  } finally { dom.restore(); }
  const s2 = start('#/');
  try {
    send(TRIP);
    await until(() => s2.searches.length === 1, 'the search');
    assert.ok(home(), 'searching');
    const c = s2.ctl();
    c.resolve({ result: sampleRun(c.brief, c.opts.config).result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'results');
    assert.ok(home(), 'the flights step');
    while (document.querySelector('#mixWrap [data-step]')) { document.querySelector('#mixWrap [data-step]').click(); assert.ok(home(), 'a hotel step'); }
    document.getElementById('mixReview').click();
    assert.equal(state(), 'plan');
    assert.ok(home(), 'the plan');
  } finally { s2.dom.restore(); }
});

for (const how of ['the mark', 'Home']) {
  const press = () => click(how === 'Home' ? home() : mark());

  test(`${how} on the trip check: the blank first box, the draft gone; a reload stays on the first page`, async () => {
    const { dom } = start('#/');
    try {
      send('A week in Lisbon with my wife');
      await until(() => state() === 'asking', 'the trip check');
      assert.ok(sessionStorage.getItem('itinera.op.draft'), 'a draft before');
      press();
      blankStart('trip check');
      assert.equal(turns().length, 0, 'the chat starts fresh');
      const r = reload();
      try { await tick(10); assert.equal(state(), 'empty', 'a reload stays on the first page'); assert.equal(turns().length, 0); } finally { r.dom.restore(); }
    } finally { dom.restore(); }
  });

  test(`${how} while searching: the blank first box; the search goes on and joins Your trips when done (one calm line says so)`, async () => {
    const { dom, searches, ctl } = start('#/');
    try {
      send(TRIP);
      await until(() => searches.length === 1, 'the search');
      const c = ctl();
      press();
      blankStart('searching');
      assert.equal(turns().length, 1);
      assert.match(lastTurn(), /^The search for your Lisbon trip keeps going; it will be in Your trips when it's done\.$/);
      assert.equal(document.querySelector('#askLog [data-prog]'), null, 'no progress lines in the fresh chat');
      c.onProgress({ step: 'flights', status: 'done', looked: 12, passed: 5 });
      assert.equal(state(), 'empty', 'its events no longer touch the page');
      c.resolve({ result: sampleRun(c.brief, c.opts.config).result, sample: true, now: NOW, runId: RUN });
      await tick(10);
      assert.equal(state(), 'empty', 'nor its result');
      assert.ok(readTrips(sessionStorage).some((t) => t.run_id === RUN), 'in Your trips');
      assert.equal(JSON.parse(sessionStorage.getItem('itinera.op.prev')).run_id, RUN, '"go back to my results" opens it');
      const r = reload();
      try { await tick(10); assert.equal(state(), 'empty', 'a reload stays on the first page'); } finally { r.dom.restore(); }
    } finally { dom.restore(); }
  });

  test(`${how} on a step and on the plan: the blank first box; Back brings the trip back as it was`, async () => {
    const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
    const { dom, S } = start(`#/trip/${RUN}`, { state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
    try {
      assert.equal(state(), 'results');
      document.querySelector('#mixWrap [data-step]').click(); // the hotel step
      const picks = { f: S.mix.f, s: S.mix.s };
      press();
      blankStart('a step');
      location.hash = `#/trip/${RUN}`; // Back
      fire();
      assert.equal(state(), 'results');
      assert.deepEqual({ f: S.mix.f, s: S.mix.s }, picks, 'as it was');
      while (document.querySelector('#mixWrap [data-step]')) document.querySelector('#mixWrap [data-step]').click();
      document.getElementById('mixReview').click();
      assert.equal(state(), 'plan');
      press();
      blankStart('the plan');
      const r = reload();
      try { await tick(10); assert.equal(state(), 'empty', 'a reload stays on the first page'); } finally { r.dom.restore(); }
    } finally { dom.restore(); }
  });

  test(`${how} on a saved trip opened by its link: the blank first box; a reload stays there`, async () => {
    const be = backend();
    const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
    be.kept.set(RUN2, { id: RUN2, status: 'done', checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], brief, result: { ...result, staysFor: result.staysFor } });
    const { dom } = start(`#/trip/${RUN2}`, { backend: be });
    try {
      await until(() => state() === 'results', 'the saved trip');
      assert.ok(home(), 'Home on a reopened trip');
      press();
      blankStart('a saved trip');
      const r = reload({ backend: be });
      try { await tick(10); assert.equal(state(), 'empty', 'a reload stays on the first page'); } finally { r.dom.restore(); }
    } finally { dom.restore(); }
  });
}

test('Home while the trip is being read: the reading that comes back later doesn\'t bring the trip back', async () => {
  const be = backend();
  let release;
  const read = be.b.read.bind(be.b);
  be.b.read = (text, today) => new Promise((r) => { release = () => r(read(text, today)); });
  const { dom } = start('#/', { backend: be });
  try {
    send(TRIP);
    await until(() => state() === 'reading' && release, 'reading');
    click(home());
    blankStart('reading');
    release();
    await tick(20);
    assert.equal(state(), 'empty');
    assert.equal(be.searches.length, 0, 'no search');
  } finally { dom.restore(); }
});

test('The chat\'s go_to start and Home share one path: the same blank first page (the chat keeps only that exchange)', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const script = () => ({ text: 'Back to the first page.', actions: [{ type: 'go', place: 'start', what: 'Started over' }] });
  const { dom } = start(`#/trip/${RUN}`, { script, state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    send('take me to the first search page');
    await until(() => state() === 'empty', 'the first page');
    blankStart('go_to start');
    assert.match(lastTurn(), /Back to the first page\./);
  } finally { dom.restore(); }
});

test('Home: ash at rest and the theme ink on hover and focus, both >= 4.5:1 on every theme\'s page, light and dark; a 44 px target; the chat\'s lines ash while working', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { readTokens, contrastRatio } = await import('../scripts/contrast.mjs');
  const css = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src/ui/styles.css'), 'utf8');
  assert.match(css, /\.ophome\{[^}]*min-height:44px[^}]*color:var\(--ash\)/);
  assert.match(css, /\.ophome:hover,\.ophome:focus-visible\{color:var\(--terra\)\}/);
  assert.match(css, /\.ophome:focus-visible\{outline:2px solid var\(--terra\)/);
  assert.match(css, /\.askturn \.askprog\.asklive\{color:var\(--ash\)\}/);
  const tok = readTokens(css);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    for (const id of ['classic', 'coastal', 'alpine', 'desert', 'city']) {
      const page = id === 'classic' ? T.bg : T[`th-${id}-bg`];
      const ink = id === 'classic' ? T.terra : T[`th-${id}-ink`];
      for (const [what, fg] of [['ash', T.ash], ['theme ink', ink]]) assert.ok(contrastRatio(fg, page) >= 4.5, `${id} ${mode} ${what}: ${contrastRatio(fg, page).toFixed(2)}`);
    }
  }
});
