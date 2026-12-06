// Regression (live run 2026-11-19): LiteAPI names hotel type 204 "Hotels" (plural),
// which didn't match the config's "hotel", so every real stay failed S4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S4, typeKey, bathroomAssumed, stayTier } from '../src/curation/checks.js';

const cfg = { stay_checks: { S4_assume_private_for_types: ['hotel', 'aparthotel'] } };
const stay = (type) => ({ type, room: { bathroom: 'missing' } });

test('S4: plural type names from the source match the config ("Hotels" → hotel)', () => {
  assert.equal(typeKey('Hotels'), 'hotel');
  assert.equal(bathroomAssumed(stay('Hotels'), cfg), true);
  assert.equal(bathroomAssumed(stay('Aparthotels'), cfg), true);
});

test('S4: hostels and guest houses stay not stated even when plural: kept, ranked low (STAY-1); dorms and shared bathrooms go', () => {
  for (const t of ['Hostels', 'Guest houses', 'Homestays', 'missing']) {
    assert.deepEqual([S4(stay(t)), bathroomAssumed(stay(t), cfg), stayTier(stay(t))], [true, false, 0], t);
    assert.equal(S4({ type: t, room: { bathroom: 'shared' } }), false);
  }
  assert.equal(S4(stay('hostel dorm')), false);
  assert.equal(S4({ type: 'Hostels', room: { type: 'Bed in 6-Bed Mixed Dormitory', bathroom: 'missing' } }), false);
  assert.equal(S4({ type: 'Hostels', room: { type: '1 Bed in 8-Bed Female Dorm', bathroom: 'missing' } }), false);
  assert.equal(S4({ type: 'Hotels', room: { type: 'Double room, 1 double bed in master', bathroom: 'missing' } }), true);
});
