// Intake (spec §2 steps 1–2): the Phase 0 keyword parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { places, TODAY, LISBON_TEXT } from './helpers.js';

test('AC1: places, dates and travelers are read; No overnight flights is inferred; economy and bags are default', () => {
  const b = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, hate red-eyes', places, TODAY);
  assert.equal(b.origin.value, 'seattle');
  assert.equal(b.origin.mark, 'read');
  assert.equal(b.destination.value, 'lisbon');
  assert.equal(b.destination.mark, 'read');
  assert.deepEqual([b.dates.start, b.dates.end, b.dates.nights, b.dates.mark], ['2027-03-12', '2027-03-16', 4, 'read']);
  assert.deepEqual([b.travelers.adults, b.travelers.mark], [2, 'read']);
  assert.deepEqual(b.toggles.no_overnight, { on: true, mark: 'inferred' });
  assert.equal(b.cabin.value, 'economy');
  assert.equal(b.cabin.mark, 'default');
  assert.equal(b.bags.mark, 'default');
  assert.equal(b.questions.length, 0);
});

test('AC2: no dates and "Portland" → one tap question for OR/ME and one for dates; never more than 3', () => {
  const b = parseTrip('Portland from Seattle, 2 adults', places, TODAY);
  const ids = b.questions.map((q) => q.id);
  assert.deepEqual(ids, ['destination', 'dates']);
  const which = b.questions[0];
  assert.equal(which.kind, 'choice');
  assert.deepEqual(which.options.map((o) => o.label), ['Portland, Oregon', 'Portland, Maine']);
  assert.equal(b.questions[1].kind, 'dates'); // a single value (a date range)

  const bare = parseTrip('Portland', places, TODAY); // missing origin, dates, travelers too
  assert.ok(bare.questions.length <= 3);
});

test('AC2 (window): "early October" asks which week, as taps, instead of guessing', () => {
  const b = parseTrip(LISBON_TEXT, places, TODAY);
  assert.equal(b.questions.length, 1);
  assert.equal(b.questions[0].text, 'Which week in early October?');
  assert.deepEqual(b.questions[0].options.map((o) => o.label), ['Oct 1 – 8', 'Oct 4 – 11']);
});

test('AC3: editing a field or toggle marks it as traveler-set', () => {
  const b = parseTrip(LISBON_TEXT, places, TODAY);
  assert.equal(b.travelers.mark, 'inferred'); // "with my wife"
  const t = setBriefField(b, 'travelers', { adults: 3 }, places);
  assert.deepEqual([t.travelers.adults, t.travelers.mark], [3, 'set']);
  const n = setBriefField(b, 'toggle:no_overnight', { on: false }, places);
  assert.deepEqual([n.toggles.no_overnight.on, n.toggles.no_overnight.mark], [false, 'set']);
  const d = setBriefField(b, 'dates', { start: '2027-10-04', end: '2027-10-11' }, places);
  assert.deepEqual([d.dates.nights, d.dates.mark, d.questions.length], [7, 'set', 0]);
});

test('AC4: 8 travelers, or 2 destinations → not supported yet, with the v0 limits', () => {
  const many = parseTrip('Lisbon from Seattle, Mar 12–16, 8 adults', places, TODAY);
  assert.equal(many.unsupported, 'travelers');
  const two = parseTrip('Lisbon and Porto from Seattle, Mar 12–16, 2 adults', places, TODAY);
  assert.equal(two.unsupported, 'destinations');
  const ok = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', places, TODAY);
  assert.equal(ok.unsupported, null);
});

test('Intake reads the design sample sentence: origin, destination, a week, 2 adults guessed, $4,000, walkable guessed, no red-eyes guessed', () => {
  const b = parseTrip(LISBON_TEXT, places, TODAY);
  assert.equal(b.origin.value, 'seattle');
  assert.equal(b.destination.value, 'lisbon');
  assert.equal(b.dates.nights, 7);
  assert.deepEqual([b.travelers.adults, b.travelers.mark], [2, 'inferred']);
  assert.equal(b.budget.amount, 4000);
  assert.deepEqual(b.toggles.walkable, { on: true, mark: 'inferred' });
  assert.deepEqual(b.toggles.no_overnight, { on: true, mark: 'inferred' });
  assert.equal(b.anchor.value, 'Chiado');
});
