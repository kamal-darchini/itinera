// FLIGHT-1 (Kamal, live: "NYC to Barcelona Jan 15–18 has 2 direct flights, but the app couldn't find them"). The stored
// run (f5435302, 2026-11-23 03:21) kept all 33 of Ignav's itineraries, and every one was one-stop (30 ITA via Rome, 3 Air Europa) from $1,470:
// none of our checks dropped a nonstop, Ignav never sent one. Asked with max_stops 0 (tests/recorded/ignav-nyc-bcn-nonstop.json,
// one live call) the same route has 13 (UA 120 EWR, AA 66 JFK, BA, IB, …) from $1,530. So Ignav's max_stops-1 answer is a
// capped set of the cheapest fares; when the traveler wants nonstops and it has none, one more call asks for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignavFlights } from '../../lib/providers/ignav.ts';
import { data, NOW, recorded, liveSettings, budgetFor, fakeFetch, lisbonBrief } from './helpers.ts';

const NONSTOPS = recorded('ignav-nyc-bcn-nonstop.json');
const ONE_STOP = recorded('ignav-sea-lis.json');

async function run(o: { nonstop?: boolean; first?: any }) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const bodies: any[] = [];
  const f = fakeFetch([{ match: (u) => /ignav\.com\/api\/fares\/round-trip/.test(u), respond: async (_u, init) => {
    const b = JSON.parse(init.body);
    bodies.push(b);
    return { body: b.max_stops === 0 ? NONSTOPS : (o.first || ONE_STOP) };
  } }]);
  const brief: any = await lisbonBrief();
  if (o.nonstop) brief.toggles = { ...brief.toggles, nonstop_only: { on: true, strength: 'soft', mark: 'read' } };
  const flights = await ignavFlights('test-ig').search(brief, { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data: { ...data, hotelsPerCall: 50 } } as any);
  return { flights, bodies };
}

test('FLIGHT-1 · a nonstop wish and no nonstop in the first answer: one more call with max_stops 0, its nonstops join', async () => {
  const r = await run({ nonstop: true });
  assert.equal(r.bodies.length, 2);
  assert.equal(r.bodies[0].max_stops, 1);
  assert.equal(r.bodies[1].max_stops, 0);
  const nonstop = r.flights.filter((f: any) => f.directions.every((d: any) => d.segments.length === 1));
  assert.equal(nonstop.length, NONSTOPS.itineraries.length);
  assert.ok(nonstop.some((f: any) => f.directions[0].segments[0].flight_no === 'UA 120'), 'United from Newark');
  assert.equal(r.flights.length, ONE_STOP.itineraries.length + NONSTOPS.itineraries.length, 'nothing twice');
});

test('FLIGHT-1 · the stored run: Ignav sent 33 itineraries, all one-stop (30 ITA, 3 Air Europa); no nonstop was dropped by our checks', () => {
  const run = recorded('run-nyc-bcn-flights.json');
  assert.equal(run.counts.flights.looked, 33);
  assert.equal(run.flights.length, 33, 'every itinerary Ignav sent was kept');
  assert.ok(run.flights.every((f: any) => f.directions.every((d: any) => d.segments.length === 2)), 'all one-stop');
});

test('FLIGHT-1 · no nonstop wish, or nonstops already there: one call, as before (no extra cost)', async () => {
  assert.equal((await run({})).bodies.length, 1);
  assert.equal((await run({ nonstop: true, first: NONSTOPS })).bodies.length, 1);
});
