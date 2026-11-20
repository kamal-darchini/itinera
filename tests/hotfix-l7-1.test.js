// L7-1 (P0, live): "Seattle to Lisbon March 3-10, 2 adults" was refused as
// "2 destinations: Lisbon and Lisbon March". A month (or day) after a city,
// with no comma, is a date, never part of a place name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, findUnknownPlaces } from '../src/intake/parse.js';
import { places, TODAY } from './helpers.js';

test('L7-1: a city followed by a month with no comma is one destination with dates', () => {
  for (const text of [
    'Seattle to Lisbon March 3-10, 2 adults',
    'Seattle to Lisbon March 3 to 10, 2 adults',
    'From Seattle to Lisbon Mar 3-10 2 adults',
    'Seattle to Osaka April 10 - 20, 2 adults',
    'Lisbon October 4-11 from Seattle, 2 adults',
    'Seattle to Lisbon Friday March 3-10, 2 adults',
  ]) {
    const b = parseTrip(text, places, TODAY);
    assert.equal(b.unsupported, null, text);
    assert.deepEqual([b.extra_destinations, b.notes, b.unknown_places], [[], [], []], text);
    assert.ok(b.destination.value && b.dates.start, text);
  }
  const b = parseTrip('Seattle to Lisbon March 3-10, 2 adults', places, TODAY);
  assert.deepEqual([b.origin.value, b.destination.value, b.dates.nights], ['seattle', 'lisbon', 7]);
});

test('L7-1: an unknown place followed by a month keeps just the place name', () => {
  assert.deepEqual(findUnknownPlaces('Seattle to Vienna March 3-10', places), [{ name: 'Vienna', role: 'destination' }]);
  const b = parseTrip('Lisbon and Vienna March 3-10 from Seattle, 2 adults', places, TODAY);
  assert.deepEqual(b.notes, ['We read 2 destinations: Lisbon and Vienna.']);
});
