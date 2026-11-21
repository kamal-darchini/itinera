// Kamal, live 2026-11-21: "3 days in porto and come back" was refused as a 3rd destination ("Come").
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReading } from '../../lib/intake/index.ts';
import { parseTrip, unsupportedReason } from '../../src/intake/parse.js';
import places from '../../fixtures/places.json' with { type: 'json' };

const text = 'from Seattle to Lisbon late February. 3 days in Lisbon and 3 days in porto and come back. I go with my wife. hotel should be luxury and very walkable.';
const today = '2026-11-21';
const reading = (other: any[]) => ({
  origin: { city: 'Seattle', mark: 'read' }, destination: { city: 'Lisbon', ambiguous: null, mark: 'read' }, other_places: other,
  dates: { start: null, end: null, nights: 6, window_start: '2027-02-20', window_end: '2027-02-28', window_quote: 'late February' },
  travelers: { adults: 2, children_ages: [], mark: 'inferred' }, budget_usd: null, cabin: null, anchor: { said: null, walkable: 'read' },
  toggles: {}, must_haves: [], hotel_class: { min_stars: 4, budget: false, mark: 'inferred', said: 'luxury' }, unchecked_wishes: [],
  multi_city: { cities: [{ city: 'Lisbon', nights: 3 }, { city: 'Porto', nights: 3 }], between_mode: 'none' },
});

test('keywords: "and come back" is not a place', () => {
  const b = parseTrip(text, places, today, { multiCity: true });
  assert.deepEqual(b.unknown_places, []);
  assert.deepEqual(b.cities.map((c: any) => c.value), ['lisbon', 'porto']);
  assert.equal(unsupportedReason(b), null);
});

test('Claude read it: a lower-case keyword guess never adds a destination (#57)', () => {
  const base = parseTrip(text, places, today, { multiCity: true });
  base.unknown_places = [{ name: 'Come', role: 'destination' }]; // what the old keyword rule produced
  const b = applyReading(base, reading([]), places, today, { multiCity: true, text });
  assert.deepEqual(b.extra_destinations, []);
  assert.equal(unsupportedReason(b), null);
});

test('a capitalized place Claude missed is still kept (PM-1)', () => {
  const t = 'Seattle to Lisbon and Rome in March';
  const base = parseTrip(t, places, today, { multiCity: true });
  base.unknown_places = [{ name: 'Rome', role: 'destination' }];
  const r: any = reading([]); r.multi_city = { cities: [], between_mode: 'none' };
  const b = applyReading(base, r, places, today, { multiCity: true, text: t });
  assert.ok(b.unknown_places.some((p: any) => p.name === 'Rome'));
});
