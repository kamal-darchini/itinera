// DISCOVER-1 (docs/specs/discover.md): the ideas on the first page, drawn in tests/fake-dom.js with the local
// backend (sample data, no network) and a scripted chat. AC7: a pick fills the brief and stops at the usual
// yes (no search). AC8: the discovery is one row in Your trips and reopens with the same cards, no new call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { cleanIdeas, mergeIdeas, homeIdeas, pickText, ideasEntry, fromLine } from '../src/ui/discover.js';
import { unsupportedText, parseTrip, setBriefField } from '../src/intake/parse.js';
import { cleanTrip, readTrips, TRIPS_KEY } from '../src/ui/trips.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers } from './helpers.js';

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
const OLD = '11111111-2222-4333-8444-555555555555';
const IDS = '22222222-3333-4444-8555-666666666666';

const card = (id, key, name, country, flights, extra = {}) => ({ id, key, name, area: '', country, country_name: country === 'PT' ? 'Portugal' : 'France', kind: 'town', kind_word: 'Town', why: 'Mild, green and quiet.', best_time: "Mar–May, mild, Itinera's read", month: '2027-03', airport: key === 'lisbon' ? 'LIS' : 'OPO', transfer_min: 30, getting_there: 'Fly to LIS, about 30 min by road', door: 'about 14 h, 1 stop', door_estimate: false, flights, stay: 'Hotels on search', ...extra });
const IDEAS = { id: IDS, more: false, drop: [], words: 'somewhere mild and quiet, 5 nights in March, 2 adults', from: { key: 'seattle', name: 'Seattle', airport: 'SEA', said: false }, month: '2027-03', start: '', end: '', nights: 5, adults: 2, children: [],
  cards: [card('d1', 'lisbon', 'Lisbon', 'PT', 'about $1,180 for 2, cached', { fare_party: 1180 }), card('d2', 'porto', 'Porto', 'PT', 'Fare on search')] };

function start(script = null) {
  installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  sessionStorage.setItem(TRIPS_KEY, JSON.stringify([{ run_id: OLD, title: 'Seattle → Lisbon', from: 'seattle', checked_at: '2026-11-15T10:00:00Z' }]));
  const b = localBackend(DATA, {});
  const searches = [];
  const reads = [];
  const asks = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, p) => { searches.push(brief); return search(brief, opts, p); };
  const read = b.read.bind(b);
  b.read = (text, today) => { reads.push(text); return read(text, today); };
  const first = { text: 'Lisbon is livelier, Porto calmer. From Seattle?', actions: [{ type: 'discover', what: 'Ideas for your trip', ideas: IDEAS }] };
  b.ask = async (body) => { asks.push(body); const st = script ? script[Math.min(asks.length - 1, script.length - 1)] : first; return { ok: true, body: { parts: [{ text: st.text, source: 'general' }], cites: [], actions: st.actions || [], proposal: null, tools: [] } }; };
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  return { searches, reads, asks };
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const ideasBox = () => document.getElementById('sec-ideas');
const state = () => document.getElementById('op').dataset.state;

test('the first page: a wish in the main box starts Discover, the ideas as tiles and side by side; home assumed and asked', async () => {
  const { asks } = start();
  // COPY-1 (Kamal): no extra "Not sure where? Describe it." link under the box; the title already says it.
  assert.equal(document.getElementById('opIdeasHint'), null);
  assert.equal(document.getElementById('dsHint'), null);
  assert.doesNotMatch(document.getElementById('op').textContent, /Not sure where/);
  send('somewhere mild and quiet, 5 nights in March');
  await until(() => !ideasBox().hidden, 'the ideas');
  assert.deepEqual(asks[0].view.home, { city: 'seattle', name: 'Seattle' }, 'the last trip\'s home goes with the message');
  assert.equal(ideasBox().querySelectorAll('[data-dpick]').length, 2);
  assert.match(ideasBox().textContent, /From Seattle\?/);
  document.getElementById('dsBoard').click();
  const rows = [...ideasBox().querySelectorAll('.vrl')].map((x) => x.textContent).filter(Boolean);
  assert.deepEqual(rows, ['Place', 'Why it fits', 'Best time', 'Getting there', 'Door to door', 'Flights', 'Stay']);
  assert.match(ideasBox().textContent, /about \$1,180 for 2, cached/);
  assert.match(ideasBox().textContent, /Fare on search/);
  // The next message carries the ideas shown (names only), so "others?" knows them.
  send('others?');
  await until(() => asks.length === 2, 'the second message');
  assert.deepEqual(asks[1].view.ideas, { id: IDS, names: ['Lisbon', 'Porto'], keys: ['lisbon', 'porto'], from: 'seattle' });
});

test('AC7 + AC8: a pick reads the trip with that place and stops before any search; the ideas reopen from Your trips with 0 calls', async () => {
  const { searches, reads, asks } = start();
  send('somewhere mild and quiet, 5 nights in March');
  await until(() => !ideasBox().hidden, 'the ideas');
  ideasBox().querySelector('[data-dpick="d1"]').click();
  await until(() => reads.length === 1 && state() !== 'reading' && state() !== 'empty', 'the reading');
  assert.match(reads[0], /Going to Lisbon, Portugal\. Flying from Seattle\. 5 nights, in March 2027, 2 adults\.$/);
  await tick(50);
  assert.equal(searches.length, 0, 'no search before their yes');
  assert.equal(ideasBox().hidden, true);
  // One row in Your trips, the whole discovery kept with it.
  const row = readTrips(sessionStorage).find((t) => t.run_id === IDS);
  assert.ok(row && row.ideas.cards.length === 2 && /^Ideas: /.test(row.title));
  location.hash = '#/trips';
  for (const fn of window.listeners.hashchange || []) fn();
  await until(() => document.querySelector(`[data-dopen="${IDS}"]`), 'the ideas row');
  document.querySelector(`[data-dopen="${IDS}"]`).click();
  location.hash = '#/';
  for (const fn of window.listeners.hashchange || []) fn();
  await until(() => ideasBox() && !ideasBox().hidden, 'the ideas again');
  assert.equal(ideasBox().querySelectorAll('[data-dpick]').length, 2);
  assert.equal(asks.length, 1, 'reopened with no new call');
});

test('pure parts: cleaning, "others?" merge, the pick\'s words, the trips row', () => {
  const ideas = cleanIdeas(IDEAS);
  assert.equal(ideas.cards.length, 2);
  assert.equal(cleanIdeas({ ...IDEAS, id: 'x' }), null);
  assert.equal(fromLine(ideas), 'From Seattle?');
  const merged = mergeIdeas(ideas, { ...cleanIdeas({ ...IDEAS, cards: [card('d3', 'paris', 'Paris', 'FR', 'Fare on search')] }), drop: ['Porto'] });
  assert.deepEqual(merged.cards.map((c) => c.name), ['Lisbon', 'Paris']);
  assert.equal(pickText(ideas, ideas.cards[1]), 'somewhere mild and quiet, 5 nights in March, 2 adults. Going to Porto, Portugal. Flying from Seattle. 5 nights, in March 2027, 2 adults.');
  const t = cleanTrip(ideasEntry(ideas, Date.parse('2026-11-16T10:00:00Z')));
  assert.equal(t.ideas.cards.length, 2);
  assert.equal(cleanTrip({ run_id: OLD, title: 'x', ideas: IDEAS }).ideas, undefined, 'a discovery is kept only under its own id');
});

// ---- Live fixes (Kamal, rev 00218, the Discover session) ---------------------------------------------------------
const ASKED = { text: 'Who is going, and how far are you happy to drive from the airport? From Seattle?' };
const SHOWN = { text: 'Three ideas.', actions: [{ type: 'discover', what: 'Ideas', ideas: IDEAS }] };
const HOME_OK = { text: 'Seattle it is.', actions: [{ type: 'discover', what: 'From Seattle', ideas: { id: IDS, from_only: true, from: { key: 'seattle', name: 'Seattle', airport: 'SEA', said: true }, cards: [] } }] };
const idle = () => !document.querySelector('#askPanel .askpending');

test('the 00218 conversation: wish → question → ideas on Home → "yes, from seattle" only confirms the home (no reading, ideas kept)', async () => {
  const { reads, searches, asks } = start([ASKED, SHOWN, HOME_OK]);
  send('one week in Feb somewhere warm, from Seattle, not big cities');
  await until(() => asks.length === 1, 'the question');
  await tick(20);
  send('me and my wife, up to 3 hours');
  await until(() => !ideasBox().hidden, 'the ideas on Home');
  assert.equal(state(), 'empty');
  assert.equal(ideasBox().querySelectorAll('.vtile[data-dpick]').length, 2, 'the tiles are drawn on the first page');
  assert.match(ideasBox().textContent, /From Seattle\?/);
  send('yes, from seattle');
  await until(() => asks.length === 3 && !/From Seattle\?/.test(ideasBox().textContent), 'the home confirmed');
  await tick(30);
  assert.equal(state(), 'empty', 'no reading, no trip check');
  assert.equal(reads.length, 0);
  assert.equal(searches.length, 0);
  assert.equal(ideasBox().querySelectorAll('[data-dpick]').length, 2, 'the ideas stay');
});

test('a trip check that needs where-to while ideas are open offers the ideas (never the sample cities); one tap picks one place', async () => {
  const { reads } = start([SHOWN, { text: 'Reading your trip.', actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: false }] }]);
  send('somewhere mild and quiet, 5 nights in March');
  await until(() => !ideasBox().hidden, 'the ideas');
  send('from Seattle, 5 nights Mar 3 to Mar 8 2027, 2 adults');
  await until(() => reads.length === 1 && document.querySelector('#askLog [data-dpick]'), 'the where-to question');
  const opts = [...document.querySelectorAll('#askLog [data-dpick]')].map((b) => b.textContent.replace(/ →$/, ''));
  assert.deepEqual(opts, ['Lisbon', 'Porto']);
  assert.ok(!document.querySelector('#askLog [data-city="osaka"]'));
  document.querySelector('#askLog [data-dpick="d2"]').click();
  await until(() => reads.length === 2, 'the pick read');
  assert.match(reads[1], /Going to Porto, Portugal\./);
  assert.doesNotMatch(reads[1], /Lisbon/, 'the pick fills exactly one place');
});

test('end to end: pick → the trip check → "ok, search for me" → exactly one search; an idea named in the chat is a pick', async () => {
  const dated = { ...IDEAS, start: '2027-03-03', end: '2027-03-08', month: '2027-03' };
  const { reads, searches } = start([{ text: 'Ideas.', actions: [{ type: 'discover', what: 'Ideas', ideas: dated }] }, { text: 'Planning Lisbon.', actions: [{ type: 'plan', what: 'Planning Lisbon', agreed: 'Lisbon', ready: false, idea: 'Lisbon' }] }, { text: 'Searching.', actions: [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }] }]);
  send('somewhere mild and quiet, Mar 3 to Mar 8');
  await until(() => !ideasBox().hidden, 'the ideas');
  send('Lisbon, let\'s do it');
  await until(() => reads.length === 1 && state() === 'asking', 'the reading of the pick');
  assert.match(reads[0], /Going to Lisbon, Portugal\. Flying from Seattle\. 2027-03-03 to 2027-03-08, 2 adults\.$/);
  assert.equal(searches.length, 0, 'no search before their yes');
  await tick(30);
  send('ok, search for me');
  await until(() => searches.length === 1, 'the search');
  await tick(50);
  assert.equal(searches.length, 1);
  assert.equal(searches[0].destination.value, 'lisbon');
  assert.deepEqual(searches[0].extra_destinations, []);
  assert.ok(!searches[0].unsupported);
});

test('a changed home keeps the ideas with code\'s new lines; what we can\'t plan yet is said for its own reason', () => {
  const ideas = cleanIdeas(IDEAS);
  const moved = homeIdeas(ideas, { id: IDS, from_only: true, from: { key: 'denver', name: 'Denver', said: true }, cards: [{ key: 'lisbon', door: 'about 13 h, 1 stop', flights: 'Fare on search', getting_there: 'Fly to LIS, about 30 min by road' }] });
  assert.deepEqual(moved.from, { key: 'denver', name: 'Denver', said: true });
  assert.equal(moved.cards[0].flights, 'Fare on search');
  assert.equal(moved.cards[0].fare_party, undefined, 'no old fare left behind');
  assert.equal(moved.cards[1].why, ideas.cards[1].why);
  assert.equal(homeIdeas(ideas, { id: OLD, from: { key: 'denver' } }), null);
  const b = (o) => ({ destination: { value: 'lisbon' }, extra_destinations: [], travelers: { adults: 2, children: [] }, dates: { nights: 5 }, ...o });
  assert.deepEqual(unsupportedText(b({ unsupported: 'destinations', extra_destinations: ['Funchal', 'Aruba'] }), places), { text: 'I can plan up to 2 cities in one trip. Which one or two should we plan?', choices: ['Lisbon', 'Funchal', 'Aruba'] });
  assert.equal(unsupportedText(b({ unsupported: 'cities', extra_destinations: ['Porto', 'Paris'] }), places).text, 'I can plan up to 2 cities in one trip. Which one or two should we plan?');
  assert.equal(unsupportedText(b({ unsupported: 'nights' }), places).text, 'Up to 21 nights per trip for now. How many nights should we plan?');
  assert.equal(unsupportedText(b({ unsupported: 'travelers' }), places).text, 'Up to 6 travelers in one trip for now. How many are going?');
  assert.match(unsupportedText(b({ unsupported: 'one_way' }), places).text, /^Round trips only/);
  for (const r of ['destinations', 'cities', 'nights', 'travelers', 'one_way']) assert.doesNotMatch(unsupportedText(b({ unsupported: r }), places).text, /details above|one destination/);
  // The pick's words name one place; one destination picked clears the others read (they made the trip unsearchable).
  const read = parseTrip(pickText(ideas, ideas.cards[0]), places, '2026-11-16');
  assert.equal(read.destination.value, 'lisbon');
  assert.deepEqual(read.extra_destinations, []);
  assert.equal(read.unsupported, null);
  const many = parseTrip('From Seattle to Lisbon, Paris and Osaka, Mar 3 to Mar 8 2027, 2 adults', places, '2026-11-16');
  assert.ok(many.unsupported);
  const one = setBriefField(many, 'destination', 'lisbon', places);
  assert.deepEqual(one.extra_destinations, []);
  assert.equal(one.unsupported, null);
});

// ---- GUARD-1 (Kamal: "don't try to control AI a lot"): the live Funchal conversation, chat only (no tiles) ----
test('GUARD-1: ideas named in the chat → "let\'s do funchal" → "do a new trip for funchal" → "Feb 14 - 21": one place, the dates set, only what is open asked, a search only after the go-ahead', async () => {
  places.cities.funchal = { name: 'Funchal', airport: 'FNC', country: 'PT', aliases: ['funchal'], anchor: 'Zona Velha', anchor_lat: 32.6497, anchor_lng: -16.9086, areas: {} };
  airports.FNC = { city: 'Funchal', country: 'PT', tz: 'Atlantic/Madeira', lat: 32.6979, lng: -16.7745 };
  try {
    const plan = (o) => ({ text: 'Planning Funchal.', actions: [{ type: 'plan', what: 'Planning Funchal', agreed: 'a week in February, 2 adults (me and my wife), from Seattle', ready: false, places: ['funchal'], ...o }] });
    const { reads, searches, asks } = start([
      { text: 'Funchal, Puerto de la Cruz or Playa del Carmen: Madeira is greenest, Tenerife has the most sun, Playa the warmest sea.' },
      plan({}),
      plan({ fresh: true }),
      { text: 'Feb 14 to 21 is set.', actions: [{ type: 'brief', what: 'Feb 14 – 21', ops: [{ field: 'dates', value: { start: '2027-02-14', end: '2027-02-21' } }] }] },
      { text: 'Searching.', actions: [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }] },
    ]);
    send('one week in Feb somewhere warm and green, me and my wife, from Seattle');
    await until(() => asks.length === 1 && idle(), 'the ideas in words');
    assert.equal(state(), 'empty');
    assert.ok(ideasBox().hidden, 'no tiles: the ideas are words in the chat');
    send("let's do funchal");
    await until(() => reads.length === 1 && state() === 'asking', 'the reading of Funchal');
    const log = () => document.getElementById('askLog').textContent;
    assert.doesNotMatch(log(), /up to 2 cities/);
    await tick(30);
    send('do a new trip for funchal');
    await until(() => reads.length === 2 && state() === 'asking', 'a new Funchal trip');
    assert.doesNotMatch(log(), /already being set up|up to 2 cities/);
    await tick(30);
    send('Feb 14 - 21');
    await until(() => asks.length === 4 && idle(), 'the dates');
    await tick(30);
    send('ok, go ahead');
    await until(() => asks.length === 5, 'the go-ahead sent');
    const b = asks[4].brief;
    assert.equal(b.destination.value, 'funchal');
    assert.deepEqual(b.extra_destinations, []);
    assert.ok(!b.unsupported);
    assert.equal(b.dates.start, '2027-02-14');
    assert.equal(b.dates.end, '2027-02-21');
    assert.equal(b.travelers.adults, 2);
    assert.equal(asks[3].brief.destination.value, 'funchal', 'the dates went to the Funchal trip');
    const open = (asks[4].tripCheck || { open: [] }).open.map((q) => q.id);
    for (const id of ['dates', 'destination', 'origin', 'travelers']) assert.ok(!open.includes(id), `${id} is not asked again (${open})`);
    assert.equal(searches.length, 0, 'nothing searched before the go-ahead');
    await tick(50); // the local backend has no sample flights for SEA → FNC, so it says so instead of searching (the end-to-end test above runs the one search)
    await tick(50);
    assert.ok(searches.length <= 1);
    if (searches.length) assert.equal(searches[0].destination.value, 'funchal');
  } finally {
    delete places.cities.funchal;
    delete airports.FNC;
  }
});

test('COMPARE-2 · a × on each idea tile and board column: visible (no hover), its own button, undoable; the last idea has none; 0 calls', async () => {
  const { asks, searches, reads } = start();
  send('somewhere mild and quiet, 5 nights in March');
  await until(() => !ideasBox().hidden, 'the ideas');
  const xs = () => [...ideasBox().querySelectorAll('[data-dclose]')];
  assert.equal(xs().length, 2, 'one × per tile');
  for (const b of xs()) {
    assert.equal(b.localName, 'button');
    assert.notEqual(b.getAttribute('tabindex'), '-1', 'Tab reaches it');
    assert.match(b.getAttribute('aria-label'), /^Close this idea: (Lisbon|Porto)$/);
    assert.ok(!b.hasAttribute('data-dpick'), 'not the pick');
  }
  xs()[0].click();
  assert.deepEqual([...ideasBox().querySelectorAll('[data-dpick]')].map((b) => b.dataset.dpick), ['d2']);
  assert.equal(xs().length, 0, 'the last idea can\'t be closed');
  assert.match(ideasBox().querySelector('.vclosed').textContent, /^Closed Lisbon/);
  assert.equal(document.activeElement, document.getElementById('dsUndo'), 'focus lands on Undo');
  document.getElementById('dsUndo').click();
  assert.deepEqual([...ideasBox().querySelectorAll('.vtile[data-dpick]')].map((b) => b.dataset.dpick), ['d1', 'd2'], 'back in its place');
  assert.equal(document.getElementById('dsUndo'), null);
  // The board: a × on each column too.
  document.getElementById('dsBoard').click();
  assert.equal(ideasBox().querySelectorAll('.vhw [data-dclose]').length, 2);
  ideasBox().querySelector('.vhw [data-dclose="d2"]').click();
  assert.equal(ideasBox().querySelectorAll('.vhw').length, 0, 'one left: the board folds to its tile');
  assert.equal(asks.length, 1, 'closing is free (no chat call)');
  assert.equal(searches.length + reads.length, 0);
  // Visible without hover: the × is never hidden by CSS until hover.
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.vx\{[^}]*color:var\(--ash\)/);
  assert.doesNotMatch(css, /\.vx\{[^}]*(opacity:0|visibility:hidden|display:none)/);
});
