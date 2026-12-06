// Trip model P2 (decision 122, docs/specs/trip-model.md §4): a 1-city trip searched as units behind ITINERA_TRIP_MODEL.
// Parity: each 1-city shape is searched twice on recorded fixtures, flag off (today's path) and flag on (the pipeline),
// and everything a traveler or the log could see must be the same: every event (first flights, steps, the result with
// its plans, prices, labels and counts), every provider call and its body, and the run's stored steps.
// Stubs and recorded fixtures only: no paid call, no Claude call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { readSettings } from '../../lib/settings.ts';
import { validateBrief } from '../../lib/validate.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetLearnedForTests } from '../../lib/places-learned.ts';
import { parseTrip, setBriefField, answerAiQuestion } from '../../src/intake/parse.js';
import { toTrip, buildTrip } from '../../src/trip/model.js';
import { planUnits, onPipeline, toPlanResult, composePlans } from '../../src/trip/units.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded, providerRoutes, lisbonBrief } from './helpers.ts';

const RT = 'https://ignav.com/api/fares/round-trip';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const BOOK = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 80 }, stop_reason: 'end_turn' } });
beforeEach(() => { resetStoriesForTests(); resetLearnedForTests(); });

type Routes = () => any[];
/** One search with the flag off or on: its events, its provider calls (url + body) and its stored steps; logs kept aside. */
async function once(brief: any, d: any, routes: Routes, env: Record<string, string>, on: boolean, sample = false) {
  resetStoriesForTests();
  const settings = liveSettings({ ...env, ...(on ? { ITINERA_TRIP_MODEL: 'true' } : {}) });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes());
  const events: any[] = [];
  const lines: string[] = [];
  let t = NOW;
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await runSearch(structuredClone(brief), {}, { settings, budget, store, sources: sample ? { ...chooseSources(readSettings({}), {}), sample: true } : chooseSources(settings, { ...BOOK, ...env } as any), fetch: f.fn as any, data: d, now: () => t++, newId: () => 'run-p2' } as any, (e) => events.push(e));
  } finally { console.log = log; }
  const run: any = await store.getRun('run-p2');
  return { events, calls: f.calls.map((c) => ({ url: c.url, body: c.init && c.init.body ? String(c.init.body) : '' })), steps: run ? run.steps : [], status: run && run.status, lines };
}
/** Both paths; asserts they match and returns them (the new one's result for shape checks). */
async function parity(name: string, brief: any, d: any = data, routes: Routes = providerRoutes, env: Record<string, string> = {}) {
  const old = await once(brief, d, routes, env, false);
  const neu = await once(brief, d, routes, env, true);
  assert.deepEqual(neu.events, old.events, `${name}: the same events (first flights, steps, the result)`);
  assert.deepEqual(neu.calls, old.calls, `${name}: the same provider calls, in the same order`);
  assert.deepEqual(neu.steps, old.steps, `${name}: the same stored steps`);
  // The memory line's heap numbers and the stories call's wall-clock ms are the machine's, not the search's.
  const drop = (l: string[]) => l.filter((x) => !/trip pipeline:|^\[trip\]/.test(x)).map((x) => x.replace(/(peak_heap_mb|heap_mb|rss_mb)=\d+/g, '$1=n').replace(/^(\[stories\] \d+ new )\d+ ms/, '$1n ms'));
  assert.deepEqual(drop(neu.lines), drop(old.lines), `${name}: the same log lines (plus the pipeline's own)`);
  assert.equal(neu.lines.filter((x) => /trip pipeline: units=f1:round,s1:stay /.test(x)).length, 1, `${name}: searched on the pipeline`);
  assert.equal(old.lines.some((x) => /trip pipeline/.test(x)), false, `${name}: flag off, nothing new`);
  return { old, neu, result: neu.events.find((e) => e.type === 'result')?.result };
}

// ---- The units (pure) ------------------------------------------------------------------------------------------
test('planUnits: a 1-city round trip is one round-trip fare + one hotel stay after it; other shapes are not on the pipeline yet', async () => {
  const one = planUnits(toTrip(await lisbonBrief(), data.places), { windows: 2 });
  assert.deepEqual(one.units.map((u: any) => [u.id, u.kind, u.fare || u.after, u.windows || 0]), [['f1', 'fare', 'round', 0], ['s1', 'stay', 'f1', 2]]);
  assert.deepEqual([one.units[0].from, one.units[0].to, one.lines], [['SEA'], ['LIS'], []]);
  assert.equal(onPipeline(one), true);
  const two = planUnits(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 4 }, { place: 'porto', nights: 3, arrive_by: 'train' }] }, { dates: { start: '2027-03-03' } }, data.places));
  assert.deepEqual(two.units.map((u: any) => [u.id, u.fare || u.after]), [['f1', 'one-way'], ['f2', 'one-way'], ['s1', 'f1'], ['s2', null]]);
  assert.deepEqual(two.lines.map((l: any) => l.mode), ['train']);
  assert.equal(onPipeline(two), false, '2 cities: P3');
  const own = planUnits(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3, stay: 'own' }] }, {}, data.places));
  assert.deepEqual([own.units.map((u: any) => u.id), onPipeline(own)], [['f1'], false], 'flight-only: no hotel unit (P5)');
  assert.throws(() => composePlans(two, {}), /phase 2/);
});

// ---- Parity on recorded fixtures --------------------------------------------------------------------------------
test('parity: Lisbon, the default sources (cached fares + Ignav live check)', async () => {
  const { result, old } = await parity('lisbon', await lisbonBrief());
  assert.ok(result.plans.length > 0);
  // The unit view: the same choice per unit from both paths.
  const trip = toTrip(await lisbonBrief(), data.places);
  const a: any = toPlanResult(old.events.find((e: any) => e.type === 'result').result, trip);
  const b: any = toPlanResult(result, trip);
  assert.deepEqual(b, a);
  assert.deepEqual(Object.keys(b.plans[0].choice), ['f1', 's1']);
  assert.equal(b.plans[0].total, b.plans[0].parts[0].total + b.plans[0].parts[1].total);
});

test('parity: Lisbon on Ignav, premium economy (T2-like) and nonstop (T3-like)', async () => {
  const env = { ITINERA_FLIGHT_SOURCE: 'ignav' };
  await parity('ignav', await lisbonBrief(), data, providerRoutes, env);
  await parity('premium', parseTrip('Seattle to Lisbon, Oct 4 to Oct 11 2027, 1 adult, premium economy flight', data.places, TODAY), data, providerRoutes, env);
  const ns = await parity('nonstop', parseTrip('Seattle to Lisbon, Oct 4 to Oct 11 2027, 2 adults, nonstop only', data.places, TODAY), data, providerRoutes, env);
  assert.ok(ns.result, 'a result (plans, closest plans or the "Try this" rows)');
});

test('parity: Ignav fails → the cached fares, labelled; every stay window fails → the same error', async () => {
  const env = { ITINERA_FLIGHT_SOURCE: 'ignav' };
  const down = () => [{ match: (u: string) => u === RT, respond: () => ({ status: 500, body: {} }) }, ...providerRoutes().filter((r) => !r.match(RT, {}))];
  await parity('ignav down', await lisbonBrief(), data, down, env);
  const RATES = 'https://api.liteapi.travel/v3.0/hotels/rates';
  const noHotels = () => [{ match: (u: string) => u === RATES, respond: () => ({ status: 500, body: {} }) }, ...providerRoutes().filter((r) => !r.match(RATES, {}))];
  const old = await once(await lisbonBrief(), data, noHotels, env, false);
  const neu = await once(await lisbonBrief(), data, noHotels, env, true);
  assert.deepEqual([neu.events, neu.calls, neu.status], [old.events, old.calls, old.status]);
});

test('parity: a resort trip, firm and soft (the kind of stay judged per hotel before the checks)', async () => {
  const routes = () => [
    { match: (u: string, init: any) => u === ANTHROPIC && String(init.body).includes('which hotels are historic'), respond: (_u: string, init: any) => {
      const list = JSON.parse(JSON.parse(init.body).messages[0].content).hotels;
      return out({ hotels: list.map((h: any, i: number) => ({ hotel: h.id, historic: false, story: '', kinds: i === 1 ? ['resort'] : [] })) });
    } },
    { match: (u: string) => u === ANTHROPIC, respond: () => ({ status: 429, body: {} }) },
    ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {})),
  ];
  for (const strength of ['hard', 'soft']) {
    const b: any = await lisbonBrief();
    b.toggles.stay_style = { on: true, kind: 'resort', strength, mark: 'read', said: 'resorts' };
    const { neu } = await parity(`resort ${strength}`, b, data, routes);
    assert.ok(neu.steps.some((s: any) => s.step === 'stay_style'), 'judged');
  }
});

// NOAIR-2: Lisbon given a made-up nearby airport so the recorded hotels apply (as tests/phase1/noair-2.test.ts).
const XLS = { airport: 'XLS', city: 'Setúbal', country: 'PT', tz: 'Europe/Lisbon', lat: 38.52, lng: -8.89, minutes: 45, mode: 'car' };
function lisbonWithAlt() {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  d.places.cities.lisbon.alt_airports = [XLS];
  d.airports.XLS = { city: XLS.city, country: XLS.country, tz: XLS.tz, lat: XLS.lat, lng: XLS.lng };
  return d;
}
const noLis = () => {
  const SEA_LIS = recorded('ignav-sea-lis.json');
  return [{ match: (u: string) => u === RT, respond: (_u: string, init: any) => (JSON.parse(init.body).destination === 'LIS' ? { body: { ...SEA_LIS, itineraries: [] } } : { body: SEA_LIS }) },
    ...providerRoutes().filter((r) => !r.match(RT, {}))];
};

test('parity: NOAIR-2, no flights to the trip\'s airport (the ask) and after Yes (flights to the nearby airport, hotels in the place)', async () => {
  const d = lisbonWithAlt();
  const env = { ITINERA_FLIGHT_SOURCE: 'ignav' };
  const ask = await parity('no flights', await lisbonBrief(), d, noLis, env);
  assert.deepEqual([ask.result.plans.length, ask.result.no_flights.options.map((o: any) => o.airport)], [0, ['XLS']]);
  let b: any = setBriefField(await lisbonBrief(), 'no_flights', ['LIS'], d.places);
  b = answerAiQuestion(b, b.questions.find((x: any) => String(x.ai || '').startsWith('airport_nf')), 0, d.places);
  const trip = toTrip(b, d.places);
  assert.deepEqual(planUnits(trip).units[0].to, ['XLS'], 'the fare unit flies to the gateway');
  const yes = await parity('after yes', b, d, noLis, env);
  assert.ok(yes.result.plans.length > 0);
  assert.equal(yes.result.airport_switch.flights_to.airport, 'XLS');
});

test('parity: the sample data (no keys, no calls)', async () => {
  const old = await once(await lisbonBrief(), data, () => [], {}, false, true);
  const neu = await once(await lisbonBrief(), data, () => [], {}, true, true);
  assert.deepEqual([neu.events, neu.calls, neu.steps], [old.events, old.calls, old.steps]);
  assert.equal(neu.calls.length, 0);
  assert.ok(neu.lines.some((x) => /trip pipeline: units=f1:round,s1:stay /.test(x)));
  assert.ok(neu.events.find((e) => e.type === 'result').result.plans.length > 0);
});

test('flag on: a 2-city trip stays on the old path (P3)', async () => {
  const text = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
  const b = validateBrief(setBriefField(setBriefField(parseTrip(text, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  assert.equal(b.cities.length, 2);
  const env = { ITINERA_MULTI_CITY: 'true' };
  const old = await once(b, data, () => [], env, false, true);
  const neu = await once(b, data, () => [], env, true, true);
  assert.deepEqual([neu.events, neu.calls, neu.steps], [old.events, old.calls, old.steps]);
  assert.ok(neu.events.find((e) => e.type === 'result'), 'a 2-city result');
  assert.equal(neu.lines.some((x) => /trip pipeline/.test(x)), false);
});
