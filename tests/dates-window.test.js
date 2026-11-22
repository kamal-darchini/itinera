// docs/design/dates-fix.md §1–§2: a rough window as real dates, the whole
// phrase read, and week options spread across it. Keyword reader here; the
// Claude reader is in tests/phase1/dates-window.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, readWindow, windowWeeks, weekQuestion } from '../src/intake/parse.js';
import { places } from './helpers.js';

const TODAY = '2026-11-19';
const read = (t) => parseTrip(t, places, TODAY);

test('Window: "late february or early march" is one window Feb 20 – Mar 10, quoted as typed, with "Which week in …?"', () => {
  const b = read('From Seattle, a week in Lisbon in late february or early march with my wife');
  assert.deepEqual(b.dates.window, { start: '2027-02-20', end: '2027-03-10', label: 'late February or early March', quote: 'late february or early march' });
  assert.deepEqual([b.dates.nights, b.dates.nights_mark, b.dates.start], [7, 'read', null]);
  const q = weekQuestion(b);
  assert.equal(q.text, 'Which week in late February or early March?');
  assert.deepEqual(q.options.map((o) => [o.label, o.sub]), [
    ['Feb 20 – 27', 'Sat to Sat · 7 nights away'], ['Feb 24 – Mar 3', 'Wed to Wed · 7 nights away'],
    ['Feb 27 – Mar 6', 'Sat to Sat · 7 nights away'], ['Mar 3 – 10', 'Wed to Wed · 7 nights away'],
  ]);
});

test('Window parts: early 1–10, mid 10–20, late 20–end, a bare month whole; "end of" = late, "beginning of" = early; joined by or / to / and', () => {
  const w = (t) => readWindow(t, TODAY);
  assert.deepEqual([w('in early March').start, w('in early March').end], ['2027-03-01', '2027-03-10']);
  assert.deepEqual([w('mid-April').start, w('mid-April').end], ['2027-04-10', '2027-04-20']);
  assert.deepEqual([w('late February').start, w('late February').end], ['2027-02-20', '2027-02-28']);
  assert.deepEqual([w('sometime in March').start, w('sometime in March').end, w('sometime in March').quote], ['2027-03-01', '2027-03-31', 'March']);
  assert.deepEqual([w('end of February').label, w('beginning of March').label], ['late February', 'early March']);
  assert.deepEqual([w('late February to early March').end, w('between late Feb and mid March').end], ['2027-03-10', '2027-03-20']);
  // Across a year end, and next year when this year's window is over.
  assert.deepEqual([w('late December or early January').start, w('late December or early January').end], ['2026-12-20', '2027-01-10']);
  assert.equal(w('in early November').start, '2027-11-01');
  // Not windows: exact dates, and "may" as a verb.
  assert.equal(w('March 3-10'), null);
  assert.equal(w('we may go'), null);
});

test('Nights: "default" when we use 7 because nothing was said; week options keep two for a single part', () => {
  const b = read('Seattle to Lisbon in late February, 2 adults');
  assert.deepEqual([b.dates.nights, b.dates.nights_mark], [null, 'default']);
  assert.deepEqual(weekQuestion(b).options.map((o) => o.label), ['Feb 20 – 27', 'Feb 24 – Mar 3']);
  assert.equal(read('Seattle to Lisbon, Mar 12–16, 2 adults').dates.nights_mark, 'read');
  // Past start days are dropped.
  assert.deepEqual(windowWeeks({ start: '2026-11-15', end: '2026-11-30' }, 7, TODAY).map((o) => o.value.start), ['2026-11-23']); // Nov 15 and 19 are past
});
