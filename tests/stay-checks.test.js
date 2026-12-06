// Stay checks S1–S5 and stay toggles (spec §3.2, §3.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBrief, rawStay, nonstop, curate, config } from './helpers.js';
import { howWePicked, bathroomText, bathroomNote } from '../src/curation/present.js';

const fails = (result, id) => result.stays.find((s) => s.id === id).failures;

test('AC11: a stay 40 min by transit is excluded; with Walkable to the old town on, a 20-min walk is excluded too (S1)', () => {
  const far = rawStay('far', { to_anchor: { transit_min: 40 } });
  const walk20 = rawStay('walk20', { to_anchor: { walk_min: 20, transit_min: 10 } });
  const near = rawStay('near', { to_anchor: { walk_min: 8 } });
  const r = curate(makeBrief(), [nonstop('f')], [far, walk20, near]);
  assert.ok(fails(r, 'far').includes('S1'));
  assert.deepEqual(fails(r, 'walk20'), []); // 10 min by transit is within 30

  const brief = makeBrief({ toggles: { walkable: { on: true, mark: 'set' } } });
  const r2 = curate(brief, [nonstop('f')], [far, walk20, near]);
  assert.ok(fails(r2, 'far').includes('S1'));
  assert.ok(fails(r2, 'walk20').includes('T_walkable'));
  assert.deepEqual(fails(r2, 'near'), []);
});

test('AC12, STAY-1: 7.9/10 (500), 9.1/10 (12) and 4.2/5 (300) all appear; the plan uses the 4.2/5 stay', () => {
  const a = rawStay('a', { review: { score: 7.9, scale: 10, count: 500 } });
  const b = rawStay('b', { review: { score: 9.1, scale: 10, count: 12 } });
  const c = rawStay('c', { review: { score: 4.2, scale: 5, count: 300 } });
  const r = curate(makeBrief(), [nonstop('f')], [a, b, c]);
  assert.deepEqual(['a', 'b', 'c'].map((x) => [fails(r, x), r.stays.find((s) => s.id === x).rating_tier]), [[[], 3], [[], 2], [[], 4]]);
  assert.equal(r.plans[0].stay.id, 'c');
  assert.equal(r.stays.find((s) => s.id === 'c').review.score10, 8.4);
});

test('AC13: 3 adults in a room for 2, and a shared bathroom, are both excluded (S3, S4)', () => {
  const forTwo = rawStay('two', { room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'private' } });
  const r = curate(makeBrief({ travelers: { adults: 3, children: [], mark: 'read' } }), [nonstop('f')], [forTwo]);
  assert.ok(fails(r, 'two').includes('S3'));

  const shared = rawStay('shared', { room: { type: 'Private room', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'shared' } });
  const r2 = curate(makeBrief(), [nonstop('f')], [shared]);
  assert.ok(fails(r2, 'shared').includes('S4'));
});

test('AC14a: $150/night × 4 + $90 taxes + $25/night resort fee → $790 (S5)', () => {
  const s = rawStay('a', { price: { nightly: 150, taxes_total: 90, fees_per_night: 25 } });
  const r = curate(makeBrief(), [nonstop('f')], [s]);
  assert.equal(r.stays[0].total, 790);
  assert.equal(r.stays[0].fees_known, true);
});

test('AC14b: fees unknown → kept, and marked as excluding possible local fees (S5)', () => {
  const s = rawStay('b', { price: { nightly: 150, taxes_total: 90 } });
  const r = curate(makeBrief(), [nonstop('f')], [s]);
  assert.deepEqual(r.stays[0].failures, []);
  assert.equal(r.stays[0].fees_known, false);
  assert.equal(r.plans.length, 1); // still usable in a plan
});

test('Stay toggles: free cancellation only, separate beds and must-haves each add a check', () => {
  const s = rawStay('s', { cancellation: { free: false }, room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', separate_beds: false, bathroom: 'private' }, amenities: [] });
  const brief = makeBrief({ toggles: {
    free_cancellation_only: { on: true, mark: 'set' },
    separate_beds: { on: true, mark: 'set' },
    must_haves: { on: true, mark: 'set', items: ['pets'] },
  } });
  const r = curate(brief, [nonstop('f')], [s]);
  // Loop 4 (R25): each wish fails with its own state; sample data states "no".
  assert.deepEqual(fails(r, 's'), ['T_free_cancel', 'T_no:separate_beds', 'T_no:pets']);
});

test('AC33: with no bathroom data, a hotel and an aparthotel can appear (assumed private); STAY-1: a hostel, a guesthouse and an unknown type are shown, say so and rank low', () => {
  const noBath = (id, type) => rawStay(id, { type, room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: undefined } });
  const stays = [noBath('hotel', 'Hotel'), noBath('apart', 'Apart-hotel'), noBath('hostel', 'Hostel'), noBath('guest', 'Guest house'), noBath('unknown', undefined)];
  const r = curate(makeBrief(), [nonstop('f')], stays);
  assert.deepEqual(fails(r, 'hotel'), []);
  assert.deepEqual(fails(r, 'apart'), []);
  for (const x of ['hostel', 'guest', 'unknown']) {
    const s = r.stays.find((y) => y.id === x);
    assert.deepEqual([fails(r, x), s.rating_tier, bathroomText(s), bathroomNote(s)], [[], 0, 'bathroom not stated', 'Bathroom not stated'], x);
  }
  assert.ok(r.plans.every((p) => ['hotel', 'apart'].includes(p.stay.id)), 'never pre-picked while a hotel fits');
  const byId = Object.fromEntries(r.stays.map((s) => [s.id, s]));
  assert.deepEqual([byId.hotel.bathroom_assumed, byId.apart.bathroom_assumed, byId.hostel.bathroom_assumed], [true, true, false]);
  assert.equal(r.bathroom_assumed, 2);
  assert.equal(howWePicked(r).summary[2], '2 of those stays: bathroom assumed private (hotel), because the source doesn\'t say.');
  assert.equal(bathroomText(byId.hotel), 'private bathroom (assumed, hotel)');
});

test('AC33: a stated bathroom always wins (shared hotel dropped, private guesthouse kept), and the assumed types come from the config', () => {
  const sharedHotel = rawStay('sh', { type: 'Hotel', room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'shared' } });
  const privateGuest = rawStay('pg', { type: 'Guest house', room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'private' } });
  const r = curate(makeBrief(), [nonstop('f')], [sharedHotel, privateGuest]);
  assert.deepEqual([fails(r, 'sh'), fails(r, 'pg')], [['S4'], []]);
  assert.equal(r.stays.find((s) => s.id === 'pg').bathroom_assumed, false);

  const strict = JSON.parse(JSON.stringify(config));
  strict.stay_checks.S4_assume_private_for_types = [];
  const hotel = rawStay('h', { type: 'Hotel', room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double' } });
  const r2 = curate(makeBrief(), [nonstop('f')], [hotel], { config: strict });
  assert.deepEqual([fails(r2, 'h'), r2.stays[0].bathroom_assumed], [[], false]);
  assert.equal(config.stay_checks.S4_assume_private_for_types.join(), 'hotel,aparthotel');
});
