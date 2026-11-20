// Loop 7c, L7-T3: a 3–6 adult search (2–3 rooms) never gets 0 stays silently.
// If LiteAPI's multi-room rates lack `occupancyNumber`, rooms are matched by
// adultCount / childCount, or by one rate per room whose offer total is for
// all of them; anything else is dropped, counted (multi_room_missing) and,
// when it empties the Stays step, named on the page. Stubbed responses only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liteapiStays, multiRoomOptions, liteapiOccupancies } from '../../lib/providers/liteapi.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { multiRoomNote } from '../../lib/stay-notes.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { parseTrip } from '../../src/intake/parse.js';
// @ts-ignore: plain JS test helpers
import { rawFlight, seg } from '../helpers.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
const rate = (amount: number, extra: any = {}) => ({
  name: 'Standard Twin Room', boardType: 'RO', maxOccupancy: 2,
  retailRate: { total: [{ amount, currency: 'USD' }], taxesAndFees: [] }, cancellationPolicies: { refundableTag: 'NRFN' }, ...extra,
});
const HOTEL = { name: 'Hotel Uno', latitude: 38.711, longitude: -9.142, rating: 9, reviewCount: 300, hotelType: 'Hotel', address: '1 Rua Garrett' };
const brief = (party: string) => parseTrip(`Lisbon from Seattle, Feb 25 – 27, ${party}`, data.places, TODAY);
const occ = (party: string) => liteapiOccupancies(brief(party));

test('L7-T3 (a): rates tagged with occupancyNumber are matched as before (Loop 4, AC60)', () => {
  const o = occ('4 adults');
  const rt = { offerRetailRate: { amount: 700 }, rates: [rate(350, { occupancyNumber: 1 }), rate(350, { occupancyNumber: 2 })] };
  assert.deepEqual(multiRoomOptions(rt, o).map((x) => [x.total, x.via]), [[700, 'occupancy_number']]);
  // Only room 1 tagged: no offer for both rooms, dropped.
  assert.deepEqual(multiRoomOptions({ offerRetailRate: { amount: 350 }, rates: [rate(350, { occupancyNumber: 1 })] }, o), []);
});

test('L7-T3 (b): no occupancyNumber but adultCount/childCount → rooms matched by counts, one rate each, priced as their sum', () => {
  const o = occ('3 adults and 1 child aged 7'); // [2 adults], [1 adult + 7]
  const rt = { offerRetailRate: { amount: 1234 }, rates: [
    rate(300, { adultCount: 2, childCount: 0 }), rate(250, { adultCount: 1, childCount: 1, childrenAges: [7] }),
    rate(360, { adultCount: 2, childCount: 0, boardType: 'BB' }), rate(310, { adultCount: 1, childCount: 1, boardType: 'BB' }),
  ] };
  const opts = multiRoomOptions(rt, o);
  assert.deepEqual(opts.map((x) => [x.total, x.via, x.rates.map((r: any) => r.boardType).join('+')]), [[550, 'counts', 'RO+RO'], [670, 'counts', 'BB+BB']]);
  // A rate per room can't be used twice: 4 adults need two 2-adult rates.
  assert.deepEqual(multiRoomOptions({ rates: [rate(300, { adultCount: 2, childCount: 0 })] }, occ('4 adults')), []);
});

test('L7-T3 (c): no occupancy info → kept only with one rate per room and an offer total equal to their sum', () => {
  const o = occ('4 adults');
  assert.deepEqual(multiRoomOptions({ offerRetailRate: { amount: 700 }, rates: [rate(350), rate(350)] }, o).map((x) => [x.total, x.via]), [[700, 'offer_total']]);
  // The offer equals one rate: we can't tell it covers both rooms → dropped.
  assert.deepEqual(multiRoomOptions({ offerRetailRate: { amount: 350 }, rates: [rate(350), rate(350)] }, o), []);
  // One rate for two rooms, or no offer total → dropped (never one room's price × 2).
  assert.deepEqual(multiRoomOptions({ offerRetailRate: { amount: 350 }, rates: [rate(350)] }, o), []);
  assert.deepEqual(multiRoomOptions({ rates: [rate(350), rate(350)] }, o), []);
});

const ratesRoute = (body: any) => fakeFetch([
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: { data: [{ ...HOTEL, id: 'H1' }, { ...HOTEL, id: 'H2', name: 'Hotel Dos' }] } }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body }) },
]);

test('L7-T3: a live 3-adult answer without occupancyNumber still gives stays, priced for both rooms, and the stats count the fallback', async () => {
  const b = brief('3 adults');
  const { budget } = budgetFor(liveSettings());
  const f = ratesRoute({ data: [
    { hotelId: 'H1', roomTypes: [{ offerRetailRate: { amount: 900 }, rates: [rate(500, { adultCount: 2, childCount: 0 }), rate(400, { adultCount: 1, childCount: 0 })] }] },
    { hotelId: 'H2', roomTypes: [{ offerRetailRate: { amount: 300 }, rates: [rate(300, { adultCount: 2, childCount: 0 })] }] },
  ] });
  const stats: any[] = [];
  const stays = await liteapiStays('k', null, true).search(b, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 }, onStats: (s) => stats.push(s) });
  assert.deepEqual(stays.map((s: any) => s.name), ['Hotel Uno']);
  const s = normalizeStay(stays[0], b, WIN);
  assert.deepEqual([s.total, s.room.rooms, s.room.type], [900, 2, '2 rooms · Standard Twin Room']);
  assert.deepEqual([stats[0].rooms, stats[0].multi_room_missing, stats[0].multi_room_fallback], [2, 1, 1]);
  assert.equal(multiRoomNote(stats, 'LiteAPI'), null); // some stays came back: no page line
});

test('L7-T3: a 6-adult search where every stay drops this way → the run log counts it and the Stays step says why', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const f = ratesRoute({ data: [
    // No occupancy info and offer totals that are one room's price: can't tell they cover 3 rooms.
    { hotelId: 'H1', roomTypes: [{ offerRetailRate: { amount: 300 }, rates: [rate(300), rate(300), rate(300)] }] },
    { hotelId: 'H2', roomTypes: [{ offerRetailRate: { amount: 280 }, rates: [rate(280)] }] },
  ] });
  const back = { segments: [seg('LIS', '2027-02-27T10:00', '+00:00', 'SEA', '2027-02-27T14:00', '-08:00')] };
  const sources: any = {
    sample: false,
    flights: { name: 'Ignav', sample: false, search: async () => [rawFlight('f1', [{ segments: [seg('SEA', '2027-02-24T08:00', '-08:00', 'LIS', '2027-02-25T08:00', '+00:00')] }, back])] },
    liveCheck: null,
    stays: liteapiStays('k', null, true),
  };
  const events: any[] = [];
  const logs: string[] = [];
  const orig = console.log;
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  try {
    await runSearch(brief('6 adults'), {}, { settings, budget, store, sources, fetch: f.fn as any, data, now: () => NOW, newId: () => 'r7c' }, (e) => events.push(e));
  } finally {
    console.log = orig;
  }
  const req = JSON.parse(f.calls.find((c) => c.url.endsWith('/hotels/rates'))!.init.body);
  assert.equal(req.occupancies.length, 3);
  const line = 'LiteAPI had rates at 2 hotels, but none for 3 rooms together.';
  const stayDone = events.filter((e) => e.type === 'step' && e.step === 'stays' && e.status === 'done');
  assert.ok(stayDone.length >= 1);
  assert.ok(stayDone.every((e) => e.note === line), JSON.stringify(stayDone)); // the last one is what the page keeps
  const run = await store.getRun('r7c');
  const step: any = run!.steps.find((s: any) => s.step === 'stays' && s.status === 'done');
  assert.equal(step.details.multi_room_missing, 2);
  assert.match(step.note, /but none for 3 rooms together/);
  assert.ok(logs.some((l) => /rooms=3 multi_room_missing=2 multi_room_fallback=0/.test(l)));
  assert.equal(events.find((e) => e.type === 'result').result.plans.length, 0);
});
