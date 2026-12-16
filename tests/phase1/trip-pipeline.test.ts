// Trip model (decision 122, docs/specs/trip-model.md §4): every trip is searched as units, the one path (P4). Regression:
// each shape searched on recorded fixtures must give exactly what the old 1-city and 2-city paths gave (recorded once with
// the old code, tests/golden.js): every event (first flights, steps, the result with its plans, prices, labels and
// counts), every provider call and its body, and the run's stored steps.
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
import { planUnits, onPipeline, pipelineShape, chainOf, beamCompose, toPlanResult, composePlans } from '../../src/trip/units.js';
import { runMultiCuration, multiLegs, cityBrief } from '../../src/trip/compose.js';
import { multiCityDates } from '../../src/intake/parse.js';
import { searchSampleOneWay, sampleCityStays } from '../../src/search/sample-adapter.js';
import { chainPlan } from '../../lib/trip-search.ts';
import { golden, plain } from '../golden.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded, providerRoutes, lisbonBrief } from './helpers.ts';

const RT = 'https://ignav.com/api/fares/round-trip';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const BOOK = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };
const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 80 }, stop_reason: 'end_turn' } });
beforeEach(() => { resetStoriesForTests(); resetLearnedForTests(); });

type Routes = () => any[];
/** One search with the flag off or on: its events, its provider calls (url + body) and its stored steps; logs kept aside. */
async function once(brief: any, d: any, routes: Routes, env: Record<string, string>, on: boolean, sample = false, keep: { store?: any; budget?: any; id?: string; at?: number } = {}) {
  resetStoriesForTests();
  // Roadmap #14's part cache off: these runs compare call order with the old path's recording (its extra store reads
  // shift the order of side-by-side calls); reuse itself is tested in tests/phase1/part-cache.test.ts.
  const settings = liveSettings({ ITINERA_PART_CACHE_MIN: '0', ...env });
  const { budget, store } = keep.store ? { budget: keep.budget, store: keep.store } : budgetFor(settings);
  const id = keep.id || 'run-p2';
  const f = fakeFetch(routes());
  const events: any[] = [];
  const lines: string[] = [];
  const err: string[] = [];
  let t = keep.at || NOW;
  const log = console.log;
  const error = console.error;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  console.error = (...a: any[]) => { err.push(a.join(' ')); };
  try {
    await runSearch(structuredClone(brief), {}, { settings, budget, store, sources: sample ? { ...chooseSources(readSettings({}), {}), sample: true } : chooseSources(settings, { ...BOOK, ...env } as any), fetch: f.fn as any, data: d, now: () => t++, newId: () => id } as any, (e) => events.push(e));
  } finally { console.log = log; console.error = error; }
  const run: any = await store.getRun(id);
  // STUCK-1's one AI call after a search with no flights (tests/phase1/stuck-1.test.ts) is not a provider call: set aside.
  const stuck = (c: any) => c.url.includes('anthropic.com') && String((c.init && c.init.body) || '').includes('without a usable flight');
  return { events, calls: f.calls.filter((c) => !stuck(c)).map((c) => ({ url: c.url, body: c.init && c.init.body ? String(c.init.body) : '' })), steps: run ? run.steps : [], status: run && run.status, lines: [...lines, ...err].filter((x) => !/^\[stuck\]/.test(x)) };
}
/** Both paths; asserts they match and returns them (the new one's result for shape checks). */
async function parity(name: string, brief: any, d: any = data, routes: Routes = providerRoutes, env: Record<string, string> = {}, units = /trip pipeline: units=f1:round,s1:stay /) {
  const old = await golden(`pipeline ${name}`, () => once(brief, d, routes, env, false));
  const neu = plain(await once(brief, d, routes, env, true));
  assert.deepEqual(neu.events, old.events, `${name}: the same events (first flights, steps, the result)`);
  assert.deepEqual(neu.calls, old.calls, `${name}: the same provider calls, in the same order`);
  assert.deepEqual(neu.steps, old.steps, `${name}: the same stored steps`);
  // The memory line's heap numbers and the stories call's wall-clock ms are the machine's, not the search's
  // (FLIGHT-RELY: so is Ignav's "answered in" line).
  const drop = (l: string[]) => l.filter((x) => !/trip pipeline:|^\[trip\]|^\[ignav\] .*answered in \d+ ms$/.test(x)).map((x) => x.replace(/(peak_heap_mb|heap_mb|heap_limit_mb|rss_mb)=\d+/g, '$1=n').replace(/^(\[stories\] \d+ new )\d+ ms/, '$1n ms'));
  assert.deepEqual(drop(neu.lines), drop(old.lines), `${name}: the same log lines (plus the pipeline's own)`);
  assert.equal(neu.lines.filter((x) => units.test(x)).length, 1, `${name}: searched on the pipeline`);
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
  assert.equal(onPipeline(two), false, '2 cities: not P2\'s shape');
  assert.equal(pipelineShape(two), 'chain', '2 cities: a chain of one-way fares (P5)');
  const own = planUnits(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3, stay: 'own' }] }, {}, data.places));
  // Roadmap #7: a flight-only round trip is a chain of one round-trip fare (no hotel unit), never two one-ways.
  assert.deepEqual([own.units.map((u: any) => u.id), onPipeline(own), pipelineShape(own)], [['f1'], false, 'chain'], 'flight-only: no hotel unit, one round-trip fare');
  assert.equal(pipelineShape(planUnits(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3, stay: 'own' }] }, {}, data.places), { oneWay: true })), 'chain', 'flight-only as one-way fares (P5)');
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
  const lb = await lisbonBrief();
  const old = await golden('pipeline lisbon no hotels', () => once(lb, data, noHotels, env, false));
  const neu = plain(await once(lb, data, noHotels, env, true));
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
  const lb = await lisbonBrief();
  const old = await golden('pipeline lisbon sample', () => once(lb, data, () => [], {}, false, true));
  const neu = plain(await once(lb, data, () => [], {}, true, true));
  assert.deepEqual([neu.events, neu.calls, neu.steps], [old.events, old.calls, old.steps]);
  assert.equal(neu.calls.length, 0);
  assert.ok(neu.lines.some((x) => /trip pipeline: units=f1:round,s1:stay /.test(x)));
  assert.ok(neu.events.find((e) => e.type === 'result').result.plans.length > 0);
});

// ---- P3: 2 cities on the pipeline --------------------------------------------------------------------------------
const TWO_TEXT = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const twoBrief = (between = 'flight', text = TWO_TEXT) => validateBrief(setBriefField(setBriefField(parseTrip(text, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', between, data.places), data.places, TODAY, { multiCity: true });
const TWO_ENV = { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true' };
const OW = 'https://ignav.com/api/fares/one-way';
const BL = 'https://ignav.com/api/fares/booking-links';
const RATES = 'https://api.liteapi.travel/v3.0/hotels/rates';
const STUB = recorded('ignav-one-way-stub.json');
/** The recorded one-way fares per leg; Lisbon's and Porto's hotels moved onto each city's anchor (as flight-recheck.test.ts). */
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((n: number, h: any) => n + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((n: number, h: any) => n + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}
const twoRoutes = (over: { leg?: (b: any) => any; rates?: () => any; extra?: any[] } = {}) => () => [
  ...(over.extra || []),
  { match: (u: string) => u === OW, respond: (_u: string, init: any) => {
    const b = JSON.parse(init.body);
    const x = over.leg && over.leg(b);
    return x || { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
  } },
  { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u === RATES, respond: over.rates || (() => ({ body: recorded('real-liteapi-rates.json') })) },
];
const TWO_UNITS = /trip pipeline: units=f1:one-way,f2:one-way,f3:one-way,s1:stay,s2:stay /;
const BY_LAND = /trip pipeline: units=f1:one-way,f2:one-way,s1:stay,s2:stay /;

test('P3 units: a 2-city trip in trip order with today\'s legs and dates; other shapes stay on the old path', () => {
  const b = twoBrief();
  const trip = toTrip(b, data.places);
  const cp: any = chainPlan(trip, liveSettings(TWO_ENV), b);
  assert.ok(cp);
  assert.deepEqual(cp.chain.legs.map((l: any) => [l.unit, l.key, l.from, l.to, l.date]), multiLegs(b, multiCityDates(b)).map((l: any, i: number) => [`f${i + 1}`, l.key, l.from, l.to, l.date]));
  assert.deepEqual(cp.chain.stays.map((s: any) => [s.unit, s.city, s.leg, s.checkOut]), [['s1', 'lisbon', 0, cp.dates.change], ['s2', 'porto', 1, cp.dates.end]]);
  const land: any = chainPlan(toTrip(twoBrief('ground'), data.places), liveSettings(TWO_ENV), twoBrief('ground'));
  assert.deepEqual([land.plan.units.map((u: any) => u.id), land.chain.stays[1].leg, land.chain.stays[1].fixedIn], [['f1', 'f2', 's1', 's2'], null, land.dates.change]);
  assert.deepEqual(land.chain.legs.map((l: any) => l.key), ['out', 'home']);
  // Today's 2-city search flies to each city's own airport: a dated trip that isn't exactly today's legs is not run.
  const off = structuredClone(b);
  off.dates.end = '2027-03-11';
  assert.equal(chainPlan(toTrip(off, data.places), liveSettings(TWO_ENV), off), null, 'dates that are not today\'s legs: the old way');
  const three = planUnits(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3 }, { place: 'porto', nights: 2, arrive_by: 'train' }, { place: 'madrid', nights: 2 }] }, { dates: { start: '2027-03-03' } }, data.places));
  assert.equal(pipelineShape(three), null, '3 stays: P5');
  assert.equal(chainOf(three, null), null);
});

test('P3 composer: the beam finds the cheapest chain and, at the same total, the first (as today\'s "first of a tie")', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let n = 0; n < 300; n++) {
    const steps = [0, 1, 2].map((s) => Array.from({ length: 1 + Math.floor(rnd() * 10) }, (_, i) => ({ id: `${s}.${i}`, total: 100 + Math.floor(rnd() * 8) * 25 })));
    let best: any = null;
    for (const a of steps[0]) for (const b of steps[1]) for (const c of steps[2]) {
      const total = a.total + b.total + c.total;
      if (!best || total < best.total) best = { total, ids: [a.id, b.id, c.id] };
    }
    const got: any = beamCompose(steps);
    assert.deepEqual([got.total, got.picks.map((x: any) => x.id)], [best.total, best.ids]);
  }
  assert.equal(beamCompose([[{ total: 1 }], []]), null, 'a step with no option: no plan');
});

test('P3 composer: on the sample 2-city trips, the beam gives today\'s plans exactly (flight, by land, self-arranged)', async () => {
  const { offers, airports, places, config } = data;
  for (const between of ['flight', 'ground', 'self']) {
    const b = twoBrief(between);
    const dates = multiCityDates(b)!;
    const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
    const input = { brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city: string, w: any) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 };
    const old = runMultiCuration(input);
    const plan = planUnits(toTrip(b, places), { windows: 2 });
    assert.equal(pipelineShape(plan), 'chain', between);
    const neu = composePlans(plan, input);
    assert.ok(old.plans.length > 0, `${between}: plans`);
    assert.deepEqual(JSON.parse(JSON.stringify(neu)), JSON.parse(JSON.stringify(old)), `${between}: the same result`);
    const view: any = toPlanResult(neu, toTrip(b, places), plan);
    assert.deepEqual(Object.keys(view.plans[0].choice), between === 'flight' ? ['f1', 'f2', 'f3', 's1', 's2'] : ['f1', 'f2', 's1', 's2']);
    assert.equal(view.plans[0].total, view.plans[0].parts.reduce((n: number, x: any) => n + x.total, 0));
  }
});

test('parity P3: 2 cities by flight, on Ignav one-ways and LiteAPI (recorded)', async () => {
  const { result, old } = await parity('2 cities', twoBrief(), data, twoRoutes(), TWO_ENV, TWO_UNITS);
  assert.equal(result.multi, true);
  assert.ok(result.plans.length > 0);
  assert.ok(old.calls.filter((c: any) => c.url === OW).length === 3, '3 one-way fares');
});

test('parity P3: 2 cities by land and self-arranged between (a line, no fare)', async () => {
  for (const between of ['ground', 'self']) {
    const { old } = await parity(`2 cities ${between}`, twoBrief(between), data, twoRoutes(), TWO_ENV, BY_LAND);
    assert.equal(old.calls.filter((c: any) => c.url === OW).length, 2, `${between}: 2 one-way fares`);
  }
});

test('parity P3: one at a time (ITINERA_PARALLEL_SEARCH=false), and nonstop only (closest plans / "Try this")', async () => {
  await parity('2 cities serial', twoBrief(), data, twoRoutes(), { ...TWO_ENV, ITINERA_PARALLEL_SEARCH: 'false' }, TWO_UNITS);
  const ns = await parity('2 cities nonstop', twoBrief('flight', `${TWO_TEXT}, nonstop only`), data, twoRoutes(), TWO_ENV, TWO_UNITS);
  assert.ok(ns.result, 'a result');
});

test('parity P3: a fare unit fails, every hotel window fails, one window fails', async () => {
  // A failed run's other parts may still finish in the background (their calls were already out): let them land
  // before the next run, so the hotel-type cache each run starts cold with isn't filled by the one before.
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const legDown = twoRoutes({ leg: (b) => (b.origin === 'OPO' ? { status: 500, body: {} } : null) });
  const a = await golden('pipeline 2 cities leg down', () => once(twoBrief(), data, legDown, TWO_ENV, false));
  await settle();
  const b = plain(await once(twoBrief(), data, legDown, TWO_ENV, true));
  await settle();
  assert.deepEqual([b.events, b.calls, b.steps, b.status], [a.events, a.calls, a.steps, a.status]);
  assert.equal(a.status, 'failed');
  const noHotels = twoRoutes({ rates: () => ({ status: 500, body: {} }) });
  const c = await golden('pipeline 2 cities no hotels', () => once(twoBrief(), data, noHotels, TWO_ENV, false));
  await settle();
  const d = plain(await once(twoBrief(), data, noHotels, TWO_ENV, true));
  await settle();
  assert.deepEqual([d.events, d.calls, d.steps, d.status], [c.events, c.calls, c.steps, c.status]);
  let n = 0;
  const oneDown = twoRoutes({ rates: () => (++n === 2 ? { status: 500, body: {} } : { body: recorded('real-liteapi-rates.json') }) });
  const e = await golden('pipeline 2 cities one window down', () => once(twoBrief(), data, oneDown, TWO_ENV, false));
  await settle();
  n = 0;
  const f = plain(await once(twoBrief(), data, oneDown, TWO_ENV, true));
  assert.deepEqual([f.events, f.calls, f.steps, f.status], [e.events, e.calls, e.steps, e.status]);
});

test('parity P3: the sample data (no keys, no calls), by flight and by land', async () => {
  for (const between of ['flight', 'ground']) {
    const env = { ITINERA_MULTI_CITY: 'true' };
    const old = await golden(`pipeline 2 cities sample ${between}`, () => once(twoBrief(between), data, () => [], env, false, true));
    const neu = plain(await once(twoBrief(between), data, () => [], env, true, true));
    assert.deepEqual([neu.events, neu.calls, neu.steps], [old.events, old.calls, old.steps]);
    assert.equal(neu.calls.length, 0);
    assert.ok(neu.lines.some((x) => (between === 'flight' ? TWO_UNITS : BY_LAND).test(x)), 'on the pipeline');
    assert.ok(neu.events.find((e) => e.type === 'result').result.plans.length > 0);
  }
});

test('parity P3: a repeat search re-checks a leg\'s missing flight by id (the stays wait for it), as today', async () => {
  const STUBX = recorded('ignav-one-way-stub.json');
  const it = STUBX['OPO>SEA'].itineraries[0];
  const shift = (iso: string) => new Date(Date.parse(iso) + 3600_000).toISOString();
  const LATE = { ...it, ignav_id: `${it.ignav_id}-late`, price: { ...it.price, amount: it.price.amount - 100 }, outbound: { ...it.outbound, segments: it.outbound.segments.map((sg: any) => ({ ...sg, departure_time_utc: shift(sg.departure_time_utc), arrival_time_utc: shift(sg.arrival_time_utc) })) } };
  const LIVE = recorded('ignav-booking-links-recheck.json');
  const withLate = twoRoutes({ leg: (b) => (b.origin === 'OPO' ? { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...STUBX['OPO>SEA'], itineraries: [...STUBX['OPO>SEA'].itineraries, LATE] } } : null) });
  const without = twoRoutes({ extra: [{ match: (u: string) => u === BL, respond: () => ({ body: { itinerary: (({ ignav_id, ...x }: any) => x)(LATE), booking_options: LIVE.booking_options } }) }] });
  const env = { ...TWO_ENV, ITINERA_RESULT_CACHE_MIN: '0' };
  const run = async (on: boolean) => {
    const settings = liveSettings(env);
    const kept = budgetFor(settings);
    await once(twoBrief(), data, withLate, env, on, false, { ...kept, id: '00000000-0000-4000-8000-000000000001', at: NOW });
    return once(twoBrief(), data, without, env, on, false, { ...kept, id: '00000000-0000-4000-8000-000000000002', at: NOW + 60_000 });
  };
  const old = await golden('pipeline 2 cities recheck', () => run(false));
  const neu = plain(await run(true));
  assert.deepEqual(neu.events, old.events);
  assert.deepEqual(neu.calls, old.calls);
  assert.deepEqual(neu.steps, old.steps);
  assert.equal(old.calls.filter((c: any) => c.url === BL).length, 1, 'one re-check by id');
});
