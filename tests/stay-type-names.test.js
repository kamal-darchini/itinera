// Regression (live run 2026-11-19): LiteAPI names hotel type 204 "Hotels" (plural),
// which didn't match the config's "hotel", so every real stay failed S4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { S4, typeKey } from '../src/curation/checks.js';

const cfg = { stay_checks: { S4_assume_private_for_types: ['hotel', 'aparthotel'] } };
const stay = (type) => ({ type, room: { bathroom: 'missing' } });

test('S4: plural type names from the source match the config ("Hotels" → hotel)', () => {
  assert.equal(typeKey('Hotels'), 'hotel');
  assert.equal(S4(stay('Hotels'), cfg), true);
  assert.equal(S4(stay('Aparthotels'), cfg), true);
});

test('S4: hostels and guest houses stay unknown even when plural', () => {
  assert.equal(S4(stay('Hostels'), cfg), false);
  assert.equal(S4(stay('Guest houses'), cfg), false);
  assert.equal(S4(stay('missing'), cfg), false);
});
