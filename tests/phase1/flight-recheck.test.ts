// Decision #86 (Kamal): a repeat search that loses a flight the last search offered re-checks that
// exact itinerary by its Ignav id (booking-links): 1 call per missing flight, at most 2 per search.
// A flight that comes back is a normal Ignav offer labelled "Re-checked"; one that doesn't keeps
// the "didn't come back" line, now with "Check on <airline> ↗". Fixtures and stubs only: the one
// live answer is tests/recorded/ignav-booking-links-recheck.json (the PL's UA145 + UA2096 re-check).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { Budget } from '../../lib/cost.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { mapRecheck, airlineLink, ignavRecheck, mapIgnavItinerary } from '../../lib/providers/ignav.ts';
import { recheckCandidates, recheckMissing, RECHECK_MAX } from '../../lib/flight-recheck.ts';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { flightKey, flightPicks, rankOptsFor } from '../../src/curation/rank.js';
import { flightChoices } from '../../src/curation/hotels.js';
import { flightCard, RECHECKED_TEXT } from '../../src/curation/mix.js';
import { goneLink, goneText, ignavIdOf, flightSearchLink } from '../../src/curation/sticky.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded, never } from './helpers.ts';

const LIVE = recorded('ignav-booking-links-recheck.json');
const LIVE_ID = '518c743533b84c0387fa03aa671d602a';
const BL = 'https://ignav.com/api/fares/booking-links';
const RT = 'https://ignav.com/api/fares/round-trip';
const twoAdults: any = { travelers: { adults: 2, children: [] }, toggles: {}, prefs: {}, cabin: { value: 'economy' }, dates: { start: '2027-10-04', end: '2027-10-11', nights: 7 } };
const SEA_LIS = recorded('ignav-sea-lis.json');
const itOf = (id: string) => SEA_LIS.itineraries.find((i: any) => i.ignav_id === id);
/** A booking-links answer for a search itinerary, shaped like the live one (no ignav_id inside). */
const asRecheck = (it: any) => {
  const { ignav_id, ...itinerary } = it;
  return { itinerary, booking_options: LIVE.booking_options };
};

// ---- The provider: the live answer → a flight offer ---------------------------------------------

test('Re-check: the recorded live answer (UA145 + UA2096 OPO→SEA, $2,091 verified) maps like a search result, labelled re-checked', () => {
  const r = mapRecheck(LIVE, LIVE_ID, twoAdults, '2026-11-21T10:00:00Z', true);
  assert.equal(r.why, 'back');
  const f = r.flight;
  assert.equal(f.id, `ig-${LIVE_ID}`, 'the id asked for is put back (the answer has none)');
  assert.deepEqual([f.source, f.price_type, f.rechecked, f.currency, f.fare.adult], ['Ignav', 'live_quote', true, 'USD', 1045.5]);
  assert.equal(f.item_url, `/api/go/ignav/${LIVE_ID}?seen=2091&n=2`, 'its booking link is the same on-click route as any Ignav flight (PRICE-TRUST: with the fare shown)');
  assert.deepEqual(f.directions[0].segments.map((s: any) => [s.flight_no, s.from, s.to, s.airline]), [['UA 145', 'OPO', 'EWR', 'United'], ['UA 2096', 'EWR', 'SEA', 'United']]);
  assert.equal(f.directions[0].segments[0].dep, '2027-02-27T12:35');
  assert.match(r.link!, /^https:\/\/www\.united\.com\/ual\/en\/pt\/Booking\/SearchInjection\//, 'the first https airline link');
  // Normalized and on its card: the same checks see it; the card says it quietly.
  const n: any = normalizeFlight(f, twoAdults, data.config, data.airports);
  assert.equal(n.rechecked, true);
  assert.equal(n.fare_total, 2091);
  const card = flightCard(n, { brief: twoAdults, config: data.config, now: NOW, sample: false });
  assert.equal(card.recheck, RECHECKED_TEXT);
  assert.equal(RECHECKED_TEXT, "Re-checked: offered in your last search; the search didn't list it this time.");
  assert.equal(flightCard({ ...n, rechecked: false }, { brief: twoAdults, config: data.config, now: NOW, sample: false }).recheck, '');
});

test('Re-check: only a priced USD itinerary of the right shape and cabin counts; the airline link is kept either way', () => {
  assert.deepEqual([mapRecheck(LIVE, LIVE_ID, twoAdults, 'x', false).flight, mapRecheck(LIVE, LIVE_ID, twoAdults, 'x', false).why], [null, 'other_shape'], 'a one-way answer is not a round trip');
  assert.ok(mapRecheck(LIVE, LIVE_ID, twoAdults, 'x', false).link, 'its link still serves the line');
  const old = recorded('ignav-booking-links.json'); // links only, no itinerary
  assert.deepEqual(mapRecheck(old, 'ua1288a', twoAdults, 'x', false), { flight: null, link: 'https://www.united.com/en/us/fsr/choose-flights?f=SEA&t=LIS', why: 'no_itinerary' });
  const withPrice = (price: any) => ({ ...LIVE, itinerary: { ...LIVE.itinerary, price } });
  assert.equal(mapRecheck(withPrice({ amount: 0, currency: 'USD' }), LIVE_ID, twoAdults, 'x', true).why, 'no_price');
  assert.equal(mapRecheck(withPrice(null), LIVE_ID, twoAdults, 'x', true).why, 'no_price');
  assert.equal(mapRecheck(withPrice({ amount: 1900, currency: 'EUR' }), LIVE_ID, twoAdults, 'x', true).why, 'not_usd');
  assert.equal(mapRecheck(LIVE, LIVE_ID, { ...twoAdults, cabin: { value: 'business' } }, 'x', true).why, 'other_cabin');
  assert.equal(mapRecheck({}, LIVE_ID, twoAdults, 'x', true).why, 'no_itinerary');
  // Only an airline's own https link: never http, never an agency's.
  assert.equal(airlineLink({ booking_options: [{ links: [{ provider_type: 'ota', url: 'https://agency.example/x' }, { provider_type: 'airline', url: 'http://united.example/x' }] }] }), null);
  assert.equal(airlineLink({ booking_options: [{ provider_type: 'airline', links: [{ url: 'https://united.example/a' }] }] }), 'https://united.example/a');
});

test('Re-check through the cost guard: the kill switch and the Ignav cap refuse it before any call', async () => {
  for (const settings of [readSettings({ IGNAV_API_KEY: 'test-ig' }), liveSettings({ ITINERA_IGNAV_CALLS_PER_DAY: '0' })]) {
    const f = fakeFetch([never]);
    const ctx: any = { budget: new Budget(settings, new MemoryStore(), () => new Date(NOW)), fetch: f.fn, timeoutMs: 1000, now: NOW, data };
    await assert.rejects(ignavRecheck('test-ig').recheck(twoAdults, LIVE_ID, ctx), (e: any) => ['kill_switch', 'provider_cap'].includes(e.reason));
    assert.equal(f.calls.length, 0);
  }
  // An id that isn't one of ours is never sent.
  const f = fakeFetch([never]);
  const ctx: any = { budget: budgetFor(liveSettings()).budget, fetch: f.fn, timeoutMs: 1000, now: NOW, data };
  assert.equal((await ignavRecheck('test-ig').recheck(twoAdults, '../x', ctx)).why, 'bad_id');
  assert.equal(f.calls.length, 0);
});

// ---- Which flights are re-checked ---------------------------------------------------------------

const raw = (id: string) => mapIgnavItinerary(itOf(id), twoAdults, '2026-11-16T18:00:00Z');
const keyOf = (r: any) => flightKey(normalizeFlight(r, twoAdults, data.config, data.airports));
const prior = (flights: any): any => ({ record: { v: 1, flights, hotels: {} }, run_id: 'run-0', checked_at: '2026-11-16T17:00:00Z' });

test('Re-check candidates: Recommended first (every part), then the plans, then the flight choices; missing ones with an Ignav id; at most 2', () => {
  assert.equal(RECHECK_MAX, 2);
  const ua = raw('ua1288a');
  const p = prior({
    out: { rec: 'k-out-rec', offered: [{ key: 'k-out-rec', line: 'A', ignav: 'a' }, { key: 'k-out-plan', line: 'B', ignav: 'b' }], choices: [{ key: 'k-out-c', line: 'C', ignav: 'c' }] },
    home: { rec: 'k-home-rec', offered: [{ key: 'k-home-rec', line: 'D', ignav: 'd' }, { key: 'k-home-old', line: 'E' }] },
  });
  const legs = [{ part: 'out', raws: [] }, { part: 'home', raws: [] }];
  assert.deepEqual(recheckCandidates(legs, p, twoAdults, data.config, data.airports).map((c) => [c.part, c.ignav, c.tier]), [['out', 'a', 'recommended'], ['home', 'd', 'recommended']]);
  assert.deepEqual(recheckCandidates([legs[0]], p, twoAdults, data.config, data.airports).map((c) => c.ignav), ['a', 'b']);
  // A flight this search lists (same airline and times, a new Ignav id) is not missing.
  const listed = prior({ trip: { rec: keyOf(ua), offered: [{ key: keyOf(ua), line: 'UA', ignav: 'old-id' }], choices: [{ key: 'k-gone', line: 'X', ignav: 'x' }] } });
  assert.deepEqual(recheckCandidates([{ part: 'trip', raws: [{ ...ua, id: 'ig-new-id' }] }], listed, twoAdults, data.config, data.airports).map((c) => c.ignav), ['x']);
  // A record from before #86 has no Ignav ids: nothing to re-check.
  assert.deepEqual(recheckCandidates([{ part: 'trip', raws: [] }], prior({ trip: { rec: 'k', offered: [{ key: 'k', line: 'L' }] } }), twoAdults, data.config, data.airports), []);
  assert.deepEqual(recheckCandidates([{ part: 'trip', raws: [] }], null, twoAdults, data.config, data.airports), []);
});

test('recheckMissing: 0 calls when nothing is missing, on sample data or without a re-check source; 1 per missing flight, at most 2', async () => {
  const asked: string[] = [];
  const stub: any = { name: 'Ignav', recheck: async (_b: any, id: string) => { asked.push(id); return { flight: null, link: null, why: 'no_itinerary' }; } };
  const steps: any[] = [];
  const d = (o: any = {}) => ({ recheck: stub, sample: false, ctx: {} as any, config: data.config, airports: data.airports, now: () => NOW, log: async (s: any) => { steps.push(s); }, ...o });
  const ua = raw('ua1288a');
  const one = prior({ trip: { rec: keyOf(ua), offered: [{ key: keyOf(ua), line: 'UA', ignav: 'ua1288a' }] } });
  const here = [{ part: 'trip', raws: [{ ...ua, id: 'ig-new' }] }];
  assert.equal((await recheckMissing(twoAdults, here, one, d())).calls, 0);
  assert.equal((await recheckMissing(twoAdults, [{ part: 'trip', raws: [] }], one, d({ sample: true }))).calls, 0);
  assert.equal((await recheckMissing(twoAdults, [{ part: 'trip', raws: [] }], one, d({ recheck: null }))).calls, 0);
  assert.equal((await recheckMissing(twoAdults, [{ part: 'trip', raws: [] }], null, d())).calls, 0);
  assert.deepEqual([asked, steps], [[], []], 'no call and no step');
  assert.equal((await recheckMissing(twoAdults, [{ part: 'trip', raws: [] }], one, d())).calls, 1);
  assert.deepEqual(asked, ['ua1288a']);
  const three = prior({ trip: { rec: 'k1', offered: [{ key: 'k1', line: '1', ignav: 'i1' }, { key: 'k2', line: '2', ignav: 'i2' }], choices: [{ key: 'k3', line: '3', ignav: 'i3' }] } });
  asked.length = 0;
  const out = await recheckMissing(twoAdults, [{ part: 'trip', raws: [] }], three, d());
  assert.deepEqual([out.calls, asked], [2, ['i1', 'i2']]);
  const st = steps.at(-1);
  assert.deepEqual([st.step, st.status, st.calls, st.looked, st.passed], ['flight_recheck', 'done', 2, 2, 0]);
  assert.deepEqual(st.details.flights.map((r: any) => [r.tier, r.outcome]), [['recommended', 'no_itinerary'], ['plan', 'no_itinerary']]);
});

test('Flight choices: a re-checked flight keeps a place within the 5', () => {
  const f = (id: string, total: number, o: any = {}) => ({ id, total, failures: [], journey_total_min: 600, ...o });
  const list = [f('a', 100), f('b', 200), f('c', 300), f('d', 400), f('e', 500), f('back', 900, { rechecked: true }), f('g', 950)];
  assert.deepEqual(flightChoices(list).map((x: any) => x.id), ['a', 'b', 'c', 'd', 'back']);
  assert.deepEqual(flightChoices(list.map((x) => ({ ...x, rechecked: false }))).map((x: any) => x.id), ['a', 'b', 'c', 'd', 'e']);
});

// ---- Through a 1-city search (round trip) ------------------------------------------------------

/** The Lisbon round trip, searched again and again on one store: each run reads the last one's picks. */
async function lisbonRuns(env: Record<string, string> = {}) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_RESULT_CACHE_MIN: '0', ...env });
  const { budget, store } = budgetFor(settings);
  const brief = await lisbonBrief();
  let n = 0;
  return async (rt: string[], bl: (init: any) => any = () => { throw new Error('no re-check expected'); }) => {
    const routes = [
      { match: (u: string) => u === RT, respond: () => ({ body: { ...SEA_LIS, itineraries: SEA_LIS.itineraries.filter((i: any) => rt.includes(i.ignav_id)) } }) },
      { match: (u: string) => u === BL, respond: (_u: string, init: any) => bl(init) },
      ...providerRoutes().filter((r) => !r.match(RT, {}) && !r.match(BL, {})),
    ];
    const f = fakeFetch(routes);
    const events: any[] = [];
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + n * 60_000, newId: () => id }, (e) => events.push(e));
    const run: any = await store.getRun(id);
    return { brief, result: events.find((e) => e.type === 'result')?.result, bl: f.calls.filter((c) => c.url === BL), run, step: run.steps.find((s: any) => s.step === 'flight_recheck') };
  };
}

test('1 city: the same flights again → 0 re-check calls; a plan flight missing → 1 call, back with its price, label and plan', async () => {
  const run = await lisbonRuns();
  const first = await run(['ua1288a', 'ac542b']);
  assert.deepEqual(first.result.plans.map((p: any) => p.flight.id), ['ig-ua1288a', 'ig-ac542b', 'ig-ua1288a']);
  const same = await run(['ua1288a', 'ac542b']);
  assert.deepEqual([same.bl.length, same.step], [0, undefined], 'nothing missing: no call, no step');
  // United (in 2 plans; Air Canada is Recommended) isn't listed this time: re-checked by its id.
  const again = await run(['ac542b'], () => ({ body: asRecheck(itOf('ua1288a')) }));
  assert.equal(again.bl.length, 1);
  assert.deepEqual(JSON.parse(again.bl[0].init.body), { ignav_id: 'ua1288a' });
  const ua = again.result.flights.find((f: any) => f.id === 'ig-ua1288a');
  assert.ok(ua, 'back in the trip flights');
  assert.deepEqual([ua.rechecked, ua.source, ua.total, ua.failures], [true, 'Ignav', 1810, []], 'the same checks, its price from the re-check ($1,530 + bags)');
  assert.ok(again.result.flight_choices.some((f: any) => f.id === 'ig-ua1288a'), 'one of the flight choices');
  assert.equal(again.result.plans[0].flight.id, 'ig-ua1288a', 'and the Lowest price plan again');
  assert.deepEqual(again.result.sticky.gone, {}, 'no "didn\'t come back" line');
  assert.deepEqual([again.step.status, again.step.calls, again.step.looked, again.step.passed, again.step.source], ['done', 1, 1, 1, 'Ignav']);
  assert.deepEqual(again.run.cost.calls.ignav, 2, 'the search and the re-check, in the run cost');
});

test('1 city: the Recommended flight missing → re-checked, and it keeps the Recommended slot', async () => {
  const run = await lisbonRuns();
  const first = await run(['ua1288a', 'ac542b']);
  const again = await run(['ua1288a'], (init) => ({ body: asRecheck(itOf(JSON.parse(init.body).ignav_id)) }));
  assert.deepEqual(again.bl.map((c: any) => JSON.parse(c.init.body).ignav_id), ['ac542b']);
  const ac = again.result.flights.find((f: any) => f.id === 'ig-ac542b');
  assert.equal(ac.rechecked, true);
  assert.deepEqual(again.result.sticky.gone, {});
  assert.equal(again.result.sticky.held, true, 'same picks as the last search');
  const brief = again.brief;
  const picks = flightPicks(again.result.flights, brief, { ...rankOptsFor(again.result, brief, data.config), prior: again.result.sticky.flights.trip });
  assert.equal(picks.picks.find((c: any) => c.labels.includes('Recommended')).offer.id, 'ig-ac542b');
  assert.ok(first.result.plans.length && again.result.plans.length);
});

test('1 city: a failed re-check keeps the line, with the airline\'s own link when it gave one, else a Google Flights search', async () => {
  const GF = 'https://www.google.com/travel/flights?q=Flights%20from%20SEA%20to%20LIS%20on%202027-10-04%20through%202027-10-11%20on%20United%20Airlines';
  const line = 'United Airlines 7:05 am out (1 stop via EWR)';
  // Ignav errors: the Google Flights search for that flight.
  let run = await lisbonRuns();
  await run(['ua1288a', 'ac542b']);
  const down = await run(['ac542b'], () => ({ status: 500, body: {} }));
  assert.equal(down.bl.length, 1);
  assert.ok(!down.result.flights.some((f: any) => f.id === 'ig-ua1288a'));
  assert.deepEqual(down.result.sticky.gone, { trip: [{ line, air: 'United Airlines', url: GF, airline_link: false }] });
  assert.deepEqual(goneLink(down.result.sticky.gone.trip[0]), { text: 'Check on United Airlines', url: GF });
  assert.match(goneText(down.result.sticky.gone.trip[0].line), /^United Airlines 7:05 am out \(1 stop via EWR\), offered in your last search, didn't come back this time\./);
  assert.deepEqual([down.step.status, down.step.calls, down.step.passed], ['failed', 1, 0]);
  // Links but no itinerary (the docs-shaped answer): the airline's link instead.
  run = await lisbonRuns();
  await run(['ua1288a', 'ac542b']);
  const linksOnly = await run(['ac542b'], () => ({ body: recorded('ignav-booking-links.json') }));
  assert.deepEqual(linksOnly.result.sticky.gone.trip, [{ line, air: 'United Airlines', url: 'https://www.united.com/en/us/fsr/choose-flights?f=SEA&t=LIS', airline_link: true }]);
  assert.deepEqual([linksOnly.step.status, linksOnly.step.calls, linksOnly.step.passed], ['done', 1, 0]);
  assert.equal(linksOnly.step.details.flights[0].outcome, 'no_itinerary');
});

test('1 city: at the Ignav cap the re-check is refused (0 calls) and the line and its link stay', async () => {
  const run = await lisbonRuns({ ITINERA_IGNAV_CALLS_PER_DAY: '2' });
  await run(['ua1288a', 'ac542b']); // call 1
  const capped = await run(['ac542b']); // call 2 is the search; the re-check would be the 3rd
  assert.equal(capped.bl.length, 0);
  assert.deepEqual([capped.step.status, capped.step.calls], ['skipped', 0]);
  assert.match(capped.step.note, /paused: provider_cap/);
  assert.equal(capped.result.sticky.gone.trip.length, 1);
  assert.match(capped.result.sticky.gone.trip[0].url, /^https:\/\/www\.google\.com\/travel\/flights\?q=/);
});

test('Kill switch: sample data, no re-check source, 0 calls', () => {
  const s = chooseSources(readSettings({ IGNAV_API_KEY: 'k', TRAVELPAYOUTS_TOKEN: 'k', LITEAPI_KEY: 'k' }));
  assert.deepEqual([s.sample, s.recheck || null], [true, null]);
  assert.equal(chooseSources(liveSettings()).recheck!.name, 'Ignav');
});

// ---- Through a 2-city search: per leg -----------------------------------------------------------

const TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
const shifted = (it: any) => ({
  ...it, ignav_id: `${it.ignav_id}-late`, price: { ...it.price, amount: it.price.amount - 100 },
  outbound: { ...it.outbound, segments: it.outbound.segments.map((sg: any) => ({ ...sg, departure_time_utc: new Date(Date.parse(sg.departure_time_utc) + 3600_000).toISOString(), arrival_time_utc: new Date(Date.parse(sg.arrival_time_utc) + 3600_000).toISOString() })) },
});
const LATE = shifted(STUB['OPO>SEA'].itineraries[0]);
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((n: number, h: any) => n + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((n: number, h: any) => n + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}
function multiRoutes(withLate: boolean, bl: (init: any) => any) {
  return [
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      const leg = STUB[`${b.origin}>${b.destination}`] || { itineraries: [] };
      const its = b.origin === 'OPO' && withLate ? [...leg.itineraries, LATE] : leg.itineraries;
      return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...leg, itineraries: its } };
    } },
    { match: (u: string) => u === BL, respond: (_u: string, init: any) => bl(init) },
    { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ];
}

test('2 cities: a leg\'s missing flight is re-checked as a one-way (1 call), back in that leg, its choices and a plan', async () => {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_RESULT_CACHE_MIN: '0' });
  const { budget, store } = budgetFor(settings);
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TEXT, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  let n = 0;
  const run = async (withLate: boolean, bl: (init: any) => any = () => { throw new Error('no re-check expected'); }) => {
    const f = fakeFetch(multiRoutes(withLate, bl));
    const events: any[] = [];
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + n * 60_000, newId: () => id }, (e) => events.push(e));
    const r: any = await store.getRun(id);
    return { result: events.find((e) => e.type === 'result').result, bl: f.calls.filter((c) => c.url === BL), run: r, step: r.steps.find((s: any) => s.step === 'flight_recheck') };
  };
  const first = await run(true);
  assert.ok(first.result.plans.some((p: any) => p.flights[p.flights.length - 1].id === 'ig-ow-ua-opo-sea-late'), 'the later United home flight is in a plan');
  const same = await run(true);
  assert.deepEqual([same.bl.length, same.step], [0, undefined], 'every leg listed its flights: no call');
  // This time Ignav's home search doesn't list it: one re-check, as a one-way (outbound only).
  const again = await run(false, () => ({ body: { itinerary: (({ ignav_id, ...it }: any) => it)(LATE), booking_options: LIVE.booking_options } }));
  assert.deepEqual(again.bl.map((c: any) => JSON.parse(c.init.body)), [{ ignav_id: 'ow-ua-opo-sea-late' }]);
  const home = again.result.legs.find((l: any) => l.key === 'home');
  const back = home.flights.find((f: any) => f.id === 'ig-ow-ua-opo-sea-late');
  assert.deepEqual([back.rechecked, back.directions.length, back.failures], [true, 1, []]);
  assert.ok(home.flight_choices.some((f: any) => f.id === back.id));
  assert.ok(again.result.plans.some((p: any) => p.flights[p.flights.length - 1].id === back.id), 'it can be a plan again');
  assert.ok(!again.result.legs.find((l: any) => l.key === 'out').flights.some((f: any) => f.rechecked), 'only its own leg');
  assert.deepEqual(again.result.sticky.gone, {});
  assert.deepEqual([again.step.calls, again.step.passed, again.step.details.flights[0].part], [1, 1, 'home']);
  assert.equal(again.run.cost.calls.ignav, 3 + 1, '3 legs and 1 re-check');
});

// ---- The page ----------------------------------------------------------------------------------

test('The page: the gone line links out in a new tab (https only); the card has the quiet re-checked line', () => {
  const app = fs.readFileSync(new URL('../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /const l = goneLink\(g\);/);
  assert.match(app, /<a class="ext" href="\$\{esc\(l\.url\)\}" target="_blank" rel="noopener">\$\{esc\(l\.text\)\} ↗<\/a>/);
  assert.match(app, /card\.recheck \? `<small class="mrechk">\$\{esc\(card\.recheck\)\}<\/small>`/);
  const css = fs.readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.mrechk\{display:block;/);
  // A line saved before #86 is a plain string (no link); a link that isn't https is never shown.
  assert.equal(goneLink('United 12:35 pm (1 stop via EWR)'), null);
  assert.equal(goneLink({ line: 'x', air: 'United', url: 'javascript:alert(1)' }), null);
  assert.deepEqual(goneLink({ line: 'x', air: '', url: 'https://www.google.com/travel/flights?q=x', airline_link: false }), { text: 'Check on Google Flights', url: 'https://www.google.com/travel/flights?q=x' });
  assert.deepEqual(goneLink({ line: 'x', air: '', url: 'https://airline.example/b', airline_link: true }), { text: 'Check on the airline', url: 'https://airline.example/b' });
});

test('The record\'s link and id helpers: Google Flights search per flight; Ignav id from the offer or its on-click link', () => {
  const n: any = normalizeFlight(mapRecheck(LIVE, LIVE_ID, twoAdults, 'x', true).flight, twoAdults, data.config, data.airports);
  assert.equal(flightSearchLink(n), 'https://www.google.com/travel/flights?q=Flights%20from%20OPO%20to%20SEA%20on%202027-02-27%20on%20United');
  assert.equal(ignavIdOf(n), LIVE_ID);
  assert.equal(ignavIdOf({ id: 'tp-123', item_url: '/api/go/ignav/abc_9' }), 'abc_9', 'a cached fare the live check matched');
  assert.equal(ignavIdOf({ id: 'tp-123', item_url: 'https://www.aviasales.com/x' }), null);
  assert.equal(flightSearchLink({ directions: [{ dep: '2027-02-27T12:35' }] }), null, 'no route, no link');
});
