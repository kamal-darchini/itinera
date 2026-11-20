// Loop 3, PM-4 (R1, R4, AC4): the Claude intake flags a second place the
// same way the keyword parser does, whatever its case, and never drops one
// the keyword parser found because the model missed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReading, mergePlaces, readTrip } from '../../lib/intake/index.ts';
import { systemPrompt } from '../../lib/intake/schema.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { data, TODAY, recorded, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const TEXT = 'from seattle, a week in lisbon and rome in early october for two, around $4k, walkable to the old town, hate red-eyes';
const reading = () => JSON.parse(recorded('anthropic-intake.json').content[1].text);

test('PM-4 (Claude): the model leaves "rome" out → still flagged from the keyword reading: not supported yet, both named', () => {
  const r = { ...reading(), other_places: [] };
  const b = applyReading(parseTrip(TEXT, data.places, TODAY), r, data.places, TODAY);
  assert.equal(b.destination.value, 'lisbon');
  assert.equal(b.unsupported, 'destinations');
  assert.ok(b.notes.includes('We read 2 destinations: Lisbon and Rome.'), b.notes.join(' | '));
});

test('PM-4 (Claude): a lower-case name from the model reads in Title Case, once; a known second city the model missed is kept', () => {
  const r = { ...reading(), other_places: [{ name: 'rome', role: 'destination' }] };
  const b = applyReading(parseTrip(TEXT, data.places, TODAY), r, data.places, TODAY);
  assert.deepEqual(b.extra_destinations, ['Rome']);
  assert.ok(b.notes.includes('We read 2 destinations: Lisbon and Rome.'));

  const porto = 'from seattle, a week in lisbon and porto in early october for two';
  const p = applyReading(parseTrip(porto, data.places, TODAY), { ...reading(), other_places: [] }, data.places, TODAY);
  assert.equal(p.unsupported, 'destinations');
  assert.ok(p.notes.includes('We read 2 destinations: Lisbon and Porto.'), p.notes.join(' | '));
});

test('PM-4 (Claude): nothing is added when there is no second place, and the model\'s own cities are never repeated as extras', () => {
  const one = 'from seattle, a week in lisbon in early october for two';
  const b = applyReading(parseTrip(one, data.places, TODAY), { ...reading(), other_places: [] }, data.places, TODAY);
  assert.deepEqual([b.unsupported, b.extra_destinations], [null, []]);
  // "seattle, lisbon": the keyword parser can't tell the origin, the model can.
  const base = parseTrip('seattle, lisbon, early october, for two', data.places, TODAY);
  assert.deepEqual(mergePlaces(base, { ...reading(), other_places: [] }, data.places), []);
});

test('PM-4 (Claude): the prompt says lower-case names are places and "for two" is 2 adults', () => {
  const p = systemPrompt(data.places, TODAY);
  assert.match(p, /lower case \("lisbon and rome"/);
  assert.match(p, /"for two" \/ "for 2"/);
});

test('PM-4: with paid calls off, the keyword brief flags "lisbon and rome" and reads "for two" (no call made)', async () => {
  const settings = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const { budget } = budgetFor(settings);
  const f = fakeFetch([]);
  const r = await readTrip(TEXT, TODAY, { settings, budget, fetch: f.fn as any, places: data.places });
  assert.equal(f.calls.length, 0);
  assert.equal(r.source, 'keywords');
  assert.equal(r.brief.unsupported, 'destinations');
  assert.ok(r.brief.notes.includes('We read 2 destinations: Lisbon and Rome.'));
  assert.deepEqual([r.brief.travelers.adults, r.brief.travelers.mark], [2, 'read']);
});
