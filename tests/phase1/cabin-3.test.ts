// CABIN-3 (Kamal, live 2026-12-02: Big Island from Seattle in Jan, premium economy → Ignav had 0 fares SEA→KOA, so no
// stay was searched and the trip had no plan, though economy flies the route nonstop). When the asked cabin brings back
// fewer than 3 fares, ONE more Ignav request in economy (the round trip, or that one leg), and the search goes on with
// those flights, said truthfully (each card says Economy; the result carries the fact; the AI's note says why and what next).
// Recorded fixtures and stubs only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { ignavFlights, CABIN_FALLBACK_MIN } from '../../lib/providers/ignav.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { layoutInput, layoutSchema, layoutSystemPrompt } from '../../lib/layout.ts';
import { checkLayout } from '../../src/curation/layout.js';
import { askSnapshot } from '../../lib/ask/snapshot.ts';
import { askSystemPrompt } from '../../lib/ask/schema.ts';
import { flightCabinLabel, cabinFallbackText } from '../../src/curation/cabin-label.js';
import { planCabins } from '../../src/ui/versions.js';
import { validateBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, NOW, TODAY, budgetFor, fakeFetch, liveSettings, recorded, lisbonBrief, providerRoutes } from './helpers.ts';

const RT = 'https://ignav.com/api/fares/round-trip';
const OW = 'https://ignav.com/api/fares/one-way';
const SEA_LIS = recorded('ignav-sea-lis.json');
const ENV = { ITINERA_FLIGHT_SOURCE: 'ignav' };
const cabinsAsked = (calls: any[], url: string) => calls.filter((c) => c.url === url).map((c) => JSON.parse(c.init.body).cabin_class);

/** Ignav round trips: economy = the recorded fares; the asked cabin = `n` of them, in that cabin (0 = none). */
function roundTrip(n: number) {
  return { match: (u: string) => u === RT, respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    if (b.cabin_class === 'economy') return { body: SEA_LIS };
    const its = Array.from({ length: n }, (_, i) => ({ ...SEA_LIS.itineraries[i % SEA_LIS.itineraries.length], cabin_class: b.cabin_class, ignav_id: `pe-${i}`, price: { amount: 3000 + i, currency: 'USD' } }));
    return { body: { ...SEA_LIS, itineraries: its } };
  } };
}

async function oneCity(cabin: string, n: number) {
  const settings = liveSettings(ENV);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([roundTrip(n), ...providerRoutes().filter((r) => !r.match(RT, {}))]);
  let t = NOW;
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => t++, newId: () => 'run-c3' };
  let brief: any = await lisbonBrief();
  if (cabin !== 'economy') brief = setBriefField(brief, 'cabin', cabin, data.places);
  const events: any[] = [];
  await runSearch(brief, {}, deps, (e) => events.push(e));
  const result = events.find((e) => e.type === 'result')?.result;
  return { calls: f.calls, result, brief, store, budget };
}

test('CABIN-3 · 1 city: premium economy has 0 fares → ONE economy request; plans are built, said as economy, with the fact', async () => {
  const h = await oneCity('premium_economy', 0);
  assert.deepEqual(cabinsAsked(h.calls, RT), ['premium_economy', 'economy'], 'one extra call, in economy');
  assert.ok(h.result && h.result.plans.length > 0, 'plans, so the stays were searched');
  assert.deepEqual(h.result.cabin_fallback, { asked_cabin: 'premium_economy', found: 0, fallback: 'economy', fallback_found: SEA_LIS.itineraries.length });
  for (const p of h.result.plans) {
    assert.equal(p.flight.provider_cabin, 'economy');
    assert.equal(flightCabinLabel(p.flight, h.brief), 'Economy', 'the card says the cabin it flies');
  }
  assert.deepEqual(planCabins({ flights: [h.result.plans[0].flight] }, h.brief), ['economy'], 'the trip strip says economy too');
  const step: any = (await h.store.getRun('run-c3'))!.steps.find((s: any) => s.step === 'flights');
  assert.equal(step.calls, 2);
  assert.equal(step.details.cabin_fallback.fallback_found, SEA_LIS.itineraries.length);
  assert.equal((await h.budget.usage()).calls_today.ignav, 2, 'both calls through the cost guard');
});

test('CABIN-3 · 1 city: economy asked → no extra call; enough premium fares → no extra call', async () => {
  const eco = await oneCity('economy', 0);
  assert.deepEqual(cabinsAsked(eco.calls, RT), ['economy']);
  assert.equal(eco.result.cabin_fallback, undefined);
  const pe = await oneCity('premium_economy', CABIN_FALLBACK_MIN);
  assert.deepEqual(cabinsAsked(pe.calls, RT), ['premium_economy']);
  assert.equal(pe.result.cabin_fallback, undefined);
});

test('CABIN-3 · the provider: only when the caller opts in (never the better-cabin search or a cabin tap); a few premium fares keep their cabin beside economy', async () => {
  const settings = liveSettings(ENV);
  const run = async (n: number, opts?: any) => {
    const { budget } = budgetFor(settings);
    const f = fakeFetch([roundTrip(n)]);
    const brief: any = setBriefField(await lisbonBrief(), 'cabin', 'business', data.places);
    const flights = await ignavFlights('test-ig').search(brief, { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data: { ...data, hotelsPerCall: 50 } } as any, opts);
    return { flights, asked: cabinsAsked(f.calls, RT) };
  };
  assert.deepEqual((await run(0)).asked, ['business'], 'no opt-in, no fallback');
  const facts: any[] = [];
  const r = await run(1, { onCabinFallback: (x: any) => facts.push(x) });
  assert.deepEqual(r.asked, ['business', 'economy']);
  assert.deepEqual(facts, [{ asked_cabin: 'business', found: 1, fallback: 'economy', fallback_found: SEA_LIS.itineraries.length }]);
  assert.deepEqual(r.flights.map((f: any) => f.cabin_class), ['business', ...SEA_LIS.itineraries.map(() => 'economy')]);
});

test('CABIN-3 · an economy request that fails is not retried and the search keeps what it had', async () => {
  const settings = liveSettings(ENV);
  const { budget } = budgetFor(settings);
  let economyTries = 0;
  const f = fakeFetch([{ match: (u: string) => u === RT, respond: (_u: string, init: any) => {
    if (JSON.parse(init.body).cabin_class === 'economy') { economyTries++; return { status: 503, body: {} }; }
    return { body: { ...SEA_LIS, itineraries: [] } };
  } }]);
  const brief: any = setBriefField(await lisbonBrief(), 'cabin', 'premium_economy', data.places);
  const facts: any[] = [];
  const flights = await ignavFlights('test-ig').search(brief, { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data: { ...data, hotelsPerCall: 50 } } as any, { onCabinFallback: (x: any) => facts.push(x) });
  assert.deepEqual([flights.length, economyTries, facts.length], [0, 1, 0]);
});

// ---- 2 cities: per leg -------------------------------------------------------------------------------------
const STUB = recorded('ignav-one-way-stub.json');
/** One-way legs: economy = the stub; the asked cabin = 3 per leg in that cabin, none on `noneOn`. */
function oneWay(noneOn: string[]) {
  return { match: (u: string) => u === OW, respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    const route = `${b.origin}>${b.destination}`;
    const its = (STUB[route] || { itineraries: [] }).itineraries;
    if (b.cabin_class === 'economy') return { body: { origin: b.origin, destination: b.destination, itineraries: its } };
    const asked = noneOn.includes(route) ? [] : Array.from({ length: 3 }, (_, i) => ({ ...its[i % its.length], cabin_class: b.cabin_class, ignav_id: `${route}-${b.cabin_class}-${i}`, price: { ...its[0].price, amount: Math.round(its[0].price.amount * 2) + i } }));
    return { body: { origin: b.origin, destination: b.destination, itineraries: asked } };
  } };
}

test('CABIN-3 · 2 cities: only the leg that came back empty gets one economy request; the fact names that leg', async () => {
  const env = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_ONE_PAGE: 'true' };
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([
    oneWay(['LIS>OPO']),
    { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
    { match: (u: string) => u === 'https://api.anthropic.com/v1/messages', respond: () => ({ status: 500, body: {} }) },
  ]);
  const deps = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW, newId: () => 'run-c3m' };
  const text = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
  let brief: any = setBriefField(setBriefField(parseTrip(text, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  brief = validateBrief(setBriefField(brief, 'cabin', 'premium_economy', data.places), data.places, TODAY, { multiCity: true });
  const events: any[] = [];
  await runSearch(brief, {}, deps, (e) => events.push(e));
  const result = events.find((e) => e.type === 'result').result;
  const legs = f.calls.filter((c) => c.url === OW).map((c) => { const b = JSON.parse(c.init.body); return `${b.origin}>${b.destination} ${b.cabin_class}`; });
  assert.deepEqual(legs.sort(), ['LIS>OPO economy', 'LIS>OPO premium_economy', 'OPO>SEA premium_economy', 'SEA>LIS premium_economy']);
  // The stub's Porto hotels miss the Ribeira check (fixture), so this asserts on the legs the plans are made from.
  assert.deepEqual(result.legs.map((l: any) => l.flights.length), [3, 1, 3], 'the empty leg has its economy flights');
  const fb = result.cabin_fallback;
  assert.equal(fb.legs.length, 1);
  assert.deepEqual([fb.asked_cabin, fb.found, fb.fallback, fb.legs[0].leg.from, fb.legs[0].leg.to], ['premium_economy', 0, 'economy', 'lisbon', 'porto']);
  assert.equal(flightCabinLabel(result.legs[1].flights[0], brief), 'Economy');
  assert.ok(result.legs[0].flights.every((f: any) => flightCabinLabel(f, brief) === 'Premium economy'));
  assert.match(cabinFallbackText(fb), /^No premium economy fares came back for one flight of this trip/);
  const input: any = layoutInput(result, brief);
  assert.deepEqual(input.cabin_fallback.legs, [{ from: 'lisbon', to: 'porto', found: 0, fallback_found: 1 }]);
});

// ---- The words: the AI decides them; the code's line only when the AI's note doesn't come ------------------
test('CABIN-3 · the layout and chat prompts carry the rule; the note is kept with cabin_fallback; the neutral line', async () => {
  const h = await oneCity('premium_economy', 0);
  const input: any = layoutInput(h.result, h.brief);
  assert.deepEqual(input.cabin_fallback, { asked_cabin: 'premium_economy', found: 0, fallback: 'economy', fallback_found: SEA_LIS.itineraries.length });
  assert.ok(input.plans.every((p: any) => p.cabin === 'economy'), 'the model sees which plans fly economy');
  const sys = layoutSystemPrompt();
  assert.match(sys, /cabin_fallback/);
  assert.match(sys, /extra-legroom seats are sold as economy/);
  assert.match(sys, /Never invent a fare/);
  assert.match(layoutSchema().properties.closest_note.description, /cabin_fallback/);
  const note = 'No premium economy fares came back for these dates, so these plans fly economy. Tap the cabin on the flights to check other cabins, or try other dates.';
  assert.equal((checkLayout as any)({ closest_note: note }, input).layout.closest_note, note);
  assert.equal((checkLayout as any)({ closest_note: note }, { ...input, cabin_fallback: undefined }).layout.closest_note, undefined, 'only with the fact');
  assert.equal((checkLayout as any)({ closest_note: 'Premium economy from $1,234 elsewhere.' }, input).layout.closest_note, undefined, 'never an invented fare');
  assert.match(cabinFallbackText(h.result.cabin_fallback), /^No premium economy fares came back for these dates, so economy fares are shown/);
  assert.match(cabinFallbackText({ asked_cabin: 'business', found: 2, fallback: 'economy', fallback_found: 5 }), /^Few business fares came back/);
  assert.equal(cabinFallbackText(null), '');
  // The page: above the first flight step, the AI's note when it landed, else the neutral line.
  const { closestNoteHtml }: any = await import('../../src/ui/app.js');
  assert.match(closestNoteHtml('mixf', null, { cabin_fallback: h.result.cabin_fallback, layout: {} }), /No premium economy fares came back/);
  assert.match(closestNoteHtml('mixf', null, { cabin_fallback: h.result.cabin_fallback, layout: { closest_note: note } }), /Tap the cabin on the flights/);
  assert.equal(closestNoteHtml('mixf', null, { layout: { closest_note: note } }), '', 'no fact, no note');
  // The chat: the fact in the snapshot, the rule in the one-page prompt.
  const snap: any = askSnapshot({ screen: 'plans', today: TODAY, searchesLeft: 5, brief: h.brief, result: h.result, places: data.places, picked: {}, subject: null, changes: [], turns: [], runId: 'run-c3' } as any);
  assert.deepEqual(snap.cabin_fallback, { asked_cabin: 'premium_economy', found: 0, fallback: 'economy', fallback_found: SEA_LIS.itineraries.length });
  assert.ok(Object.values(snap.facts || {}).some((x: any) => x && x.cabin === 'economy') || JSON.stringify(snap.facts).includes('"cabin":"economy"'));
  assert.match(askSystemPrompt({ onePage: true }), /cabin_fallback: their cabin had no \(or few\) flights/);
});
