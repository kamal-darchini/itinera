// UX-4: UX review 4 and Kamal's live checks on the page, drawn in tests/fake-dom.js with the local backend (sample data
// made live-looking, no network), a stubbed cabin call (the leg's own flights at ×3) and a scripted chat:
//   live (Kamal: "I asked AI to check premium economy fare for me and it didn't check"): the proposal's tapped yes runs
//       exactly N /api/cabin calls, the prices land on the cards and the chat says them; a check that can't run says so;
//   H14 Compare under a place question is sent with its place (tap_place), never as the bare word;
//   M19 every proposal has "Yes, …" and "Not now" (Not now: nothing runs, no model call);
//   H16 with a Business version beside the trip, the bar and the steps bar reach every step and the plan;
//   live (reopen): the traveler's picks are saved with the run and a trip opened from the store gets them back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, opAskHooks } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
const PID = '11111111-2222-4333-8444-000000000001';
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
const log = () => document.getElementById('askLog').textContent;
const reply = (text, actions = [], o = {}) => ({ text, actions, ...o });

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const made = twoCity();
  const b = localBackend(DATA, {});
  const asks = [];
  const cabinCalls = [];
  const saved = [];
  b.searchCabin = o.searchCabin || (async (runId, cabin, leg) => {
    cabinCalls.push([cabin, leg]);
    const l = made.result.legs.find((x) => x.key === leg);
    return { ok: true, flights: l.flights.filter((f) => !f.failures.length).slice(0, 4).map((f) => ({ ...f, id: `${cabin}:${f.id}`, cabin, total: f.total * 3 })), closest: false };
  });
  b.savePicks = async (run, picks) => { saved.push([run, JSON.parse(JSON.stringify(picks))]); return { ok: true }; };
  if (o.loadPicks) b.loadPicks = o.loadPicks;
  if (o.open) b.loadRun = async (id) => ({ ok: true, run: { id, brief: made.brief, result: made.result, checked_at: new Date(NOW).toISOString(), sample: false, relaxations: [] } });
  if (o.script) {
    b.ask = async (body) => {
      asks.push(JSON.parse(JSON.stringify(body)));
      const s = o.script(body, asks.length - 1);
      return { ok: true, body: { parts: [{ text: s.text || 'Done.', source: 'trip' }], cites: [], actions: s.actions || [], proposal: s.proposal || null, tools: [], ...(s.choices ? { choices: s.choices } : {}), ...(s.place_ask ? { place_ask: s.place_ask } : {}) } };
    };
  }
  const st = o.open ? {} : { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: 'Lisbon and Porto', sample: false, checkedAt: new Date(NOW).toISOString() };
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { reopened: false, ...st });
  S.cabins = { runId: null, map: {} };
  return { dom, S, OP, made, asks, cabinCalls, saved };
}
function say(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const cabinProposal = { id: PID, chips: ['Premium economy prices next to Economy on Seattle → Lisbon, Porto → Seattle'], note: 'This checks premium economy fares on 2 flights (2 searches).', kind: 'cabin', yes: 'Yes, check the fares' };

test('Live · premium economy by chat: the tapped yes runs exactly 2 fare checks, the cards show both prices, the chat says them', async () => {
  const x = start({ script: (body, i) => (i === 0
    ? reply('I can check premium economy on your flights out and home. Nothing has been checked yet.', [], { proposal: cabinProposal })
    : reply('Checking premium economy on those two flights now.', [{ type: 'cabin', what: cabinProposal.chips[0], cabin: 'premium_economy', legs: ['out', 'home'], mode: 'compare', proposal_id: PID }])) });
  try {
    say('check premium economy on the flights out and home');
    await until(() => $('[data-askyes]'), 'the Yes button under the proposal');
    assert.equal($('[data-askyes]').textContent, 'Yes, check the fares →');
    assert.ok($('[data-asknot]'), 'and Not now');
    assert.equal(x.cabinCalls.length, 0, 'nothing checked before the yes');
    click($('[data-askyes]'));
    await until(() => /Porto → Seattle: Economy \$[\d,]+ · Premium economy \$[\d,]+ \(\+\$[\d,]+\) for 2\./.test(log()), 'the result line');
    assert.equal(x.asks[1].tap_yes, true, 'a tapped yes (code, no model)');
    assert.deepEqual(x.cabinCalls, [['premium_economy', 'out'], ['premium_economy', 'home']], 'exactly the 2 checks the proposal named');
    assert.match(log(), /Seattle → Lisbon: Economy \$[\d,]+ · Premium economy \$[\d,]+ \(\+\$[\d,]+\) for 2\./);
    assert.match(document.getElementById('mixWrap').textContent, /Premium economy \$/, 'the cards show the other price');
    await tick(700);
  } finally { x.dom.restore(); }
});

test('Live · a fare check that can\'t run is said plainly, never as checked', async () => {
  const x = start({ searchCabin: async () => { throw new Error('offline'); }, script: () => reply('Checking now.', [{ type: 'cabin', what: 'Premium economy', cabin: 'premium_economy', legs: ['out'], proposal_id: PID }]) });
  try {
    say('yes');
    await until(() => /Couldn't load Premium economy prices\. Ask me to try again\./.test(log()), 'the honest line');
    assert.doesNotMatch(log(), /Premium economy \$/);
    await tick(700);
  } finally { x.dom.restore(); }
});

test('H14 · Compare under "Compare Porto with your Lisbon trip, or replace it?" goes with Porto (tap_place), not as the word', async () => {
  const x = start({ script: (body, i) => (i === 0 ? reply('Compare Barcelona with your Lisbon and Porto trip, or replace it?', [], { choices: ['Compare', 'Replace'], place_ask: { destination_city: 'barcelona' } }) : reply('Barcelona on your trip\'s dates would sit next to it.', [], { proposal: { id: PID, chips: ['Barcelona'], note: 'Add Barcelona to compare? This runs one more search.', yes: 'Yes, add it' } })) });
  try {
    say('what about Barcelona?');
    await until(() => $('[data-askchoice="Compare"]'), 'the two buttons');
    click($('[data-askchoice="Compare"]'));
    await until(() => x.asks.length === 2, 'the tap sent');
    assert.deepEqual(x.asks[1].tap_place, { choice: 'compare', place: { destination_city: 'barcelona' } });
    await until(() => $('[data-askyes]'), 'the proposal\'s Yes');
    assert.equal($('[data-askyes]').textContent, 'Yes, add it →');
    // M19: Not now: nothing runs, no model call, and the next message carries no proposal.
    click($('[data-asknot]'));
    assert.match(log(), /Not now.*Okay, nothing changes and nothing was searched\./);
    assert.equal(x.asks.length, 2, 'no model call for Not now');
    assert.equal($('[data-askyes]'), null);
    await tick(450);
  } finally { x.dom.restore(); }
});

test('H16 · a Business version beside the trip: the bar and the steps bar reach every hotel step and the plan', async () => {
  const x = start({ script: () => reply('Business is beside your trip now.', [{ type: 'cabin', what: 'Business beside your trip', cabin: 'business', legs: [], mode: 'version' }]) });
  try {
    say('what would the whole trip cost in business class?');
    await until(() => document.querySelectorAll('#sec-versions .vhead').length === 2, 'the board');
    click(document.getElementById('vsClose'), 'Close');
    await tick(20);
    assert.equal(bar().textContent, 'Continue to the Lisbon hotel →');
    click($('.opprog [data-opstep="hotel:porto"]'), 'the steps bar: Porto hotel');
    assert.equal(nowStep(), 'Porto hotel');
    click($('.opprog [data-opstep="hotel:lisbon"]'), 'the steps bar: Lisbon hotel');
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.equal(bar().textContent, 'See your plan →', 'every hotel step seen');
    click(bar());
    await tick(20);
    assert.equal(state(), 'plan', 'the plan opens with the Business version there');
    assert.match(location.hash, /\/plan\//);
    await tick(450);
  } finally { x.dom.restore(); }
});

test('Live · reopen: picks are saved with the run, and a trip opened from the store gets the traveler\'s picks back', async () => {
  // 1. The traveler picks another hotel in each city: the picks go to the store with the run.
  const x = start({});
  let picks;
  try {
    const st = x.S.mix || null;
    click($('.opprog [data-opstep="hotel:lisbon"]'), 'Lisbon hotel');
    const lis = x.made.result.cities[0];
    const all = [...(lis.hotels || []), ...Object.values(lis.stays || {}).flat()].filter((s) => s && Number.isFinite(s.total));
    const other = all.find((s) => s.id !== x.S.mix.s[0]);
    assert.ok(other, 'another Lisbon hotel');
    opAskHooks().choose('hotel', other.id);
    await until(() => x.saved.length, 'the picks saved', 2000);
    picks = x.saved.at(-1)[1];
    assert.equal(x.saved.at(-1)[0], RUN);
    assert.equal(picks.s[0], other.id);
    void st;
  } finally { x.dom.restore(); }
  // 2. Another browser (nothing kept in the tab): the trip opens from the store with exactly those picks.
  const y = start({ open: true, loadPicks: async () => ({ ok: true, picks, at: NOW }) });
  try {
    await until(() => y.S.result && y.S.mix && state() === 'results', 'the trip opened', 4000);
    assert.deepEqual(y.S.mix.s, picks.s, 'the hotels they chose, not ours');
    assert.deepEqual(y.S.mix.f, picks.f);
    await tick(700);
  } finally { y.dom.restore(); }
});
