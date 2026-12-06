// Roadmap "Now" #2: Home's "where from" / "where to" chips are not hard-coded. Where from: the remembered home, then
// recent trips' starting points. Where to: recent trips' places, topped up by the AI's picks for the month (one cached
// call on the server, loaded once per page and kept for the month). The fixed set only when nothing else is there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, homeCityChips, hpLoad } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { TRIPS_KEY, tripEntry, cleanTrip } from '../src/ui/trips.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers } from './helpers.js';

const DATA = { config, places, airports, offers };
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = (n) => `${n}1111111-2222-4333-8444-555555555555`;
const brief = (o = {}) => ({ origin: { value: o.from || null }, destination: { value: o.to || null } });

function start({ trips = [], home = null, picks = null } = {}) {
  installFakeDom(PAGE);
  askReset();
  sessionStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
  if (home) localStorage.setItem('itinera.home', JSON.stringify(home));
  const b = localBackend(DATA, {});
  const asked = [];
  if (picks) { b.sample = false; b.homePicks = async () => { asked.push(1); return picks; }; }
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  return { asked };
}

test('home chips · nothing known: the fixed set', () => {
  start();
  assert.deepEqual(homeCityChips('origin', brief()).map((c) => c.name), ['Seattle', 'Denver', 'Boston']);
  assert.deepEqual(homeCityChips('destination', brief()).map((c) => c.name), ['Lisbon', 'Mexico City', 'Osaka']);
});

test('home chips · where from: the remembered home first, then recent trips\' starting points', () => {
  start({ home: { city: 'chicago', name: 'Chicago' }, trips: [
    { run_id: RUN(1), title: 'Boston → Paris', from: 'boston', to: 'paris' },
    { run_id: RUN(2), title: 'Chicago → Tokyo', from: 'chicago', to: 'tokyo' },
    { run_id: RUN(3), title: 'Portland → Lisbon 4 → Porto 3' }, // an older row: read from its title
  ] });
  assert.deepEqual(homeCityChips('origin', brief()).map((c) => c.key), ['chicago', 'boston']);
  assert.deepEqual(homeCityChips('destination', brief()).map((c) => c.key), ['paris', 'tokyo', 'lisbon']);
  assert.deepEqual(homeCityChips('destination', brief({ from: 'paris' })).map((c) => c.key), ['tokyo', 'lisbon'], 'never the trip\'s other end');
});

test('home chips · where to: recent trips topped up by the AI\'s picks for the month, loaded once', async () => {
  const { asked } = start({ trips: [{ run_id: RUN(1), title: 'Seattle → Porto', from: 'seattle', to: 'porto' }], picks: [{ name: 'Cape Town', country: 'ZA' }, { name: 'Paris', country: 'FR' }, { name: 'Kyoto', country: 'JP' }] });
  await hpLoad();
  await hpLoad();
  assert.equal(asked.length, 1, 'one request per page');
  const chips = homeCityChips('destination', brief());
  assert.deepEqual(chips.map((c) => c.name), ['Porto', 'Cape Town', 'Paris']);
  assert.equal(chips[1].key, null, 'a place the page does not know yet: its chip sends the name as words');
  assert.equal(chips[2].key, 'paris', 'a known place keeps its key');
  assert.deepEqual(JSON.parse(localStorage.getItem('itinera.homePicks')).places.length, 3, 'kept for the month: a reload asks nothing');
});

test('home chips · the AI\'s picks alone replace the fixed set', async () => {
  start({ picks: [{ name: 'Cape Town', country: 'ZA' }] });
  await hpLoad();
  const chips = homeCityChips('destination', brief());
  assert.deepEqual(chips.map((c) => c.name), ['Cape Town'], 'the AI\'s pick; the fixed set stays away');
});

test('home chips · a trip row keeps where it went', () => {
  const e = tripEntry({ runId: RUN(1), brief: { origin: { value: 'seattle' }, destination: { value: 'lisbon' }, travelers: { adults: 1, children: [] }, dates: {} }, result: null, checkedAt: '2026-11-16T10:00:00Z', places, now: 0 });
  assert.equal(e.to, 'lisbon');
  assert.equal(cleanTrip(e).to, 'lisbon');
  assert.equal(cleanTrip({ ...e, to: 'Not A Key!' }).to, undefined);
});
