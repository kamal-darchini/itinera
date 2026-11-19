// LiteAPI against trimmed REAL sandbox responses (Lisbon, Feb 2027), and the
// "0 stays, no explanation" failure from Kamal's live run (2026-11-18).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { stayFailures } from '../../src/curation/checks.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded, providerRoutes, lisbonBrief } from './helpers.ts';

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
const types = { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) };
const rates = { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) };
const hotels = (body: any) => ({ match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body }) });
const city = { match: (u: string) => u.includes('/data/hotels?countryCode='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) };

async function run(routes: any[]) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch(routes);
  const stats: any[] = [];
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const stays = await liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 }, onStats: (s) => stats.push(s) });
  return { stays, stats, calls: f.calls, brief };
}

test('Real LiteAPI responses map to stays with real prices, fees, reviews and type names; counts are reported', async () => {
  const { stays, stats, calls, brief } = await run([hotels(recorded('real-liteapi-hotels.json')), types, rates]);
  assert.ok(stays.length >= 3, `got ${stays.length}`);
  const corpo = stays.find((s: any) => s.name.startsWith('Corpo Santo'));
  assert.deepEqual([corpo.type, corpo.review.score, corpo.review.count, corpo.currency], ['Hotel', 9.8, 2645, 'USD']);
  assert.match(JSON.parse(calls.at(-1)!.init.body).checkin, /^2027-02-25$/);
  assert.equal(stats.length, 1);
  assert.deepEqual([stats[0].query, stats[0].hotels, stats[0].with_coords, stats[0].rate_hotels, stats[0].check_in], ['radius', 3, 3, 3, '2027-02-25']);
  assert.ok(stats[0].rate_entries >= 9 && stats[0].stays === stays.length);
  // And they pass the checks: Corpo Santo (6 min walk, 9.8 from 2,645) with the hotel bathroom default (AC33).
  const n = normalizeStay(corpo, brief, WIN);
  assert.deepEqual(stayFailures(n, { config: data.config, brief, now: NOW, suspended: new Set() }), []);
  assert.equal((n as any).bathroom_assumed, true);
});

test('Radius query returns no hotels → fallback to the city query (countryCode + cityName), nearest hotels kept; reported as query=city', async () => {
  const { stays, stats, calls } = await run([hotels({ data: [] }), city, types, rates]);
  assert.ok(stays.length >= 3);
  assert.match(calls[1].url, /countryCode=PT&cityName=Lisbon/);
  assert.deepEqual([stats[0].query, stats[0].with_coords], ['city', 3]);
});

test('Hotels without coordinates are not silently dropped: the stats say how many came back and how many were usable', async () => {
  const noCoords = { data: recorded('real-liteapi-hotels.json').data.map((h: any) => ({ ...h, latitude: undefined, longitude: undefined })) };
  const { stays, stats } = await run([hotels(noCoords), { ...city, respond: () => ({ body: noCoords }) }]);
  assert.equal(stays.length, 0);
  assert.deepEqual([stats[0].hotels, stats[0].with_coords, stats[0].stays], [6, 0, 0]);
});

test('A live run with 0 stays explains itself: trace note with dates and counts, details saved, page told', async () => {
  const settings = liveSettings({ ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  const { budget, store } = budgetFor(settings);
  const empty = { data: [] };
  const routes = providerRoutes().map((r) => (r.match('https://api.liteapi.travel/v3.0/data/hotels?latitude=1', {}) ? { ...r, respond: () => ({ body: empty }) } : r));
  routes.unshift({ match: (u: string) => u.includes('/data/hotels?countryCode='), respond: () => ({ body: empty }) });
  const events: any[] = [];
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch(routes).fn as any, data, now: () => NOW, newId: () => 'r0' }, (e) => events.push(e));
  const step = (await store.getRun('r0'))!.steps.find((s) => s.step === 'stays')!;
  assert.equal(step.note, '2027-10-05→2027-10-11: 0 hotels, 0 rates, 0 stays');
  assert.deepEqual((step.details as any).windows, ['2027-10-05>2027-10-11']);
  assert.equal((step.details as any).counts[0].query, 'city');
  assert.ok(events.some((e) => e.type === 'step' && e.step === 'stays' && /LiteAPI returned no stays/.test(e.note || '')));
});
