// Provider adapters against responses shaped from each provider's docs
// (tests/recorded). No network: fakeFetch fails on any unexpected URL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { travelpayoutsFlights, travelpayoutsUrl, mapTravelpayoutsItem } from '../../lib/providers/travelpayouts.ts';
import { ignavFlights, ignavLiveCheck, ignavBookingLink } from '../../lib/providers/ignav.ts';
import { liteapiStays, bathroomFrom } from '../../lib/providers/liteapi.ts';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { flightFailures } from '../../src/curation/checks.js';
import { data, NOW, recorded, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ctxFor = async (extra: Record<string, string> = {}) => {
  const settings = liveSettings(extra);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  return { ctx: { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data: { ...data, hotelsPerCall: 50 } }, calls: f.calls, store, budget };
};

test('Travelpayouts: request asks for USD, the US market and the trip dates, with the token in a header (not the URL)', async () => {
  const brief = await lisbonBrief();
  const url = new URL(travelpayoutsUrl(brief, data.places));
  assert.equal(url.searchParams.get('origin'), 'SEA');
  assert.equal(url.searchParams.get('destination'), 'LIS');
  assert.equal(url.searchParams.get('departure_at'), '2027-10-04');
  assert.equal(url.searchParams.get('return_at'), '2027-10-11');
  assert.equal(url.searchParams.get('currency'), 'usd');
  assert.equal(url.searchParams.get('market'), 'us');
  assert.equal(url.searchParams.get('token'), null);
  const { ctx, calls } = await ctxFor();
  const flights = await travelpayoutsFlights('test-tp').search(brief, ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers['X-Access-Token'], 'test-tp');
  assert.equal(flights.length, 3);
});

test('Travelpayouts: a cached fare maps to the engine shape; arrival from duration in the destination time zone; dated 48 h back; no partner marker', () => {
  const item = recorded('travelpayouts-sea-lis.json').data[0];
  const f = mapTravelpayoutsItem(item, data.airports, NOW);
  assert.equal(f.price_type, 'cached');
  assert.equal(f.fare.adult, 743);
  const out = f.directions[0];
  assert.deepEqual([out.segments[0].dep, out.segments[0].dep_tz, out.segments[0].arr, out.segments[0].arr_tz], ['2027-10-04T07:05', '-07:00', '2027-10-05T08:15', '+01:00']);
  assert.deepEqual([out.stops, out.connections_known], [1, false]);
  assert.equal(f.retrieved_at, new Date(NOW - 48 * 3600000).toISOString());
  assert.match(f.search_url, /^https:\/\/www\.aviasales\.com\/search\//);
  assert.doesNotMatch(f.search_url, /marker=/);
});

test('Travelpayouts: a 1-stop cached fare without connection times fails F3 as "connection times unknown"', async () => {
  const brief = await lisbonBrief();
  const f = normalizeFlight(mapTravelpayoutsItem(recorded('travelpayouts-sea-lis.json').data[0], data.airports, NOW), brief, data.config, data.airports);
  assert.equal(f.directions[0].journey_min, 1030);
  const fails = flightFailures(f, { config: data.config, brief, now: NOW, fastest: [845, 960], suspended: new Set() });
  assert.deepEqual(fails, ['F3_unknown']);
});

test('Ignav: round-trip itineraries map to full segments with local times from UTC + zone; party price split per traveler; on-click link', async () => {
  const brief = await lisbonBrief();
  const { ctx, calls } = await ctxFor();
  const flights = await ignavFlights('test-ig').search(brief, ctx);
  assert.equal(calls[0].init.headers['X-Api-Key'], 'test-ig');
  assert.deepEqual(JSON.parse(calls[0].init.body), { origin: 'SEA', destination: 'LIS', departure_date: '2027-10-04', return_date: '2027-10-11', adults: 2, max_stops: 1, cabin_class: 'economy' });
  const ua = flights[0];
  assert.equal(ua.price_type, 'live_quote');
  assert.equal(ua.fare.adult, 765); // $1,530 for 2
  assert.deepEqual(ua.directions[0].segments.map((s: any) => [s.flight_no, s.dep, s.dep_tz, s.arr, s.arr_tz]), [
    ['UA 1288', '2027-10-04T07:05', '-07:00', '2027-10-04T15:30', '-04:00'],
    ['UA 64', '2027-10-04T19:45', '-04:00', '2027-10-05T08:15', '+01:00'],
  ]);
  assert.equal(ua.item_url, '/api/go/ignav/ua1288a?seen=1530&n=2'); // PRICE-TRUST: the fare shown and the party
  const n = normalizeFlight(ua, brief, data.config, data.airports);
  assert.deepEqual([n.directions[0].journey_min, n.directions[0].layovers[0].minutes], [1030, 255]);
});

test('Ignav live check: fills in connections and current prices for matching cached fares; unmatched fares stay cached; ids kept', async () => {
  const brief = await lisbonBrief();
  const { ctx, calls } = await ctxFor();
  const cached = recorded('travelpayouts-sea-lis.json').data.map((i: any) => mapTravelpayoutsItem(i, data.airports, NOW));
  const r = await ignavLiveCheck('test-ig').enrich(brief, cached, ctx);
  assert.equal(calls.length, 1, 'one Ignav call per search');
  assert.deepEqual([r.matched, r.updatedPrices], [2, 1]); // UA 743 → 765; AC unchanged at 806
  const [ua, ac, dl] = r.flights;
  assert.equal(ua.id, cached[0].id);
  assert.deepEqual([ua.source, ua.price_type, ua.fare.adult, ua.directions[0].segments.length, ua.search_url], ['Ignav', 'live_quote', 765, 2, null]);
  assert.equal(ac.fare.adult, 806);
  assert.equal(dl, cached[2]);
});

test('Ignav booking link: exact-flight link preferred; one capped call', async () => {
  const { ctx, calls, budget } = await ctxFor();
  const url = await ignavBookingLink('test-ig', 'ua1288a', ctx);
  assert.equal(url, 'https://www.united.com/en/us/book-flight/ua1288');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ignav_id: 'ua1288a' });
  assert.equal((await budget.usage()).calls_today.ignav, 1);
});

test('LiteAPI: content near the anchor, hotel type names, then one rates call; cheapest and cheapest refundable per hotel; fees and cancellation mapped', async () => {
  const brief = await lisbonBrief();
  const { ctx, calls } = await ctxFor({ ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/hotels/{hotelId}?checkin={checkin}&checkout={checkout}&adults={adults}' });
  const win = { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: '2027-10-05>2027-10-11' };
  const stays = await liteapiStays('test-la', 'https://stays.example/hotels/{hotelId}?checkin={checkin}&checkout={checkout}&adults={adults}').search(brief, win, ctx);
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /latitude=38\.7106&longitude=-9\.1422/);
  assert.equal(calls[1].url, 'https://api.liteapi.travel/v3.0/data/hotelTypes');
  const body = JSON.parse(calls[2].init.body);
  assert.deepEqual([body.checkin, body.checkout, body.currency, body.occupancies], ['2027-10-05', '2027-10-11', 'USD', [{ adults: 2, children: [] }]]);
  const byId = Object.fromEntries(stays.map((s: any) => [s.id, s]));
  assert.deepEqual(Object.keys(byId).sort(), ['la-lp1-low', 'la-lp1-rfn', 'la-lp2-low', 'la-lp3-low', 'la-lp4-low', 'la-lp5-low', 'la-lp6-low', 'la-lp7-low']);
  // Type names come from /data/hotelTypes; an id it doesn't list stays unknown (never guessed as "Hotel").
  assert.deepEqual(['lp1', 'lp4', 'lp5', 'lp6', 'lp7'].map((h) => byId[`la-${h}-low`].type), ['Hotel', 'Hostel', 'Guest house', 'Apart-hotel', 'missing']);
  const low = byId['la-lp1-low'];
  assert.deepEqual([low.price.nightly * 6, low.price.fees_per_stay, low.cancellation.free, low.room.bathroom], [1150, 48, false, 'private']);
  const rfn = byId['la-lp1-rfn'];
  // Roadmap #20: cancelTime 2027-10-02T23:59Z is 00:59 on Oct 3 in Lisbon (WEST, +01:00): the hotel's local date.
  assert.deepEqual([rfn.cancellation.free, rfn.cancellation.deadline], [true, '2027-10-03']);
  assert.equal(low.item_url, 'https://stays.example/hotels/lp1?checkin=2027-10-05&checkout=2027-10-11&adults=2');
  assert.ok(low.to_anchor.walk_min <= 3, 'Chiado hotel is a short walk');
  assert.ok(byId['la-lp3-low'].to_anchor.transit_min > 30, 'airport hotel is far');
});

test('LiteAPI: bathroom type is read from the room name only; unknown stays unknown (spec Q2)', () => {
  assert.equal(bathroomFrom('Double Room with Private Bathroom'), 'private');
  assert.equal(bathroomFrom('Twin, en-suite'), 'private');
  assert.equal(bathroomFrom('Double Room, Shared Bathroom'), 'shared');
  assert.equal(bathroomFrom('Standard Double Room'), 'missing');
});

test('LiteAPI: without a booking URL template a stay has no link (excluded by AC30c, never a guessed link)', async () => {
  const brief = await lisbonBrief();
  const { ctx } = await ctxFor();
  const win = { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' };
  const stays = await liteapiStays('test-la', null).search(brief, win, ctx);
  assert.ok(stays.every((s: any) => s.item_url === null && s.search_url === null));
});

test('AC34: Ignav searches the brief\'s cabin; Travelpayouts (economy-only data) refuses other cabins without a call', async () => {
  const brief = await lisbonBrief();
  brief.cabin = { value: 'premium_economy', mark: 'read' };
  const { ctx, calls } = await ctxFor();
  await ignavFlights('test-ig').search(brief, ctx);
  assert.equal(JSON.parse(calls[0].init.body).cabin_class, 'premium_economy');
  const tp = await ctxFor();
  await assert.rejects(travelpayoutsFlights('test-tp').search(brief, tp.ctx), /economy only/);
  assert.equal(tp.calls.length, 0);
});

test('AC34: Ignav itineraries in another cabin than asked are dropped', async () => {
  const brief = await lisbonBrief();
  brief.cabin = { value: 'business', mark: 'read' };
  const { ctx } = await ctxFor();
  assert.equal((await ignavFlights('test-ig').search(brief, ctx)).length, 0); // recorded fares are economy
});

test('R62 follow-up: an Ignav leg whose segments carry different marketing codes is not labelled with the leg carrier', async () => {
  const { mapIgnavItinerary } = await import('../../lib/providers/ignav.ts');
  const brief = await lisbonBrief();
  const s = (code: string, no: string, from: string, to: string, dep: string, arr: string) => ({
    marketing_carrier_code: code, flight_number: no, departure_airport: from, arrival_airport: to,
    departure_time_utc: dep, departure_timezone: 'UTC', arrival_time_utc: arr, arrival_timezone: 'UTC',
  });
  const it = {
    ignav_id: 'x', price: { amount: 1000, currency: 'USD' }, has_mixed_carriers: true,
    outbound: { carrier: 'Air France', segments: [s('AF', '9', 'SEA', 'JFK', '2027-10-04T14:00:00Z', '2027-10-04T19:00:00Z'), s('DL', '740', 'JFK', 'LIS', '2027-10-04T22:00:00Z', '2027-10-05T05:00:00Z')] },
    inbound: { carrier: 'Air France', segments: [s('AF', '10', 'LIS', 'SEA', '2027-10-11T10:00:00Z', '2027-10-11T21:00:00Z')] },
  };
  const raw: any = mapIgnavItinerary(it, brief, '2027-01-01T00:00:00Z');
  assert.deepEqual(raw.directions[0].segments.map((x: any) => x.airline), ['AF', 'DL']);
  assert.deepEqual(raw.directions[1].segments.map((x: any) => x.airline), ['Air France']);
});
