// The future-proof guard for "the AI can do literally anything on the page" (Kamal, 2026-11-22; src/ui/act.js).
// It walks every state of the one page in the test DOM (tests/fake-dom.js) and fails when a visible
// interactive element has no ref the chat's `act` can name, so a new button can't ship out of the chat's
// reach. It also presses every free control from a fresh page and fails when one starts a paid call
// without carrying data-paid (so a new paid button can't ship unmarked), and checks the refs are stable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, versionsTestSeed } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { pageControls, findControl, actVisible, actPerform, actKind, actEffect } from '../src/ui/act.js';
import { recordTrip, tripEntry, TRIPS_KEY } from '../src/ui/trips.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a><form class="signout" data-confirm="Sign out of Itinera"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
const RUN2 = '22222222-3333-4444-8555-666666666666';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}

/** Interactive, by an independent definition (wider than act's own list): what a traveler could press or type in. */
const INTERACTIVE = 'a, button, input, select, textarea, summary, [role], [tabindex], [contenteditable], [data-hmrow], [onclick]';
const PRESSABLE_ROLES = new Set(['button', 'link', 'tab', 'checkbox', 'radio', 'switch', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'slider', 'spinbutton', 'combobox', 'textbox', 'searchbox', 'treeitem', 'gridcell']);
function interactive(el) {
  const tag = el.localName;
  if (tag === 'a') return el.getAttribute('href') !== null;
  if (tag === 'input') return el.getAttribute('type') !== 'hidden';
  if (['button', 'select', 'textarea', 'summary'].includes(tag)) return true;
  if (PRESSABLE_ROLES.has(el.getAttribute('role') || '')) return true;
  const ti = el.getAttribute('tabindex');
  if (ti !== null && Number(ti) >= 0) return true;
  return el.getAttribute('contenteditable') === 'true' || el.hasAttribute('data-hmrow') || el.hasAttribute('onclick');
}

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

/** A fresh one page with a spy on the backend's paid calls. */
function start(hash, state = {}, o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  const paid = [];
  for (const k of ['search', 'searchCabin', 'shiftSplit']) { const f = b[k]; if (typeof f === 'function') b[k] = (...a) => { paid.push(k); return f.apply(b, a); }; }
  window.open = () => ({});
  if (o.trips) {
    for (const [id, x] of o.trips) recordTrip(sessionStorage, tripEntry({ runId: id, brief: x.brief, result: x.result, checkedAt: new Date(NOW).toISOString(), places, now: NOW }));
  }
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, hash, state);
  return { dom, S, OP, paid, b };
}
const oneCity = () => runSample(LISBON_TEXT, LISBON_DATES);
const results = (two = false) => { const { brief, result } = two ? twoCity() : oneCity(); return { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() }; };
const click = (sel) => { const el = document.querySelector(sel); assert.ok(el, sel); el.click(); };
const toPlan = () => { while (document.querySelector('#mixWrap [data-step]')) click('#mixWrap [data-step]'); click('#mixReview'); };
/** A trip reopened 3 days after its search, on its plan: the stale line offers Check prices again. */
const stalePlan = () => { const x = start(`#/trip/${RUN}`, { ...results(), checkedAt: new Date(Date.now() - 3 * 86400000).toISOString(), reopened: true }); toPlan(); return x; };

/** Compare plans (#97): the trip on screen with 2 more versions (one still searching when asked), drawn at once. */
const RUN3 = '33333333-4444-4555-8666-777777777777';
function seedVersions(o = {}) {
  const b = oneCity();
  const v1 = runSample(LISBON_TEXT, { start: '2027-10-01', end: '2027-10-08' });
  const runs = { [RUN2]: { result: v1.result, brief: v1.brief, checkedAt: new Date(NOW).toISOString(), sample: true, text: LISBON_TEXT } };
  const rows = [
    { id: 'v0', run: RUN, label: 'Oct 4 – 11', sub: 'First search', state: 'landed', start: b.brief.dates.start, end: b.brief.dates.end, dest: 'lisbon' },
    { id: 'v1', run: RUN2, label: 'Oct 1 – 8', sub: '3 days earlier', state: 'landed', start: '2027-10-01', end: '2027-10-08', dest: 'lisbon' },
    o.searching ? { id: 'v2', run: null, label: 'Oct 11 – 18', sub: 'The week after', state: 'searching', stage: 'Checking hotels…', start: '2027-10-11', end: '2027-10-18', dest: 'lisbon' }
      : { id: 'v2', run: null, label: 'Oct 18 – 25', sub: 'Two weeks after', state: 'failed', start: '2027-10-18', end: '2027-10-25', dest: 'lisbon' },
  ];
  versionsTestSeed(rows, runs);
  assert.equal(document.querySelectorAll('#sec-versions [data-vtile]').length, 3, 'the strip is drawn');
}

/** Every state of the one page, each built fresh: [name, build]. */
const STATES = [
  ['the first page', () => start('#/')],
  ['the first page, the look switch open', () => { const x = start('#/'); const b = document.getElementById('opThemeBtn'); if (b) b.click(); return x; }],
  ['the flights step', () => start(`#/trip/${RUN}`, results())],
  ['the flights step, all flights listed', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-all]'); return x; }],
  ['the flights step, two compared', () => { const x = start(`#/trip/${RUN}`, results()); const t = [...document.querySelectorAll('#mixWrap [data-cmp]')]; t[0].click(); t[1].click(); return x; }],
  ['the hotel step', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-step]'); return x; }],
  ['the hotel step, a category', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-step]'); click('#mixWrap [data-cat]:not([aria-selected="true"])'); return x; }],
  ['the hotel step, the map', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-step]'); const m = [...document.querySelectorAll('#mixWrap [data-hview]')].find((b) => b.getAttribute('aria-pressed') !== 'true'); if (m) m.click(); return x; }],
  ['the hotel step, all hotels', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-step]'); click('#mixWrap [data-all]'); return x; }],
  ['the hotel step, photos and details', () => { const x = start(`#/trip/${RUN}`, results()); click('#mixWrap [data-step]'); click('#mixWrap [data-photo]'); return x; }],
  ['the plan', () => { const x = start(`#/trip/${RUN}`, results()); toPlan(); return x; }],
  ['the plan, Book open', () => { const x = start(`#/trip/${RUN}`, results()); toPlan(); click('#bookBtn'); return x; }],
  ['the plan, the share menu open', () => { const x = start(`#/trip/${RUN}`, results()); toPlan(); const b = document.getElementById('shareBtn'); if (b) b.click(); return x; }],
  ['the plan, the price breakdown open', () => { const x = start(`#/trip/${RUN}`, results()); toPlan(); const d = document.querySelector('#sec-costs details'); if (d) d.open = true; return x; }],
  ['a stale trip\'s plan (check prices again)', () => stalePlan()],
  ['versions: the strip, a tile searching', () => { const x = start(`#/trip/${RUN}`, results()); seedVersions({ searching: true }); return x; }],
  ['versions: the strip, a tile that couldn\'t search', () => { const x = start(`#/trip/${RUN}`, results()); seedVersions(); return x; }],
  ['versions: side by side', () => { const x = start(`#/trip/${RUN}`, results()); seedVersions(); click('#vsBoard'); assert.equal(document.querySelectorAll('#sec-versions .vhead').length, 3, 'the board is drawn'); return x; }],
  ['versions: on the plan, with the strip', () => { const x = start(`#/trip/${RUN}`, results()); seedVersions(); toPlan(); return x; }],
  ['2 cities: the flights', () => start(`#/trip/${RUN}`, results(true))],
  ['2 cities: the Lisbon hotel', () => { const x = start(`#/trip/${RUN}`, results(true)); click('#mixWrap [data-step]'); return x; }],
  ['2 cities: the Porto hotel', () => { const x = start(`#/trip/${RUN}`, results(true)); click('#mixWrap [data-step]'); click('#mixWrap [data-step]'); return x; }],
  ['2 cities: the plan', () => { const x = start(`#/trip/${RUN}`, results(true)); toPlan(); return x; }],
  ['Your trips (two, compared)', () => { const one = oneCity(); const two = twoCity(); const x = start('#/trips', {}, { trips: [[RUN, one], [RUN2, two]] }); for (const c of [...document.querySelectorAll('[data-tpick]')].slice(0, 2)) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } return x; }],
  ['How we pick', () => start('#/how')],
  ['About', () => start('#/about')],
];

for (const [name, build] of STATES) {
  test(`act guard · ${name}: every visible interactive element has a ref the chat can name; refs are unique and stable`, () => {
    const { dom } = build();
    try {
      const { list, byRef } = pageControls(document);
      const reach = new Set(byRef.values());
      const drawn = [...document.querySelectorAll(INTERACTIVE)].filter((el) => interactive(el) && !el.closest('#askPanel, .opcompose') && actVisible(el));
      assert.ok(drawn.length > 0, 'the state draws something');
      const missing = drawn.filter((el) => !reach.has(el)).map((el) => el.outerHTML.slice(0, 160));
      assert.deepEqual(missing, [], `out of the chat's reach in "${name}"`);
      // Unique refs; each finds its own element again; the same refs on a second look (nothing changed).
      assert.equal(new Set(list.map((c) => c.ref)).size, list.length);
      for (const c of list) {
        assert.match(c.ref, /^[a-z][0-9a-z]{6}(~\d{1,2})?$/);
        assert.equal(findControl(document, c.ref), byRef.get(c.ref));
        assert.ok(c.label.length > 0, `a label for ${byRef.get(c.ref).outerHTML.slice(0, 80)}`);
      }
      assert.deepEqual(pageControls(document).list.map((c) => c.ref), list.map((c) => c.ref));
    } finally { dom.restore(); }
  });
}

/** What a press of each kind does, by default. */
const OP_FOR = { button: 'click', link: 'click', checkbox: 'toggle', radio: 'click', select: 'select', input: 'type', tab: 'click', disclosure: 'toggle', row: 'click' };

// Pressing every free control from a fresh page: none may start a paid call (a search, a fare check, a new
// split) unless it carries data-paid, so the chat's free path can never spend money.
for (const [name, build] of STATES.filter(([n]) => !/look switch|share menu|photos|How we pick|About/.test(n))) {
  test(`act guard · ${name}: a control that starts a paid call is marked data-paid (pressed one by one)`, async () => {
    const first = build();
    const refs = pageControls(document).list.filter((c) => c.effect !== 'confirm' && c.effect !== 'external').map((c) => c.ref);
    first.dom.restore();
    const unmarked = [];
    for (const ref of refs) {
      const x = build();
      try {
        const el = findControl(document, ref);
        if (!el) continue;
        const kind = actKind(el);
        const value = kind === 'select' ? (el.querySelector('option:not([selected])') || el.querySelector('option') || { textContent: '' }).textContent : kind === 'input' ? 'x' : '';
        const marked = actEffect(el) === 'paid';
        actPerform(el, OP_FOR[kind], value, { route: (h) => { location.hash = h; for (const fn of window.listeners.hashchange || []) fn(); } });
        await tick(2);
        if (x.paid.length && !marked) unmarked.push(`${el.outerHTML.slice(0, 120)} → ${x.paid.join(',')}`);
      } finally { x.dom.restore(); }
    }
    assert.deepEqual(unmarked, [], `paid without data-paid in "${name}"`);
  });
}

test('act guard: the paid, confirm and external marks are on the controls that need them', () => {
  const plan = stalePlan();
  try {
    const { list } = pageControls(document);
    const by = (re) => list.filter((c) => re.test(c.label));
    assert.ok(by(/^Check prices again/).length, 'the stale line offers Check prices again');
    for (const c of by(/^Check prices again/)) assert.equal(c.effect, 'paid', c.label);
    for (const c of by(/Opens Google Maps/)) assert.equal(c.effect, 'external', c.label);
    assert.equal(by(/^Sign out$/)[0].effect, 'confirm');
  } finally { plan.dom.restore(); }
  const one = oneCity();
  const trips = start('#/trips', {}, { trips: [[RUN, one], [RUN2, twoCity()]] });
  try {
    const { list } = pageControls(document);
    assert.ok(list.filter((c) => /^Remove /.test(c.label)).every((c) => c.effect === 'confirm'));
    assert.equal(list.find((c) => /^Clear all/.test(c.label)).effect, 'confirm');
    assert.ok(sessionStorage.getItem(TRIPS_KEY));
  } finally { trips.dom.restore(); }
});

test('act guard: the sweep sees a paid call (pressing Check prices again searches; it is marked)', async () => {
  const x = stalePlan();
  try {
    const c = pageControls(document).list.find((y) => /^Check prices again/.test(y.label));
    actPerform(findControl(document, c.ref), 'click', '');
    await tick(2);
    assert.deepEqual(x.paid, ['search']);
  } finally { x.dom.restore(); }
});
