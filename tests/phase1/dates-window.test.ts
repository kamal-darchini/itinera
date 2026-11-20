// dates-fix §1, Claude reader: window_start / window_end / window_quote as
// plain strings ("" = none), giving the same window as the keyword reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

async function claude(text: string, dates: any) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const route = { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = [];
    r.dates = dates;
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } };
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([route]).fn as any, places: data.places });
}

test('Claude: the schema has window_start / window_end / window_quote as plain strings (no unions)', () => {
  const p = buildRequest('x', TODAY, data.places, liveSettings()).output_config.format.schema.properties.dates.properties;
  assert.deepEqual([p.window_start, p.window_end, p.window_quote], [{ type: 'string' }, { type: 'string' }, { type: 'string' }]);
});

test('Claude: a window reading gives the same window as the keyword reader; "" = none; a bad window → keywords', async () => {
  const text = 'from seattle, a week in lisbon in late february or early march with my wife';
  const r = await claude(text, { start: '', end: '', nights: 7, window_start: '2027-02-20', window_end: '2027-03-10', window_quote: 'late february or early march' });
  assert.equal(r.source, 'claude');
  assert.deepEqual(r.brief.dates.window, parseTrip(text, data.places, TODAY).dates.window);
  assert.deepEqual([r.brief.dates.nights, r.brief.dates.nights_mark], [7, 'read']);
  const none = await claude('lisbon from seattle', { start: '', end: '', nights: -1, window_start: '', window_end: '', window_quote: '' });
  assert.deepEqual([none.brief.dates.window, none.brief.dates.nights_mark], [undefined, 'default']);
  // Loop 10 (R64, AC134): an impossible window → the keyword reading of the dates, with a note (the rest of the reading is kept).
  const bad = await claude(text, { start: '', end: '', nights: 7, window_start: '2027-03-10', window_end: '2027-02-20', window_quote: 'x' });
  assert.deepEqual([bad.source, bad.brief.dates.window, bad.brief.notes.includes('We used our usual reading of your dates.')], ['claude', parseTrip(text, data.places, TODAY).dates.window, true]);
});
