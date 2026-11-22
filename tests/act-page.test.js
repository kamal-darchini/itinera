// The page side of "the AI can do anything on the page" (Kamal, 2026-11-22): the chat's act presses a
// control through the page's own handlers (src/ui/act.js, app.js opAct), the page checks it again, a paid
// press without a yes is stopped (and the page put back), removals wait for the yes, other sites open in a
// new tab, and every free press can be undone. ask() is a scripted stub that reads the controls the page sent
// (by label) and answers with the actions the server's tools would make.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { recordTrip, tripEntry, readTrips } from '../src/ui/trips.js';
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
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}: ${JSON.stringify(turns().slice(-3))}`);
}

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
const state = () => document.getElementById('op') ? document.getElementById('op').dataset.state : 'page';
const nowStep = () => ([...document.querySelectorAll('.opprog .oppi')].find((li) => li.classList.contains('now')) || { querySelector: () => ({ textContent: '' }) }).querySelector('.oppn').textContent;
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
/** The ref of the control the page sent whose label matches (as the model reads controls). */
const refOf = (body, re) => { const c = (body.page.controls || []).find((x) => re.test(x.label)); assert.ok(c, `a control like ${re} in ${JSON.stringify((body.page.controls || []).map((x) => x.label))}`); return c.ref; };
const act = (what, steps, extra = {}) => ({ type: 'act', what, steps: steps.map((s) => ({ op: 'click', value: '', label: what, ...s })), ...extra });
const reply = (text, actions = []) => ({ text, actions });

function start(hash, o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  const searches = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, p) => { searches.push(JSON.parse(JSON.stringify(brief))); return search(brief, opts, p); };
  const asks = [];
  b.ask = async (body) => {
    asks.push(body);
    let s;
    try { s = o.script(body, asks.length - 1); } catch (e) { console.error(`script: ${e.message}`); throw e; }
    return { ok: true, body: { parts: [{ text: s.text, source: 'trip' }], cites: [], actions: s.actions || [], proposal: null, tools: [], heard: 'change', ...(s.confirm ? { confirm: s.confirm } : {}) } };
  };
  const opened = [];
  window.open = (...a) => { opened.push(a); return o.popupBlocked ? null : {}; };
  for (const [id, x] of o.trips || []) recordTrip(sessionStorage, tripEntry({ runId: id, brief: x.brief, result: x.result, checkedAt: new Date(NOW - 5 * 86400000).toISOString(), places, now: NOW }));
  const { brief, result } = o.two ? twoCity() : runSample(LISBON_TEXT, LISBON_DATES);
  const st = hash.startsWith('#/trip/') ? { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString(), ...(o.state || {}) } : (o.state || {});
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, hash, st);
  return { dom, S, OP, b, asks, searches, opened };
}

test('act on the page: "open the second hotel\'s details" presses its Details; the controls (ref, kind, label) go with every message', async () => {
  const x = start(`#/trip/${RUN}`, { script: (body) => (/details/.test(body.message) ? reply('Here are the details.', [act('Details: Pensão Rossio', [{ ref: refOf(body, /^Details: Pensão Rossio/) }])]) : reply('Noted.')) });
  try {
    document.querySelector('#mixWrap [data-step]').click(); // the hotel step
    send('open the second hotel\'s details');
    await until(() => document.getElementById('photoDlg'), 'its photos and details');
    const sent = x.asks[0].page.controls;
    assert.ok(sent.length >= 10 && sent.every((c) => /^[a-z][0-9a-z]{6}(~\d+)?$/.test(c.ref) && c.kind && c.label), 'every control with a ref, a kind and a label');
    assert.ok(sent.some((c) => c.kind === 'tab') && sent.some((c) => c.kind === 'checkbox') && sent.some((c) => c.kind === 'radio'));
    assert.ok(!sent.some((c) => /Send|Itinera$/.test(c.label) && c.where === ''), 'never the chat\'s own Send');
  } finally { x.dom.restore(); }
});

test('act on the page: "compare the two cheapest hotels" ticks two Compare boxes and the side-by-side opens; "undo" puts the ticks back', async () => {
  const x = start(`#/trip/${RUN}`, { script: (body) => (/compare/.test(body.message)
    ? reply('Comparing the two cheapest hotels.', [act('Compare', [{ ref: refOf(body, /^Compare Casa Graça/), op: 'toggle' }, { ref: refOf(body, /^Compare Pensão Rossio/), op: 'toggle' }])])
    : reply('Put back.', [{ type: 'undo', what: 'Undid' }])) });
  try {
    document.querySelector('#mixWrap [data-step]').click();
    send('compare the two cheapest hotels');
    await until(() => document.querySelector('.mcmpdlg, dialog[open] .mcmpp, #cmpDlg') || document.querySelector('.mcmpp'), 'the comparison');
    assert.equal(x.S.mix.cmp.mixh.length, 2);
    for (const d of document.querySelectorAll('dialog')) d.remove();
    send('undo');
    await until(() => !(x.S.mix.cmp && x.S.mix.cmp.mixh && x.S.mix.cmp.mixh.length), 'the ticks put back');
  } finally { x.dom.restore(); }
});

test('act on the page: a list\'s "See all" (and "undo" folds it again); a tab (a hotel category)', async () => {
  const x = start(`#/trip/${RUN}`, { script: (body) => (/top rated/.test(body.message) ? reply('The top rated hotels.', [act('Top rated', [{ ref: refOf(body, /^Top rated/) }])])
    : /see all/.test(body.message) ? reply('All the flights.', [act('See all', [{ ref: refOf(body, /^See all \d+ flights/) }])])
    : reply('Put back.', [{ type: 'undo', what: 'Undid' }])) });
  try {
    send('see all flights');
    await until(() => document.querySelector('#mixWrap [data-all][aria-expanded="true"]') || document.querySelector('#mixWrap .mlist'), 'the whole list');
    send('undo');
    await until(() => !document.querySelector('#mixWrap [data-all][aria-expanded="true"]'), 'the list folded again');
    document.querySelector('#mixWrap [data-step]').click();
    send('the top rated ones');
    await until(() => (document.querySelector('#mixWrap [data-cat][aria-selected="true"]') || {}).textContent?.startsWith('Top rated'), 'the category');
  } finally { x.dom.restore(); }
});

test('"go back two steps" (2 cities): Porto hotel → back to the flights; the page told the model where they had been', async () => {
  const x = start(`#/trip/${RUN}`, { two: true, script: (body) => reply('Back to the flights.', [{ type: 'go', what: 'Back to the flights', place: 'flights', view: '', back: 2 }]) });
  try {
    document.querySelector('#mixWrap [data-step]').click();
    document.querySelector('#mixWrap [data-step]').click();
    assert.equal(nowStep(), 'Porto hotel');
    send('go back two steps');
    await until(() => nowStep() === 'Flights', 'the flights');
    assert.deepEqual(x.asks[0].view.trail.map((t) => t.place), ['flights', 'hotel_lisbon', 'hotel_porto']);
    assert.deepEqual(x.OP.trail.map((t) => t.place), ['flights'], 'the trail stepped back too');
  } finally { x.dom.restore(); }
});

test('"open my Lisbon trip from last week and show the hotel": the saved trip opens from the store, then its hotel step (one reply)', async () => {
  const other = runSample(LISBON_TEXT, LISBON_DATES);
  let x;
  x = start('#/', { trips: [], script: () => reply('Here is your Lisbon trip, on its hotel step.', [{ type: 'go', what: 'Opened your Lisbon trip', place: `trip_${x.runId}`, view: '' }, { type: 'go', what: 'Opened the Lisbon hotels', place: 'hotel_lisbon', view: '' }]) });
  try {
    // The page gates its paid calls for a 40 ms grace after the chat presses a control (the test before ends with
    // one): this test's own search waits that out, or the gate holds it (it never resolves).
    await tick(60);
    // The sample search waits on the test DOM's timers, which don't hold the process open: a real one does meanwhile.
    const alive = globalThis.setInterval === realSetInterval ? null : realSetInterval(() => {}, 20);
    const kept = await x.b.search(other.brief, { config, relaxations: [] }, () => {}).finally(() => { if (alive) realClearInterval(alive); });
    x.runId = kept.runId;
    recordTrip(sessionStorage, tripEntry({ runId: kept.runId, brief: other.brief, result: kept.result, checkedAt: new Date(Date.now() - 6 * 86400000).toISOString(), places, now: Date.now() }));
    send('open my Lisbon trip from last week and show the hotel');
    await until(() => location.hash === `#/trip/${kept.runId}` && state() === 'results' && nowStep() === 'Lisbon hotel', 'the trip on its hotel step');
    assert.match(x.asks[0].view.trips[0].when, /^searched /, 'the model sees when it was searched');
    assert.equal(x.searches.length, 1, 'nothing searched (the one search is the test\'s own, to keep the trip)');
  } finally { x.dom.restore(); }
});

test('Your trips: compare two saved trips by ticks; "remove this trip" without the yes is left alone; with it, removed; "clear all" in one confirmed press', async () => {
  const one = runSample(LISBON_TEXT, LISBON_DATES);
  const two = twoCity();
  let step = '';
  const x = start('#/trips', { trips: [[RUN, one], [RUN2, two]], script: (body) => {
    if (/compare/.test(body.message)) return reply('Comparing your two trips.', [act('Compare', [{ ref: refOf(body, /^Compare trips \(Seattle → Lisbon · Oct/), op: 'toggle' }, { ref: refOf(body, /^Compare trips \(Seattle → Lisbon · Mar/), op: 'toggle' }])]);
    if (/sneak/.test(body.message)) return reply('Removed.', [act('Remove', [{ ref: refOf(body, /^Remove Seattle → Lisbon · Oct/) }])]);
    if (/remove/.test(body.message)) return reply('Removed it.', [act('Remove', [{ ref: refOf(body, /^Remove Seattle → Lisbon · Oct/) }], { confirmed: true })]);
    step = 'clear';
    return reply('Cleared the list.', [act('Clear all', [{ ref: refOf(body, /^Clear all/) }], { confirmed: true })]);
  } });
  try {
    assert.equal(readTrips(sessionStorage).length, 2);
    send('compare my two trips');
    await until(() => [...document.querySelectorAll('[data-tpick]')].filter((c) => c.checked).length === 2 && document.querySelector('#tcmp .tcmpp, #tcmp .tcwait'), 'the two trips side by side');
    send('sneak a removal');
    await until(() => /needs your yes first/.test(turns().at(-1) || ''), 'the page refuses an unconfirmed removal');
    assert.equal(readTrips(sessionStorage).length, 2, 'nothing removed');
    send('remove this trip');
    await until(() => readTrips(sessionStorage).length === 1, 'removed after the yes');
    send('clear them all');
    await until(() => readTrips(sessionStorage).length === 0, 'cleared in one confirmed press');
    assert.equal(step, 'clear');
  } finally { x.dom.restore(); }
});

test('a link that leaves Itinera: a new tab with noopener; if the browser blocks it, the link is handed over in the chat', async () => {
  for (const blocked of [false, true]) {
    const x = start(`#/trip/${RUN}`, { popupBlocked: blocked, script: (body) => reply('Opened Google Maps.', [act('Map', [{ ref: refOf(body, /Opens Google Maps/), op: 'open' }], { external: true })]) });
    try {
      document.querySelector('#mixWrap [data-step]').click();
      send('open google maps for the first hotel');
      await until(() => x.opened.length === 1, 'the new tab');
      assert.match(x.opened[0][0], /^https:\/\/(www\.)?google\.com\/maps/);
      assert.equal(x.opened[0][1], '_blank');
      assert.match(x.opened[0][2], /noopener/);
      if (blocked) {
        await until(() => document.querySelector('#askLog a[target="_blank"][rel~="noopener"]'), 'the link in the chat');
        assert.equal(document.querySelector('#askLog a[target="_blank"]').getAttribute('href'), x.opened[0][0]);
      } else assert.equal(document.querySelector('#askLog a[target="_blank"]'), null);
    } finally { x.dom.restore(); }
  }
});

test('paid: "Check prices again" pressed by the chat without the yes is left alone; with the typed yes (paid) the page searches once', async () => {
  const stale = { checkedAt: new Date(Date.now() - 3 * 86400000).toISOString(), reopened: true };
  const x = start(`#/trip/${RUN}`, { state: stale, script: (body) => (/yes/.test(body.message)
    ? reply('Checking the prices again.', [act('Check prices again', [{ ref: refOf(body, /^Check prices again/) }], { paid: true, proposal_id: 'p' })])
    : reply('Checking.', [act('Check prices again', [{ ref: refOf(body, /^Check prices again/) }])])) });
  try {
    while (document.querySelector('#mixWrap [data-step]')) document.querySelector('#mixWrap [data-step]').click();
    document.getElementById('mixReview').click();
    send('check the prices');
    await until(() => /needs your yes first/.test(turns().at(-1) || ''), 'refused without the yes');
    assert.equal(x.searches.length, 0);
    send('yes');
    await until(() => x.searches.length === 1, 'one search after the yes');
  } finally { x.dom.restore(); }
});

test('the gate: a control that is not marked paid but starts a search is stopped when the chat presses it, and the page is put back', async () => {
  const x = start(`#/trip/${RUN}`, { script: (body) => reply('Pressed it.', [act('Refresh', [{ ref: refOf(body, /^Refresh everything$/) }])]) });
  try {
    // A button added later by someone who forgot data-paid: it searches.
    const btn = document.createElement('button');
    btn.setAttribute('type', 'button');
    btn.setAttribute('id', 'refreshAll');
    btn.textContent = 'Refresh everything';
    btn.addEventListener('click', () => { x.b.search(x.S.brief, { config, relaxations: [] }, () => {}); });
    document.getElementById('opSecs').appendChild(btn);
    const before = [state(), location.hash, x.S.runId];
    send('refresh everything');
    await until(() => /would start a new search, so I stopped it/.test(turns().at(-1) || ''), 'stopped');
    assert.equal(x.searches.length, 0, 'no search');
    assert.deepEqual([state(), location.hash, x.S.runId], before, 'the page as it was');
  } finally { x.dom.restore(); }
});

test('act from a stale snapshot: a control that is gone by the time the reply lands is left alone, in words', async () => {
  const x = start(`#/trip/${RUN}`, { script: (body) => reply('Done.', [act('Ghost', [{ ref: 'b000000', label: 'Ghost button' }])]) });
  try {
    send('press the ghost');
    await until(() => /"Ghost button" is no longer on the page/.test(turns().at(-1) || ''), 'said');
  } finally { x.dom.restore(); }
});

test('"remove this trip" from the trip: the chat opens Your trips, then (asked again with that page\'s controls) asks to confirm; "no" removes nothing', async () => {
  const one = runSample(LISBON_TEXT, LISBON_DATES);
  const x = start(`#/trip/${RUN}`, { trips: [[RUN, one]], script: (body, i) => {
    if (i === 0) return reply('Opening Your trips.', [{ type: 'go', what: 'Opened Your trips', place: 'your_trips', view: '', then: 'remove the Seattle → Lisbon trip' }]);
    if (i === 1) { refOf(body, /^Remove Seattle → Lisbon · Oct/); return { text: 'Remove your Seattle → Lisbon trip from Your trips?', confirm: { id: '55555555-6666-4777-8888-999999999999', what: 'Remove Seattle → Lisbon' } }; }
    return reply('Alright, it stays.');
  } });
  try {
    send('remove this trip');
    await until(() => x.asks.length === 2 && /Remove your Seattle/.test(turns().at(-1) || ''), 'the question, asked on Your trips');
    assert.equal(location.hash, '#/trips');
    assert.equal(x.asks[1].continuing, 'remove the Seattle → Lisbon trip');
    assert.equal(x.asks[1].message, 'remove this trip', 'the traveler\'s own words, not a new turn');
    assert.equal(turns().filter((t) => t === 'remove this trip').length, 1);
    send('no');
    await until(() => x.asks.length === 3 && /it stays/.test(turns().at(-1) || ''), 'the answer');
    assert.equal(x.asks[2].last_confirm_id, '55555555-6666-4777-8888-999999999999', 'only the previous reply\'s question can be confirmed');
    assert.equal(readTrips(sessionStorage).length, 1, 'nothing removed');
  } finally { x.dom.restore(); }
});
