// Loop 4, server side: LiteAPI board types and room names become stay
// wishes (AC55), rooms for the party in one rates call (AC60a/b), the stay's
// street address (AC64), and the Claude reading of times, budget forms and
// soft must-haves (AC57, AC61d, AC62). Recorded / stubbed responses only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liteapiStays, mapLiteapiHotel, liteapiOccupancies, breakfastState, separateBedsState, stayArea } from '../../lib/providers/liteapi.ts';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { normalizeStay } from '../../src/curation/normalize.js';
import { stayFailures } from '../../src/curation/checks.js';
import { parseTrip } from '../../src/intake/parse.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const WIN = { check_in: '2027-02-25', check_out: '2027-02-27', nights: 2, key: '2027-02-25>2027-02-27' };
const ANCHOR = { lat: 38.7106, lng: -9.1422 };
const rate = (name: string, boardType: string | undefined, amount: number, extra: any = {}) => ({
  name, boardType, boardName: boardType === 'RO' ? 'Room Only' : boardType === 'BB' ? 'Bed and Breakfast' : boardType === 'HB' ? 'Half Board' : undefined,
  maxOccupancy: 2, retailRate: { total: [{ amount, currency: 'USD' }], taxesAndFees: [] }, cancellationPolicies: { refundableTag: 'NRFN' }, ...extra,
});
const HOTEL = { id: 'h1', name: 'Hotel Uno', latitude: 38.711, longitude: -9.142, rating: 9, reviewCount: 300, typeName: 'Hotels', address: '1 Rua Garrett' };

test('AC55: board types and room names → breakfast and separate beds; the other wishes are "not stated" on every stay', () => {
  assert.deepEqual(['RO', 'BB', 'HB', undefined].map((b) => breakfastState({ boardType: b })), ['no', 'yes', 'yes', 'unknown']);
  assert.deepEqual(['Standard Twin Room', 'Deluxe King Room', 'Classic Double or Twin Room', 'Superior Room', 'Deluxe, 1 Twin, City View'].map(separateBedsState),
    ['yes', 'no', 'unknown', 'unknown', 'unknown']);
  const brief = parseTrip('Lisbon from Seattle, Feb 25 – 27, 2 adults', data.places, TODAY);
  const rates = { roomTypes: [{ rates: [rate('Standard Twin Room', 'BB', 300)] }] };
  const [raw] = mapLiteapiHotel(HOTEL, rates, brief, WIN, ANCHOR, NOW, null, true);
  const s = normalizeStay(raw, brief, WIN);
  assert.deepEqual(s.wish_states, { breakfast: 'yes', separate_beds: 'yes', parking: 'unknown', pets: 'unknown', crib: 'unknown', accessibility: 'unknown', kitchen: 'unknown', ac: 'unknown' });
});

test('AC60a/b: 3 adults + a 7-year-old → 2 occupancies in one rates call; H1 priced for both rooms; H2 (no offer for both) absent', async () => {
  const brief = parseTrip('Lisbon from Seattle, Feb 25 – 27, 3 adults and 1 child aged 7', data.places, TODAY);
  assert.deepEqual([brief.travelers.adults, brief.travelers.children], [3, [7]]);
  assert.deepEqual(liteapiOccupancies(brief), [{ adults: 2, children: [] }, { adults: 1, children: [7] }]);
  const hotels = { data: [{ ...HOTEL, id: 'H1', hotelType: 'Hotel' }, { ...HOTEL, id: 'H2', name: 'Hotel Dos', hotelType: 'Hotel' }] };
  const rates = { data: [
    { hotelId: 'H1', roomTypes: [{ offerRetailRate: { amount: 900 }, rates: [rate('Family Room', 'RO', 500, { occupancyNumber: 1 }), rate('Family Room', 'RO', 400, { occupancyNumber: 2 })] }] },
    { hotelId: 'H2', roomTypes: [{ offerRetailRate: { amount: 300 }, rates: [rate('Double Room', 'RO', 300, { occupancyNumber: 1 })] }] },
  ] };
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: hotels }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: rates }) },
  ]);
  const stays = await liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 } });
  const req = JSON.parse(f.calls.find((c) => c.url.endsWith('/hotels/rates'))!.init.body);
  assert.equal(f.calls.filter((c) => c.url.endsWith('/hotels/rates')).length, 1);
  assert.deepEqual(req.occupancies, [{ adults: 2, children: [] }, { adults: 1, children: [7] }]);
  assert.deepEqual(stays.map((s: any) => s.name), ['Hotel Uno']);
  const s = normalizeStay(stays[0], brief, WIN);
  assert.deepEqual([s.total, s.room.rooms, s.room.type], [900, 2, '2 rooms · Family Room']);
  assert.ok(!stayFailures(s, { config: data.config, brief, now: NOW, suspended: new Set() }).includes('S3'));
  // (b) 2 adults: one occupancy, as before.
  assert.deepEqual(liteapiOccupancies(parseTrip('Lisbon from Seattle, Feb 25 – 27, 2 adults', data.places, TODAY)), [{ adults: 2, children: [] }]);
});

test('AC64: the stay area is the district, else the street address, else "Address not listed"; never the city alone', async () => {
  const brief = parseTrip('Lisbon from Seattle, Feb 24 – 27, 2 adults', data.places, TODAY);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([
    { match: (u: string) => u.includes('/data/hotels?latitude='), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ]);
  const stays = await liteapiStays('k', null, true).search(brief, WIN, { budget, fetch: f.fn as any, timeoutMs: 5000, now: NOW, data: { ...data, hotelsPerCall: 50 } });
  assert.equal(stays.find((s: any) => s.name.startsWith('Lumen Hotel')).area, '20 Rua Sousa Martins');
  assert.ok(stays.every((s: any) => s.area !== 'Lisbon'));
  assert.equal(stayArea({ district: 'Chiado', address: '1 Rua Garrett', city: 'Lisbon' }), 'Chiado');
  assert.equal(stayArea({ city: 'Lisbon' }), 'Address not listed');
});

async function claude(text: string, change: (r: any) => void) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const reading = JSON.parse(b.content[1].text);
    reading.other_places = [];
    reading.unchecked_wishes = [];
    reading.loop4 = { depart_after: { time: null, strength: 'off' }, arrive_before: { time: null, strength: 'off' }, budget_kind: 'total', budget_said: null, soft_must_haves: [] };
    change(reading);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
  } };
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
}

test('AC61d / AC62 / AC57 (Claude intake): times, per-person and per-night budgets, soft must-haves', async () => {
  const schema = buildRequest('x', TODAY, data.places, liveSettings()).output_config.format.schema;
  assert.deepEqual(schema.properties.loop4.required, ['depart_after', 'depart_strength', 'arrive_before', 'arrive_strength', 'budget_kind', 'budget_said', 'soft_must_haves']);

  const t = await claude('leave after 10am, back by 6pm', (r) => { r.loop4.depart_after = { time: '10:00', strength: 'read' }; r.loop4.arrive_before = { time: '18:00', strength: 'read' }; });
  assert.equal(t.source, 'claude');
  assert.deepEqual([t.brief.toggles.depart_after, t.brief.toggles.arrive_before], [{ on: true, mark: 'read', value: '10:00' }, { on: true, mark: 'read', value: '18:00' }]);
  assert.deepEqual(t.brief.wishes, []);
  const soft = await claude('ideally leave after 9', (r) => { r.loop4.depart_after = { time: '09:00', strength: 'soft' }; });
  assert.deepEqual(soft.brief.toggles.depart_after, { on: true, mark: 'read', value: '09:00', strength: 'soft' });
  const early = await claude('no early flights', (r) => { r.loop4.depart_after = { time: '08:00', strength: 'inferred' }; });
  assert.deepEqual(early.brief.toggles.depart_after, { on: true, mark: 'inferred', value: '08:00' });

  const pp = await claude('2 adults, $1,500 per person', (r) => { r.budget_usd = 1500; r.loop4.budget_kind = 'per_person'; r.loop4.budget_said = '$1,500 per person'; });
  assert.deepEqual(pp.brief.budget, { amount: 3000, mark: 'inferred' });
  assert.ok(pp.brief.notes.includes('We read "$1,500 per person" as $3,000 for 2.'));
  const night = await claude('max $300 a night', (r) => { r.budget_usd = null; r.loop4.budget_kind = 'per_night'; r.loop4.budget_said = '$300 a night'; });
  assert.deepEqual([night.brief.budget.amount, night.brief.wishes], [null, ['$300 a night']]);

  const must = await claude('a kitchen would be nice, we need parking', (r) => { r.must_haves = ['kitchen', 'parking']; r.loop4.soft_must_haves = ['kitchen']; });
  assert.deepEqual([must.brief.toggles.must_haves.items, must.brief.toggles.must_haves.soft_items, must.brief.toggles.must_haves.mark], [['kitchen', 'parking'], ['kitchen'], 'read']);

  const bad = await claude('leave after 25', (r) => { r.loop4.depart_after = { time: '25:00', strength: 'read' }; });
  assert.equal(bad.source, 'keywords');
});
