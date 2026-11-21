// Kamal round 10: the trip on a calendar on the Plan page; Lisbon and Porto stays shown apart; no Leave home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tripDates, tripMonths, dayLabel } from '../src/curation/tripcal.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const dir = (dep, arr) => ({ dep, arr });

test('1 city: flight days and the stay nights (check-in to the night before check-out)', () => {
  const plan = { flight: { directions: [dir('2027-02-24T07:40', '2027-02-25T08:00'), dir('2027-02-27T10:00', '2027-02-27T19:19')] }, stay: { check_in_date: '2027-02-25', check_out_date: '2027-02-27' } };
  const t = tripDates(plan, ['Lisbon']);
  assert.deepEqual([t.start, t.end], ['2027-02-24', '2027-02-27']);
  assert.deepEqual(t.days.get('2027-02-24').fly, ['out']);
  assert.equal(t.days.get('2027-02-25').stay, 0);
  assert.equal(t.days.get('2027-02-25').stayStart, true);
  assert.equal(t.days.get('2027-02-26').stay, 0);
  assert.equal(t.days.get('2027-02-27').stay, null);
  assert.deepEqual(t.days.get('2027-02-27').fly, ['back']);
  const months = tripMonths(plan, ['Lisbon']);
  assert.deepEqual(months.map((m) => m.title), ['February 2027']);
  assert.ok(months[0].weeks.every((w) => w.length === 7));
  const c = months[0].weeks.flat().find((x) => x && x.date === '2027-02-25');
  assert.equal(dayLabel(c, 1), 'Thu, Feb 25: flight out; night 1 in Lisbon');
});

test('2 cities across a month end: Lisbon then Porto as separate stays, with the flight between', () => {
  const plan = {
    flights: [{ directions: [dir('2027-02-24T07:40', '2027-02-25T08:00')] }, { directions: [dir('2027-03-01T09:00', '2027-03-01T10:00')] }, { directions: [dir('2027-03-04T10:00', '2027-03-04T19:00')] }],
    stays: [{ check_in_date: '2027-02-25', check_out_date: '2027-03-01' }, { check_in_date: '2027-03-01', check_out_date: '2027-03-04' }],
  };
  const t = tripDates(plan, ['Lisbon', 'Porto']);
  assert.equal(t.days.get('2027-02-28').city, 'Lisbon');
  assert.equal(t.days.get('2027-03-01').city, 'Porto');
  assert.equal(t.days.get('2027-03-01').stayStart, true);
  assert.deepEqual(t.days.get('2027-03-01').fly, ['between']);
  assert.deepEqual(tripMonths(plan, ['Lisbon', 'Porto']).map((m) => m.title), ['February 2027', 'March 2027']);
});

test('the Plan page: calendar beside Day by day (1 and 2 cities), city names on each stay, legend per city; no Leave home', () => {
  assert.match(app, /tripCalHtml\(plan, \[cityName\(b\.destination\.value\)\]\)/);
  assert.match(app, /tripCalHtml\(plan, \(b\.cities \|\| \[\]\)\.map\(\(x\) => cityName\(x\.value\)\)\)/);
  assert.match(app, /<span class="tccity" aria-hidden="true">/);
  assert.match(app, /Nights in \$\{n\}/);
  assert.match(css, /\.tcm td\.tcs1\{background:color-mix/);
  assert.doesNotMatch(app, /leaveCell/);
});

test('Kamal round 10: a clear Back to plans button at the top of both Plan pages; it goes back in history when it came from Plans', () => {
  assert.equal((app.match(/\$\{backToPlansHtml\(\)\}\n      <div class="ph">/g) || []).length, 2);
  assert.match(app, /if \(t && t\.closest\('\[data-backplans\]'\)\) \{ backToPlans\(\); return; \}/);
  assert.match(app, /if \(S\.prevRouteName === 'plans' && history\.length > 1\) \{ history\.back\(\); return; \}/);
  assert.match(app, /location\.hash = plansHash\(S\.runId\);/);
  assert.match(css, /\.backbtn\{[^}]*min-height:44px/);
});
