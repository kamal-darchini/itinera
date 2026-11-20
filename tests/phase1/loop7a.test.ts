// Loop 7a, server side: the Claude intake reads 2 cities and how to travel
// between them; lib/validate.ts checks the 2-city shape and keeps 1-city briefs
// as they were; the search route refuses a 2-city search until loop 7 builds it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { validateBrief, BadBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField, isMultiCity } from '../../src/intake/parse.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

async function claude(text: string, multi: any) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.multi_city = multi;
    r.dates = { start: '2027-03-12', end: '2027-03-19', nights: null, window_month: null, window_part: null };
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } };
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
}

test('Claude intake: the schema has a multi_city block (cities in order, between_mode none / flight / train) and the rules say never guess', () => {
  const req = buildRequest('x', TODAY, data.places, liveSettings());
  const mc = req.output_config.format.schema.properties.multi_city;
  assert.deepEqual(mc.required, ['cities', 'between_mode', 'between_said']);
  assert.deepEqual(mc.properties.between_mode.enum, ['none', 'flight', 'train']);
  assert.match(req.system, /Never guess/);
});

test('Claude intake: "4 nights in Lisbon then 3 in Rome" → the 2-city brief; travel not said → the between question', async () => {
  const r = await claude('from seattle, 4 nights in lisbon then 3 in rome', { cities: [{ city: 'lisbon', nights: 4 }, { city: 'rome', nights: 3 }], between_mode: 'none', between_said: null });
  assert.equal(r.source, 'claude');
  assert.deepEqual(r.brief.stops, [{ city: 'lisbon', nights: 4, mark: 'read' }, { city: 'rome', nights: 3, mark: 'read' }]);
  assert.deepEqual([r.brief.unsupported, r.brief.between.mode], [null, null]);
  assert.deepEqual(r.brief.questions.map((q: any) => q.id), ['between']);
  const fly = await claude('… then fly to Rome', { cities: [{ city: 'lisbon', nights: 4 }, { city: 'rome', nights: 3 }], between_mode: 'flight', between_said: 'fly to Rome' });
  assert.deepEqual(fly.brief.between, { mode: 'flight', mark: 'read', said: 'fly to Rome' });
  assert.equal(fly.brief.questions.length, 0);
});

test('Claude intake: 3 cities → not supported yet, all named; 1 city → a 1-city brief; bad nights → keywords', async () => {
  const three = await claude('lisbon, porto and paris', { cities: [{ city: 'lisbon', nights: null }, { city: 'porto', nights: null }, { city: 'paris', nights: null }], between_mode: 'none', between_said: null });
  assert.equal(three.brief.unsupported, 'destinations');
  assert.ok(three.brief.notes.includes('We read 3 destinations: Lisbon, Porto and Paris.'));
  const one = await claude('lisbon', { cities: [], between_mode: 'none', between_said: null });
  assert.equal(isMultiCity(one.brief), false);
  const bad = await claude('lisbon and rome', { cities: [{ city: 'lisbon', nights: 40 }, { city: 'rome', nights: 3 }], between_mode: 'none', between_said: null });
  assert.equal(bad.source, 'keywords');
});

test('validateBrief: a 1-city brief is unchanged; a 2-city brief is checked and kept; unanswered 2-city questions and bad shapes are refused', () => {
  const one = validateBrief(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', data.places, TODAY), data.places, TODAY);
  assert.deepEqual([one.stops, one.between], [undefined, undefined]);

  const raw = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Rome, Mar 12–19, 2 adults', data.places, TODAY);
  assert.throws(() => validateBrief(raw, data.places, TODAY), /answer the questions about the two cities/);
  const ready = setBriefField(raw, 'between', 'train', data.places);
  const ok = validateBrief(ready, data.places, TODAY);
  assert.deepEqual([ok.stops.map((s: any) => s.nights), ok.between.mode], [[4, 3], 'train']);

  const bad = (change: (b: any) => void) => { const b = structuredClone(ready); change(b); return () => validateBrief(b, data.places, TODAY); };
  assert.throws(bad((b) => { b.stops[1].nights = 5; }), BadBrief); // 4 + 5 ≠ 7
  assert.throws(bad((b) => { b.stops[1].city = 'atlantis'; }), BadBrief);
  assert.throws(bad((b) => { b.stops.push({ city: 'porto', nights: 1, mark: 'read' }); }), BadBrief);
  assert.throws(bad((b) => { b.between.mode = 'teleport'; }), BadBrief);
  assert.throws(bad((b) => { b.stops[0].city = 'rome'; }), BadBrief); // the first city must be the destination
});
