// Polish 3: waiting, speed and failures. The page half: the Searching lines,
// the failure view, and the AI layout that arrives after the plans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchStepLine, searchFailure, searchTimeHint, SEARCH_LIMIT_S } from '../src/curation/present.js';
import { readLayout } from '../src/ui/backend-remote.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

test('P3: each Searching step has its own short line: waiting, working, done, failed', () => {
  assert.equal(searchStepLine('flights', 'todo'), 'Waiting');
  assert.equal(searchStepLine('flights', 'now', { source: 'Ignav' }), 'Searching flights on Ignav…');
  assert.equal(searchStepLine('stays', 'now', {}), 'Searching places to stay…');
  assert.equal(searchStepLine('flights', 'now', { looked: 12 }), 'Found 12 flights so far…');
  assert.equal(searchStepLine('flights', 'done', { looked: 43, passed: 7 }), 'Checked 43 flights · 7 fit');
  assert.equal(searchStepLine('stays', 'done', { looked: 1, passed: 0 }), 'Checked 1 place · 0 fit');
  assert.equal(searchStepLine('flights', 'done', { looked: 9 }), 'Found 9 flights');
  assert.equal(searchStepLine('plans', 'done', { passed: 3 }), '3 plans');
  assert.equal(searchStepLine('plans', 'done', { passed: 0 }), 'None pass');
  assert.equal(searchStepLine('stays', 'failed', { note: "LiteAPI didn't respond." }), "LiteAPI didn't respond.");
  assert.equal(searchStepLine('stays', 'failed', {}), "Didn't load");
});

test('P3: an honest time hint: sample, 1-city live, 2-city live; round 5: an honest line once a search runs long', () => {
  assert.equal(searchTimeHint(true, false), 'Sample data, so this takes a few seconds.');
  assert.equal(searchTimeHint(false, false), 'Usually under a minute.');
  assert.match(searchTimeHint(false, true), /^Usually a minute or two/);
  // Kamal, round 5: past "usually" (1 min for one city, 2 for two) it says so, with the real limit (4 minutes).
  assert.equal(searchTimeHint(false, false, 59_000), 'Usually under a minute.');
  assert.match(searchTimeHint(false, false, 60_000), /^Taking longer than usual: .* We keep looking for up to 4 minutes\.$/);
  assert.match(searchTimeHint(false, true, 90_000), /^Usually a minute or two/);
  assert.match(searchTimeHint(false, true, 120_000), /up to 4 minutes/);
  assert.equal(searchTimeHint(true, true, 600_000), 'Sample data, so this takes a few seconds.');
  assert.equal(SEARCH_LIMIT_S, 240);
});

test('P3: failures: provider, timeout and the daily cap each get a title, the honest message and the right actions', () => {
  const prov = searchFailure({ message: "Hotels in Porto didn't load from LiteAPI. Please try again in a minute." });
  assert.equal(prov.kind, 'provider');
  assert.equal(prov.message, "Hotels in Porto didn't load from LiteAPI. Please try again in a minute.");
  assert.equal(prov.retry, true);
  const slow = searchFailure({ message: 'The search took longer than 90 s' });
  assert.equal(slow.kind, 'timeout');
  assert.match(slow.message, /after 90 seconds/);
  assert.equal(slow.retry, true);
  assert.match(searchFailure({ message: 'The search took longer than 240 s' }).message, /after 4 minutes\./, 'round 5: the new limit in minutes');
  const cap = searchFailure({ blocked: true, reason: 'daily_search_cap', message: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." });
  assert.equal(cap.kind, 'cap');
  assert.equal(cap.retry, false, 'Try again would be refused too');
  assert.match(cap.message, /^Searches reset (today|tomorrow) at \d/, 'roadmap #6: the reset in the traveler\'s clock');
  assert.equal(searchFailure({ blocked: true, reason: 'provider_cap', message: "Itinera has reached today's flight-search limit." }).kind, 'cap');
  assert.equal(searchFailure({ message: '' }).title, "We couldn't finish this search.");
  // The page: a designed block, Try again re-runs the same brief, Edit trip always there.
  assert.match(app, /<section class="failbox fail-\$\{f\.kind\}" role="alert"/);
  assert.match(app, /again\.addEventListener\('click', \(\) => startSearch\(\)\)/);
  assert.match(app, /href="#\/trip">Edit trip/);
});

test('P3: the Searching screen: a steps list with a reserved line (no jump), a skeleton of the comparison, the 2-city parts', () => {
  assert.match(app, /<ol class="steps" id="progBody" aria-live="polite"/);
  assert.match(app, /\$\{plansSkeleton\(\)\}/);
  assert.match(css, /\.step \.sl\{[^}]*min-height:calc\(2em \* var\(--lh-ui\)\)/);
  assert.match(app, /multiSearchRows\(b, DATA\.places, multiCityDates\(b\), p, S\.result\)/);
});

function fakeReader(chunks) {
  const enc = new TextEncoder();
  let i = 0;
  return { read: async () => (i < chunks.length ? { value: enc.encode(chunks[i++]), done: false } : { value: undefined, done: true }) };
}

test('P3: after the plans, a layout event on the stream reaches onLayout with staysFor rebuilt; junk or nothing is ignored', async () => {
  const got = [];
  const ev = { type: 'layout', run_id: 'r', layout: { compare_rows: ['stay'] }, result: { plans: [], stays_by_window: { w: [1] } } };
  await readLayout(fakeReader([JSON.stringify(ev).slice(0, 20), JSON.stringify(ev).slice(20) + '\n']), new TextDecoder(), '', (x) => got.push(x));
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].layout, { compare_rows: ['stay'] });
  assert.deepEqual(got[0].result.staysFor({ stay_window: { key: 'w' } }), [1]);
  const none = [];
  await readLayout(fakeReader(['not json\n']), new TextDecoder(), '', (x) => none.push(x));
  await readLayout(fakeReader([]), new TextDecoder(), '', (x) => none.push(x));
  assert.equal(none.length, 0);
});

test('P3: the late layout moves nothing the traveler is reading: only on Plans, untouched, no swap; ≤ 200 ms fade, none with reduced motion', () => {
  // Share link: "on Plans" also covers #/trip/<run_id> (src/ui/share.js parseRoute).
  assert.match(app, /if \(S\.plansTouched \|\| !onPlansRoute\(\) \|\| Object\.keys\(S\.swaps\)\.length\) \{\n    \/\/ Roadmap #9: keep the order they are reading, but add the area notes to the hotel cards in place\.[\s\S]*?\n    return;\n  \}/);
  assert.match(app, /const onPlansRoute = \(\) => parseRoute\(location\.hash\)\.name === 'plans';/);
  assert.match(app, /prefers-reduced-motion: reduce/);
  assert.match(app, /\}, 90\);/);
  assert.match(css, /\.stage\{transition:opacity 110ms var\(--ease\)\}/);
  assert.match(css, /\.stage\.fade-out\{opacity:\.35;transition-duration:90ms\}/);
});
