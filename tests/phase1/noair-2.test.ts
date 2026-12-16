// NOAIR-2 (Kamal, live rev 00255: "could not find any plan for Seattle to Toulon, France. should have told me there are
// flights to Nice, France"). The place lookup also names 1–2 bigger airports near a place whose own airport has limited
// service; a search with no usable flight to the trip's airport says so and the page asks (Yes / Another airport, answered
// by code, as NOAIR-1); Yes searches that airport once (hotels stay in the place asked); wherever flights land elsewhere,
// the card, the summary, the plan and Book say so. Stubs and recorded fixtures only: no paid call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, learnCities, citySchema, resetLearnedForTests } from '../../lib/places-learned.ts';
import { ignavRequest } from '../../lib/providers/ignav.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { layoutInput, layoutSchema } from '../../lib/layout.ts';
import { briefFacts } from '../../lib/ask/snapshot.ts';
import { parseTrip, answerAiQuestion, setBriefField } from '../../src/intake/parse.js';
import { gatewayOf } from '../../src/curation/prefs.js';
import { handoffBlocks, transferLine } from '../../src/curation/handoff.js';
import { noFlightsQuestion, noFlightsFact, noFlightsText, arrivalOf, airportSwitchText, findAirport } from '../../src/curation/airport.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, recorded, lisbonBrief, providerRoutes } from './helpers.ts';

const DAY = '2026-11-16';
const TOULON = {
  found: true, ask: '', name: 'Toulon', country: 'FR', own_airport: true, airport: 'TLN', airport_city: 'Toulon', search_code: '', airport_tz: 'Europe/Paris', airport_lat: 43.0973, airport_lng: 6.146,
  ground_minutes: 0, ground_mode: 'none',
  other_airports: [
    { airport: 'NCE', city: 'Nice', country: 'FR', tz: 'Europe/Paris', lat: 43.6584, lng: 7.2159, minutes: 90, mode: 'car' },
    { airport: 'MRS', city: 'Marseille', country: 'FR', tz: 'Europe/Paris', lat: 43.4393, lng: 5.2214, minutes: 60, mode: 'car' },
  ],
  center: 'Le Mourillon', center_lat: 43.1242, center_lng: 5.928, center_aliases: [], areas: [{ name: 'Le Mourillon', lat: 43.1076, lng: 5.9397 }], aliases: ['toulon'], region: 'Europe',
};
const withToulon = () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(TOULON, 'Toulon');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { TLN: c.airport, ...placeAirports(c.city) } });
  return d;
};
const trip = (d: any) => parseTrip('Seattle to Toulon, March 3 to 10 2027, 2 adults', d.places, DAY);
const nfQ = (b: any) => b.questions.find((x: any) => String(x.ai || '').startsWith('airport_nf'));
beforeEach(() => resetLearnedForTests());

test('the lookup keeps bigger airports near a place whose own airport has limited service; code checks them', () => {
  assert.match((citySchema().properties as any).other_airports.description, /limited service.*Toulon TLN/);
  const c: any = checkCity(TOULON, 'Toulon');
  assert.deepEqual([c.city.own_airport, c.city.no_airport], [true, undefined], 'Toulon has its own airport: nothing asked before the search');
  assert.deepEqual(c.city.alt_airports.map((o: any) => [o.airport, o.minutes, o.mode]), [['NCE', 90, 'car'], ['MRS', 60, 'car']]);
  assert.deepEqual(Object.keys(placeAirports(c.city)).sort(), ['MRS', 'NCE'], 'their zones reach the page and the flight checks');
  const lis: any = checkCity({ ...TOULON, name: 'Lisbon', other_airports: [] }, 'Lisbon');
  assert.deepEqual(lis.city.alt_airports, [], 'a well-served airport: none');
  const b = trip(withToulon());
  assert.equal(nfQ(b), undefined);
  assert.equal(b.questions.some((q: any) => q.ai === 'airport'), false);
});

test('a place learned before this template is looked up once more (it lacks the bigger airports), then never again', async () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  d.places.cities.toulon = { name: 'Toulon', airport: 'TLN', country: 'FR', aliases: ['toulon'], anchor: 'Le Mourillon', anchor_lat: 43.1242, anchor_lng: 5.928, learned: true, own_airport: true };
  let calls = 0;
  const f = fakeFetch([{ match: (u) => u.includes('anthropic.com'), respond: (_u, init) => {
    if (JSON.parse(init.body).messages[0].content.startsWith('Country:')) return { status: 500, body: {} };
    calls++;
    return { body: { content: [{ type: 'text', text: JSON.stringify(TOULON) }], usage: { input_tokens: 400, output_tokens: 300 }, stop_reason: 'end_turn' } };
  } }]);
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const deps = { settings, budget, store, fetch: f.fn as any, data: d };
  await learnCities(['Toulon'], deps);
  assert.equal(calls, 2); // PLACES-3: the fast pass, and the deep pass refining its airport choices in the background
  assert.deepEqual(d.places.cities.toulon.alt_airports.map((o: any) => o.airport), ['NCE', 'MRS']);
  assert.ok(d.airports.NCE, 'Nice is now a known airport');
  await learnCities(['Toulon'], deps);
  assert.equal(calls, 2, 'once per place');
});

test('no flights to TLN: the page offers Nice and Marseille, best first, each with its ride; Nice sends flights to NCE, hotels stay in Toulon', () => {
  const d = withToulon();
  const b0 = trip(d);
  const fact: any = noFlightsFact(b0, d.places, d.airports);
  assert.deepEqual(fact.tried, [{ airport: 'TLN', city: 'Toulon' }]);
  assert.deepEqual(fact.options.map((o: any) => o.airport), ['NCE', 'MRS']);
  const b = setBriefField(b0, 'no_flights', ['TLN'], d.places);
  const q = nfQ(b);
  // NOAIR-3: the search is said. ASK-1: every airport left, the AI's order, each with its ride time.
  assert.equal(q.text, 'I searched flights to Toulon (TLN) for Mar 3 – 10 and found none. Airports nearby, best first: Nice (NCE), about 1h 30m by car; Marseille (MRS), about 1h by car. Which should I search?');
  assert.deepEqual(q.options.map((o: any) => o.label), ['Nice (NCE) · 1h 30m', 'Marseille (MRS) · 1h']);
  assert.equal(q.title, 'No flights to Toulon (TLN)');
  const yes = answerAiQuestion(b, q, 0, d.places);
  assert.equal(nfQ(yes), undefined, 'answered: not asked again');
  const v = validateBrief(yes, d.places, DAY);
  assert.deepEqual([gatewayOf(v, d.places).airport, ignavRequest(v, d.places).destination], ['NCE', 'NCE']);
  assert.deepEqual(v.no_flights, ['TLN']);
  assert.equal(v.anchor.value, 'Le Mourillon', 'hotels are searched in the place asked');
  // Unmissable: the summary, the card tag, Book and the plan's transfer line.
  const a: any = arrivalOf(v, d.places, d.airports);
  assert.equal(a.summary, 'Flights to Nice (NCE) · hotels in Toulon');
  assert.equal(a.tag, 'Nice (NCE) · 1h 30m from Toulon');
  assert.equal(a.book, 'This flight lands in Nice, not Toulon.');
  const t = transferLine('NCE', { lat: 43.12, lng: 5.93, name: 'Hotel X' }, '2027-03-04T10:00', { brief: v, places: d.places, airports: d.airports });
  assert.equal(t.line, 'Nice (NCE) → Toulon, about 1h 30m by car');
  assert.equal(arrivalOf(trip(d), d.places, d.airports), null, 'flights to the place\'s own airport: nothing extra said');
});

test('Marseille is the second button; a typed "Marseille" is found; if Nice also has none, Marseille is offered; with none left the airports tried are named', () => {
  const d = withToulon();
  const b = setBriefField(trip(d), 'no_flights', ['TLN'], d.places);
  const mrs2 = answerAiQuestion(b, nfQ(b), 1, d.places);
  assert.equal(gatewayOf(validateBrief(mrs2, d.places, DAY), d.places).airport, 'MRS');
  assert.equal(findAirport(b, d.places, d.airports, 'Marseille').airport, 'MRS', 'typed answers go through the chat');
  // Nice had no flights either: the next question offers Marseille.
  const nce = setBriefField(answerAiQuestion(b, nfQ(b), 0, d.places), 'no_flights', ['TLN', 'NCE'], d.places);
  assert.match(nfQ(nce).text, /^I searched flights to Nice \(NCE\) for Mar 3 – 10 and found none\. Another big airport is Marseille \(MRS\), about 1h by car\. Search flights there\?$/);
  // None left: no question, and the no-plan words name the airports tried.
  const mrs = setBriefField(answerAiQuestion(nce, nfQ(nce), 0, d.places), 'no_flights', ['TLN', 'NCE', 'MRS'], d.places);
  assert.equal(nfQ(mrs), undefined);
  const last: any = noFlightsFact({ ...mrs, no_flights: ['TLN', 'NCE'] }, d.places, d.airports);
  assert.deepEqual(last.options, []);
  assert.equal(noFlightsText(last), 'No flights reach Toulon (TLN), Nice (NCE) or Marseille (MRS) on these dates. We know no other airport near Toulon; other dates may work.');
  // The chat sees the airports tried and offered.
  const facts: any = briefFacts(b, d.places);
  assert.deepEqual([facts.no_flights_to, facts.airports_offered.map((o: any) => o.airport)], [['TLN'], ['Nice (NCE)', 'Marseille (MRS)']]);
  // New dates: "on these dates" no longer holds.
  assert.equal(setBriefField(b, 'dates', { start: '2027-04-03', end: '2027-04-10' }, d.places).no_flights, undefined);
});

// ---- The search (recorded Ignav fixture; Lisbon given a made-up nearby airport so the recorded hotels apply) ----------
const RT = 'https://ignav.com/api/fares/round-trip';
const ENV = { ITINERA_FLIGHT_SOURCE: 'ignav' };
const XLS = { airport: 'XLS', city: 'Setúbal', country: 'PT', tz: 'Europe/Lisbon', lat: 38.52, lng: -8.89, minutes: 45, mode: 'car' };
function lisbonWithAlt() {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  d.places.cities.lisbon.alt_airports = [XLS];
  d.airports.XLS = { city: XLS.city, country: XLS.country, tz: XLS.tz, lat: XLS.lat, lng: XLS.lng };
  return d;
}
async function search(d: any, brief: any) {
  const settings = liveSettings(ENV);
  const { budget, store } = budgetFor(settings);
  const SEA_LIS = recorded('ignav-sea-lis.json');
  const empty = { match: (u: string) => u === RT, respond: (_u: string, init: any) => (JSON.parse(init.body).destination === 'LIS' ? { body: { ...SEA_LIS, itineraries: [] } } : { body: SEA_LIS }) };
  const f = fakeFetch([empty, ...providerRoutes().filter((r) => !r.match(RT, {}))]);
  let t = NOW;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data: d, now: () => t++, newId: () => 'run-na2' };
  const events: any[] = [];
  await runSearch(brief, {}, deps, (e) => events.push(e));
  return { calls: f.calls.filter((c) => c.url === RT).map((c) => JSON.parse(c.init.body)), result: events.find((e) => e.type === 'result')?.result };
}

test('search: 0 flights to the trip\'s airport → no bare "no plan": the result names it and the airport to ask about; no extra call', async () => {
  const d = lisbonWithAlt();
  const h = await search(d, await lisbonBrief());
  assert.equal(h.calls.length, 1, 'nothing searched before the traveler says yes');
  assert.equal(h.result.plans.length, 0);
  assert.deepEqual(h.result.no_flights.tried, [{ airport: 'LIS', city: 'Lisbon' }]);
  assert.deepEqual(h.result.no_flights.options.map((o: any) => o.airport), ['XLS']);
});

test('search after Yes: ONE request to the other airport (no retry, no extra calls); plans carry the switch; the note, summary and Book say it', async () => {
  const d = lisbonWithAlt();
  let b: any = setBriefField(await lisbonBrief(), 'no_flights', ['LIS'], d.places);
  b = answerAiQuestion(b, nfQ(b), 0, d.places);
  const h = await search(d, b);
  assert.deepEqual(h.calls.map((c) => c.destination), ['XLS'], 'one Ignav request');
  assert.ok(h.result.plans.length > 0, 'plans, so the hotels were searched (in Lisbon)');
  assert.deepEqual(h.result.airport_switch, { place: 'Lisbon', tried: [{ airport: 'LIS', city: 'Lisbon' }], flights_to: { airport: 'XLS', city: 'Setúbal', minutes: 45, mode: 'car' }, ride: 'about 45 min by car (AI estimate)' });
  assert.equal(airportSwitchText(h.result.airport_switch), 'No flights reach Lisbon (LIS) on these dates; these fly to Setúbal (XLS), about 45 min by car (AI estimate).');
  const li: any = layoutInput(h.result, b);
  assert.deepEqual(li.airport_switch, { place: 'Lisbon', tried: ['Lisbon (LIS)'], flights_to: 'Setúbal (XLS)', ride: 'about 45 min by car (AI estimate)' });
  assert.match((layoutSchema().properties as any).closest_note.description, /airport_switch/);
  const plan = { ...h.result.plans[0], flight: { ...h.result.plans[0].flight, directions: h.result.plans[0].flight.directions.map((x: any, i: number) => (i === 0 ? { ...x, to: 'XLS' } : x)) } };
  const blocks = handoffBlocks(plan, { brief: b, places: d.places, airports: d.airports, now: NOW });
  assert.deepEqual(blocks[0].lines[0], { label: 'Lands', text: 'This flight lands in Setúbal, not Lisbon.', sub: 'Lisbon is about 45 min by car away (AI estimate)' });
});
