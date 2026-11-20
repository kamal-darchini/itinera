// Loop 7a, multi-city phase 1 foundations (decision #52; docs/specs/multi-city-proposal.md):
// the 2-city brief, reading it from the text, and Kamal's rule to ask about
// travel between the cities. Search, pricing and Plans come with the loop 7 ACs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField, isMultiCity, tripNeedsCheck } from '../src/intake/parse.js';
import { localBackend } from '../src/ui/backend-local.js';
import { places, airports, offers, config, TODAY, LISBON_TEXT } from './helpers.js';

const read = (t) => parseTrip(t, places, TODAY);
const between = (b) => b.questions.find((q) => q.id === 'between');

test('Two known cities in order → a 2-city brief: stops with nights, the first city is still `destination`', () => {
  const b = read('From Seattle, 4 nights in Lisbon then 3 in Rome, Mar 12–19, 2 adults');
  assert.ok(isMultiCity(b));
  assert.equal(b.destination.value, 'lisbon');
  assert.deepEqual(b.stops, [{ city: 'lisbon', nights: 4, mark: 'read' }, { city: 'rome', nights: 3, mark: 'read' }]);
  assert.deepEqual([b.dates.nights, b.unsupported, b.extra_destinations], [7, null, []]);
  // No dates: the nights add up to the trip.
  assert.equal(read('From Seattle, 4 nights in Lisbon then 3 in Rome in early October, 2 adults').dates.nights, 7);
});

test('"Lisbon and Rome" with no split → one question offering splits of the trip; answering it sets both cities', () => {
  const b = read('From Seattle, Lisbon and Rome, Mar 12–19, 2 adults');
  const split = b.questions.find((q) => q.id === 'split');
  assert.equal(split.text, 'How many nights in Lisbon and Rome?');
  assert.deepEqual(split.options.map((o) => o.label), ['4 in Lisbon, 3 in Rome', '3 in Lisbon, 4 in Rome', '5 in Lisbon, 2 in Rome']);
  const after = setBriefField(b, 'split', split.options[1].value, places);
  assert.deepEqual(after.stops.map((s) => [s.city, s.nights, s.mark]), [['lisbon', 3, 'set'], ['rome', 4, 'set']]);
  assert.ok(!after.questions.some((q) => q.id === 'split'));
  // One city's nights + exact dates → the other is the rest.
  const one = read('From Seattle, Lisbon for 5 nights and Rome, Mar 12–19, 2 adults');
  assert.deepEqual(one.stops.map((s) => s.nights), [5, 2]);
});

test('Kamal\'s rule: travel between the cities not mentioned → ONE question with Flight / Train / I\'ll arrange it myself; nothing assumed', () => {
  const b = read('From Seattle, 4 nights in Lisbon then 3 in Rome, Mar 12–19, 2 adults');
  assert.deepEqual(b.between, { mode: null, mark: 'default', said: null });
  assert.deepEqual(b.questions.filter((q) => q.id === 'between').length, 1);
  assert.equal(between(b).text, 'Include travel between Lisbon and Rome?');
  assert.deepEqual(between(b).options.map((o) => [o.value, o.label]), [['flight', 'Flight'], ['train', 'Train'], ['self', "I'll arrange it myself"]]);
  assert.equal(tripNeedsCheck(b), true);
  for (const mode of ['flight', 'train', 'self']) {
    const a = setBriefField(b, 'between', mode, places);
    assert.deepEqual([a.between.mode, a.between.mark, a.questions.length], [mode, 'set', 0]);
  }
});

test('Said in the text → recorded as said, quoted, and not asked: "fly to Rome", "train to Porto"', () => {
  const fly = read('From Seattle, 4 nights in Lisbon then fly to Rome for 3 nights, Mar 12–19, 2 adults');
  assert.deepEqual(fly.between, { mode: 'flight', mark: 'read', said: 'fly to Rome' });
  assert.equal(between(fly), undefined);
  const train = read('Seattle to Lisbon and Porto, Mar 12–19, 2 adults, train to Porto');
  assert.deepEqual(train.between, { mode: 'train', mark: 'read', said: 'train to Porto' });
});

test('3+ cities are still "not supported yet"; an unknown second city is still named, never dropped', () => {
  const three = read('Lisbon, Porto and Paris from Seattle, Mar 12–19, 2 adults');
  assert.deepEqual([three.unsupported, isMultiCity(three)], ['destinations', false]);
  const vienna = read('Lisbon and Vienna from Seattle, Mar 12–16, 2 adults');
  assert.equal(vienna.unsupported, 'destinations');
  assert.deepEqual(vienna.notes, ['We read 2 destinations: Lisbon and Vienna.']);
});

test('Single-city briefs are unchanged: no stops, no between, no new questions; picking one destination turns a 2-city trip back into one', () => {
  const one = read(LISBON_TEXT);
  assert.deepEqual([one.stops, one.between, isMultiCity(one)], [undefined, undefined, false]);
  assert.deepEqual(one.questions.map((q) => q.id), ['dates']);
  const back = setBriefField(read('From Seattle, Lisbon and Rome, Mar 12–19, 2 adults'), 'destination', 'lisbon', places);
  assert.deepEqual([back.stops, back.between, back.questions.length, back.unsupported], [undefined, undefined, 0, null]);
});

test('The nights must add up: new trip dates that don\'t match the split ask the split again', () => {
  const b = setBriefField(read('From Seattle, 4 nights in Lisbon then 3 in Rome, Mar 12–19, 2 adults'), 'between', 'flight', places);
  const longer = setBriefField(b, 'dates', { start: '2027-03-12', end: '2027-03-22' }, places);
  assert.deepEqual(longer.stops.map((s) => s.nights), [null, null]);
  assert.equal(longer.questions[0].id, 'split');
});

test('The page never searches one city of a 2-city trip: the sample backend says two-city search is coming next', () => {
  const backend = localBackend({ places, airports, offers, config });
  const b = setBriefField(read('Seattle to Lisbon and Porto, Mar 12–19, 2 adults, train to Porto'), 'split', [4, 3], places);
  assert.deepEqual(backend.canSearch(b).ok, false);
  assert.equal(backend.canSearch(b).why, 'Two-city search is coming next');
});
