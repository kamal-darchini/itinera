// CABIN-2 (Kamal: "can we get premium economy or business flight fares? … I asked 3 times"): on a 2-city trip each
// flight has the cabin choice: Economy (the search's), Premium economy and Business "See price" until tapped, one
// call for that flight only (never automatic), kept in the tab; the plan, the bar and the totals use the chosen
// cabin's flight; a flight with none in that cabin says so and keeps its own; the chat's cabin action does the
// same per flight. tests/fake-dom.js stands in for the browser; searchCabin is a stub (no network, $0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, noCabinText } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

/**
 * The one page on a live-looking 2-city result (not sample: the cabin control may price), with searchCabin
 * stubbed: the leg's own flights in that cabin (same schedules, ×3 the fare), none for `noneOn` legs.
 */
function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const { brief, result } = twoCity();
  const b = localBackend(DATA);
  const searched = [];
  const rawSearch = b.search.bind(b);
  b.search = (...a) => { searched.push(a[0]); return rawSearch(...a); };
  const cabinCalls = [];
  b.searchCabin = async (runId, cabin, leg) => {
    cabinCalls.push([runId, cabin, leg]);
    if (o.gate) await o.gate;
    const l = result.legs.find((x) => x.key === leg);
    if (!l || (o.noneOn || []).includes(leg)) return { ok: true, flights: [], closest: false, looked: o.looked || 0 };
    const flights = l.flights.filter((f) => !f.failures.length).slice(0, 4).map((f) => ({ ...f, id: `${cabin}:${f.id}`, cabin, total: f.total * 3 }));
    return { ok: true, flights, closest: false };
  };
  if (o.script) b.ask = async (body) => ({ ok: true, body: { parts: [{ text: o.script.text, source: 'trip' }], cites: [], actions: o.script.actions, proposal: null, tools: [] } });
  const { S } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: 'Lisbon and Porto', sample: false, checkedAt: new Date(NOW).toISOString() });
  S.cabins = { runId: null, map: {} }; // each test is a fresh tab (the page's state is module-wide; the run id is the same)
  return { dom, S, cabinCalls, result, searched };
}
const groups = () => [...document.querySelectorAll('#mixWrap .cabseg')];
const btn = (leg, cabin) => document.querySelector(`#mixWrap [data-cableg="${leg}"][data-cabin="${cabin}"]`);
const checked = (leg) => document.querySelector(`#mixWrap [data-cableg="${leg}"][aria-checked="true"]`).dataset.cabin;
const barTotal = () => Number(document.querySelector('#mixWrap .ibtot, .ibtot') ? (document.querySelector('#mixWrap .ibtot') || document.querySelector('.ibtot')).dataset.total : NaN);

test('CABIN-2 page: each flight of a 2-city trip has its own cabin choice (Economy checked, the others "See price"); nothing is priced by itself', async () => {
  const { dom, cabinCalls, result } = start();
  try {
    assert.equal(groups().length, result.legs.length, 'one radiogroup per flight');
    for (const g of groups()) assert.equal(g.getAttribute('aria-label'), 'Cabin for this flight');
    for (let i = 0; i < result.legs.length; i++) {
      assert.equal(checked(i), 'economy');
      assert.match(btn(i, 'business').getAttribute('aria-label'), /Business · See price/);
      assert.equal(btn(i, 'business').getAttribute('data-paid'), 'a fare check for this cabin on this flight', 'the act tool treats it as paid');
    }
    await tick(20);
    assert.equal(cabinCalls.length, 0, 'no call until a tap');
  } finally { dom.restore(); }
});

test('CABIN-2 page: Business on the flight out is one call for that flight; its cards, the pick and the total follow; again is free; the other flights stay', async () => {
  let open;
  const gate = new Promise((r) => { open = r; });
  const { dom, S, cabinCalls } = start({ gate });
  try {
    const before = barTotal();
    const f1 = S.mix.f[1];
    const f0 = S.mix.f[0];
    const eco0 = S.result.legs[0].flights.find((f) => f.id === f0);
    btn(0, 'business').click();
    await until(() => cabinCalls.length === 1, 'the call');
    assert.deepEqual(cabinCalls[0], [RUN, 'business', 'out']);
    assert.equal(btn(0, 'business').getAttribute('aria-busy'), 'true', 'loading on that button only');
    open();
    await until(() => checked(0) === 'business', 'business shown on the flight out');
    assert.match(S.mix.f[0], /^business:/);
    assert.equal(S.mix.f[1], f1, 'the hop keeps its flight');
    assert.equal(checked(1), 'economy');
    assert.ok(document.getElementById('mixWrap').innerHTML.includes('Business'), 'the cards say Business');
    // The stub's business fare is the same schedule at 3× (same landing day, so the hotels price the same):
    // the total moves by exactly the fare difference.
    const biz = S.result.legs[0].flights.find((f) => `business:${f.id}` === S.mix.f[0]);
    assert.ok(biz, 'a business twin of one of the leg\'s flights');
    const after = barTotal();
    assert.ok(Number.isFinite(before) && Number.isFinite(after));
    assert.equal(after - before, biz.total * 3 - eco0.total, `the total follows the business fare (${before} → ${after})`);
    // Back to Economy and Business again: no new call (kept in the tab).
    btn(0, 'economy').click();
    await until(() => checked(0) === 'economy', 'economy again');
    assert.equal(S.mix.f[0], eco0.id, 'the search\'s own pick again');
    assert.equal(barTotal(), before);
    btn(0, 'business').click();
    await until(() => checked(0) === 'business', 'business again');
    assert.equal(cabinCalls.length, 1, 'switching back to a loaded cabin is free');
  } finally { dom.restore(); }
});

test('CABIN-2 page: a flight with no fares in that cabin says so on that flight and keeps its own cabin and pick', async () => {
  const { dom, S, cabinCalls } = start({ noneOn: ['between'] });
  try {
    const f1 = S.mix.f[1];
    btn(1, 'business').click();
    await until(() => document.getElementById('mixWrap').textContent.includes(noCabinText('business')), 'the honest line');
    assert.equal(noCabinText('business'), 'No business class on this flight route.');
    assert.equal(noCabinText('premium_economy'), 'No premium economy on this flight route.');
    assert.deepEqual(cabinCalls, [[RUN, 'business', 'between']]);
    assert.equal(checked(1), 'economy', 'keeps economy');
    assert.equal(S.mix.f[1], f1);
    assert.equal(btn(1, 'business').getAttribute('aria-disabled'), 'true', 'None found, not tapped again');
  } finally { dom.restore(); }
});

test('CABIN-2 page: the plan with mixed cabins: the business flight out, economy hop and home; the plan total adds them up', async () => {
  const { dom, S } = start();
  try {
    btn(0, 'business').click();
    await until(() => checked(0) === 'business', 'business out');
    while (document.querySelector('#mixWrap [data-step]')) document.querySelector('#mixWrap [data-step]').click();
    const total = barTotal();
    document.getElementById('mixReview').click();
    await tick(10);
    const plan = document.getElementById('app').textContent;
    const money = '$' + total.toLocaleString('en-US');
    assert.ok(plan.includes(money), 'the plan total is the picks total with the business flight (' + money + ')');
    assert.match(plan, /Business/, 'the plan says Business for the flight out');
    assert.match(plan, /Economy/, 'and Economy for the others');
  } finally { dom.restore(); }
});

test('CABIN-2 chat: the cabin action (after the yes) prices only the flights named, one call each, and says what each shows now', async () => {
  const { dom, S, cabinCalls } = start({ noneOn: ['home'], script: { text: 'Checking premium economy on your long flights now.', actions: [{ type: 'cabin', what: 'Premium economy on Seattle → Lisbon, Porto → Seattle', cabin: 'premium_economy', legs: ['out', 'home'] }] } });
  try {
    const box = document.getElementById('askIn');
    box.value = 'yes';
    const e = new Event('keydown', { bubbles: true });
    e.key = 'Enter';
    e.target = box;
    box.dispatchEvent(e);
    await until(() => /Seattle → Lisbon: Premium economy/.test(document.getElementById('askLog').textContent), 'the chat line');
    assert.deepEqual(cabinCalls.map((c) => [c[1], c[2]]).sort(), [['premium_economy', 'home'], ['premium_economy', 'out']], 'one call per flight named, none for the hop');
    assert.match(S.mix.f[0], /^premium_economy:/);
    assert.ok(!/^premium_economy:/.test(S.mix.f[1]), 'the hop is untouched');
    const log = document.getElementById('askLog').textContent;
    assert.match(log, /Porto → Seattle: No premium economy on this flight route\. It stays Economy\./);
  } finally { dom.restore(); }
});

test('CABIN-2 page (live check): fares came back but none fits the trip\'s checks: said so, not "none on this route"; the flight keeps its cabin', async () => {
  const { dom, S, cabinCalls } = start({ noneOn: ['home'], looked: 7 });
  try {
    const f2 = S.mix.f[2];
    btn(2, 'premium_economy').click();
    await until(() => document.getElementById('mixWrap').textContent.includes("7 premium economy fares on this flight route, none fits your trip's checks."), 'the honest line');
    assert.equal(cabinCalls.length, 1);
    assert.equal(checked(2), 'economy');
    assert.equal(S.mix.f[2], f2);
    assert.match(btn(2, 'premium_economy').getAttribute('aria-label'), /Premium economy · None fit/);
  } finally { dom.restore(); }
});

// ---- Kamal: "AI chat said cannot compare economy and premium economy" ---------------------------------------

/** Send one message through the chat (the stub answers with o.script). */
function say(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const usd = (n) => '$' + Number(n).toLocaleString('en-US');

test('CABIN-2 compare: after the yes, one call per flight; the flights stay Economy, every card shows both prices, the chat line says each difference', async () => {
  const { dom, S, cabinCalls } = start({ script: { text: 'Here are both cabins side by side.', actions: [{ type: 'cabin', what: 'Premium economy prices next to Economy', cabin: 'premium_economy', legs: [], mode: 'compare' }] } });
  try {
    const picks = [...S.mix.f];
    say('yes');
    await until(() => /Seattle → Lisbon: Economy \$[\d,]+ · Premium economy \$[\d,]+ \(\+\$[\d,]+\)( for \d)?\./.test(document.getElementById('askLog').textContent), 'the compare line');
    assert.deepEqual(cabinCalls.map((c) => c[2]).sort(), ['between', 'home', 'out'], 'one call per flight');
    assert.deepEqual(S.mix.f, picks, 'the flights stay as they were');
    for (let i = 0; i < S.mix.m.legs.length; i++) assert.equal(checked(i), 'economy');
    const both = [...document.querySelectorAll('#mixWrap .mcabs')].map((x) => x.textContent);
    assert.ok(both.length >= 3, both.length + ' cards with both prices');
    assert.ok(both.every((t) => /^Economy \$[\d,]+ · Premium economy \$[\d,]+$/.test(t)), both[0]);
    // The prices are that flight's own (the same flight numbers, 3x in the stub).
    const out = S.result.legs[0].flights.find((f) => f.id === picks[0]);
    assert.ok(document.getElementById('askLog').textContent.includes('Economy ' + usd(out.total) + ' · Premium economy ' + usd(out.total * 3)));
    // The switch is one tap, free once priced.
    btn(0, 'premium_economy').click();
    await until(() => checked(0) === 'premium_economy', 'switched');
    assert.equal(cabinCalls.length, 3, 'no new call');
  } finally { dom.restore(); }
});

test('CABIN-2 version: "compare my trip in economy vs premium economy" is a version on the board (same hotels, no search), with the cabin row and the total and per-person difference; choosing it is free', async () => {
  const { dom, S, cabinCalls, searched } = start({ script: { text: 'Premium economy is beside your trip now.', actions: [{ type: 'cabin', what: 'Premium economy beside your trip', cabin: 'premium_economy', legs: [], mode: 'version' }] } });
  try {
    say('yes');
    await until(() => document.querySelectorAll('#sec-versions .vhead').length === 2, 'the board with 2 columns');
    assert.equal(cabinCalls.length, 3, 'only the per-flight cabin calls');
    assert.equal(searched.length, 0, 'no search: the hotels are the trip\'s own');
    const heads = [...document.querySelectorAll('#sec-versions .vhead')].map((h) => h.textContent);
    assert.ok(heads.some((t) => /Premium economy/.test(t)), heads.join(' | '));
    const board = document.getElementById('sec-versions').textContent;
    assert.match(board, /Cabin/);
    assert.match(board, /\+\$[\d,]+/, 'the total difference');
    assert.match(board, /each/, 'per person');
    const sameLine = (document.querySelector('#sec-versions .vsame') || { textContent: '' }).textContent;
    assert.doesNotMatch(sameLine, /Economy/, 'the cabin is a row, not "same in all"');
    const v = document.querySelector('#sec-versions .vhead:not(.on)');
    assert.ok(v, 'the cabin version is not the one on screen');
    v.click();
    await until(() => /^premium_economy:/.test(S.mix.f[0]), 'the trip takes premium economy');
    assert.equal(cabinCalls.length, 3, 'free');
    await tick(450); // the board's close and the record's save settle before the page goes
  } finally { dom.restore(); }
});
