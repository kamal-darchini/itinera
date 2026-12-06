// Roadmap "Now" #1: codeshare twins as one card. tests/recorded/ignav-nyc-bcn-nonstop.json (one live call, FLIGHT-1) has
// 13 nonstop round trips that are 3 sets of planes: Delta's JFK 19:05 sold as Virgin Atlantic, Air France and KLM; American's
// JFK 20:05 sold as American, British Airways and Iberia (Ignav names American as the operator on the BA and IB sales); United's
// EWR 18:30 sold as United and Lufthansa. No call here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapIgnavItinerary } from '../../lib/providers/ignav.ts';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { mergeCodeshares, planeKey, alsoSoldText } from '../../src/curation/codeshare.js';
import { previewFlights } from '../../src/curation/engine.js';
import { flightCard } from '../../src/curation/mix.js';
import { data, recorded, lisbonBrief } from './helpers.ts';

const NONSTOPS = recorded('ignav-nyc-bcn-nonstop.json');

async function setup() {
  const brief: any = await lisbonBrief();
  const raws = NONSTOPS.itineraries.map((it: any) => mapIgnavItinerary(it, brief, NONSTOPS.observed_at));
  const flights = raws.map((r: any) => normalizeFlight(r, brief, data.config, data.airports));
  return { brief, raws, flights };
}
const depOf = (f: any) => `${f.directions[0].from} ${f.directions[0].dep.slice(11, 16)}`;

test('codeshare · the same planes sold under several airlines become one flight each, at the cheapest fare', async () => {
  const { flights } = await setup();
  const merged = mergeCodeshares(flights);
  const single = merged.filter((f: any) => f.ticketing === 'single');
  // One card per plane pair among the single-ticket sales.
  const deps = single.map(depOf);
  assert.equal(new Set(deps).size, deps.length, `each plane once: ${deps.join(', ')}`);
  const delta = merged.find((f: any) => depOf(f) === 'JFK 19:05')!;
  assert.equal(delta.total, Math.min(...flights.filter((f: any) => depOf(f) === 'JFK 19:05').map((f: any) => f.total)), 'the cheaper fare is the one priced');
  assert.equal(delta.directions[0].segments[0].flight_no, 'VS 3888', 'and the one booked');
  assert.deepEqual([...delta.also_sold_as].sort(), ['Air France', 'KLM']);
  assert.equal(delta.twin_ids.length, 2);
  assert.ok(merged.length < flights.length);
});

test('codeshare · the card says "also sold as", the rest of it is the cheapest sale', async () => {
  const { brief, flights } = await setup();
  const delta = mergeCodeshares(flights).find((f: any) => depOf(f) === 'JFK 19:05')!;
  const card = flightCard(delta, { brief, config: data.config, now: Date.parse(NONSTOPS.observed_at) });
  assert.match(card.airline, /^Virgin Atlantic/);
  assert.equal(card.also, 'also sold as Air France and KLM');
  assert.equal(alsoSoldText({ also_sold_as: ['United'] }), 'also sold as United');
  assert.equal(alsoSoldText({}), '');
});

test('codeshare · different times, cabin or ticketing, the same sale twice, or two named operators that differ, stay separate', async () => {
  const { flights } = await setup();
  const a = flights.find((f: any) => f.directions[0].segments[0].flight_no === 'AA 66' && f.directions[1].segments[0].flight_no === 'AA 67')!;
  const b = flights.find((f: any) => f.directions[0].segments[0].flight_no === 'BA 1556' && f.directions[1].segments[0].flight_no === 'BA 1557')!;
  assert.equal(planeKey(a), planeKey(b), 'same planes');
  assert.equal(mergeCodeshares([a, b]).length, 1, 'BA names American as operator; the AA sale names none: twins');
  const op = (f: any, name: string) => ({ ...f, directions: f.directions.map((d: any) => ({ ...d, segments: d.segments.map((s: any) => ({ ...s, operating: name })) })) });
  assert.equal(mergeCodeshares([op(a, 'American Airlines'), op(b, 'Iberia')]).length, 2, 'two named operators that differ');
  const later = { ...b, directions: [{ ...b.directions[0], segments: [{ ...b.directions[0].segments[0], dep: '2027-01-15T20:10:00' }] }, b.directions[1]] };
  assert.equal(mergeCodeshares([a, later]).length, 2, 'another time');
  assert.equal(mergeCodeshares([a, { ...b, provider_cabin: 'business' }]).length, 2, 'another cabin');
  assert.equal(mergeCodeshares([a, { ...b, ticketing: 'missing' }]).length, 2, 'another ticketing');
  assert.equal(mergeCodeshares([a, { ...a, id: 'a-flex', total: a.total + 90 }]).length, 2, 'the same flight numbers twice: two fares of one sale, both kept');
  const cached = { ...b, directions: b.directions.map((d: any) => ({ ...d, connections_known: false })) };
  assert.equal(mergeCodeshares([cached, { ...cached, id: 'x' }]).length, 2, 'cached fares without the flights are never merged');
});

test('codeshare · the flights the plans see (and count) are merged once, in the engine', async () => {
  const { brief, raws } = await setup();
  const pv = previewFlights({ brief, config: data.config, airports: data.airports, now: Date.parse(NONSTOPS.observed_at), flights: raws });
  assert.ok(pv.flights.length < raws.length, `${pv.flights.length} of ${raws.length}`);
  const deps = pv.flights.filter((f: any) => f.ticketing === 'single').map(depOf);
  assert.equal(new Set(deps).size, deps.length);
});
