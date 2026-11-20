// Intake (spec §2 steps 1–2): the Phase 0 keyword parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField, findUnknownPlaces, findCabin } from '../src/intake/parse.js';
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

// Loop 7a (decision #52): 2 known cities are now a 2-city trip; 3 stay "not supported yet".
test('AC4: 8 travelers, or 3 destinations → not supported yet, with the v0 limits', () => {
  const many = parseTrip('Lisbon from Seattle, Mar 12–16, 8 adults', places, TODAY);
  assert.equal(many.unsupported, 'travelers');
  const three = parseTrip('Lisbon, Porto and Paris from Seattle, Mar 12–16, 2 adults', places, TODAY);
  assert.equal(three.unsupported, 'destinations');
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

test('PM-1 (AC4): "Lisbon and Vienna" is not silently read as Lisbon only → not supported yet, and the brief says what it read', () => {
  for (const text of ['Lisbon and Vienna from Seattle, Mar 12–16, 2 adults', 'Lisbon then Madrid from Seattle, Mar 12–16, 2 adults']) {
    const b = parseTrip(text, places, TODAY);
    assert.equal(b.destination.value, 'lisbon');
    assert.equal(b.unsupported, 'destinations', text);
    assert.match(b.notes.join(' '), /^We read 2 destinations: Lisbon and (Vienna|Madrid)\.$/);
  }
});

test('PM-1: an unknown sole destination or origin is named and asked about, never dropped', () => {
  const to = parseTrip('Seattle to Vienna, Mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual([to.origin.value, to.destination.value], ['seattle', null]);
  assert.deepEqual(to.questions.map((q) => q.id), ['destination']);
  assert.match(to.notes[0], /We don't have Vienna in this prototype yet/);
  // Picking a destination answers the note.
  assert.deepEqual(setBriefField(to, 'destination', 'lisbon', places).notes, []);

  const from = parseTrip('From Vienna to Lisbon, Mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual([from.origin.value, from.destination.value], [null, 'lisbon']);
  assert.match(from.notes[0], /We don't have Vienna as a starting point/);
});

test('PM-1: months, neighborhoods, countries and known cities are not read as extra places', () => {
  for (const text of [
    'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in. No red-eyes, please.',
    'Lisbon from Seattle, Mar 12–16, 2 adults, walkable to Chiado',
    'Denver to Mexico City, 5 nights in March, just me, near Roma Norte.',
    'Boston to Osaka, Apr 3 – 10, 2 adults and 2 kids (8 and 11), nonstop only.',
    'Lisbon, Portugal from Seattle in October, 2 adults',
  ]) {
    assert.deepEqual(findUnknownPlaces(text, places), [], text);
    assert.equal(parseTrip(text, places, TODAY).unsupported, null, text);
  }
});

test('AC34: "premium economy" reads as cabin premium economy (read); with no cabin in the text, economy is default', () => {
  const pe = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, premium economy', places, TODAY);
  assert.deepEqual(pe.cabin, { value: 'premium_economy', mark: 'read' });
  assert.deepEqual(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', places, TODAY).cabin, { value: 'economy', mark: 'default' });
  // Kamal's live-test wording.
  assert.equal(parseTrip('Seattle to Lisbon late Feb, 3 nights, central and walkable. I prefer premium economy.', places, TODAY).cabin.value, 'premium_economy');
});

test('AC34: cabin variants are read; "a business trip", "first class hotel" and lower-case "pe" are not', () => {
  const cases = {
    'prem econ please': 'premium_economy', 'PE if possible': 'premium_economy', 'economy plus': 'premium_economy', 'Premium-Economy': 'premium_economy',
    'business class': 'business', 'flying business': 'business', 'first class seats': 'first', 'fly first': 'first', 'economy is fine': 'economy',
    'a business trip': null, 'a first class hotel': null, 'pe teacher': null,
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(findCabin(text), want, text);
});

test('AC34: the cabin can be changed on the brief and marks as traveler-set', () => {
  const b = setBriefField(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', places, TODAY), 'cabin', 'business', places);
  assert.deepEqual(b.cabin, { value: 'business', mark: 'set' });
  assert.equal(setBriefField(b, 'cabin', 'spaceship', places).cabin.value, 'economy');
});
