// UX-3: UX review 3 (decision #98, docs/design/ux-review.md) on the page, drawn in tests/fake-dom.js with the local
// backend (sample data, no network), a stubbed cabin call (searchCabin: the leg's own flights at ×3) and a scripted chat:
//   H11 the tiles and the board use each version's real cabins per flight (the picks on screen as the bar prices them);
//       a cabin version says which flights fly in it and which don't, never "Same flights" or "new dates";
//   H13 the steps seen are kept per trip (and per version): a later trip in the same tab starts with Flights only,
//       a cached answer too; the trip left keeps its own when it comes back;
//   M12 "from" on a cabin is the cheapest flight shown (it passed the trip's checks), "for 2";
//   M13 one summary chip for the cabin and the better one to compare; nothing priced before a tap;
//   M14 the plan says what a cabin adds; M15 the star says what it does; M17 the calendar's ranges sit in their rows.
// Layout in a real browser is measured by scripts/ux-check.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, opAskHooks, versionsTestState } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { cabinButton } from '../src/curation/mix.js';
import { cabinWords, diffLine, tileModel, boardModel, planCabins } from '../src/ui/versions.js';
import { totalCovers } from '../src/curation/present.js';
import { installFakeDom } from './fake-dom.js';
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
const $ = (s) => document.querySelector(s);
const click = (el, what = 'the control') => { assert.ok(el, what); el.click(); };
const state = () => document.getElementById('op').dataset.state;
const bar = () => document.getElementById('mixReview');
const nowStep = () => { const li = [...document.querySelectorAll('.opprog .oppi')].find((x) => x.classList.contains('now')); return li ? li.querySelector('.oppn').textContent : ''; };
const usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const reply = (text, actions = [], o = {}) => ({ text, actions, ...o });
const PLAN = (ready) => reply('Let me read your trip.', [{ type: 'plan', what: 'Planning your trip', agreed: '', ready }], { heard: 'trip' });

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

/**
 * The one page on a 2-city result, live-looking (sample: false, so the cabins can be priced), searchCabin stubbed (the
 * leg's own flights at ×3, none on `noneOn` legs), and a scripted chat (o.script(body) → reply).
 */
function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const made = o.sample ? null : twoCity();
  if (made && o.prefs) made.brief.prefs = { ...(made.brief.prefs || {}), ...o.prefs };
  const b = localBackend(DATA, o.local || {});
  const searches = [];
  const asks = [];
  const raw = b.search.bind(b);
  b.search = (brief, opts, onProgress) => { searches.push(JSON.parse(JSON.stringify(brief))); return o.search ? o.search(brief, opts, onProgress, raw) : raw(brief, opts, onProgress); };
  const cabinCalls = [];
  if (made) {
    b.searchCabin = async (runId, cabin, leg) => {
      cabinCalls.push([cabin, leg]);
      const l = made.result.legs.find((x) => x.key === leg);
      if (!l || (o.noneOn || []).includes(leg)) return { ok: true, flights: [], closest: false, looked: 0 };
      return { ok: true, flights: l.flights.filter((f) => !f.failures.length).slice(0, 4).map((f) => ({ ...f, id: `${cabin}:${f.id}`, cabin, total: f.total * 3 })), closest: false };
    };
  }
  if (o.script) {
    b.ask = async (body) => {
      asks.push(JSON.parse(JSON.stringify(body)));
      const s = o.script(body, asks.length - 1);
      return { ok: true, body: { parts: [{ text: s.text || 'Done.', source: 'trip' }], cites: [], actions: s.actions || [], proposal: s.proposal || null, tools: [], ...(s.heard ? { heard: s.heard } : {}), ...(s.choices ? { choices: s.choices } : {}) } };
    };
  }
  const st = o.sample ? (o.state || {}) : { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: 'Lisbon and Porto', sample: false, checkedAt: new Date(NOW).toISOString() };
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, o.hash || `#/trip/${RUN}`, { reopened: false, ...st });
  S.cabins = { runId: null, map: {} };
  return { dom, S, OP, cabinCalls, searches, asks, made };
}
function say(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const cabBtn = (leg, cabin) => document.querySelector(`#mixWrap [data-cableg="${leg}"][data-cabin="${cabin}"]`);
const checkedCabin = (leg) => (document.querySelector(`#mixWrap [data-cableg="${leg}"][aria-checked="true"]`) || { dataset: {} }).dataset.cabin;
const barTotal = () => Number((document.querySelector('.ibtot') || { dataset: {} }).dataset.total);

// ---- H11: the tiles and the board know the cabin of every flight ------------------------------------------------

test('H11: Premium economy on the flight out, then Business beside it: the tile, the board\'s total and its Cabin row say the bar\'s own figures, flight by flight', async () => {
  const x = start({ noneOn: ['between'], script: () => reply('Business is beside your trip now.', [{ type: 'cabin', what: 'Business beside your trip', cabin: 'business', legs: [], mode: 'version' }]) });
  try {
    click(cabBtn(0, 'premium_economy'), 'Premium economy on the flight out');
    await until(() => checkedCabin(0) === 'premium_economy', 'premium economy out');
    const total = barTotal();
    assert.ok(Number.isFinite(total), 'the bar\'s total');
    say('yes');
    await until(() => document.querySelectorAll('#sec-versions .vhead').length === 2, 'the board, 2 columns');
    const board = document.getElementById('sec-versions');
    const heads = [...board.querySelectorAll('.vhead')];
    const on = heads.find((h) => h.classList.contains('on'));
    const biz = heads.find((h) => !h.classList.contains('on'));
    // The column on screen is the bar's plan: premium economy out.
    const totals = [...board.querySelectorAll('.vc.vct .vm')].map((e) => e.textContent);
    const onIdx = heads.indexOf(on);
    assert.equal(totals[onIdx], usd(total), `the board says the bar's ${usd(total)}`);
    const rowCells = (name) => { const l = [...board.querySelectorAll('.vrl')].find((r) => r.textContent === name); const out = []; for (let el = l && l.nextElementSibling; el && el.classList.contains('vc'); el = el.nextElementSibling) out.push(el); return out; };
    const cabin = rowCells('Cabin');
    assert.equal(cabin.length, 2, 'a Cabin row');
    assert.equal(cabin[onIdx].querySelector('.vm').textContent, 'Premium economy on 1 of 3 flights');
    assert.equal(cabin[onIdx].querySelector('small').textContent, 'Premium economy: Seattle → Lisbon · Economy: Lisbon → Porto, Porto → Seattle');
    // The Business version: business where it exists, the hop in economy (none in business), and it says so.
    assert.equal(cabin[1 - onIdx].querySelector('.vm').textContent, 'Business on 2 of 3 flights');
    assert.equal(cabin[1 - onIdx].querySelector('small').textContent, 'Business: Seattle → Lisbon, Porto → Seattle · Economy: Lisbon → Porto');
    assert.match(biz.textContent, /Business on 2 of 3 flights/, 'the head says what flies in business');
    assert.doesNotMatch(board.textContent, /Same picks, new dates|Same flights and hotel/, 'never "same flights" or "new dates" for a cabin');
    assert.doesNotMatch((board.querySelector('.vsame') || { textContent: '' }).textContent, /Economy/, 'the cabin is never "same in all" when it differs');
    // Its figures: the same flights in business (×3 in the stub) out and home, the hop as picked, the same hotels.
    const legs = x.S.result.legs;
    const picked = legs.map((l, i) => [...l.flights, ...(l.all || [])].find((f) => f.id === x.S.mix.f[i]) || null);
    const twin = (i) => legs[i].flights.find((f) => `premium_economy:${f.id}` === x.S.mix.f[i] || f.id === x.S.mix.f[i]);
    const hotels = total - legs.reduce((t, l, i) => t + (i === 0 ? twin(0).total * 3 : picked[i].total), 0);
    const bizTotal = twin(0).total * 3 + picked[1].total + legs[2].flights.find((f) => f.id === x.S.mix.f[2]).total * 3 + hotels;
    assert.equal(totals[1 - onIdx], usd(bizTotal), 'the business column adds up flight by flight');
    // The flight rows name each one's cabin (the same flight numbers, other prices).
    const out = rowCells('Flights out');
    if (out.length) assert.deepEqual(out.map((c) => / · (Premium economy|Business)$/.exec(c.querySelector('.vm').textContent)?.[1]), onIdx === 0 ? ['Premium economy', 'Business'] : ['Business', 'Premium economy']);
    // Folded back: the tile on screen says the bar's total; the Business tile names the flight that stays economy.
    click(document.getElementById('vsClose'), 'Close');
    await until(() => document.querySelectorAll('#sec-versions .vtile').length === 2, 'the tiles');
    const tiles = [...document.querySelectorAll('#sec-versions .vtile')];
    const onTile = tiles.find((t) => t.classList.contains('on'));
    const bizTile = tiles.find((t) => !t.classList.contains('on'));
    assert.match(onTile.querySelector('.vtot').textContent, new RegExp(`^\\${usd(total)}`), 'the tile says the bar\'s total');
    assert.equal(bizTile.querySelector('.vline').textContent, 'Lisbon → Porto in economy');
    assert.match(bizTile.getAttribute('title'), /^Business on 2 of 3 flights: Business: Seattle → Lisbon, Porto → Seattle · Economy: Lisbon → Porto$/);
    assert.match(bizTile.getAttribute('aria-label'), /Lisbon → Porto in economy/);
    // The chat sees the same: each version's cabins and what differs.
    const view = opAskHooks().ctx().view;
    const bv = view.versions.list.find((v) => v.cabin === 'business');
    assert.equal(bv.cabins, 'Business: Seattle → Lisbon, Porto → Seattle · Economy: Lisbon → Porto');
    assert.equal(bv.basis, 'Business on 2 of 3 flights');
    assert.equal(view.versions.list.find((v) => v.on_screen).total, total);
    await tick(450);
  } finally { x.dom.restore(); }
});

test('H11 (code): cabinWords and the lines a tile and a column say, from what really differs', () => {
  const f = (cabin, key) => ({ total: 100, cabin, airline: 'X', directions: [{ stops: 0, segments: [{ flight_no: key }] }] });
  const brief = { dates: { start: '2027-03-03', end: '2027-03-10' }, travelers: { adults: 2, children: [] }, origin: { value: 'seattle' }, destination: { value: 'lisbon' }, cities: [{ value: 'lisbon' }, { value: 'porto' }], cabin: { value: 'economy' } };
  const plan = (cabins) => ({ total: 300, per: 150, flights: cabins.map((c, i) => f(c, `F${i}`)), stays: [{ id: 'a', name: 'A', total: 100 }, { id: 'b', name: 'B', total: 100 }], kept: { flight: true, hotel: true }, basis: 'Same picks, new dates' });
  assert.deepEqual(planCabins(plan([undefined, 'business', undefined]), brief), ['economy', 'business', 'economy'], 'a flight that doesn\'t say is in the trip\'s own cabin');
  assert.deepEqual(cabinWords(plan(['economy', 'economy', 'economy']), brief, places), { key: 'economy', word: 'Economy', detail: '', on: 'On every flight', mixed: false, cabins: ['economy', 'economy', 'economy'] });
  const mixed = cabinWords(plan(['premium_economy', 'economy', 'economy']), brief, places);
  assert.equal(mixed.word, 'Premium economy on 1 of 3 flights');
  assert.equal(mixed.detail, 'Premium economy: Seattle → Lisbon · Economy: Lisbon → Porto, Porto → Seattle');
  // A dates version found the same flights only in economy, while premium economy is on screen: it says so.
  const later = { ...brief, dates: { start: '2027-03-10', end: '2027-03-17' } };
  assert.equal(diffLine(plan(['economy', 'economy', 'economy']), plan(['premium_economy', 'economy', 'economy']), { brief: later, onBrief: brief, places }), 'All economy · same hotels');
  assert.equal(diffLine(plan(['economy', 'economy', 'economy']), plan(['economy', 'economy', 'economy']), { brief: later, onBrief: brief, places }), 'Same flights and hotels', 'L12: hotels, on 2 hotels');
  assert.equal(diffLine(plan(['business', 'economy', 'business']), plan(['economy', 'economy', 'economy']), { brief, onBrief: brief, places, cabin: 'business' }), 'Lisbon → Porto in economy');
  assert.equal(diffLine(plan(['business', 'business', 'business']), plan(['economy', 'economy', 'economy']), { brief, onBrief: brief, places, cabin: 'business' }), 'Every flight');
  const t = tileModel({ id: 'v1', label: 'Business', sub: 'Same dates and hotels', state: 'landed', cabin: 'business', plan: plan(['business', 'economy', 'business']), brief }, plan(['economy', 'economy', 'economy']), { onBrief: brief, places });
  assert.equal(t.line, 'Lisbon → Porto in economy');
  assert.equal(t.cabins, 'Business on 2 of 3 flights: Business: Seattle → Lisbon, Porto → Seattle · Economy: Lisbon → Porto');
  // The board: the column on screen is "Your picks", a cabin version its cabins, a dates version "Same picks, new dates".
  const m = boardModel([
    { id: 'v0', label: 'Mar 3 – 10', on: true, state: 'landed', plan: plan(['premium_economy', 'economy', 'economy']), brief },
    { id: 'v1', label: 'Business', sub: 'Same dates and hotels', state: 'landed', cabin: 'business', plan: plan(['business', 'economy', 'business']), brief },
    { id: 'v2', label: 'Mar 10 – 17', sub: 'The week after', state: 'landed', plan: { ...plan(['economy', 'economy', 'economy']), basis: 'Same picks, new dates' }, brief: later },
  ], { places, now: NOW });
  assert.deepEqual(m.cols.map((c) => c.basis), ['Your picks', 'Business on 2 of 3 flights', 'Same picks, new dates · all economy']);
  assert.ok(!m.same.some((s) => /Economy/.test(s)), m.same.join(' | '));
  // All the same cabin: said once beside the party, as before.
  const same = boardModel([{ id: 'v0', label: 'a', on: true, state: 'landed', plan: plan(['economy', 'economy', 'economy']), brief }, { id: 'v2', label: 'b', state: 'landed', plan: plan(['economy', 'economy', 'economy']), brief: later }], { places, now: NOW });
  assert.equal(same.same[1], 'Economy');
  assert.ok(!same.rows.some((r) => r.key === 'cabin'));
});

// ---- M12: "from" is the cheapest flight shown, for the party ---------------------------------------------------

test('M12: a cabin\'s "from" is the cheapest flight that passed the trip\'s checks (as the cards show), with "for 2"', () => {
  const pass = (total) => ({ total, failures: [] });
  const fail = (total) => ({ total, failures: ['F3'] });
  assert.equal(cabinButton('economy', { status: 'ready', flights: [fail(948), fail(952), pass(982), pass(1100)] }, { party: 2 }).sub, 'from $982 for 2', 'live: "from $948" was a fare that failed the checks');
  assert.equal(cabinButton('economy', { status: 'ready', flights: [fail(948), fail(990)] }, { party: 2 }).sub, 'from $948 for 2', 'none passes: the closest shown');
  assert.equal(cabinButton('business', { status: 'ready', flights: [pass(3339)] }, { party: 1 }).sub, 'from $3,339', 'one traveler: no "for 1"');
  const x = start();
  try {
    for (let i = 0; i < x.S.result.legs.length; i++) {
      const l = x.S.result.legs[i];
      const shown = [...l.flights, ...(l.all || [])].filter((f) => !(f.failures || []).length && Number.isFinite(f.total) && (!f.cabin || f.cabin === 'economy'));
      const low = Math.min(...shown.map((f) => f.total));
      assert.equal(cabBtn(i, 'economy').querySelector('.cabp').textContent, `from ${usd(low)} for 2`, `leg ${i}`);
    }
  } finally { x.dom.restore(); }
});

// ---- H13: the steps seen belong to one trip ---------------------------------------------------------------------

test('H13: one tab, three trips: the steps seen on earlier trips never carry over (a cached answer too); each trip keeps its own', async () => {
  const TWO = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults, flying between the cities.';
  let cached = false;
  const x = start({
    local: { multiCity: true },
    script: () => PLAN(true),
    // The third trip is the same as the first, answered from the server's 3 h copy (live: a cached answer drew every step as seen).
    search: (brief, opts, onProgress, raw) => raw(brief, opts, onProgress).then((r) => (cached ? { ...r, cached: { checked_at: new Date(NOW).toISOString() } } : r)),
  });
  const home = () => { const e = new Event('click', { bubbles: true }); e.button = 0; $('#opHome').dispatchEvent(e); };
  async function trip(text) {
    say(text);
    for (let g = 0; g < 8 && state() !== 'results'; g++) {
      await until(() => ['asking', 'results'].includes(state()), 'the trip read or searched', 6000);
      if (state() === 'results') break;
      await tick(20);
      const dp = document.querySelector('#askLog .datepanel');
      const wk = dp && dp.querySelector('[data-week="0"]');
      const w = document.querySelector('#askLog .opqw');
      const opt = w && w.querySelector('[data-opt],[data-city]');
      if (wk) dp.onclick({ target: wk, stopPropagation() {} });
      else if (opt) opt.click(); else say('you pick');
      await tick(30);
    }
    await until(() => state() === 'results' && bar(), `the plans (${state()}: ${[...document.querySelectorAll('#askLog .askturn')].slice(-2).map((t) => t.textContent).join(' | ').slice(0, 300)})`);
  }
  try {
    // Trip 1 (2 cities, on screen): every step walked.
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.equal(bar().textContent, 'Continue to the Porto hotel →', 'trip 1, fresh: the Porto step comes next');
    click(bar());
    assert.equal(nowStep(), 'Porto hotel');
    const trip1 = x.S.runId;
    // Trip 2 (1 city), from Home: its own steps.
    home();
    await tick(5);
    await trip(LISBON_TEXT);
    assert.notEqual(x.S.runId, trip1);
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.equal(bar().textContent, 'See your plan →');
    // Trip 3 (2 cities again, a cached answer): only Flights seen, so the Porto hotel is never skipped.
    home();
    await tick(5);
    cached = true;
    await trip(TWO);
    assert.equal(x.S.reopened, true, 'the answer came from the cache');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'Continue to the Porto hotel →', 'live: "See your plan →" skipped the Porto hotel');
    // Your plan reached early still names the hotel picked for them.
    click($('.opprog [data-opstep="plan"]'), 'Your plan in the steps bar');
    const lines = [...document.querySelectorAll('#sec-status .opsugg')].map((p) => p.textContent);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^Suggested for you: .+ \(Porto hotel\), our Recommended pick\. Change$/);
    // Each trip keeps its own: trip 1's walk is still its own (kept per run), trip 3 started from Flights.
    assert.deepEqual([...x.OP.seenBy.get(trip1)].sort(), ['flights', 'hotel:lisbon', 'hotel:porto']);
    assert.deepEqual([...x.OP.seenBy.get(x.S.runId)].sort(), ['flights', 'hotel:lisbon']);
    assert.equal(x.searches.length, 2);
  } finally { x.dom.restore(); }
});

test('H13: a version keeps its own steps: a hotel picked for the traveler there is a step still to see', async () => {
  const sample = runSample(LISBON_TEXT, LISBON_DATES);
  const x = start({ sample: true, state: { brief: sample.brief, result: sample.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    const hooks = opAskHooks();
    const VS = versionsTestState();
    // The trip: Flights only seen. A version lands; choosing it keeps the picks, but its hotel step was never seen.
    hooks.versions({ type: 'versions', do: 'add', add: [{ ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }], label: '', sub: '', start: '2027-10-01', end: '2027-10-08', dest: 'lisbon' }] });
    await until(() => VS.list.length === 2 && VS.list.every((v) => v.state !== 'searching'), 'the version lands');
    hooks.versions({ type: 'versions', do: 'choose', version: VS.list[1].id });
    await tick(5);
    click($('.opprog [data-opstep="flights"]'), 'Flights');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click(bar());
    assert.equal(bar().textContent, 'See your plan →');
    // Back on the first version: its own steps (the hotel step there wasn't opened either).
    hooks.versions({ type: 'versions', do: 'choose', version: VS.list[0].id });
    await tick(5);
    click($('.opprog [data-opstep="flights"]'), 'Flights');
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →', 'each version its own steps');
    await tick(450);
  } finally { x.dom.restore(); }
});

// ---- M13 on the page: one chip for the cabin, nothing priced before a tap ----------------------------------------

test('M13: "maybe business class if it\'s not crazy" read as economy plus a better cabin: one summary chip, the cabin control on Economy, nothing priced before a tap', async () => {
  const x = start({ prefs: { upgrade_interest: { value: true, said: "maybe business class if it's not crazy", source: 'claude' } } });
  try {
    const sum = document.getElementById('opSumLine').textContent;
    assert.match(sum, /Economy, a better cabin to compare \(you said "maybe business class if it's not crazy"\)/);
    assert.doesNotMatch(sum, /Also show a better cabin/, 'one thing said, not two');
    assert.doesNotMatch(sum, /· Business\b/);
    for (let i = 0; i < x.S.result.legs.length; i++) assert.equal(checkedCabin(i), 'economy');
    await tick(20);
    assert.equal(x.cabinCalls.length, 0, 'business is priced only on a tap or a yes (#73)');
  } finally { x.dom.restore(); }
});

// ---- M14: the plan says what a cabin adds ------------------------------------------------------------------------

test('M14: premium economy on the flight out: the plan\'s line says the extra is the cabin, the Flights cell and the line under the total name it', async () => {
  const x = start();
  try {
    click(cabBtn(0, 'premium_economy'), 'Premium economy out');
    await until(() => checkedCabin(0) === 'premium_economy', 'premium economy out');
    while (document.querySelector('#mixWrap .mnext [data-step]')) document.querySelector('#mixWrap .mnext [data-step]').click();
    click(bar(), 'See your plan');
    await tick(10);
    const app = document.getElementById('app').textContent;
    assert.match(app, /\+\$[\d,]+ vs\. Lowest price: premium economy on the flight out/);
    assert.doesNotMatch(app, /your own pairing/);
    assert.match(app, /Premium economy on 1 of 3 flights/, 'the Flights cell');
    const ow = { source: 'Ignav', directions: [{}], bags: { total: 0, status: 'known', checked_included: false } };
    assert.equal(totalCovers({ total: 4659, flights: [ow, ow, ow], stays: [{ nights: 3, fees_known: true }, { nights: 3, fees_known: true }] }, { amount: 6000 }, 'premium economy on the flight out'), 'Three one-way flights (premium economy on the flight out) with carry-on bags · 6 nights in 2 hotels, taxes and fees included · Not stated: flight taxes · Not included: checked bags · $1,341 under your $6,000');
    assert.match($('#tSub .tcov').textContent, /^Three one-way flights \(premium economy on the flight out\) \+ 6 nights in 2 hotels/);
  } finally { x.dom.restore(); }
});

// ---- M15, M16: the star says what it does; fewer controls on a card -----------------------------------------------

test('M15/M16: a hotel card shows Details, the star (a corner icon that says what it does) and Choose; the radio and Compare stay for the keyboard', () => {
  const sample = runSample(LISBON_TEXT, LISBON_DATES);
  const x = start({ sample: true, state: { brief: sample.brief, result: sample.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    click(bar());
    const cards = [...document.querySelectorAll('#mixWrap .mgrid .hcard')];
    assert.ok(cards.length >= 2);
    for (const c of cards) {
      const star = c.querySelector('.hstarc[data-star]');
      assert.ok(star, 'the star in the corner');
      assert.match(star.getAttribute('title'), /^Star to see it first next time you search Lisbon$/);
      assert.equal(c.querySelector('.hlinks [data-star]'), null, 'once per card');
      assert.ok(c.querySelector('[data-photo]'), 'Details');
      assert.ok(c.querySelector('.mrw .mradio'), 'the radio, kept for the keyboard and screen readers (CSS hides it on the one page)');
    }
  } finally { x.dom.restore(); }
});

// ---- M17: the calendar's ranges sit in their own rows ------------------------------------------------------------

test('M17: the trip\'s range on the calendar is a band in its own rows, marked at its first and last day', async () => {
  const sample = runSample(LISBON_TEXT, LISBON_DATES);
  const PID = '22222222-3333-4444-8555-666666666666';
  const x = start({ sample: true, state: { brief: sample.brief, result: sample.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() }, script: () => reply('I can add Oct 11 – 18 next to this trip.', [], { proposal: { id: PID, chips: ['Oct 11 – 18, the week after'], note: 'Add Oct 11 – 18 to compare? This runs one more search.', dates: { current: { start: LISBON_DATES.start, end: LISBON_DATES.end }, proposed: [{ start: '2027-10-11', end: '2027-10-18', label: 'Oct 11 – 18' }], kind: 'versions' } } }) });
  try {
    say('what about the week after?');
    await until(() => $('#askLog .opvcal'), 'the calendar');
    const cur = [...document.querySelectorAll('#askLog .opvcal .vcd.cur')].map((b) => b.dataset.vday);
    assert.equal(cur[0], LISBON_DATES.start);
    assert.equal(cur[cur.length - 1], LISBON_DATES.end);
    assert.ok($(`#askLog .opvcal .vcd.cur0[data-vday="${LISBON_DATES.start}"]`), 'the trip\'s first day');
    assert.ok($(`#askLog .opvcal .vcd.cur1[data-vday="${LISBON_DATES.end}"]`), 'the trip\'s last day');
    assert.equal(document.querySelectorAll('#askLog .opvcal .vcd.cur0').length, 1);
    assert.ok($(`#askLog .opvcal .vcd.curfly[data-vday="${LISBON_DATES.start}"]`), 'the trip\'s flight days are circled');
  } finally { x.dom.restore(); }
});
