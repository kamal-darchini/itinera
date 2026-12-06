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
  assert.equal((app.match(/\$\{backToPlansHtml\(\)\}\n      <div class="ph">/g) || []).length, 3); // + renderTripPlan, the trip model's one presenter (P3, behind its flag; P4 removes the other two)
  assert.match(app, /if \(t && t\.closest\('\[data-backplans\]'\)\) \{ backToPlans\(\); return; \}/);
  // Kamal: always lands on Plans; no history.back().
  assert.doesNotMatch(app.slice(app.indexOf('function backToPlans'), app.indexOf('function backToPlans') + 900), /history\.back\(\)/);
  assert.match(app, /const h = plansHash\(S\.runId, pick\);\n  if \(S\.result && location\.hash === h\) \{ route\(\); return; \}/);
  assert.match(css, /\.backbtn\{[^}]*min-height:44px/);
});

test('Kamal round 10: every priced flight can be chosen and compared; passing flights first under their own heading; short mixed-airline caveat; the logo', async () => {
  const { MIXED_AIRLINES_SHORT } = await import('../src/curation/mix.js');
  assert.equal(MIXED_AIRLINES_SHORT, 'Mixed airlines: may be separate tickets');
  assert.match(app, /const flightChoosable = \(f\) => Number\.isFinite\(f\.total\);/);
  assert.match(app, /Pass every check · \$\{view\.main\.length\}/);
  assert.match(app, /\$\{head\} · \$\{view\.missed\.length\}/);
  assert.match(css, /\.mlgh\.mlgok\{color:var\(--ink\)/);
  const tpl = fs.readFileSync(path.join(ROOT, 'src/ui/template.html'), 'utf8');
  const page = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
  for (const t of [tpl, page]) assert.match(t, /class(Name)?="markic"[\s\S]*<span class(Name)?="markw">Itinera<\/span>/);
  assert.match(fs.readFileSync(path.join(ROOT, 'app/icon.svg'), 'utf8'), /stroke-dasharray/);
});

test('Kamal round 10: a small +1 above a time that falls on the next day (flight line nodes, connection departures, flight cards and rows)', async () => {
  const { dayPlus } = await import('../src/curation/present.js');
  assert.equal(dayPlus('2027-02-24', '2027-02-25'), 1);
  assert.equal(dayPlus('2027-02-24', '2027-02-24'), 0);
  assert.equal(dayPlus('2027-02-28', '2027-03-02'), 2);
  assert.match(app, /const plusMark = \(n\) => \(n > 0 \? `<sup class="tplus"><span aria-hidden="true">\+\$\{n\}<\/span><span class="sr">/);
  assert.match(app, /\$\{esc\(x\.time\)\}\$\{plusMark\(x\.plus\)\}/);
  assert.match(app, /\$\{esc\(x\.dep\.time\)\}\$\{plusMark\(x\.dep\.plus\)\}/);
  assert.match(app, /<span class="fvt num">\$\{esc\(d\.arr\)\}\$\{plusMark\(d\.arrPlus\)\}<\/span>/); // round 11: in the route line
  assert.match(css, /\.tplus\{[^}]*vertical-align:super/);
});

test('Kamal round 11: flight cards draw each direction as a route line sized by time, stops with airport and wait', async () => {
  const { flightTrack } = await import('../src/curation/mix.js');
  const d = { journey_min: 600, stops: 1, segments: [{ duration_min: 300 }, { duration_min: 200 }], layovers: [{ airport: 'JFK', minutes: 100 }] };
  const t = flightTrack(d);
  assert.deepEqual(t.map((p) => [p.kind, Math.round(p.pct)]), [['fly', 50], ['wait', 17], ['fly', 33]]);
  assert.equal(t[1].code, 'JFK');
  assert.equal(t[1].wait, '1 h 40 m');
  assert.deepEqual(flightTrack({ journey_min: 300, stops: 0, segments: [{ duration_min: 300 }], layovers: [] }).map((p) => p.kind), ['fly']);
  assert.match(app, /function flightLineHtml\(d, compact = false\)/);
  assert.match(app, /role="img" aria-label="\$\{esc\(sr\)\}"/);
  assert.match(css, /\.fvwait\{[^}]*repeating-linear-gradient/);
});

test('Kamal round 11: "Nights in each city" is not on the page; a clear divider separates flights from hotels', () => {
  assert.doesNotMatch(app, /\$\{r\.multi \? splitHtml\(st\) : ''\}/);
  assert.match(app, /body \+= stepDivider\(2, 'Hotels'\);/);
  assert.match(app, /if \(i === 0\) body \+= stepDivider\(2, 'Hotels'\);/);
  assert.match(css, /\.mdivide\{display:flex/);
});

test('Kamal round 11: seats asked on every trip in the flight step; Basic-fare warning; hand-off Seats line; Before you go at the bottom', async () => {
  assert.match(app, /return `\$\{name === 'mixf' \|\| name === 'mixf0' \? seatsAskHtml\(\) : ''\}/);
  assert.match(app, /Do you want to choose your seats\?/);
  assert.match(app, /S\.brief = setBriefField\(S\.brief, 'pref:seats', b\.dataset\.seats, DATA\.places\);/);
  const { SEAT_FEES_TEXT } = await import('../src/curation/mix.js');
  assert.match(SEAT_FEES_TEXT, /Basic fares often don't allow it/);
  const { flightHandoff } = await import('../src/curation/handoff.js');
  assert.equal(typeof flightHandoff, 'function');
  const ho = fs.readFileSync(path.join(ROOT, 'src/curation/handoff.js'), 'utf8');
  assert.match(ho, /label: 'Seats', text: 'Choose a fare that includes seat selection \(not Basic\)'/);
});

test('Kamal round 12: Compare opens by itself on the second tick; the first ticked card says "tick one more"', () => {
  assert.match(app, /if \(st\.cmp\[name\]\.length === COMPARE_MAX\) openCompare\(name, /);
  assert.match(app, /\$\{one \? 'Compare: tick one more' : 'Compare'\}/);
});
