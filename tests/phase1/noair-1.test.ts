// NOAIR-1 (Kamal: "if a location traveler searches does not have an airport, find the closest airport, ask traveler if
// that airport works, but keep the hotel in the city/location the traveler requested"). The place lookup says whether a
// place has an airport of its own (stubbed with a plausible reply); the trip check asks before any search; flights go to
// the airport chosen, hotels stay in the place; the plan says the transfer as the AI's estimate. Stubs only.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, learnCities, learnedIn, citySchema, resetLearnedForTests } from '../../lib/places-learned.ts';
import { ignavRequest } from '../../lib/providers/ignav.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { briefFacts } from '../../lib/ask/snapshot.ts';
import { parseTrip, answerAiQuestion, setBriefField } from '../../src/intake/parse.js';
import { gatewayOf } from '../../src/curation/prefs.js';
import { transferLine, transferText } from '../../src/curation/handoff.js';
import { groundText, airportQuestion } from '../../src/curation/airport.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const DAY = '2026-11-16';
const CINQUE = {
  found: true, ask: '', name: 'Cinque Terre', country: 'IT', own_airport: false, airport: 'PSA', airport_city: 'Pisa', search_code: '', airport_tz: 'Europe/Rome', airport_lat: 43.6839, airport_lng: 10.3927,
  ground_minutes: 75, ground_mode: 'train',
  other_airports: [
    { airport: 'GOA', city: 'Genoa', country: 'IT', tz: 'Europe/Rome', lat: 44.4133, lng: 8.8375, minutes: 90, mode: 'train' },
    { airport: 'JFK', city: 'New York', country: 'US', tz: 'Mars/Olympus', lat: 40.6413, lng: -73.7781, minutes: 60, mode: 'car' }, // malformed (no real zone): dropped
  ],
  center: 'Vernazza', center_lat: 44.135, center_lng: 9.6847, center_aliases: [], areas: [{ name: 'Monterosso', lat: 44.1461, lng: 9.6548 }], aliases: ['cinque terre'], region: 'Europe',
};
const withCinque = () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(CINQUE, 'Cinque Terre');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { PSA: c.airport, ...placeAirports(c.city) } });
  return d;
};
const trip = (d: any) => parseTrip('Seattle to Cinque Terre, March 3 to 10 2027, 2 adults', d.places, DAY);
const q = (b: any, id: string) => b.questions.find((x: any) => x.id === id);
beforeEach(() => resetLearnedForTests());

test('the lookup template asks whether the place has its own airport, the ground time and the others; code checks them', () => {
  const p: any = citySchema().properties;
  assert.match(p.own_airport.description, /Cinque Terre, Hallstatt, Banff/);
  assert.match(p.airport.description, /best one for a traveler flying in from far away/); // ASK-1
  assert.deepEqual(p.other_airports.items.required, ['airport', 'city', 'country', 'tz', 'lat', 'lng', 'minutes', 'mode', 'why']); // NOAIR-3: why
  const c: any = checkCity(CINQUE, 'Cinque Terre');
  assert.equal(c.city.own_airport, false);
  assert.deepEqual(c.city.no_airport.options.map((o: any) => [o.airport, o.city, o.minutes, o.mode]), [['PSA', 'Pisa', 75, 'train'], ['GOA', 'Genoa', 90, 'train']], 'a malformed "other" airport is dropped');
  assert.equal(groundText(c.city.no_airport.options[0]), 'about 1h 15m by train');
  // A place with its own airport, or a reply in the older shape, is as before: nothing to ask.
  const lis: any = checkCity({ ...CINQUE, name: 'Funchal', own_airport: true, ground_minutes: 0, ground_mode: 'none', other_airports: [] }, 'Funchal');
  assert.deepEqual([lis.city.own_airport, lis.city.no_airport], [true, undefined]);
  const old: any = checkCity({ ...CINQUE, own_airport: undefined }, 'Cinque Terre');
  assert.deepEqual([old.city.own_airport, old.city.no_airport], [true, undefined]);
  // Ground times of the wrong shape are not shown.
  const odd: any = checkCity({ ...CINQUE, ground_minutes: 7.5, ground_mode: 'rocket' }, 'Cinque Terre');
  assert.equal(groundText(odd.city.no_airport.options[0]), '');
});

test('the trip check asks before any search: Yes keeps Pisa for the flights, the hotels stay in Cinque Terre', () => {
  const d = withCinque();
  const b = trip(d);
  assert.equal(b.destination.value, 'cinque_terre');
  const air = q(b, 'ai:airport');
  // ASK-1: every airport the AI offers, in its order, each with its ride time, one tap each.
  assert.equal(air.text, 'Cinque Terre has no airport. Airports nearby, best first: Pisa (PSA), about 1h 15m by train; Genoa (GOA), about 1h 30m by train. Which should I search?');
  assert.deepEqual(air.options.map((o: any) => o.label), ['Pisa (PSA) · 1h 15m', 'Genoa (GOA) · 1h 30m']);
  assert.deepEqual([air.title, air.ask_as], ['Cinque Terre has no airport', 'chat'], 'no ask_as from the AI: asked in the chat');
  const yes = answerAiQuestion(b, air, 0, d.places);
  assert.equal(q(yes, 'ai:airport'), undefined, 'answered: not asked again');
  assert.deepEqual([yes.gateway.airport, yes.gateway.for, yes.gateway.minutes], ['PSA', 'cinque_terre', 75]);
  const v = validateBrief(yes, d.places, DAY);
  assert.equal(gatewayOf(v, d.places).airport, 'PSA');
  assert.equal(ignavRequest(v, d.places).destination, 'PSA');
  assert.equal(v.anchor.value, 'Vernazza', 'hotels are searched around the place asked');
});

test('the AI\'s second airport, Genoa, is picked: flights to GOA, the plan says the ride as the AI\'s estimate', () => {
  const d = withCinque();
  const b = trip(d);
  const genoa = answerAiQuestion(b, q(b, 'ai:airport'), 1, d.places);
  assert.equal(airportQuestion(genoa, d.places), null);
  const v = validateBrief(genoa, d.places, DAY);
  assert.equal(ignavRequest(v, d.places).destination, 'GOA');
  assert.equal(v.airport_other, undefined);
  const t = transferLine('GOA', { name: 'Hotel Vernazza', lat: 44.135, lng: 9.6847 }, '2027-03-04T10:00', { brief: v, places: d.places, airports: d.airports });
  assert.equal(transferText(t), 'Genoa (GOA) → Cinque Terre, about 1h 30m by train (AI estimate)');
  // Another place drops the choice; the same place keeps it.
  assert.equal(setBriefField(v, 'destination', 'lisbon', d.places).gateway, undefined);
  assert.equal(setBriefField(v, 'destination', 'cinque_terre', d.places).gateway.airport, 'GOA');
});

test('a place with its own airport is exactly as today: no question, no gateway, the straight-line transfer', () => {
  const d = withCinque();
  const b = parseTrip('Seattle to Lisbon, March 3 to 10 2027, 2 adults', d.places, DAY);
  assert.equal(q(b, 'ai:airport'), undefined);
  const v = validateBrief(b, d.places, DAY);
  assert.deepEqual([v.gateway, gatewayOf(v, d.places), ignavRequest(v, d.places).destination], [undefined, null, 'LIS']);
  const t: any = transferLine('LIS', { name: 'H', area: 'Baixa', lat: 38.711, lng: -9.137 }, '2027-03-04T10:00', { brief: v, places: d.places, airports: d.airports });
  assert.match(t.line, /in a straight line/);
  assert.deepEqual((briefFacts(v, d.places) as any).place_has_no_airport, undefined);
  // A gateway pasted onto a Lisbon trip is not used.
  const forged = validateBrief({ ...b, gateway: { airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.24, lng: -8.68, for: 'lisbon' } }, d.places, DAY);
  assert.equal(ignavRequest(forged, d.places).destination, 'LIS');
});

test('typed answers go through the chat: "Genoa" applies at once before the search; an airport they name is taken at any distance', async () => {
  const d = withCinque();
  const b = trip(d);
  const settings = liveSettings();
  const ctx = (brief: any) => ({ brief, data: d, settings, budget: budgetFor(settings).budget, fetch: fakeFetch([]).fn, onePage: true, screen: 'trip', log: [], changes: [], actions: [] as any[], proposal: null, store: new MemoryStore(), now: () => 0 } as any);
  const c = ctx(b);
  const o: any = await runTool('propose_brief_change', { flights_to_airport: 'Genoa' }, c);
  assert.equal(o.content.applied, true);
  assert.deepEqual(o.content.changes, ['Flights to the closest airport → Genoa (GOA)']);
  assert.equal(c.actions[0].ops[0].field, 'flight_airport');
  const after = setBriefField(b, 'flight_airport', c.actions[0].ops[0].value, d.places);
  assert.equal(ignavRequest(validateBrief(after, d.places, DAY), d.places).destination, 'GOA');
  // A typed yes to the airport offered settles it too.
  const y: any = await runTool('propose_brief_change', { flights_to_airport: 'PSA' }, ctx(b));
  assert.deepEqual(y.content.changes, ['Flights to the closest airport → Pisa (PSA)']);
  // No distance rule (2026-12-07): an airport they name is the AI's and their call, so Lisbon is taken as named.
  const far: any = await runTool('propose_brief_change', { flights_to_airport: 'Lisbon' }, ctx(b));
  assert.notEqual(far.is_error, true);
  assert.match(JSON.stringify(far.content.changes), /LIS/);
  // Words that are no airport we know change nothing; the model offers the AI's airports.
  const none: any = await runTool('propose_brief_change', { flights_to_airport: 'Atlantis' }, ctx(b));
  assert.equal(none.is_error, true);
  assert.match(none.content.error || JSON.stringify(none.content), /Pisa \(PSA\), Genoa \(GOA\)/);
  // The chat knows the two facts apart.
  const f: any = briefFacts(b, d.places);
  assert.deepEqual([f.place_has_no_airport, f.hotels_searched_in, f.flights_go_to], [true, 'Cinque Terre', 'PSA']);
});

test('a place learned before this template is looked up once more and keeps its key; its airports reach the page', async () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  d.places.cities.cinque_terre = { name: 'Cinque Terre', airport: 'PSA', country: 'IT', aliases: ['cinque terre'], anchor: 'Vernazza', anchor_lat: 44.135, anchor_lng: 9.6847, learned: true };
  d.airports.PSA = { city: 'Pisa', country: 'IT', tz: 'Europe/Rome', lat: 43.6839, lng: 10.3927 };
  let calls = 0;
  const f = fakeFetch([{ match: (u) => u.includes('anthropic.com'), respond: (_u, init) => {
    const first = JSON.parse(init.body).messages[0].content;
    if (first.startsWith('Country:')) return { status: 500, body: {} };
    calls++;
    return { body: { content: [{ type: 'text', text: JSON.stringify(CINQUE) }], usage: { input_tokens: 400, output_tokens: 300 }, stop_reason: 'end_turn' } };
  } }]);
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const deps = { settings, budget, store, fetch: f.fn as any, data: d };
  const l = await learnCities(['Cinque Terre'], deps);
  // PLACES-3: 2 = the fast pass, and the deep pass that refines its airport choices in the background.
  assert.deepEqual([calls, l.keys, l.failed], [2, { 'cinque terre': 'cinque_terre' }, []]);
  assert.equal(d.places.cities.cinque_terre.no_airport.options[1].airport, 'GOA');
  assert.ok(learnedIn(d).airports.GOA, 'the other airport goes to the page with the place');
  await learnCities(['Cinque Terre'], deps);
  assert.equal(calls, 2, 'once per place');
});

test('2 cities: no question (one destination for now); the plan still says the ride from the AI\'s airport', () => {
  const d = withCinque();
  const b: any = { destination: { value: 'lisbon' }, cities: [{ value: 'lisbon' }, { value: 'cinque_terre' }], ai_answered: [] };
  assert.equal(airportQuestion(b, d.places), null);
  const t = transferLine('PSA', { name: 'H', lat: 44.135, lng: 9.6847 }, '2027-03-08T23:30', { brief: b, places: d.places, airports: d.airports }, 'cinque_terre');
  assert.equal(transferText(t), 'Pisa (PSA) → Cinque Terre, about 1h 15m by train (AI estimate)');
  assert.equal(t!.late, true);
});
