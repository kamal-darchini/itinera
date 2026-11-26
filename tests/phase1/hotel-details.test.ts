// Decision #78: a hotel's check-in/check-out times and bed types from LiteAPI /data/hotel,
// on demand only. Fixtures and stubs only: no paid calls, no real key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { hotelDetails, hotelCacheId, HOTEL_DETAILS_TTL_MS } from '../../lib/hotel-details.ts';
import { mapHotelDetails, clock24, roomBeds, liteapiHotelUrl } from '../../lib/providers/liteapi.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded, NOW } from './helpers.ts';

const DETAIL = 'https://api.liteapi.travel/v3.0/data/hotel?';
const detailCalls = (calls: any[]) => calls.filter((c) => c.url.startsWith(DETAIL));

/** A finished live 1-city search (run-1), then the same deps for /api/hotel. */
async function afterSearch(env: Record<string, string> = {}, detail: (u: string) => any = () => ({ body: recorded('liteapi-data-hotel-lp1.json') })) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([{ match: (u: string) => u.startsWith(DETAIL), respond: detail }, ...providerRoutes()]);
  let t = 0;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (t++), newId: () => 'run-1', waitMs: 0 };
  const events: SearchEvent[] = [];
  await runSearch(await lisbonBrief(), {}, deps, (e) => events.push(e));
  const result = (events.find((e) => e.type === 'result') as any).result;
  return { deps, calls: f.calls, budget, store, result, mark: f.calls.length };
}

test('#78: the search itself makes no /data/hotel call', async () => {
  const { calls, result } = await afterSearch();
  assert.equal(detailCalls(calls).length, 0);
  assert.ok(result.stays.some((s: any) => s.hotel_id === 'lp1' && s.source === 'LiteAPI'), 'lp1 is one of the run\'s stays');
});

test('#78: a miss makes exactly 1 LiteAPI call, counted against the LiteAPI cap, and returns only the fields we show', async () => {
  const { deps, calls, budget, mark, store } = await afterSearch();
  const before = (await budget.usage()).calls_today.liteapi;
  const r = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(r.status, 200);
  const sent = calls.slice(mark);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, liteapiHotelUrl('lp1'));
  assert.equal(sent[0].init.headers['X-API-Key'], 'test-la', 'the key goes in the header only');
  assert.doesNotMatch(sent[0].url, /test-la/);
  assert.equal((await budget.usage()).calls_today.liteapi, before + 1);
  assert.deepEqual(Object.keys(r.body).sort(), ['bed_types', 'check_in', 'check_out', 'checked_at', 'hotel_id', 'images_sent', 'rooms', 'v']); // HOTEL-2: v, the answer's shape; COUNT-1: how many photos LiteAPI sent
  assert.equal(r.body.check_in, '15:00');
  assert.equal(r.body.check_out, '12:00');
  assert.doesNotMatch(JSON.stringify(r.body), /test-la|hotelFacilities|instruction/);
  const step: any = (await store.getRun('run-1'))!.steps.find((s: any) => s.step === 'hotel_details');
  assert.deepEqual([step.status, step.calls, step.source], ['done', 1, 'LiteAPI']);
  assert.ok(await store.getResult(hotelCacheId('lp1')), 'cached in run_results as hotel_lp1');
});

test('#78: a cache hit (within 7 days) makes 0 calls; after 7 days it asks again', async () => {
  const { deps, calls, budget } = await afterSearch();
  const first = await hotelDetails('run-1', 'lp1', deps);
  const mark = calls.length;
  const used = (await budget.usage()).calls_today.liteapi;
  const again = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(again.status, 200);
  assert.equal(calls.length, mark, 'no call on a hit');
  assert.equal((await budget.usage()).calls_today.liteapi, used);
  assert.equal(again.body.cached, true);
  assert.equal(again.body.check_in, first.body.check_in);
  const later = await hotelDetails('run-1', 'lp1', { ...deps, now: () => NOW + HOTEL_DETAILS_TTL_MS + 60_000 });
  assert.equal(later.status, 200);
  assert.equal(detailCalls(calls).length, 2, 'stale after 7 days: one new call');
});

test('#78: two requests at once share one call', async () => {
  const { deps, calls, mark } = await afterSearch();
  const [a, b] = await Promise.all([hotelDetails('run-1', 'lp1', deps), hotelDetails('run-1', 'lp1', deps)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(detailCalls(calls.slice(mark)).length, 1);
});

test('#78: refused at the LiteAPI daily cap, with no call', async () => {
  const { deps, calls, mark, budget } = await afterSearch();
  deps.settings.limits.callsPerDay.liteapi = (await budget.usage()).calls_today.liteapi; // the search used them all
  const r = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, 'provider_cap');
  assert.equal(calls.length, mark);
});

test('#78: refused with the kill switch off, before any read or call', async () => {
  const settings = readSettings({ ITINERA_SEARCH_ENABLED: 'false', LITEAPI_KEY: 'test-la', IGNAV_API_KEY: 'test-ig', TRAVELPAYOUTS_TOKEN: 'test-tp' });
  const { budget } = budgetFor(settings);
  const store = new MemoryStore();
  let reads = 0;
  const real = store.getResult.bind(store);
  (store as any).getResult = async (id: string) => { reads++; return real(id); };
  const f = fakeFetch([]);
  const r = await hotelDetails('run-1', 'lp1', { settings, budget, store, sources: chooseSources(settings), fetch: f.fn as any, data });
  assert.equal(r.status, 503);
  assert.equal(r.body.reason, 'kill_switch');
  assert.equal(f.calls.length, 0);
  assert.equal(reads, 0);
});

test('#78: bad ids, unknown runs and hotels not in the run are refused without a call', async () => {
  const { deps, calls, mark } = await afterSearch();
  assert.equal((await hotelDetails('../x', 'lp1', deps)).status, 400);
  assert.equal((await hotelDetails('run-1', 'lp1/../x', deps)).status, 400);
  assert.equal((await hotelDetails('nope', 'lp1', deps)).status, 404);
  assert.equal((await hotelDetails('run-1', 'lp999', deps)).status, 404, 'only a hotel of the run\'s own stays');
  assert.equal(calls.length, mark);
});

test('#78: a LiteAPI failure is a quiet 502 and is not cached', async () => {
  const { deps, store } = await afterSearch({}, () => ({ status: 500, body: { error: 'boom' } }));
  const r = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(r.status, 502);
  assert.equal(r.body.reason, 'provider');
  assert.equal(await store.getResult(hotelCacheId('lp1')), null);
});

test('#78: field mapping from the /data/hotel shape', () => {
  const d = mapHotelDetails('lp1', recorded('liteapi-data-hotel-lp1.json'));
  assert.deepEqual(d, {
    hotel_id: 'lp1', v: 3, images_sent: 0, check_in: '15:00', check_out: '12:00',
    rooms: [
      { name: 'Double Room with Private Bathroom', beds: 'Double bed', size_m2: 18 },
      { name: 'Twin Room', beds: '2 Single beds' },
      { name: 'Superior Room', beds: 'Large bed (King size) or 2 Single beds' },
    ],
    bed_types: ['Double bed', 'Single bed', 'Large bed (King size)'],
  });
  assert.equal(clock24('04:00 PM'), '16:00');
  assert.equal(clock24('12:00 AM'), '00:00');
  assert.equal(clock24('12:30 PM'), '12:30');
  assert.equal(clock24('15:00:00'), '15:00');
  assert.equal(clock24('anytime'), null);
  assert.equal(clock24('25:00'), null);
  assert.equal(roomBeds({ bedTypes: [{ quantity: 2, bedType: 'Large bed (King size)' }], bedRelation: 'AND' }), '2 × Large bed (King size)');
  // The older field name (checkin) still reads.
  assert.equal(mapHotelDetails('x', { data: { checkinCheckoutTimes: { checkin: '14:00' } } }).check_in, '14:00');
});

test('#78: missing fields drop (never "unknown")', () => {
  assert.deepEqual(mapHotelDetails('lp2', { data: {} }), { hotel_id: 'lp2', v: 3, images_sent: 0 });
  assert.deepEqual(mapHotelDetails('lp2', {}), { hotel_id: 'lp2', v: 3, images_sent: 0 });
  assert.deepEqual(mapHotelDetails('lp2', { data: { checkinCheckoutTimes: { checkin_start: '', checkout: 'Flexible' }, rooms: [{ roomName: 'Room', bedTypes: [] }, { bedTypes: [{ bedType: 'Double bed' }] }] } }), { hotel_id: 'lp2', v: 3, images_sent: 0, bed_types: ['Double bed'] });
  assert.doesNotMatch(JSON.stringify(mapHotelDetails('lp2', { data: { rooms: [{ roomName: 'X', bedTypes: [{ quantity: 1 }] }] } })), /unknown|undefined|null|missing/);
});
