// Roadmap #1, same search, no new spend (lib/result-cache.ts, docs/build-notes/cache.md):
// the same live brief within 3 h is answered from its saved result with no provider
// call and no search counted; any change, 3 h, or fresh: true searches again.
// No network: recorded responses (tests/recorded) and the Ignav one-way stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readTrip } from '../../lib/trip.ts';
import { briefKey, normalizeBrief } from '../../lib/result-cache.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const H = 3600_000;
const DAY = `searches_${new Date(NOW).toISOString().slice(0, 10)}`;

/** One live setup (shared store and clock) to run several searches through. */
function harness(env: Record<string, string> = {}, routes: any[] = providerRoutes()) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes);
  let t = NOW;
  let n = 0;
  const run = async (brief: any, opts: any = {}) => {
    const events: any[] = [];
    const before = f.calls.length;
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(brief, opts, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => t, newId: () => id }, (e) => events.push(e));
    const result = events.find((e) => e.type === 'result');
    return { id, events, result, calls: f.calls.slice(before), run: await store.getRun(id) };
  };
  return { run, store, budget, advance: (ms: number) => { t += ms; } };
}

const providers = (calls: any[]) => calls.filter((c) => /ignav|liteapi|travelpayouts|anthropic/.test(c.url)).length;

test('Cache (a): the same brief twice within 3 h makes 0 provider calls, logs cache: hit and shows the saved result', async () => {
  const h = harness({ ITINERA_AI_LAYOUT: 'true' }); // the Claude layout call happens on a miss only
  const brief = await lisbonBrief();
  const first = await h.run(brief);
  assert.ok(providers(first.calls) > 0);
  assert.ok(first.calls.some((c) => c.url.includes('anthropic')), 'the first search composes the layout');
  assert.equal(first.run!.cache, 'miss');
  assert.ok(first.result.result.plans.length);
  h.advance(2 * H);
  const searches = await h.store.getCounter(DAY);
  const again = await h.run(brief);
  assert.equal(providers(again.calls), 0);
  assert.equal(again.calls.length, 0);
  assert.equal(again.run!.cache, 'hit');
  assert.equal(again.run!.cache_of, first.id);
  assert.equal(again.run!.status, 'done');
  assert.deepEqual(again.run!.cost!.calls, { travelpayouts: 0, ignav: 0, liteapi: 0, anthropic: 0 });
  // The page gets the saved plans, the run that searched (its share link) and when prices were checked.
  assert.equal(again.result.run_id, first.id);
  assert.deepEqual(again.result.result.plans.map((p: any) => [p.key, p.total]), first.result.result.plans.map((p: any) => [p.key, p.total]));
  assert.equal(again.result.cached.checked_at, new Date(NOW).toISOString());
  assert.equal((await readTrip(h.store, again.result.run_id)).status, 200);
  // A hit doesn't use the daily search cap.
  assert.equal(await h.store.getCounter(DAY), searches);
});

test('Cache: a rewording that reads the same is the same search; the free text is not in the key', async () => {
  const brief = await lisbonBrief();
  const parts = { configVersion: data.config.version, relaxations: [], sources: 'live' };
  assert.equal(briefKey({ ...brief, text: 'Seattle to Lisbon Oct 4-11 for two', today: '2026-11-17', reader: { source: 'claude' } }, parts), briefKey(brief, parts));
  assert.equal(normalizeBrief(brief).text, undefined);
  const h = harness();
  await h.run(brief);
  const again = await h.run({ ...brief, text: 'Two of us, Seattle → Lisbon, Oct 4 to 11' });
  assert.equal(again.run!.cache, 'hit');
});

test('Cache (b): any change to dates, party, cabin, a toggle, prefs, config version, relaxations or sources is a miss', async () => {
  const brief = await lisbonBrief();
  const parts = { configVersion: data.config.version, relaxations: [] as string[], sources: 'live|ignav' };
  const base = briefKey(brief, parts);
  const changed = [
    { ...brief, dates: { ...brief.dates, start: '2027-10-05', nights: 6 } },
    { ...brief, travelers: { ...brief.travelers, adults: 3 } },
    { ...brief, travelers: { ...brief.travelers, children: [{ age: 7 }] } },
    { ...brief, cabin: { value: 'premium_economy', mark: 'set' } },
    { ...brief, toggles: { ...brief.toggles, nonstop_only: { on: true, mark: 'set' } } },
    { ...brief, budget: { amount: 4000, mark: 'set' } },
    { ...brief, prefs: { max_layover_min: 120 } },
    { ...brief, destination: { value: 'porto', mark: 'read', ambiguous: null } },
  ];
  for (const b of changed) assert.notEqual(briefKey(b, parts), base);
  assert.notEqual(briefKey(brief, { ...parts, configVersion: 'other' }), base);
  assert.notEqual(briefKey(brief, { ...parts, relaxations: ['nonstop_off'] }), base);
  assert.notEqual(briefKey(brief, { ...parts, sources: 'sample' }), base);
  assert.notEqual(briefKey(brief, { ...parts, revision: 'itinera-00045' }), base);
  // End to end: a different party searches again.
  const h = harness();
  await h.run(brief);
  const other = await h.run({ ...brief, travelers: { ...brief.travelers, adults: 3 } });
  assert.equal(other.run!.cache, 'miss');
  assert.ok(providers(other.calls) > 0);
});

test('Cache: at 3 h or later the saved result is not used (and a new search replaces it)', async () => {
  const h = harness();
  const brief = await lisbonBrief();
  const first = await h.run(brief);
  h.advance(3 * H);
  const late = await h.run(brief);
  assert.equal(late.run!.cache, 'miss');
  assert.ok(providers(late.calls) > 0);
  assert.equal(late.result.cached, undefined);
  h.advance(H);
  const next = await h.run(brief);
  assert.equal(next.run!.cache_of, late.id);
  assert.notEqual(next.run!.cache_of, first.id);
});

test('Cache (c): fresh: true ("Check prices again") always searches, inside the cap', async () => {
  const h = harness({ ITINERA_SEARCHES_PER_DAY: '2' });
  const brief = await lisbonBrief();
  await h.run(brief);
  const fresh = await h.run(brief, { fresh: true });
  assert.equal(fresh.run!.cache, 'miss');
  assert.equal(fresh.run!.fresh, true);
  assert.ok(providers(fresh.calls) > 0);
  assert.equal(await h.store.getCounter(DAY), 2);
  // At the cap: a fresh search is refused, while the same search is still answered from the saved result.
  const refused = await h.run(brief, { fresh: true });
  assert.equal(refused.events[0].type, 'blocked');
  assert.equal(refused.calls.length, 0);
  const hit = await h.run(brief);
  assert.equal(hit.run!.cache, 'hit');
  assert.equal(hit.run!.cache_of, fresh.id);
});

test('Cache: sample data, the switch at 0 and a run with a failed part are never kept', async () => {
  // Sample: no cache key at all.
  const s = readSettings({});
  const store = new MemoryStore();
  const { budget } = budgetFor(s, store);
  const brief = await lisbonBrief();
  for (const id of ['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b']) {
    await runSearch(brief, {}, { settings: s, budget, store, sources: chooseSources(s, {}), fetch: (() => { throw new Error('no'); }) as any, data, now: () => NOW, newId: () => id }, () => {});
    assert.equal((await store.getRun(id))!.cache, undefined);
  }
  assert.equal([...store.briefCache.values()].filter((e: any) => !e.picks).length, 0);
  // ITINERA_RESULT_CACHE_MIN=0: off.
  const off = harness({ ITINERA_RESULT_CACHE_MIN: '0' });
  await off.run(brief);
  assert.ok(providers((await off.run(brief)).calls) > 0);
  // The live check failed (saved prices used): shown, but not kept for reuse.
  const failing = providerRoutes().map((r) => (r.match('https://ignav.com/api/fares/round-trip', {}) ? { ...r, respond: () => ({ status: 500, body: {} }) } : r));
  const h = harness({}, failing);
  const first = await h.run(brief);
  assert.ok(first.result, 'the search still shows plans');
  assert.equal([...h.store.briefCache.values()].filter((e: any) => !e.picks).length, 0);
  assert.equal((await h.run(brief)).run!.cache, 'miss');
});

// ---- The 2-city path -------------------------------------------------------------------

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const multiRoutes = () => [
  { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
  } },
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];

test('Cache: a 2-city trip is answered from its saved result too, with 0 Ignav / LiteAPI calls and no search counted', async () => {
  const h = harness({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true' }, multiRoutes());
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const first = await h.run(brief);
  assert.equal(first.result.result.multi, true);
  assert.equal(first.run!.cache, 'miss');
  assert.ok(providers(first.calls) >= 3);
  const usage = (await h.budget.usage()).calls_today;
  h.advance(H);
  const again = await h.run(brief);
  assert.equal(again.calls.length, 0);
  assert.equal(again.run!.cache, 'hit');
  assert.equal(again.result.result.multi, true);
  assert.deepEqual(again.result.result.plans.map((p: any) => p.total), first.result.result.plans.map((p: any) => p.total));
  assert.deepEqual((await h.budget.usage()).calls_today, usage);
  assert.equal(await h.store.getCounter(DAY), 1);
  // A different split of nights is a different trip.
  const other = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [3, 4], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  assert.equal((await h.run(other)).run!.cache, 'miss');
});
