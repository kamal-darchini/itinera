// Approved backlog 3: calm motion, no jumps. Every change of the one page moves the same short, soft way
// (src/ui/motion.js): a step folding into its row and the next one rising in, a row unfolding, the plans
// landing, Home, a chat move. Only transform and opacity move; what the traveler reads stays where it is on
// screen; the window scrolls only when they went somewhere, calmly; reduced motion: the same end state at
// once. And a late AI layout never moves the traveler (it once sent the page back to Flights).
// The page is drawn in tests/fake-dom.js on sample data (no network, no paid call); where a test needs
// layout, it gives elements their places (documented tops) and lets the window really scroll.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { MOTION, calmScrollMs, calmEase, calmGlideFrom, calmRise, calmScrollTo, calmAnchor, calmHold, pinnedBottom } from '../src/ui/motion.js';
import { runCuration, previewFlights } from '../src/curation/engine.js';
import { firstFlights } from '../src/curation/rank.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const pageTsx = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
const shots = fs.readFileSync(path.join(ROOT, 'scripts/polish-shots.mjs'), 'utf8');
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
const RUN = '11111111-2222-4333-8444-555555555555';
const TRIP = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.';
const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

/** The local backend with a search the test ends (ctl()), and a scripted chat after the first words. */
function backend(script = () => ({ text: 'Noted.' })) {
  const b = localBackend(DATA, {});
  const searches = [];
  b.search = (brief, opts, onProgress) => new Promise((resolve, reject) => { searches.push({ brief, opts, onProgress, resolve, reject }); });
  b.ask = async (body) => {
    if (body.screen === 'home' && !body.brief && !body.run_id) return { ok: true, body: PLAN };
    const s = script(body) || { text: 'Noted.' };
    return { ok: true, body: { parts: [{ text: s.text || 'Noted.', source: 'our_data' }], cites: [], actions: s.actions || [], proposal: null, tools: [] } };
  };
  return { b, searches, ctl: () => searches[searches.length - 1] };
}

function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  if (o.reduce) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const be = backend(o.script);
  const { S, OP } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, o.state || {});
  return { dom, S, OP, ...be };
}
/** The steps of a Lisbon trip, as a saved trip opens them. */
function onResults(o = {}) {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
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
const state = () => document.getElementById('op').dataset.state;
const click = (el) => { assert.ok(el, 'the control'); el.click(); };
const nowStep = () => { const li = document.querySelector('.opprog .oppi.now .oppn'); return li ? li.textContent : ''; };
const proto = () => Object.getPrototypeOf(document.createElement('div'));

/** Every animation the page starts: the element, its frames and timing. */
function spyAnimations() {
  const p = proto();
  const was = p.animate;
  const log = [];
  p.animate = function (frames, opts) { log.push({ el: this, frames, opts }); return { finished: Promise.resolve(), cancel() {} }; };
  return { log, restore: () => { p.animate = was; } };
}
/**
 * A page with layout: each [selector, document top] gives matching elements their place (40 px tall, minus the
 * scroll); the window scrolls for real and every scroll is logged.
 */
function withLayout(tops, o = {}) {
  document.documentElement.getClientRects = () => [{}];
  // Frames on a real (ref'd) timer: the fake DOM's own timers are unref'd, and Node 22 ends a test that only waits on those.
  window.requestAnimationFrame = (fn) => realSetTimeout(() => fn(performance.now()), 4);
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: o.height || 9000, configurable: true });
  const p = proto();
  const was = p.getBoundingClientRect;
  p.getBoundingClientRect = function () {
    for (const [sel, t] of tops) {
      if (this.matches && this.matches(sel)) {
        const top = (typeof t === 'function' ? t(this) : t) - window.scrollY;
        return { top, bottom: top + 40, height: 40, width: 600, left: 0, right: 600, x: 0, y: top };
      }
    }
    return was.call(this);
  };
  const scrolls = [];
  window.scrollTo = (a, b) => { const x = typeof a === 'object' ? a : { top: b }; scrolls.push({ to: x.top, behavior: x.behavior }); window.scrollY = x.top; };
  window.scrollBy = (a, b) => { const d = typeof a === 'object' ? a.top : b; scrolls.push({ by: d }); window.scrollY += d; };
  return { scrolls, restore: () => { p.getBoundingClientRect = was; } };
}
const onlyTransformOpacity = (log) => log.every((a) => a.frames.every((f) => Object.keys(f).every((k) => k === 'opacity' || k === 'transform')));

// ---- The motion itself -------------------------------------------------------------------------------

test('Motion: short and soft (150–250 ms, the ease-out curve, no bounce); the token in the CSS is the same', () => {
  for (const ms of [MOTION.ms, MOTION.fade]) assert.ok(ms >= 150 && ms <= 250, String(ms));
  assert.ok(MOTION.delay < MOTION.ms, 'the next step waits a beat, not a whole move');
  assert.match(css, new RegExp(`--dur-move:${MOTION.ms}ms`));
  assert.match(css, /--ease-out:cubic-bezier\(\.16,1,\.3,1\)/);
  assert.equal(MOTION.ease, 'cubic-bezier(.16,1,.3,1)');
  // The curve lands softly and never passes its end (no bounce).
  assert.equal(calmEase(0), 0);
  assert.equal(calmEase(1), 1);
  let last = 0;
  for (let t = 0; t <= 1.0001; t += 0.05) { const v = calmEase(t); assert.ok(v >= last - 1e-9 && v <= 1, `t=${t}`); last = v; }
  assert.equal(calmEase(2), 1);
  // A calm scroll: 220 ms, a little longer for a longer way, never past 340 ms.
  assert.equal(calmScrollMs(0), 220);
  assert.ok(calmScrollMs(400) > 220 && calmScrollMs(400) < 340);
  assert.equal(calmScrollMs(50000), 340);
  // A long way lands most of it at once and glides only the last half window.
  assert.equal(calmGlideFrom(0, 300, 800), 0, 'a short way glides all of it');
  assert.equal(calmGlideFrom(0, 3000, 800), 2600);
  assert.equal(calmGlideFrom(3000, 0, 800), 400);
});

test('Motion: a new part rises (opacity and transform only, ease-out); with reduced motion nothing animates', () => {
  const dom = installFakeDom(PAGE);
  try {
    const el = document.createElement('div');
    const log = [];
    el.animate = (frames, opts) => { log.push({ frames, opts }); return {}; };
    calmRise(el, { from: 0.6, delay: 60 });
    assert.equal(log.length, 1);
    assert.deepEqual(log[0].frames, [{ opacity: 0.6, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }]);
    assert.equal(log[0].opts.duration, MOTION.ms);
    assert.equal(log[0].opts.delay, 60);
    assert.equal(log[0].opts.easing, MOTION.ease);
    window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
    assert.equal(calmRise(el), null);
    assert.equal(log.length, 1, 'reduced motion: no animation');
  } finally { dom.restore(); }
});

test('Motion: a calm scroll glides to its place in frames (one way, landing exactly); a long way lands most of it first; the traveler\'s wheel stops it; reduced motion jumps', async () => {
  const dom = installFakeDom(PAGE);
  try {
    const lay = withLayout([]);
    try {
      await calmScrollTo(600);
      assert.ok(lay.scrolls.length > 2, 'frames');
      assert.equal(lay.scrolls.at(-1).to, 600);
      assert.ok(lay.scrolls.every((x, i) => i === 0 || x.to >= lay.scrolls[i - 1].to));
      assert.ok(lay.scrolls.every((x) => x.behavior === 'auto'), 'our own glide, never the browser\'s smooth scroll');
      // A long way: the first step lands 400 px short (half the 800 px window), then it glides.
      lay.scrolls.length = 0;
      let plan = null;
      await calmScrollTo(5000, { onPlan: (x) => { plan = x; } });
      assert.equal(lay.scrolls[0].to, 4600);
      assert.deepEqual(plan, { from: 4600, to: 5000, ms: calmScrollMs(400) });
      assert.equal(lay.scrolls.at(-1).to, 5000);
      // The traveler's own wheel stops it where it is.
      lay.scrolls.length = 0;
      const p = calmScrollTo(4700);
      await tick(30);
      for (const fn of window.listeners.wheel || []) fn({ type: 'wheel' });
      await p;
      const at = window.scrollY;
      await tick(60);
      assert.equal(window.scrollY, at, 'stopped');
      assert.ok(at > 4700 && at < 5000, String(at));
      // Reduced motion: one jump.
      lay.scrolls.length = 0;
      window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
      await calmScrollTo(100);
      assert.deepEqual(lay.scrolls, [{ to: 100, behavior: 'auto' }]);
    } finally { lay.restore(); }
  } finally { dom.restore(); }
});

test('Motion: the reader\'s place is held: after a redraw the same option is where it was on screen (the window takes up its drift)', () => {
  const dom = installFakeDom(PAGE);
  try {
    const root = document.getElementById('app');
    root.innerHTML = '<div data-ref="hotel:a">A</div><div data-ref="hotel:b">B</div>';
    let shift = 0;
    const lay = withLayout([['[data-ref="hotel:a"]', () => 300 + shift], ['[data-ref="hotel:b"]', () => 500 + shift]]);
    try {
      window.scrollY = 200;
      const a = calmAnchor(root, '[data-ref]', 0);
      assert.deepEqual(a.parts.map((x) => x.key), ['data-ref=hotel:a', 'data-ref=hotel:b']);
      root.innerHTML = '<p>new line above</p><div data-ref="hotel:b">B</div><div data-ref="hotel:a">A</div>';
      shift = 120; // a line was added above them
      assert.equal(calmHold(a), 120);
      assert.deepEqual(lay.scrolls, [{ by: 120 }]);
      assert.equal(root.querySelector('[data-ref="hotel:a"]').getBoundingClientRect().top, 100, 'A is where it was');
      assert.equal(pinnedBottom([]), 0);
    } finally { lay.restore(); }
  } finally { dom.restore(); }
});

// ---- Steps: folding, unfolding, in place ------------------------------------------------------------------

test('A step folds into its row, the next one rises in below it, and the window glides so the row sits under the strip', async () => {
  const x = onResults();
  const anim = spyAnimations();
  const lay = withLayout([['.opfold', 1200], ['#mixWrap .mstep', 1260]]);
  try {
    window.scrollY = 2100; // deep in the flight cards
    const other = [...document.querySelectorAll('#mixWrap .fcard .opchoose')].find((b) => !b.hasAttribute('aria-pressed'));
    click(other);
    assert.equal(nowStep(), 'Lisbon hotel');
    const rows = [...document.querySelectorAll('.opfold')];
    assert.deepEqual(rows.map((r) => r.dataset.opfold), ['flights']);
    // The row settles in; then the hotel step rises (a beat later: one thing moves at a time).
    const rowAnim = anim.log.find((a) => a.el === rows[0]);
    assert.ok(rowAnim, 'the row settles in');
    assert.equal(rowAnim.opts.duration, MOTION.fade);
    const stepAnim = anim.log.find((a) => a.el.id === 'mix');
    assert.ok(stepAnim, 'the next step rises');
    assert.equal(stepAnim.opts.delay, MOTION.delay);
    assert.equal(stepAnim.opts.duration, MOTION.ms);
    assert.equal(stepAnim.opts.easing, MOTION.ease);
    assert.deepEqual(stepAnim.frames[0], { opacity: 0, transform: 'translateY(8px)' });
    assert.ok(onlyTransformOpacity(anim.log), 'only transform and opacity move');
    // One calm scroll up to the row, 16 px under the (here unpinned) strip: a long way lands most of it, then glides.
    await until(() => lay.scrolls.length && lay.scrolls.at(-1).to === 1184, 'the scroll lands');
    assert.ok(lay.scrolls.every((s, i) => s.by === undefined && (i === 0 || s.to <= lay.scrolls[i - 1].to)), JSON.stringify(lay.scrolls));
    assert.equal(lay.scrolls[0].to, 1184 + 400, 'the far part lands at once (half a window)');
  } finally { lay.restore(); anim.restore(); x.dom.restore(); }
});

test('A row unfolds: the step opens again where its row was (it rises in; no scroll when it is already in place); later rows close', async () => {
  const x = onResults();
  click(document.querySelector('#mixWrap [data-step="hotel"]'));
  const anim = spyAnimations();
  const lay = withLayout([['.opfold', 1200], ['#mixWrap .mstep', 1200]]);
  try {
    window.scrollY = 1184;
    click(document.querySelector('.opfold[data-opfold="flights"]'));
    assert.equal(nowStep(), 'Flights');
    assert.equal(document.querySelector('.opfold'), null);
    const stepAnim = anim.log.find((a) => a.el.id === 'mix');
    assert.ok(stepAnim && !stepAnim.opts.delay, 'it rises at once (no row to wait for)');
    await tick(20);
    assert.deepEqual(lay.scrolls, [], 'already in place: no scroll');
  } finally { lay.restore(); anim.restore(); x.dom.restore(); }
});

test('A redraw of the same step (another hotel ticked, a category, See all) moves nothing: no entrance replays, the reader\'s place holds', async () => {
  const x = onResults();
  click(document.querySelector('#mixWrap [data-step="hotel"]'));
  const anim = spyAnimations();
  const lay = withLayout([['[data-ref]', (el) => 900 + [...document.querySelectorAll('[data-ref]')].indexOf(el) * 10]]);
  try {
    window.scrollY = 700;
    const radio = [...document.querySelectorAll('#mixWrap .hcard .mradio')].find((r) => !r.checked);
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    const cat = document.querySelector('#mixWrap [data-cat]:not([aria-selected="true"])');
    if (cat) cat.click();
    await tick(20);
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.deepEqual(anim.log.filter((a) => a.el.id === 'mix' || (a.el.classList && a.el.classList.contains('mstep'))), [], 'the step does not flash in again');
    assert.ok(lay.scrolls.every((s) => s.by !== undefined), 'no scroll to anywhere; only the hold');
    assert.equal(window.scrollY >= 0, true);
  } finally { lay.restore(); anim.restore(); x.dom.restore(); }
  // The CSS entrance of a step is off on the one page (it replayed on every redraw); script moves a new step.
  assert.match(css, /\[data-one-page\] \.mstep:not\(\.folded\)\{animation:none\}/);
});

test('Reduced motion: the whole journey (a flight chosen, the hotel, the plan, back to Flights) ends in the same places with no animation and only instant scrolls', async () => {
  const x = onResults({ reduce: true });
  const anim = spyAnimations();
  const lay = withLayout([['.opfold', 1200], ['#mixWrap .mstep', 1260]]);
  try {
    window.scrollY = 2100;
    click([...document.querySelectorAll('#mixWrap .fcard .opchoose')].find((b) => !b.hasAttribute('aria-pressed')));
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.deepEqual(lay.scrolls, [{ to: 1184, behavior: 'auto' }], 'one jump, to the same place');
    click(document.getElementById('mixReview'));
    await until(() => state() === 'plan', 'the plan');
    click(document.querySelector('.opprog [data-opstep="flights"]'));
    assert.equal(nowStep(), 'Flights');
    assert.deepEqual(anim.log, [], 'nothing animates');
    assert.ok(lay.scrolls.every((s) => s.by !== undefined || s.behavior === 'auto'), JSON.stringify(lay.scrolls));
  } finally { lay.restore(); anim.restore(); x.dom.restore(); }
});

// ---- The plans landing, Home, a chat move ---------------------------------------------------------

/** The sample search for a brief, and its first flights as the server sends them. */
function sampleRun(brief) {
  const found = searchSample(brief, offers, airports, NOW);
  const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config, airports, now: NOW });
  const early = firstFlights(previewFlights({ brief, config, airports, now: NOW, flights: found.flights }), brief, config);
  return { result, early };
}
/** Send the trip, wait for its search; the first flights are on the page. */
async function searching(x) {
  send(TRIP);
  await until(() => x.searches.length === 1, 'the search');
  const c = x.ctl();
  const run = sampleRun(c.brief);
  c.opts.onFlights({ type: 'flights', part: 'trip', ...run.early });
  await until(() => document.querySelector('#sec-early [data-ref]'), 'the first flights');
  return { c, run };
}

test('The plans land where the traveler is: a flight they were reading among the first results stays where it is on screen (no scroll to the top)', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    const ref = [...document.querySelectorAll('#sec-early [data-ref]')].map((e) => e.dataset.ref).find((r) => run.result.plans.some((p) => `flight:${p.flight.id}` === r) || run.result.flights.some((f) => `flight:${f.id}` === r));
    assert.ok(ref, 'a first flight the steps show too');
    const anim = spyAnimations();
    const lay = withLayout([[`#sec-early [data-ref="${ref}"]`, 600], [`#sec-plans [data-ref="${ref}"]`, 750]]);
    try {
      window.scrollY = 400; // reading the first flights, 200 px down the window
      c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
      await until(() => state() === 'results', 'the plans');
      assert.ok(document.querySelector(`#sec-plans [data-ref="${ref}"]`), 'the same flight on the Flights step');
      assert.deepEqual(lay.scrolls, [{ by: 150 }], 'held: the window takes up the 150 px the step moved it');
      assert.equal(document.querySelector(`#sec-plans [data-ref="${ref}"]`).getBoundingClientRect().top, 200, 'where it was on screen');
      const sec = document.getElementById('sec-plans');
      const rise = anim.log.find((a) => a.el === sec);
      assert.ok(rise, 'the steps rise in');
      assert.deepEqual(rise.frames[0], { opacity: 0.6, transform: 'translateY(8px)' });
    } finally { lay.restore(); anim.restore(); }
  } finally { x.dom.restore(); }
});

test('Home: the first page rises back in (none with reduced motion); the window is at the top at once (a new page)', () => {
  for (const reduce of [false, true]) {
    const x = onResults({ reduce });
    const anim = spyAnimations();
    try {
      click(document.getElementById('opHome'));
      assert.equal(state(), 'empty');
      const hero = anim.log.find((a) => a.el.id === 'opHero');
      if (reduce) assert.deepEqual(anim.log, []); else assert.ok(hero && hero.frames[0].opacity === 0.6, 'the headline rises in');
    } finally { anim.restore(); x.dom.restore(); }
  }
});

test('A chat move (go_to a step) moves the page exactly as the tap does: the row settles, the step rises, one calm scroll', async () => {
  const x = onResults({ script: () => ({ text: 'Here are the Lisbon hotels.', actions: [{ type: 'go', what: 'Opened the Lisbon hotels', place: 'hotel_lisbon', view: '' }] }) });
  const anim = spyAnimations();
  const lay = withLayout([['.opfold', 1200], ['#mixWrap .mstep', 1260]]);
  try {
    window.scrollY = 300;
    send('show me the hotels');
    await until(() => nowStep() === 'Lisbon hotel', 'the hotel step');
    assert.ok(anim.log.find((a) => a.el.classList && a.el.classList.contains('opfold')), 'the row settles in');
    assert.ok(anim.log.find((a) => a.el.id === 'mix'), 'the step rises');
    await until(() => lay.scrolls.length && lay.scrolls.at(-1).to === 1184, 'one calm scroll');
    const targets = new Set(lay.scrolls.map((s) => s.to));
    assert.ok(lay.scrolls.every((s, i) => i === 0 || s.to >= lay.scrolls[i - 1].to) && targets.has(1184), 'one way, one place');
  } finally { lay.restore(); anim.restore(); x.dom.restore(); }
});

test('The browser\'s hashchange for an address the page just drew itself doesn\'t draw it again (no second fade, no flicker)', () => {
  const x = onResults();
  try {
    click(document.querySelector('#mixWrap [data-step="hotel"]'));
    const sec = document.getElementById('sec-plans');
    const html = sec.innerHTML;
    for (const fn of window.listeners.hashchange || []) fn({ type: 'hashchange' });
    assert.equal(document.getElementById('sec-plans'), sec);
    assert.equal(sec.innerHTML, html, 'not drawn twice');
    assert.equal(nowStep(), 'Lisbon hotel');
  } finally { x.dom.restore(); }
});

// ---- A late AI layout never moves the traveler (fix b) ---------------------------------------------

/** The layout the AI sends ~13 s after the plans: words, an order, emphasis, and its own pick of plans. */
function lateLayout(result) {
  const plans = JSON.parse(JSON.stringify(result.plans));
  // Its own choice of alternatives: the second plan is another pair.
  if (plans[1]) plans[1] = { ...plans[1], stay: { ...plans[1].stay, id: 'another-hotel' } };
  const hotel = result.plans[0].stay.name;
  const layout = {
    plans_page: ['lead', 'notes', 'compare_table', 'how_we_picked'], compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'prices'],
    plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'], emphasis: ['walk'],
    why_lines: { [result.plans[0].key]: 'The lowest total, with a stay near the center', ...(plans[1] ? { [plans[1].key]: 'A different pair' } : {}) },
    alternatives: ['best_located', 'more_comfort'], caveat_lines: {}, area_notes: { [hotel]: 'A quiet street two blocks from the river' },
  };
  return { layout, result: { ...result, plans, layout } };
}
/** Everything that says where the traveler is and what they see. */
function place(S, OP) {
  const sec = document.getElementById('sec-plans');
  return {
    hash: location.hash, state: state(), step: nowStep(), chosen: OP.chosen,
    picks: S.mix ? JSON.stringify({ f: S.mix.f, s: S.mix.s, step: S.mix.step, lists: S.mix.lists || {}, cats: S.mix.cats || {}, views: S.mix.views || {} }) : '',
    sections: [...document.getElementById('opSecs').children].map((e) => e.dataset.sec).join(), plansNode: sec, plansHtml: sec ? sec.innerHTML : '',
    plans: S.result.plans.map((p) => `${p.key}:${p.flight.id}/${p.stay.id}`).join(), scroll: window.scrollY,
  };
}

test('Fix b: a late AI layout while the traveler is on a hotel step (another hotel ticked, a category and See all open, scrolled down) moves nothing', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'the plans');
    click([...document.querySelectorAll('#mixWrap .fcard .opchoose')].find((b) => !b.hasAttribute('aria-pressed')));
    assert.equal(nowStep(), 'Lisbon hotel');
    const radio = [...document.querySelectorAll('#mixWrap .hcard .mradio')].find((r) => !r.checked);
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    const cat = document.querySelector('#mixWrap [data-cat]:not([aria-selected="true"])');
    if (cat) cat.click();
    const all = document.querySelector('#mixWrap [data-all]');
    if (all) all.click();
    window.scrollY = 900;
    const before = place(x.S, x.OP);
    const result = x.S.result;
    const anim = spyAnimations();
    const lay = withLayout([['[data-ref]', 1000]]);
    try {
      c.opts.onLayout(lateLayout(run.result));
      await tick(30);
      const after = place(x.S, x.OP);
      for (const k of Object.keys(before)) assert.equal(after[k], before[k], `${k} unchanged`);
      assert.deepEqual(lay.scrolls, [], 'no scroll');
      assert.deepEqual(anim.log, [], 'nothing animates');
      assert.equal(x.S.result, result, 'the same trip on screen');
      // Its words are kept for the next draw; its own choice of plans is not taken.
      assert.equal(x.S.result.layout.area_notes[run.result.plans[0].stay.name], 'A quiet street two blocks from the river');
      assert.equal(x.S.result.layout.why_lines[run.result.plans[0].key], 'The lowest total, with a stay near the center');
      if (run.result.plans[1]) assert.equal(x.S.result.layout.why_lines[run.result.plans[1].key], undefined, 'no why line for a pair that is not on screen');
      assert.deepEqual(x.S.result.layout.alternatives, []);
    } finally { lay.restore(); anim.restore(); }
  } finally { x.dom.restore(); }
});

test('Fix b: a late AI layout on Your plan moves nothing (same plan, address, sections, scroll)', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'the plans');
    while (document.querySelector('#mixWrap [data-step]')) click(document.querySelector('#mixWrap [data-step]'));
    click(document.getElementById('mixReview'));
    await until(() => state() === 'plan', 'the plan');
    window.scrollY = 1500;
    const before = place(x.S, x.OP);
    const nodes = [...document.getElementById('opSecs').children];
    const anim = spyAnimations();
    const lay = withLayout([['.opsec', 1000]]);
    try {
      c.opts.onLayout(lateLayout(run.result));
      await tick(30);
      const after = place(x.S, x.OP);
      for (const k of Object.keys(before)) assert.equal(after[k], before[k], `${k} unchanged`);
      assert.deepEqual([...document.getElementById('opSecs').children], nodes, 'the same sections, not drawn again');
      assert.deepEqual(lay.scrolls, []);
      assert.deepEqual(anim.log, []);
      assert.equal(x.OP.chosen, before.chosen);
    } finally { lay.restore(); anim.restore(); }
  } finally { x.dom.restore(); }
});

test('Fix b: a layout that comes before the plans are drawn is kept and its words apply when they land (no redraw later)', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    c.opts.onLayout(lateLayout(run.result));
    c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
    await until(() => state() === 'results', 'the plans');
    assert.equal(x.S.result.layout.area_notes[run.result.plans[0].stay.name], 'A quiet street two blocks from the river');
    assert.equal(nowStep(), 'Flights');
  } finally { x.dom.restore(); }
});

// ---- No jumps: a saved trip opening, the audit's budget ----------------------------------------------

test('No jumps: past the start page the footer waits below the fold (a saved trip\'s link reserves it before the script runs); a saved trip\'s outline fades into its steps', async () => {
  assert.match(css, /body\.opopen #app,body\.opfirst #app,body\[data-op-state\]:not\(\[data-op-state="empty"\]\):not\(\[data-op-state="page"\]\) #app\{min-height:100vh\}/);
  assert.match(pageTsx, /if\(\/\^#\\\\\/trip\\\\\/\/\.test\(location\.hash\)\)\{document\.body\.classList\.add\('opopen'\);if\(innerWidth>=1100\)document\.body\.classList\.add\('opdock'\)\}else\{try\{if\(!localStorage\.getItem\('itinera\.theme'\)\)document\.body\.classList\.add\('opfirst'\)\}catch\(e\)\{\}\}/);
  // A saved trip's link: the inline script reserved the page; the store answers a moment later.
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const dom = installFakeDom(PAGE);
  askReset();
  document.body.classList.add('opopen');
  localStorage.setItem('itinera.theme', 'classic');
  const be = backend();
  let answer;
  be.b.loadRun = () => new Promise((r) => { answer = r; });
  const anim = spyAnimations();
  const lay = withLayout([]);
  try {
    onePageTestStart({ data: DATA, backend: be.b, onePage: true }, `#/trip/${RUN}`, {});
    assert.equal(state(), 'searching', 'opening: the outline holds the page');
    assert.equal(document.body.classList.contains('opopen'), false, 'the page has its state now: the CSS keeps the footer below the fold');
    const outline = document.getElementById('sec-plans');
    assert.ok(outline && outline.querySelector('.skcard, .skbar, [aria-hidden]'), 'the outline');
    await until(() => typeof answer === 'function', 'the store is asked');
    answer({ ok: true, run: { id: RUN, status: 'done', checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], brief, result } });
    await until(() => state() === 'results', 'the steps');
    const sec = document.getElementById('sec-plans');
    assert.equal(sec, outline, 'the same section: the outline becomes the steps in place');
    const fade = anim.log.filter((a) => a.el === sec).at(-1); // the outline rose in when it was drawn; then it fades into the steps
    assert.ok(fade, 'it fades into the steps');
    assert.ok(fade.frames.every((f) => !f.transform || f.transform === 'translateY(0px)' || f.transform === 'none'), 'in place: no movement');
    assert.deepEqual(lay.scrolls, [], 'at the top already: no scroll');
  } finally { lay.restore(); anim.restore(); dom.restore(); }
});

test('The audit holds the page to a layout-shift budget of 0.02 per state', () => {
  assert.match(shots, /CLS_BUDGET = 0\.02/);
  assert.match(shots, /over the layout-shift budget/);
});
