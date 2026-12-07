// NOAIR-3 (Kamal, live on `next`, Seattle → Toulon May 13–22: "the AI asked for another airport without even searching,
// also it picked a nearby airport, but another small airport. It needs to: (1) search the flight first, if no flight
// found, then ask for an airport; (2) AI should have a sense of picking a big-ish airport nearby"). Then: "If AI suggests
// a big airport, traveler may suggest another airport." Stubs and recorded fixtures only: no paid call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, citySchema, resetLearnedForTests, AIR_V } from '../../lib/places-learned.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { rankAirports } from '../../lib/no-flights.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { parseTrip, setBriefField, answerAiQuestion } from '../../src/intake/parse.js';
import { altAirportsOf, flightSearchFailedText, noFlightsQuestion, noFlightsOf } from '../../src/curation/airport.js';
import { searchChatLines } from '../../src/curation/present.js';
import { flightCard } from '../../src/curation/mix.js';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { mapIgnavItinerary } from '../../lib/providers/ignav.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, recorded, lisbonBrief, providerRoutes } from './helpers.ts';

const DAY = '2026-11-16';
const TOULON = {
  found: true, ask: '', name: 'Toulon', country: 'FR', own_airport: true, airport: 'TLN', airport_city: 'Toulon', search_code: '', airport_tz: 'Europe/Paris', airport_lat: 43.0973, airport_lng: 6.146,
  ground_minutes: 0, ground_mode: 'none',
  other_airports: [
    { airport: 'NCE', city: 'Nice', country: 'FR', tz: 'Europe/Paris', lat: 43.6584, lng: 7.2159, minutes: 90, mode: 'car', why: 'big international airport, many routes' },
    { airport: 'MRS', city: 'Marseille', country: 'FR', tz: 'Europe/Paris', lat: 43.4393, lng: 5.2214, minutes: 60, mode: 'car', why: 'hub with European links' },
  ],
  center: 'Le Mourillon', center_lat: 43.1242, center_lng: 5.928, center_aliases: [], areas: [{ name: 'Le Mourillon', lat: 43.1076, lng: 5.9397 }], aliases: ['toulon'], region: 'Europe',
};
const withToulon = () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(TOULON, 'Toulon');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { TLN: c.airport, ...placeAirports(c.city) } });
  d.airports.AVN = { city: 'Avignon', country: 'FR', tz: 'Europe/Paris', lat: 43.9073, lng: 4.9018 }; // a small airport within reach
  return d;
};
const TOULON_NCE = { airport: 'NCE', city: 'Nice', country: 'FR', tz: 'Europe/Paris', lat: 43.6584, lng: 7.2159, minutes: 90, mode: 'car' };
const trip = (d: any) => parseTrip('Seattle to Toulon, May 13 to 22 2027, 2 adults', d.places, DAY);
/** A cached-fare source answering per destination: a count of fares, or a thrown error. */
const nearbyStub = (counts: Record<string, number | 'error'>) => ({
  name: 'Aviasales',
  calls: [] as string[],
  async monthFares(q: any) {
    this.calls.push(`${q.origin}-${q.destination}-${q.departMonth}`);
    const n = counts[q.destination];
    if (n === 'error' || n === undefined) throw new Error('timeout after 6000 ms');
    return Array.from({ length: n }, () => ({ price: 500 }));
  },
});
beforeEach(() => resetLearnedForTests());

test('the lookup asks for the nearest airports with substantial scheduled service, never another small one, with a reason', () => {
  const p: any = citySchema().properties;
  assert.match(p.other_airports.description, /substantial scheduled service/);
  assert.match(p.other_airports.description, /never another small or regional airport/);
  assert.ok(p.other_airports.items.properties.why);
  const c: any = checkCity(TOULON, 'Toulon');
  assert.deepEqual(c.city.alt_airports.map((o: any) => [o.airport, o.why]), [['NCE', 'big international airport, many routes'], ['MRS', 'hub with European links']]);
  assert.equal(c.city.air_v, AIR_V, 'looked up with this template: not looked up again');
  // Toulon has its own airport: nothing is asked before the search.
  assert.equal(trip(withToulon()).questions.some((q: any) => String(q.ai || '').startsWith('airport')), false);
});

test('fact check (ASK-1): cached fares from the origin add a fact, never reorder or hide (0 fares everywhere too); the AI order always stands', async () => {
  const d = withToulon();
  const b = trip(d);
  const opts = altAirportsOf(b, d.places, d.airports, []);
  assert.deepEqual(opts.map((o: any) => o.airport), ['NCE', 'MRS'], 'the AI order');
  const settings = liveSettings();
  const deps = (nearby: any) => ({ nearby, budget: budgetFor(settings).budget, fetch: fakeFetch([]).fn as any, now: NOW, data: d });
  const s1 = nearbyStub({ NCE: 0, MRS: 7 });
  const r1 = await rankAirports(opts, b, deps(s1));
  assert.deepEqual(r1.options.map((o: any) => [o.airport, o.fares]), [['NCE', 0], ['MRS', 7]], 'the AI order exactly; the count is a fact');
  // Live (Zaragoza, rev 00260): every airport at 0 cached fares: all still offered, in the AI's order.
  const r0 = await rankAirports(opts, b, deps(nearbyStub({ NCE: 0, MRS: 0 })));
  assert.deepEqual([r0.checked, r0.options.map((o: any) => [o.airport, o.fares])], [true, [['NCE', 0], ['MRS', 0]]]);
  assert.deepEqual(s1.calls, ['SEA-NCE-2027-05', 'SEA-MRS-2027-05'], 'one free call per airport, from the traveler\'s origin');
  const r2 = await rankAirports(opts, b, deps(nearbyStub({ NCE: 12, MRS: 30 })));
  assert.deepEqual(r2.options.map((o: any) => o.airport), ['NCE', 'MRS'], 'never ordered by the cached fares');
  const r3 = await rankAirports(opts, b, deps(nearbyStub({ NCE: 'error', MRS: 'error' })));
  assert.deepEqual([r3.checked, r3.options.map((o: any) => o.airport)], [false, ['NCE', 'MRS']], 'unchecked: the AI order stands');
  const r4 = await rankAirports(opts, b, deps(null));
  assert.equal(r4.checked, false);
  // An older page's brief.airport_offer (a fare-checked order) no longer reorders: the AI's order stands.
  let nb: any = setBriefField(b, 'no_flights', ['TLN'], d.places);
  nb = setBriefField(nb, 'airport_offer', ['MRS'], d.places);
  const q: any = noFlightsQuestion(nb, d.places, d.airports);
  assert.deepEqual(noFlightsOf(nb, d.places, d.airports)!.options.map((o: any) => o.airport), ['NCE', 'MRS'], 'the AI order');
  // The page's copy of a learned place may not hold its airports (live: Zaragoza): the server's options ask anyway.
  const stale: any = structuredClone(d.places);
  delete stale.cities.toulon.alt_airports;
  const sb = setBriefField(setBriefField(nb, 'airport_options', [{ ...TOULON_NCE, fares: 0 }], stale), 'airport_offer', ['NCE'], stale);
  const sq: any = noFlightsQuestion(sb, stale, d.airports);
  assert.match(sq.text, /The nearest big airport is Nice \(NCE\), about 1h 30m by car/);
  const picked = answerAiQuestion(sb, sb.questions.find((x: any) => x.id === sq.id), 0, stale);
  assert.equal(picked.gateway.airport, 'NCE', 'Yes flies to Nice although the page\'s place doesn\'t list it');
  assert.deepEqual(validateBrief(sb, d.places, DAY).airport_options.map((o: any) => o.airport), ['NCE'], 'validate keeps the options (types only)');
  // ASK-1: each airport with its ride and the AI's reason, so the traveler can judge; its button says the ride too.
  assert.equal(q.text, 'I searched flights to Toulon (TLN) for May 13 – 22 and found none. Airports nearby, best first: Nice (NCE), about 1h 30m by car (big international airport, many routes); Marseille (MRS), about 1h by car (hub with European links). Which should I search?');
  assert.deepEqual(q.options.map((o: any) => [o.label, o.detail]), [['Nice (NCE) · 1h 30m', 'By car · big international airport, many routes'], ['Marseille (MRS) · 1h', 'By car · hub with European links']]);
  // The server's cached-fare fact joins the reason line (never the order).
  const fq: any = noFlightsQuestion(setBriefField(nb, 'airport_options', [{ ...TOULON_NCE, fares: 0 }, { ...(d.places.cities.toulon.alt_airports[1]), fares: 7 }], d.places), d.places, d.airports);
  assert.deepEqual(fq.options.map((o: any) => o.detail), ['By car', 'By car · hub with European links; fares seen from your city'], 'the server\'s copy first');
  assert.deepEqual(validateBrief({ ...nb, airport_offer: ['MRS', 'bad', 7] }, d.places, DAY).airport_offer, ['MRS']);
  assert.equal(setBriefField(nb, 'dates', { start: '2027-06-01', end: '2027-06-08' }, d.places).airport_offer, undefined, 'new dates: checked again');
});

// Live (Zaragoza, rev 00260): no flights to the place's airport, and the cached-fare check finds 0 fares for every other
// airport: the result still offers them all (in the AI's order) and the log says so. The trip pipeline (one path).
test('search: 0 flights to the trip\'s airport and 0 cached fares to each other airport → every other airport still offered', async () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const OTH = { airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.2481, lng: -8.6814, minutes: 180, mode: 'train' };
  d.places.cities.lisbon.alt_airports = [XLS, OTH];
  for (const o of [XLS, OTH]) d.airports[o.airport] = d.airports[o.airport] || { city: o.city, country: o.country, tz: o.tz, lat: o.lat, lng: o.lng };
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav' });
  const { budget, store } = budgetFor(settings);
  const SEA_LIS = recorded('ignav-sea-lis.json');
  const TP = 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates';
  const f = fakeFetch([
    { match: (u: string) => u === RT, respond: () => ({ body: { ...SEA_LIS, itineraries: [] } }) },
    { match: (u: string) => u.startsWith(TP), respond: () => ({ body: { success: true, currency: 'usd', data: [] } }) },
    ...providerRoutes().filter((r) => !r.match(RT, {}) && !r.match(`${TP}?x`, {})),
  ]);
  let t = NOW;
  const events: any[] = [];
  const logs: string[] = [];
  const was = console.log;
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  try {
    await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' } as any), fetch: f.fn as any, data: d, now: () => t++, newId: () => 'run-zero' } as any, (e) => events.push(e));
  } finally { console.log = was; }
  const result = events.find((e) => e.type === 'result')?.result;
  assert.equal(result.plans.length, 0);
  assert.deepEqual(result.no_flights.options.map((o: any) => o.airport), ['XLS', 'OPO'], 'both offered, the AI order');
  assert.ok(logs.some((l) => /no usable flights: tried=LIS offered=XLS,OPO .*check=XLS=0 OPO=0/.test(l)), logs.filter((l) => /no usable|check/.test(l)).join(' | '));
});

// ---- The search: a timeout is not "no flights" -------------------------------
const RT = 'https://ignav.com/api/fares/round-trip';
const XLS = { airport: 'XLS', city: 'Setúbal', country: 'PT', tz: 'Europe/Lisbon', lat: 38.52, lng: -8.89, minutes: 45, mode: 'car' };
function lisbonWithAlt() {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  d.places.cities.lisbon.alt_airports = [XLS];
  d.airports.XLS = { city: XLS.city, country: XLS.country, tz: XLS.tz, lat: XLS.lat, lng: XLS.lng };
  return d;
}
async function search(d: any, brief: any, on: boolean, firstTimesOut: boolean) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav' });
  const { budget, store } = budgetFor(settings);
  const SEA_LIS = recorded('ignav-sea-lis.json');
  let n = 0;
  const ignav = { match: (u: string) => u === RT, respond: () => {
    n++;
    if (firstTimesOut && n === 1) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    return { body: { ...SEA_LIS, itineraries: [] } };
  } };
  const f = fakeFetch([ignav, ...providerRoutes().filter((r) => !r.match(RT, {}))]);
  let t = NOW;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data: d, now: () => t++, newId: () => 'run-na3' };
  const events: any[] = [];
  const logs: string[] = [];
  const was = console.log;
  console.log = (...a: any[]) => { logs.push(a.join(' ')); };
  try { await runSearch(brief, {}, deps, (e) => events.push(e)); } finally { console.log = was; }
  return { ignavCalls: n, result: events.find((e) => e.type === 'result')?.result, logs };
}

{ // trip model P4: one path
  const on = true;
  const path = 'one path';
  test(`search (${path}): Ignav timed out, its retry brought 0 back → "the search failed" with Try again and the other airport, never "found none"`, async () => {
    const d = lisbonWithAlt();
    const b = await lisbonBrief();
    const h = await search(d, b, on, true);
    assert.equal(h.ignavCalls, 2, 'the one retry, nothing more');
    assert.equal(h.result.plans.length, 0);
    assert.equal(h.result.no_flights, undefined, 'not "no flights"');
    assert.equal(h.result.search_failed.what, 'flights');
    assert.equal(h.result.search_failed.reason, 'timeout');
    assert.deepEqual(h.result.search_failed.airport, { airport: 'LIS', city: 'Lisbon' });
    assert.deepEqual(h.result.search_failed.options.map((o: any) => o.airport), ['XLS']);
    assert.ok(h.logs.some((l) => /flight search failed \(not "no flights"\): airport=LIS round-trip: timeout offered=XLS/.test(l)), 'the log says which it was');
    assert.equal(flightSearchFailedText(h.result.search_failed, b), 'The flight search to Lisbon (LIS) for Oct 4 – 11 timed out, so I can\'t tell yet whether flights go there. Try again, or search flights to Setúbal (XLS), the nearest big airport, about 45 min by car.');
  });
  test(`search (${path}): a real empty answer is "no flights" (the question then says it searched), fact-checked`, async () => {
    const d = lisbonWithAlt();
    const h = await search(d, await lisbonBrief(), on, false);
    assert.equal(h.ignavCalls, 1);
    assert.equal(h.result.search_failed, undefined);
    assert.deepEqual(h.result.no_flights.options.map((o: any) => o.airport), ['XLS']);
    assert.ok(h.logs.some((l) => /no usable flights: tried=LIS offered=XLS .* check=XLS=\d+/.test(l)), 'the fact check is logged');
  });
}

test('after a failed search the other airport is a tap away: flights to it, hotels stay in the place', () => {
  const d = withToulon();
  const b = trip(d);
  const nce = { ...altAirportsOf(b, d.places, d.airports, [])[0], for: 'toulon' };
  const v = validateBrief(setBriefField(b, 'flight_airport', nce, d.places), d.places, DAY);
  assert.equal(v.gateway.airport, 'NCE');
  assert.equal(v.anchor.value, 'Le Mourillon');
});

test('chat: the traveler may name another airport themselves (honored, never refused); a small one gets one caveat line', async () => {
  const d = withToulon();
  const b = trip(d);
  const settings = liveSettings();
  const ctx = (nearby: any) => ({ brief: b, data: d, settings, budget: budgetFor(settings).budget, fetch: fakeFetch([]).fn, sources: { nearby }, onePage: true, screen: 'trip', log: [], changes: [], actions: [] as any[], proposal: null, store: new MemoryStore(), now: () => 0 } as any);
  // One the AI offered: no check, no caveat.
  const c1 = ctx(nearbyStub({}));
  const m: any = await runTool('propose_brief_change', { flights_to_airport: 'Marseille' }, c1);
  assert.equal(m.content.applied, true);
  assert.deepEqual(m.content.changes, ['Flights to the closest airport → Marseille (MRS)']);
  assert.equal(m.content.airport_caveat, undefined);
  // Their own small pick: honored, with one caveat (no cached fares from Seattle).
  const c2 = ctx(nearbyStub({ AVN: 0 }));
  const a: any = await runTool('propose_brief_change', { flights_to_airport: 'AVN' }, c2);
  assert.equal(a.content.applied, true);
  assert.deepEqual(a.content.changes, ['Flights to the closest airport → Avignon (AVN)']);
  assert.match(a.content.airport_caveat, /^Avignon \(AVN\) shows few or no flights from Seattle; searching it anyway/);
  const v = validateBrief(setBriefField(b, 'flight_airport', c2.actions[0].ops[0].value, d.places), d.places, DAY);
  assert.equal(v.gateway.airport, 'AVN', 'kept through the server\'s check');
  // With fares, no caveat.
  const ok: any = await runTool('propose_brief_change', { flights_to_airport: 'AVN' }, ctx(nearbyStub({ AVN: 4 })));
  assert.equal(ok.content.airport_caveat, undefined);
});

test('progress names the airport searched; flight cards show each airport\'s city under its code', async () => {
  const rows = [{ key: 'flights', state: 'now' }];
  assert.deepEqual(searchChatLines(rows, { from: 'Seattle', to: 'Toulon', toAirport: 'Toulon (TLN)' })[0].text, 'Searching flights to Toulon (TLN)…');
  assert.equal(searchChatLines([{ key: 'flights', state: 'done', looked: 0 }], { toAirport: 'Toulon (TLN)' })[0].text, 'No flights came back to Toulon (TLN) for these dates.');
  const b = await lisbonBrief();
  const raw = mapIgnavItinerary(recorded('ignav-sea-lis.json').itineraries[0], b, '2026-11-16T10:00:00Z');
  const n: any = normalizeFlight(raw, b, data.config, data.airports);
  const card: any = flightCard(n, { brief: b, config: data.config, now: NOW, sample: false, airports: data.airports });
  assert.deepEqual(card.dirs.map((x: any) => [x.from, x.fromCity, x.to, x.toCity]), [['SEA', 'Seattle', 'LIS', 'Lisbon'], ['LIS', 'Lisbon', 'SEA', 'Seattle']]);
  assert.equal(flightCard(n, { brief: b, config: data.config, now: NOW, sample: false, airports: {} }).dirs[0].toCity, '', 'unknown: nothing shown');
});
