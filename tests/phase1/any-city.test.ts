// Any city (decision #88): a place we don't have is looked up once by Claude, checked in code and kept.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { checkCity, mergeLearned, knownCity, learnCities, loadLearned, learnedIn, resetLearnedForTests, LEARNED_DOC } from '../../lib/places-learned.ts';
import { cityGuide } from '../../lib/city-guide.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded, noStyle } from './helpers.ts';

const fresh = () => ({ places: structuredClone(data.places), airports: structuredClone(data.airports) });
beforeEach(() => resetLearnedForTests());

const ISTANBUL = {
  found: true, name: 'Istanbul', country: 'TR', airport: 'IST', search_code: '', airport_tz: 'Europe/Istanbul',
  airport_lat: 41.2753, airport_lng: 28.7519, center: 'Sultanahmet', center_lat: 41.0054, center_lng: 28.9768,
  center_aliases: ['old city', 'old town', 'city center'],
  areas: [
    { name: 'Sultanahmet', lat: 41.0054, lng: 28.9768 }, { name: 'Beyoğlu', lat: 41.0369, lng: 28.9850 },
    { name: 'Karaköy', lat: 41.0226, lng: 28.9770 }, { name: 'Far away', lat: 40.2, lng: 29.06 },
  ],
  aliases: ['istanbul', 'constantinople'], region: 'Europe',
};

// North-star #9: a new country's entry page is looked up with its first city (lib/entry-sources.ts).
const TURKEY_ENTRY = { found: true, name: 'Türkiye', url: 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa', publisher: 'Türkiye’s Ministry of Foreign Affairs' };
const anthropicBody = (obj: any, usage = { input_tokens: 400, output_tokens: 300 }) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], usage, stop_reason: 'end_turn' });
const reading = (dest: string) => {
  const r = JSON.parse(recorded('anthropic-intake.json').content[1].text);
  r.destination = { city: dest, ambiguous: null, mark: 'read' };
  r.other_places = [];
  return r;
};
const routes = (dest: string, lookup: any) => [{
  match: (u: string) => u.includes('anthropic.com'),
  respond: (_u: string, init: any) => (JSON.parse(init.body).messages[0].content.startsWith('Country:') ? { body: anthropicBody(TURKEY_ENTRY) } : JSON.parse(init.body).messages[0].content.startsWith('Place:')
    ? (typeof lookup === 'function' ? lookup() : { body: anthropicBody(lookup) })
    : { body: { ...recorded('anthropic-intake.json'), content: [{ type: 'text', text: JSON.stringify(reading(dest)) }] } }),
}];

test('checkCity: a good Istanbul reply becomes a places.json-shaped city and an airport', () => {
  const r: any = checkCity(ISTANBUL, 'istanbul');
  assert.ok(!r.error);
  assert.equal(r.key, 'istanbul');
  assert.equal(r.city.airport, 'IST');
  assert.equal(r.city.anchor, 'Sultanahmet');
  assert.equal(r.city.learned, true);
  assert.ok(r.city.aliases.includes('constantinople'));
  assert.deepEqual(Object.keys(r.city.areas), ['sultanahmet', 'beyoglu', 'karakoy', 'far away']); // no distance rule (2026-12-07): the AI's areas are kept
  assert.deepEqual(r.airport, { city: 'Istanbul', country: 'TR', tz: 'Europe/Istanbul', lat: 41.2753, lng: 28.7519 });
});

test('checkCity refuses what it cannot vouch for', () => {
  const bad = (patch: any) => (checkCity({ ...ISTANBUL, ...patch }, 'x') as any).error;
  assert.equal(bad({ found: false }), 'not_found');
  assert.equal(bad({ airport: 'ist' }), 'bad_airport');
  assert.equal(bad({ airport: 'ISTA' }), 'bad_airport');
  assert.equal(bad({ airport_tz: 'Mars/Olympus' }), 'bad_tz');
  assert.equal(bad({ country: 'Turkey' }), 'bad_country');
  assert.equal(bad({ airport_lat: 39.9, airport_lng: 32.85 }), undefined); // NOAIR-4: no distance rule on airports (the AI judges)
  assert.equal(bad({ center_lat: 0, center_lng: 0 }), 'bad_coords');
  assert.equal((checkCity(null, 'x') as any).error, 'invalid_output');
});

test('mergeLearned never overwrites a hand-entered city or airport; knownCity reads aliases', () => {
  const d = fresh();
  const lisbon = d.places.cities.lisbon;
  mergeLearned(d, { cities: { lisbon: { name: 'Lisbon', airport: 'XXX', learned: true }, porto2: { name: 'Porto', learned: true } }, airports: { LIS: { tz: 'Nope' } } });
  assert.equal(d.places.cities.lisbon, lisbon);
  assert.equal(d.places.cities.porto2, undefined); // same name as a hand-entered city
  assert.notEqual(d.airports.LIS.tz, 'Nope');
  assert.equal(knownCity(d.places, 'Lisboa'), 'lisbon');
  assert.equal(knownCity(d.places, 'NEW YORK'), 'new_york');
  assert.equal(knownCity(d.places, 'Istanbul'), null);
});

test('readTrip: "Istanbul" is looked up (3 Claude calls: reading, city, Türkiye\'s entry page; all charged) and becomes the destination', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d = fresh();
  const f = fakeFetch(routes('Istanbul', ISTANBUL));
  const r = await readTrip('seattle to istanbul for a week in early october for two', TODAY, { settings, budget, fetch: f.fn as any, places: d.places, data: d, store });
  assert.equal(noStyle(f.calls).length, 3); // RESORT-1: the kind-of-stay call beside it is charged too
  assert.equal((r.learned?.entry?.TR as any)?.url, TURKEY_ENTRY.url);
  assert.equal(r.source, 'claude');
  assert.equal(r.brief.destination.value, 'istanbul');
  assert.equal(r.brief.origin.value, 'seattle');
  assert.ok(r.learned && r.learned.cities.istanbul && r.learned.airports.IST);
  assert.ok(!r.brief.notes.some((n: string) => /couldn't find/.test(n)));
  assert.equal(r.brief.anchor.value, 'Sultanahmet');
  const month = (await budget.usage()).llm_usd_month;
  assert.ok(Math.abs(month - r.usd) < 1e-9 && r.usd > 0.000455, 'every call is in the $ guard');
  // Kept: a second reading of the same city costs one call only.
  const f2 = fakeFetch(routes('Istanbul', () => { throw new Error('no second lookup'); }));
  const r2 = await readTrip('seattle to istanbul', TODAY, { settings, budget, fetch: f2.fn as any, places: d.places, data: d, store });
  assert.equal(noStyle(f2.calls).length, 1);
  assert.equal(r2.brief.destination.value, 'istanbul');
  assert.equal(r2.learned, undefined);
});

test('readTrip: a lookup that fails leaves the place named, with the new note', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d = fresh();
  const f = fakeFetch(routes('Atlantis', { ...ISTANBUL, found: false }));
  const r = await readTrip('seattle to atlantis', TODAY, { settings, budget, fetch: f.fn as any, places: d.places, data: d, store });
  assert.equal(r.brief.destination.value, null);
  assert.match(r.brief.notes.join(' '), /We couldn't find Atlantis on our map yet/);
  assert.equal(d.places.cities.atlantis, undefined);
});

test('learnCities: at most 3 lookups per reading; kill switch → none', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch(routes('x', { ...ISTANBUL, found: false }));
  const r = await learnCities(['A1', 'B2', 'C3', 'D4'], { settings, budget, fetch: f.fn as any, data: fresh() });
  assert.equal(f.calls.length, 3);
  assert.equal(r.failed.length, 4);
  const off = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const f2 = fakeFetch([]);
  await learnCities(['Istanbul'], { settings: off, budget: budgetFor(off).budget, fetch: f2.fn as any, data: fresh() });
  assert.equal(f2.calls.length, 0);
});

test('the learned document round-trips through the store and loads once per instance', async () => {
  const settings = liveSettings();
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const d = fresh();
  await learnCities(['Istanbul'], { settings, budget, fetch: fakeFetch(routes('x', ISTANBUL)).fn as any, data: d, store });
  assert.ok(await store.getResult(LEARNED_DOC));
  const restarted = fresh();
  await loadLearned(store, restarted);
  assert.equal(restarted.places.cities.istanbul.airport, 'IST');
  assert.equal(restarted.airports.IST.tz, 'Europe/Istanbul');
  assert.deepEqual(Object.keys(learnedIn(restarted).cities), ['istanbul']);
});

test('city guide accepts city keys with underscores (mexico_city, new_york, learned keys)', async () => {
  const settings = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const { budget, store } = budgetFor(settings);
  const deps: any = { settings, budget, store, fetch: fakeFetch([]).fn, data };
  assert.notEqual((await cityGuide('run-1', 'mexico_city', deps)).body.reason, 'bad_city');
  assert.equal((await cityGuide('run-1', 'Mexico City', deps)).body.reason, 'bad_city');
});

test('a second copy of the module (page vs API route) sees a city learned after its first read', async () => {
  const settings = liveSettings();
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const page = fresh();
  await loadLearned(store, page, 1_000); // the page read before anything was learned
  await learnCities(['Istanbul'], { settings, budget, fetch: fakeFetch(routes('x', ISTANBUL)).fn as any, data: fresh(), store }); // the route learns it
  await loadLearned(store, page, 5_000); // within 30 s: reused, no read
  assert.equal(page.places.cities.istanbul, undefined);
  await loadLearned(store, page, 40_000); // after 30 s: read again
  assert.equal(page.places.cities.istanbul.airport, 'IST');
});
