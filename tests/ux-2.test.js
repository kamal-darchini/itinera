// UX-2: UX review 2 (decision #98, docs/design/ux-review.md) on the page, drawn in tests/fake-dom.js with the local
// backend (sample data, no network) and a scripted chat (the model's decisions as the server's tools make them):
//   H7  the chat's context is this trip only: a fresh start leaves the last trip's changes with it, and "go back to my
//       results" brings them back; the hotel nights the page shows go with every message;
//   H8  the side-by-side board says the hotel nights the summary says (1 city and 2 cities), never the 7 days away;
//   H9  answering the question that promised the search starts it; a complete trip while exploring offers a button;
//   H10 a tap on a flight chooses and stays; the bar goes to each hotel step not seen yet; the picks made for the
//       traveler are the Recommended cards; Your plan reached early says which were ours, with Change;
//   M4  the total says what it covers and how it sits against the budget; M5 Home says where the trip went;
//   L11 "Kept your …" is said after a switch only; #101 a week away and nights asked stay as read.
// Layout in a real browser (prices above the bar, M9) is measured by scripts/ux-check.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, opAskHooks, versionsTestState } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { totalCovers } from '../src/curation/present.js';
import { boardModel } from '../src/ui/versions.js';
import { systemPrompt } from '../lib/intake/schema.ts';
import { pageControls } from '../src/ui/act.js';
import { installFakeDom } from './fake-dom.js';
import { readTrips } from '../src/ui/trips.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}

/** The local backend with a scripted ask (every message, the first words too) and spies on searches and asks. */
function backend(script, o = {}) {
  const b = localBackend(DATA, o.local || {});
  const searches = [];
  const asks = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, onProgress) => { searches.push(JSON.parse(JSON.stringify(brief))); return o.search ? o.search(brief, opts, onProgress, search) : search(brief, opts, onProgress); };
  if (script) {
    b.ask = async (body) => {
      asks.push(JSON.parse(JSON.stringify(body)));
      const step = script(body, asks.length - 1);
      if (step.raw) return { ok: true, body: step.raw };
      return { ok: true, body: { parts: [{ text: step.text || 'Done.', source: 'trip' }], cites: [], actions: step.actions || [], proposal: step.proposal || null, tools: [], ...(step.heard ? { heard: step.heard } : {}), ...(step.choices ? { choices: step.choices } : {}) } };
    };
  }
  return { b, searches, asks };
}
function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const be = backend(o.script, o);
  const { S, OP } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, o.state || {});
  return { dom, S, OP, ...be };
}
function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
function onResults(o = {}) {
  const { brief, result } = o.two ? twoCity() : o.sample || runSample(LISBON_TEXT, LISBON_DATES);
  return start(`#/trip/${RUN}`, { ...o, state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const $ = (s) => document.querySelector(s);
const click = (el, what = 'the control') => { assert.ok(el, what); el.click(); };
const state = () => document.getElementById('op').dataset.state;
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const steps = () => [...document.querySelectorAll('.opprog .oppi')].map((li) => ({ name: li.querySelector('.oppn').textContent, now: li.classList.contains('now') }));
const nowStep = () => (steps().find((x) => x.now) || {}).name;
const bar = () => document.getElementById('mixReview');
const summary = () => document.getElementById('opSumLine').textContent;
const status = () => document.getElementById('sec-status').textContent;
const dpClick = (sel) => { const dp = document.querySelector('#askLog .datepanel'); const t = dp.querySelector(sel); assert.ok(t, sel); dp.onclick({ target: t, stopPropagation() {} }); };
const reply = (text, actions = [], o = {}) => ({ text, actions, ...o });
const PLAN = (ready) => reply('Let me read your trip.', [{ type: 'plan', what: 'Planning your trip', agreed: '', ready }], { heard: 'trip' });
/** A card's pick labels ("Recommended", "Cheapest" …) for the chosen radio of a grid. */
const chosenLabels = (name) => { const r = [...document.querySelectorAll(`#mixWrap input.mradio[name="${name}"]`)].find((x) => x.checked); const card = r && r.closest('.mcard'); return card ? [...card.querySelectorAll('.plab')].map((x) => x.textContent) : []; };

// ---- H9: the question that promised the search starts it; never a phrase to type --------------------------------

test('H9: the model read the first message as exploring, but answering "Which week…? Pick a week and we\'ll start the search" starts it (a tap)', async () => {
  const x = start('#/', { script: (body, i) => (i === 0 ? PLAN(false) : reply('Noted.')) });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking' && $('#askLog .datepanel'), 'the dates question with its weeks');
    assert.match($('#askLog .opqw').textContent, /Pick a week and we'll start the search/);
    assert.equal(x.OP.ready, false, 'the model judged they were exploring');
    assert.equal(x.OP.promise, true, 'the question promised the search');
    dpClick('[data-week="0"]');
    await until(() => x.searches.length === 1, 'the search, as the question promised');
    assert.ok(!turns().some((t) => /find plans/i.test(t)), 'no phrase to type, no offer: the answer was the go-ahead');
  } finally { x.dom.restore(); }
});

test('H9: answered in words, the same: the model is told the answer starts the search, and the page starts it', async () => {
  const x = start('#/', { script: (body, i) => (i === 0 ? PLAN(false) : reply('Oct 4 – 11 it is; searching now.', [{ type: 'brief', what: 'Dates: Oct 4 – 11', ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-11' } }] }], { heard: 'trip' })) });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking' && $('#askLog .datepanel'), 'the dates question');
    send('the first week, Oct 4 to 11');
    await until(() => x.searches.length === 1, 'the search');
    const tc = x.asks.at(-1).trip_check;
    assert.equal(tc.ready_to_search, false);
    assert.equal(tc.answer_starts_search, true, 'the model knew this answer is the go-ahead');
  } finally { x.dom.restore(); }
});

test('H9: a complete trip while exploring is offered with a Find plans button; a tap is the go-ahead (their words in the chat)', async () => {
  const x = start('#/', { script: (body, i) => (i === 0 ? PLAN(false) : reply('October is mild in Lisbon.', [], { heard: 'question' })) });
  try {
    send('Thinking about Lisbon from Seattle, Oct 4 to Oct 11 2027, 2 adults.');
    await until(() => turns().some((t) => /That is everything we need for this trip\. Find plans whenever you are ready\./.test(t)), 'the offer');
    assert.equal(x.searches.length, 0, 'nothing searched while exploring');
    let btn = $('#askLog [data-opfind]');
    assert.ok(btn, 'the button under the offer');
    assert.equal(btn.textContent, 'Find plans →');
    assert.equal(btn.getAttribute('data-paid'), 'the search');
    // A question in between keeps the button under the answer.
    send('is October a good time?');
    await until(() => turns().some((t) => /mild in Lisbon/.test(t)), 'the answer');
    btn = $('#askLog [data-opfind]');
    assert.ok(btn, 'still one tap away');
    click(btn);
    await until(() => x.searches.length === 1, 'the search');
    assert.ok(turns().includes('Find plans'), 'the tap is said as their words');
    assert.equal($('#askLog [data-opfind]'), null, 'the button goes with the search');
  } finally { x.dom.restore(); }
});

// ---- H10: the hotel step is never skipped; Recommended is what we pick -----------------------------------------

test('H10: a tap on a flight chooses it and stays on Flights; the bar still says Continue to the Lisbon hotel', () => {
  const x = onResults();
  try {
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    const other = [...document.querySelectorAll('#mixWrap input.mradio[name="mixf"]')].find((r) => !r.checked && !r.disabled);
    other.closest('.mflights, .mgrid').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    other.checked = true;
    other.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(x.S.mix.f, other.value, 'chosen');
    assert.equal(nowStep(), 'Flights', 'one tap never moves on by itself');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →', 'the next step is the hotel step, not "See your plan"');
    click(bar());
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'See your plan →');
  } finally { x.dom.restore(); }
});

test('H10 / review 1 M2: the flight and the hotel picked for the traveler are the cards marked Recommended', () => {
  const x = onResults();
  try {
    assert.ok(chosenLabels('mixf').includes('Recommended'), `the chosen flight is the Recommended one (${chosenLabels('mixf')})`);
    click(bar());
    assert.ok(chosenLabels('mixh').includes('Recommended'), `the chosen hotel is the Recommended one (${chosenLabels('mixh')})`);
  } finally { x.dom.restore(); }
  const two = onResults({ two: true, local: { multiCity: true } });
  try {
    assert.ok(chosenLabels('mixf0').includes('Recommended'), 'leg 1');
    click(bar());
    assert.ok(chosenLabels('mixh0').includes('Recommended'), 'Lisbon');
    click(bar());
    assert.ok(chosenLabels('mixh1').includes('Recommended'), 'Porto');
  } finally { two.dom.restore(); }
});

test('H10: Your plan from the steps bar before the hotel step says the hotel was ours, with Change; after the step, it doesn\'t', () => {
  const x = onResults();
  try {
    click($('.opprog [data-opstep="plan"]'), 'Your plan in the steps bar');
    assert.equal(state(), 'plan', 'still one tap away');
    const s = $('#sec-status .opsugg');
    assert.ok(s, 'the plan says which pick was made for them');
    assert.match(s.textContent, /^Suggested for you: .+ \(Lisbon hotel\), our Recommended pick\. Change$/);
    click(s.querySelector('[data-opsugg]'), 'Change');
    assert.equal(nowStep(), 'Lisbon hotel', 'Change opens the hotel step');
    click(bar());
    assert.equal(state(), 'plan');
    assert.equal($('#sec-status .opsugg'), null, 'seen: nothing to say');
  } finally { x.dom.restore(); }
});

test('H10, 2 cities: the bar goes to each hotel step not seen yet, in order; the plan names each unseen one', () => {
  const x = onResults({ two: true, local: { multiCity: true } });
  try {
    click($('.opprog [data-opstep="hotel:porto"]'), 'the Porto hotel in the steps bar');
    assert.equal(nowStep(), 'Porto hotel');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →', 'the Lisbon step was skipped: it comes next');
    click($('.opprog [data-opstep="flights"]'), 'back to Flights');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click($('.opprog [data-opstep="plan"]'), 'Your plan');
    const lines = [...document.querySelectorAll('#sec-status .opsugg')].map((p) => p.textContent);
    assert.equal(lines.length, 1, 'Porto was seen; only Lisbon is ours');
    assert.match(lines[0], /\(Lisbon hotel\)/);
  } finally { x.dom.restore(); }
});

// ---- H8: the board's nights are the summary's ---------------------------------------------------------------------

test('H8: the side-by-side board says the hotel nights the summary says, with the landing day, never the 7 days away', async () => {
  const x = onResults();
  try {
    const hooks = opAskHooks();
    const VS = versionsTestState();
    hooks.versions({ type: 'versions', do: 'add', add: [{ ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }], label: '', sub: '', start: '2027-10-01', end: '2027-10-08', dest: 'lisbon' }] });
    await until(() => VS.list.length === 2 && VS.list.every((v) => v.state !== 'searching'), 'the version lands');
    hooks.versions({ type: 'versions', do: 'board' });
    await tick(5);
    const nights = /(\d+) nights in Lisbon, you land (\w+ \w+ \d+)/.exec(summary());
    assert.ok(nights, summary());
    const cells = [...document.querySelectorAll('#sec-versions .vc')].filter((c) => /night/.test(c.textContent)).map((c) => c.querySelector('small').textContent);
    assert.ok(cells.length >= 1, 'the Dates row (or Same in all)');
    const sameIn = $('#sec-versions .vsame') ? $('#sec-versions .vsame').textContent : '';
    const all = [...cells, sameIn].join(' | ');
    assert.ok(all.includes(`${nights[1]} nights in Lisbon · land ${nights[2]}`), `the board says the summary's ${nights[1]}: ${all}`);
    assert.doesNotMatch(all, /\b7 nights\b/);
    // The chat sees the same number.
    const view = hooks.ctx().view;
    assert.deepEqual(view.versions.list.map((v) => v.nights), [6, 6]);
    assert.equal(view.stays[0].nights, Number(nights[1]), 'H7: the nights the page shows go with every message');
  } finally { x.dom.restore(); }
});

test('H8, 2 cities: each city\'s hotel nights, as the summary says them (3 + 3, not 7)', () => {
  const plan = (n1, n2) => ({ total: 3000, per: 1500, flights: [{ directions: [{ dep: '2027-03-03T07:05', arr: '2027-03-04T08:15' }] }], stays: [{ name: 'A', nights: n1 }, { name: 'B', nights: n2 }], kept: { flight: true, hotel: true }, basis: '' });
  const brief = { dates: { start: '2027-03-03', end: '2027-03-10', nights: 7 }, travelers: { adults: 2, children: [] }, destination: { value: 'lisbon' }, cities: [{ value: 'lisbon', nights: 4 }, { value: 'porto', nights: 3 }], origin: { value: 'seattle' } };
  const m = boardModel([{ id: 'v0', label: 'Mar 3 – 10', on: true, state: 'landed', plan: plan(3, 3), brief }, { id: 'v1', label: 'Mar 10 – 17', state: 'landed', plan: plan(3, 3), brief: { ...brief, dates: { start: '2027-03-10', end: '2027-03-17', nights: 7 } } }], { places, now: NOW });
  const dates = m.rows.find((r) => r.key === 'dates');
  assert.deepEqual(dates.cells.map((c) => c.sub), ['Lisbon 3 nights · Porto 3 nights', 'Lisbon 3 nights · Porto 3 nights']);
  const split = m.rows.find((r) => r.key === 'split') || { cells: [] };
  assert.ok(split.cells.length === 0 || /^Flights \$[\d,]+ · Hotels \$[\d,]+$/.test(split.cells[0].main), 'L10: each part named');
  // A version without a plan yet says its days away.
  const none = boardModel([{ id: 'v0', label: 'a', on: true, state: 'landed', plan: plan(3, 3), brief }, { id: 'v1', label: 'b', state: 'searching', plan: null, brief }], { places, now: NOW });
  assert.equal(none.rows.find((r) => r.key === 'dates').cells[1].sub, '7 nights away');
});

// ---- H7: this trip's conversation only -----------------------------------------------------------------------

test('H7: Home leaves the trip\'s chat changes with it; the next trip\'s first message carries none; Back brings them back', async () => {
  const x = onResults({ script: (body) => (/nonstop/.test(body.message)
    ? reply('Showing nonstops first.', [{ type: 'filter', what: 'Flights: nonstop only', view: { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 } }])
    : PLAN(true)) });
  try {
    send('only nonstop flights please');
    await until(() => turns().some((t) => /nonstops first/.test(t)), 'the reply');
    send('and what about the hotels?');
    await until(() => x.asks.length === 2, 'a second message');
    assert.equal(x.asks[1].changes.length, 1, 'on the trip: its own change goes with the message');
    // Home (the mark): a fresh start.
    const home = $('#opHome');
    const e = new Event('click', { bubbles: true });
    e.button = 0;
    home.dispatchEvent(e);
    await tick(5);
    assert.equal(state(), 'empty');
    send('From Seattle, Lisbon and Porto in late February, me and my wife');
    await until(() => x.asks.length === 3, 'the new trip\'s first message');
    assert.deepEqual(x.asks[2].changes, [], 'none of the Lisbon trip\'s changes (live: "Earlier you already tried the week after")');
    assert.ok(!x.asks[2].turns.some((t) => /nonstop/.test(t.text)), 'nor its words');
    await until(() => ['asking', 'results', 'searching'].includes(state()), 'the new trip read');
    // "Go back to my results": the Lisbon trip comes back with its own conversation and its own changes.
    opAskHooks().go('results', '');
    await until(() => x.S.runId === RUN && state() === 'results', 'the Lisbon trip back');
    send('thanks');
    await until(() => x.asks.length === 4, 'a message on the trip again');
    assert.equal(x.asks[3].changes.length, 1, 'its change is back (undo works again)');
    assert.match(x.asks[3].changes[0].what, /nonstop/);
    await tick(20);
  } finally { x.dom.restore(); }
});

// ---- M4, M5, L11 --------------------------------------------------------------------------------------------------

test('M4: the plan\'s total says what it covers and how it sits against the budget', () => {
  const x = onResults();
  try {
    click(bar()); click(bar());
    assert.equal(state(), 'plan');
    const sub = $('#tSub').textContent;
    assert.match(sub, /^for two · \$[\d,]+ each · sample data\. Round-trip flights \+ 6 hotel nights · flight taxes not stated · \$[\d,]+ (under|over) your \$4,000$/, sub);
  } finally { x.dom.restore(); }
  // Roadmap #7: the parts and what the data says about them (see tests/plan-includes.test.js for every case).
  const ow = { source: 'Ignav', directions: [{}], bags: { total: 120, status: 'estimated', checked_included: true } };
  const st = (nights) => ({ nights, fees_known: true, fees_total: 0 });
  assert.equal(totalCovers({ total: 3006, flights: [ow, ow], stays: [st(3), st(3)] }, { amount: 5000 }), 'Two one-way flights with carry-on and checked bags (estimated) · 6 nights in 2 hotels, taxes and fees included · Not stated: flight taxes · $1,994 under your $5,000');
  assert.equal(totalCovers({ total: 3006, stay: st(1) }, { amount: null }), '1 hotel night, taxes and fees included');
  assert.equal(totalCovers({ total: 4206, stay: st(6) }, { amount: 4000 }), '6 hotel nights, taxes and fees included · $206 over your $4,000');
});

test('M5 + L11: Home after a trip says once where it is kept (a link to Your trips); the switch\'s "Kept your …" line doesn\'t follow', async () => {
  const x = onResults();
  try {
    assert.equal($('#opHomeNote').hidden, true, 'not on the trip');
    const VS = versionsTestState();
    VS.kept = { run: RUN, text: 'Kept your hotel and flights: X, the same Y flights', hold: false };
    const e = new Event('click', { bubbles: true });
    e.button = 0;
    $('#opHome').dispatchEvent(e);
    await tick(5);
    assert.equal(state(), 'empty');
    const note = $('#opHomeNote');
    assert.equal(note.hidden, false);
    assert.equal(note.textContent, 'Your Lisbon trip is saved in Your trips.');
    assert.equal(note.querySelector('a').getAttribute('href'), '#/trips');
    assert.equal(VS.kept, null, 'L11: the switch\'s line is said right after a switch only');
  } finally { x.dom.restore(); }
});

// ---- Decision #101: hotel nights by default; the reading's interpretation stays --------------------------------------

test('#101: "a week away from Oct 1" keeps the days they fly (Oct 1 – 8) and shows the hotel nights with the reason; nothing moves the dates', () => {
  const sample = runSample('From Seattle, a week away in Lisbon from Oct 1 2027, 2 adults', { start: '2027-10-01', end: '2027-10-08' });
  const x = onResults({ sample });
  try {
    assert.deepEqual([x.S.brief.dates.start, x.S.brief.dates.end], ['2027-10-01', '2027-10-08'], 'the reading\'s 7 days away stay');
    assert.match(summary(), /Oct 1 – 8 · 6 nights in Lisbon, you land Sat Oct 2/, 'the interpretation is shown: 6 at the hotel, and why');
    assert.equal($('#mixWrap .mnfix'), null, 'no "fix" on a week away: the dates are what they asked');
  } finally { x.dom.restore(); }
  // The reading template says what the words count; "4 nights in Lisbon and 3 in Porto" are nights at each hotel
  // (tests/ux-1.test.js: the Lisbon step says so when the flight out cuts one, with the fix in one tap).
  const p = systemPrompt(places, TODAY);
  assert.match(p, /"a week away" = 7, the days away; #101/);
});

// ---- The calendar under a date proposal (Kamal: "when user directs AI to search for new dates, AI opens a calendar") ----

const PID = 'aaaaaaaa-1111-4111-8111-111111111111';
const PID2 = 'bbbbbbbb-2222-4222-8222-222222222222';
const proposal = (id, start, end, label, current = { start: '2027-10-04', end: '2027-10-11' }) => ({ id, chips: [`${label}, 3 days earlier`], note: `Add ${label} to compare? This runs one more search.`, dates: { current, proposed: [{ start, end, label }], kind: 'versions' } });
const day = (d) => document.querySelector(`#askLog .opvcal [data-vday="${d}"]`);
const cls = (d) => (day(d) ? day(d).className : '');

test('Calendar, 1 city: the proposal shows the trip in grey and the new dates in ink, the days you fly marked, the hotel nights shaded (#100); nothing searched; act can reach it', async () => {
  const x = onResults({ script: (body) => (/earlier/.test(body.message) ? reply('I can add Oct 1 – 8 next to this trip.', [], { proposal: proposal(PID, '2027-10-01', '2027-10-08', 'Oct 1 – 8') }) : reply('Noted.')) });
  try {
    send('what if we leave 3 days earlier?');
    await until(() => $('#askLog .opvcal'), 'the calendar under the reply');
    assert.match(cls('2027-10-04'), /\bcur\b/); assert.match(cls('2027-10-04'), /\bcurfly\b/);
    assert.match(cls('2027-10-08'), /\bcur\b/);
    assert.match(cls('2027-10-01'), /\bprop\b/); assert.match(cls('2027-10-01'), /\bfly\b/);
    assert.doesNotMatch(cls('2027-10-01'), /night/, 'the day you fly out is no night at the hotel');
    assert.match(cls('2027-10-02'), /\bnight n0\b/, 'you land the next morning: the nights start Sat Oct 2 (#100)');
    assert.match(cls('2027-10-07'), /\bnight n0\b/);
    assert.match(cls('2027-10-08'), /\bfly\b/); assert.doesNotMatch(cls('2027-10-08'), /night/);
    const rows = document.querySelectorAll('#askLog .opvcal tbody tr').length;
    assert.ok(rows >= 2 && rows <= 9, `${rows} weeks: compact, ≤ 2 months`);
    assert.equal(document.querySelector('#askLog .opvcal tbody tr td button').dataset.vday, '2027-09-26', 'Sunday first, the week of the earliest day');
    assert.match($('#askLog .vcal-key').textContent, /Your trip, Oct 4 – 11.*Oct 1 – 8 · 7 nights away/);
    assert.match(day('2027-10-02').getAttribute('aria-label'), /new dates: a night at the hotel/);
    const yes = $('#askLog [data-vyes]');
    assert.equal(yes.textContent, 'Yes, add it →');
    assert.equal(yes.getAttribute('data-paid'), 'the search');
    assert.equal(x.searches.length, 0, 'nothing searched before the yes');
    // The chat's act can reach it: the days (free) and the yes (a paid control: only after their typed yes).
    const list = pageControls(document).list;
    assert.ok(list.some((c) => /new dates: fly out/.test(c.label)), 'a day of the calendar is a control act sees');
    assert.ok(list.some((c) => /^Yes, add it/.test(c.label) && c.effect === 'paid'));
    assert.ok(!list.some((c) => c.label === 'Send'), 'the composer stays out of reach');
  } finally { x.dom.restore(); }
});

test('Calendar: adjust, then one tapped yes: the moved range amends the proposal, the line says the new dates, the yes runs exactly it', async () => {
  const x = onResults({ script: (body) => {
    if (body.amend) return { raw: { proposal: proposal(PID2, body.amend.start, body.amend.end, 'Sep 30 – Oct 7') } };
    if (body.tap_yes) return reply('Started one new search: Sep 30 – Oct 7, next to the trip on screen.', [{ type: 'versions', do: 'add', what: 'Sep 30 – Oct 7', add: [{ ops: [{ field: 'dates', value: { start: '2027-09-30', end: '2027-10-07' } }], label: 'Sep 30 – Oct 7', sub: '4 days earlier', start: '2027-09-30', end: '2027-10-07', dest: 'lisbon' }] }]);
    return reply('I can add Oct 1 – 8 next to this trip.', [], { proposal: proposal(PID, '2027-10-01', '2027-10-08', 'Oct 1 – 8') });
  } });
  try {
    send('what if we leave 3 days earlier?');
    await until(() => $('#askLog .opvcal'), 'the calendar');
    click(day('2027-09-30'), 'Thu Sep 30');
    await until(() => x.asks.some((a) => a.amend), 'the amend');
    const am = x.asks.find((a) => a.amend);
    assert.deepEqual(am.amend, { proposal_id: PID, index: 0, start: '2027-09-30', end: '2027-10-07' }, 'a first tap moves the start, the length kept');
    assert.equal(am.last_proposal_id, PID);
    await until(() => /Add Sep 30 – Oct 7 to compare\?/.test(document.getElementById('askLog').textContent), 'the line says the new dates');
    await until(() => /\bfly\b/.test(cls('2027-09-30')), 'the calendar draws the new range');
    assert.ok(!document.getElementById('askLog').textContent.includes('Add Oct 1 – 8 to compare?'), 'the old line is replaced, not added');
    assert.equal(x.searches.length, 0, 'still nothing searched');
    // A second tap, later than the new start, changes the day you come home (the start stays).
    click(day('2027-10-09'), 'Sat Oct 9');
    await until(() => x.asks.filter((a) => a.amend).length === 2, 'the second amend');
    assert.deepEqual(x.asks.filter((a) => a.amend)[1].amend, { proposal_id: PID2, index: 0, start: '2027-09-30', end: '2027-10-09' });
    await until(() => /\bfly\b/.test(cls('2027-10-09')), 'the new return on the calendar');
    click($('#askLog [data-vyes]'), 'Yes, add it');
    await until(() => x.asks.some((a) => a.tap_yes), 'the tapped yes');
    const yes = x.asks.find((a) => a.tap_yes);
    assert.equal(yes.last_proposal_id, PID2, 'the yes runs the moved proposal');
    assert.equal(yes.message, 'Yes, add it');
    assert.ok(turns().includes('Yes, add it'), 'said as their words');
    await until(() => x.searches.length === 1, 'exactly one search, after the yes');
    assert.deepEqual([x.searches[0].dates.start, x.searches[0].dates.end], ['2027-09-30', '2027-10-07']);
    assert.equal($('#askLog .opvcal'), null, 'the calendar goes with the yes');
    await tick(20);
  } finally { x.dom.restore(); }
});

test('Calendar, 2 cities: the new dates show each city\'s hotel nights (the trip\'s split, from the day you land)', async () => {
  const x = onResults({ two: true, local: { multiCity: true }, script: (body) => (/week after/.test(body.message)
    ? reply('I can add Mar 10 – 17 next to this trip.', [], { proposal: { id: PID, chips: ['Mar 10 – 17, the week after'], note: 'Add Mar 10 – 17 to compare? This runs one more search.', dates: { current: { start: '2027-03-03', end: '2027-03-10' }, proposed: [{ start: '2027-03-10', end: '2027-03-17', label: 'Mar 10 – 17' }], kind: 'versions' } } })
    : reply('Noted.')) });
  try {
    send('what if we went the week after?');
    await until(() => $('#askLog .opvcal'), 'the calendar');
    assert.match(cls('2027-03-10'), /\bfly\b/);
    assert.match(cls('2027-03-11'), /\bnight n0\b/, 'Lisbon from the day you land');
    assert.match(cls('2027-03-13'), /\bnight n0\b/);
    assert.match(cls('2027-03-14'), /\bnight n1\b/, 'Porto from the change day (the 4 in Lisbon count from the day you leave, #100)');
    assert.match(cls('2027-03-16'), /\bnight n1\b/);
    assert.match(cls('2027-03-17'), /\bfly\b/);
    assert.match(cls('2027-03-05'), /\bcur\b/, 'the trip on screen in grey');
    assert.equal(x.searches.length, 0);
  } finally { x.dom.restore(); }
});

// ---- Another place (Kamal: "AI should ask if user wants to compare, and if yes, keep the new search … in the compare format") ----

test('Places: the chat asks "Compare or replace?" with two reply buttons; a tap is their answer, said in their words', async () => {
  const x = onResults({ script: (body) => (body.message === 'Compare'
    ? reply('I can add Porto next to this trip.', [], { proposal: { id: PID, chips: ['Porto'], note: 'Add Porto to compare? This runs one more search.' } })
    : reply('Compare Porto with your Lisbon trip, or replace it?', [], { choices: ['Compare', 'Replace'] })) });
  try {
    send('Porto?');
    await until(() => document.querySelectorAll('#askLog [data-askchoice]').length === 2, 'the reply buttons');
    assert.deepEqual([...document.querySelectorAll('#askLog [data-askchoice]')].map((b) => b.textContent), ['Compare', 'Replace']);
    click($('#askLog [data-askchoice="Compare"]'), 'Compare');
    await until(() => x.asks.length === 2, 'their answer');
    assert.equal(x.asks[1].message, 'Compare');
    assert.ok(turns().includes('Compare'), 'said as their words');
    await until(() => /Add Porto to compare\?/.test(document.getElementById('askLog').textContent), 'the proposal');
    assert.equal(document.querySelectorAll('#askLog [data-askchoice]').length, 0, 'the buttons go with the answer');
    assert.equal($('#askLog .opvcal'), null, 'no calendar: the dates stay the same');
    assert.equal(x.searches.length, 0, 'nothing searched before the yes');
  } finally { x.dom.restore(); }
});

test('Places: a version of another place lands beside the trip; Your trips keeps one row for the trip with its versions', async () => {
  const x = onResults();
  try {
    const hooks = opAskHooks();
    const VS = versionsTestState();
    hooks.versions({ type: 'versions', do: 'add', add: [{ ops: [{ field: 'destination', value: 'porto' }], label: 'Porto', sub: 'Same dates', start: LISBON_DATES.start, end: LISBON_DATES.end, dest: 'porto' }] });
    await until(() => VS.list.length === 2 && VS.list.every((v) => v.state !== 'searching'), 'the version lands');
    assert.equal(x.searches.length, 1);
    assert.equal(x.searches[0].destination.value, 'porto', 'a search of the same trip with another place');
    const mine = readTrips(sessionStorage).filter((t) => t.run_id === RUN || (t.versions && t.versions.open === x.S.runId));
    assert.equal(mine.length, 1, 'one row for the trip');
    assert.equal(mine[0].versions.n, 2);
    hooks.versions({ type: 'versions', do: 'board' });
    await tick(5);
    const place = [...document.querySelectorAll('#sec-versions .vrl')].find((r) => r.textContent === 'Place');
    assert.ok(place, 'a Place row on the board');
  } finally { x.dom.restore(); }
});

test('Places, 2 cities: another city pair on the board keeps its rows aligned, each city named; what doesn\'t apply says "—"', () => {
  const plan = (a, b2) => ({ total: 3000, per: 1500, flights: [{ airline: 'TAP', directions: [{ dep: '2027-03-03T07:05', arr: '2027-03-04T08:15', stops: 1 }] }, { airline: 'TAP', directions: [{ dep: '2027-03-10T09:00', arr: '2027-03-10T15:00', stops: 1 }] }], stays: [{ name: a, nights: 3, cancellation: { free: true, deadline: '2027-02-28' } }, { name: b2, nights: 3, cancellation: { free: false } }], kept: { flight: false, hotel: false }, basis: 'Recommended' });
  const brief = (c1, c2) => ({ dates: { start: '2027-03-03', end: '2027-03-10', nights: 7 }, travelers: { adults: 2, children: [] }, destination: { value: c1 }, cities: [{ value: c1, nights: 4 }, { value: c2, nights: 3 }], origin: { value: 'seattle' } });
  const m = boardModel([
    { id: 'v0', label: 'Mar 3 – 10', on: true, state: 'landed', plan: plan('Casa Graça', 'Bolhão Flat'), brief: brief('lisbon', 'porto') },
    { id: 'v1', label: 'Paris + Porto', sub: 'Same dates', state: 'landed', plan: plan('Hôtel du Marais', 'Bolhão Flat'), brief: brief('paris', 'porto') },
    { id: 'v2', label: 'Lisbon + Paris', sub: 'Same dates', state: 'searching', plan: null, brief: brief('lisbon', 'paris') },
  ], { places, now: NOW });
  const row = (k) => m.rows.find((r) => r.key === k);
  assert.deepEqual(row('place').cells.map((c) => c.main), ['Lisbon + Porto', 'Paris + Porto', 'Lisbon + Paris']);
  assert.deepEqual(row('hotel').cells.map((c) => c.main), ['Lisbon: Casa Graça · Porto: Bolhão Flat', 'Paris: Hôtel du Marais · Porto: Bolhão Flat', '—']);
  assert.deepEqual(row('dates').cells.map((c) => c.sub), ['Lisbon 3 nights · Porto 3 nights', 'Paris 3 nights · Porto 3 nights', '7 nights away']);
  assert.equal(row('cancel').cells[0].main, 'Lisbon: free until Feb 28 · Porto: non-refundable', 'L10: whose terms they are');
  assert.deepEqual(m.rows.map((r) => r.cells.length), m.rows.map(() => 3), 'every row has a cell per column');
});

// ---- A provider that failed is "couldn't search", never "No plans fit" (UX-2 follow-up, live: Ignav timed out twice) ----

const FAILED = { what: 'flights', source: 'Ignav' };
test('A version whose provider failed: "Couldn\'t search · You weren\'t charged · Try again"; a tap on its tile searches it once more; a real empty result still says "No plans fit"', async () => {
  let n = 0;
  const x = onResults({ search: (brief, opts, onProgress, raw) => {
    if (!opts.version) return raw(brief, opts, onProgress);
    n += 1;
    const result = n === 1 ? { plans: [], search_failed: FAILED, flights: [], stays: [] } : { plans: [], flights: [], stays: [] };
    return Promise.resolve({ runId: `0000000${n}-0000-4000-8000-000000000000`, result, sample: true, now: NOW });
  } });
  try {
    const hooks = opAskHooks();
    const VS = versionsTestState();
    hooks.versions({ type: 'versions', do: 'add', add: [{ ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }], label: '', sub: '', start: '2027-10-01', end: '2027-10-08', dest: 'lisbon' }] });
    await until(() => VS.list.length === 2 && VS.list[1].state !== 'searching', 'the version ends');
    assert.equal(VS.list[1].state, 'failed', 'Ignav failed: not "No plans fit"');
    const tile = $('#sec-versions [data-vtile="v1"]');
    assert.match(tile.textContent, /Couldn't search/);
    assert.match(tile.textContent, /Couldn't search ?Try again/); // UX-3 (L14): no "charged"
    assert.equal(tile.getAttribute('data-paid'), 'a new search');
    assert.ok(turns().some((t) => /couldn't be searched just now: Ignav didn't respond\. Tap its tile or ask me to try it again\./.test(t)));
    click(tile, 'Try again');
    await until(() => n === 2 && VS.list[1].state !== 'searching', 'searched once more');
    assert.equal(VS.list[1].state, 'empty', 'a real empty result after every check: "No plans fit"');
    assert.match($('#sec-versions [data-vtile="v1"]').textContent, /No plans fit/);
  } finally { x.dom.restore(); }
});

test('The main trip: a provider that failed says "We couldn\'t finish this search … You weren\'t charged" with Try again, which searches the same trip once more', async () => {
  const s = runSample(LISBON_TEXT, LISBON_DATES);
  const x = onResults({ sample: { brief: s.brief, result: { ...s.result, plans: [], search_failed: FAILED } } });
  try {
    const sec = document.getElementById('sec-plans');
    assert.match(sec.textContent, /We couldn't finish this search/);
    assert.match(sec.textContent, /Ignav didn't respond, so there was nothing to plan with\./);
    assert.doesNotMatch(sec.textContent, /fits every check|No plans fit/);
    const retry = sec.querySelector('[data-opretry]');
    assert.equal(retry.getAttribute('data-paid'), 'the search');
    click(retry, 'Try again');
    await until(() => x.searches.length === 1, 'the same trip searched once more');
    assert.equal(x.searches[0].destination.value, 'lisbon');
  } finally { x.dom.restore(); }
});
