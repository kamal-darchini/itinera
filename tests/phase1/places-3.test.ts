// PLACES-3 (Kamal, 2026-12-16: "do not solve case by case, put decision making in AI hands more and more"). The place
// lookup reads regions, countries, island groups and parks as a traveler would (its base town and gateway airport, the
// other gateways after it, one short line shown as a guess); no region list in code, only shape checks. It is fast first
// (no thinking); the model's own `sure` sends an unsure answer to the deep pass (thinking); airport choices are refined
// by the deep pass in the background; the places of one call are looked up side by side. Stubbed model only: no paid call.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, citySchema, buildCityRequest, learnCities, resetLearnedForTests, PLACE_KINDS, WIDER_KINDS } from '../../lib/places-learned.ts';
import { briefFacts } from '../../lib/ask/snapshot.ts';
import { airportQuestion } from '../../src/curation/airport.js';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

beforeEach(() => resetLearnedForTests());
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const fresh = () => ({ ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usage = { input_tokens: 20, output_tokens: 700, cache_read_input_tokens: 4400, cache_creation_input_tokens: 0 };
const ap = (airport: string, city: string, lat: number, lng: number, minutes: number, mode: string, why: string) => ({ airport, city, country: 'GB', tz: 'Europe/London', lat, lng, minutes, mode, why });

/** The shape of a live answer for "Highlands" (2026-12-16), as a fixture. */
const HIGHLANDS = {
  kind: 'region', found: true, ask: '', name: 'Scottish Highlands', reading: 'A region: stay in Inverness, fly into Inverness',
  country: 'GB', own_airport: true, airport: 'INV', airport_city: 'Inverness', search_code: '', airport_tz: 'Europe/London', airport_lat: 57.5425, airport_lng: -4.0475,
  ground_minutes: 0, ground_mode: 'none', airport_why: '', airports_compared: '',
  other_airports: [ap('EDI', 'Edinburgh', 55.95, -3.3725, 240, 'train', 'most long-haul flights, direct train'), ap('GLA', 'Glasgow', 55.8719, -4.4331, 245, 'train', 'some long-haul flights, similar ride')],
  airports_ask_as: 'chat', center: 'Inverness', center_lat: 57.4778, center_lng: -4.2247, center_aliases: ['city centre'],
  areas: [{ name: 'Inverness', lat: 57.4778, lng: -4.2247 }, { name: 'Aviemore', lat: 57.1953, lng: -3.8256 }, { name: 'Fort William', lat: 56.8198, lng: -5.1052 }],
  aliases: ['highlands', 'the highlands'], region: 'Europe', sure: true,
};
const KRAKOW = {
  ...HIGHLANDS, kind: 'city', name: 'Krakow', reading: 'should be dropped for a city', country: 'PL', airport: 'KRK', airport_city: 'Krakow', airport_tz: 'Europe/Warsaw', airport_lat: 50.0777, airport_lng: 19.7848,
  other_airports: [], center: 'Old Town', center_lat: 50.0614, center_lng: 19.9366, areas: [{ name: 'Old Town', lat: 50.0614, lng: 19.9366 }], aliases: ['krakow', 'cracow'],
};

/** A stubbed model: answer(passIsDeep, place) → the reply object; country pages say "not found". */
function model(answer: (deep: boolean, place: string) => any, ms = 0) {
  const asked: { deep: boolean; place: string }[] = [];
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async (_u, init) => {
    const req = JSON.parse(init.body);
    const first = String(req.messages[0].content);
    if (first.startsWith('Country:')) return { body: { content: [{ type: 'text', text: JSON.stringify({ found: false, name: '', url: '', publisher: '' }) }], usage, stop_reason: 'end_turn' } };
    const place = first.replace(/^Place: /, '');
    const deep = req.thinking.type === 'adaptive';
    asked.push({ deep, place });
    await sleep(ms);
    return { body: { content: [{ type: 'text', text: JSON.stringify(answer(deep, place)) }], usage, stop_reason: 'end_turn' } };
  } }]);
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  return { asked, deps: { settings, budget, store, fetch: f.fn as any, data: fresh() } };
}

/** console.log lines while fn runs, never printed. */
async function logged<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const log = console.log;
  const warn = console.warn;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  console.warn = () => {};
  try { return { out: await fn(), lines }; } finally { console.log = log; console.warn = warn; }
}

test('the template: the model says what kind of place it is, reads a wider one, and says whether it is sure; plain types only', () => {
  const sc: any = citySchema();
  for (const f of ['kind', 'reading', 'sure']) assert.ok(sc.required.includes(f), f);
  assert.deepEqual(sc.properties.kind.enum, PLACE_KINDS);
  assert.ok(WIDER_KINDS.every((k) => PLACE_KINDS.includes(k)));
  assert.match(sc.properties.found.description, /a region, a country/);
  assert.match(sc.properties.found.description, /base town most first-time visitors stay in and the gateway airport/);
  assert.match(sc.properties.sure.description, /never makes this false/);
  assert.doesNotMatch(JSON.stringify(sc), /anyOf|Highlands|Inverness|Scotland|Tuscany|Patagonia/, 'no region named in the template');
});

test('the fast pass has no thinking; the deep pass thinks (PLACE-2); same template and cached prompt', () => {
  const s = liveSettings();
  const fast: any = buildCityRequest('Highlands', s);
  const deep: any = buildCityRequest('Highlands', s, 'deep');
  assert.deepEqual([fast.thinking, fast.output_config.effort], [{ type: 'disabled' }, undefined]);
  assert.deepEqual([deep.thinking, deep.output_config.effort], [{ type: 'adaptive' }, 'medium']);
  assert.deepEqual(fast.system, deep.system);
  assert.deepEqual(fast.output_config.format, deep.output_config.format);
});

test('a region is kept with its kind and reading, its gateway first and the others as alternatives; a city keeps no reading', () => {
  const h: any = checkCity(HIGHLANDS, 'Highlands');
  assert.equal(h.key, 'scottish_highlands');
  assert.deepEqual([h.city.kind, h.city.reading, h.city.airport, h.city.anchor], ['region', 'A region: stay in Inverness, fly into Inverness', 'INV', 'Inverness']);
  assert.deepEqual(h.city.alt_airports.map((o: any) => o.airport), ['EDI', 'GLA']);
  assert.ok(h.city.aliases.includes('highlands'));
  const k: any = checkCity(KRAKOW, 'Krakow');
  assert.deepEqual([k.city.kind, k.city.reading], ['city', undefined]);
  // An unknown kind or a reading with markup is checked for shape only.
  const odd: any = checkCity({ ...HIGHLANDS, kind: 'continent', reading: 'x' }, 'Highlands');
  assert.deepEqual([odd.city.kind, odd.city.reading], [undefined, undefined]);
  assert.equal((checkCity({ ...HIGHLANDS, reading: 'A <b>region</b>' }, 'Highlands') as any).city.reading, 'A b region /b');
});

test('sure: one fast call, and the place is used now', async () => {
  const m = model(() => KRAKOW);
  const { out, lines } = await logged(() => learnCities(['Krakow'], m.deps));
  assert.deepEqual(m.asked, [{ deep: false, place: 'Krakow' }]);
  assert.deepEqual(out.keys, { krakow: 'krakow' });
  assert.ok(lines.some((l) => /^\[places\] Krakow fast \d+ ms .* ok$/.test(l)));
  assert.ok(lines.some((l) => /^\[places\] Krakow total \d+ ms passes=fast ok$/.test(l)));
});

test('unsure: the deep pass answers once more and its answer stands (a bare name the fast pass could not place)', async () => {
  const m = model((deep) => (deep ? HIGHLANDS : { ...HIGHLANDS, found: false, name: '', sure: false }));
  const { out, lines } = await logged(() => learnCities(['Highlands'], m.deps));
  assert.deepEqual(m.asked.map((a) => a.deep), [false, true]);
  assert.deepEqual([out.keys, out.failed], [{ highlands: 'scottish_highlands' }, []]);
  assert.equal(m.deps.data.places.cities.scottish_highlands.reading, 'A region: stay in Inverness, fly into Inverness');
  assert.ok(lines.some((l) => /^\[places\] Highlands fast .* not_found unsure$/.test(l)));
  assert.ok(lines.some((l) => /^\[places\] Highlands total \d+ ms passes=fast\+deep ok$/.test(l)));
});

test('unsure, and the deep pass fails its checks: the fast answer that passed stays; a sure "not found" is not asked again', async () => {
  const m = model((deep) => (deep ? { ...HIGHLANDS, airport_tz: 'Mars/Base' } : { ...HIGHLANDS, sure: false }));
  const { out } = await logged(() => learnCities(['Highlands'], m.deps));
  assert.equal(m.asked.length, 2);
  assert.deepEqual(out.keys, { highlands: 'scottish_highlands' });
  const n = model(() => ({ ...HIGHLANDS, found: false, name: '', sure: true }));
  const r = await logged(() => learnCities(['Zzyzxland'], n.deps));
  assert.deepEqual([n.asked.length, r.out.failed], [1, ['Zzyzxland']]);
});

test('sure, with airports to choose between: used now; the deep pass re-ranks them in the background and they are kept', async () => {
  const reRanked = { ...HIGHLANDS, other_airports: [HIGHLANDS.other_airports[1], HIGHLANDS.other_airports[0]] };
  const m = model((deep) => (deep ? reRanked : HIGHLANDS), 20);
  const { out, lines } = await logged(async () => {
    const l = await learnCities(['Highlands'], m.deps);
    const before = m.deps.data.places.cities.scottish_highlands.alt_airports.map((o: any) => o.airport);
    await sleep(80);
    return { l, before };
  });
  assert.deepEqual(m.asked.map((a) => a.deep), [false, true]);
  assert.deepEqual(out.before, ['EDI', 'GLA'], 'the fast answer is used at once');
  assert.deepEqual(m.deps.data.places.cities.scottish_highlands.alt_airports.map((o: any) => o.airport), ['GLA', 'EDI']);
  assert.ok(lines.some((l) => l === '[places] scottish_highlands refined: INV,EDI,GLA → INV,GLA,EDI'));
  const kept = await m.deps.store.getResult('places_learned');
  assert.ok(kept, 'kept in run_results');
});

test('the places of one call are looked up side by side, not one after another', async () => {
  const m = model((_d, place) => (place === 'Krakow' ? KRAKOW : { ...HIGHLANDS, other_airports: [] }), 120);
  const t0 = Date.now();
  const { out } = await logged(() => learnCities(['Highlands', 'Krakow'], m.deps));
  const ms = Date.now() - t0;
  assert.deepEqual(out.keys, { highlands: 'scottish_highlands', krakow: 'krakow' });
  assert.ok(ms < 230, `took ${ms} ms`);
});

test('shown: the trip facts carry the reading as our guess; a wider place with no airport of its own is asked about first (#129)', () => {
  const d = fresh();
  const h: any = checkCity({ ...HIGHLANDS, own_airport: false, other_airports: [HIGHLANDS.other_airports[0]] }, 'Highlands');
  d.places.cities[h.key] = h.city;
  const brief: any = { origin: { value: 'seattle', mark: 'read' }, destination: { value: h.key, mark: 'read' }, dates: {}, travelers: {}, toggles: {} };
  const f: any = briefFacts(brief, d.places);
  assert.deepEqual([f.to.read_as, f.to.read_as_is_our_guess], ['region: A region: stay in Inverness, fly into Inverness', true]);
  assert.equal(f.flights_go_to, 'INV');
  assert.match(f.airports_are, /gateways of a wider place, best first; the page asks which one before any search/);
  // #129 (Kamal: "always ask"): replaces PLACES-3's unasked default; the reading and its gateways, the AI's pick first.
  const q: any = airportQuestion(brief, d.places);
  assert.deepEqual([q.id, q.wider, q.options.map((o: any) => o.label)], ['ai:airport', 'scottish_highlands', ['Inverness (INV)', 'Edinburgh (EDI) · 4h']]);
  // A town with no airport is still asked about, as before (NOAIR-1).
  const town: any = checkCity({ ...HIGHLANDS, kind: 'town', name: 'Aviemore', reading: '', own_airport: false, other_airports: [HIGHLANDS.other_airports[0]] }, 'Aviemore');
  d.places.cities[town.key] = town.city;
  assert.ok(airportQuestion({ ...brief, destination: { value: town.key, mark: 'read' } }, d.places));
});
