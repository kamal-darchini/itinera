// HOTEL-1 (Kamal: "the hotel section is very messy! really hard for user to pick a hotel"), the server side:
//   (4) Historic & unique decided once per hotel (lib/hotel-stories.ts): one batched Haiku call for hotels never judged,
//       kept by the source's hotel id, reused on later searches (0 calls); a judged hotel always keeps its answer;
//   (5) the chat finds any hotel of the results by name (get_hotel / choose_option), not only the cards in view;
//   (6) where to stay (lib/stay-area.ts, src/curation/prefs.js checkStayArea): Claude places "the suburbs" or
//       "near the beach", code checks it is in the city (≤ 30 km); the LiteAPI list uses its point and radius,
//       drops the core when asked, and measures to that point; the location check lets the whole area pass.
// Stubs only (no network); hotels from tests/recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeStories, mergeStories, checkStories, storyKey, resetStoriesForTests, STORIES_DOC } from '../../lib/hotel-stories.ts';
import { resolveStayArea, unmatchedStayWords, withStayArea, resetAreasForTests } from '../../lib/stay-area.ts';
import { findHotelsByName } from '../../lib/ask/tools.ts';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { validateBrief } from '../../lib/validate.ts';
import { checkStayArea, anchorPoint, effectiveConfig, prefChips, stayAreaText, sanitizePrefs } from '../../src/curation/prefs.js';
import { setBriefField } from '../../src/intake/parse.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, lisbonBrief, recorded } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const reply = (obj: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 900, output_tokens: 120 }, stop_reason: 'end_turn' } });
const hotel = (id: string, name: string, description = '') => ({ id: `s-${id}`, hotel_id: id, source: 'LiteAPI', name, description, total: 500, stars: 4, review: { score10: 8.8, count: 400 }, failures: [] });

/** Judges every hotel asked: historic when its name or description says so (as a model would), and records each request. */
function judgeRoute(asked: string[][]) {
  return {
    match: (u: string) => u === ANTHROPIC,
    respond: (_u: string, init: any) => {
      const list = JSON.parse(JSON.parse(init.body).messages[0].content).hotels;
      asked.push(list.map((h: any) => h.name));
      return reply({ hotels: list.map((h: any) => {
        const t = `${h.name} ${h.about || ''}`;
        const historic = /World Heritage|convent|palace/i.test(t);
        return { hotel: h.id, historic, story: historic ? (/convent/i.test(t) ? 'restored former convent' : 'World Heritage Site building') : '' };
      }) });
    },
  };
}

test('HOTEL-1 (4): Historic & unique is judged once per hotel, kept, and reused: Pestana Vintage stays in it on every search', async () => {
  resetStoriesForTests();
  const settings = liveSettings();
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const asked: string[][] = [];
  const f = fakeFetch([judgeRoute(asked)]);
  const deps = { settings, budget, fetch: f.fn as any, store, now: () => NOW };
  const pool = [
    hotel('lp1', 'Pestana Vintage Porto Hotel & World Heritage Site', 'On the Ribeira riverfront.'),
    hotel('lp2', 'Hotel Moderno', 'A new hotel near the metro.'),
    hotel('lp3', 'Casa do Largo', 'A 17th-century convent, restored.'),
  ];
  const a = await judgeStories(pool, deps);
  assert.equal(f.calls.length, 1, 'one batched call for the 3 hotels never judged');
  assert.deepEqual(asked[0].sort(), pool.map((h) => h.name).sort());
  assert.deepEqual(a.stories, { 'Pestana Vintage Porto Hotel & World Heritage Site': 'World Heritage Site building', 'Hotel Moderno': '', 'Casa do Largo': 'restored former convent' });
  assert.ok(a.log.usd > 0);
  assert.ok(await store.getResult(STORIES_DOC), 'kept in the existing store (one document, like places_learned)');
  // The same hotels again, in another order, after the in-memory copy is gone (another instance): 0 calls, same answers.
  resetStoriesForTests();
  const b = await judgeStories([...pool].reverse(), deps);
  assert.equal(f.calls.length, 1, 'no call: every hotel was judged before');
  assert.deepEqual(b.stories, a.stories);
  // A new hotel joins: one call with only that one.
  const c = await judgeStories([...pool, hotel('lp9', 'Palácio do Freixo', 'A former palace on the Douro.')], deps);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(asked[1], ['Palácio do Freixo']);
  assert.equal(c.stories['Pestana Vintage Porto Hotel & World Heritage Site'], 'World Heritage Site building');
  // The page: a judged hotel's own answer wins over the layout's guess (a judged "no" too); never-judged ones keep the guess.
  assert.deepEqual(mergeStories({ 'Hotel Moderno': 'art deco gem', 'Other Inn': 'old mill' }, c.stories), {
    'Other Inn': 'old mill', 'Pestana Vintage Porto Hotel & World Heritage Site': 'World Heritage Site building', 'Casa do Largo': 'restored former convent', 'Palácio do Freixo': 'World Heritage Site building',
  });
});

test('HOTEL-1 (4): the reply is checked (ids from the list, a short phrase); paid calls off or the cap → no call; hotels without an id are not kept', async () => {
  assert.deepEqual(checkStories({ hotels: [{ hotel: 'h1', historic: true, story: 'former royal palace' }, { hotel: 'h9', historic: true, story: 'x' }, { hotel: 'h2', historic: true, story: 'built in 1820' }, { hotel: 'h3', historic: false, story: 'ignored' }] }, ['h1', 'h2', 'h3']),
    { h1: 'former royal palace', h2: 'Historic or one of a kind', h3: '' });
  assert.equal(storyKey({ hotel_id: 'missing' }), null);
  assert.equal(storyKey({ hotel_id: 'lp1', source: 'LiteAPI' }), 'liteapi|lp1');
  resetStoriesForTests();
  for (const env of [{ ITINERA_SEARCH_ENABLED: 'false' }, { ITINERA_LLM_USD_PER_DAY: '0' }] as Record<string, string>[]) {
    const settings = liveSettings(env);
    const { budget, store } = budgetFor(settings);
    const f = fakeFetch([judgeRoute([])]);
    const r = await judgeStories([hotel('z1', 'Convento Hotel')], { settings, budget, fetch: f.fn as any, store });
    assert.equal(f.calls.length, 0);
    assert.deepEqual(r.stories, {});
  }
});

// ---- (5) the chat sees every hotel ------------------------------------------------------------
test('HOTEL-1 (5): find any hotel of the results by name (accents, case, part of the name), one row per hotel, the chosen flight\'s dates first', () => {
  const s1 = { ...hotel('lp1', 'Pestana Vintage Porto Hotel & World Heritage Site'), id: 'a-w1', total: 900 };
  const s2 = { ...hotel('lp1', 'Pestana Vintage Porto Hotel & World Heritage Site'), id: 'a-w2', total: 700 };
  const s3 = { ...hotel('lp5', 'Pestana Palácio do Freixo'), id: 'b-w1' };
  const f1 = { id: 'f1', total: 1000, stay_window: { key: 'w1' } };
  const result = { flights: [f1], stays_by_window: { w1: [s1, s3], w2: [s2] }, plans: [{ key: 'cheapest', flight: f1, stay: s3 }] };
  const hits = findHotelsByName({ result, picked: { flight_id: 'f1' } }, 'pestana vintage');
  assert.deepEqual(hits.map((h) => h.id), ['a-w1'], 'the offer for the chosen flight\'s dates, though another window is cheaper');
  assert.deepEqual(findHotelsByName({ result, picked: {} }, 'PALACIO').map((h) => h.id), ['b-w1']);
  assert.equal(findHotelsByName({ result, picked: {} }, 'pestana').length, 2);
  assert.deepEqual(findHotelsByName({ result, picked: {} }, 'nowhere inn'), []);
});

// ---- (6) where to stay -----------------------------------------------------------------------
const LISBON_SUBURBS = { name: 'Suburbs of Lisbon', lat: 38.7104, lng: -9.1408, radius_km: 14, avoid_core_km: 4, said: 'in the suburbs' };

test('HOTEL-1 (6): a stay area is checked for types and ranges (radius 0.5–30, no distance rule) and shown as read', () => {
  const ok = checkStayArea(LISBON_SUBURBS, data.places, 'lisbon');
  assert.deepEqual({ ...ok }, { value: 'ai', name: 'Suburbs of Lisbon', lat: 38.7104, lng: -9.1408, radius_km: 14, avoid_core_km: 4, said: 'in the suburbs', source: 'claude', ai: true });
  assert.equal(checkStayArea({ ...LISBON_SUBURBS, lat: 41.15, lng: -8.61 }, data.places, 'lisbon')!.lat, 41.15, 'where it lies is the AI\'s call (2026-12-07)');
  assert.equal(checkStayArea({ ...LISBON_SUBURBS, lat: 95 }, data.places, 'lisbon'), null, 'not a point');
  assert.equal(checkStayArea({ ...LISBON_SUBURBS, radius_km: 80 }, data.places, 'lisbon'), null);
  assert.equal(checkStayArea({ ...LISBON_SUBURBS, name: '' }, data.places, 'lisbon'), null);
  assert.equal(stayAreaText(ok, 'Chiado'), 'Suburbs of Lisbon · 4–14 km from Chiado');
  assert.equal(stayAreaText(checkStayArea({ name: 'Belém Tower', lat: 38.6916, lng: -9.216, radius_km: 1.2, avoid_core_km: 0, said: 'near Belém' }, data.places, 'lisbon')), 'Near Belém Tower · within 1.2 km');
});

test('HOTEL-1 (6): the brief keeps it (setBriefField, the server check), measures to it and lets every stay inside it pass', async () => {
  const b = setBriefField(await lisbonBrief(), 'pref:area', LISBON_SUBURBS, data.places);
  assert.equal(b.prefs.area.ai, true);
  assert.equal(b.anchor.value, 'Suburbs of Lisbon');
  assert.deepEqual(anchorPoint(data.places, b), { name: 'Suburbs of Lisbon', lat: 38.7104, lng: -9.1408, radius_km: 14, avoid_core_km: 4, ai: true });
  assert.equal(effectiveConfig(data.config, b).stay_checks.S1_max_minutes_to_anchor, 69, 'a hotel 14 km out by transit still passes');
  assert.match(prefChips(b).map((c: any) => c.text).join(' | '), /Suburbs of Lisbon · 4–14 km from the centre/);
  // The browser sends it back: checked again (types; a bad point is dropped).
  assert.equal(sanitizePrefs(b.prefs, data.places, 'lisbon').area.radius_km, 14);
  assert.equal(sanitizePrefs({ area: { ...b.prefs.area, lat: 'x' } }, data.places, 'lisbon').area, undefined);
  assert.equal(validateBrief(b, data.places, TODAY).prefs.area.name, 'Suburbs of Lisbon');
});

test('HOTEL-1 (6): LiteAPI lists hotels within the area\'s radius of its point and drops the core; walks are measured to the point', async () => {
  const b = setBriefField(await lisbonBrief(), 'pref:area', LISBON_SUBURBS, data.places);
  const base = recorded('liteapi-data-hotels.json').data[0];
  const rate = recorded('liteapi-rates-lis.json').data[0];
  // 3 hotels: one in the core (1 km), two out of it (6 and 9 km north).
  const hotels = [['c1', 0.009], ['o1', 0.054], ['o2', 0.081]].map(([id, dlat]) => ({ ...base, id, name: `Hotel ${id}`, hotelTypeId: undefined, hotelType: 'Hotel', latitude: 38.7104 + (dlat as number), longitude: -9.1408 }));
  const urls: string[] = [];
  const priced: string[][] = [];
  const f = fakeFetch([
    { match: (u) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotels'), respond: (u) => { urls.push(u); return { body: { data: hotels } }; } },
    { match: (u) => u === 'https://api.liteapi.travel/v3.0/hotels/rates', respond: (_u, init) => { const ids = JSON.parse(init.body).hotelIds; priced.push(ids); return { body: { data: ids.map((id: string) => ({ ...rate, hotelId: id })) } }; } },
  ]);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const stays = await liteapiStays('k', null, true).search(b, { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' },
    { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 200 } } as any);
  assert.match(urls[0], /latitude=38\.7104&longitude=-9\.1408&radius=14000&/);
  assert.deepEqual(priced[0], ['o1', 'o2'], 'the hotel inside the core is not priced');
  assert.ok(stays.length >= 2);
});

test('HOTEL-1 (6): Claude places words the city list doesn\'t know (one call, then kept); a place outside the city is said honestly', async () => {
  resetAreasForTests();
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: (_u, init) => {
    const words = JSON.parse(JSON.parse(init.body).messages[0].content).their_words;
    return reply(/suburb/.test(words) ? { found: true, ...LISBON_SUBURBS } : { found: true, name: 'Madrid', lat: 40.4168, lng: -3.7038, radius_km: 2, avoid_core_km: 0 });
  } }]);
  const deps = { settings, budget, fetch: f.fn as any, places: data.places };
  const a = await resolveStayArea('in the suburbs', 'lisbon', deps);
  assert.equal(a.area.name, 'Suburbs of Lisbon');
  assert.equal(a.area.radius_km, 14);
  await resolveStayArea('in the suburbs', 'lisbon', deps);
  assert.equal(f.calls.length, 1, 'the same words again: no call');
  const far = await resolveStayArea('near the Prado', 'lisbon', deps);
  assert.equal(far.area!.name, 'Madrid', 'no distance rule (2026-12-07): the AI\'s place is kept');
  // The reading: words its list didn't match become the area; the "measured to the centre" note goes.
  const brief = { ...(await lisbonBrief()), anchor: { value: 'Chiado', mark: 'inferred', said: 'in the suburbs' }, notes: ['Distances are measured to Chiado, not "in the suburbs".'] };
  assert.equal(unmatchedStayWords(brief, { prefs: {} }), 'in the suburbs');
  const after = withStayArea(brief, a.area);
  assert.deepEqual([after.anchor.value, after.notes], ['Suburbs of Lisbon', []]);
});
