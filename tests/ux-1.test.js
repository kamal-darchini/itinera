// UX-1: the first UX review as a traveler (decision #98, docs/design/ux-review.md), its high findings and the worst
// medium: H2 the next step always in the pinned bar, H3 the price at the top of each card, H1 the trip box on the first
// screen, H5 one meaning of nights (decision #100, src/curation/nights.js), H4 the pinned total and Book at 1024, M1 the
// traveler's picks kept by a new search. The page is drawn in tests/fake-dom.js with the local backend (sample data, no
// network). Layout in a real browser (1280 × 800, 1440 × 900, 1024 × 768) is measured by scripts/ux-check.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart, flightSameKey, carryWords, opAskHooks, versionsTestState } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates, finishBrief } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { cityWindowFor } from '../src/curation/mix.js';
import { landDays, landDate, oneCityNights, twoCityNights, leaveEarlierBrief, askedCityNights, cityChipWords, stayWindowLine, briefLead, shortWords } from '../src/curation/nights.js';
import { validateBrief } from '../lib/validate.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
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
const PLAN_REPLY = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

function backend(script = null, o = {}) {
  const b = localBackend(DATA, o.local || {});
  const searches = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, onProgress) => { searches.push(JSON.parse(JSON.stringify(brief))); return search(brief, opts, onProgress); };
  if (o.prefs !== undefined) { b.prefs = async () => o.prefs; b.savePrefs = async () => {}; }
  if (script) {
    let n = 0;
    b.ask = async (body) => {
      if (body.screen === 'home' && !body.brief && !body.run_id) return { ok: true, body: PLAN_REPLY };
      const step = script(body, n++);
      return { ok: true, body: { parts: [{ text: step.text || 'Done.', source: 'our_data' }], cites: [], actions: step.actions || [], proposal: step.proposal || null, tools: [] } };
    };
  }
  return { b, searches };
}
function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  if (o.theme !== false) localStorage.setItem('itinera.theme', 'classic');
  const be = backend(o.script, o);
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
const $ = (s) => document.querySelector(s);
const click = (el, what = 'the control') => { assert.ok(el, what); el.click(); };
const state = () => document.getElementById('op').dataset.state;
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const steps = () => [...document.querySelectorAll('.opprog .oppi')].map((li) => ({ name: li.querySelector('.oppn').textContent, now: li.classList.contains('now'), button: Boolean(li.querySelector('button.oppb')), pick: (li.querySelector('.oppk') || { textContent: '' }).textContent, title: (li.querySelector('.oppb') || { getAttribute: () => null }).getAttribute('title') }));
const nowStep = () => (steps().find((x) => x.now) || {}).name;
const bar = () => document.getElementById('mixReview');
const summary = () => document.getElementById('opSumLine').textContent;

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
function onResults(o = {}) {
  const { brief, result } = o.two ? twoCity() : runSample(LISBON_TEXT, LISBON_DATES);
  return start(`#/trip/${RUN}`, { ...o, state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
}

// ---- H5 / decision #100: one meaning of nights -----------------------------------------------------------------

const leg = (dep, arr) => ({ directions: [{ dep, arr }] });

test('#100 nights: the day you land sets the first hotel night; the chip says the hotel nights and why', () => {
  assert.equal(landDays(leg('2027-10-01T07:05', '2027-10-02T08:15')), 1, 'Seattle → Lisbon lands the next morning');
  assert.equal(landDays(leg('2027-10-01T07:05', '2027-10-01T15:15')), 0);
  assert.equal(landDate(leg('2027-10-01T07:05', '2027-10-02T08:15')), '2027-10-02');
  const brief = { dates: { start: '2027-10-01', end: '2027-10-08', nights: 7 } };
  const over = { directions: [{ dep: '2027-10-01T07:05', arr: '2027-10-02T08:15' }, { dep: '2027-10-08T10:40', arr: '2027-10-08T19:50' }], stay_window: { check_in: '2027-10-02', check_out: '2027-10-08', nights: 6 } };
  const n = oneCityNights(brief, over, 'Lisbon');
  assert.deepEqual([n.nights, n.late, n.land], [6, true, '2027-10-02']);
  assert.equal(n.chip, 'Oct 1 – 8 · 6 nights in Lisbon, you land Sat Oct 2', 'one number, and the reason it is not 7');
  const sameDay = oneCityNights(brief, { directions: [{ dep: '2027-10-01T07:05', arr: '2027-10-01T18:00' }, { dep: '2027-10-08T10:40', arr: '2027-10-08T19:50' }] }, 'Lisbon');
  assert.equal(sameDay.chip, 'Oct 1 – 8 · 7 nights in Lisbon', 'no reason to give when you land the day you leave');
  assert.equal(stayWindowLine('2027-10-02', '2027-10-08', true), 'Priced for Oct 2 – 8 · 6 nights: you land Sat Oct 2.');
  assert.equal(stayWindowLine('2027-10-01', '2027-10-08', false), 'Priced for Oct 1 – 8 · 7 nights.');
  assert.equal(cityChipWords('Lisbon', 3, '2027-02-21', '2027-02-24'), 'Lisbon · 3 nights, Feb 21 – 24');
  assert.equal(cityChipWords('Porto', null), 'Porto · nights to choose', 'UX-1 M7: never "?"');
});

test('#100 nights, 2 cities: "4 in Lisbon, 3 in Porto" with a flight landing the next day says why Lisbon has 3 and offers the fix', () => {
  const brief = { dates: { start: '2027-02-20', end: '2027-02-27', nights: 7 }, cities: [{ value: 'lisbon', nights: 4 }, { value: 'porto', nights: 3 }] };
  const t = twoCityNights(brief, [{ check_in: '2027-02-21', check_out: '2027-02-24' }, { check_in: '2027-02-24', check_out: '2027-02-27' }], leg('2027-02-20T07:05', '2027-02-21T08:15'));
  assert.deepEqual(t.cities.map((c) => [c.nights, c.asked, c.short]), [[3, 4, 1], [3, 3, 0]]);
  assert.equal(t.chip, 'Feb 20 – 27 · you land Sun Feb 21');
  assert.deepEqual(t.fix, { days: 1, start: '2027-02-19', words: 'Fly out Fri Feb 19 instead' });
  assert.equal(shortWords('Lisbon', 4, 3), 'You asked for 4 nights in Lisbon; these flights leave 3.');
  // Landing the same day: the nights asked are the nights given; nothing to fix.
  const ok = twoCityNights(brief, [{ check_in: '2027-02-20', check_out: '2027-02-24' }, { check_in: '2027-02-24', check_out: '2027-02-27' }], leg('2027-02-20T07:05', '2027-02-20T18:15'));
  assert.equal(ok.fix, null);
  assert.equal(ok.chip, 'Feb 20 – 27 · 7 nights');
});

test('#100 the fix: fly out a day earlier; the split counts the travel day (dates.lead), so the hotel nights are the 4 and 3 asked; the server accepts it', () => {
  const { brief } = twoCity();
  const b2 = finishBrief(leaveEarlierBrief(brief, 1), places);
  assert.equal(b2.dates.start, '2027-03-02');
  assert.equal(b2.dates.end, '2027-03-10');
  assert.equal(b2.dates.nights, 8);
  assert.equal(briefLead(b2), 1);
  assert.deepEqual(b2.cities.map((c) => c.nights), [5, 3], 'the server\'s split counts from the day you leave');
  assert.deepEqual(askedCityNights(b2), [4, 3], 'the traveler\'s nights, at the hotels');
  const dates = multiCityDates(b2);
  assert.equal(dates.change, '2027-03-07');
  const flights = [leg('2027-03-02T07:05', '2027-03-03T08:15'), leg('2027-03-07T09:00', '2027-03-07T10:00'), leg('2027-03-10T10:40', '2027-03-10T19:50')];
  const w = [0, 1].map((i) => cityWindowFor(i, flights, dates, true));
  const t = twoCityNights(b2, w, flights[0]);
  assert.deepEqual(t.cities.map((c) => c.nights), [4, 3]);
  assert.equal(t.fix, null, 'nothing left to fix');
  assert.equal(t.chip, 'Mar 2 – 10 · you land Wed Mar 3');
  // lib/validate.ts (the server) keeps the lead and accepts the split: 5 + 3 = 8 nights.
  const v = validateBrief(b2, places, TODAY, { multiCity: true });
  assert.equal(v.dates.lead, 1);
  assert.deepEqual(v.cities.map((c) => c.nights), [5, 3]);
});

test('#100 on the page, 1 city: the summary, the steps bar, the hotel step and the plan say the same nights', () => {
  const { dom } = onResults();
  try {
    assert.match(summary(), /Oct 4 – 11 · 6 nights in Lisbon, you land Tue Oct 5/);
    assert.doesNotMatch(summary(), /7 nights/, 'no second number for nights');
    assert.match($('.opmini').textContent, /6 nights in Lisbon/, 'the steps bar\'s line too');
    click($('#mixWrap [data-step="hotel"]'));
    assert.match($('#mixWrap .mwin').textContent, /^Priced for Oct 5 – 11 · 6 nights: you land Tue Oct 5\./);
    click(bar());
    assert.equal(state(), 'plan');
    assert.match(document.getElementById('opSecs').textContent, /6 nights at the stay/);
    assert.doesNotMatch(document.getElementById('opSecs').textContent, /7 nights/);
  } finally { dom.restore(); }
});

test('#100 on the page, 2 cities: Lisbon cut short by the flight out says so in its step, with the fix; the fix searches with the nights asked', async () => {
  const { dom, searches } = onResults({ two: true, local: { multiCity: true } });
  try {
    const before = summary();
    const lisbon = /Lisbon · (\d) nights, (\w+ \d+ – \d+)/.exec(before);
    assert.ok(lisbon, before);
    click($('#mixWrap [data-step="hotel0"]'));
    const fix = $('#mixWrap .mnfix');
    assert.deepEqual([lisbon[1], lisbon[2]], ['3', 'Mar 4 – 7'], 'the sample flight out lands the next morning: 3 hotel nights, said as such');
    {
      assert.ok(fix, 'the Lisbon step says why it has 3');
      assert.match(fix.textContent, /You asked for 4 nights in Lisbon; these flights leave 3\. Fly out Tue Mar 2 instead for 4 in Lisbon and 3 in Porto \(a new search\)\./);
      const btn = fix.querySelector('[data-nightsfix]');
      assert.equal(btn.getAttribute('data-paid'), 'a new search', 'a search only on the traveler\'s own tap (the chat asks first)');
      click(btn);
      await until(() => searches.length === 1 && state() === 'results', 'the new search');
      assert.equal(searches[0].dates.start, '2027-03-02');
      assert.equal(searches[0].dates.lead, 1);
      assert.deepEqual(searches[0].cities.map((c) => c.nights), [5, 3]);
      assert.match(summary(), /Lisbon · 4 nights, Mar 3 – 7/);
      assert.match(summary(), /Porto · 3 nights, Mar 7 – 10/);
      click($('#mixWrap [data-step="hotel0"]'));
      assert.equal($('#mixWrap .mnfix'), null, 'nothing left to fix');
    }
  } finally { dom.restore(); }
});

// ---- H2: the next step is always the bar's button -------------------------------------------------------------

test('H2: the bar\'s button is the real next step at every step, and Your plan opens from the steps bar whenever the picks make one', () => {
  let t = onResults();
  try {
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    assert.ok(!bar().disabled, 'never greyed out without a reason');
    assert.equal(bar().dataset.opnext, 'hotel');
    assert.deepEqual(steps().map((x) => [x.name, x.button]), [['Flights', false], ['Lisbon hotel', true], ['Your plan', true]], 'later steps open on a tap when reachable');
    click(bar());
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'See your plan →');
    assert.equal(bar().dataset.opnext, undefined);
    assert.match(steps()[0].pick, /^\$[\d,]+ · /, 'UX-1 L5: the price first, so a narrow tab never cuts it');
    click(bar());
    assert.equal(state(), 'plan');
  } finally { t.dom.restore(); }
  t = onResults();
  try {
    click($('.opprog [data-opstep="plan"]'), 'Your plan in the steps bar');
    assert.equal(state(), 'plan', 'straight from Flights with the picks on screen');
  } finally { t.dom.restore(); }
});

test('H2, 2 cities: Continue to the Lisbon hotel → Continue to the Porto hotel → See your plan', () => {
  const { dom } = onResults({ two: true });
  try {
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'Continue to the Porto hotel →');
    click(bar());
    assert.equal(nowStep(), 'Porto hotel');
    assert.equal(bar().textContent, 'See your plan →');
    click(bar());
    assert.equal(state(), 'plan');
  } finally { dom.restore(); }
});

test('H2: when the plan can\'t be shown yet, the greyed button says why in one line, and so does Your plan in the steps bar', () => {
  const { dom, S } = onResults();
  try {
    S.mix.s = 'no-such-stay'; // a hotel with no price for this flight's dates
    click($('.opprog [data-opstep="hotel:lisbon"]'));
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'See your plan →');
    assert.ok(bar().disabled);
    assert.equal(bar().getAttribute('aria-describedby'), 'mixWhy');
    assert.equal(document.getElementById('mixWhy').textContent, 'Choose a hotel priced for these dates.');
    const plan = steps().find((x) => x.name === 'Your plan');
    assert.equal(plan.button, false);
    assert.equal(plan.title, 'Choose a hotel priced for these dates first');
  } finally { dom.restore(); }
});

// ---- H3: the price at the top of each card ---------------------------------------------------------------------

test('H3: every flight and hotel card says its price beside its name (before the flight lines and the facts)', () => {
  const { dom } = onResults();
  try {
    const fcards = [...document.querySelectorAll('#mixWrap .fcard')];
    assert.ok(fcards.length >= 2);
    for (const c of fcards) {
      const top = c.querySelector('.mtop');
      assert.ok(top && top.querySelector('.mhead') && top.querySelector('.mprice .strong'), 'name and price in one row');
      assert.match(top.querySelector('.mprice').textContent, /^\$[\d,]+for 2$/);
      const html = c.innerHTML;
      assert.ok(html.indexOf('mprice') < html.indexOf('fvls'), 'the price before the flight lines');
      assert.ok(c.querySelector('.plabs'), 'a label row on every card (empty ones keep their line), so the rows line up');
    }
    click($('#mixWrap [data-step="hotel"]'));
    const hcards = [...document.querySelectorAll('#mixWrap .hcard:not(.off)')];
    assert.ok(hcards.length >= 2);
    for (const c of hcards) {
      const top = c.querySelector('.mtop');
      assert.ok(top && top.querySelector('.hname'));
      assert.match(top.querySelector('.mprice').textContent, /^\$[\d,]+\d nights?, incl\. taxes/);
      assert.ok(c.innerHTML.indexOf('mprice') < c.innerHTML.indexOf('hline'), 'the price before the facts');
      assert.ok(c.querySelector('.mtrade'), 'the trade-off line stays');
    }
  } finally { dom.restore(); }
  assert.match(css, /\.mtop\{display:flex;align-items:baseline;justify-content:space-between/);
});

// ---- H1: the trip box on the first screen ----------------------------------------------------------------------

test('H1: the first visit\'s look picker is one quiet row with Skip at its end, under a one-line welcome', async () => {
  const { dom } = start('#/', { theme: false, prefs: null });
  try {
    await until(() => $('.opthemes'), 'the picker');
    const row = $('.opthrow');
    assert.ok(row, 'one row');
    assert.equal(row.querySelectorAll('.opthc').length, 5);
    assert.ok(row.querySelector('[data-opthskip]'), 'Skip in the same row');
    assert.equal(row.querySelector('[data-opthskip]').textContent, 'Skip');
    for (const c of row.querySelectorAll('.opthc')) {
      assert.ok(c.querySelector('.opthe').textContent.trim() && c.querySelector('.opthn').textContent.trim(), 'emoji and name (round 4)');
      assert.ok(c.querySelector('.opthf').classList.contains('sr') && c.getAttribute('title'), 'the feel for screen readers and as the tooltip');
    }
    const welcome = turns().find((t) => /^Welcome/.test(t.replace(/^\S+\s/, '')) || /Welcome/.test(t));
    assert.ok(welcome && welcome.length <= 80, welcome);
    click(row.querySelector('[data-opthskip]'));
    assert.equal($('.opthemes'), null, 'the picker is gone');
  } finally { dom.restore(); }
  assert.match(css, /\.opthrow \.opthc\{flex-direction:row;align-items:center;gap:var\(--s-2\);min-height:40px/);
});

// ---- H4: the pinned bars at 1024 -------------------------------------------------------------------------------

test('H4: from 641 to 1099 px the plan\'s total and Book stand on the bottom chat at every scroll position, and the pick bar is one row', () => {
  const block = css.slice(css.indexOf('/* H4: between phones and the docked chat'));
  assert.match(block, /@media \(min-width:40\.0625rem\) and \(max-width:68\.6875em\)\{/);
  assert.match(block, /body\.opphone \.opbook \.pbar\{position:fixed;left:0;right:0;bottom:var\(--op-dock,0px\)/);
  assert.match(block, /body\.opphone \.opmix ~ \.mixbar \.mixsel\{display:none\}/);
  assert.match(block, /body\.opphone\.opbooked \.page\{padding-bottom:calc\(var\(--pbar-h\) \+ var\(--op-dock,0px\)\)\}/);
});

// ---- M1: picks kept by a new search ----------------------------------------------------------------------------

test('M1: the same flight on other dates is the same flight (its flight numbers), and the chat says once what was kept and what changed', () => {
  const a = { airline: 'United', directions: [{ dep: '2027-10-04T07:05', arr: '2027-10-05T08:15', segments: [{ flight_no: 'UA 1288' }, { flight_no: 'UA 64' }] }, { dep: '2027-10-11T10:40', arr: '2027-10-11T19:50', segments: [{ flight_no: 'UA 65' }] }] };
  const b = { airline: 'United', directions: [{ dep: '2027-10-04T07:05', arr: '2027-10-05T08:15', segments: [{ flight_no: 'UA1288' }, { flight_no: 'UA 64' }] }, { dep: '2027-10-09T10:40', arr: '2027-10-09T19:50', segments: [{ flight_no: 'UA 65' }] }] };
  assert.equal(flightSameKey(a), flightSameKey(b));
  const c = { airline: 'United', directions: [{ dep: '2027-10-04T09:05', arr: '2027-10-05T10:15', segments: [{ flight_no: 'missing' }] }] };
  assert.equal(flightSameKey(c), 'United@09:05>10:15', 'no flight numbers: the airline and the times');
  assert.equal(carryWords(['Air Canada', 'Hotel Rua Nova'], []), 'I kept your picks: Air Canada and Hotel Rua Nova.');
  assert.equal(carryWords(['Air Canada'], [{ name: 'Hotel Rua Nova', why: 'has no room priced for Oct 5 – 9' }]),
    'I kept your pick: Air Canada. Hotel Rua Nova has no room priced for Oct 5 – 9, so the best match is picked instead. You can choose any other in its step.');
});

test('M1: "make it 5 nights" → yes keeps the flight and hotel the traveler chose, and the chat says so', async () => {
  const PROP = '33333333-2222-4333-8444-555555555555';
  const { dom, S, searches } = start('#/', { script: (body) => {
    if (body.message === 'make it 5 nights') return { text: 'Search again with 5 nights?', proposal: { id: PROP, chips: ['7 → 5 nights'] } };
    if (body.message === 'yes') return { text: 'Searching again.', actions: [{ type: 'search', what: '7 → 5 nights', proposal_id: PROP, ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }] }] };
    return { text: 'Settled.', actions: [{ type: 'brief', what: 'Oct 4 – 11', ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-11' } }] }] };
  } });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    send('Oct 4');
    await until(() => state() === 'results', 'results');
    // The traveler chooses a flight and a hotel that are not the preselected pair.
    const other = [...document.querySelectorAll('#mixWrap input.mradio[name="mixf"]')].find((r) => !r.checked);
    other.checked = true;
    other.dispatchEvent(new Event('change', { bubbles: true }));
    const chosenFlight = S.mix.f;
    const flightName = document.querySelector(`#mixWrap .fcard input[value="${chosenFlight}"]`).closest('.fcard').querySelector('.mhead .strong').textContent;
    click(bar());
    assert.equal(nowStep(), 'Lisbon hotel');
    const h = [...document.querySelectorAll('#mixWrap input.mradio[name="mixh"]')].find((r) => !r.checked && !r.disabled);
    h.checked = true;
    h.dispatchEvent(new Event('change', { bubbles: true }));
    const hotelName = document.querySelector(`#mixWrap .hcard input[value="${S.mix.s}"]`).closest('.hcard').querySelector('.hname').textContent;
    const hotelKey = (s) => s.hotel_id;
    const stay = (id) => [...S.result.stays || [], ...Object.values(S.result.stays_by_window || {}).flat()].find((x) => x.id === id);
    const keptHotel = hotelKey(stay(S.mix.s) || {});
    send('make it 5 nights');
    await until(() => turns().some((t) => /Search again with 5 nights/.test(t)), 'the proposal');
    send('yes');
    await until(() => searches.length === 2 && state() === 'results', 'the new search');
    assert.equal(S.brief.dates.end, '2027-10-09');
    const nowFlight = document.querySelector(`#mixWrap .fcard input[value="${S.mix.f}"]`).closest('.fcard').querySelector('.mhead .strong').textContent;
    assert.equal(nowFlight, flightName, 'the same airline and flights, on the new dates');
    await until(() => turns().some((t) => /I kept your pick/.test(t)), 'the chat says what was kept');
    const line = turns().find((t) => /I kept your pick/.test(t));
    assert.ok(line.includes(flightName), line);
    if (stay(S.mix.s) && keptHotel) {
      assert.equal(hotelKey(stay(S.mix.s)), keptHotel, 'the same hotel, priced for the new nights');
      assert.ok(line.includes(hotelName), line);
    } else assert.match(line, new RegExp(`${hotelName} has no room priced for`));
  } finally { dom.restore(); }
});

// ---- With compare plans (#97): the same on a chosen version ------------------------------------------------------

test('UX-1 on a chosen version (#97): the nights follow the version\'s dates and flight, the bar still names the next step, and a version search carries no picks', async () => {
  const { dom, S, searches } = onResults();
  try {
    const hooks = opAskHooks();
    const VS = versionsTestState();
    hooks.versions({ type: 'versions', do: 'add', add: [{ ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }], label: '', sub: '', start: '2027-10-01', end: '2027-10-08', dest: 'lisbon' }] });
    await until(() => VS.list.length === 2 && VS.list.every((v) => v.state !== 'searching'), 'the version lands');
    assert.equal(searches.length, 1, 'the version\'s own search');
    const v1 = VS.list[1];
    hooks.versions({ type: 'versions', do: 'choose', version: v1.id });
    await tick(5);
    assert.equal(S.runId, v1.run);
    assert.match(summary(), /Oct 1 – 8 · 6 nights in Lisbon, you land Sat Oct 2/, 'the chosen version\'s hotel nights');
    click($('.opprog [data-opstep="flights"]'), 'Flights in the steps bar');
    assert.equal(nowStep(), 'Flights');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.match($('#mixWrap .mwin').textContent, /^Priced for Oct 2 – 8 · 6 nights: you land Sat Oct 2\./);
    assert.equal(bar().textContent, 'See your plan →');
    hooks.versions({ type: 'versions', do: 'choose', version: VS.list[0].id });
    await tick(5);
    assert.match(summary(), /Oct 4 – 11 · 6 nights in Lisbon, you land Tue Oct 5/, 'back on the first version, its own nights');
    assert.ok(!turns().some((t) => /I kept your pick/.test(t)), 'switching versions is not a new search: no carried picks');
  } finally { dom.restore(); }
});
