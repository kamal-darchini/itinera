// Kamal #72 item 2: a wider LiteAPI pool (ITINERA_HOTELS_PER_SEARCH, 200) priced in
// batches of 50, inside the daily cap; a varied short list per city (result.hotels,
// result.cities[i].hotels) and up to 5 good flights per leg (flight_choices).
// No network: stubs built from the recorded LiteAPI responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { readSettings } from '../../lib/settings.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { varietyHotels, flightChoices, HOTELS_PER_CITY } from '../../src/curation/hotels.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const BOOKING = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
const BASE_HOTEL = recorded('liteapi-data-hotels.json').data[0];
const BASE_RATE = recorded('liteapi-rates-lis.json').data[0];
const DISTRICTS = ['Chiado', 'Baixa', 'Alfama', 'Graça', 'Bairro Alto', 'Príncipe Real'];

/** n hotels near the asked point (default Chiado), numbered by distance (h001 nearest), listed in a shuffled order. */
function hotelsBody(n: number, url = '') {
  const q = new URL(url || 'https://x.test/?latitude=38.711&longitude=-9.1425').searchParams;
  const lat0 = Number(q.get('latitude') || 38.711);
  const lng0 = Number(q.get('longitude') || -9.1425);
  const list = Array.from({ length: n }, (_, i) => ({
    ...BASE_HOTEL, id: `h${String(i + 1).padStart(3, '0')}`, name: `Hotel ${i + 1}`, hotelType: 'Hotel', hotelTypeId: undefined,
    district: DISTRICTS[i % DISTRICTS.length], latitude: lat0 + (i + 1) * 0.0001, longitude: lng0, rating: 7 + (i % 30) / 10, reviewCount: 100 + i,
  }));
  return { data: [...list].sort((a, b) => (a.id.charCodeAt(3) % 3) - (b.id.charCodeAt(3) % 3) || b.id.localeCompare(a.id)) };
}

/** Rates for the hotels asked, prices spread so bands differ; records each call's ids. */
function ratesRoute(seen: string[][]) {
  return (_u: string, init: any) => {
    const ids: string[] = JSON.parse(init.body).hotelIds;
    seen.push(ids);
    return { body: { data: ids.map((id) => {
      const n = Number(id.slice(1));
      const amount = 600 + ((n * 37) % 40) * 30; // $600 – $1,770 for the stay
      const rt = structuredClone(BASE_RATE.roomTypes[0]);
      rt.offerId = `off-${id}`;
      rt.rates = rt.rates.slice(0, 1).map((r: any) => ({ ...r, rateId: `r-${id}`, retailRate: { ...r.retailRate, total: [{ amount, currency: 'USD' }] } }));
      return { hotelId: id, roomTypes: [rt] };
    }) } };
  };
}

function routes(n: number, seen: string[][], urls: string[]) {
  return providerRoutes().map((r) => {
    if (r.match('https://api.liteapi.travel/v3.0/data/hotels?x', {})) return { ...r, respond: (u: string) => { urls.push(u); return { body: hotelsBody(n, u) }; } };
    if (r.match('https://api.liteapi.travel/v3.0/hotels/rates', {})) return { ...r, respond: ratesRoute(seen) };
    return r;
  });
}

async function search(env: Record<string, string>, n: number, brief?: any) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const seen: string[][] = [];
  const urls: string[] = [];
  const f = fakeFetch(routes(n, seen, urls));
  let result: any = null;
  await runSearch(brief || await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, BOOKING), fetch: f.fn as any, data, now: () => NOW, newId: () => '00000000-0000-4000-8000-0000000000c1' },
    (e: any) => { if (e.type === 'result') result = e.result; });
  const run = (await store.getRun('00000000-0000-4000-8000-0000000000c1'))!;
  return { result, run, seen, urls, usage: (await budget.usage()).calls_today };
}

test('Pool: one content call for 200 hotels, then rates in batches of 50, nearest first, each hotel once', async () => {
  assert.equal(readSettings({}).limits.hotelsPerSearch, 200);
  const r = await search({}, 180);
  assert.equal(r.urls.length, 1);
  assert.match(r.urls[0], /radius=4000&limit=200$/);
  assert.deepEqual(r.seen.map((ids) => ids.length), [50, 50, 50, 30]);
  const all = r.seen.flat();
  assert.equal(new Set(all).size, 180);
  assert.deepEqual(all.slice(0, 3), ['h001', 'h002', 'h003'], 'nearest to the anchor first');
  assert.equal(all.at(-1), 'h180');
  assert.equal(r.usage.liteapi, 5, '1 content + 4 rates (no hotel-types call: types are named)');
  const st = (r.run.steps.find((s: any) => s.step === 'stays')!.details as any).counts[0];
  assert.deepEqual([st.pool, st.hotels, st.rate_calls, st.rate_hotels, st.rates_capped], [200, 180, 4, 180, undefined]);
});

test('ITINERA_HOTELS_PER_SEARCH sets the pool (and the batch count); never below one batch', async () => {
  const r = await search({ ITINERA_HOTELS_PER_SEARCH: '60' }, 180);
  assert.match(r.urls[0], /limit=200$/); // the list asks for 200; only 60 are priced
  assert.deepEqual(r.seen.map((ids) => ids.length), [50, 10]);
  const small = await search({ ITINERA_HOTELS_PER_SEARCH: '10' }, 180);
  assert.match(small.urls[0], /limit=200$/);
  assert.deepEqual(small.seen.map((ids) => ids.length), [50]);
});

test('Caps: a later rates batch refused by the LiteAPI daily cap keeps the batches already priced; never over the cap', async () => {
  const r = await search({ ITINERA_LITEAPI_CALLS_PER_DAY: '3' }, 180);
  assert.equal(r.usage.liteapi, 3);
  assert.deepEqual(r.seen.map((ids) => ids.length), [50, 50]);
  const st = (r.run.steps.find((s: any) => s.step === 'stays')!.details as any).counts[0];
  assert.deepEqual([st.rate_calls, st.rate_hotels, st.rates_capped], [2, 100, true]);
  assert.ok(r.result.plans.length > 0, 'plans from the hotels priced before the cap');
  // The first rates call refused: the window fails as before (named, not "no trips").
  const settings = liveSettings({ ITINERA_LITEAPI_CALLS_PER_DAY: '1' });
  const { budget } = budgetFor(settings);
  const f = fakeFetch(routes(180, [], []));
  await assert.rejects(liteapiStays('k', null, true).search(await lisbonBrief(), { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' },
    { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 200 } } as any), /LiteAPI/);
});

test('result.hotels (1-city): ≤ 6 varied good hotels, plans first with their keys, prices per window that match stays_by_window', async () => {
  const r = await search({}, 180);
  const hotels = r.result.hotels;
  assert.equal(hotels.length, HOTELS_PER_CITY);
  const planHotels = new Set(r.result.plans.map((p: any) => p.stay.hotel_id));
  const firstIn = hotels.filter((h: any) => h.picked_for === 'in_plan');
  assert.equal(firstIn.length, planHotels.size);
  assert.ok(hotels.slice(0, firstIn.length).every((h: any) => h.picked_for === 'in_plan' && h.in_plans.length > 0));
  assert.deepEqual(firstIn.flatMap((h: any) => h.in_plans).sort(), r.result.plans.map((p: any) => p.key).sort());
  assert.ok(hotels.slice(firstIn.length).every((h: any) => h.in_plans.length === 0));
  assert.equal(new Set(hotels.map((h: any) => h.band)).size, 3, 'all three price bands');
  assert.ok(new Set(hotels.map((h: any) => h.area)).size >= 4, 'several areas');
  for (const h of hotels) {
    for (const k of ['name', 'lat', 'lng', 'photo', 'description', 'address', 'review', 'windows']) assert.ok(k in h, `${h.name}: ${k}`);
    for (const [key, w] of Object.entries<any>(h.windows)) {
      const offer = r.result.stays_by_window[key].find((s: any) => s.id === w.offer_id);
      assert.ok(offer, `${h.name}: ${w.offer_id} is in stays_by_window[${key}]`);
      assert.equal(offer.total, w.total);
      assert.equal(offer.failures.length, 0);
    }
  }
  // Plain JSON, kept by the share snapshot.
  assert.deepEqual(JSON.parse(JSON.stringify(hotels)), hotels);
  // flight_choices: ≤ 5 good flights, lowest total first.
  const fc = r.result.flight_choices;
  assert.ok(fc.length >= 1 && fc.length <= 5);
  assert.ok(fc.every((f: any) => f.failures.length === 0));
  assert.deepEqual(fc.map((f: any) => f.total), [...fc.map((f: any) => f.total)].sort((a: number, b: number) => a - b));
  assert.ok(r.result.flights.length >= fc.length, 'result.flights stays the full list');
});

// ---- Variety rules on hand-made stays ------------------------------------------------------

const stay = (id: string, nightly: number, over: any = {}) => ({
  id: `off-${id}`, hotel_id: id, name: `Stay ${id}`, type: 'Hotel', stars: 3, area: 'Centre', address: null, lat: 1, lng: 2,
  walk_min: 10, transit_min: 12, minutes_to_anchor: 10, anchor_mode: 'walk', review: { score10: 8, count: 100 },
  photo: { main: null, thumb: null, credit: null, sample: false }, description: 'missing',
  nights: 4, total: nightly * 4, check_in_date: '2027-03-04', check_out_date: '2027-03-08', cancellation: { free: true, deadline: '2027-03-01' },
  room: { type: 'Double' }, price_type: 'live_quote', item_url: 'https://x', failures: [], ...over,
});

test('Variety: plans, cheapest, closest, best rated, then new band > new area > new class; failures left out; deterministic', () => {
  const stays = [
    stay('a', 100), stay('b', 105), stay('c', 110), stay('d', 300, { area: 'Alfama' }), stay('e', 310, { area: 'Alfama' }),
    stay('f', 500, { stars: 5 }), stay('g', 200, { minutes_to_anchor: 2 }), stay('h', 205, { review: { score10: 9.6, count: 50 } }),
    stay('i', 120, { area: 'Belém', stars: 4 }), stay('x', 90, { failures: ['S1'] }),
  ];
  const plans = [{ key: 'cheapest', stay: stays[2] }, { key: 'fastest', stay: stays[2] }, { key: 'best_located', stay: stays[6] }];
  const out = varietyHotels(stays, { plans });
  assert.deepEqual(out.map((h: any) => [h.hotel_id, h.picked_for]), [
    ['c', 'in_plan'], ['g', 'in_plan'], ['a', 'lowest_price'], ['h', 'top_rated'],
    ['d', 'variety'], // the high band and a new area (Alfama) beat a new class alone (f, 5★)
    ['i', 'variety'], // then a new area and a new class (Belém, 4★)
  ]);
  assert.deepEqual(out[0].in_plans, ['cheapest', 'fastest']);
  assert.ok(!out.some((h: any) => h.hotel_id === 'x'), 'a stay that failed a check is never listed');
  assert.equal(out[0].description, null, "'missing' becomes null");
  assert.deepEqual(varietyHotels(stays, { plans }), out);
  // Two windows: one price per window, the cheapest offer for those dates.
  const two = varietyHotels([stay('a', 100), stay('a', 90, { id: 'off-a2', check_in_date: '2027-03-05', nights: 3, total: 270 }), stay('a', 95, { id: 'off-a3' })]);
  assert.deepEqual(Object.keys(two[0].windows).sort(), ['2027-03-04>2027-03-08', '2027-03-05>2027-03-08']);
  assert.equal(two[0].windows['2027-03-04>2027-03-08'].offer_id, 'off-a3');
  assert.equal(two[0].nightly_from, 90);
  assert.deepEqual(varietyHotels([]), []);
  assert.equal(varietyHotels(Array.from({ length: 20 }, (_, i) => stay(`z${i}`, 100 + i))).length, 6);
});

test('flightChoices: good flights only, by total, then journey, then id; at most 5', () => {
  const f = (id: string, total: number, journey: number, failures: string[] = []) => ({ id, total, journey_total_min: journey, failures });
  const out = flightChoices([f('a', 900, 600), f('b', 800, 700), f('c', 800, 650), f('d', 700, 900, ['F3']), f('e', 1000, 500), f('g', 1100, 500), f('h', 1200, 400)]);
  assert.deepEqual(out.map((x: any) => x.id), ['c', 'b', 'a', 'e', 'g']);
});

test('2-city: cities[i].hotels and legs[i].flight_choices, from the same stubs', async () => {
  const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const STUB = recorded('ignav-one-way-stub.json');
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  const { budget, store } = budgetFor(settings);
  const seen: string[][] = [];
  const f = fakeFetch([
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
    } },
    { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: hotelsBody(120, u) }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: ratesRoute(seen) },
  ]);
  let result: any = null;
  await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW, newId: () => '00000000-0000-4000-8000-0000000000c2' },
    (e: any) => { if (e.type === 'result') result = e.result; });
  assert.equal(result.multi, true);
  assert.equal(result.cities.length, 2);
  for (const [i, c] of result.cities.entries()) {
    assert.ok(c.hotels.length > 0 && c.hotels.length <= 6, `city ${i}`);
    const planIds = new Set(result.plans.map((p: any) => p.stays[i].hotel_id));
    assert.ok(c.hotels.filter((h: any) => h.picked_for === 'in_plan').every((h: any) => planIds.has(h.hotel_id)));
  }
  for (const l of result.legs) assert.ok(l.flight_choices.length <= 5 && l.flight_choices.every((x: any) => x.failures.length === 0));
  assert.ok(seen.every((ids) => ids.length <= 50), 'every rates batch ≤ 50');
});
