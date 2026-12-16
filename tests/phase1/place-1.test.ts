// PLACE-1 (Kamal, live on 00226: "I couldn't place Aruba on our map as a town with an airport"): a place is anywhere a
// traveler flies to and stays in. The model judges (stubbed here with its live answers), code checks; too broad → its
// one question; nothing not found is kept; the rest of the message (late Feb, two, hotels on the water) survives.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { checkCity, citySchema, citySystemPrompt, learnCities, resetLearnedForTests, LEARNED_DOC } from '../../lib/places-learned.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { resetAreasForTests } from '../../lib/stay-area.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const DAY = '2026-11-24';
const TEXT = 'Aruba from Seattle, late Feb, with my wife. Find a flight + hotel, we want hotels on the water.';
const fresh = () => ({ ...data, places: structuredClone(data.places), airports: structuredClone(data.airports) });
beforeEach(() => { resetLearnedForTests(); resetAreasForTests(); });

const pt = (name: string, lat: number, lng: number) => ({ name, lat, lng });
const reply = (name: string, country: string, airport: string, airport_city: string, tz: string, air: [number, number], c: [string, number, number], areas: any[], aliases: string[], region = 'Europe') => ({
  found: true, ask: '', name, country, airport, airport_city, search_code: '', airport_tz: tz, airport_lat: air[0], airport_lng: air[1],
  center: c[0], center_lat: c[1], center_lng: c[2], center_aliases: [], areas, aliases, region,
});
const no = (ask = '') => ({ ...reply('', '', '', '', '', [0, 0], ['', 0, 0], [], []), found: false, ask });
const PLACES: Record<string, any> = {
  Aruba: reply('Aruba', 'AW', 'AUA', 'Aruba', 'America/Aruba', [12.5014, -70.0152], ['Palm Beach', 12.5774, -70.0621], [pt('Palm Beach', 12.5774, -70.0621), pt('Eagle Beach', 12.5566, -70.063), pt('Oranjestad', 12.5186, -70.0358)], ['aruba'], 'North America'),
  Maui: reply('Maui', 'US', 'OGG', 'Kahului', 'Pacific/Honolulu', [20.8986, -156.4305], ['Kihei', 20.7644, -156.445], [pt('Kihei', 20.7644, -156.445), pt('Hana', 20.7575, -155.9884)], ['maui'], 'Oceania'),
  Madeira: reply('Madeira', 'PT', 'FNC', 'Funchal', 'Atlantic/Madeira', [32.6979, -16.7745], ['Funchal', 32.6507, -16.9084], [pt('Funchal', 32.6507, -16.9084)], ['madeira']),
  'Lake Como': reply('Lake Como', 'IT', 'MXP', 'Milan', 'Europe/Rome', [45.6306, 8.7281], ['Como', 45.808, 9.0852], [pt('Como', 45.808, 9.0852), pt('Bellagio', 45.9862, 9.2586)], ['lake como']),
  Spain: no('Which part of Spain: Barcelona, Madrid or Seville?'),
  Atlantis: no(),
};
/** Every Claude call by what it asks: a place, a country's entry page, where to stay, else the reading. */
function claude(reading: any, log: string[] = []) {
  return fakeFetch([{ match: (u) => u.includes('anthropic.com'), respond: (_u, init) => {
    const first = JSON.parse(init.body).messages[0].content;
    const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 300 }, stop_reason: 'end_turn' } });
    if (first.startsWith('Place:')) { log.push(first); return out(PLACES[first.slice(7).trim()] || no()); }
    if (first.startsWith('Country:')) return out({ found: false, name: '', url: '', publisher: '' });
    if (first.includes('their_words')) { log.push(`area: ${JSON.parse(first).their_words}`); return out({ found: true, name: 'Palm Beach waterfront', lat: 12.5774, lng: -70.0621, radius_km: 1, avoid_core_km: 0 }); }
    return out(reading);
  } }]);
}
const deps = (f: any, d = fresh()) => { const settings = liveSettings(); const { budget, store } = budgetFor(settings); return { settings, budget, store, fetch: f.fn as any, data: d, places: d.places }; };

test('the template lets the model judge: islands, regions, countries, resort and park areas count; only too broad, unclear or unreal is refused, with a question', () => {
  const p: any = citySchema().properties;
  assert.match(p.found.description, /an island, an island group, a region, a country, a resort, lake or park area/);
  assert.match(p.found.description, /so wide that no one base would suit most trips there/); // PLACES-3: the model judges
  assert.doesNotMatch(`${p.found.description} ${citySystemPrompt()}`, /false for a country|not a city or town/);
  assert.match(p.ask.description, /one short question/);
  assert.match(p.name.description, /never its main town/);
});

test('Aruba, Maui, Madeira and Lake Como are placed under their own names, with their airport and centre', async () => {
  const f = claude(null);
  const d = deps(f);
  const l = await learnCities(['Aruba', 'Maui', 'Madeira', 'Lake Como'], { ...d, maxNew: 4 });
  assert.deepEqual([l.failed, l.keys], [[], { aruba: 'aruba', maui: 'maui', madeira: 'madeira', 'lake como': 'lake_como' }]);
  const c = d.data.places.cities;
  assert.deepEqual(['aruba', 'maui', 'madeira', 'lake_como'].map((k) => [c[k].name, c[k].airport, c[k].anchor]), [['Aruba', 'AUA', 'Palm Beach'], ['Maui', 'OGG', 'Kihei'], ['Madeira', 'FNC', 'Funchal'], ['Lake Como', 'MXP', 'Como']]);
  assert.equal(d.data.airports.MXP.city, 'Milan', 'the airport keeps its own city\'s name');
  assert.deepEqual(Object.keys(c.maui.areas), ['kihei', 'hana'], 'no distance rule (2026-12-07): the AI\'s areas are kept');
});

test('code still checks types; a place whose areas have no point keeps its centre only', () => {
  const r: any = checkCity({ ...PLACES.Maui, areas: [pt('Hana', 95, -155.9884)] }, 'Maui');
  assert.equal(r.city.areas, undefined);
  assert.deepEqual([r.city.anchor, r.city.anchor_lat], ['Kihei', 20.7644]);
  assert.equal((checkCity({ ...PLACES.Aruba, airport: 'AUAX' }, 'Aruba') as any).error, 'bad_airport');
  assert.equal((checkCity({ ...PLACES.Aruba, airport_tz: 'America/Nowhere' }, 'Aruba') as any).error, 'bad_tz');
  assert.equal((checkCity({ ...PLACES.Aruba, airport_lat: 18.43, airport_lng: -66.0 }, 'Aruba') as any).error, undefined); // NOAIR-4: no distance rule
});

test('too broad → the model\'s question; made up → none; neither is kept, so the next asking looks again', async () => {
  const log: string[] = [];
  const d = deps(claude(null, log));
  const l = await learnCities(['Spain', 'Atlantis'], d);
  assert.deepEqual([l.failed, l.asks], [['Spain', 'Atlantis'], { spain: 'Which part of Spain: Barcelona, Madrid or Seville?' }]);
  assert.equal(await d.store.getResult(LEARNED_DOC), null);
  await learnCities(['Spain'], d);
  assert.equal(log.filter((x) => x === 'Place: Spain').length, 2);
  // The model changes its answer: the place is taken then.
  const was = PLACES.Aruba;
  PLACES.Aruba = no();
  assert.deepEqual((await learnCities(['Aruba'], d)).failed, ['Aruba']);
  PLACES.Aruba = was;
  assert.equal((await learnCities(['Aruba'], d)).keys.aruba, 'aruba');
});

const reading = (dest: string, other: any[] = []) => {
  const r = JSON.parse(recorded('anthropic-intake.json').content[1].text);
  return {
    ...r, origin: { city: 'seattle', mark: 'read' }, destination: { city: dest, ambiguous: 'none', mark: dest === 'none' ? 'default' : 'read' }, other_places: other,
    dates: { start: '', end: '', nights: -1, window_start: '2027-02-20', window_end: '2027-02-28', window_quote: 'late Feb' },
    travelers: { adults: 2, children_ages: [], mark: 'inferred' }, anchor: { said: 'on the water', walkable: 'off' }, unchecked_wishes: ['hotels on the water'],
  };
};

test('the Aruba message: Aruba, Seattle, late Feb, two adults and the waterfront all survive; only the week is open', async () => {
  for (const r of [reading('Aruba'), reading('none', [{ name: 'Aruba', role: 'destination' }])]) {
    resetAreasForTests();
    const log: string[] = [];
    const d = deps(claude(r, log));
    const { brief, source, learned } = await readTrip(TEXT, DAY, d);
    assert.equal(source, 'claude');
    assert.deepEqual(log, ['Place: Aruba', 'area: on the water']);
    assert.deepEqual([brief.origin.value, brief.destination.value, brief.travelers.adults], ['seattle', 'aruba', 2]);
    assert.deepEqual([brief.dates.window.start, brief.dates.window.end], ['2027-02-20', '2027-02-28']);
    assert.deepEqual([brief.prefs.area.name, brief.prefs.area.said], ['Palm Beach waterfront', 'on the water']);
    assert.deepEqual([brief.unknown_places, brief.extra_destinations, brief.unsupported], [[], [], null]);
    assert.equal(brief.notes.some((n: string) => /couldn't find/.test(n)), false);
    const ids = brief.questions.map((q: any) => q.id);
    assert.equal(ids[0], 'dates');
    assert.ok(!ids.some((i: string) => /origin|destination|travelers|adults/.test(i)), ids.join());
    assert.ok(learned!.cities.aruba && learned!.airports.AUA, 'the page adds it to its lists');
  }
});

test('"Spain" in the trip\'s words: the note is the question, not "couldn\'t find"', async () => {
  const { brief } = await readTrip('Spain from Seattle, late Feb, with my wife', DAY, deps(claude({ ...reading('none', [{ name: 'Spain', role: 'destination' }]), anchor: '', unchecked_wishes: [] })));
  assert.equal(brief.destination.value, null);
  assert.deepEqual(brief.notes.filter((n: string) => /Spain/.test(n)), ['Which part of Spain: Barcelona, Madrid or Seville?']);
});

test('plan_trip: Aruba is handed to the page with the go-ahead; Spain comes back as the question to ask', async () => {
  const go = async (place: string) => {
    const d = deps(claude(null));
    const c: any = { ...d, message: TEXT, onePage: true, view: { state: 'empty' }, actions: [], log: [], brief: null, result: null };
    const out = await runTool('plan_trip', { agreed: '', ready_to_search: true, places: [place], new_trip: false, home_city: '' }, c);
    return { c, out };
  };
  const a = await go('Aruba');
  assert.deepEqual([a.c.actions[0].type, a.c.actions[0].places, a.c.actions[0].ready, a.c.actions[0].what], ['plan', ['aruba'], true, 'Planning Aruba']);
  const s = await go('Spain');
  assert.deepEqual(s.c.actions, []);
  assert.match(JSON.stringify(s.out), /too broad or unclear for one airport.*Which part of Spain: Barcelona, Madrid or Seville\?/);
  assert.doesNotMatch(JSON.stringify(s.out), /town with an airport/);
});
