// The orchestrator end to end, with the network replaced by recorded responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, never } from './helpers.ts';

async function search(settings: any, routes: any[], extra: any = {}) {
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(await lisbonBrief(), { relaxations: extra.relaxations }, {
    settings, budget, store, sources: chooseSources(settings, extra.env || {}), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => 'run-1',
  }, (e) => events.push(e));
  return { events, calls: f.calls, store, budget, result: (events.find((e) => e.type === 'result') as any)?.result };
}

test('Live search: Travelpayouts → Ignav live check → LiteAPI per stay window → plans; 5 capped calls; trace saved', async () => {
  const { events, calls, store, budget, result } = await search(liveSettings(), providerRoutes(), { env: { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' } });
  assert.deepEqual(calls.map((c) => new URL(c.url).host), ['api.travelpayouts.com', 'ignav.com', 'api.liteapi.travel', 'api.liteapi.travel', 'api.liteapi.travel']);
  assert.deepEqual((await budget.usage()).calls_today, { travelpayouts: 1, ignav: 1, liteapi: 3 }); // hotels, hotel types, rates
  assert.equal((events.find((e) => e.type === 'result') as any).sample, false);
  // UA: $765 × 2 + $280 estimated bags; Hotel Chiado Test non-refundable: $1,150 + $48 city tax, Oct 5 – 11.
  assert.deepEqual(result.plans.map((p: any) => [p.label, p.flight.source, p.stay.name, p.total]), [
    ['Lowest price', 'Ignav', 'Hotel Chiado Test', 3008],
    ['Fastest', 'Ignav', 'Hotel Chiado Test', 3090],
    ['Free cancellation', 'Ignav', 'Rossio Aparthotel', 3060], // decision #65
  ]);
  assert.deepEqual([result.plans[0].stay.check_in_date, result.plans[0].stay.nights], ['2027-10-05', 6]);
  const drops = Object.fromEntries(result.dropped.map((d: any) => [d.check, d.count]));
  assert.equal(drops.F3_unknown, 1, 'the unconfirmed cached fare (Delta) is dropped');
  assert.equal(drops.S4, 1, 'STAY-1: only the stated shared bathroom goes');
  // AC33 on real-shaped data: the Apart-hotel has no bathroom data and passes as assumed private.
  const good = result.stays_by_window['2027-10-05>2027-10-11'];
  const apart = good.find((s: any) => s.id === 'la-lp6-low');
  assert.deepEqual([apart.type, apart.room.bathroom, apart.bathroom_assumed], ['Apart-hotel', 'missing', true]);
  assert.deepEqual(['la-lp4-low', 'la-lp5-low', 'la-lp7-low'].map((id) => good.find((s: any) => s.id === id)?.rating_tier).filter((x) => x !== undefined), [0, 0, 0], 'hostel, guesthouse, unknown type listed, ranked low (STAY-1)');
  assert.equal(result.bathroom_assumed, 1);
  assert.ok(Object.keys(result.stays_by_window).includes('2027-10-05>2027-10-11'));
  assert.doesNotThrow(() => JSON.stringify(result));
  const run = await store.getRun('run-1');
  assert.equal(run!.status, 'done');
  assert.deepEqual(run!.steps.map((s) => s.step), ['prefs', 'flights', 'live_check', 'stays', 'plans']); // Loop 10 (R68): prefs first
  assert.match(run!.steps.find((s) => s.step === 'live_check')!.note!, /2 of 3 fares confirmed live; 1 prices changed/);
});

test('Kill switch off: the same search runs on sample data with zero network calls', async () => {
  const s = readSettings({ ANTHROPIC_API_KEY: 'k', TRAVELPAYOUTS_TOKEN: 'k', IGNAV_API_KEY: 'k', LITEAPI_KEY: 'k' });
  const { events, calls, result } = await search(s, [never]);
  assert.equal(calls.length, 0);
  assert.equal((events.find((e) => e.type === 'result') as any).sample, true);
  // Sample data, no "walkable" preference here: United $1,766 + Miradouro Suites $618 (6 nights).
  assert.deepEqual([result.plans[0].flight.id, result.plans[0].stay.id, result.plans[0].total], ['lis-ua', 'lis-miradouro', 2384]);
});

test('Daily search cap reached: the search is refused before any work, with a plain message', async () => {
  const { events, calls, store } = await search(liveSettings({ ITINERA_SEARCHES_PER_DAY: '0' }), [never]);
  assert.deepEqual(events, [{ type: 'blocked', reason: 'daily_search_cap', message: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." }]);
  assert.equal(calls.length, 0);
  assert.equal(await store.getRun('run-1'), null);
});

test('Ignav cap reached: the live check is skipped (paused), cached fares stay unconfirmed, nothing else breaks (AC24)', async () => {
  const { events, calls, result } = await search(liveSettings({ ITINERA_IGNAV_CALLS_PER_DAY: '0' }), providerRoutes(), { env: { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' } });
  assert.ok(!calls.some((c) => c.url.includes('ignav.com')));
  const live = events.filter((e) => e.type === 'step' && e.step === 'live_check').pop() as any;
  assert.deepEqual([live.status, live.note], ['failed', 'Ignav paused (provider_cap). Using saved prices.']);
  assert.equal(result.plans.length, 0);
  assert.equal(result.blocking.check, 'F3_unknown');
});

test('A failed flight source ends the run with an error (no partial plans); a hung provider hits the run timeout', async () => {
  const down = providerRoutes().map((r) => (r.match('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?x', {}) ? { ...r, respond: () => ({ status: 500, body: {} }) } : r));
  const a = await search(liveSettings(), down);
  assert.deepEqual(a.events.at(-1), { type: 'error', run_id: 'run-1', message: "Aviasales didn't respond." });
  assert.equal((await a.store.getRun('run-1'))!.status, 'failed');

  const hang = [{ match: () => true, respond: () => new Promise(() => {}) }];
  const b = await search(liveSettings({ ITINERA_RUN_TIMEOUT_MS: '50', ITINERA_PROVIDER_TIMEOUT_MS: '10000' }), hang);
  assert.match((b.events.at(-1) as any).message, /took longer than/);
});

test('Relaxations are applied by id only: "s1_45" widens the stay distance; an unknown id changes nothing', async () => {
  const s = readSettings({});
  const a = await search(s, [never], { relaxations: ['s1_45'] });
  const b = await search(s, [never], { relaxations: ['s1_999', '__proto__'] });
  const drops = (r: any) => Object.fromEntries(r.dropped.map((d: any) => [d.check, d.count]));
  assert.equal(drops(a.result).S1, undefined, 'Parque Riverside (35 min) now passes S1');
  assert.equal(drops(b.result).S1, 1);
});
