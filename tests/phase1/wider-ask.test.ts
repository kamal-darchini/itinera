// #129 (Kamal, 2026-12-16, after "Highlands" was searched as Inverness with no word: "always ask"). A place the AI read
// as wider than one town (its reading: a region, a country, an island group, a park, a resort area) is asked about
// before any search: the reading, then its gateways with the AI's pick first and a short why; one tap picks; words go
// through the chat. Each wider stop of a 2+ stop trip is asked in turn. A city with its own airport goes straight on.
// Stubbed lookups only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports } from '../../lib/places-learned.ts';
import { validateBrief } from '../../lib/validate.ts';
import { ignavRequest } from '../../lib/providers/ignav.ts';
import { briefFacts } from '../../lib/ask/snapshot.ts';
import { parseTrip, answerAiQuestion, tripNeedsCheck } from '../../src/intake/parse.js';
import { gatewayOf } from '../../src/curation/prefs.js';
import { airportQuestion, widerStopOf } from '../../src/curation/airport.js';
import { data } from './helpers.ts';

const DAY = '2026-11-16';
const ap = (airport: string, city: string, lat: number, lng: number, minutes: number, mode: string, why: string) => ({ airport, city, country: 'GB', tz: 'Europe/London', lat, lng, minutes, mode, why });
/** The shape of a live answer for "Highlands" (2026-12-16), as a fixture. */
const HIGHLANDS = {
  kind: 'region', found: true, ask: '', name: 'Scottish Highlands', reading: 'A region: stay in Inverness, fly into Inverness',
  country: 'GB', own_airport: true, airport: 'INV', airport_city: 'Inverness', search_code: '', airport_tz: 'Europe/London', airport_lat: 57.5425, airport_lng: -4.0475,
  ground_minutes: 0, ground_mode: 'none', airport_why: '', airports_compared: '',
  other_airports: [ap('EDI', 'Edinburgh', 55.95, -3.3725, 240, 'train', 'often cheaper, many long-haul flights'), ap('GLA', 'Glasgow', 55.8719, -4.4331, 245, 'train', 'some long-haul flights')],
  airports_ask_as: 'popup', center: 'Inverness', center_lat: 57.4778, center_lng: -4.2247, center_aliases: [],
  areas: [{ name: 'Inverness', lat: 57.4778, lng: -4.2247 }], aliases: ['highlands', 'the highlands'], region: 'Europe', sure: true,
};
const withHighlands = (raw: any = HIGHLANDS) => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(raw, 'Highlands');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { [raw.airport]: c.airport, ...placeAirports(c.city) } });
  return d;
};
const q = (b: any, id: string) => b.questions.find((x: any) => x.id === id);

test('"Highlands": the question comes first, Inverness first, with the reading; nothing is searched until it is answered', () => {
  const d = withHighlands();
  const b = parseTrip('Seattle to Highlands, May 3 to 10 2027, 2 adults', d.places, DAY);
  assert.equal(b.destination.value, 'scottish_highlands');
  const air = q(b, 'ai:airport');
  assert.ok(air, 'asked before any search');
  assert.equal(air.title, 'Which airport for Scottish Highlands?');
  assert.equal(air.lead, 'A region: stay in Inverness, fly into Inverness. Pick where to fly in.');
  assert.equal(air.text, 'Which airport for Scottish Highlands? A region: stay in Inverness, fly into Inverness. Best first: Inverness (INV) · fly straight in; Edinburgh (EDI) · about 4h by train · often cheaper, many long-haul flights; Glasgow (GLA) · about 4h 05m by train · some long-haul flights.');
  assert.deepEqual(air.options.map((o: any) => [o.label, o.detail]), [['Inverness (INV)', 'Fly straight in'], ['Edinburgh (EDI) · 4h', 'By train · often cheaper, many long-haul flights'], ['Glasgow (GLA) · 4h 05m', 'By train · some long-haul flights']]);
  assert.equal(air.ask_as, 'popup', 'the AI chose how to ask');
  // The page starts a search only when nothing is left to check (app.js: !tripNeedsCheck): this trip waits.
  assert.equal(tripNeedsCheck(b), true);
  // Inverness (the AI's pick): no airport change, the question is done, flights go to INV.
  const inv = answerAiQuestion(b, air, 0, d.places);
  assert.deepEqual([q(inv, 'ai:airport'), inv.gateway, widerStopOf(inv, d.places)], [undefined, undefined, null]);
  assert.equal(ignavRequest(validateBrief(inv, d.places, DAY), d.places).destination, 'INV');
  // Edinburgh: flights to EDI, hotels stay in the Highlands.
  const edi = answerAiQuestion(b, air, 1, d.places);
  assert.equal(q(edi, 'ai:airport'), undefined);
  const v = validateBrief(edi, d.places, DAY);
  assert.deepEqual([gatewayOf(v, d.places).airport, ignavRequest(v, d.places).destination, v.anchor.value], ['EDI', 'EDI', 'Inverness']);
});

test('a wider place with no airport of its own: its gateways, the AI\'s first; the chat is told the page asks first', () => {
  const d = withHighlands({ ...HIGHLANDS, own_airport: false, airport_why: 'closest, fly straight in' });
  const b = parseTrip('Seattle to Highlands, May 3 to 10 2027, 2 adults', d.places, DAY);
  const air = q(b, 'ai:airport');
  assert.deepEqual(air.options.map((o: any) => o.label), ['Inverness (INV)', 'Edinburgh (EDI) · 4h', 'Glasgow (GLA) · 4h 05m']);
  assert.match((briefFacts(b, d.places) as any).airports_are, /asks which one before any search/);
  const picked = answerAiQuestion(b, air, 2, d.places);
  assert.deepEqual([q(picked, 'ai:airport'), picked.gateway.airport], [undefined, 'GLA']);
});

test('"Lisbon": a city with its own airport goes straight to the search, no question', () => {
  const d = withHighlands();
  const b = parseTrip('Seattle to Lisbon, May 3 to 10 2027, 2 adults', d.places, DAY);
  assert.equal(airportQuestion(b, d.places), null);
  assert.equal(b.questions.some((x: any) => String(x.ai || '').startsWith('airport')), false);
  assert.equal(tripNeedsCheck(b), false);
});

test('a trip of 2+ stops: each wider stop is asked; the pick flies that stop in and out there', () => {
  const d = withHighlands();
  const b = parseTrip('Seattle to Lisbon and Highlands, May 3 to 10 2027, 2 adults', d.places, DAY, { multiCity: true });
  assert.deepEqual(b.cities.map((c: any) => c.value), ['lisbon', 'scottish_highlands']);
  const air = q(b, 'ai:airport:scottish_highlands');
  assert.ok(air, 'the wider stop is asked');
  const edi = answerAiQuestion(b, air, 1, d.places);
  assert.equal(q(edi, 'ai:airport:scottish_highlands'), undefined);
  assert.deepEqual([edi.airport_for, edi.gateway.airport, edi.gateway.for], ['scottish_highlands', 'EDI', 'scottish_highlands']);
});
