// Trip model P1, the adapter (docs/specs/trip-model.md, decision 122): every brief shape the app makes or keeps
// today becomes start → [segments] → end and back, the 8 shapes of §1 are plain lists, the limits hold, edits are
// pure, and a reopened trip carries its Trip only behind ITINERA_TRIP_MODEL. No network, no Claude call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toTrip, views, buildTrip, validateTrip, editTrip, tripOf, tripShape, staysOf, movesOf, TRIP_LIMITS } from '../../src/trip/model.js';
import { readTrip, saveSnapshot } from '../../lib/trip.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { validateBrief } from '../../lib/validate.ts';
import { data, json } from './helpers.ts';

const FX = json('tests/fixtures/trip-shapes.json');
const places = { ...data.places, cities: { ...data.places.cities, ...FX.places_extra.cities } };
const B = FX.briefs;
const chain = (t: any) => [t.start?.place ?? null, ...t.segments.map((s: any) => (s.kind === 'stay' ? `${s.place}:${s.nights}` : s.mode)), t.end?.place ?? null];
const base = { dates: { start: '2027-03-12', end: '', nights: -1, mark: 'read' }, travelers: { adults: 2, children: [] } };

// ---- 1. Every brief shape of today -------------------------------------------------------------------------------
const EXPECT: Record<string, { chain: any[]; shape: string; dates: string[]; errors: string[] }> = {
  one_city: { chain: ['seattle', 'flight', 'lisbon:7', 'flight', 'seattle'], shape: '1-city', dates: ['2027-02-20', '2027-02-27'], errors: [] },
  one_city_family: { chain: ['boston', 'flight', 'osaka:10', 'flight', 'boston'], shape: '1-city', dates: ['2027-04-08', '2027-04-18'], errors: [] },
  two_city_flight: { chain: ['seattle', 'flight', 'lisbon:4', 'flight', 'paris:3', 'flight', 'seattle'], shape: '2-city', dates: ['2027-03-12', '2027-03-16', '2027-03-19'], errors: [] },
  two_city_ground: { chain: ['seattle', 'flight', 'lisbon:4', 'ground', 'porto:3', 'flight', 'seattle'], shape: '2-city', dates: ['2027-03-12', '2027-03-16', '2027-03-19'], errors: [] },
  two_city_self: { chain: ['seattle', 'flight', 'lisbon:2', 'own', 'porto:3', 'flight', 'seattle'], shape: '2-city', dates: ['2027-03-12', '2027-03-14', '2027-03-17'], errors: [] },
  resort_gateway: { chain: ['seattle', 'flight', 'nassau:7', 'flight', 'seattle'], shape: '1-city-gateway', dates: ['2027-02-20', '2027-02-27'], errors: [] },
  no_airport: { chain: ['seattle', 'flight', 'cinque_terre:7', 'flight', 'seattle'], shape: '1-city-no-airport', dates: ['2027-03-03', '2027-03-10'], errors: [] },
  old_saved: { chain: ['seattle', 'flight', 'lisbon:7', 'flight', 'seattle'], shape: '1-city', dates: ['2027-02-20', '2027-02-27'], errors: [] },
  half_read_two_city: { chain: ['seattle', 'flight', 'lisbon:-1', 'flight', 'porto:-1', 'flight', 'seattle'], shape: '2-city', dates: ['', '', ''], errors: ['nights missing'] },
};

test('the fixtures are real shapes: the first 7 pass validateBrief as they are', () => {
  for (const k of ['one_city', 'one_city_family', 'two_city_flight', 'two_city_ground', 'two_city_self', 'resort_gateway', 'no_airport']) {
    assert.doesNotThrow(() => validateBrief(B[k], places, '2026-11-16', { multiCity: true }), k);
  }
  assert.deepEqual(Object.keys(EXPECT).sort(), Object.keys(B).sort(), 'every fixture has an expectation');
});

for (const [k, e] of Object.entries(EXPECT)) {
  test(`toTrip: ${k} → ${e.chain.filter((x) => x).join(' ')}`, () => {
    const before = structuredClone(B[k]);
    const t = toTrip(B[k], places);
    assert.deepEqual(B[k], before, 'the brief is not changed');
    assert.deepEqual(chain(t), e.chain);
    assert.equal(tripShape(t), e.shape);
    assert.deepEqual(movesOf(t).map((m: any) => m.date), e.dates, 'Move i leaves on start + the nights before it');
    assert.deepEqual(movesOf(t).map((m: any) => m.id), e.dates.map((_, i) => `m${i + 1}`));
    assert.deepEqual(validateTrip(t, places), e.errors);
    // Round trip: start = end = origin, as every trip today.
    assert.deepEqual([t.start.place, t.end.place], [B[k].origin.value, B[k].origin.value]);
    // Trip-level parts carried as they are.
    assert.deepEqual([t.travelers, t.cabin, t.budget], [B[k].travelers, B[k].cabin, B[k].budget]);
    if (B[k].dates.nights > 0) assert.deepEqual([t.dates.start, t.dates.end, t.dates.nights], [B[k].dates.start, B[k].dates.end, B[k].dates.nights]);
  });
}

test('views(toTrip(brief)) gives back the origin, destination, cities, between and gateway old code reads', () => {
  for (const k of Object.keys(B)) {
    const b = B[k];
    const v: any = views(toTrip(b, places));
    assert.deepEqual(v.origin, { value: b.origin.value, mark: b.origin.mark }, k);
    assert.deepEqual([v.destination.value, v.destination.mark, v.destination.ambiguous], [b.destination.value, b.destination.mark, b.destination.ambiguous ?? null], k);
    if (b.cities) {
      assert.deepEqual(v.cities, b.cities, `${k} cities`);
      assert.deepEqual(v.between, b.between, `${k} between`);
      assert.equal(v.gateway, undefined);
    } else {
      assert.deepEqual([v.cities, v.between], [undefined, undefined], k);
      assert.deepEqual(v.gateway, b.gateway, `${k} gateway`);
    }
  }
});

test('resort: the stay region and kind of stay move onto the Stay; both flights use the gateway; no ground line', () => {
  const t = toTrip(B.resort_gateway, places);
  const [s] = staysOf(t) as any[];
  assert.deepEqual([s.area.name, s.style.kind, s.gateway.airport], ['Cable Beach', 'beach_resort', 'NAS']);
  assert.equal(t.toggles.stay_style, undefined, 'not trip-level any more');
  assert.equal(t.prefs.area, undefined);
  const [out, home] = movesOf(t) as any[];
  assert.deepEqual([out.airports, home.airports], [{ from: ['SEA'], to: ['NAS'] }, { from: ['NAS'], to: ['SEA'] }]);
  assert.deepEqual([out.ground, home.ground], [undefined, undefined]);
});

test('no airport: the hotels stay in the place, the flights go to the AI\'s airport, the ground time rides on both Moves', () => {
  const t = toTrip(B.no_airport, places);
  const [s] = staysOf(t) as any[];
  assert.equal(s.place, 'cinque_terre');
  const [out, home] = movesOf(t) as any[];
  assert.deepEqual([out.airports.to, home.airports.from], [['PSA'], ['PSA']]);
  assert.deepEqual([out.ground, home.ground], [{ minutes: 75, mode: 'train' }, { minutes: 75, mode: 'train' }]);
  // A gateway left over from another place is not used (as placeGateway).
  const stale = toTrip({ ...B.no_airport, gateway: { ...B.no_airport.gateway, for: 'lisbon' } }, places);
  assert.equal((staysOf(stale)[0] as any).gateway, undefined);
});

test('plain trips: each place\'s own airport (Osaka flies to KIX); a train or own hop has no airports; 2 cities keep no gateway', () => {
  assert.deepEqual(movesOf(toTrip(B.one_city_family, places)).map((m: any) => m.airports), [{ from: ['BOS'], to: ['KIX'] }, { from: ['KIX'], to: ['BOS'] }]);
  const g: any[] = movesOf(toTrip(B.two_city_ground, places));
  assert.deepEqual(g.map((m) => m.airports.to), [['LIS'], [], ['SEA']]);
  assert.deepEqual([g[1].mark, g[1].said], ['read', 'by train']);
  assert.deepEqual(movesOf(toTrip(B.two_city_flight, places)).map((m: any) => m.airports.to), [['LIS'], [places.cities.paris.airport], ['SEA']]);
  const two = toTrip({ ...B.two_city_flight, gateway: B.resort_gateway.gateway }, places);
  assert.equal(views(two).gateway, undefined);
  // Without places the structure is the same, only the airport codes are unknown.
  assert.deepEqual(chain(toTrip(B.one_city)), EXPECT.one_city.chain);
  assert.deepEqual(movesOf(toTrip(B.one_city))[0].airports, { from: [], to: [] });
});

test('toTrip never throws: garbage, an empty object and a brief with no dates give a Trip validateTrip names', () => {
  for (const x of [null, undefined, 42, 'x', [], {}, { origin: { value: 'seattle' } }]) {
    const r = tripOf(x as any, places);
    assert.ok(r.trip, String(x));
    assert.ok(r.errors.length > 0, `${JSON.stringify(x)} is not a valid trip`);
  }
  assert.deepEqual(tripOf(B.one_city, places).errors, []);
});

test('the log line names the shape only: no place, no date, no money', () => {
  for (const k of Object.keys(B)) {
    const { line } = tripOf(B[k], places);
    assert.match(line, /^\[trip\] shape=/);
    assert.doesNotMatch(line, /seattle|lisbon|porto|paris|osaka|boston|nassau|cinque|2027|4000|PSA|NAS/i, k);
  }
  assert.equal(tripOf(B.two_city_ground, places).line, '[trip] shape=2-city stays=2 moves=3 modes=flight,ground,flight nights=7 valid');
  assert.match(tripOf(B.half_read_two_city, places).line, / invalid=nights_missing$/);
});

// ---- 2. The 8 shapes of §1 as plain lists ----------------------------------------------------------------------
const SHAPES: Record<string, { shape: any; chain: any[]; kind: string }> = {
  '1 city': { shape: { start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 7 }] }, chain: ['seattle', 'flight', 'lisbon:7', 'flight', 'seattle'], kind: '1-city' },
  'N cities': { shape: { start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 4 }, { place: 'porto', nights: 3, arrive_by: 'train' }, { place: 'paris', nights: 2, arrive_by: 'flight' }] }, chain: ['seattle', 'flight', 'lisbon:4', 'train', 'porto:3', 'flight', 'paris:2', 'flight', 'seattle'], kind: '3-city' },
  'open-jaw': { shape: { start: 'seattle', end: 'portland_or', stops: [{ place: 'lisbon', nights: 4 }, { place: 'porto', nights: 3, arrive_by: 'train' }] }, chain: ['seattle', 'flight', 'lisbon:4', 'train', 'porto:3', 'flight', 'portland_or'], kind: 'open-jaw' },
  'flight-only': { shape: { start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3, stay: 'own' }] }, chain: ['seattle', 'flight', 'lisbon:3', 'flight', 'seattle'], kind: 'flight-only' },
  'one-way': { shape: { start: 'seattle', end: '', stops: [{ place: 'lisbon', nights: 0, stay: 'own' }] }, chain: ['seattle', 'flight', 'lisbon:0', null], kind: 'one-way' },
  'stay-only': { shape: { start: '', end: '', stops: [{ place: 'lisbon', nights: 3 }] }, chain: [null, 'lisbon:3', null], kind: 'stay-only' },
};

for (const [name, s] of Object.entries(SHAPES)) {
  test(`§1 shape "${name}" is a plain list and within the limits`, () => {
    const t = buildTrip(s.shape, base, places);
    assert.deepEqual(chain(t), s.chain);
    assert.equal(tripShape(t), s.kind);
    assert.deepEqual(validateTrip(t, places, { searching: true }), []);
  });
}

test('§1 derived dates: the stays\' nights add up to the trip, each Move leaves after the nights before it', () => {
  const t = buildTrip(SHAPES['N cities'].shape, base, places);
  assert.deepEqual(movesOf(t).map((m: any) => m.date), ['2027-03-12', '2027-03-16', '2027-03-19', '2027-03-21']);
  assert.deepEqual([t.dates.nights, t.dates.end], [9, '2027-03-21']);
  assert.equal(staysOf(buildTrip(SHAPES['flight-only'].shape, base, places))[0].book, 'own');
});

test('§1 limits: 4 stays, 5 flights, 1–21 nights, 1–6 travelers, known places, no place twice in a row, no unanswered hop when searching', () => {
  const stops = (n: number, nights = 2) => ['lisbon', 'porto', 'paris', 'tokyo', 'osaka'].slice(0, n).map((place) => ({ place, nights, arrive_by: 'flight' }));
  assert.deepEqual(TRIP_LIMITS, { stays: 4, flights: 5, nights: 21, travelers: 6 });
  assert.deepEqual(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: stops(4) }, base, places), places), [], '4 stays, 5 flights: fine');
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: stops(5) }, base, places), places).includes('more than 4 stops'));
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: stops(5) }, base, places), places).includes('more than 5 flights'));
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: stops(3, 8) }, base, places), places).includes('nights out of range'), '24 nights');
  assert.deepEqual(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: stops(3, 7) }, base, places), places), [], '21 nights');
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 0 }] }, base, places), places).includes('a stop with no nights'), '0 only for a one-way\'s last stop');
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3 }] }, { ...base, travelers: { adults: 5, children: [4, 6] } }, places), places).includes('too many travelers'));
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3 }] }, { ...base, travelers: { adults: 0, children: [] } }, places), places).includes('bad travelers'));
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'atlantis', nights: 3 }] }, base, places), places).includes('unknown place'));
  assert.ok(validateTrip(buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3 }, { place: 'lisbon', nights: 3, arrive_by: 'train' }] }, base, places), places).includes('the same place twice in a row'));
  assert.ok(validateTrip(buildTrip({ start: 'lisbon', end: 'same', stops: [{ place: 'lisbon', nights: 3 }] }, base, places), places).includes('the same place twice in a row'), 'origin equals destination');
  const ask = buildTrip({ start: 'seattle', end: 'same', stops: [{ place: 'lisbon', nights: 3 }, { place: 'porto', nights: 3 }] }, base, places);
  assert.equal(movesOf(ask)[1].mode, 'ask', 'a hop no one answered is asked, never assumed (R47)');
  assert.deepEqual(validateTrip(ask, places), []);
  assert.deepEqual(validateTrip(ask, places, { searching: true }), ['how to get between stops is not answered']);
  assert.deepEqual(validateTrip(null as any, places), ['no trip']);
});

// ---- 3. editTrip (§3) --------------------------------------------------------------------------------------------
test('editTrip: add, remove, move and set stops; Moves and dates derived again; the input never changes', () => {
  const t = toTrip(B.two_city_ground, places);
  const before = structuredClone(t);
  const add: any = editTrip(t, { op: 'stop:add', after: 's2', place: 'paris', nights: 2 }, places);
  assert.deepEqual(t, before, 'pure');
  assert.deepEqual(chain(add.trip), ['seattle', 'flight', 'lisbon:4', 'ground', 'porto:3', 'ask', 'paris:2', 'flight', 'seattle']);
  assert.deepEqual([add.trip.dates.nights, add.trip.dates.end], [9, '2027-03-21'], 'nights add up: the trip end moves');
  const kept: any = editTrip(t, { op: 'stop:add', after: 's2', place: 'paris', nights: 2, keep_dates: true }, places);
  assert.deepEqual([chain(kept.trip), kept.trip.dates.end], [['seattle', 'flight', 'lisbon:4', 'ground', 'porto:1', 'ask', 'paris:2', 'flight', 'seattle'], '2027-03-19'], '"keep the dates": taken from the stop beside it');
  const drop: any = editTrip(t, { op: 'stop:remove', id: 's2' }, places);
  assert.deepEqual(chain(drop.trip), EXPECT.one_city.chain.map((x) => (x === 'lisbon:7' ? 'lisbon:4' : x)));
  const first: any = editTrip(t, { op: 'stop:move', id: 's2', to: 0 }, places);
  assert.deepEqual(chain(first.trip), ['seattle', 'flight', 'porto:3', 'ground', 'lisbon:4', 'flight', 'seattle'], '"do Porto first": still fly out, still by land between the two');
  const five: any = editTrip(t, { op: 'stop:set', id: 's1', nights: 5 }, places);
  assert.deepEqual([chain(five.trip)[2], five.trip.dates.end], ['lisbon:5', '2027-03-20']);
  const friends: any = editTrip(t, { op: 'stop:set', id: 's2', book: 'own' }, places);
  assert.equal(staysOf(friends.trip)[1].book, 'own');
  assert.deepEqual(editTrip(t, { op: 'stop:set', id: 's1', place: 'porto' }, places), { error: 'the same place twice in a row' });
  assert.deepEqual(editTrip(t, { op: 'stop:remove', id: 's9' }, places), { error: 'no such stop' });
  assert.deepEqual(editTrip(t, { op: 'stop:add', after: 's2', place: 'paris', nights: 0 }, places), { error: 'nights missing' });
  assert.deepEqual(editTrip(t, { op: 'nonsense' } as any, places), { error: 'bad edit' });
});

test('editTrip: move:set changes a hop\'s mode or a flight\'s airport; trip:set makes it open-jaw or one-way', () => {
  const t = toTrip(B.two_city_ground, places);
  const train: any = editTrip(t, { op: 'move:set', id: 'm2', mode: 'train' }, places);
  assert.deepEqual([movesOf(train.trip)[1].mode, movesOf(train.trip)[1].mark], ['train', 'set']);
  assert.deepEqual(views(train.trip).between, [{ mode: 'ground', mark: 'set', said: null }], 'old code still sees "ground"');
  const fly: any = editTrip(t, { op: 'move:set', id: 'm2', mode: 'flight' }, places);
  assert.deepEqual(movesOf(fly.trip)[1].airports, { from: ['LIS'], to: ['OPO'] });
  const faro: any = editTrip(toTrip(B.one_city, places), { op: 'move:set', id: 'm1', airport: 'FAO' }, places);
  assert.deepEqual(movesOf(faro.trip).map((m: any) => m.airports), [{ from: ['SEA'], to: ['FAO'] }, { from: ['FAO'], to: ['SEA'] }]);
  assert.deepEqual(editTrip(t, { op: 'move:set', id: 'm2', mode: 'rocket' }, places), { error: 'bad move' });
  assert.deepEqual(editTrip(t, { op: 'move:set', id: 'm1', airport: 'lisbon' }, places), { error: 'bad airport' });
  const jaw: any = editTrip(t, { op: 'trip:set', end: 'portland_or' }, places);
  assert.equal(tripShape(jaw.trip), 'open-jaw');
  assert.equal(movesOf(jaw.trip)[2].to.place, 'portland_or');
  const oneWay: any = editTrip(toTrip(B.one_city, places), { op: 'trip:set', end: '' }, places);
  assert.deepEqual([tripShape(oneWay.trip), movesOf(oneWay.trip).length], ['one-way', 1]);
  const home: any = editTrip(t, { op: 'trip:set', start: 'boston' }, places);
  assert.deepEqual([home.trip.start.place, home.trip.end.place], ['boston', 'boston'], 'a round trip stays round');
});

// ---- 4. Saved trips open (readTrip) and the flag ------------------------------------------------------------------
test('readTrip: a kept run of every shape opens with its Trip behind the flag, and exactly as today without it', async () => {
  const store = new MemoryStore();
  const ids = Object.keys(B).map((_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  for (const [i, k] of Object.keys(B).entries()) {
    await store.createRun({ id: ids[i], status: 'done', brief: B[k], text: '', steps: [], created_at: '2026-11-16T00:00:00Z' } as any);
    assert.equal(await saveSnapshot(store, ids[i], { plans: [] }, { checkedAt: Date.parse('2026-11-16T00:00:00Z'), sample: true }), true);
  }
  for (const [i, k] of Object.keys(B).entries()) {
    const off = await readTrip(store, ids[i]);
    assert.equal(off.status, 200);
    assert.equal('trip' in off.body, false, 'flag off: the body is as today');
    const on = await readTrip(store, ids[i], { tripModel: true, places });
    assert.deepEqual(chain(on.body.trip), EXPECT[k].chain, k);
    assert.deepEqual(on.body.brief, B[k], 'the kept brief is unchanged');
  }
  assert.equal(readSettings({}).tripModel, false);
  assert.equal(readSettings({ ITINERA_TRIP_MODEL: 'true' }).tripModel, true);
});
