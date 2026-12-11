// One page, one conversation (docs/design/one-page.md, north-star 1-4, and Kamal's round 2), behind
// ITINERA_ONE_PAGE. The page is drawn in tests/fake-dom.js with the local backend (sample data, no
// network); the chat's ask() is a stub that plays a scripted reply (actions as the server's tools make
// them). Flag off: the app is exactly today's (the other test files run it unchanged; the last test
// here checks the flag-off page has none of the one page in it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart, routeTestHtml } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { showApply, defaultArrangement, countControls, opRedirect, summaryItems, summaryHtml, OP_THEMES } from '../src/ui/onepage.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';
import { checkContrast, readTokens, contrastRatio, blend } from '../scripts/contrast.mjs';
import { artHtml, searchMarkSvg, ART_THEMES, ART_BASE, ART_ACCENTS } from '../src/ui/art.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };

// The one page's markup from app/page.tsx (flag on): the mark only in the header, the links in the footer.
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a><form class="signout"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';

/** The model's own decision for a trip described on the first page (plan_trip, ready to search), as the server's tool makes it. */
const PLAN_REPLY = { text: 'Let me read your trip.', heard: 'trip', actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }] };

/**
 * A backend: the local one (sample data, kept runs) with an optional scripted ask(), prefs, and spies.
 * With Ask live every message goes to the model (Kamal, 2026-11-22), the first words too: unless o.firstPage
 * is 'script', a trip described on the first page gets the model's plan_trip (recorded in `planned`) and the
 * script plays the rest.
 */
function backend(script = null, o = {}) {
  const b = localBackend(DATA, o.local || {});
  const searches = [];
  const search = b.search.bind(b);
  const searchOpts = [];
  b.search = (brief, opts, onProgress) => { searches.push(JSON.parse(JSON.stringify(brief))); searchOpts.push({ fresh: opts.fresh, compareTo: opts.compareTo }); return search(brief, opts, onProgress); };
  const asks = [];
  const planned = [];
  const prefsSaved = [];
  const reads = [];
  const read = b.read.bind(b);
  b.read = (text, today) => { reads.push(text); return read(text, today); };
  if (o.prefs !== undefined) { b.prefs = async () => o.prefs; b.savePrefs = async (p) => { prefsSaved.push(p); }; }
  if (script) {
    b.ask = async (body) => {
      if (o.firstPage !== 'script' && body.screen === 'home' && !body.brief && !body.run_id) {
        planned.push(body);
        return { ok: true, body: { parts: [{ text: PLAN_REPLY.text, source: 'our_data' }], cites: [], actions: PLAN_REPLY.actions, proposal: null, tools: ['plan_trip'], heard: PLAN_REPLY.heard } };
      }
      asks.push(body);
      const step = typeof script === 'function' ? script(body, asks.length - 1) : script[Math.min(asks.length - 1, script.length - 1)];
      return { ok: true, body: { parts: [{ text: step.text || 'Done.', source: step.source || 'our_data' }], cites: [], actions: step.actions || [], proposal: step.proposal || null, tools: [], ...(step.heard ? { heard: step.heard } : {}) } };
    };
  }
  return { b, searches, searchOpts, asks, planned, prefsSaved, reads };
}

/** Start the one page. o: width, reduce, script, state, theme (false: first visit, no theme kept), session (a tab's storage to carry over: a reload). */
function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  if (o.width) { window.innerWidth = o.width; globalThis.innerWidth = o.width; }
  if (o.reduce) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  if (o.theme !== false) localStorage.setItem('itinera.theme', o.theme || 'classic');
  for (const [k, v] of Object.entries(o.session || {})) sessionStorage.setItem(k, v);
  const be = o.backend || backend(o.script, o);
  const env = { data: DATA, backend: be.b, onePage: true };
  const { S } = onePageTestStart(env, hash, o.state || {});
  return { dom, S, ...be };
}

/** Type in the composer and press Enter. */
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const app = () => document.getElementById('app');
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const lastTurn = () => turns().at(-1) || '';
const state = () => document.getElementById('op').dataset.state;
const panel = () => document.getElementById('askPanel');
const widget = () => document.querySelector('#askLog .opqw');
const progress = () => [...document.querySelectorAll('.opprog .oppi')].map((li) => ({ name: li.querySelector('.oppn').textContent, now: li.classList.contains('now'), done: li.classList.contains('done'), pick: (li.querySelector('.oppk') || { textContent: '' }).textContent }));
const nowStep = () => (progress().find((x) => x.now) || {}).name;
const click = (el) => { assert.ok(el, 'the control'); el.click(); };
/** The date panel's own click handler (box.onclick). */
const dpClick = (sel) => { const dp = document.querySelector('#askLog .datepanel'); const t = dp.querySelector(sel); assert.ok(t, sel); dp.onclick({ target: t, stopPropagation() {} }); };
const storage = () => Object.fromEntries([...Array(sessionStorage.length).keys()].map((i) => [sessionStorage.key(i), sessionStorage.getItem(i === -1 ? '' : sessionStorage.key(i))]));
const datesQuestions = () => turns().filter((t) => /Which week|When are you going/.test(t)).length;

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
function onResults(hash = `#/trip/${RUN}`, o = {}) {
  const { brief, result } = o.two ? twoCity() : runSample(LISBON_TEXT, LISBON_DATES);
  return start(hash, { ...o, state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString(), ...(o.state || {}) } });
}
/** Results → the hotel step(s) → the plan, by the page's own buttons. */
function toPlan() {
  while (document.querySelector('#mixWrap [data-step]')) click(document.querySelector('#mixWrap [data-step]'));
  click(document.getElementById('mixReview'));
}
const step = (d, section = '', items = [], order = []) => ({ do: d, section, items, order });
const secOrder = () => [...document.getElementById('opSecs').children].filter((e) => !e.hidden).map((e) => e.dataset.sec);

// ---- The page and the conversation before the search -------------------------------------------

test('AC-N1/N2: empty → reading → asking → searching → results (step by step) → the plan, on one page; #app keeps its children', async () => {
  const { dom, searches } = start('#/');
  try {
    const shell = app().firstElementChild;
    assert.equal(shell.id, 'op');
    assert.equal(state(), 'empty');
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'the trip check');
    assert.equal(location.hash, '#/', 'no route change while asking');
    assert.equal(app().firstElementChild, shell);
    assert.match(lastTurn(), /Which week in early October/);
    assert.match(document.getElementById('opSumLine').textContent, /dates: to settle/);
    dpClick('[data-week="0"]'); // one of the 2 suggested ranges
    await until(() => searches.length === 1, 'the first search starts by itself');
    await until(() => state() === 'results', 'the results');
    assert.equal(app().firstElementChild, shell);
    assert.match(location.hash, /^#\/trip\/[0-9a-f-]{36}$/, 'the run id replaces #/');
    toPlan();
    await until(() => state() === 'plan', 'the plan');
    assert.equal(app().firstElementChild, shell);
    for (const id of ['plans', 'journey', 'flight', 'stay', 'costs']) assert.ok(document.getElementById(`sec-${id}`), id);
    assert.ok(document.getElementById('bookBtn'), 'Book');
    assert.equal(searches.length, 1, 'one search');
  } finally { dom.restore(); }
});

test('Round 2 (1): before the first search the conversation sits in the middle of the page; it docks once the search starts (desktop and phone)', async () => {
  for (const width of [1440, 390]) {
    const { dom } = start('#/', { width });
    try {
      assert.equal(panel().parentNode.id, 'opChatSlot', `${width}: centred in the page`);
      assert.ok(panel().classList.contains('opcentered') && !panel().classList.contains('opdocked') && !panel().classList.contains('opbar'));
      send(LISBON_TEXT);
      await until(() => state() === 'asking', 'asking');
      assert.equal(panel().parentNode.id, 'opChatSlot', `${width}: still centred while asking`);
      dpClick('[data-week="1"]');
      await until(() => state() === 'searching' || state() === 'results', 'the search');
      assert.equal(panel().parentNode, document.body, `${width}: docked once the search starts`);
      assert.ok(panel().classList.contains(width >= 1100 ? 'opdocked' : 'opbar'));
      await until(() => state() === 'results', 'results');
    } finally { dom.restore(); }
  }
  assert.match(css, /\.askp\.opchat\.opcentered\{position:relative/);
  assert.match(css, /\.askp\.opdocked\{top:0;right:0;bottom:0;width:var\(--ask-w\)/);
  assert.match(css, /body\.opdock \.page\{margin-right:var\(--ask-w\)\}/);
  assert.match(css, /\.opscroll\{overflow-x:auto;[^}]*position:relative\}/);
});

test('Round 2 (1): the questions are the existing components inside the chat: dates (2 ranges + the calendar), nights split, between the cities (+ "Let\'s discuss it in chat"), travelers', async () => {
  const dates = start('#/');
  try {
    send(LISBON_TEXT);
    await until(() => widget(), 'the dates component');
    assert.equal(widget().querySelectorAll('.dp-week').length >= 2, true, 'the suggested ranges');
    assert.ok(widget().querySelector('[data-mode="cal"]'), 'and the calendar');
    assert.equal(document.querySelectorAll('#opSecs button').length, 0, 'nothing to tap on the page itself');
  } finally { dates.dom.restore(); }
  const multi = start('#/', { local: { multiCity: true } });
  try {
    send('From Seattle to Lisbon and Porto, Mar 3 to Mar 10 2027, 2 adults.');
    await until(() => widget(), 'a 2-city question');
    const seen = new Set();
    for (let i = 0; i < 3 && widget(); i++) {
      const w = widget();
      const t = lastTurn();
      seen.add(t);
      if (/get from|between/i.test(t)) assert.ok(w.querySelector('[data-opdiscuss]') && /Let's discuss it in chat/.test(w.textContent), 'the extra option');
      const b = w.querySelector('button[data-opt], button[data-city]');
      if (!b) break;
      click(b);
      await tick(5);
    }
    assert.ok([...seen].some((t) => /nights/i.test(t)), `the nights split was asked: ${[...seen]}`);
  } finally { multi.dom.restore(); }
  const who = start('#/');
  try {
    send('A week in Lisbon from Seattle Oct 4 to Oct 11 2027 with the family.');
    await until(() => state() === 'asking' || state() === 'searching' || state() === 'results', 'read');
    if (state() === 'asking') assert.ok(widget() && widget().querySelector('button, input'), 'a component for the question');
  } finally { who.dom.restore(); }
});

// ---- Round 2 (2): answers stick ------------------------------------------------------------------

test('Round 2 (2): dates answered in words, by a range, or on the calendar are never asked again: later turns and after a reload', async () => {
  const ways = {
    words: async (be) => { send('the week of Oct 4, 7 nights'); await until(() => be.asks.length === 1, 'the chat'); },
    range: async () => dpClick('[data-week="0"]'),
    calendar: async () => {
      dpClick('[data-mode="cal"]');
      const days = [...document.querySelectorAll('#askLog .datepanel [data-day]:not([disabled])')];
      const start = days.find((d) => d.getAttribute('data-day') >= '2027-10-04') || days[5];
      dpClick(`[data-day="${start.getAttribute('data-day')}"]`);
      const end = [...document.querySelectorAll('#askLog .datepanel [data-day]:not([disabled])')].find((d) => d.getAttribute('data-day') > start.getAttribute('data-day') && d.getAttribute('data-day') >= '2027-10-09');
      dpClick(`[data-day="${end.getAttribute('data-day')}"]`);
      const use = document.querySelector('#askLog .datepanel [data-use]');
      if (use) dpClick('[data-use]');
    },
  };
  for (const [how, answer] of Object.entries(ways)) {
    // A traveler with two open questions (from, dates), so the trip check goes on after the dates.
    const script = (body) => (body.message.startsWith('the week')
      ? { text: 'Oct 4 – 11 it is.', actions: [{ type: 'brief', what: 'Oct 4 – 11', ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-11' } }] }] }
      : { text: 'Noted.', actions: [] });
    const run = start('#/', { script });
    let saved;
    try {
      send('A week in Lisbon in early October, the two of us.');
      await until(() => state() === 'asking', 'asking');
      // From first, then the dates.
      assert.equal(lastTurn(), 'Where are you flying from?');
      click(widget().querySelector('[data-city="seattle"]'));
      await until(() => /Which week/.test(lastTurn()), `${how}: the dates question`);
      await answer(run);
      await until(() => run.searches.length === 1, `${how}: settled, the search starts`);
      assert.equal(datesQuestions(), 1, `${how}: asked once`);
      assert.ok(run.S.brief.dates.start && run.S.brief.dates.end, how);
      saved = storage();
    } finally { run.dom.restore(); }
    assert.ok(saved['itinera.op.draft'] || saved[`itinera.ask.home`], `${how}: kept in the tab`);
  }
});

test('Round 2 (2): a reply that only talks still settles the answer (read with the trip), and a reload of the draft does not ask again', async () => {
  const be = backend((body) => ({ text: 'Lovely, Oct 4 to 11.', actions: [] })); // the model did not call its tool
  const one = start('#/', { backend: be });
  let saved;
  try {
    send('A week in Lisbon in early October, the two of us.');
    await until(() => /flying from/.test(lastTurn()), 'from');
    click(widget().querySelector('[data-city="seattle"]'));
    await until(() => /Which week/.test(lastTurn()), 'dates');
    saved = storage();
    send('Oct 4 to Oct 11 2027');
    await until(() => be.searches.length === 1, 'the words were read with the trip; the search starts');
    assert.equal(datesQuestions(), 1);
    assert.equal(be.asks[0].trip_check.answered.includes('origin'), true, 'the model is told what is answered');
    assert.deepEqual(be.asks[0].trip_check.open.map((q) => q.id), ['dates']);
  } finally { one.dom.restore(); }
  // A reload while the dates are being asked: the draft comes back; from is not asked again, the dates question once.
  const again = start('#/', { session: saved });
  try {
    assert.equal(state(), 'asking');
    assert.equal(again.S.brief.origin.value, 'seattle');
    assert.equal(turns().filter((t) => /flying from/.test(t)).length, 1, 'from is not asked again');
    assert.equal(datesQuestions(), 1, 'the open question is shown once, not repeated');
    assert.ok(widget(), 'with its component');
  } finally { again.dom.restore(); }
});

// ---- After the search: the picks, one step at a time (Kamal, round 2) ---------------------------

test('Round 2: step by step: Flights → the city\'s hotel → Your plan; each step appears after the one before; the progress bar shows the picks', () => {
  const { dom } = onResults();
  try {
    assert.deepEqual(progress().map((x) => x.name), ['Flights', 'Lisbon hotel', 'Your plan']);
    assert.equal(nowStep(), 'Flights');
    assert.ok(document.querySelector('#mixWrap #mfH'), 'the flight cards');
    assert.equal(document.querySelector('#mixWrap #mhH'), null, 'no hotel step yet');
    // UX-1 (H2): the bar's button is the next step (never a greyed "See your plan" with no reason).
    assert.ok(!document.getElementById('mixReview').disabled);
    assert.equal(document.getElementById('mixReview').textContent, 'Continue to the Lisbon hotel →');
    click(document.querySelector('#mixWrap [data-step="hotel"]'));
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.ok(document.querySelector('#mixWrap #mhH'), 'the hotel step, with its categories');
    assert.match(progress()[0].pick, /\$/, 'the flight pick in one line');
    assert.equal(document.querySelector('#mixWrap #mfH'), null, 'the flight step folded into the bar');
    click(document.getElementById('mixReview'));
    assert.equal(state(), 'plan');
    assert.equal(nowStep(), 'Your plan');
    assert.ok(progress().slice(0, 2).every((x) => x.done && x.pick));
  } finally { dom.restore(); }
});

test('Round 2: a 2-city trip: Flights · Lisbon hotel · Porto hotel · Your plan, one city per step', () => {
  const { dom } = onResults(`#/trip/${RUN}`, { two: true });
  try {
    assert.deepEqual(progress().map((x) => x.name), ['Flights', 'Lisbon hotel', 'Porto hotel', 'Your plan']);
    click(document.querySelector('#mixWrap [data-step="hotel0"]'));
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.ok(document.querySelector('#mixWrap #mhH0') && !document.querySelector('#mixWrap #mhH1'));
    click(document.querySelector('#mixWrap [data-step="hotel1"]'));
    assert.equal(nowStep(), 'Porto hotel');
    assert.ok(document.querySelector('#mixWrap #mhH1') && !document.querySelector('#mixWrap #mhH0'));
    assert.ok(!document.getElementById('mixReview').disabled);
  } finally { dom.restore(); }
});

test('Round 2: going back by chat: "actually show me other flights" from the Porto hotel step → Flights; the hotel picks are kept; undo returns', async () => {
  const script = (body) => (/undo/.test(body.message)
    ? { text: 'Back to the Porto hotel.', actions: [{ type: 'undo', what: 'Undid' }] }
    : { text: 'Here are the flights again.', actions: [{ type: 'go', what: 'Back to the flights', place: 'flights', view: '' }] });
  const { dom, S, asks } = onResults(`#/trip/${RUN}`, { two: true, script });
  try {
    click(document.querySelector('#mixWrap [data-step="hotel0"]'));
    click(document.querySelector('#mixWrap [data-step="hotel1"]'));
    const picks = [...S.mix.s];
    assert.equal(nowStep(), 'Porto hotel');
    send('actually show me other flights');
    await until(() => nowStep() === 'Flights', 'the flights again');
    assert.equal(asks[0].picked.open_step, 'hotel_porto', 'the model knew the step');
    assert.deepEqual(S.mix.s, picks, 'hotel picks kept (they still fit)');
    assert.ok(document.querySelector('#mixWrap #mfH0'));
    send('undo that');
    await until(() => nowStep() === 'Porto hotel', 'undo returns to the step');
    // From the plan too: a step reopens the picks.
    click(document.getElementById('mixReview'));
    assert.equal(state(), 'plan');
    send('show me other flights');
    await until(() => state() === 'results' && nowStep() === 'Flights', 'from the plan back to the flights');
  } finally { dom.restore(); }
});

// ---- Round 2 (2b): the final plan keeps everything the Plan page has -------------------------------

function planFacts(root) {
  const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
  const pick = (sel) => [...root.querySelectorAll(sel)].map(text).filter(Boolean);
  return {
    headings: pick('h3, h4, h5'),
    fields: pick('dt'),
    parts: ['.tbar', '.tripstrip', '.tdsect', '.tcal', '#pFlight', '.tline', '.ffacts', '#pStay', '.sfacts', '.brk', '#byg', '.handoff, .hoblk, .bstep', '#book', '#bookBtn', '.pbar', '.shmenu, .shbtn, [data-copy]', '.r13'].filter((s) => root.querySelector(s)),
    links: [...root.querySelectorAll('a[href^="http"]')].map((a) => a.getAttribute('href')),
  };
}

test('Round 2: the one page\'s final plan has every heading, field, part and link of the classic Plan page (same sample trip)', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const classic = installFakeDom('<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>');
  askReset();
  let want;
  try {
    routeTestHtml({ data: DATA, backend: localBackend(DATA) }, `#/trip/${RUN}/plan/cheapest`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true });
    want = planFacts(document.getElementById('app'));
  } finally { classic.restore(); }
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`);
  try {
    const got = planFacts(document.getElementById('op'));
    const missing = (k) => want[k].filter((x) => !got[k].includes(x));
    assert.deepEqual(missing('headings'), [], 'headings');
    assert.deepEqual(missing('fields'), [], 'fields');
    assert.deepEqual(missing('parts'), [], 'parts');
    assert.deepEqual(missing('links'), [], 'links');
    assert.ok(want.headings.length > 8 && want.parts.length > 8, 'the comparison has teeth');
  } finally { dom.restore(); }
});

// ---- Round 2 (3): themes ---------------------------------------------------------------------------

test('Round 2 (3): first visit asks for a theme (a calm grid of 4–5 cards, one radio group); the pick applies, is kept per user and in the tab; "change theme" brings the picker back', async () => {
  const be = backend((body) => ({ text: 'Here are the looks.', actions: [{ type: 'go', what: 'Opened the theme picker', place: 'theme', view: '' }] }), { prefs: null });
  const { dom, prefsSaved } = start('#/', { theme: false, backend: be });
  try {
    await until(() => widget() && widget().querySelector('.opthemes'), 'the picker');
    const cards = widget().querySelectorAll('.opthc');
    assert.ok(cards.length >= 4 && cards.length <= 5);
    assert.equal(new Set([...widget().querySelectorAll('input[type="radio"]')].map((r) => r.getAttribute('name'))).size, 1, 'one radio group');
    for (const c of cards) assert.ok(c.querySelector('.opthf').textContent.length > 5, 'a one-line feel');
    const coastal = widget().querySelector('input[value="coastal"]');
    coastal.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(document.documentElement.dataset.opTheme, 'coastal');
    assert.equal(localStorage.getItem('itinera.theme'), 'coastal');
    await until(() => prefsSaved.length === 1, 'saved for the user');
    assert.deepEqual(prefsSaved[0], { theme: 'coastal' });
    assert.match(lastTurn(), /Coastal it is/);
    assert.ok(document.querySelector('#askLog .opav') && /🌊/.test(document.querySelector('#askLog .opav').textContent), 'the themed avatar');
    send(LISBON_TEXT); // the trip starts; then the theme can be changed by asking
    await until(() => state() === 'asking', 'asking');
    send('change theme');
    await until(() => widget() && widget().querySelector('.opthemes'), 'the picker again');
  } finally { dom.restore(); }
  // A user who picked before (on another device): the store's theme, no picker.
  const back = start('#/', { theme: false, prefs: { theme: 'alpine' } });
  try {
    await until(() => document.documentElement.dataset.opTheme === 'alpine', 'the user\'s theme');
    assert.equal(document.querySelector('.opthemes'), null);
  } finally { back.dom.restore(); }
});

test('Round 2 (3): each theme keeps text contrast ≥ 4.5:1 in light and dark (the accent is decoration only)', () => {
  assert.deepEqual(OP_THEMES.map((t) => t.id), ['classic', 'coastal', 'alpine', 'desert', 'city']);
  for (const t of OP_THEMES) assert.ok(t.emoji && t.loading && t.feel, t.id);
  assert.deepEqual(checkContrast(css).filter((x) => !x.ok), []);
  const tok = readTokens(css);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    for (const id of ['coastal', 'alpine', 'desert', 'city']) {
      // The tint is the theme's token mixed into transparent at a few percent (tokens only, so dark follows).
      const m = new RegExp(`\\[data-op-theme="${id}"\\]\\{[^}]*--op-tint:color-mix\\(in srgb,var\\(--th-${id}\\) (\\d+)%,transparent\\)`).exec(css);
      assert.ok(m, `${id} tint`);
      const tk = (k) => T[k] || T[`--${k}`];
      const hex = tk(`th-${id}`);
      assert.ok(hex, `${id} ${mode} token`);
      for (const surface of [tk('sheet'), tk('sheet-2')]) {
        const bg = blend(hex, surface, Number(m[1]) / 100);
        for (const fg of [tk('ink'), tk('ash')]) assert.ok(contrastRatio(fg, bg) >= 4.5, `${id} ${mode}: ${fg} on ${bg} = ${contrastRatio(fg, bg).toFixed(2)}`);
      }
    }
  }
  assert.doesNotMatch(css, /[^-]color:var\(--op-accent\)/, 'no text in the accent colour');
});

// ---- The earlier ACs (north-star 1-4) on the new flow ------------------------------------------------

test('AC-N3: the page itself adds no control before the plan beyond the step\'s own (the components live in the chat)', async () => {
  const { dom } = start('#/', { width: 1440 });
  try {
    const outside = () => countControls(document.getElementById('opSecs')).count + countControls(document.querySelector('header.site')).count;
    // Kamal, round 6 (5): the start page also has the quiet look switch in the header (its list is closed).
    assert.equal(outside(), 2, 'the mark and the look switch');
    send('A week in Lisbon in early October, the two of us.');
    await until(() => state() === 'asking', 'asking');
    assert.equal(outside(), 1, 'past the start page, the mark only');
    assert.ok(countControls(widget()).count >= 1, 'the question\'s own choices, in the chat');
  } finally { dom.restore(); }
});

test('AC-N5: one question per turn, ≤ 3; a reply answering two settles both; "you pick" is marked as our guess', async () => {
  const two = start('#/', { script: [{ text: 'Seattle, the week of Oct 5.', actions: [{ type: 'brief', what: 'From Seattle; Oct 5 – 12', ops: [{ field: 'origin', value: 'seattle' }, { field: 'dates', value: { start: '2027-10-05', end: '2027-10-12' } }] }] }] });
  try {
    send('A week in Lisbon in early October, the two of us.');
    await until(() => state() === 'asking', 'asking');
    assert.equal(lastTurn(), 'Where are you flying from?');
    send('From Seattle, and the second week');
    await until(() => two.searches.length === 1, 'both settled, the search starts');
    assert.equal(two.searches[0].origin.value, 'seattle');
    assert.equal(two.searches[0].dates.start, '2027-10-05');
  } finally { two.dom.restore(); }
  const pick = start('#/', { script: [{ text: 'I picked Oct 1 – 8.', actions: [{ type: 'brief', what: 'Oct 1 – 8', guessed: true, ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }] }] }] });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    send('you pick');
    await until(() => pick.searches.length === 1, 'the search');
    const guess = [...document.querySelectorAll('#opSumLine .op-guess')].map((x) => x.textContent);
    assert.ok(guess.some((t) => /Oct 1/.test(t)), `dates marked as our guess: ${guess}`);
  } finally { pick.dom.restore(); }
});

test('AC-N6: the first search starts with no tap; a later trip change only proposes, and searches after the typed yes', async () => {
  const PROP = '33333333-2222-4333-8444-555555555555';
  const { dom, searches } = start('#/', { script: (body) => {
    if (body.message === 'make it 5 nights') return { text: 'Search again with 5 nights?', proposal: { id: PROP, chips: ['7 → 5 nights'] } };
    if (body.message === 'yes') return { text: 'Searching again.', actions: [{ type: 'search', what: '7 → 5 nights', proposal_id: PROP, ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }] }] };
    return { text: 'Settled.', actions: [{ type: 'brief', what: 'Oct 4 – 11', ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-11' } }] }] };
  } });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    send('Oct 4');
    await until(() => state() === 'results', 'results');
    assert.equal(searches.length, 1);
    send('make it 5 nights');
    await until(() => /Search again with 5 nights/.test(lastTurn()), 'the proposal');
    assert.equal(searches.length, 1, 'a proposal is not a search');
    send('yes');
    await until(() => searches.length === 2, 'the yes runs it');
  } finally { dom.restore(); }
});

test('AC-N7: the summary line is read-only (no tab stop)', async () => {
  const { dom } = start('#/');
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    assert.equal(countControls(document.getElementById('sec-summary')).count, 0);
  } finally { dom.restore(); }
  assert.equal(summaryHtml(summaryItems([{ id: 'route', text: 'Seattle → Lisbon', mark: 'read' }, { id: 'travelers', text: '2 adults', mark: 'inferred' }], [{ id: 'dates' }])),
    '<span class="opsi op-set">Seattle → Lisbon</span><span class="opsep" aria-hidden="true">·</span><span class="opsi op-guess">2 adults<span class="sr"> (our guess)</span></span><span class="opsep" aria-hidden="true">·</span><span class="opsi op-open"><span class="opdot" aria-hidden="true"></span>dates: to settle</span>');
});

test('AC-N8: a plan chosen by words opens the plan page and URL; Back returns to the picks', async () => {
  const { result } = runSample(LISBON_TEXT, LISBON_DATES);
  const middle = result.plans[1].key;
  const { dom } = onResults(`#/trip/${RUN}`, { script: [{ text: 'The middle one.', actions: [{ type: 'choose', what: 'Plan', kind: 'plan', id: middle }] }] });
  try {
    send('the middle one');
    await until(() => state() === 'plan', 'the plan');
    assert.equal(location.hash, `#/trip/${RUN}/plan/${middle}`);
    location.hash = `#/trip/${RUN}`;
    window.listeners.hashchange.forEach((f) => f());
    assert.equal(state(), 'results');
  } finally { dom.restore(); }
});

// ---- show() ---------------------------------------------------------------------------------------

const PAGE_CTX = { present: ['plans', 'journey', 'flight', 'stay', 'costs', 'before-you-go'], available: ['flights-all', 'hotels-all', 'checks'], refOk: (r) => ['flight:f1', 'flight:f2', 'hotel:h1', 'hotel:h2', 'plan:cheapest'].includes(r), cities: { lisbon: 'Lisbon' }, canBook: true };
const PAGE_2 = { ...PAGE_CTX, present: ['plans', 'journey', 'flight-1', 'flight-2', 'flight-3', 'stay-lisbon', 'stay-porto', 'costs'], available: ['flights-all-1', 'hotels-all-porto', 'checks'], cities: { lisbon: 'Lisbon', porto: 'Porto' } };

test('AC-N9: every `do` changes the arrangement as §6 says, and only it', () => {
  for (const page of [PAGE_CTX, PAGE_2]) {
    const d = defaultArrangement(page.present);
    const stay = page.present.find((x) => x.startsWith('stay'));
    const hotels = page.available.find((x) => x.startsWith('hotels-all'));
    const hotelsAfter = page.present.includes(`stay-${hotels.slice(11)}`) ? `stay-${hotels.slice(11)}` : stay;
    const cases = [
      [step('focus', stay), (r) => r.focus === stay],
      [step('scroll_to', 'costs'), (r) => r.scroll === 'costs' && !r.focus],
      [step('expand', hotels), (r) => r.arr.open.includes(hotels) && r.arr.order.indexOf(hotels) === r.arr.order.indexOf(hotelsAfter) + 1],
      [step('collapse', 'journey'), (r) => r.arr.collapsed.includes('journey')],
      [step('hide', 'costs'), (r) => r.arr.hidden.includes('costs')],
      [step('unhide', 'costs'), (r) => !r.arr.hidden.includes('costs')],
      [step('reorder', '', [], [stay, 'plans']), (r) => r.arr.order[0] === stay && r.arr.moved.includes(stay)],
      [step('compare', '', ['hotel:h1', 'hotel:h2']), (r) => r.arr.open.includes('compare') && r.focus === 'compare'],
      [step('reset'), (r) => r.arr.order.join() === d.order.join() && !r.arr.hidden.length],
    ];
    for (const [s, ok] of cases) { const r = showApply(d, [s], page); assert.ok(r.ok && ok(r), `${s.do}: ${JSON.stringify(r)}`); }
  }
});

test('AC-N9: on the page, show changes the view only (total, summary, URL unchanged; no search)', async () => {
  const { dom, searches } = onResults(`#/trip/${RUN}/plan/cheapest`, { script: [{ text: 'Moved the stay up.', actions: [{ type: 'show', what: 'Moved Stay up', steps: [step('reorder', '', [], ['stay', 'plans'])] }] }] });
  try {
    const before = { total: document.getElementById('tot').textContent, hash: location.hash, sum: document.getElementById('opSumLine').textContent };
    send('put the hotel first');
    await until(() => secOrder()[0] === 'stay', 'the reorder');
    assert.equal(document.getElementById('tot').textContent, before.total);
    assert.equal(document.getElementById('opSumLine').textContent, before.sum);
    assert.equal(location.hash, before.hash);
    assert.equal(searches.length, 0);
  } finally { dom.restore(); }
});

test('AC-N10: unknown ids, fixed sections only, mixed kinds and > 3 steps are refused; fixed lines named in a reorder are ignored', () => {
  const d = defaultArrangement(PAGE_CTX.present);
  for (const steps of [[step('hide', 'hotels-in-rome')], [step('hide', 'summary')], [step('reorder', '', [], ['status', 'summary'])], [step('reorder', '', [], ['stay', 'nowhere'])], [step('compare', '', ['flight:f1', 'hotel:h1'])],
    [step('focus', 'journey'), step('focus', 'costs')], [step('hide', 'costs'), step('hide', 'journey'), step('hide', 'stay'), step('hide', 'flight')], [step('hide', 'book')], [step('dance', 'plans')]]) {
    assert.equal(showApply(d, steps, PAGE_CTX).ok, false, JSON.stringify(steps));
  }
  assert.deepEqual(showApply(d, [step('reorder', '', [], ['summary', 'status', 'stay', 'plans'])], PAGE_CTX).arr.order.slice(0, 2), ['stay', 'plans']);
});

test('AC-N11/N12: undo restores the arrangement exactly; reset restores the default; changes are said and marked', async () => {
  const script = [
    { text: 'Showing nonstop flights only.', actions: [{ type: 'filter', what: 'Showing nonstop only', view: { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 } }] },
    { text: 'Put Stay first and hid Before you go.', actions: [{ type: 'show', what: 'Moved Stay up; Hid Before you go', steps: [step('reorder', '', [], ['stay']), step('hide', 'before-you-go')] }] },
    { text: 'Put it back.', actions: [{ type: 'undo', what: 'Undid the arrangement' }] },
    { text: 'The page is back to its usual order.', actions: [{ type: 'show', what: 'Reset', steps: [step('reset')] }] },
  ];
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { script });
  try {
    const d0 = secOrder();
    send('only nonstop');
    await until(() => document.getElementById('sec-flights-all'), 'flights-all opens with the filter');
    assert.match(document.querySelector('#sec-flights-all .opfrom').textContent, /^Nonstop only · from the chat$/);
    const withFilter = secOrder();
    send('put the hotel first and hide the checklist');
    await until(() => secOrder()[0] === 'stay', 'the show');
    assert.match(document.getElementById('sec-status').textContent, /Hidden at your request: Before you go\./);
    assert.match(document.querySelector('#sec-stay .opfrom').textContent, /Moved up · from the chat/);
    send('undo that');
    await until(() => secOrder().join() === withFilter.join(), 'undo restores exactly');
    send('reset the page');
    await until(() => secOrder().join() === d0.join(), 'reset');
  } finally { dom.restore(); }
});

test('AC-N13/N14: at most one scroll per reply; reduced motion: no glide, no smooth scroll, a static highlight', async () => {
  for (const reduce of [false, true]) {
    const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { reduce, script: [{ text: 'Here is the stay.', actions: [{ type: 'show', what: 'Showed Stay', steps: [step('focus', 'stay'), step('expand', 'checks')] }] }] });
    try {
      // A page with layout: the stay 1,400 px down a 6,000 px page.
      document.documentElement.getClientRects = () => [{}];
      window.requestAnimationFrame = (fn) => realSetTimeout(() => fn(performance.now()), 4); // a ref'd timer (Node 22 ends a test waiting only on unref'd ones)
      Object.defineProperty(document.documentElement, 'scrollHeight', { value: 6000, configurable: true });
      const stay = document.getElementById('sec-stay');
      stay.getBoundingClientRect = () => ({ top: 1400 - window.scrollY, bottom: 1800 - window.scrollY, height: 400, width: 700, left: 0, right: 700 });
      const scrolls = [];
      const animations = [];
      window.scrollTo = (a, b) => { const o = typeof a === 'object' ? a : { top: b }; scrolls.push(o); window.scrollY = o.top; };
      window.scrollBy = (a, b) => scrolls.push({ by: b });
      for (const el of document.querySelectorAll('.opsec')) el.animate = () => { animations.push(el.dataset.sec); return { finished: Promise.resolve(), cancel() {} }; };
      send('show me the hotel');
      await until(() => document.querySelector('.ophl, .ophls'), 'the highlight');
      // Backlog 3: one calm scroll (a short ease-out glide of our own, never the browser's smooth scroll), to
      // one place: the stay just under the pinned strip. Reduced motion: one jump there.
      const target = 1400 - 64;
      await until(() => scrolls.length && scrolls.at(-1).top === target, 'the scroll lands');
      assert.ok(scrolls.every((x) => x.behavior !== 'smooth' && x.by === undefined), JSON.stringify(scrolls));
      assert.ok(scrolls.every((x, i) => i === 0 || x.top >= scrolls[i - 1].top), 'one way only: toward the stay');
      if (reduce) { assert.equal(scrolls.length, 1, JSON.stringify(scrolls)); assert.deepEqual(animations, []); } else assert.ok(scrolls.length > 1, 'it glides');
    } finally { dom.restore(); }
  }
});

test('AC-N16: #/trip/<id> and #/trip/<id>/plan/<key> open from the store with 0 searches and the opener line', async () => {
  const first = start('#/');
  let runId;
  let keep;
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'results', 'a run');
    runId = /#\/trip\/([0-9a-f-]{36})/.exec(location.hash)[1];
    keep = first.b;
  } finally { first.dom.restore(); }
  for (const hash of [`#/trip/${runId}`, `#/trip/${runId}/plan/cheapest`]) {
    const be = { b: keep, searches: [], asks: [], prefsSaved: [] };
    const search = keep.search;
    keep.search = (...a) => { be.searches.push(a[0]); return search(...a); };
    const { dom } = start(hash, { backend: be });
    try {
      await until(() => ['results', 'plan'].includes(state()), 'opened');
      assert.equal(state(), hash.includes('/plan/') ? 'plan' : 'results');
      assert.equal(be.searches.length, 0);
      assert.match(lastTurn(), /^Your Lisbon trip from \w+ \d+\. Prices checked .+ ago\. Ask anything, or say what to change\.$/);
    } finally { dom.restore(); keep.search = search; }
  }
});

test('AC-N17: old routes go to their one-page place, with no search', () => {
  assert.equal(opRedirect('#/trip', null), '#/');
  assert.equal(opRedirect('#/plans', RUN), `#/trip/${RUN}`);
  assert.equal(opRedirect('#/plan/fastest', RUN), `#/trip/${RUN}/plan/fastest`);
  for (const h of ['#/', `#/trip/${RUN}`, '#/trips', '#/how', '#/about']) assert.equal(opRedirect(h, RUN), null, h);
  const { dom, searches } = onResults('#/plans');
  try {
    assert.equal(location.hash, `#/trip/${RUN}`);
    assert.equal(state(), 'results');
    assert.equal(searches.length, 0);
  } finally { dom.restore(); }
});

test('AC-N18: "/" focuses the composer; Esc moves focus to the section last shown', async () => {
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { script: [{ text: 'Here.', actions: [{ type: 'show', what: 'Showed costs', steps: [step('focus', 'costs')] }] }] });
  try {
    const slash = new Event('keydown', { bubbles: true }); slash.key = '/'; slash.target = document.body;
    document.dispatchEvent(slash);
    assert.equal(document.activeElement.id, 'askIn');
    send('the costs');
    await until(() => document.querySelector('.ophl'), 'shown');
    const esc = new Event('keydown', { bubbles: true }); esc.key = 'Escape';
    document.getElementById('askIn').dispatchEvent(esc);
    assert.equal(document.activeElement.id, 'sec-costs');
  } finally { dom.restore(); }
});

test('AC-N19: Book opens today\'s drawer with the same handoff links; nothing on the page books or charges', () => {
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`);
  try {
    const book = document.getElementById('book');
    assert.ok(book.inert);
    document.getElementById('bookBtn').click();
    assert.ok(book.classList.contains('open'));
    assert.ok(book.querySelectorAll('a[href^="http"]').length >= 2);
    assert.doesNotMatch(app().innerHTML, /\/api\/(book|pay|charge)/);
  } finally { dom.restore(); }
});

test('share by asking: the link is copied (desktop) and said in the chat; on a phone, the link to copy', async () => {
  for (const [width, re] of [[1440, /Link copied\. Anyone signed in to Itinera can open it\./], [390, /Here is the link: http:\/\/localhost\/#\/trip\//]]) {
    const { dom } = onResults(`#/trip/${RUN}`, { width, script: [{ text: 'Here is your link.', actions: [{ type: 'share', what: 'Shared the link' }] }] });
    try {
      navigator.clipboard.writeText = async () => {};
      send('share this');
      await until(() => re.test(lastTurn()), 'the share line');
    } finally { dom.restore(); }
  }
});

test('AC-N1: flag off, the page is today\'s: Home\'s box and Plan it; nothing of the one page', () => {
  const dom = installFakeDom('<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>');
  askReset();
  try {
    const html = routeTestHtml({ data: DATA, backend: localBackend(DATA) }, '#/', {});
    assert.match(html, /id="planIt"/);
    assert.doesNotMatch(html, /id="op"|opmain|opsec|opprog/);
    assert.equal(document.documentElement.dataset.onePage, undefined);
  } finally { dom.restore(); }
  const page = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
  assert.match(page, /\{onePage \? null : <nav aria-label="Site"><a href="#\/trips">Your trips<\/a><a href="#\/how">How we pick<\/a><a href="#\/about">About<\/a><\/nav>\}/);
});

// ---- Round 2 (A) and (B), Kamal's acceptance points ----------------------------------------------

test('Round 2 (A): the chat stays live while the search runs: a question is answered, a change is only proposed, and the typed yes restarts the search (the running one is dropped)', async () => {
  const PROP = '44444444-2222-4333-8444-555555555555';
  const script = (body) => {
    if (body.message === 'is Lisbon walkable?') return { text: 'Yes, central Lisbon is compact but hilly.', source: 'general' };
    if (body.message === 'make it 5 nights') return { text: 'Search again with 5 nights?', proposal: { id: PROP, chips: ['7 → 5 nights'] } };
    if (body.message === 'yes') return { text: 'Starting again.', actions: [{ type: 'search', what: '7 → 5 nights', proposal_id: PROP, ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }] }] };
    return { text: 'Noted.' };
  };
  const { dom, searches, asks, S } = start('#/', { script });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'searching', 'the search runs');
    const box = document.getElementById('askIn');
    assert.ok(!box.disabled && !box.hasAttribute('disabled'), 'the input is never disabled during a search');
    send('is Lisbon walkable?');
    await until(() => asks.length === 1, 'answered');
    assert.equal(asks[0].searching, true, 'the model is told the search is running');
    assert.equal(state(), 'searching', 'a question changes nothing');
    send('make it 5 nights');
    await until(() => asks.length === 2 && /Search again/.test(lastTurn()), 'a proposal');
    assert.equal(searches.length, 1, 'no search without the yes');
    send('yes');
    await until(() => searches.length === 2, 'the yes restarts the search');
    await until(() => state() === 'results', 'results');
    assert.equal(S.brief.dates.end, '2027-10-09', 'the results are the new search\'s');
  } finally { dom.restore(); }
});

test('Round 2 (B): the steps bar is its own sticky strip at the top of the page column, outside the sections, in every step and on the plan', async () => {
  const { dom } = onResults(`#/trip/${RUN}`, { script: [{ text: 'Moved.', actions: [{ type: 'show', what: 'Moved', steps: [step('expand', 'checks')] }] }] });
  try {
    const bar = document.getElementById('opProg');
    assert.equal(bar.parentNode.id, 'op', 'a strip of the page itself');
    assert.ok(!bar.hidden && bar.querySelector('.opprog'));
    assert.equal(document.querySelector('#opSecs .opprog'), null, 'not inside a section the AI can move');
    click(document.querySelector('#mixWrap [data-step="hotel"]'));
    assert.ok(!document.getElementById('opProg').hidden && nowStep() === 'Lisbon hotel');
    send('what did you check?');
    await until(() => document.getElementById('sec-checks'), 'an arrangement');
    assert.equal(document.getElementById('opProg').parentNode.id, 'op', 'unmoved by show');
    click(document.getElementById('mixReview'));
    assert.equal(state(), 'plan');
    assert.ok(!document.getElementById('opProg').hidden && nowStep() === 'Your plan');
  } finally { dom.restore(); }
  const pre = start('#/');
  try { assert.ok(document.getElementById('opProg').hidden, 'no steps before the results'); } finally { pre.dom.restore(); }
  assert.match(css, /\.opprogw\{position:sticky;top:var\(--op-sum-h,0px\);z-index:5;background:var\(--bg\)/);
  assert.match(css, /\.opsum\{position:sticky;top:0;z-index:6/, 'the summary above it on wide screens');
  assert.match(css, /@media \(max-width:640px\)\{\.opsum\{position:static\}/, 'phones pin only the steps bar');
});

// ---- Polish round (north-star #5, docs/design/polish-findings.md; desktop) ------------------------

test('Polish #6: the summary shows what was said, guesses and open items; never a default or a raw field id; a label never breaks', () => {
  const items = summaryItems([{ id: 'route', text: 'Seattle → Lisbon', mark: 'read' }, { id: 'cabin', text: 'Economy', mark: 'default' }, { id: 'anchor', text: 'Near Chiado', mark: 'default' }], [{ id: 'child_ages', text: 'How old are the children?' }, { id: 'pets', text: 'Are you bringing a pet?' }]);
  assert.deepEqual(items.map((x) => x.text), ['Seattle → Lisbon', "children's ages: to settle", 'are you bringing a pet: to settle']);
  assert.match(css, /\.opsi\{white-space:nowrap\}/);
});

test('Polish #2, #3, #7, #9: the total bar is pinned on desktop; one slim pinned strip carries the steps and the summary; one left edge; a straight underline', () => {
  const desk = css.slice(css.indexOf('/* ---- Polish round'));
  assert.match(desk, /\.opbook \.pbar\{position:fixed;left:0;right:0;bottom:0;z-index:6;min-height:72px/);
  assert.match(desk, /body\.opdock \.opbook \.pbar\{right:var\(--ask-w\)\}/, 'never under the chat column');
  assert.match(desk, /\.opsum\{position:static/, 'the full summary scrolls away');
  assert.match(desk, /\.opmini\{[^}]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.match(desk, /\.op \.ph\{padding:var\(--s-6\) 0 0\}/);
  assert.match(desk, /\.opsec\{border-left:0;padding-left:0;margin-left:0;position:relative;display:flow-root\}/);
  assert.match(desk, /\.oppb\{border-radius:var\(--r-s\) var\(--r-s\) 0 0/);
  const { dom } = onResults();
  try {
    const mini = document.querySelector('#opProg .opmini');
    assert.ok(mini && /Seattle → Lisbon/.test(mini.textContent), 'the summary rides in the steps strip');
    assert.equal(document.getElementById('stop'), null);
  } finally { dom.restore(); }
});

test('Polish #5: the theme picker has a clear Skip (Classic; change it later by asking)', async () => {
  const be = backend(null, { prefs: null });
  const { dom, prefsSaved } = start('#/', { theme: false, backend: be });
  try {
    await until(() => document.querySelector('[data-opthskip]'), 'Skip');
    click(document.querySelector('[data-opthskip]'));
    assert.equal(document.documentElement.dataset.opTheme, 'classic');
    await until(() => prefsSaved.length === 1, 'kept');
    assert.match(lastTurn(), /Classic for now\. Say "change theme" any time\./);
    assert.equal(document.querySelector('.opthemes'), null, 'the picker is gone');
  } finally { dom.restore(); }
});

test('Polish #8, #12, #16: the avatar once per run of replies; the search\'s outcome replaces its "Searching now" line; Stop is a real button', async () => {
  const { dom, searches } = start('#/', { theme: 'coastal' });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'searching', 'searching');
    assert.ok(document.getElementById('stop').classList.contains('btn'));
    await until(() => state() === 'results', 'results');
    assert.equal(searches.length, 1);
    assert.equal(turns().filter((t) => /Searching now/.test(t)).length, 0, 'no stale "Searching now" above the outcome');
    const ai = [...document.querySelectorAll('#askLog .askturn')];
    for (let i = 1; i < ai.length; i++) if (ai[i].classList.contains('askai') && ai[i - 1].classList.contains('askai')) assert.equal(ai[i].querySelector('.opav'), null, 'no second avatar in a run');
  } finally { dom.restore(); }
});

// ---- Kamal, round 3 (desktop) ---------------------------------------------------------------------

test('Round 3 (1): on the hotel step, Compare, See all, a category and Details never move the page (no scroll call, scrollY kept)', () => {
  const { dom } = onResults();
  try {
    click(document.querySelector('#mixWrap [data-step="hotel"]'));
    const calls = [];
    window.scrollY = 500;
    window.scrollTo = (...a) => { calls.push(['scrollTo', ...a]); };
    window.scrollBy = (...a) => { calls.push(['scrollBy', ...a]); };
    const proto = Object.getPrototypeOf(document.createElement('div'));
    const sv = proto.scrollIntoView;
    proto.scrollIntoView = function () { calls.push(['scrollIntoView', this.className]); };
    try {
      const tries = [['compare', '#mixWrap [data-cmp]'], ['see all', '#mixWrap [data-all]'], ['category', '#mixWrap [data-cat]:not([aria-selected="true"])'], ['details', '#mixWrap [data-photo]']];
      let ran = 0;
      for (const [what, sel] of tries) {
        const el = document.querySelector(sel);
        if (!el) continue;
        ran += 1;
        el.click();
        assert.deepEqual(calls, [], `${what}: no scroll`);
        assert.equal(window.scrollY, 500, what);
        const esc = new Event('keydown', { bubbles: true }); esc.key = 'Escape';
        document.dispatchEvent(esc);
      }
      assert.ok(ran >= 3, `controls found: ${ran}`);
    } finally { proto.scrollIntoView = sv; }
  } finally { dom.restore(); }
});

test('Round 3 (2): a finished step is one calm row (a button with aria-expanded); a click opens it again and only the current step is open', () => {
  const { dom } = onResults(`#/trip/${RUN}`, { two: true });
  try {
    assert.equal(document.querySelector('.opfold'), null, 'nothing finished yet');
    click(document.querySelector('#mixWrap [data-step="hotel0"]'));
    click(document.querySelector('#mixWrap [data-step="hotel1"]'));
    const rows = [...document.querySelectorAll('.opfold')];
    assert.deepEqual(rows.map((r) => r.dataset.opfold), ['flights', 'hotel:lisbon']);
    for (const r of rows) assert.equal(r.getAttribute('aria-expanded'), 'false');
    assert.match(rows[0].textContent, /Flights.*\$[\d,]+.*Change/);
    assert.match(rows[1].textContent, /Lisbon.*night.*\$[\d,]+/);
    assert.ok(document.querySelector('#mixWrap #mhH1') && !document.querySelector('#mixWrap #mhH0') && !document.querySelector('#mixWrap #mfH0'), 'only Porto is open');
    click(rows[0]);
    assert.equal(nowStep(), 'Flights');
    assert.equal(document.querySelector('.opfold'), null, 'the later rows close with it (they come back as the steps are done)');
    assert.ok(document.querySelector('#mixWrap #mfH0'));
  } finally { dom.restore(); }
});

test('Round 3 (3): every card has a full-width "Choose …" button; it picks that option and moves on (flight → hotel → plan)', () => {
  const { dom, S } = onResults();
  try {
    const fbtn = [...document.querySelectorAll('#mixWrap .fcard .opchoose')];
    assert.ok(fbtn.length >= 2 && fbtn.every((b) => /^(Choose|Chosen: )/.test(b.textContent)));
    const other = fbtn.find((b) => !b.hasAttribute('aria-pressed'));
    const id = other.dataset.opchoose.split('|').slice(1).join('|');
    click(other);
    assert.equal(S.mix.f, id, 'that flight is the pick');
    assert.equal(nowStep(), 'Lisbon hotel', 'and the hotel step opens');
    const hbtn = [...document.querySelectorAll('#mixWrap .hcard .opchoose')];
    assert.ok(hbtn.length >= 1 && hbtn.every((b) => /^(Choose|Chosen: ) ?\S/.test(b.textContent)));
    const h = hbtn.find((b) => !b.hasAttribute('aria-pressed')) || hbtn[0];
    assert.match(h.textContent, /^Choose [A-Z]|^Chosen: /);
    click(h);
    assert.equal(state(), 'plan', 'the last pick opens the plan');
  } finally { dom.restore(); }
  assert.match(css, /\.opchoose\{display:flex;justify-content:center;width:100%/);
});

test('Round 3 (4): beside the docked chat the page uses the width, one left edge with the logo (desktop rules)', () => {
  const r3 = css.slice(css.indexOf('/* ---- Kamal, round 3'));
  assert.match(r3, /body\.opdock \.op\{max-width:none\}/);
  assert.match(r3, /body\.opdock \.opsite\{max-width:none;padding:var\(--s-6\) var\(--gutter\)\}/, 'the logo on the same gutter as the column');
  assert.match(css, /\.op\{max-width:760px;margin:0 auto;padding:var\(--s-6\) var\(--gutter\)/, 'the same gutter on the column');
  // GRID-1 (#105): never 4 a row; exactly 3 on every desktop (≥ 1024 px), in every tab, group and step.
  assert.doesNotMatch(css, /repeat\(4,minmax\(0,1fr\)\)\}\}/, 'never 4 hotels a row');
  assert.match(css, /@media \(min-width:64em\)\{\n  \.mgrid\.mflights,\.mgrid\.mhotels,\.op \.mgrid\.mflights,\.op \.mgrid\.mhotels,\.mcatp \.mgrid\.mhotels,\.op \.mcatp \.mgrid\.mhotels\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/, '3 a row from 1024 px');
});

// ---- Kamal, round 4: themes through the journey (docs/design/themes.md) ---------------------------

test('Round 4 (3): each theme\'s ink (buttons, rings, accent text) is >= 4.5:1 on every surface, light and dark, and white/sheet text on it too', () => {
  const tok = readTokens(css);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    const tk = (k) => T[k] || T[`--${k}`];
    for (const id of ['coastal', 'alpine', 'desert', 'city']) {
      const ink = tk(`th-${id}-ink`);
      assert.ok(ink, `${id} ${mode} ink`);
      for (const s of ['bg', 'sheet', 'sheet-2', 'mist', 'tint']) assert.ok(contrastRatio(ink, tk(s)) >= 4.5, `${id} ${mode} on ${s}: ${contrastRatio(ink, tk(s)).toFixed(2)}`);
    }
  }
  const r4 = css.slice(css.indexOf('/* ---- Kamal, round 4'));
  for (const id of ['coastal', 'alpine', 'desert', 'city']) assert.match(r4, new RegExp(`\\[data-op-theme="${id}"\\]\\{--op-btn:var\\(--th-${id}-ink\\);--terra:var\\(--th-${id}-ink\\)`), id);
  for (const sel of ['.oppi.now .oppb{border-bottom-color:var(--op-btn)}', '.opfold{border-left:3px solid var(--op-btn)}', '.op .mradio{accent-color:var(--op-btn)}', '.opbook .pbar{border-top:2px solid var(--op-accent)}']) assert.ok(r4.includes(sel), sel);
  assert.match(r4, /\.op \.opchoose:not\(\.ghost\),\.op \.mixbar \.btn:not\(\[disabled\]\),\.opbook #bookBtn,\.askp\.opchat \.opgo\{background:var\(--op-btn\);color:var\(--sheet\)\}/);
  assert.match(r4, /\.op\{--ring-sel:0 0 0 2px var\(--op-btn\)/, 'the chosen card in the theme');
});

test('Round 4 (1), as of round 6: Classic keeps its paper dot grid behind the page; the other themes\' masked scenes made way for pictures (src/ui/art.js); text keeps its contrast', () => {
  const r4 = css.slice(css.indexOf('/* ---- Kamal, round 4'));
  assert.doesNotMatch(r4, /#[0-9a-f]{3,6}\b/i, 'no raw colour: the shapes carry none');
  assert.doesNotMatch(r4, /--op-scene:url\(/, 'round 6: no masked scene shapes left');
  assert.match(r4, /html\[data-op-theme="classic"\] body::before\{content:"";position:fixed;left:0;right:0;bottom:0;z-index:-1;pointer-events:none;top:0;height:auto;[^}]*repeat/, 'Classic: a faint paper grid');
  assert.doesNotMatch(r4, /html\[data-op-theme\] body::before\{content/, 'no scene for every theme');
  const tok = readTokens(css);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    const tk = (k) => T[k] || T[`--${k}`];
    for (const id of ['coastal', 'alpine', 'desert', 'city']) {
      const bg = blend(tk(`th-${id}`), tk('bg'), 0.07);
      for (const fg of [tk('ink'), tk('ash')]) assert.ok(contrastRatio(fg, bg) >= 4.5, `${id} ${mode}: ${contrastRatio(fg, bg).toFixed(2)}`);
    }
  }
});

test('Round 4 (2, 4): the emoji beside the theme\'s name; the searching line in the theme\'s words, replaced by the outcome; the plan\'s flourish', async () => {
  const be = backend(null, { prefs: null });
  const { dom } = start('#/', { theme: false, backend: be });
  try {
    await until(() => document.querySelector('.opthemes'), 'the picker');
    for (const c of document.querySelectorAll('.opthc')) assert.ok(c.querySelector('.opthe').textContent.trim() && c.querySelector('.opthn').textContent.trim(), 'emoji and name');
    document.querySelector('.opthr[value="coastal"]').dispatchEvent(new Event('change', { bubbles: true }));
    assert.match(lastTurn(), /^🌊 Coastal it is\./);
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'searching', 'searching');
    assert.match(lastTurn(), /while the tide comes in/);
    await until(() => state() === 'results', 'results');
    assert.equal(turns().filter((t) => /tide comes in/.test(t)).length, 0, 'the line made way for the outcome');
    while (document.querySelector('#mixWrap [data-step]')) click(document.querySelector('#mixWrap [data-step]'));
    click(document.getElementById('mixReview'));
    assert.equal(state(), 'plan');
    const fl = document.querySelector('#sec-plans .opflourish');
    assert.ok(fl && fl.getAttribute('aria-hidden') === 'true' && /🌊/.test(fl.textContent));
  } finally { dom.restore(); }
});

// ---- Kamal, round 5: themes you can see, a calm search, long names that fit ----------------------

test('Round 5 (1): each theme paints the page in its own colour and draws its scene at full strength; ink, ash and the theme ink stay >= 4.5:1 on both, light and dark', () => {
  const tok = readTokens(css);
  const r5 = css.slice(css.indexOf('/* ---- Kamal, round 5'));
  assert.doesNotMatch(r5, /#[0-9a-f]{3,6}\b/i, 'tokens only: no raw colour in the rules');
  for (const id of ['coastal', 'alpine', 'desert', 'city']) {
    assert.ok(r5.includes(`html[data-op-theme="${id}"]{--bg:var(--th-${id}-bg);--op-scene-c:var(--th-${id}-scene)}`), id);
  }
  // Round 6: the full-strength scene became a picture (src/ui/art.js); its colours are tested in the round 6 tests.
  assert.doesNotMatch(r5, /html\[data-op-theme\]:not\(\[data-op-theme="classic"\]\) body::before/);
  assert.match(r5, /html\[data-op-theme="classic"\] body::before\{background:var\(--th-classic-scene\);opacity:1;/);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    const tk = (k) => T[k];
    const paper = tk('bg');
    // How far two colours look apart: OKLab distance (× 100).
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lab = (h) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s]; };
    const dist = (a, b) => { const [x, y] = [lab(a), lab(b)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
    for (const id of ['coastal', 'alpine', 'desert', 'city', 'classic']) {
      const inks = [tk('ink'), tk('ash'), id === 'classic' ? tk('terra') : tk(`th-${id}-ink`)];
      const page = id === 'classic' ? paper : tk(`th-${id}-bg`);
      const scene = tk(`th-${id}-scene`);
      assert.ok(page && scene, `${id} ${mode} tokens`);
      // The page, the scene at full strength, and the scene's lighter layers (fill-opacity .35–.6) between them.
      for (const bg of [page, scene, blend(scene, page, 0.35), blend(scene, page, 0.55)]) {
        for (const fg of inks) assert.ok(contrastRatio(fg, bg) >= 4.5, `${id} ${mode}: ${fg} on ${bg} = ${contrastRatio(fg, bg).toFixed(2)}`);
      }
      if (id === 'classic') continue;
      // Clearly stronger than round 4's 7% (light: at least 1.6× as far from the plain paper, the most 4.5:1 allows;
      // dark: at least 2.4×), and the page itself carries the theme's colour.
      const before = blend(tk(`th-${id}`), paper, 0.07);
      assert.ok(dist(scene, paper) >= (mode === 'light' ? 1.6 : 2.4) * dist(before, paper), `${id} ${mode}: scene ${dist(scene, paper).toFixed(1)} vs round 4 ${dist(before, paper).toFixed(1)}`);
      assert.notEqual(page, paper, `${id} ${mode}: the page carries the theme's colour`);
    }
  }
});

test('Round 5 (2): while the search runs there is no "The plans" (no heading, outline or steps bar), only the calm progress; it comes with the plans', async () => {
  const { dom } = start('#/', { theme: 'coastal' });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'searching', 'searching');
    const noPlans = (when) => {
      const op = document.getElementById('op');
      assert.equal(document.getElementById('sec-plans'), null, `${when}: no plans section`);
      assert.doesNotMatch(op.textContent, /The plans/, `${when}: no "The plans" anywhere on the page`);
      assert.equal(op.querySelector('.skel'), null, `${when}: no outline of the plans`);
      assert.equal(document.querySelector('#opProg .opprog'), null, `${when}: no steps bar (the strip holds only Home)`);
      assert.ok(document.getElementById('progBody') && document.getElementById('stop'), `${when}: the progress and Stop`);
    };
    noPlans('first search');
    await until(() => state() === 'results', 'results');
    assert.ok(document.getElementById('sec-plans'), 'the plans come with real plans');
    assert.ok(!document.getElementById('opProg').hidden && document.querySelector('#opProg .opprog'), 'and the steps bar with them');
  } finally { dom.restore(); }
  // A search started again from the results (the typed yes) drops the old plans until the new ones land.
  const PROP = '55555555-2222-4333-8444-555555555555';
  const script = (body) => (body.message === 'make it 5 nights' ? { text: 'Search again with 5 nights?', proposal: { id: PROP, chips: ['7 → 5 nights'] } }
    : body.message === 'yes' ? { text: 'Starting again.', actions: [{ type: 'search', what: '7 → 5 nights', proposal_id: PROP, ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }] }] } : { text: 'Noted.' });
  const again = start('#/', { theme: 'coastal', script });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'results', 'results');
    send('make it 5 nights');
    await until(() => /Search again/.test(lastTurn()), 'a proposal');
    send('yes');
    await until(() => state() === 'searching', 'the second search');
    assert.equal(document.getElementById('sec-plans'), null, 'no old plans under the new search');
    assert.doesNotMatch(document.getElementById('op').textContent, /The plans/);
    await until(() => state() === 'results', 'the new results');
  } finally { again.dom.restore(); }
});

test('Round 5 (3): the searching line no longer promises 40 seconds; the status line beside Stop carries the time', () => {
  for (const t of OP_THEMES) assert.doesNotMatch(t.searching, /\d+ seconds/, t.id);
  assert.match(OP_THEMES.find((t) => t.id === 'coastal').searching, /while the tide comes in/);
  assert.match(appSrc, /S\.searchStartedAt = Date\.now\(\)/);
  assert.match(appSrc, /searchTimeHint\(BACKEND\.sample, isMultiCity\(S\.brief\), S\.searchStartedAt \? Date\.now\(\) - S\.searchStartedAt : 0\)/);
});

test('Round 5 (4): a 90-character hotel name never spills out: the Choose button keeps its verb and gives the name one line with "…", the full name in its label and tooltip; the bar too', () => {
  const LONG = 'The Grand Riverside Palace Hotel and Residences, Lisbon Historic Centre, Chiado Collection';
  assert.equal(LONG.length, 90);
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const seen = new WeakSet();
  const rename = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.name === 'Casa Graça') o.name = LONG; for (const v of Object.values(o)) rename(v); };
  rename(result);
  const { dom } = start(`#/trip/${RUN}`, { state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    click(document.querySelector('#mixWrap [data-step="hotel"]'));
    const card = [...document.querySelectorAll('#mixWrap .hcard')].find((c) => c.textContent.includes(LONG));
    assert.ok(card, 'the hotel with the long name');
    const b = card.querySelector('.opchoose');
    assert.ok(b);
    assert.match(b.getAttribute('aria-label'), new RegExp(`^(Choose|Chosen:) ${LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    assert.equal(b.getAttribute('title'), LONG);
    assert.match(b.querySelector('.opchv').textContent, /^(Choose|Chosen:)$/);
    assert.equal(b.querySelector('.opchn').textContent, LONG);
    assert.match(b.textContent, /^(Choose|Chosen:) The Grand/);
    // Pick it: the bar's hotel slot shows it on one line, the full name as its tooltip and in its label.
    if (!card.querySelector('.mradio').checked) { const r = card.querySelector('.mradio'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    const slot = document.querySelector('.mixbar [data-slot="hotel"]');
    assert.equal(slot.querySelector('.ibm').getAttribute('title'), LONG);
    assert.match(slot.textContent, new RegExp(`^Hotel: ${LONG.slice(0, 40)}`)); // roadmap 13: named by its own words
    assert.equal(slot.querySelector('.ibm').textContent, LONG);
  } finally { dom.restore(); }
  // The CSS that keeps it in: the verb never shrinks, the name ends in "…", the total and the button never move.
  const r5 = css.slice(css.indexOf('/* ---- Kamal, round 5'));
  assert.ok(r5.includes('.opchoose{gap:var(--s-1);min-width:0;max-width:100%;overflow:hidden}'));
  assert.ok(r5.includes('.opchv{flex:none}'));
  assert.ok(r5.includes('.opchn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'));
  assert.ok(r5.includes('.mixbar .mixtot,.mixbar #mixReview{flex:none}'));
  assert.match(css, /\.ibm,\.ibs\{overflow:hidden;white-space:nowrap;text-overflow:ellipsis\}/);
});

// ---- Decision #93: everything the page does, the chat can do (Kamal: "make AI chat actionable") ------------
// The scripted replies carry the actions exactly as the server's tools make them (tests/phase1/ask-actions.test.ts
// checks the tools); here the page applies them with its own code.

const go = (place, view = '', what = 'Moved') => ({ type: 'go', what, place, view });
const reply = (text, actions = [], o = {}) => ({ text, actions, ...o });
const box = () => document.getElementById('askIn');

test('#93: "take me to the first search page" removes the results and brings back the first box, centred and focused; "go back to my results" restores the trip as it was', async () => {
  const script = (body) => (/first search page/.test(body.message) ? reply('Here is a fresh start. Your Lisbon trip is kept; say "go back" to return to it.', [go('start', '', 'A fresh start')])
    : /go back/.test(body.message) ? reply('Back to your Lisbon trip.', [go('results', '', 'Back to your Lisbon trip')]) : reply('Noted.'));
  const { dom, S, asks, searches } = onResults(`#/trip/${RUN}`, { script, firstPage: 'script' });
  try {
    click(document.querySelector('#mixWrap [data-step]')); // on to the hotel step
    const step0 = nowStep();
    const picks = { f: S.mix.f, s: S.mix.s };
    send('take me to the first search page');
    await until(() => state() === 'empty', 'the first page');
    assert.equal(location.hash, '#/');
    assert.equal(document.getElementById('sec-plans'), null, 'the results are gone');
    assert.equal(document.getElementById('opSecs').children.length, 0);
    assert.ok(document.getElementById('opProg').hidden, 'no steps bar');
    assert.ok(document.getElementById('sec-summary').hidden, 'no trip summary');
    assert.ok(document.getElementById('opBook').hidden, 'no Book');
    assert.equal(document.getElementById('opHero').hidden, false, 'the headline is back');
    assert.equal(panel().parentNode.id, 'opChatSlot', 'the box is centred, as on a first visit');
    assert.equal(document.activeElement, box(), 'and focused');
    assert.match(box().getAttribute('placeholder'), /From Seattle/);
    assert.equal(S.result, null);
    assert.equal(turns().length, 2, 'a fresh conversation with only this exchange');
    assert.match(turns()[0], /take me to the first search page/);
    send('go back to my results');
    await until(() => state() === 'results', 'the trip again');
    assert.equal(asks.at(-1).view.back_to.run_id, RUN, 'the model was told which trip it can return to');
    assert.equal(location.hash, `#/trip/${RUN}`);
    assert.equal(nowStep(), step0, 'the same step');
    assert.deepEqual({ f: S.mix.f, s: S.mix.s }, picks, 'the same picks');
    assert.equal(searches.length, 0, 'nothing searched');
    assert.match(lastTurn(), /Back to your Lisbon trip/);
    assert.ok(turns().some((t) => /first search page/.test(t)), 'the trip\'s own conversation is back');
    assert.equal(asks.at(-1).view.state, 'empty');
  } finally { dom.restore(); }
});

test('#93: "start over" from the plan, then "undo": the plan comes back (the same plan, Book on the page); after a reload, from the store', async () => {
  const script = (body) => (/start over/.test(body.message) ? reply('Fresh start.', [go('start')]) : /undo/.test(body.message) ? reply('Put back.', [{ type: 'undo', what: 'Undid: A fresh start' }]) : reply('Noted.'));
  const { dom, S } = onResults(`#/trip/${RUN}`, { script, firstPage: 'script' });
  let saved;
  try {
    toPlan();
    assert.equal(state(), 'plan');
    const hash = location.hash;
    send('start over');
    await until(() => state() === 'empty', 'the first page');
    assert.equal(document.getElementById('bookBtn'), null);
    saved = storage();
    assert.equal(JSON.parse(saved['itinera.op.prev']).run_id, RUN, 'the way back is kept in the tab');
    send('undo');
    await until(() => state() === 'plan', 'the plan again');
    assert.equal(location.hash, hash);
    assert.ok(document.getElementById('bookBtn'), 'Book is back');
    assert.ok(S.result);
  } finally { dom.restore(); }
  // A reload on the first page: "go back" still knows the trip (it reopens from the store).
  const again = start('#/', { session: saved, script: () => reply('Back.', [go('results')]), firstPage: 'script' });
  try {
    send('go back to my results');
    await until(() => /^#\/trip\//.test(location.hash), 'the trip link');
    assert.equal(again.asks[0].view.back_to.run_id, RUN);
  } finally { again.dom.restore(); }
});

test('#93: "show me the hotel map for Porto" opens the Porto hotel step as a map; "undo" puts back the step and the grid', async () => {
  const script = (body) => (/map/.test(body.message) ? reply('Here are the Porto hotels on a map.', [go('hotel_porto', 'map')]) : reply('Put back.', [{ type: 'undo', what: 'Undid' }]));
  const { dom } = onResults(`#/trip/${RUN}`, { two: true, script });
  try {
    assert.equal(nowStep(), 'Flights');
    send('show me the hotel map for Porto');
    await until(() => nowStep() === 'Porto hotel', 'the Porto hotel step');
    assert.ok(document.querySelector('#mixWrap .hmv'), 'the map view');
    assert.equal(document.querySelector('#mixWrap [data-hview="mixh1|map"]').getAttribute('aria-pressed'), 'true');
    send('undo');
    await until(() => nowStep() === 'Flights', 'back to the flights');
  } finally { dom.restore(); }
});

test('#93: a category by chat ("the top rated hotels") opens that category on the hotel step; the page tells the model its categories', async () => {
  const script = (body) => (/top rated/.test(body.message) ? reply('Top rated hotels.', [go('hotel_lisbon', 'toprated')]) : reply('Noted.'));
  const { dom, asks } = onResults(`#/trip/${RUN}`, { script });
  try {
    click(document.querySelector('#mixWrap [data-step]'));
    send('show me the top rated hotels');
    await until(() => document.querySelector('#mixWrap [data-cat="mixh|toprated"]')?.getAttribute('aria-selected') === 'true', 'Top rated chosen');
    assert.ok(asks[0].view.categories.some((c) => c.key === 'toprated' && /Top rated/.test(c.label)));
    assert.equal(asks[0].view.hotel_map, true);
  } finally { dom.restore(); }
});

test('#93: "swap the Porto hotel for the second one" on a 2-city plan: the plan takes the new Porto hotel; "undo" restores it', async () => {
  let other = null;
  const script = (body) => (/swap/.test(body.message) ? reply('Swapped the Porto hotel.', [{ type: 'choose', what: 'Hotel', kind: 'hotel', id: other.id }]) : reply('Put back.', [{ type: 'undo', what: 'Undid' }]));
  const { dom, S } = onResults(`#/trip/${RUN}`, { two: true, script });
  try {
    toPlan();
    assert.equal(state(), 'plan');
    const was = S.mix.s[1];
    other = S.mix.m.cities[1].stays.find((x) => x.id !== was && Number.isFinite(x.total) && x.check_in_date === S.mix.m.cities[1].stays.find((y) => y.id === was).check_in_date);
    assert.ok(other, 'another Porto hotel for the same nights');
    send('swap the Porto hotel for the second one');
    await until(() => S.mix.s[1] === other.id && document.getElementById('op').textContent.includes(other.name), 'the new Porto hotel in the plan');
    assert.equal(state(), 'plan');
    send('undo that');
    await until(() => S.mix.s[1] === was, 'the Porto hotel back');
    assert.equal(state(), 'plan');
  } finally { dom.restore(); }
});

test('#93: "check the prices again" proposes and searches nothing; the typed yes runs the page\'s own re-check (fresh, compared with this run)', async () => {
  const PID = '99999999-8888-4777-8666-555555555555';
  const script = (body) => (/check the prices/.test(body.message) ? reply("That uses one of today's searches. Check the prices again?", [], { proposal: { id: PID, chips: ['Same trip, prices checked again'] } })
    : reply('Checking the prices again.', [{ type: 'search', what: 'Same trip, prices checked again', ops: [], proposal_id: PID, recheck: true }]));
  const { dom, searches, searchOpts, asks } = onResults(`#/trip/${RUN}`, { script });
  try {
    toPlan();
    send('check the prices again');
    await until(() => asks.length === 1 && /Check the prices again\?/.test(lastTurn()), 'the proposal');
    await tick(20);
    assert.equal(searches.length, 0, 'no search before the yes');
    send('yes');
    await until(() => searches.length === 1, 'the re-check');
    assert.equal(asks[1].last_proposal_id, PID, 'only the previous reply\'s proposal can run');
    assert.deepEqual(searchOpts[0], { fresh: true, compareTo: RUN });
  } finally { dom.restore(); }
});

test('#93 (Kamal): a question on the first page gets an answer in the centred chat: no trip check, no reading, no search', async () => {
  const be = backend(() => reply('Lisbon, Porto and the Douro valley are the usual first trip; the Algarve for beaches. Want me to plan a trip around that?', [], { heard: 'question', source: 'general' }), { firstPage: 'script' });
  const { dom } = start('#/', { backend: be });
  try {
    send('where should I visit in Portugal?');
    await until(() => be.asks.length === 1 && /Douro/.test(lastTurn()), 'the answer');
    await tick(20);
    assert.equal(state(), 'empty', 'still the first page');
    assert.equal(panel().parentNode.id, 'opChatSlot', 'the chat stays in place');
    assert.equal(be.reads.length, 0, 'no trip reading');
    assert.equal(be.searches.length, 0);
    assert.doesNotMatch(turns().join(' '), /flying from|Which week|When are you going/, 'no trip-check questions');
    assert.equal(be.asks[0].screen, 'home');
    assert.equal(be.asks[0].view.state, 'empty');
    send("what's the weather like in Porto in March?");
    await until(() => be.asks.length === 2, 'the second answer');
    await tick(20);
    assert.equal(state(), 'empty');
    assert.equal(be.reads.length, 0);
  } finally { dom.restore(); }
});

test('#93 (Kamal): exploring, then "ok, plan Lisbon and Porto for a week in March": the trip reading gets the earlier turns and what was agreed', async () => {
  const script = (body) => (/visit/.test(body.message) ? reply('Lisbon and Porto are a good pair.', [], { heard: 'question' })
    : reply('On it.', [{ type: 'plan', what: 'Planning your trip', agreed: 'Lisbon and Porto', ready: true }], { heard: 'trip' }));
  const be = backend(script, { firstPage: 'script' });
  const { dom } = start('#/', { backend: be });
  try {
    send('where should I visit in Portugal?');
    await until(() => be.asks.length === 1, 'the answer');
    send("ok, let's do it, a week in March");
    await until(() => be.reads.length === 1, 'the reading');
    // Their latest words and what the model says the earlier turns settled; never the earlier question itself
    // (live: "where should I visit in Portugal?" read as a third destination).
    assert.doesNotMatch(be.reads[0], /where should I visit/);
    assert.match(be.reads[0], /^ok, let's do it, a week in March/);
    assert.match(be.reads[0], /\(Earlier in this chat: Lisbon and Porto\)$/);
    await until(() => state() !== 'reading' && state() !== 'empty', 'the trip check');
  } finally { dom.restore(); }
});

test('#93 (Kamal): a complete trip while exploring is offered, not searched; "find plans" (plan_trip ready) starts the search', async () => {
  const script = (body) => (/find plans/.test(body.message) ? reply('Finding the plans.', [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }])
    : reply('Let me read that.', [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: false }], { heard: 'trip' }));
  const be = backend(script, { firstPage: 'script' });
  const { dom } = start('#/', { backend: be });
  try {
    send('Thinking about Lisbon from Seattle, Oct 4 to Oct 11 2027, 2 adults.');
    await until(() => turns().some((t) => /Find plans whenever you are ready/.test(t)), 'the offer');
    await tick(20);
    assert.ok(document.querySelector('#askLog [data-opfind]'), 'UX-2 (H9): the go-ahead is a button under the offer, never a phrase to type');
    assert.ok(!turns().some((t) => /say "find plans"/i.test(t)), 'no magic phrase');
    assert.equal(be.searches.length, 0, 'no search while exploring');
    assert.equal(state(), 'asking');
    assert.equal(be.asks.at(-1).trip_check, undefined, 'nothing asked yet: the first message had no trip');
    send('find plans');
    await until(() => be.searches.length === 1, 'the search');
    assert.equal(be.asks.at(-1).trip_check.ready_to_search, false, 'the model knew they had not asked yet');
    assert.equal(turns().filter((t) => /Find plans whenever you are ready/.test(t)).length, 1, 'offered once');
  } finally { dom.restore(); }
});

test('#93 (Kamal): a question during the trip check is answered, not read as an answer; the open question stays with its component', async () => {
  const be = backend(() => reply('October is mild in Lisbon, a good time to go.', [], { heard: 'question', source: 'general' }));
  const { dom } = start('#/', { backend: be });
  try {
    send(LISBON_TEXT);
    await until(() => /Which week/.test(lastTurn()), 'the dates question');
    const reads = be.reads.length;
    send('is October a good time for Lisbon?');
    await until(() => /mild in Lisbon/.test(lastTurn()), 'the answer');
    await tick(30);
    assert.equal(be.reads.length, reads, 'no re-reading of the trip');
    assert.equal(datesQuestions(), 1, 'not asked again');
    assert.ok(widget() && widget().querySelector('.datepanel'), 'the dates component under the answer');
    assert.equal(be.searches.length, 0);
  } finally { dom.restore(); }
});

test('#93: a question mid-results is answered and the page does not move (state, link, step, sections)', async () => {
  const { dom } = onResults(`#/trip/${RUN}`, { script: () => reply('It is in Alfama, the old town itself.', [], { heard: 'question' }) });
  try {
    const before = [state(), location.hash, nowStep(), secOrder().join(), document.querySelectorAll('#opSecs [data-ref]').length, [...document.querySelectorAll('#opSecs .mradio')].filter((r) => r.checked).map((r) => r.value).join()];
    send('is the hotel close to the old town?');
    await until(() => /Alfama/.test(lastTurn()), 'the answer');
    assert.deepEqual([state(), location.hash, nowStep(), secOrder().join(), document.querySelectorAll('#opSecs [data-ref]').length, [...document.querySelectorAll('#opSecs .mradio')].filter((r) => r.checked).map((r) => r.value).join()], before);
  } finally { dom.restore(); }
});

test('#93: seats by chat after the search apply at once; the price breakdown opens; Book opens and closes; print; photos and details', async () => {
  let printed = 0;
  const script = (body) => {
    if (/seat/.test(body.message)) return reply('Any seat is fine, noted.', [{ type: 'brief', what: 'Seats', ops: [{ field: 'pref:seats', value: 'any' }] }]);
    if (/breakdown/.test(body.message)) return reply('Opened the price breakdown.', [{ type: 'show', what: 'Opened Price breakdown', steps: [step('expand', 'costs')] }]);
    if (/close/.test(body.message)) return reply('Closed Book.', [{ type: 'show', what: 'Closed Book', steps: [step('collapse', 'book')] }]);
    if (/book/.test(body.message)) return reply('Opened Book.', [{ type: 'show', what: 'Opened Book', steps: [step('expand', 'book')] }]);
    if (/print/.test(body.message)) return reply('Opened printing.', [{ type: 'share', what: 'Opened printing', as: 'print' }]);
    return reply('Here it is.', [go(`hotel:${S.mix.s}`, 'details')]); // UX-2 (M2): the hotel picked for them is the Recommended one
  };
  const { dom, S } = onResults(`#/trip/${RUN}`, { script });
  window.print = () => { printed += 1; };
  try {
    send('any seat is fine');
    await until(() => S.brief.prefs && S.brief.prefs.seats && S.brief.prefs.seats.value === 'any', 'the seats');
    assert.equal(document.querySelector('#mixWrap [data-seats="any"]').getAttribute('aria-pressed'), 'true', 'the step redrew');
    toPlan();
    send('open the price breakdown');
    await until(() => document.querySelector('#sec-costs details') && document.querySelector('#sec-costs details').open, 'the breakdown open');
    send('I want to book');
    await until(() => document.getElementById('bookBtn').getAttribute('aria-expanded') === 'true', 'Book open');
    send('close that');
    await until(() => document.getElementById('bookBtn').getAttribute('aria-expanded') === 'false', 'Book closed');
    send('print it');
    await until(() => printed === 1, 'printing');
    send('show me photos of Casa Graça');
    await until(() => document.getElementById('photoDlg'), 'its photos and details');
  } finally { dom.restore(); }
});

test('#93: the Itinera mark (#/ with a trip on the page) is the same fresh start, with an empty conversation; Back brings the trip back as it was', async () => {
  const { dom, S } = onResults(`#/trip/${RUN}`, { script: () => reply('Noted.') });
  const fire = () => { for (const fn of window.listeners.hashchange || []) fn(); };
  try {
    click(document.querySelector('#mixWrap [data-step]'));
    const step0 = nowStep();
    const picks = { f: S.mix.f, s: S.mix.s };
    location.hash = '#/';
    fire();
    assert.equal(state(), 'empty');
    assert.equal(document.getElementById('sec-plans'), null);
    assert.equal(turns().length, 0, 'a first-visit look: no conversation');
    assert.equal(JSON.parse(sessionStorage.getItem('itinera.op.prev')).run_id, RUN);
    location.hash = `#/trip/${RUN}`; // Back
    fire();
    assert.equal(state(), 'results');
    assert.equal(nowStep(), step0);
    assert.deepEqual({ f: S.mix.f, s: S.mix.s }, picks);
  } finally { dom.restore(); }
});

// ---- Kamal, round 6: pictures, themed search rounds, the cabin, bigger plan prices, a look switch ----------

test('Round 6 (4): every theme has a picture; its base colours keep ink, ash and the theme\'s ink >= 4.5:1, light and dark (also blended, and at the softer strength under the plans)', () => {
  const tok = readTokens(css);
  for (const mode of ['light', 'dark']) {
    const T = tok[mode];
    for (const id of ART_THEMES) {
      const inks = [T.ink, T.ash, id === 'classic' ? T.terra : T[`th-${id}-ink`]];
      const page = id === 'classic' ? T.bg : T[`th-${id}-bg`];
      const base = ART_BASE.map((c) => T[`art-${id}-${c}`]);
      const accents = ART_ACCENTS.map((c) => T[`art-${id}-${c}`]);
      assert.ok(base.every(Boolean) && accents.every(Boolean) && page, `${id} ${mode}: tokens`);
      // Each base colour, every pair of them half and half (an edge, a gradient), each over the page at 60%.
      const bgs = [...base, ...base.flatMap((a) => base.map((b) => blend(a, b, 0.5))), ...base.map((b) => blend(b, page, 0.6)), ...base.map((b) => blend(b, page, 0.5))];
      for (const bg of bgs) for (const fg of inks) assert.ok(contrastRatio(fg, bg) >= 4.5, `${id} ${mode}: ${fg} on ${bg} = ${contrastRatio(fg, bg).toFixed(2)}`);
    }
  }
  // The pictures carry no colour of their own: classes only (b1–b8 base, k1–k8 accents), mapped to tokens in CSS.
  for (const id of ART_THEMES) {
    const h = artHtml(id);
    assert.doesNotMatch(h, /#[0-9a-f]{3,6}\b|rgb\(|url\(http/i, `${id}: no raw colour, nothing fetched`);
    assert.equal((h.match(/<svg /g) || []).length, 4, `${id}: base and accents, bottom and top`);
    assert.match(h, /class="opart-b opart-bot"[\s\S]*class="opart-k opart-bot"[\s\S]*class="opart-b opart-top"[\s\S]*class="opart-k opart-top"/);
    const used = [...new Set([...h.matchAll(/class="([bk]\d)"/g)].map((m) => m[1]))];
    assert.ok(used.every((c) => ART_BASE.includes(c) || ART_ACCENTS.includes(c)), `${id}: ${used}`);
    // Accents only in the accent layers.
    const [baseBot, , baseTop] = h.split('</svg>');
    assert.doesNotMatch(baseBot + baseTop, /class="k\d"/, `${id}: no accent colour in the base`);
    assert.ok(h.length < 8000, `${id}: small (${h.length} characters)`);
  }
  // CSS: the accents show only on the start page's margins (beside the 760 px column, above the footer) and fade
  // out when the chat docks; the picture is fixed, behind the page, never printed, and static (no animation).
  const r6 = css.slice(css.indexOf('/* ---- Kamal, round 6'));
  assert.ok(r6.includes('.opart{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden}'));
  assert.match(r6, /\.opart \.opart-k\{opacity:var\(--art-k-on,0\);[^}]*mask-image:linear-gradient\(90deg,black calc\(50% - 420px\),transparent calc\(50% - 384px\),transparent calc\(50% \+ 384px\),black calc\(50% \+ 420px\)\)/);
  assert.match(r6, /\.opart \.opart-k\.opart-bot\{[^}]*linear-gradient\(0deg,transparent 104px,black 128px\)[^}]*mask-composite:intersect\}/);
  assert.ok(r6.includes('@media (min-width:68.75em){body:is([data-op-state="empty"],[data-op-state="reading"],[data-op-state="asking"]):not(.opdock){--art-k-on:1}}'));
  assert.ok(r6.includes('@media print{.opart{display:none}}'));
  assert.doesNotMatch(r6.slice(0, r6.indexOf('/* (1) The search rounds')), /animation/, 'the picture never moves');
  for (const id of ART_THEMES.slice(1)) assert.match(r6, new RegExp(`html\\[data-op-theme="${id}"\\]\\{--ab1:var\\(--art-${id}-b1\\);[^}]*--ak8:var\\(--art-${id}-k8\\)\\}`), id);
});

test('Round 6 (4): the picture is drawn behind the page for the theme on screen, and redrawn when the look changes', async () => {
  const { dom } = start('#/', { theme: 'alpine', prefs: null });
  try {
    const art = document.getElementById('opArt');
    assert.ok(art && art.getAttribute('aria-hidden') === 'true', 'decorative');
    assert.equal(document.body.firstElementChild, art, 'behind everything');
    assert.equal(art.dataset.t, 'alpine');
    assert.equal(art.querySelectorAll('svg').length, 4);
    // A look picked in the chat's words ("change theme") redraws it too.
    document.getElementById('opThemeBtn').click();
    const r = document.querySelector('#opThemePop .opthpr[value="desert"]');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(document.getElementById('opArt').dataset.t, 'desert');
    assert.equal(document.querySelectorAll('#opArt').length, 1, 'one picture');
  } finally { dom.restore(); }
});

test('Round 6 (1): the search rounds take the theme\'s look: the working step is the theme\'s small scene, finished steps its ink; calm loops, still with reduced motion', async () => {
  const { dom } = start('#/', { theme: 'coastal' });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'searching' && document.querySelector('#progBody .s-now'), 'searching');
    const mark = document.querySelector('#progBody .s-now .si .smk');
    assert.ok(mark, 'the working step\'s round is the themed mark');
    for (const id of ART_THEMES) assert.ok(mark.querySelector(`.sm-${id}`), id);
    assert.equal(document.querySelectorAll('#progBody .smk').length, 1, 'only the working step');
    assert.equal(document.querySelector('#progBody .s-now .si').getAttribute('aria-hidden'), 'true', 'the words say the state');
  } finally { dom.restore(); }
  const r6 = css.slice(css.indexOf('/* (1) The search rounds'));
  assert.match(r6, /html:not\(\[data-op-theme\]\) \.smk \.sm-classic,html\[data-op-theme="classic"\] \.smk \.sm-classic,html\[data-op-theme="coastal"\] \.smk \.sm-coastal,html\[data-op-theme="alpine"\] \.smk \.sm-alpine,html\[data-op-theme="desert"\] \.smk \.sm-desert,html\[data-op-theme="city"\] \.smk \.sm-city\{display:inline\}/);
  assert.ok(r6.includes('.op .opsteps .s-done .si{background:var(--op-btn)}'));
  assert.ok(r6.includes('.op .opsteps .s-todo .si{box-shadow:var(--ring-step)}'));
  for (const k of ['smturn', 'smwave', 'smrise', 'smblink']) assert.match(r6, new RegExp(`@keyframes ${k}\\{`), k);
  // Every loop is 2.4 s or slower; the global reduced-motion rule stills them all.
  for (const m of r6.matchAll(/animation:\w+ ([\d.]+)s/g)) assert.ok(Number(m[1]) >= 2.4, m[0]);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none !important;animation:none !important\}\}/);
  assert.ok(searchMarkSvg().includes('aria-hidden="true"'));
});

test('Round 6 (2): each flight option says its cabin, quietly: the cards, the list, the folded Flights row and Your plan\'s flight lines', async () => {
  const { dom } = start('#/', { theme: 'classic' });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'results', 'results');
    const cards = [...document.querySelectorAll('#mixWrap .fcard')];
    assert.ok(cards.length >= 1);
    for (const c of cards) assert.equal(c.querySelector('.mhead .mcab').textContent, ' · Economy');
    assert.equal(document.querySelectorAll('#mixWrap .fcard button.mcab, #mixWrap .fcard input.mcab').length, 0, 'a label, not a control');
    while (document.querySelector('#mixWrap [data-step]')) click(document.querySelector('#mixWrap [data-step]'));
    const fold = document.querySelector('.opfold[data-opfold="flights"] .opfoldt');
    assert.ok(fold && /^[^·]+ · Economy · /.test(fold.textContent), fold && fold.textContent);
    click(document.getElementById('mixReview'));
    assert.equal(state(), 'plan');
    const caps = [...document.querySelectorAll('#sec-flight .tlcap .tlcab')].map((x) => x.textContent);
    assert.ok(caps.length >= 2 && caps.every((t) => t === ' · Economy'), caps.join('|'));
  } finally { dom.restore(); }
});

test('Round 6 (3): Your plan\'s prices are larger, in one order: the total 34 px, each part 24 px, other plans\' parts 20 px, the per-person line 16 px', async () => {
  const { dom } = start('#/', { theme: 'coastal' });
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'results', 'results');
    while (document.querySelector('#mixWrap [data-step]')) click(document.querySelector('#mixWrap [data-step]'));
    click(document.getElementById('mixReview'));
    const fare = document.querySelector('#sec-flight .ffacts dd.pprice .strong');
    assert.ok(fare && /^\$[\d,]+$/.test(fare.textContent), 'the flight\'s fare');
    const stay = document.querySelector('#sec-stay .sg dd.pprice');
    assert.ok(stay && /\$[\d,]+/.test(stay.textContent), 'the stay\'s price');
    assert.equal(document.querySelector('#sec-stay .sfacts').querySelectorAll('dd.pprice').length, 1, 'only the price, not "Price checked"');
    assert.ok(document.querySelector('.opbook .pbar #tot') && document.querySelector('.opbook .pbar #tSub'));
  } finally { dom.restore(); }
  const r6 = css.slice(css.indexOf('/* (3) Your plan'));
  assert.ok(r6.includes('.op .ffacts dd.pprice .strong,.op .sg dd.pprice{font-size:var(--fs-h3);font-weight:500'));
  assert.ok(r6.includes('.op .salt .sp .strong{font-size:var(--fs-title)'));
  assert.ok(r6.includes('.opbook .pbar .t{font-size:var(--fs-total);line-height:1}'));
  assert.ok(r6.includes('.opbook .pbar .t small{font-size:var(--fs-body);letter-spacing:0;color:var(--ash)}'));
  assert.ok(r6.includes('@media (min-width:68.75em){.opbook .pbar .t{font-size:var(--fs-total)}.opbook .pbar .t small{font-size:var(--fs-body)}}'), 'desktop too (the polish round had made it 20 px)');
  // The pinned bar keeps its height (72 px), so the larger total moves nothing.
  assert.match(css, /\.opbook \.pbar\{position:fixed;left:0;right:0;bottom:0;z-index:6;min-height:72px;/);
});

test('Round 6 (5): a quiet look switch on the start page: the theme\'s emoji and name, a list of five looks; a pick applies at once and is kept; gone past the start page', async () => {
  const { dom, prefsSaved } = start('#/', { theme: 'classic', prefs: null });
  try {
    const btn = document.getElementById('opThemeBtn');
    assert.ok(btn && btn.closest('header.site'), 'in the header line');
    assert.equal(btn.getAttribute('aria-label'), 'Theme Classic: change the look');
    assert.match(btn.textContent, /🧭\s*Theme Classic/); // G11: the switch says what it is
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    const pop = document.getElementById('opThemePop');
    assert.ok(pop.hidden, 'closed at rest');
    click(btn);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.ok(!pop.hidden);
    assert.deepEqual([...pop.querySelectorAll('.opthpr')].map((r) => r.value), OP_THEMES.map((t) => t.id));
    assert.equal(pop.querySelector('.opthpr:checked').value, 'classic');
    const r = pop.querySelector('.opthpr[value="city"]');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(document.documentElement.dataset.opTheme, 'city', 'applied at once');
    assert.equal(localStorage.getItem('itinera.theme'), 'city', 'kept in this browser');
    await until(() => prefsSaved.some((x) => x.theme === 'city'), 'and for the traveler');
    assert.deepEqual(prefsSaved.at(-1), { theme: 'city' });
    assert.match(btn.textContent, /City lights/);
    // Esc closes the list and gives focus back to the switch.
    const esc = new Event('keydown', { bubbles: true });
    esc.key = 'Escape';
    r.dispatchEvent(esc);
    assert.ok(pop.hidden);
    assert.equal(document.activeElement, btn);
    // Past the start page it is gone (the chat's "change theme" does it there).
    send('A week in Lisbon in early October, the two of us.');
    await until(() => state() === 'asking', 'asking');
    assert.ok(document.getElementById('opThemeSw').hidden);
  } finally { dom.restore(); }
  // First visit: the welcome picker in the chat has its answer once the switch is used.
  const first = start('#/', { theme: false, prefs: null });
  try {
    await until(() => document.querySelector('.opthemes'), 'the welcome picker');
    click(document.getElementById('opThemeBtn'));
    const r = document.querySelector('#opThemePop .opthpr[value="alpine"]');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(document.querySelector('.opthemes'), null, 'the picker made way');
    assert.doesNotMatch(turns().join(' '), /Pick a look you like/);
  } finally { first.dom.restore(); }
  const r6 = css.slice(css.indexOf('/* (5) A quiet look switch'));
  assert.ok(r6.includes('body:not([data-op-state="empty"]) .opthsw{display:none}'));
  assert.match(r6, /\.opthb\{[^}]*min-height:44px;margin:calc\(-1 \* var\(--s-2\)\) calc\(-1 \* var\(--s-3\)\);[^}]*color:var\(--ash\)/, '44 px target, no height of its own in the header, ash');
  assert.ok(r6.includes('.opthb:hover,.opthb[aria-expanded="true"]{color:var(--op-btn);box-shadow:var(--ring)}'));
  assert.match(r6, /\.opthpop\{position:absolute;/, 'the list floats: nothing below moves');
});
