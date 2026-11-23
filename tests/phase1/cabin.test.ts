// Decision #73: the cabin choice on Plans, "on tap" only. Fixtures and stubs only: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { cabinFlights } from '../../lib/cabin.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded, NOW } from './helpers.ts';

const businessBody = () => {
  const b = recorded('ignav-sea-lis.json');
  return { ...b, itineraries: b.itineraries.map((it: any) => ({ ...it, cabin_class: 'business', ignav_id: `${it.ignav_id}-bu`, price: { ...it.price, amount: Math.round(it.price.amount * 3.2) } })) };
};
const roundTrips = (calls: any[]) => calls.filter((c) => c.url === 'https://ignav.com/api/fares/round-trip').map((c) => JSON.parse(c.init.body).cabin_class);

/** A finished live 1-city search (run-1), then the same deps for /api/cabin. */
async function afterSearch(env: Record<string, string> = {}) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const routes = providerRoutes().map((r) => (r.match('https://ignav.com/api/fares/round-trip', {})
    ? { match: r.match, respond: (u: string, init: any) => (JSON.parse(init.body).cabin_class === 'business' ? { body: businessBody() } : r.respond(u, init)) }
    : r));
  const f = fakeFetch(routes);
  let n = 0;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'run-1' };
  const events: SearchEvent[] = [];
  await runSearch(await lisbonBrief(), {}, deps, (e) => events.push(e));
  const result = (events.find((e) => e.type === 'result') as any).result;
  return { deps, calls: f.calls, budget, store, result, mark: f.calls.length };
}

test('#73: a cabin miss makes exactly 1 Ignav call; the flights pass the same checks and carry their stay windows', async () => {
  const { deps, calls, budget, result, mark, store } = await afterSearch();
  const before = (await budget.usage()).calls_today.ignav;
  const r = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, deps);
  assert.equal(r.status, 200);
  assert.deepEqual(roundTrips(calls.slice(mark)), ['business'], 'one Ignav search, in Business');
  assert.equal(calls.slice(mark).length, 1, 'no other provider call (no hotel search)');
  assert.equal((await budget.usage()).calls_today.ignav, before + 1);
  assert.ok(r.body.flights.length > 0 && r.body.flights.length <= 5);
  for (const f of r.body.flights) {
    assert.equal(f.cabin, 'business');
    assert.match(f.id, /^business:/, 'never matches an economy plan flight by id');
    assert.ok(f.stay_window && f.stay_window.key, 'each flight has its stay window');
    assert.ok(Array.isArray(f.failures));
  }
  const cheapestEconomy = Math.min(...result.flights.map((f: any) => f.total));
  assert.ok(Math.min(...r.body.flights.map((f: any) => f.total)) > cheapestEconomy, 'business costs more (fixture ×3.2)');
  // Its windows are ones the search priced hotels for (same schedules), so hotels re-price.
  assert.ok(r.body.flights.some((f: any) => f.stay_window.key in result.stays_by_window));
  const step: any = (await store.getRun('run-1'))!.steps.find((s: any) => s.step === 'cabin_flights');
  assert.deepEqual([step.status, step.calls, step.details.cabin], ['done', 1, 'business']);
});

test('#73: the same cabin again within 3 h is answered from the cache: 0 provider calls', async () => {
  const { deps, calls, budget } = await afterSearch();
  const first = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, deps);
  const mark = calls.length;
  const used = (await budget.usage()).calls_today.ignav;
  const again = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, deps);
  assert.equal(again.status, 200);
  assert.equal(calls.length, mark, 'no call on a hit');
  assert.equal((await budget.usage()).calls_today.ignav, used);
  assert.ok(again.body.cached && again.body.cached.checked_at);
  assert.deepEqual(again.body.flights.map((f: any) => f.id), first.body.flights.map((f: any) => f.id));
});

test('#73: two taps at once share one call', async () => {
  const { deps, calls } = await afterSearch();
  const mark = calls.length;
  const [a, b] = await Promise.all([cabinFlights({ run_id: 'run-1', cabin: 'business' }, deps), cabinFlights({ run_id: 'run-1', cabin: 'business' }, deps)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(roundTrips(calls.slice(mark)).length, 1);
});

test('#73: refused at the Ignav daily cap, with no call', async () => {
  const { deps, calls } = await afterSearch({ ITINERA_IGNAV_CALLS_PER_DAY: '1' }); // the search's live check used the 1
  const mark = calls.length;
  const r = await cabinFlights({ run_id: 'run-1', cabin: 'premium_economy' }, deps);
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, 'provider_cap');
  assert.equal(calls.length, mark);
});

test('#73: refused with the kill switch off, before any read or call', async () => {
  const settings = readSettings({ ITINERA_SEARCH_ENABLED: 'false', IGNAV_API_KEY: 'test-ig', LITEAPI_KEY: 'test-la', TRAVELPAYOUTS_TOKEN: 'test-tp' });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([]);
  const r = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, { settings, budget, store, sources: chooseSources(settings), fetch: f.fn as any, data });
  assert.equal(r.status, 503);
  assert.equal(r.body.reason, 'kill_switch');
  assert.equal(f.calls.length, 0);
});

test('#73: bad input and unknown runs are refused without a call; CABIN-2: a 2-city trip must name its leg', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const store = new MemoryStore();
  const f = fakeFetch([]);
  const deps = { settings, budget, store, sources: chooseSources(settings), fetch: f.fn as any, data };
  assert.equal((await cabinFlights({ run_id: 'run-1', cabin: 'luxury' }, deps)).status, 400);
  assert.equal((await cabinFlights({ run_id: '../x', cabin: 'business' }, deps)).status, 400);
  assert.equal((await cabinFlights({ run_id: 'nope', cabin: 'business' }, deps)).status, 404);
  const multi = { ...(await lisbonBrief()), cities: [{ value: 'lisbon' }, { value: 'porto' }], between: [{ mode: 'flight' }] };
  await store.createRun({ id: 'two', created_at: new Date(NOW).toISOString(), status: 'done', sample: false, steps: [], usd: 0, brief: multi });
  const r = await cabinFlights({ run_id: 'two', cabin: 'business' }, deps);
  assert.deepEqual([r.status, r.body.reason], [400, 'bad_leg']);
  assert.equal((await cabinFlights({ run_id: 'two', cabin: 'business', leg: 'sideways' }, deps)).status, 400);
  assert.equal(f.calls.length, 0);
});

test('#73 live fix: a tap while the run is still finishing (AI layout) waits for it instead of saying "no such trip"', async () => {
  const { deps } = await afterSearch();
  const realGet = deps.store.getRun.bind(deps.store);
  let reads = 0;
  // The first two reads see the run still running, as live when the tap beat the layout.
  (deps.store as any).getRun = async (id: string) => { const r = await realGet(id); reads++; return r && reads <= 2 ? { ...r, status: 'running' } : r; };
  const r = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, { ...deps, waitMs: 5000 });
  assert.equal(r.status, 200);
  assert.equal(reads, 3);
  // A run that never finishes gives up after the wait.
  (deps.store as any).getRun = async (id: string) => ({ ...(await realGet(id)), status: 'running' });
  const gaveUp = await cabinFlights({ run_id: 'run-1', cabin: 'premium_economy' }, { ...deps, waitMs: 800 });
  assert.equal(gaveUp.status, 404);
});
