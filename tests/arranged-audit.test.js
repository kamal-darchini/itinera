// Arranged audit (2026-11-22, docs/design/arranged-audit.md): the AI-arranged states and a first search's layout
// shift. Every traveler now sees the AI's arrangement; the audit drew it (groups, big/compact/featured cards, fold
// rows, "Moved up", the plan's parts) at 1280 and 1520, light and dark, all five themes, and replayed a first live
// search as its stream (scripts/first-search-cls.mjs). What it fixed is held here: the first search re-forms in one
// fade where it used to jump (0.266 → 0.001 over a 2-city run at 1280), a chat move goes to where the part went,
// the "Moved up" mark sits on the line it names, and the arranged cards' look (CSS, measured in the browser).
// Fake DOM on sample data: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { runCuration, previewFlights } from '../src/curation/engine.js';
import { firstFlights } from '../src/curation/rank.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { checkContrast } from '../scripts/contrast.mjs';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, runSample, NOW, TODAY } from './helpers.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const fsScript = fs.readFileSync(path.join(ROOT, 'scripts/first-search-cls.mjs'), 'utf8');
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
  window.innerWidth = globalThis.innerWidth = o.width || 1280;
  localStorage.setItem('itinera.theme', 'classic');
  if (o.before) o.before();
  const be = backend(o.script);
  const { S, OP } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, o.state || {});
  return { dom, S, OP, ...be };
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
const proto = () => Object.getPrototypeOf(document.createElement('div'));
function spyAnimations() {
  const p = proto();
  const was = p.animate;
  const log = [];
  p.animate = function (frames, opts) { log.push({ el: this, frames, opts }); return { finished: Promise.resolve(), cancel() {} }; };
  return { log, restore: () => { p.animate = was; } };
}
/** Elements matching a selector get a document top (40 px tall); the window scrolls for real and logs each scroll. */
function withLayout(tops) {
  document.documentElement.getClientRects = () => [{}];
  window.requestAnimationFrame = (fn) => realSetTimeout(() => fn(performance.now()), 4);
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 9000, configurable: true });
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
  window.scrollTo = (a, b) => { const x = typeof a === 'object' ? a : { top: b }; scrolls.push({ to: x.top }); window.scrollY = x.top; };
  window.scrollBy = (a, b) => { const d = typeof a === 'object' ? a.top : b; scrolls.push({ by: d }); window.scrollY += d; };
  return { scrolls, restore: () => { p.getBoundingClientRect = was; } };
}
/** A fade from nothing, in place: the first frame is opacity 0 and nothing moves. */
const fadedIn = (log, el) => log.some((a) => a.el === el && a.frames[0].opacity === 0 && a.frames.every((f) => !f.transform || /^translateY\(0px\)$|^none$/.test(f.transform)));

function sampleRun(brief) {
  const found = searchSample(brief, offers, airports, NOW);
  const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config, airports, now: NOW });
  const early = firstFlights(previewFlights({ brief, config, airports, now: NOW, flights: found.flights }), brief, config);
  return { result, early };
}
async function searching(x) {
  send(TRIP);
  await until(() => x.searches.length === 1, 'the search');
  const c = x.ctl();
  const run = sampleRun(c.brief);
  c.opts.onFlights({ type: 'flights', part: 'trip', ...run.early });
  await until(() => document.querySelector('#sec-early [data-ref]'), 'the first flights');
  return { c, run };
}

// ---- A first search, state by state (was 0.266 over a 2-city run at 1280, 0.49 over a 1-city run at 1520) ----

test('First search: the start page giving way to the trip (the chat\'s go-ahead, no tap) re-forms the column in one fade from 0', async () => {
  const x = start('#/');
  const anim = spyAnimations();
  try {
    assert.ok(!document.getElementById('opHero').hidden, 'the start page');
    send(TRIP);
    await until(() => ['reading', 'asking', 'searching'].includes(state()), 'the reading');
    assert.ok(document.getElementById('opHero').hidden, 'the headline left');
    assert.ok(fadedIn(anim.log, document.getElementById('op')), 'the column fades in at its new place (no counted shift)');
    assert.ok(fadedIn(anim.log, document.querySelector('.opfoot')), 'and the footer with it');
  } finally { anim.restore(); x.dom.restore(); }
});

test('First search: the plans land where the progress was in one fade from 0; with the window unscrolled no first card is "held" (the steps\' top shows)', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    const anim = spyAnimations();
    // The first flights peek at the bottom of an unscrolled window (live: the hold scrolled the first view 317 px).
    const lay = withLayout([['#sec-early [data-ref]', 770], ['#sec-plans [data-ref]', 560]]);
    try {
      window.scrollY = 0;
      c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
      await until(() => state() === 'results', 'the plans');
      await tick(30);
      assert.deepEqual(lay.scrolls.filter((s) => s.by !== undefined), [], 'no hold: nothing was being read');
      assert.equal(window.scrollY, 0, 'the steps from their top');
      for (const id of ['opProg', 'opSecs']) assert.ok(fadedIn(anim.log, document.getElementById(id)), `${id} fades in at its new place`);
      assert.ok(fadedIn(anim.log, document.querySelector('.opfoot')), 'the footer too');
    } finally { lay.restore(); }
    anim.restore();
  } finally { x.dom.restore(); }
});

test('First search: scrolled down to the first flights, the card being read is held in place and the rest re-forms around it in the same fade', async () => {
  const x = start('#/');
  try {
    const { c, run } = await searching(x);
    const ref = [...document.querySelectorAll('#sec-early [data-ref]')].map((e) => e.dataset.ref).find((r) => run.result.flights.some((f) => `flight:${f.id}` === r));
    const anim = spyAnimations();
    const lay = withLayout([[`#sec-early [data-ref="${ref}"]`, 600], [`#sec-plans [data-ref="${ref}"]`, 750]]);
    try {
      window.scrollY = 400;
      c.resolve({ result: run.result, sample: true, now: NOW, runId: RUN });
      await until(() => state() === 'results', 'the plans');
      assert.deepEqual(lay.scrolls, [{ by: 150 }], 'held');
      assert.ok(fadedIn(anim.log, document.getElementById('opSecs')));
    } finally { lay.restore(); anim.restore(); }
  } finally { x.dom.restore(); }
});

test('First search: while the search runs the footer waits a window below the first flights (it is never pushed as the next leg lands)', () => {
  assert.ok(css.includes('.op[data-state="searching"] #opSecs{min-height:100vh}'));
});

test('First search: the replay script measures each state against the 0.02 budget, the stream as the live run sent it, no paid call', () => {
  assert.match(fsScript, /const BUDGET = Number\(opt\('budget', '0\.02'\)\)/);
  assert.match(fsScript, /paid_calls_enabled !== false\) die/);
  assert.match(fsScript, /\['localhost', '127\.0\.0\.1', '\[::1\]', '::1'\]\.includes\(host\)/);
  for (const ev of ["type: 'flights'", "type: 'result'", "type: 'layout'", "step: 'part'", "type: 'ping'"]) assert.ok(fsScript.includes(ev), ev);
  assert.match(fsScript, /process\.exit\(over \? 1 : 0\)/, 'a state over the budget fails the run');
  // The audit draws the AI's arrangement on sample data and walks saved trips through every step.
  for (const s of ['--arrange', '--reopen-walk', '-open`', 'plan-folded', 'plan-moved']) assert.ok(shots.includes(s), s);
  assert.match(shots, /const CLS_BUDGET = 0\.02;/);
});

test('The docking re-form fades the page box itself (at 1520 the centred page slid left as the chat docked: 0.073)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
  assert.match(src, /const page = document\.querySelector\('\.page'\);/);
  assert.match(src, /for \(const el of \[page \|\| opById\('op'\), chat && !\(page && page\.contains\(chat\)\) \? chat : null\]\) calmFade\(el, \{ from: 0, ms: MOTION\.ms \}\);/);
});

// ---- The plan's parts, moved by the chat --------------------------------------------------------------

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
const secOrder = () => [...document.getElementById('opSecs').children].filter((e) => !e.hidden).map((e) => e.dataset.sec);

test('A part the chat moves up: the page goes to where it went (it went to where its glide started: the bottom of the plan), and "Moved up" sits on the line it names', async () => {
  const script = () => ({ text: 'Moved the price breakdown up.', actions: [{ type: 'arrange', what: 'Moved the price breakdown up', scope: 'plan', plan: { move: 'costs', before: 'flight', fold: [], unfold: [] } }] });
  const made = runSample(TRIP, { start: '2027-10-04', end: '2027-10-11' });
  const x = start(`#/trip/${RUN}/plan/cheapest`, { script, state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  const was = globalThis.getComputedStyle;
  try {
    await until(() => document.getElementById('sec-costs'), 'the plan');
    assert.ok(secOrder().indexOf('costs') > secOrder().indexOf('flight'));
    // Laid out at 1000 px once moved; its glide starts 2,600 px lower (where it was), and that is what a rect says.
    const glide = { y: 2600 };
    const lay = withLayout([['#sec-costs', () => 1000 + glide.y]]);
    globalThis.getComputedStyle = (el) => ({ getPropertyValue: () => '', transform: el && el.id === 'sec-costs' && glide.y ? `matrix(1, 0, 0, 1, 0, ${glide.y})` : 'none' });
    try {
      window.scrollY = 0;
      send('put the price breakdown first');
      await until(() => secOrder().indexOf('costs') < secOrder().indexOf('flight'), 'the move');
      await until(() => lay.scrolls.length && lay.scrolls.at(-1).to !== undefined, 'one scroll');
      await tick(400);
      const to = lay.scrolls.filter((s) => s.to !== undefined).at(-1).to;
      assert.ok(to > 800 && to < 1000, `to the part's place (${to}), not the glide's start`);
    } finally { lay.restore(); }
    // The breakdown has no heading: the mark follows its one line.
    const mark = document.querySelector('#sec-costs .opfrom');
    assert.ok(mark && mark.closest('summary'), 'on the "Price breakdown" line');
    assert.match(mark.textContent, /^Moved up · from the chat$/);
    assert.ok(css.includes('summary > .opfrom{display:inline-block;'));
  } finally { globalThis.getComputedStyle = was; x.dom.restore(); }
});

test('A part with a heading keeps the mark under it (2 cities: the Porto stay moved above the flights)', async () => {
  const script = () => ({ text: 'Done.', actions: [{ type: 'arrange', what: 'Moved', scope: 'plan', plan: { move: 'stay-porto', before: 'flight', fold: [], unfold: [] } }] });
  const made = twoCity();
  const x = start(`#/trip/${RUN}/plan/cheapest`, { script, state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    await until(() => document.getElementById('sec-stay-porto'), 'the plan');
    send('move the Porto hotel above the flights');
    await until(() => secOrder().indexOf('stay-porto') < secOrder().indexOf('flight'), 'the move');
    const mark = document.querySelector('#sec-stay-porto .opfrom');
    assert.equal(mark.tagName.toLowerCase(), 'p');
    assert.ok(!mark.closest('summary'));
    assert.equal(mark.previousElementSibling && mark.previousElementSibling.tagName.toLowerCase(), 'h4', 'right under its heading');
  } finally { x.dom.restore(); }
});

// ---- The arranged cards' look (measured in the browser; held here as rules) ---------------------------

test('Arranged look: a card alone on its row is laid out for its width (out and back side by side, one-way line beside its price, Choose at its own width)', () => {
  for (const rule of [
    '.mcard.mfeat .mtrade:empty,.mg-big .fcard .mtrade:empty{display:none}',
    '.fcard.mfeat .fvls,.mg-big .fcard .fvls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))',
    '.fcard.mfeat .fsel:not(:has(.fvl + .fvl)) .mprice',
    '.fcard.mfeat > .opchoose,.mg-big .fcard > .opchoose{flex:none;width:auto;margin-left:auto;',
    '.hcard.mfeat > .opchoose{flex:none;width:auto;',
    '.hcard.mfeat .hph{contain:size;align-self:stretch;min-height:12.5rem}',
  ]) assert.ok(css.includes(rule), rule);
});

test('Arranged look: compact cards are the quieter ones (no "in N plans" line, no shared dates, the neutral Choose); compact hotels three to a row in the column', () => {
  assert.ok(css.includes('.mcard.mcompact .minp,.fcard.mcompact .fvdate{display:none}'));
  assert.ok(css.includes('.op .mcard.mcompact .opchoose:not(.ghost){background:var(--fill);color:var(--ink)}'));
  assert.ok(css.includes('@container (min-width:40rem){.mcatp .mg-compact .mhotels{grid-template-columns:repeat(3,minmax(0,1fr))}}'));
  assert.ok(!css.includes('@container (min-width:40rem){.mcatp .mg-compact .mhotels{grid-template-columns:repeat(4,minmax(0,1fr))}}'), 'four only where a row is wide enough');
  // The neutral button is ink on the chip fill: 4.5:1 in light and dark (the theme washes are checked on pixels).
  const fails = checkContrast(css).filter((p) => !p.ok);
  assert.deepEqual(fails, []);
});

test('Arranged look: folded rows that follow each other sit 8 px apart; the plan\'s total bar never covers the footer', () => {
  assert.ok(css.includes('.mgroups > .mgfolded + .mgfolded{margin-top:calc(var(--s-2) - var(--s-5))}'));
  assert.ok(css.includes('.opsecs > .opsec.opcollapsed + .opsec.opcollapsed{margin-top:var(--s-2)}'));
  assert.ok(css.includes('@media (min-width:68.75em){body.opbooked .page{padding-bottom:var(--pbar-h,72px)}}'));
  const added = css.slice(css.indexOf('/* ---- Arranged audit (docs/design/arranged-audit.md)'));
  assert.doesNotMatch(added.slice(0, added.indexOf('@media (min-width:68.75em){body.opbooked')), /#[0-9a-fA-F]{3,6}\b|rgb\(/, 'tokens only');
  // A-8: the plan's part lines are 24 px targets on desktop.
  assert.ok(css.includes('.op dd > a.ext{display:inline-block;min-height:24px;line-height:24px}}'));
});

// ---- PL, live at 1024 × 768: the pick bar and the chat never overlap at any desktop width ---------------------

test('1024 and 1100: below 1100 px the chat is the bar at the bottom and the pick bar stands on it (its height is --op-dock); from 1100 the chat is a column the page ends at', async () => {
  for (const width of [1024, 1100]) {
    let restore = () => {};
    const props = {};
    const made = runSample(TRIP, { start: '2027-10-04', end: '2027-10-11' });
    const x = start(`#/trip/${RUN}`, {
      width,
      before: () => {
        const p = proto();
        const was = p.getBoundingClientRect;
        p.getBoundingClientRect = function () { return this.id === 'opCompose' ? { top: 668, bottom: 768, height: 100, width, left: 0, right: width, x: 0, y: 668 } : was.call(this); };
        restore = () => { p.getBoundingClientRect = was; };
        document.documentElement.style.setProperty = (k, v) => { props[k] = v; };
      },
      state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() },
    });
    try {
      await until(() => document.querySelector('#mixWrap .mixbar'), 'the pick bar');
      await until(() => document.body.classList.contains(width < 1100 ? 'opphone' : 'opdock'), 'the chat placed');
      if (width < 1100) {
        assert.ok(!document.body.classList.contains('opdock'));
        assert.equal(props['--op-dock'], '100px', 'the bottom chat\'s height');
      } else {
        assert.ok(!document.body.classList.contains('opphone'));
        assert.equal(props['--op-dock'], '0px', 'no bottom chat to stand on');
      }
    } finally { restore(); x.dom.restore(); }
  }
  // The rules that keep them apart: the bar stands on the bottom chat; the docked chat column is outside the page.
  assert.ok(css.includes('body.opphone .mixbar{bottom:var(--op-dock,0px)}'));
  assert.ok(css.includes('body.opdock .page{margin-right:var(--ask-w)}'));
  assert.ok(css.includes('@media (max-width:640px){body.opphone .page:has(.mixbar){padding-bottom:calc(var(--ibar-h,160px) + var(--op-dock,0px))}}'));
  // Measured in the browser by the audit: a pinned bar over "See your plan" is a `_click-blocked` finding.
  assert.match(shots, /_click-blocked/);
});
