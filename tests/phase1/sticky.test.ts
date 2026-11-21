// Same picks on a repeat search (src/curation/sticky.js, lib/sticky.ts). Kamal: "porto hotels in
// Recommended list changed. is there a way to ensure the hotels are consistent?" and the United
// OPO→SEA flight that "I dont see anymore". Fixtures only: no network, no extra provider call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotelPicks, flightPicks, stickyBest, flightKey, RANK_DEFAULTS } from '../../src/curation/rank.js';
import { applySticky, picksRecord, goneText, flightLine } from '../../src/curation/sticky.js';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { picksKey } from '../../lib/sticky.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const brief: any = { travelers: { adults: 2, children: [] }, toggles: {}, prefs: {}, cabin: { value: 'economy' } };
const stay = (id: string, total: number, o: any = {}) => ({ kind: 'stay', id: `o-${id}`, hotel_id: id, source: 'LiteAPI', name: id, total, failures: [], stars: 4, review: { score10: 8.5, count: 300 }, walk_min: 8, minutes_to_anchor: 8, check_in_date: '2027-02-24', check_out_date: '2027-02-27', ...o });
const flight = (id: string, total: number, dep: string, o: any = {}) => ({
  kind: 'flight', id, airline: 'United', total, failures: [], stops_max: 1, journey_total_min: 600,
  directions: [{ dep: `2027-02-27T${dep}`, arr: '2027-02-27T21:43', stops: 1, journey_min: 600, airline: 'United', layovers: [{ airport: 'EWR', minutes: 120 }], segments: [{ carrier: 'UA', airline: 'United' }] }], ...o,
});
const recOf = (r: any) => r.picks.find((c: any) => c.labels.includes('Recommended')).offer;
const opts = { walkMax: 10, minReview: 8 };

test('Sticky hotels: the last Recommended keeps its slot within the margin; a clearly better one takes it', () => {
  const pool = [stay('a', 1000), stay('b', 990), stay('c', 1300)];
  assert.equal(recOf(hotelPicks(pool, brief, opts)).hotel_id, 'b', 'without a prior: the best score');
  const kept = hotelPicks(pool, brief, { ...opts, prior: 'a' });
  assert.equal(recOf(kept).hotel_id, 'a', '$10 apart is well inside 8%');
  assert.equal(kept.held, true);
  // b is now 10% cheaper than a with the same fits: more than the margin, so b wins.
  const beaten = hotelPicks([stay('a', 1000), stay('b', 900), stay('c', 1300)], brief, { ...opts, prior: 'a' });
  assert.equal(recOf(beaten).hotel_id, 'b');
  assert.equal(beaten.held, false);
  // A prior that no longer passes a check (or is gone) never keeps the slot.
  assert.equal(recOf(hotelPicks([stay('a', 1000, { failures: ['S1'] }), stay('b', 990)], brief, { ...opts, prior: 'a' })).hotel_id, 'b');
  assert.equal(recOf(hotelPicks([stay('b', 990), stay('c', 1300)], brief, { ...opts, prior: 'a' })).hotel_id, 'b');
  // Best value stays a fact of this search: the cheapest, even when Recommended is kept.
  assert.equal(kept.picks.find((c: any) => c.labels.includes('Best value')).offer.hotel_id, 'b');
});

test('Sticky: the margin is a commented default (#57), and 0 turns it off', () => {
  assert.equal(RANK_DEFAULTS.sticky_margin, 0.08);
  const ranked = [{ total: 940 }, { total: 1000 }];
  const sc = (o: any) => o.total;
  const key = (o: any) => String(o.total);
  assert.equal(stickyBest(ranked, sc, key, '1000').offer.total, 1000, '60 ≤ 8% of 1000: kept');
  assert.equal(stickyBest(ranked, sc, key, '1000', 0).offer.total, 940);
  assert.equal(stickyBest([{ total: 850 }, { total: 1000 }], sc, key, '1000').offer.total, 850, '150 > 80: yields');
});

test('Sticky: ties are broken by hotel id / flight identity, never by the order the source sent', () => {
  const a = [stay('h2', 1000), stay('h1', 1000), stay('h3', 1000)];
  const picksOf = (l: any[]) => hotelPicks(l, brief, opts).picks.map((c: any) => `${c.labels.join('+')}:${c.offer.hotel_id}`);
  assert.deepEqual(picksOf(a), picksOf([...a].reverse()));
  assert.equal(recOf(hotelPicks(a, brief, opts)).hotel_id, 'h1');
  const f = [flight('ig-x', 1000, '13:00'), flight('ig-y', 1000, '12:35')];
  const fl = (l: any[]) => flightPicks(l, brief, {}).picks.map((c: any) => flightKey(c.offer));
  assert.deepEqual(fl(f), fl([...f].reverse()));
});

test('Sticky flights: matched by airline and times (Ignav ids change every search)', () => {
  const before = flight('ig-old', 1010, '12:35');
  const now = [flight('ig-new-1', 1010, '12:35'), flight('ig-new-2', 990, '15:00')];
  assert.equal(recOf(flightPicks(now, brief, {})).id, 'ig-new-2');
  const kept = flightPicks(now, brief, { prior: flightKey(before) });
  assert.equal(recOf(kept).id, 'ig-new-1');
  assert.equal(kept.held, true);
});

// ---- The run record, per leg and per city (2 cities) -------------------------------------------

const twoCity = (homeFlights: any[], porto: any[]) => ({
  multi: true,
  plans: [{ key: 'cheapest', flights: [flight('ig-out', 900, '09:00'), homeFlights[0]], stays: [stay('lis-a', 600, { check_in_date: '2027-02-21', check_out_date: '2027-02-24' }), porto[0]] }],
  legs: [{ key: 'out', flights: [flight('ig-out', 900, '09:00')] }, { key: 'home', flights: homeFlights }],
  cities: [
    { city: 'lisbon', windows: [{ check_in: '2027-02-21', check_out: '2027-02-24', key: '2027-02-21>2027-02-24' }], stays: [stay('lis-a', 600, { check_in_date: '2027-02-21', check_out_date: '2027-02-24' }), stay('lis-b', 590, { check_in_date: '2027-02-21', check_out_date: '2027-02-24' })] },
    { city: 'porto', windows: [{ check_in: '2027-02-24', check_out: '2027-02-27', key: '2027-02-24>2027-02-27' }], stays: porto },
  ],
});
// The out flight lands Feb 21 (dep Feb 20 is fine: the city-1 window is read from its arrival).
const out = (f: any) => ({ ...f, directions: [{ ...f.directions[0], dep: '2027-02-20T09:00', arr: '2027-02-21T08:00' }] });

test('Sticky 2 cities: each city and each leg keeps its own pick; a missing flight gets the calm line', () => {
  const ua = flight('ig-ua', 2232, '12:35');
  const first: any = twoCity([ua], [stay('por-a', 700), stay('por-b', 690)]);
  first.plans[0].flights[0] = out(first.plans[0].flights[0]);
  first.legs[0].flights = [first.plans[0].flights[0]];
  const rec = picksRecord(first, brief, data.config);
  assert.equal(rec.hotels['1'].rec, 'por-b');
  assert.equal(rec.hotels['0'].rec, 'lis-b');
  assert.deepEqual(rec.flights.home.offered.map((o: any) => o.line), ['United 12:35 pm (1 stop via EWR)']);
  // The repeat: Porto's por-b is now 5% dearer than por-c (kept), Lisbon's lis-b 20% dearer (yields); United didn't come back.
  const kl = flight('ig-kl', 1446, '05:00', { airline: 'KLM', directions: [{ ...ua.directions[0], dep: '2027-02-27T05:00', airline: 'KLM', segments: [{ carrier: 'KL', airline: 'KLM' }] }] });
  const again: any = twoCity([kl], [stay('por-b', 690), stay('por-c', 657)]);
  again.plans[0].flights[0] = out(again.plans[0].flights[0]);
  again.legs[0].flights = [again.plans[0].flights[0]];
  again.cities[0].stays = [stay('lis-a', 600, { check_in_date: '2027-02-21', check_out_date: '2027-02-24' }), stay('lis-b', 720, { check_in_date: '2027-02-21', check_out_date: '2027-02-24' })];
  const s: any = applySticky(again, brief, data.config, rec, { fromRun: 'run-1' });
  assert.deepEqual(s.hotels, { 0: 'lis-b', 1: 'por-b' });
  // Decision #86: each gone flight is { line, air, url }; these test flights name no airports, so no search link.
  assert.deepEqual(s.gone, { home: [{ line: 'United 12:35 pm (1 stop via EWR)', air: 'United', url: null, airline_link: false }] });
  assert.equal(s.held, false, 'Lisbon yielded, so no "Same picks" line');
  const next = picksRecord(again, brief, data.config, rec);
  assert.equal(next.hotels['1'].rec, 'por-b', 'Porto kept its pick');
  assert.equal(next.hotels['0'].rec, 'lis-a', 'Lisbon took the clearly better one');
  assert.equal(goneText(flightLine(ua)), "United 12:35 pm (1 stop via EWR), offered in your last search, didn't come back this time. It may be sold out or not listed right now.");
  assert.equal(applySticky(again, brief, data.config, null), null, 'no earlier record: nothing on the result');
});

// ---- Through the orchestrator: the same brief twice, fixtures only ------------------------------

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const shifted = (it: any) => ({
  ...it, ignav_id: `${it.ignav_id}-late`, price: { ...it.price, amount: it.price.amount - 100 },
  outbound: { ...it.outbound, segments: it.outbound.segments.map((sg: any) => ({ ...sg, departure_time_utc: new Date(Date.parse(sg.departure_time_utc) + 3600_000).toISOString(), arrival_time_utc: new Date(Date.parse(sg.arrival_time_utc) + 3600_000).toISOString() })) },
});
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((n: number, h: any) => n + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((n: number, h: any) => n + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}
function routes(extraHome: boolean) {
  return [
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      const leg = STUB[`${b.origin}>${b.destination}`] || { itineraries: [] };
      const its = b.origin === 'OPO' && extraHome ? [...leg.itineraries, shifted(leg.itineraries[0])] : leg.itineraries;
      return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...leg, itineraries: its } };
    } },
    // The recorded hotels are in Lisbon: moved next to whichever anchor is asked (Porto too), same layout.
    { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ];
}

test('Sticky through a search: the repeat carries the picks forward with 1 store read and no extra provider call', async () => {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_RESULT_CACHE_MIN: '0' });
  const { budget, store } = budgetFor(settings);
  const tripBrief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  let n = 0;
  const run = async (extraHome: boolean) => {
    const f = fakeFetch(routes(extraHome));
    const events: any[] = [];
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(tripBrief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + n * 60_000, newId: () => id }, (e) => events.push(e));
    return { id, calls: f.calls.filter((c: any) => !c.url.endsWith('/data/hotelTypes')).length, result: events.find((e) => e.type === 'result').result };
  };
  const first = await run(true);
  assert.equal(first.result.sticky, undefined, 'a first search has no earlier picks');
  const ptr: any = await store.getBriefCache(picksKey(tripBrief, false));
  assert.equal(ptr.run_id, first.id);
  assert.ok(ptr.picks.hotels['0'] && ptr.picks.hotels['1'], 'one pick per city');
  assert.ok((await store.getResult(first.id))!.picks, 'kept on the snapshot too, next to the prices');
  const again = await run(true);
  assert.equal(again.calls, first.calls, 'no extra provider call (the hotel-types lookup is cached after the first)');
  assert.equal(again.result.sticky.held, true);
  assert.equal(again.result.sticky.from_run, first.id);
  assert.deepEqual(again.result.sticky.hotels, Object.fromEntries(Object.entries(ptr.picks.hotels).map(([k, v]: any) => [k, v.rec])));
  assert.deepEqual(again.result.sticky.gone, {});
  // The later United departure was offered (the cheapest home flight); this time it doesn't come back
  // (decision #86: its re-check by id finds nothing here, so the line stays).
  const third = await run(false);
  assert.equal(third.result.sticky.gone.home.length, 1);
  assert.match(goneText(third.result.sticky.gone.home[0].line), /^United[A-Za-z ]* \d{1,2}:\d\d [ap]m \(\w.*\), offered in your last search, didn't come back this time\./);
});
