// Roadmap #3: nearby dates on the Plans page (copy, markup, wiring). No calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nearbyLines, NEARBY_MIN_SAVING } from '../src/curation/present.js';
import { mixTestHtml, mixTestHtmlNearby } from '../src/ui/app.js';
import { readLayout } from '../src/ui/backend-remote.js';
import { config, places, airports, offers, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const DATA = { config, places, airports, offers };

const NEARBY = {
  options: [
    { start: '2027-10-02', end: '2027-10-09', nights: 7, shift_days: -2, fare_pp: 560, fare_party: 1120, baseline_party: 1306, saving: 186, airline: 'UA', stops: 1 },
    { start: '2027-10-03', end: '2027-10-10', nights: 7, shift_days: -1, fare_pp: 600, fare_party: 1200, baseline_party: 1306, saving: 106, airline: 'AA', stops: 1 },
  ],
  travelers: 2, children: 0, checked_at: '2026-11-15T18:00:00.000Z', age_max_h: 48, source: 'Aviasales',
};

function oneCity() {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  return { brief, result };
}

test('#3 copy: "Fly <day> – <day> instead: about $N less (cached fare, up to 48 h old)", rounded down to $10, for the party', () => {
  const { brief } = oneCity();
  const lines = nearbyLines(NEARBY, brief);
  assert.deepEqual(lines.map((l) => l.text), [
    'Fly Sat Oct 2 – Sat Oct 9 instead: about $180 less (cached fare, up to 48 h old)',
    'Fly Sun Oct 3 – Sun Oct 10 instead: about $100 less (cached fare, up to 48 h old)',
  ]);
  assert.equal(lines[0].sub, 'For 2 travelers, flights only, before bags. Search these dates to see live prices and hotels.');
  assert.deepEqual([lines[0].start, lines[0].end], ['2027-10-02', '2027-10-09']);
  // Children are priced at the adult fare: the label says so.
  assert.match(nearbyLines({ ...NEARBY, travelers: 4, children: 2 }, brief)[0].sub, /^For 4 travelers, children at the adult fare,/);
  assert.match(nearbyLines({ ...NEARBY, travelers: 1 }, brief)[0].sub, /^For 1 traveler,/);
});

test('#3 hidden: under $50, more than 2, the searched date, another cabin, a 2-city brief, nothing sent', () => {
  const { brief } = oneCity();
  assert.equal(NEARBY_MIN_SAVING, 50);
  assert.deepEqual(nearbyLines({ ...NEARBY, options: [{ ...NEARBY.options[0], saving: 49 }] }, brief), []);
  const three = { ...NEARBY, options: [...NEARBY.options, { ...NEARBY.options[0], start: '2027-10-05', end: '2027-10-12', saving: 90 }] };
  assert.equal(nearbyLines(three, brief).length, 2);
  assert.deepEqual(nearbyLines({ ...NEARBY, options: [{ ...NEARBY.options[0], start: brief.dates.start }] }, brief), []);
  assert.deepEqual(nearbyLines(NEARBY, brief, 'business'), []);
  assert.deepEqual(nearbyLines(NEARBY, { ...brief, cabin: { value: 'premium_economy', mark: 'read' } }), []);
  assert.deepEqual(nearbyLines(NEARBY, { ...brief, cities: [{ value: 'lisbon' }, { value: 'porto' }] }), []);
  assert.deepEqual(nearbyLines(null, brief), []);
});

test('#3 Plans markup: a "Nearby dates" block in the flight step with a "Search these dates" button per line; never in the total bar', () => {
  const { brief, result } = oneCity();
  const plain = mixTestHtml(DATA, brief, result);
  assert.ok(!plain.includes('data-nearby'), 'nothing without the event');
  const html = mixTestHtmlNearby(DATA, brief, result, NEARBY);
  const flightStep = html.slice(html.indexOf('id="mfH"'), html.indexOf('data-step="hotel">Continue to hotel'));
  assert.match(flightStep, /<section class="mnears" aria-labelledby="mnH"><h4 class="mshh" id="mnH">Nearby dates<\/h4>/);
  assert.equal((flightStep.match(/data-nearby=/g) || []).length, 2);
  assert.match(flightStep, /data-nearby="2027-10-02\|2027-10-09" aria-label="Search Sat Oct 2 – Sat Oct 9, about \$180 less on flights">Search these dates<\/button>/);
  assert.match(flightStep, /about \$180 less \(cached fare, up to 48 h old\)/);
  const bar = html.slice(html.indexOf('class="mixbar'));
  assert.ok(!/cached fare|\$1,120|\$180/.test(bar), 'never a plan total');
  // The hotel step (flight folded) has no suggestion.
  const folded = mixTestHtmlNearby(DATA, brief, result, NEARBY, (st) => { st.step = 'hotel'; });
  assert.ok(!folded.includes('data-nearby'));
  // A business cabin shown: hidden.
  const biz = mixTestHtmlNearby(DATA, brief, result, NEARBY, (st) => { st.cabin = 'business'; });
  assert.ok(!biz.includes('data-nearby'));
});

test('#3 wiring: "Search these dates" sets the dates and runs a normal search (a new paid search only on tap); the event is kept per search', () => {
  assert.match(app, /querySelectorAll\('\[data-nearby\]'\)\.forEach\(\(b\) => b\.addEventListener\('click', \(\) => \{\s*const \[start, end\] = b\.dataset\.nearby\.split\('\|'\);\s*searchNearby\(start, end\);/);
  const fn = app.slice(app.indexOf('function searchNearby('), app.indexOf('const onPlansRoute'));
  assert.match(fn, /setBriefField\(S\.brief, 'dates', \{ start, end \}, DATA\.places\)/);
  assert.match(fn, /startSearch\(\);/);
  // A new search forgets the last one's suggestions; only the newest search's event applies.
  const start = app.slice(app.indexOf('function startSearch('), app.indexOf('function applyLateLayout('));
  assert.match(start, /S\.nearby = null;/);
  assert.match(start, /const onNearby = \(n\) => \{ if \(token === S\.searchToken\) applyNearby\(n\); \};/);
  assert.match(start, /onLayout, onNearby,/);
});

test('#3 the stream: a {type:"nearby"} event after the plans reaches onNearby; layout still reaches onLayout', async () => {
  const lines = [JSON.stringify({ type: 'layout', run_id: 'r', layout: {}, result: { plans: [] } }), JSON.stringify({ type: 'nearby', run_id: 'r', nearby: NEARBY })];
  let i = 0;
  const reader = { read: async () => (i < 1 ? { value: new TextEncoder().encode(lines.join('\n') + '\n'), done: (i++, false) } : { value: undefined, done: true }) };
  const got = { layout: 0, nearby: null };
  await readLayout(reader, new TextDecoder(), '', () => { got.layout += 1; }, (n) => { got.nearby = n; });
  assert.equal(got.layout, 1);
  assert.deepEqual(got.nearby, NEARBY);
  // Without a layout callback the nearby event still arrives.
  i = 0;
  let only = null;
  await readLayout(reader, new TextDecoder(), '', undefined, (n) => { only = n; });
  assert.deepEqual(only, NEARBY);
});
