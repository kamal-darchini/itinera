// NOAIR-4 (live on `next` rev 00259, 2026-12-07): "Zaragoza, Spain" not learned: airport_too_far (its big-airport
// alternatives, Madrid and Barcelona, are ~260–270 km away, and the whole place failed), and Toulon filed as having no
// airport (searched SEA→NCE without trying TLN). Kamal's rule: a place with its own airport, even a small one, is searched
// first; the airport question comes only after no flights are found. Stubs only: no paid call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, citySchema, learnCities, staleLearned, resetLearnedForTests, AIR_V } from '../../lib/places-learned.ts';
import { briefFacts } from '../../lib/ask/snapshot.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { flightAirportOf, altAirportsOf } from '../../src/curation/airport.js';
import { toTrip, tripShape } from '../../src/trip/model.js';
import { gatewayOf } from '../../src/curation/prefs.js';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const DAY = '2026-11-16';
const ZARAGOZA = {
  found: true, ask: '', name: 'Zaragoza', country: 'ES', own_airport: true, airport: 'ZAZ', airport_city: 'Zaragoza', search_code: '', airport_tz: 'Europe/Madrid', airport_lat: 41.6662, airport_lng: -1.0415,
  ground_minutes: 0, ground_mode: 'none',
  other_airports: [
    { airport: 'MAD', city: 'Madrid', country: 'ES', tz: 'Europe/Madrid', lat: 40.4983, lng: -3.5676, minutes: 90, mode: 'train', why: 'big hub, many routes' },
    { airport: 'BCN', city: 'Barcelona', country: 'ES', tz: 'Europe/Madrid', lat: 41.2974, lng: 2.0833, minutes: 100, mode: 'train', why: 'big international airport' },
  ],
  center: 'Casco Antiguo', center_lat: 41.6545, center_lng: -0.8790, center_aliases: ['old town'], areas: [{ name: 'Casco Antiguo', lat: 41.6545, lng: -0.879 }], aliases: ['zaragoza', 'saragossa'], region: 'Europe',
};
const TOULON = {
  found: true, ask: '', name: 'Toulon', country: 'FR', own_airport: true, airport: 'TLN', airport_city: 'Toulon', search_code: '', airport_tz: 'Europe/Paris', airport_lat: 43.0973, airport_lng: 6.146,
  ground_minutes: 0, ground_mode: 'none',
  other_airports: [
    { airport: 'NCE', city: 'Nice', country: 'FR', tz: 'Europe/Paris', lat: 43.6584, lng: 7.2159, minutes: 90, mode: 'car', why: 'big international airport' },
    { airport: 'MRS', city: 'Marseille', country: 'FR', tz: 'Europe/Paris', lat: 43.4393, lng: 5.2214, minutes: 60, mode: 'car', why: 'hub with European links' },
  ],
  center: 'Le Mourillon', center_lat: 43.1242, center_lng: 5.928, center_aliases: [], areas: [{ name: 'Le Mourillon', lat: 43.1076, lng: 5.9397 }], aliases: ['toulon'], region: 'Europe',
};
const CINQUE = {
  found: true, ask: '', name: 'Cinque Terre', country: 'IT', own_airport: false, airport: 'PSA', airport_city: 'Pisa', search_code: '', airport_tz: 'Europe/Rome', airport_lat: 43.6839, airport_lng: 10.3927,
  ground_minutes: 75, ground_mode: 'train', other_airports: [{ airport: 'GOA', city: 'Genoa', country: 'IT', tz: 'Europe/Rome', lat: 44.4133, lng: 8.8375, minutes: 90, mode: 'train', why: 'closest' }],
  center: 'Vernazza', center_lat: 44.135, center_lng: 9.6847, center_aliases: [], areas: [], aliases: ['cinque terre'], region: 'Europe',
};
const BERLIN = { airport: 'BER', city: 'Berlin', country: 'DE', tz: 'Europe/Berlin', lat: 52.3667, lng: 13.5033, minutes: 120, mode: 'car', why: 'x' };
const PARIS = { airport: 'CDG', city: 'Paris', country: 'FR', tz: 'Europe/Paris', lat: 49.0097, lng: 2.5479, minutes: 200, mode: 'train', why: 'big hub' }; // ~900 km from Zaragoza
const withPlace = (raw: any, name: string) => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(raw, name);
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { [c.city.airport]: c.airport, ...placeAirports(c.city) } });
  return { d, key: c.key };
};
beforeEach(() => resetLearnedForTests());

test('the template: a small own airport counts (Toulon TLN, Zaragoza ZAZ); others are judged by ground time, about 4 hours', () => {
  const p: any = citySchema().properties;
  assert.match(p.own_airport.description, /even a small one/);
  assert.match(p.own_airport.description, /Toulon TLN, Zaragoza ZAZ/);
  assert.match(p.airport.description, /always its own airport, even when small/);
  assert.match(p.other_airports.items.properties.minutes.description, /about 4 hours/, 'reach is the AI\'s judgment, said in the template');
  assert.doesNotMatch(p.found.description, /150 km/);
});

test('Zaragoza: learned with its own ZAZ, searched first; Madrid and Barcelona (~260–270 km) kept as alternatives', () => {
  const c: any = checkCity(ZARAGOZA, 'Zaragoza, Spain');
  assert.ok(!c.error, c.error);
  assert.deepEqual([c.city.airport, c.city.own_airport, c.city.no_airport, c.city.air_v], ['ZAZ', true, undefined, AIR_V]);
  assert.deepEqual(c.city.alt_airports.map((o: any) => [o.airport, o.minutes, o.mode]), [['MAD', 90, 'train'], ['BCN', 100, 'train']]);
  const { d, key } = withPlace(ZARAGOZA, 'Zaragoza');
  const b = parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY);
  assert.equal(b.destination.value, key);
  assert.equal(flightAirportOf(b, d.places, d.airports).airport, 'ZAZ', 'its own airport is searched first');
  assert.equal(tripShape(toTrip(b, d.places)), '1-city', 'trip model: not a no-airport place');
  assert.deepEqual(altAirportsOf(b, d.places, d.airports).map((o: any) => o.airport), ['MAD', 'BCN'], 'kept for the no-flights question');
});

test('Toulon: TLN own, searched first; NCE and MRS kept for the no-flights question', () => {
  const { d } = withPlace(TOULON, 'Toulon');
  const b = parseTrip('Seattle to Toulon, May 13 to 22 2027, 2 adults', d.places, DAY);
  assert.equal(d.places.cities.toulon.no_airport, undefined);
  assert.equal(flightAirportOf(b, d.places, d.airports).airport, 'TLN');
  assert.equal(tripShape(toTrip(b, d.places)), '1-city');
  assert.deepEqual(altAirportsOf(b, d.places, d.airports).map((o: any) => o.airport), ['NCE', 'MRS']);
});

test('Cinque Terre: no airport, flights to PSA, the question before the search as before', () => {
  const { d } = withPlace(CINQUE, 'Cinque Terre');
  const c = d.places.cities.cinque_terre;
  assert.deepEqual([c.own_airport, c.no_airport.options.map((o: any) => o.airport)], [false, ['PSA', 'GOA']]);
  const b = parseTrip('Seattle to Cinque Terre, March 3 to 10 2027, 2 adults', d.places, DAY);
  assert.equal(flightAirportOf(b, d.places, d.airports).airport, 'PSA');
});

test('no distance rule (Kamal: the AI owns it): a far alternative is kept; a malformed one is dropped alone; the place is kept', () => {
  const c: any = checkCity({ ...ZARAGOZA, other_airports: [PARIS, ZARAGOZA.other_airports[0]] }, 'Zaragoza');
  assert.ok(!c.error, c.error);
  assert.deepEqual(c.city.alt_airports.map((o: any) => [o.airport, o.minutes]), [['CDG', 200], ['MAD', 90]], 'the AI judged them; code keeps its picks');
  const bad: any = checkCity({ ...ZARAGOZA, other_airports: [{ ...BERLIN, tz: 'Mars/Base' }, { ...BERLIN, airport: 'berl' }, ZARAGOZA.other_airports[1]] }, 'Zaragoza');
  assert.deepEqual([bad.city.airport, bad.city.alt_airports.map((o: any) => o.airport)], ['ZAZ', ['BCN']]);
  // A place with none may fly in from a bigger airport ~250 km away, as the AI says.
  const zNone: any = checkCity({ ...ZARAGOZA, own_airport: false, airport: 'MAD', airport_lat: 40.4983, airport_lng: -3.5676, ground_minutes: 90, ground_mode: 'train', other_airports: [] }, 'Zaragoza');
  assert.deepEqual([zNone.city.airport, zNone.city.no_airport.options[0].minutes], ['MAD', 90]);
  // Shape is still checked: a code in the wrong format fails the place's own airport.
  assert.equal((checkCity({ ...ZARAGOZA, airport: 'zaz' }, 'Zaragoza') as any).error, 'bad_airport');
});

test('Toulon filed as having no airport is looked up once more, keeps its key, and is then searched at TLN', async () => {
  const { d } = withPlace({ ...TOULON, own_airport: false, airport: 'NCE', airport_city: 'Nice', airport_lat: 43.6584, airport_lng: 7.2159, ground_minutes: 90, ground_mode: 'car', other_airports: [TOULON.other_airports[1]] }, 'Toulon');
  delete d.places.cities.toulon.air_v; // filed before this template
  assert.equal(staleLearned(d.places.cities.toulon), true);
  let calls = 0;
  const f = fakeFetch([{ match: (u) => u.includes('anthropic.com'), respond: (_u, init) => {
    if (JSON.parse(init.body).messages[0].content.startsWith('Country:')) return { status: 500, body: {} };
    calls++;
    return { body: { content: [{ type: 'text', text: JSON.stringify(TOULON) }], usage: { input_tokens: 400, output_tokens: 300 }, stop_reason: 'end_turn' } };
  } }]);
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const deps = { settings, budget, store, fetch: f.fn as any, data: d };
  const l = await learnCities(['Toulon'], deps);
  assert.deepEqual([calls, l.keys], [2, { toulon: 'toulon' }]); // PLACES-3: fast pass + its airports refined in the background
  assert.deepEqual([d.places.cities.toulon.airport, d.places.cities.toulon.no_airport], ['TLN', undefined]);
  await learnCities(['Toulon'], deps);
  assert.equal(calls, 2, 'once');
  const b = parseTrip('Seattle to Toulon, May 13 to 22 2027, 2 adults', d.places, DAY);
  assert.equal(flightAirportOf(b, d.places, d.airports).airport, 'TLN');
});

test('a place filed with its own airport and no alternatives, or already on this template, costs nothing again', () => {
  assert.equal(staleLearned({ learned: true, own_airport: true, alt_airports: [] }), false);
  assert.equal(staleLearned({ learned: true, own_airport: false, alt_airports: [], air_v: AIR_V }), false);
  assert.equal(staleLearned({ learned: true, own_airport: false, alt_airports: [] }), true);
  assert.equal(staleLearned({ name: 'Lisbon', airport: 'LIS' }), false, 'hand-entered places are never looked up');
});

test('chat: "which is closer to Zaragoza?" is answered from the stored ground times, before any search', () => {
  const { d } = withPlace(ZARAGOZA, 'Zaragoza');
  const b = parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY);
  const f: any = briefFacts(b, d.places);
  assert.equal(f.own_airport_searched_first, 'ZAZ');
  assert.deepEqual(f.bigger_airports_nearby.map((o: any) => [o.airport, o.ride_minutes_ai_estimate]), [['Madrid (MAD)', 90], ['Barcelona (BCN)', 100]]);
  assert.equal(f.place_has_no_airport, undefined);
  // After no flights to ZAZ the no-flights facts take over (as NOAIR-2).
  const after: any = briefFacts({ ...b, no_flights: ['ZAZ'] }, d.places);
  assert.equal(after.bigger_airports_nearby, undefined);
});

test('after no flights to ZAZ, picking Madrid (~260 km, the AI\'s pick) works: flights to MAD, hotels stay in Zaragoza', () => {
  const { d, key } = withPlace(ZARAGOZA, 'Zaragoza');
  const b = parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY);
  const mad = d.places.cities[key].alt_airports[0];
  const g = gatewayOf({ ...b, no_flights: ['ZAZ'], gateway: { ...mad, for: key } }, d.places);
  assert.deepEqual([g && g.airport, g && g.minutes, g && g.mode], ['MAD', 90, 'train']);
  assert.equal(b.destination.value, key);
});
