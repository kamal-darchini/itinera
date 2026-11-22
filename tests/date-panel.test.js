// Dates fix (P0, decision #55, docs/design/dates-fix.md): the date panel.
// Weeks across the traveler's window, one range calendar, the same panel in the
// chip menu and the dates question, and no native date inputs. Logic in
// src/ui/dates.js; the page wiring is checked in headless Chrome (build notes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dateWindow, panelNights, weekOptions, weeksHeader, calendarTap, calendarEnd, calendarStatus, monthGrid, firstMonth, shiftMonth, moveDay, dpLong,
} from '../src/ui/dates.js';
import { parseTrip } from '../src/intake/parse.js';
import { places } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const TODAY = '2026-11-19';

// A fixture brief's dates in the intake shape (Engineer A, 06b064b).
const WINDOW = { start: '2027-02-20', end: '2027-03-10', label: 'late February or early March', quote: 'late february or early march' };
const dates = (over = {}) => ({ start: null, end: null, nights: 7, nights_mark: 'read', mark: 'default', window: WINDOW, ...over });

test('D1–D2: "late february or early march", a week → the header quotes the traveler and 4 weeks fill the window', () => {
  assert.equal(weeksHeader(dates(), TODAY), 'From “late february or early march” · 7 nights away');
  assert.deepEqual(weekOptions(dates(), TODAY).map((w) => [w.label, w.sub]), [
    ['Feb 20 – 27', 'Sat to Sat · 7 nights away'],
    ['Feb 24 – Mar 3', 'Wed to Wed · 7 nights away'],
    ['Feb 27 – Mar 6', 'Sat to Sat · 7 nights away'],
    ['Mar 3 – 10', 'Wed to Wed · 7 nights away'],
  ]);
  assert.equal(weeksHeader(dates({ nights: null, nights_mark: 'default' }), TODAY), 'From “late february or early march” · 7 nights away (our guess)');
  // The intake's own reading of Kamal's sentence gives the same weeks (both readers agree).
  const b = parseTrip('From Seattle, a week in Lisbon sometime in late february or early march with my wife', places, TODAY);
  assert.deepEqual(b.dates.window, WINDOW);
  assert.deepEqual(weekOptions(b.dates, TODAY).map((w) => ({ start: w.start, end: w.end })), b.questions.find((q) => q.id === 'dates').options.map((o) => o.value));
  assert.equal(b.questions.find((q) => q.id === 'dates').text, 'Which week in late February or early March?');
});

test('D3: "a week in late February" → 2 weeks, Feb 20 – 27 and Feb 24 – Mar 3; a window without real dates means Calendar mode', () => {
  const late = dates({ window: { start: '2027-02-20', end: '2027-02-28', label: 'late February', quote: 'late February' } });
  assert.deepEqual(weekOptions(late, TODAY).map((w) => w.label), ['Feb 20 – 27', 'Feb 24 – Mar 3']);
  // The UI never works out a window from words (decision #58): one without real dates is no window → Calendar mode.
  assert.equal(dateWindow(dates({ window: { month: 1, part: 'late', label: 'late February' } }), TODAY), null);
  assert.equal(dateWindow(dates({ window: null }), TODAY), null);
  assert.deepEqual(weekOptions(dates({ window: null }), TODAY), []);
  // Past start days are dropped.
  assert.deepEqual(weekOptions(late, '2027-02-22').map((w) => w.start), ['2027-02-24']);
});

test('D6–D9: one calendar: start, proposed end, live nights, a tap before the start moves it, the 21-night cap', () => {
  const { nights } = panelNights(dates());
  let sel = { start: null, end: null, proposed: null, error: null };
  assert.equal(calendarStatus(sel), 'Tap the day you leave.');
  sel = calendarTap(sel, '2027-02-20', nights); // D7: end proposed at start + 7
  assert.deepEqual(sel, { start: '2027-02-20', end: null, proposed: '2027-02-27', error: null });
  assert.equal(calendarEnd(sel), '2027-02-27');
  assert.equal(calendarStatus(sel), 'Sat Feb 20 – Sat Feb 27 · 7 nights away. Tap another day to change the return.');
  assert.equal(calendarStatus(sel, '2027-02-25'), 'Sat Feb 20 – Thu Feb 25 · 5 nights away'); // hover preview
  const d6 = calendarTap(sel, '2027-02-25', nights); // D6
  assert.equal(calendarStatus(d6), 'Sat Feb 20 – Thu Feb 25 · 5 nights away');
  assert.equal(calendarEnd(d6), '2027-02-25');
  const d8 = calendarTap(sel, '2027-02-15', nights); // D8
  assert.deepEqual([d8.start, d8.end, d8.proposed], ['2027-02-15', null, '2027-02-22']);
  const d9 = calendarTap(sel, '2027-03-20', nights); // D9: 28 nights
  assert.deepEqual([d9.start, d9.end, d9.error], ['2027-02-20', null, 'cap']);
  assert.equal(calendarStatus(d9), 'Up to 21 nights for now.');
  // Without a known length: no proposed end.
  const free = calendarTap({ start: null }, '2027-02-20', null);
  assert.equal(calendarStatus(free), 'Sat Feb 20 → tap the day you come back.');
});

test('D12–D14: month grid: Sunday first, window shaded, range drawn, today and past disabled, no month before this one', () => {
  const sel = { start: '2027-02-20', end: null, proposed: '2027-02-27' };
  const g = monthGrid('2027-02', sel, WINDOW, TODAY);
  assert.equal(g.title, 'February 2027');
  assert.equal(g.weeks[0].findIndex(Boolean), 1); // Feb 1 2027 is a Monday
  const cell = (d) => g.weeks.flat().find((c) => c && c.date === d);
  assert.deepEqual([cell('2027-02-20').start, cell('2027-02-27').proposed, cell('2027-02-24').band, cell('2027-02-19').inWindow, cell('2027-02-20').inWindow], [true, true, true, false, true]);
  assert.equal(cell('2027-02-20').aria, 'Saturday, February 20, 2027, start, in your window');
  const now = monthGrid('2026-11', { start: null }, null, TODAY);
  const nc = (d) => now.weeks.flat().find((c) => c && c.date === d);
  assert.deepEqual([nc('2026-11-18').disabled, nc('2026-11-19').disabled, nc('2026-11-20').disabled], [true, true, false]);
  assert.equal(firstMonth({ start: null }, null, TODAY), '2026-11');
  assert.equal(firstMonth({ start: null }, WINDOW, TODAY), '2027-02');
  assert.equal(firstMonth({ start: '2026-01-01' }, null, TODAY), '2026-11'); // never before this month
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.match(app, /aria-label="Previous month"\$\{atMin \? ' disabled' : ''\}/);
  // 44 px day targets; one month under 700 px, two above.
  assert.match(css, /\.dp-day\{width:44px;height:44px/);
  assert.match(css, /\.dp-months \.dp-month:nth-child\(2\)\{display:none\}/);
  // Dark theme: only tokens.
  const dp = css.slice(css.indexOf('/* Dates fix (decision #55)'));
  assert.doesNotMatch(dp, /#[0-9a-fA-F]{3,6}\b/);
});

test('D11: keyboard: arrows by day and week, Home/End, Page Up/Down by month; Enter taps; Esc closes', () => {
  assert.equal(moveDay('2027-02-20', 'ArrowRight'), '2027-02-21');
  assert.equal(moveDay('2027-02-20', 'ArrowUp'), '2027-02-13');
  assert.equal(moveDay('2027-02-17', 'Home'), '2027-02-14');
  assert.equal(moveDay('2027-02-17', 'End'), '2027-02-20');
  assert.equal(moveDay('2027-01-31', 'PageDown'), '2027-02-28');
  assert.equal(moveDay('2027-02-20', 'Tab'), null);
  assert.match(app, /if \(e\.key === 'Enter' \|\| e\.key === ' '\) \{ e\.preventDefault\(\); if \(!d\.disabled\) tapDay/);
  assert.match(app, /if \(e\.key === 'Escape'\) \{ e\.stopPropagation\(\); opts\.onClose/);
  assert.equal(dpLong('2027-02-20'), 'Saturday, February 20, 2027');
});

test('D5, D10, D15: one panel in the chip menu and inline in the question; no <input type="date">; "When are you going?"', () => {
  assert.match(app, /if \(btn\.dataset\.chip === 'dates'\) \{ openDatePanel\(btn\); return; \}/);
  const q = app.slice(app.indexOf('function questionHtml('), app.indexOf('function notUsedHtml('));
  assert.doesNotMatch(q, /type="date"/);
  assert.match(q, /<p>When are you going\?<\/p>/);
  assert.match(q, /class="datepanel dp-inline" id="dpInline"/);
  // A week or "Use these dates" sets the dates (mark 'set') and, as the last answer, starts the search.
  assert.match(app, /onPick: \(start, end\) => \{\s*S\.brief = setBriefField\(S\.brief, 'dates', \{ start, end \}, DATA\.places\);\s*if \(b\.questions\.length === 1 && tripStatus\(S\.brief\)\.ok\) \{ findPlans\(\); return; \}/);
  assert.match(app, /opts\.inline && opts\.last \? 'Find plans →' : 'Use these dates'/);
});

// ---- PM's ACs (spec §2.11 R60, AC112–AC123) not covered above ------------------------------

test('AC115: a picked week is set, the window is kept, the question is gone, and that week is current when the panel reopens', async () => {
  const { setBriefField } = await import('../src/intake/parse.js');
  const b = parseTrip('From Seattle, a week in Lisbon sometime in late february or early march with my wife. 2 adults.', places, TODAY);
  const week = weekOptions(b.dates, TODAY)[2];
  const after = setBriefField(b, 'dates', { start: week.start, end: week.end }, places);
  assert.deepEqual([after.dates.start, after.dates.end, after.dates.nights, after.dates.mark], ['2027-02-27', '2027-03-06', 7, 'set']);
  assert.deepEqual(after.dates.window, WINDOW);
  assert.equal(after.questions.some((q) => q.id === 'dates'), false);
  assert.deepEqual(weekOptions(after.dates, TODAY).map((w) => w.label), ['Feb 20 – 27', 'Feb 24 – Mar 3', 'Feb 27 – Mar 6', 'Mar 3 – 10']);
  assert.match(app, /b\.dates\.start === w\.start && b\.dates\.end === w\.end \? ' aria-current="true"' : ''/);
});

test('AC116: nights unknown → no proposed end: "Sat Feb 20 → tap the day you come back.", then "… · 5 nights"', () => {
  const { nights, guess } = panelNights({ start: null, end: null, nights: null, mark: 'default', window: null });
  assert.deepEqual([nights, guess], [7, true]);
  let sel = calendarTap({ start: null }, '2027-02-20', guess ? null : nights);
  assert.equal(calendarStatus(sel), 'Sat Feb 20 → tap the day you come back.');
  sel = calendarTap(sel, '2027-02-25', null);
  assert.equal(calendarStatus(sel), 'Sat Feb 20 – Thu Feb 25 · 5 nights away');
  assert.match(app, /st\.sel = calendarTap\(st\.sel, date, guess \? null : nights\);/);
});
