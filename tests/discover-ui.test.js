// DISCOVER-1 (docs/specs/discover.md): the ideas on the first page, drawn in tests/fake-dom.js with the local
// backend (sample data, no network) and a scripted chat. AC7: a pick fills the brief and stops at the usual
// yes (no search). AC8: the discovery is one row in Your trips and reopens with the same cards, no new call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { cleanIdeas, mergeIdeas, pickText, ideasEntry, fromLine } from '../src/ui/discover.js';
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

function start() {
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
  b.ask = async (body) => { asks.push(body); return { ok: true, body: { parts: [{ text: 'Lisbon is livelier, Porto calmer. From Seattle?', source: 'general' }], cites: [], actions: [{ type: 'discover', what: 'Ideas for your trip', ideas: IDEAS }], proposal: null, tools: ['discover'] } }; };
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

test('the first page: the quiet line, then the ideas as tiles and side by side; home assumed and asked', async () => {
  const { asks } = start();
  assert.equal(document.getElementById('opIdeasHint').hidden, false, '"Not sure where? Describe it." under the box');
  document.getElementById('dsHint').click();
  assert.match(document.getElementById('askIn').getAttribute('placeholder'), /Somewhere warm/);
  send('somewhere mild and quiet, 5 nights in March');
  await until(() => !ideasBox().hidden, 'the ideas');
  assert.deepEqual(asks[0].view.home, { city: 'seattle', name: 'Seattle' }, 'the last trip\'s home goes with the message');
  assert.equal(ideasBox().querySelectorAll('[data-dpick]').length, 2);
  assert.match(ideasBox().textContent, /From Seattle\?/);
  assert.equal(document.getElementById('opIdeasHint').hidden, true);
  document.getElementById('dsBoard').click();
  const rows = [...ideasBox().querySelectorAll('.vrl')].map((x) => x.textContent).filter(Boolean);
  assert.deepEqual(rows, ['Place', 'Why it fits', 'Best time', 'Getting there', 'Door to door', 'Flights', 'Stay']);
  assert.match(ideasBox().textContent, /about \$1,180 for 2, cached/);
  assert.match(ideasBox().textContent, /Fare on search/);
  // The next message carries the ideas shown (names only), so "others?" knows them.
  send('others?');
  await until(() => asks.length === 2, 'the second message');
  assert.deepEqual(asks[1].view.ideas, { id: IDS, names: ['Lisbon', 'Porto'] });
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
