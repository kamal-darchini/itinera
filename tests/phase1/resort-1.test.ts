// RESORT-1 (Kamal: "Aruba is similar to the Caribbean. I would look for resorts, not cities, so the AI needs to
// understand it"): the kind of stay (the AI judges, code checks), the search along the AI's stay areas, the hotels judged
// once, the order and filter, the words on the page. Stubs only (no network).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { readStayStyle, checkStyleReading, withStayStyle, styleArea, styleSchema } from '../../lib/stay-style.ts';
import { judgeStories, checkKinds, namedIn, storiesSchema, resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetAreasForTests } from '../../lib/stay-area.ts';
import { liteapiStays } from '../../lib/providers/liteapi.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runTool, briefOps } from '../../lib/ask/tools.ts';
import { hotelFacts, briefFacts } from '../../lib/ask/snapshot.ts';
import { discoverSystemPrompt, discoverSchema } from '../../lib/discover.ts';
import { checkStayArea, effectiveConfig, stayAreaText, anchorPoint } from '../../src/curation/prefs.js';
import { styleWant, styleChipText, kindsText, styleRank, checkStyle, nearAreaText } from '../../src/curation/style.js';
import { stayFailures } from '../../src/curation/checks.js';
import { hotelShelves, shelfMembers } from '../../src/curation/shelves.js';
import { hotelPicks } from '../../src/curation/rank.js';
import { claimsFit } from '../../src/curation/arrange.js';
import { hotelCard } from '../../src/curation/mix.js';
import { stayDistanceText, noteText } from '../../src/curation/present.js';
import { setBriefField } from '../../src/intake/parse.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, lisbonBrief, providerRoutes, recorded, isStyleCall } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 80 }, stop_reason: 'end_turn' } });
const ARUBA = { name: 'Aruba', country: 'AW', airport: 'AUA', anchor: 'Oranjestad', anchor_lat: 12.5186, anchor_lng: -70.0358, aliases: ['aruba'], areas: {}, learned: true };
const CANCUN = { name: 'Cancun', country: 'MX', airport: 'CUN', anchor: 'Downtown Cancun', anchor_lat: 21.1619, anchor_lng: -86.8515, aliases: ['cancun'], areas: {}, learned: true };
const fresh = () => { const d = structuredClone({ places: data.places, airports: data.airports }); d.places.cities.aruba = structuredClone(ARUBA); d.places.cities.cancun = structuredClone(CANCUN); return { ...data, ...d }; };
const PALM = { name: 'Palm Beach', lat: 12.5774, lng: -70.0621, radius_km: 2.5 };
const EAGLE = { name: 'Eagle Beach', lat: 12.5566, lng: -70.063, radius_km: 2 };
const AUA = { airport: 'AUA', city: 'Aruba', country: 'AW', tz: 'America/Aruba', lat: 12.5014, lng: -70.0152 };
const CUN = { airport: 'CUN', city: 'Cancun', country: 'MX', tz: 'America/Cancun', lat: 21.0365, lng: -86.8771 };
const NONE = { intent: 'city', kind: 'none', strength: 'lean', said: '', covers: [], place: '', wider: [], ask: '', region: '', areas: [], gateway: { airport: '', city: '', country: '', tz: '', lat: 0, lng: 0 } };
const STYLES: Record<string, any> = {
  'resorts in Aruba': { ...NONE, intent: 'resort', kind: 'resort', strength: 'firm', said: 'resorts', place: 'Aruba', areas: [PALM, EAGLE], gateway: AUA },
  'all-inclusive in Cancun': { ...NONE, intent: 'resort', kind: 'all_inclusive', strength: 'firm', said: 'all-inclusive', place: 'Cancun', gateway: CUN, areas: [{ name: 'Hotel Zone', lat: 21.1056, lng: -86.7636, radius_km: 9 }] },
  'Aruba, late Feb': { ...NONE, intent: 'resort', kind: 'resort', strength: 'lean', said: 'Aruba', place: 'Aruba', areas: [PALM, EAGLE], gateway: AUA },
  'city hotel in Lisbon': { ...NONE, place: 'Lisbon' },
};
async function read(words: string, reading: (r: any) => void, style: any = undefined) {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d = fresh();
  const f = fakeFetch([{ match: () => true, respond: (_u, init) => {
    if (isStyleCall(init)) return out(style !== undefined ? style : STYLES[words] || NONE);
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.anchor = { said: '', walkable: 'off' };
    reading(r);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const r = await readTrip(words, TODAY, { settings, budget, store, fetch: f.fn as any, places: d.places, data: d as any, config: data.config });
  return { ...r, calls: f.calls, d };
}
beforeEach(() => { resetStoriesForTests(); resetAreasForTests(); });

// ---- 1. The reading ----------------------------------------------------------------------------
test('"resorts in Aruba": only resorts, along Palm Beach and Eagle Beach; the words are no longer "can\'t check"', async () => {
  const r = await read('resorts in Aruba', (x) => { x.destination.city = 'aruba'; x.unchecked_wishes = ['resorts', 'near the beach', 'quiet']; }, { ...STYLES['resorts in Aruba'], covers: ['near the beach', 'resorts'] });
  const t = r.brief.toggles.stay_style;
  assert.deepEqual(t, { on: true, kind: 'resort', strength: 'hard', mark: 'read', said: 'resorts' });
  assert.equal(r.brief.prefs.area.name, 'Palm Beach');
  assert.deepEqual(r.brief.prefs.area.more.map((m: any) => m.name), ['Eagle Beach']);
  assert.equal(stayAreaText(r.brief.prefs.area), 'Palm Beach and Eagle Beach');
  assert.deepEqual([r.brief.anchor.value, r.brief.wishes], ['Palm Beach', ['near the beach', 'quiet']], 'a wish they did not write here is not called covered');
  assert.equal(styleChipText(t, 'Aruba'), 'Only resorts (you said "resorts")');
  assert.equal(r.calls.length, 2, 'the reading and one kind-of-stay call beside it');
});

test('"all-inclusive in Cancun": that kind, along the Hotel Zone, not downtown', async () => {
  const r = await read('all-inclusive in Cancun', (x) => { x.destination.city = 'cancun'; });
  assert.deepEqual([r.brief.toggles.stay_style.kind, r.brief.toggles.stay_style.strength, r.brief.anchor.value], ['all_inclusive', 'hard', 'Hotel Zone']);
});

test('"Aruba, late Feb": resorts first as our guess (soft), shown as such and changeable; taking another place drops the guess', async () => {
  const r = await read('Aruba, late Feb', (x) => { x.destination.city = 'aruba'; });
  const t = r.brief.toggles.stay_style;
  assert.deepEqual([t.kind, t.strength, t.mark, t.lean], ['resort', 'soft', 'inferred', true]);
  assert.equal(styleChipText(t, 'Aruba'), 'Resorts first (our guess for Aruba)');
  const only = setBriefField(r.brief, 'toggle:stay_style', { on: true, kind: 'resort', strength: 'hard' }, r.d.places);
  assert.equal(styleChipText(only.toggles.stay_style, 'Aruba'), 'Only resorts (you set it)');
  assert.equal(only.toggles.stay_style.lean, undefined);
  const lisbon = setBriefField(r.brief, 'destination', 'lisbon', r.d.places);
  assert.deepEqual([lisbon.toggles.stay_style, lisbon.prefs.area, lisbon.anchor.value], [undefined, undefined, 'Chiado']);
});

test('"city hotel in Lisbon", and a plain city trip: nothing changes', async () => {
  const r = await read('city hotel in Lisbon', () => {});
  assert.deepEqual([r.brief.toggles.stay_style, r.brief.prefs?.area, r.brief.anchor.value], [undefined, undefined, 'Chiado']);
  const plain = await read('a week in Lisbon', () => {});
  assert.equal(plain.brief.toggles.stay_style, undefined);
  assert.equal(styleWant(plain.brief), null);
});

test('guards: words they never wrote are our guess; unknown kinds, far or bad areas are dropped; 2 cities and paid calls off change nothing', async () => {
  assert.equal(checkStyleReading({ intent: 'resort', kind: 'resort', strength: 'firm', said: 'luxury resort', areas: [] }, 'Aruba in February')!.strength, 'lean');
  assert.equal(checkStyleReading({ intent: 'resort', kind: 'castle', strength: 'firm', said: 'x', areas: [] }, 'x'), null);
  const d = fresh();
  const st = (areas: any[]): any => ({ intent: 'resort', kind: 'resort', strength: 'lean', said: '', areas });
  assert.equal(styleArea(st([{ name: 'Waikiki', lat: 21.28, lng: -157.83, radius_km: 3 }]), d.places, 'aruba').name, 'Waikiki', 'no distance rule (2026-12-07): the AI\'s call');
  assert.equal(styleArea(st([{ name: 'Waikiki', lat: 21.28, lng: 'x', radius_km: 3 }]), d.places, 'aruba'), null, 'not a point');
  assert.equal(styleArea(st([{ ...PALM, lat: 95 }, EAGLE]), d.places, 'aruba').name, 'Eagle Beach', 'the one that holds');
  assert.equal(checkStayArea({ ...PALM, spread: true, more: [{ ...EAGLE, radius_km: 400 }] }, d.places, 'aruba').more, undefined);
  const two = { destination: { value: 'aruba' }, cities: [{ value: 'aruba' }, { value: 'lisbon' }], toggles: {} };
  assert.equal(withStayStyle(two, st([PALM]), d.places), two);
  const settings = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const f = fakeFetch([]);
  assert.equal((await readStayStyle('resorts', { settings, budget: budgetFor(settings).budget, fetch: f.fn as any })).style, null);
  assert.equal(f.calls.length, 0);
  assert.equal(JSON.stringify(styleSchema()).includes('anyOf'), false);
  const b = { ...(await lisbonBrief()), toggles: { ...(await lisbonBrief()).toggles, stay_style: { on: true, kind: 'castle', strength: 'hard', mark: 'read' } } };
  assert.equal(validateBrief(b, data.places, TODAY).toggles.stay_style, undefined);
  assert.equal(checkStyle({ on: true, kind: 'villa', strength: 'soft', mark: 'set', said: '<b>' })!.said, ' b ');
});

// ---- 2. The search -------------------------------------------------------------------------------
async function arubaBrief(strength = 'hard', more = true) {
  const d = fresh();
  const base = await lisbonBrief();
  const b = { ...base, destination: { value: 'aruba', mark: 'read', ambiguous: null }, anchor: { value: 'Oranjestad', mark: 'default', said: null } };
  const style = { ...STYLES['resorts in Aruba'], strength: strength === 'hard' ? 'firm' : 'soft', areas: more ? [PALM, EAGLE] : [PALM] };
  return { d, b: withStayStyle(b, style, d.places) };
}

test('LiteAPI: both stay areas are listed (one list call per area a search, shared by its windows), resorts are never cut for distance', async () => {
  const { d, b } = await arubaBrief();
  const base = recorded('liteapi-data-hotels.json').data[0];
  const rate = recorded('liteapi-rates-lis.json').data[0];
  const mk = (id: string, type: string, lat: number, lng: number) => ({ ...base, id, name: `Stay ${id}`, hotelTypeId: undefined, hotelType: type, latitude: lat, longitude: lng });
  const palm = [mk('near1', 'Guest house', 12.5775, -70.0621), mk('near2', 'Hotel', 12.5776, -70.0622), mk('far', 'Resort', 12.5950, -70.0500)];
  const eagle = [mk('e1', 'Resort', 12.5570, -70.0630), palm[1]];
  const urls: string[] = [];
  const f = fakeFetch([
    { match: (u) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotels'), respond: (u) => { urls.push(u); return { body: { data: u.includes('latitude=12.5566') ? eagle : palm } }; } },
    { match: (u) => u === 'https://api.liteapi.travel/v3.0/hotels/rates', respond: (_u, init) => ({ body: { data: JSON.parse(init.body).hotelIds.map((id: string) => ({ ...rate, hotelId: id })) } }) },
  ]);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const ctx: any = { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...d, hotelsPerCall: 2, hotelsPerSearch: 2 } };
  const win = { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' };
  const stays: any[] = await liteapiStays('k', null, true).search(b, win, ctx);
  assert.deepEqual(urls.map((u) => /latitude=([\d.-]+).*radius=(\d+)&limit=(\d+)/.exec(u)!.slice(1)), [['12.5774', '6000', '400'], ['12.5566', '6000', '400'], ['12.5186', '4000', '400']], 'each area, and the usual search (RESORT-2: never fewer than not asking)');
  assert.deepEqual([...new Set(stays.map((s) => s.hotel_id))].sort(), ['e1', 'far'], 'the 2 priced are the resorts, though 2 others are nearer');
  assert.deepEqual(stays.find((s) => s.hotel_id === 'e1').near_area, { name: '' }, 'its area comes from its listing, never from the AI\'s point');
  await liteapiStays('k', null, true).search(b, { ...win, key: 'k2', check_in: '2027-10-06' }, ctx);
  assert.equal(urls.length, 3, 'the windows share the lists');
  assert.ok(effectiveConfig(data.config, b).stay_checks.S1_max_minutes_to_anchor >= 30);
  assert.equal((anchorPoint(d.places, b) as any).spread, true);
});

test('LiteAPI: a city trip asks exactly what it did (one list, 4 km, 200)', async () => {
  const urls: string[] = [];
  const f = fakeFetch([
    { match: (u) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotels'), respond: (u) => { urls.push(u); return { body: { data: [] } }; } },
  ]);
  const settings = liveSettings();
  await liteapiStays('k', null, true).search(await lisbonBrief(), { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' }, { budget: budgetFor(settings).budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 200 } } as any);
  assert.match(urls[0], /radius=4000&limit=200$/);
});

// ---- 3. Judging ------------------------------------------------------------------------------------
const hotel = (id: string, name: string, over: any = {}) => ({ id: `s-${id}`, hotel_id: id, source: 'LiteAPI', name, total: 900, nights: 6, stars: 4, review: { score10: 8.8, count: 400 }, failures: [], cancellation: { free: true }, room: { type: 'Room' }, minutes_to_anchor: 40, ...over });

test('each hotel is judged once for its kind with its story, in one batched call; kept, reused; a hotel judged before keeps its story; city trips never ask', async () => {
  const settings = liveSettings();
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const asked: any[] = [];
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: (_u, init) => {
    const body = JSON.parse(init.body);
    const list = JSON.parse(body.messages[0].content).hotels;
    const kinds = JSON.stringify(body.output_config).includes('beachfront');
    asked.push({ n: list.length, kinds });
    return out({ hotels: list.map((h: any) => ({ hotel: h.id, historic: /palace/i.test(h.name), story: /palace/i.test(h.name) ? 'former palace' : '', ...(kinds ? { kinds: /resort/i.test(h.name) ? ['resort', 'beachfront', 'castle'] : [], area: /resort/i.test(h.name) ? 'Palm Beach' : 'Zone 3' } : {}) })) });
  } }]);
  const deps = { settings, budget, fetch: f.fn as any, store, now: () => NOW };
  const pool = [hotel('1', 'Aruba Marriott Resort', { description: '<p>On Palm Beach.</p>' }), hotel('2', 'Old Palace Inn')];
  assert.deepEqual([namedIn('Palm Beach', pool[0]), namedIn('Palm Beach', hotel('9', 'Renaissance Aruba Resort', { address: 'L G Smith Boulevard 82' }))], [true, false], 'an area its listing never names is dropped');
  await judgeStories(pool, deps); // a city search first: stories only
  const a = await judgeStories(pool, { ...deps, kinds: true });
  assert.deepEqual(asked, [{ n: 2, kinds: false }, { n: 2, kinds: true }]);
  assert.deepEqual(a.kinds, { 'liteapi|1': ['resort', 'beachfront'], 'liteapi|2': [] });
  assert.deepEqual(a.areas, { 'liteapi|1': 'Palm Beach' }, 'an area with a number is dropped');
  assert.equal(a.stories['Old Palace Inn'], 'former palace');
  resetStoriesForTests();
  const b = await judgeStories(pool, { ...deps, kinds: true });
  assert.deepEqual([b.kinds, asked.length], [a.kinds, 2], 'kept in the store: 0 calls');
  await judgeStories([...pool, hotel('3', 'New Inn')], { ...deps, keptOnly: true });
  assert.equal(asked.length, 2, 'after the plans nothing is asked again');
  assert.deepEqual(checkKinds({ hotels: [{ hotel: 'h1', kinds: ['resort', 'x'] }, { hotel: 'h9', kinds: ['resort'] }, { hotel: 'h2' }] }, ['h1', 'h2']), { h1: ['resort'] });
  assert.equal(JSON.stringify(storiesSchema(['h1'])).includes('kinds'), false);
});

// ---- 4. Order, tab, words ------------------------------------------------------------------------------
const R = (id: string, over: any = {}) => hotel(id, `Resort ${id}`, { stay_kinds: ['resort', 'beachfront'], near_area: { name: 'Eagle Beach' }, total: 2400, ...over });
const C = (id: string, over: any = {}) => hotel(id, `City Inn ${id}`, { stay_kinds: [], near_area: { name: '' }, total: 500, review: { score10: 9.6, count: 900 }, ...over });

test('soft: resorts lead Recommended and every tab; the Resorts tab counts exactly its cards; other stays stay in the other tabs', async () => {
  const { b } = await arubaBrief('soft');
  const pool = [C('c1'), C('c2'), R('r1'), R('r2', { total: 2100 }), C('c3')];
  const hp: any = hotelPicks(pool, b, {});
  assert.ok(hp.picks.every((p: any) => p.offer.stay_kinds.includes('resort')), 'every pick is a resort');
  const so = { brief: b, score: hp.score };
  const shelves: any[] = hotelShelves(pool, b, so);
  assert.deepEqual([shelves[0].key, shelves[0].label, shelves[0].count], ['style', 'Resorts', 2]);
  assert.equal(shelfMembers('style', pool, b, so).length, shelves[0].count);
  assert.deepEqual(shelfMembers('toprated', pool, b, so).map((s: any) => s.hotel_id).sort(), ['c1', 'c2', 'c3'], 'still there');
  assert.equal(hp.picks.some((p: any) => p.labels.includes('Closest')), false, 'no "closest" to a centre');
  const plain: any[] = hotelShelves(pool, await lisbonBrief(), {});
  assert.equal(plain.some((x) => x.key === 'style'), false, 'no tab on a city trip');
});

test('cards: only judged facts, distance to the beach, never minutes to a centre; unjudged or other kinds say nothing', () => {
  const card: any = hotelCard(R('r1'), 'Oranjestad', 'Aruba');
  assert.deepEqual([card.kinds, card.walk], ['Beachfront resort', 'In the Eagle Beach area']);
  assert.equal((hotelCard(R('r1', { stay_kinds: ['resort', 'all_inclusive'] }), 'x', 'y') as any).kinds, 'Resort · all-inclusive offered');
  assert.equal((hotelCard(C('c1'), 'x', 'y') as any).kinds, '');
  assert.equal((hotelCard(hotel('u', 'Beachfront All Inclusive Resort'), 'x', 'y') as any).kinds, '', 'a name alone is not a fact');
  assert.equal(kindsText(hotel('u', 'x', { type: 'Resorts' }))!.by, 'type');
  assert.deepEqual([nearAreaText(C('c1')), stayDistanceText(C('c1'), 'Palm Beach')], ['', ''], 'no area judged: nothing is claimed, and never minutes to a centre');
  assert.match(stayDistanceText(hotel('l', 'x', { minutes_to_anchor: 8, anchor_mode: 'walk' }), 'Chiado'), /^about 8 min walk to Chiado$/);
  // An AI title claims a kind only for cards judged to be it.
  const cs = (xs: any[]) => xs.map((o) => ({ offer: o, labels: [] }));
  assert.equal(claimsFit('Beachfront resorts', cs([R('r1'), R('r2')]), 'any', 'hotel'), true);
  assert.equal(claimsFit('Beachfront resorts', cs([R('r1'), C('c1')]), 'any', 'hotel'), false);
  assert.equal(claimsFit('All-inclusive stays', cs([R('r1')]), 'any', 'hotel'), false);
  // All-inclusive by the rate's own board counts; a resort is only close to it.
  assert.deepEqual([styleRank({ type: 'Hotel', board_all_inclusive: true }, 'all_inclusive'), styleRank(R('r1'), 'all_inclusive'), styleRank(C('c1'), 'all_inclusive')], [2, 1, 0]);
});

test('live fix: a place the source types "Resorts" counts as a hotel does for its bathroom on a resort trip (all 12 Aruba resorts were dropped); a city trip shows it too and says it is not stated (STAY-1)', async () => {
  const { b } = await arubaBrief();
  const s = (): any => ({ ...R('r1'), type: 'Resorts', price_type: 'live_quote', item_url: 'https://x.example', room: { type: 'Guest room', bathroom: 'missing', sleeps: 4, rooms: 1 } });
  const fails = (brief: any, x = s()) => stayFailures(x, { config: effectiveConfig(data.config, brief), brief, now: NOW });
  assert.equal(fails(b).includes('S4'), false);
  const cityStay = s();
  assert.equal(fails(await lisbonBrief(), cityStay).includes('S4'), false);
  assert.deepEqual([cityStay.bathroom_assumed, (hotelCard(cityStay, 'x', 'y') as any).bathroom, (hotelFacts(cityStay) as any).bathroom], [false, 'Bathroom not stated', 'not stated']);
  const shared = s(); shared.room.bathroom = 'shared';
  assert.equal(fails(b, shared).includes('S4'), true, 'a stated shared bathroom still fails');
  assert.equal(fails(b, { ...s(), type: 'Hotels', stay_kinds: [] }).includes('T_stay_style'), true);
  assert.equal(fails({ ...b, toggles: { ...b.toggles, stay_style: { ...b.toggles.stay_style, strength: 'soft' } } }, { ...s(), type: 'Hotels', stay_kinds: [] }).includes('T_stay_style'), false);
});

// ---- The whole search: firm, soft, none found ---------------------------------------------------------------
async function search(strength: 'hard' | 'soft', isResort: (name: string) => boolean, styleOn = true) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  let judged = 0;
  const f = fakeFetch([
    { match: (u, init) => u === ANTHROPIC && String(init.body).includes('which hotels are historic'), respond: (_u, init) => {
      judged += 1;
      const list = JSON.parse(JSON.parse(init.body).messages[0].content).hotels;
      return out({ hotels: list.map((h: any) => ({ hotel: h.id, historic: false, story: '', kinds: isResort(h.name) ? ['resort'] : [] })) });
    } },
    { match: (u) => u === ANTHROPIC, respond: () => ({ status: 429, body: {} }) },
    ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {})),
  ]);
  const b = await lisbonBrief();
  if (styleOn) b.toggles.stay_style = { on: true, kind: 'resort', strength, mark: 'read', said: 'resorts' };
  const events: any[] = [];
  let n = 0;
  await runSearch(b, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'r1' }, (e) => events.push(e));
  const result = events.find((e) => e.type === 'result').result;
  return { result, judged, run: await store.getRun('r1'), b };
}
const names = (r: any) => [...new Set(r.plans.map((p: any) => p.stay.name))];

test('a whole search: firm = only those; soft = the plans are those, the rest still listed; none found = said so, the closest shown; 1 judging call', async () => {
  const plain = await search('hard', () => false, false);
  const all = [...new Set(Object.values(plain.result.stays_by_window).flat().map((s: any) => s.name))] as string[];
  assert.ok(all.length >= 2);
  const pick = all.find((x) => !names(plain.result).slice(0, 1).includes(x))!; // not the one a plain search leads with
  resetStoriesForTests();
  const firm = await search('hard', (x) => x === pick);
  assert.deepEqual([names(firm.result), firm.judged], [[pick], 1]);
  assert.ok(Object.values(firm.result.stays_by_window).flat().every((s: any) => s.name === pick));
  const step: any = (firm.run as any).steps.find((s: any) => s.step === 'stay_style');
  assert.deepEqual([step.passed, step.details.kind], [1, 'resort']);
  resetStoriesForTests();
  const soft = await search('soft', (x) => x === pick);
  assert.deepEqual(names(soft.result), [pick]);
  assert.ok(Object.values(soft.result.stays_by_window).flat().some((s: any) => s.name !== pick), 'the others are still there to choose');
  resetStoriesForTests();
  const none = await search('hard', () => false);
  assert.ok(none.result.plans.length > 0);
  const note = none.result.notes.find((x: any) => x.code === 'style_none');
  assert.equal(noteText(note, none.b), 'No resorts passed our checks for your dates; these stays come closest.');
  assert.equal(plain.result.notes.some((x: any) => x.code === 'style_none'), false);
});

// ---- 5. The chat and Discover --------------------------------------------------------------------------------
test('the chat sets, softens or drops the kind of stay; the model sees judged kinds and the area, never minutes to a centre', async () => {
  const { d, b } = await arubaBrief('hard');
  const r: any = briefOps(b, { stay_style: 'all_inclusive?' }, d.places, data.config);
  assert.deepEqual([r.brief.toggles.stay_style.kind, r.brief.toggles.stay_style.strength, r.chips], ['all_inclusive', 'soft', ['Stays: Only resorts → All-inclusive stays first']]);
  const any: any = briefOps(b, { stay_style: 'any' }, d.places, data.config);
  assert.deepEqual([any.brief.toggles.stay_style.on, any.brief.prefs.area, any.brief.anchor.value], [false, undefined, 'Oranjestad']);
  const same: any = briefOps(b, { stay_style: 'unchanged' }, d.places, data.config);
  assert.deepEqual(same.ops, []);
  const facts: any = hotelFacts(R('r1'));
  assert.deepEqual([facts.kinds_ai, facts.near, facts.to_anchor_min], [['resort', 'beachfront'], 'in the Eagle Beach area', undefined]);
  assert.deepEqual((briefFacts(b, d.places) as any).stay_style, { kind: 'resort', only: true });
  // "look for resorts" in the chat on an Aruba trip without a kind: the AI names the areas, code checks them.
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const bare = { ...b, toggles: { ...b.toggles }, prefs: {}, anchor: { value: 'Oranjestad', mark: 'default', said: null } };
  delete bare.toggles.stay_style;
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: () => out(STYLES['resorts in Aruba']) }]);
  const o: any = await runTool('propose_brief_change', { stay_style: 'resort' }, { brief: bare, data: d, settings, budget, fetch: f.fn, onePage: true, screen: 'home', log: [], changes: [], actions: [], proposal: null, store: new MemoryStore(), now: () => NOW } as any);
  assert.equal(f.calls.length, 1);
  assert.match(JSON.stringify(o), /Only resorts/);
  assert.match(JSON.stringify(o), /Palm Beach/);
});

test('Discover: for resort wishes the template asks for resort areas and islands, not only towns', () => {
  assert.match(discoverSystemPrompt(), /resort areas and resort islands/);
  assert.match((discoverSchema() as any).properties.places.items.properties.name.description, /the resort area itself/);
});
