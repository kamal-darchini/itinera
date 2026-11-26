// HOTEL-2 (decision 116): categories that show themselves, more photos from LiteAPI's own hotel content, and the facts
// the traveler picks for the cards. Every provider answer here is a stub: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotelShelves, shelfMembers, shelfLead, valueFrontier, FIXED_CATEGORIES } from '../../src/curation/shelves.js';
import { cardFactItems, suggestFacts, cleanFactKeys, cleanFactPlace, walkMinutesTo, CARD_FACTS_MAX } from '../../src/curation/card-facts.js';
import { applyHotelDetails, cardPhotos, sizeForRoom, photosOf } from '../../src/curation/hotel-details.js';
import { mapHotelDetails, hotelImages, roomSizeM2, HOTEL_IMAGES_MAX } from '../../lib/providers/liteapi.ts';
import { hotelDetails, hotelCacheId } from '../../lib/hotel-details.ts';
import { cleanPrefs } from '../../lib/prefs.ts';
import { packJson } from '../../lib/trip.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { askTools } from '../../lib/ask/schema.ts';
import { budgetFor, fakeFetch, data, NOW, liveSettings, providerRoutes, lisbonBrief } from './helpers.ts';

const DETAIL = 'https://api.liteapi.travel/v3.0/data/hotel?';

/** A priced, passing LiteAPI stay. */
const stay = (id: string, o: any = {}) => ({
  kind: 'stay', id: `s-${id}`, hotel_id: id, source: 'LiteAPI', name: `Hotel ${id}`, total: 1000, nights: 4, failures: [],
  stars: 4, review: { score10: 8.5, count: 400 }, minutes_to_anchor: 10, anchor_mode: 'walk', walk_min: 10,
  lat: 38.7106, lng: -9.1422, cancellation: { free: true, deadline: '2026-03-01' }, room: { type: 'Double Room' },
  photo: { main: `https://img.example/${id}-main.jpg`, thumb: null, credit: 'LiteAPI' }, ...o,
});
const brief: any = { destination: { value: 'lisbon' }, toggles: {}, prefs: {}, travelers: { adults: 2, children: [] } };

test('Best value is the price/rating frontier: no other stay is both cheaper and better rated; cheapest a night first; within the budget left', () => {
  const pool = [
    stay('a', { total: 800, review: { score10: 8.2, count: 300 } }), // cheapest
    stay('b', { total: 840, review: { score10: 8.1, count: 300 } }), // dominated by a
    stay('c', { total: 1000, review: { score10: 9.1, count: 300 } }), // on it
    stay('d', { total: 1200, review: { score10: 9.0, count: 300 } }), // dominated by c
    stay('e', { total: 1600, review: { score10: 9.6, count: 300 } }), // on it
  ];
  const ids = (l: any[]) => l.map((s) => s.hotel_id);
  assert.deepEqual(ids(shelfMembers('value', pool, brief, {})), ['a', 'c', 'e']);
  assert.deepEqual(ids([...valueFrontier(pool, 1100)]).sort(), ['a', 'c'], 'within what is left of the budget');
  assert.deepEqual(shelfLead('value', pool[2]), { text: '$250/night · 9.1', ai: false });
  // Same hotels in any order → the same members and order (stable tie-break on the hotel id).
  const tie = [stay('y', { total: 900, review: { score10: 8.8, count: 90 } }), stay('x', { total: 900, review: { score10: 8.8, count: 90 } })];
  assert.deepEqual(ids(shelfMembers('value', tie, brief, {})), ['x', 'y']);
  assert.deepEqual(ids(shelfMembers('value', [...tie].reverse(), brief, {})), ['x', 'y']);
});

test('Each tab leads with its own measure; the stars are their own tab (4★ only when no 5★); counts are the cards the tab holds', () => {
  const pool = [
    stay('t1', { stars: 5, review: { score10: 9.4, count: 1820 }, walk_min: 4, minutes_to_anchor: 4 }),
    stay('t2', { stars: 4, review: { score10: 9.2, count: 150 }, total: 900 }),
    stay('t3', { stars: 3, review: { score10: 9.6, count: 40 }, total: 700 }), // too few reviews to be Top rated
  ];
  const sh = hotelShelves(pool, brief, { anchor: 'Chiado' });
  const keys = sh.map((x: any) => x.key);
  assert.ok(keys.includes('five') && !keys.includes('four'), '4★ only when there is no 5★');
  assert.deepEqual(keys, FIXED_CATEGORIES.filter((k) => keys.includes(k)), 'the fixed order');
  for (const x of sh) assert.equal(x.count, shelfMembers(x.key, pool, brief, { anchor: 'Chiado' }).length, x.key);
  assert.deepEqual(shelfMembers('toprated', pool, brief, {}).map((s: any) => s.hotel_id), ['t1', 't2'], 'stars never decide Top rated');
  assert.deepEqual(shelfLead('toprated', pool[0]), { text: '9.4 · 1,820 reviews', ai: false });
  assert.deepEqual(shelfLead('five', pool[0]), { text: '5★ · 9.4', ai: false });
  assert.deepEqual(shelfLead('closest', pool[0], { anchor: 'Chiado' }), { text: '4 min walk to Chiado', ai: false });
  assert.deepEqual(shelfLead('closest', stay('r', { near_area: { name: 'Palm Beach' } })), { text: 'In the Palm Beach area', ai: true });
  assert.deepEqual(shelfLead('closest', stay('q', { walk_min: null, minutes_to_anchor: 18, anchor_mode: 'transit' }), { anchor: 'Chiado' }), { text: '18 min by transit to Chiado', ai: false });
  assert.deepEqual(shelfLead('story', pool[0], { stories: { 'Hotel t1': 'former royal palace' } }), { text: 'Former royal palace', ai: true });
  assert.deepEqual(shelfLead('rec', pool[0], { reason: 'Closer and better rated · $50 more than Best value' }), { text: 'Closer and better rated', ai: false }, 'the price is the trade-off line\'s');
  assert.equal(shelfLead('story', pool[0], { stories: {} }), null);
  assert.equal(shelfLead('toprated', stay('n', { review: { score10: 0, count: 0 } }))!.text, 'No score');
});

/** A /data/hotel answer as LiteAPI's docs shape it (hotelImages, rooms with sizes). Holds no key. */
const DETAILS = { data: {
  id: 'lp9', main_photo: 'https://static.example/lp9/main.jpg',
  hotelImages: [
    { url: 'https://static.example/lp9/3.jpg', urlHd: '', caption: 'Pool', order: 3, defaultImage: false },
    { url: 'https://static.example/lp9/1.jpg', urlHd: 'https://static.example/lp9/1-hd.jpg', caption: 'Lobby <b>', order: 1, defaultImage: false },
    { url: 'https://static.example/lp9/0.jpg', urlHd: 'https://static.example/lp9/0-hd.jpg', caption: '', order: 9, defaultImage: true },
    { url: 'http://insecure.example/x.jpg', caption: 'dropped', order: 0 },
    { url: 'https://static.example/lp9/1.jpg', urlHd: 'https://static.example/lp9/1-hd.jpg', order: 2 }, // the same photo again
  ],
  checkinCheckoutTimes: { checkin_start: '03:00 PM', checkout: '11:00 AM' },
  rooms: [{ roomName: 'Double Room', roomSizeSquare: 22, roomSizeUnit: 'm2', bedTypes: [{ quantity: 1, bedType: 'Queen bed' }] }, { roomName: 'Suite', roomSizeSquare: 538, roomSizeUnit: 'sqft', bedTypes: [] }],
} };

test('More photos from the same details call: the default first, then by order, https only, deduped, HD when given; room sizes in m²', () => {
  const d = mapHotelDetails('lp9', DETAILS);
  assert.deepEqual(d.images, [
    { url: 'https://static.example/lp9/0-hd.jpg' },
    { url: 'https://static.example/lp9/1-hd.jpg', caption: 'Lobby b' },
    { url: 'https://static.example/lp9/3.jpg', caption: 'Pool' },
  ]);
  assert.deepEqual(d.rooms, [{ name: 'Double Room', beds: 'Queen bed', size_m2: 22 }, { name: 'Suite', beds: '', size_m2: 50 }]);
  assert.deepEqual(hotelImages({ main_photo: 'https://static.example/m.jpg' }), [{ url: 'https://static.example/m.jpg' }], 'no gallery: the main photo');
  assert.equal(hotelImages({ hotelImages: Array.from({ length: 30 }, (_, i) => ({ url: `https://s.example/${i}.jpg`, order: i })) }).length, HOTEL_IMAGES_MAX);
  assert.equal(roomSizeM2({ roomSizeSquare: 0 }), null);
  assert.equal(roomSizeM2({ roomSizeSquare: 20, roomSizeUnit: 'cubits' }), null, 'an unknown unit is never guessed');
  // Merged into every stay of that hotel; the card shows the main photo first, then the hotel's, at most 5.
  const s: any = stay('lp9', { room: { type: 'Double Room' } });
  const root = { result: { stays: [s] } };
  assert.equal(applyHotelDetails(root, d), 1);
  assert.equal(s.room.size_m2, 22);
  assert.equal(s.photo.more.length, 3);
  assert.deepEqual(cardPhotos(s.photo).map((p: any) => p.url), ['https://img.example/lp9-main.jpg', 'https://static.example/lp9/0-hd.jpg', 'https://static.example/lp9/1-hd.jpg', 'https://static.example/lp9/3.jpg']);
  assert.equal(cardPhotos({ main: 'https://a.example/1.jpg', more: Array.from({ length: 9 }, (_, i) => ({ url: `https://a.example/m${i}.jpg` })) }).length, 5);
  assert.deepEqual(cardPhotos({ main: null, thumb: null }), [], 'no photo: the frame keeps its placeholder');
  assert.equal(sizeForRoom(d, 'Twin Room'), null, 'another room: not stated, never another room\'s size');
  assert.deepEqual(photosOf({ images: [{ url: 'javascript:x' }] }), []);
});

test('One details call per hotel, cached 7 days across searches; an answer cached before photos were read is fetched again once', async () => {
  const settings = liveSettings({});
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([{ match: (u: string) => u.startsWith(DETAIL), respond: () => ({ body: DETAILS }) }, ...providerRoutes()]);
  let t = 0;
  const deps: any = { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW + (t++), newId: () => 'run-1', waitMs: 0 };
  const events: SearchEvent[] = [];
  await runSearch(await lisbonBrief(), {}, deps, (e) => events.push(e));
  assert.equal(f.calls.filter((c: any) => c.url.startsWith(DETAIL)).length, 0, 'the search itself asks for no details');
  // An older answer (no v, no photos), well inside its 7 days.
  await store.saveResult({ run_id: hotelCacheId('lp1'), checked_at: new Date(NOW).toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify({ hotel_id: 'lp1', check_in: '15:00' })) });
  const one = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(one.status, 200);
  assert.equal(one.body.images.length, 3);
  const two = await hotelDetails('run-1', 'lp1', deps);
  assert.equal(two.body.cached, true);
  assert.equal(two.body.images.length, 3);
  assert.equal(f.calls.filter((c: any) => c.url.startsWith(DETAIL)).length, 1, 'one call, then the cache');
});

test('The traveler picks the card facts: up to 4, in order; a fact the hotel doesn\'t give reads "not stated" ("…" while its details load)', () => {
  assert.deepEqual(cleanFactKeys(['board', 'board', 'nope', 'place', 'cancel', 'room_size', 'beds']), ['board', 'place', 'cancel', 'room_size']);
  assert.equal(CARD_FACTS_MAX, 4);
  const beach = cleanFactPlace({ name: 'Praia <x>', lat: 38.7, lng: -9.15, city: 'lisbon' })!;
  assert.equal(beach.name, 'Praia x');
  const s: any = stay('f1', { board: 'Breakfast Included', room: { type: 'Double', size_m2: 22, beds: 'Queen bed' }, check_in: '15:00' });
  const items = cardFactItems(s, ['board', 'place', 'cancel', 'room_size', 'beds'], { place: beach });
  assert.deepEqual(items.map((x: any) => [x.label, x.text]), [['Meals', 'Breakfast Included'], ['To Praia x', `about ${walkMinutesTo(s, beach)} min walk`], ['Cancellation', 'free until Mar 1'], ['Room', '22 m²']]);
  const bare: any = stay('f2', { board: null, room: { type: 'Double' }, cancellation: undefined, lat: null });
  assert.deepEqual(cardFactItems(bare, ['board', 'place', 'cancel', 'check_in'], { place: beach }).map((x: any) => x.text), ['not stated', 'not stated', 'not stated', 'not stated']);
  assert.deepEqual(cardFactItems(bare, ['room_size', 'beds'], { loading: true }).map((x: any) => x.text), ['…', '…']);
  // Far away: kilometres, still our estimate.
  assert.match(cardFactItems(s, ['place'], { place: { name: 'Sintra', lat: 38.8, lng: -9.39 } })[0].text, /^about \d+ km$/);
  // Closest already leads with the walk to the anchor: that distance isn't said twice.
  assert.deepEqual(cardFactItems(s, ['place', 'board'], { place: { name: 'Chiado', lat: 38.71, lng: -9.14, anchor: true }, lead: 'closest' }).map((x: any) => x.key), ['board']);
});

test('A starting set from the trip (resort: meals + its beach area; city: the walk + cancellation), saved per user in prefs', () => {
  const pt = { name: 'Chiado', lat: 38.7106, lng: -9.1422 };
  assert.deepEqual(suggestFacts(brief, { place: pt }).keys, ['place', 'cancel', 'board']);
  const resort: any = { ...brief, toggles: { stay_style: { on: true, kind: 'resort', strength: 'hard' } }, prefs: { area: { value: 'ai', name: 'Palm Beach', lat: 12.57, lng: -70.04, radius_km: 3, spread: true, ai: true } } };
  const sg = suggestFacts(resort, { place: { name: 'Palm Beach', lat: 12.57, lng: -70.04 } });
  assert.equal(sg.why, 'resort');
  assert.deepEqual(sg.keys, ['board', 'place', 'cancel']);
  assert.deepEqual(suggestFacts(brief, {}).keys, ['cancel', 'board'], 'no point to measure to: no distance');
  const p = cleanPrefs({ card_facts: { keys: ['board', 'x', 'place'], places: { lisbon: { name: 'Praia', lat: 38.7, lng: -9.15 }, '../x': { name: 'y', lat: 1, lng: 1 } } } });
  assert.deepEqual(p, { card_facts: { keys: ['board', 'place'], places: { lisbon: { name: 'Praia', lat: 38.7, lng: -9.15 } } } });
  assert.equal(cleanPrefs({ card_facts: 'all' }), null);
});

test('The chat can set the card facts through arrange (card_facts, card_place)', () => {
  const t: any = askTools({ onePage: true }).find((x) => x.name === 'arrange');
  assert.deepEqual(t.input_schema.properties.card_facts.items.enum, ['board', 'place', 'cancel', 'room_size', 'beds', 'check_in']);
  assert.equal(t.input_schema.properties.card_place.type, 'string');
  assert.deepEqual(t.input_schema.required, ['scope'], 'still optional: an arrangement without them is unchanged');
});
