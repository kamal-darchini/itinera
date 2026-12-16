// Roadmap #14, re-search only what changed (lib/part-cache.ts): an edited trip re-runs only the provider calls whose
// own inputs changed (each call's key is the brief fields it read + its leg or stay window); the rest reuse a recent
// answer. No table of edit types: the tests edit the brief and count the provider calls.
// No network: recorded responses and the Ignav one-way stub. No Claude call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { partCacheFor, traced } from '../../lib/part-cache.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { validateBrief } from '../../lib/validate.ts';
import { resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetHotelTypeCache } from '../../lib/providers/liteapi.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const MIN = 60_000;
const RT = 'https://ignav.com/api/fares/round-trip';
const OW = 'https://ignav.com/api/fares/one-way';
const BL = 'https://ignav.com/api/fares/booking-links';
const RATES = 'https://api.liteapi.travel/v3.0/hotels/rates';
const BOOK = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
beforeEach(() => { resetStoriesForTests(); resetHotelTypeCache(); });

/** One live setup (one store, one clock) to run a trip and its edits through. */
function harness(env: Record<string, string>, routes: () => any[]) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes());
  let t = NOW;
  let n = 0;
  const run = async (brief: any, opts: any = {}) => {
    resetHotelTypeCache();
    const events: any[] = [];
    const before = f.calls.length;
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    const log = console.log;
    console.log = () => {};
    try {
      await runSearch(structuredClone(brief), opts, { settings, budget, store, sources: chooseSources(settings, { ...BOOK, ...env } as any), fetch: f.fn as any, data, now: () => t, newId: () => id }, (e) => events.push(e));
    } finally { console.log = log; }
    const calls = f.calls.slice(before).map((c: any) => ({ url: c.url, body: c.init && c.init.body ? JSON.parse(String(c.init.body)) : null }));
    return { id, events, calls, result: events.find((e) => e.type === 'result'), run: await store.getRun(id) };
  };
  return { run, store, advance: (ms: number) => { t += ms; } };
}
const count = (calls: any[], url: string) => calls.filter((c) => c.url === url).length;
const liteapi = (calls: any[]) => calls.filter((c) => c.url.includes('liteapi')).length;

// ---- 2 cities: Lisbon 4 nights, Porto 3, flying between (the Ignav one-way stub, LiteAPI recorded) ---------------
const TWO_TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const TWO_ENV = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true' };
const two = (nights = [4, 3]) => validateBrief(setBriefField(setBriefField(parseTrip(TWO_TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', nights, data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
const STUB = recorded('ignav-one-way-stub.json');
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((s: number, h: any) => s + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((s: number, h: any) => s + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}
const twoRoutes = () => [
  { match: (u: string) => u === OW, respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
  } },
  { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u === RATES, respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ...providerRoutes(),
];
const legs = (calls: any[]) => calls.filter((c) => c.url === OW).map((c) => `${c.body.origin}>${c.body.destination} ${c.body.departure_date}`).sort();
const windows = (calls: any[]) => calls.filter((c) => c.url === RATES).map((c) => `${c.body.checkin}>${c.body.checkout}`).sort();

test('Parts: a date edit (a night moved from Lisbon to Porto) re-runs only the flight between and Lisbon\'s hotels; the rest is reused', async () => {
  const h = harness(TWO_ENV, twoRoutes);
  const first = await h.run(two());
  assert.ok(first.result, 'the trip is searched');
  assert.equal(count(first.calls, OW), 3, 'out, between and home');
  const firstWindows = windows(first.calls);
  assert.equal(new Set(firstWindows).size, 2, 'a hotel window per city');
  h.advance(20 * MIN);
  const edited = await h.run(two([3, 4]));
  assert.ok(edited.result, 'the edited trip has a result');
  // Only the flight between moved (Mar 7 → Mar 6), and Lisbon's window with it (its check-out). The flight out, the
  // flight home and Porto's window (from the recorded flight's landing day, as before) read nothing that changed.
  assert.deepEqual(legs(first.calls), ['LIS>OPO 2027-03-07', 'OPO>SEA 2027-03-10', 'SEA>LIS 2027-03-03']);
  assert.deepEqual(legs(edited.calls), ['LIS>OPO 2027-03-06'], 'one flight searched again');
  assert.deepEqual(firstWindows, ['2027-03-04>2027-03-07', '2027-03-07>2027-03-10']);
  assert.deepEqual([...new Set(windows(edited.calls))], ['2027-03-04>2027-03-06'], 'one hotel window searched again: Lisbon\'s');
  // The run says what was reused, and its prices are as old as the oldest reused part (never "just now").
  const parts: any = edited.run!.steps.find((s: any) => s.step === 'parts');
  assert.ok(parts, 'a parts step');
  assert.deepEqual([parts.details.reused.length, parts.details.ran], [3, 2], 'the flights out and home and Porto reused; the flight between and Lisbon searched');
  assert.ok(parts.details.reused.every((u: any) => u.age_min === 20));
  assert.equal(edited.result.prices_at, new Date(NOW).toISOString());
  assert.equal(first.result.prices_at, undefined, 'a full search: checked now');
  const flightLegs = edited.run!.steps.filter((s: any) => s.step === 'flight_leg');
  assert.deepEqual(flightLegs.map((s: any) => s.calls).sort(), [0, 0, 1], 'reused legs log 0 calls');
});

test('Parts: an edit nothing searched reads (the budget) reuses every flight and hotel part', async () => {
  const h = harness(TWO_ENV, twoRoutes);
  const base = two();
  await h.run(base);
  h.advance(5 * MIN);
  const again = await h.run({ ...structuredClone(base), budget: { amount: 9000, mark: 'set' } });
  assert.ok(again.result);
  assert.equal(again.run!.cache, 'miss', 'not the same brief: the whole-trip cache can\'t answer it');
  assert.equal(count(again.calls, OW), 0, 'no flight searched again');
  assert.equal(liteapi(again.calls), 0, 'no hotel searched again');
  assert.deepEqual((again.run!.steps.find((s: any) => s.step === 'parts') as any).details.ran, 0);
});

test('Parts: 1 city, a stay preference reuses the flights (the fare check still runs); travelers re-run both; fresh and the cache time re-run all', async () => {
  const env = { ITINERA_FLIGHT_SOURCE: 'ignav' };
  const h = harness(env, providerRoutes);
  const base = await lisbonBrief();
  const first = await h.run(base);
  assert.equal(count(first.calls, RT), 1);
  assert.ok(liteapi(first.calls) > 0);
  const checks = count(first.calls, BL);
  // A stay preference: the flight call never read it, so only the hotels are searched again.
  h.advance(10 * MIN);
  const style = structuredClone(base);
  style.toggles = { ...(style.toggles || {}), stay_style: { on: true, kind: 'resort', strength: 'soft', mark: 'set' } };
  const s = await h.run(style);
  assert.equal(count(s.calls, RT), 0, 'flights reused');
  assert.ok(liteapi(s.calls) > 0, 'hotels searched again');
  assert.equal(count(s.calls, BL), checks, 'B5: the leading fares are checked by id again, reuse or not');
  assert.equal((s.run!.steps.find((x: any) => x.step === 'flights') as any).calls, 0);
  // One more traveler: both the fare and the rooms change.
  h.advance(10 * MIN);
  const party = structuredClone(base);
  party.travelers = { ...party.travelers, adults: party.travelers.adults + 1 };
  const p = await h.run(party);
  assert.equal(count(p.calls, RT), 1);
  assert.ok(liteapi(p.calls) > 0);
  assert.equal(p.result.prices_at, undefined);
  // "Check prices again" reuses nothing.
  h.advance(10 * MIN);
  const fresh = await h.run(style, { fresh: true });
  assert.equal(count(fresh.calls, RT), 1);
  assert.ok(liteapi(fresh.calls) > 0);
  // Past the cache time (ITINERA_RESULT_CACHE_MIN, 180 min), nothing is reused.
  h.advance(181 * MIN);
  const late = { ...structuredClone(base), budget: { amount: 7777, mark: 'set' } };
  const l = await h.run(late);
  assert.equal(count(l.calls, RT), 1);
  assert.ok(liteapi(l.calls) > 0);
});

test('Parts: a call that reported trouble, or sample data, is never kept; ITINERA_PART_CACHE_MIN=0 turns reuse off', async () => {
  const store = new MemoryStore();
  let calls = 0;
  const flights: any = { name: 'Stub', sample: false, async search(b: any, _c: any, o: any) { calls++; if (b.dates.start === 'x') o?.onTrouble?.({ kind: 'timeout', where: 'retry', message: 'slow' }); return [{ id: b.origin.value }]; } };
  const sources: any = { flights, stays: { name: 'S', sample: false, async search() { return []; } }, liveCheck: null, sample: false };
  const brief = { origin: { value: 'seattle' }, dates: { start: 'x' } };
  for (let i = 0; i < 2; i++) await partCacheFor(sources, { store, ttlMs: 60 * MIN, at: NOW }).sources.flights.search(brief, {} as any, { onTrouble: () => {} });
  assert.equal(calls, 2, 'trouble: searched again');
  const ok = { origin: { value: 'seattle' }, dates: { start: 'y' } };
  for (let i = 0; i < 2; i++) await partCacheFor(sources, { store, ttlMs: 60 * MIN, at: NOW }).sources.flights.search(ok, {} as any);
  assert.equal(calls, 3, 'kept, then reused');
  for (let i = 0; i < 2; i++) await partCacheFor({ ...sources, sample: true }, { store, ttlMs: 60 * MIN, at: NOW }).sources.flights.search({ ...ok, dates: { start: 'z' } }, {} as any);
  assert.equal(calls, 5, 'sample data: never kept');
  for (let i = 0; i < 2; i++) await partCacheFor(sources, { store, ttlMs: 0, at: NOW }).sources.flights.search({ ...ok, dates: { start: 'w' } }, {} as any);
  assert.equal(calls, 7, 'cache time 0: off');
  // The key is what the call read: a field it never read (the words, the budget) doesn't change it.
  await partCacheFor(sources, { store, ttlMs: 60 * MIN, at: NOW }).sources.flights.search({ ...ok, text: 'reworded', budget: { amount: 1 } }, {} as any);
  assert.equal(calls, 7, 'unread fields: reused');
  await partCacheFor(sources, { store, ttlMs: 60 * MIN, at: NOW }).sources.flights.search({ ...ok, origin: { value: 'boston' } }, {} as any);
  assert.equal(calls, 8, 'a read field changed: searched');
});

test('Parts: the tracer records the fields read (nested, arrays, key lists), never the traveler\'s words', () => {
  const trace = new Map<string, string>();
  const live = { on: true };
  const b: any = traced({ text: 'hi', origin: { value: 'sea' }, travelers: { adults: 2, children: [7] }, prefs: { a: 1 } }, trace, live);
  void b.text; void b.origin.value; void b.travelers.children.length; void b.travelers.children[0]; void Object.keys(b.prefs);
  assert.deepEqual([...trace.keys()].sort(), ['["origin","value"]', '["origin"]', '["prefs","#keys"]', '["prefs"]', '["travelers","children","0"]', '["travelers","children","length"]', '["travelers","children"]', '["travelers"]'].sort());
  live.on = false;
  void b.prefs.a;
  assert.equal(trace.has('["prefs","a"]'), false, 'nothing recorded once the call is over');
});
