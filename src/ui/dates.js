// The date panel (P0, decision #55, docs/design/dates-fix.md): plain logic only,
// so it can be unit-tested. The page (app.js) draws it and wires the keys.
//
//   Weeks mode:    stays of the traveler's length that fit the window they wrote.
//   Calendar mode: one hand-built range calendar; start, then end, nights live.
//
// The window comes from the intake as real dates: dates.window = { start, end,
// label, quote }. Briefs from before that shape ({ month, part, label }) are
// adapted here so the page keeps working until both sides have merged.

import { addDays, nightsBetween, fmtDateRange } from '../curation/time.js';

export const DP_MAX_NIGHTS = 21;
const DP_DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DP_DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DP_MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DP_MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Parts of a month (design §1): early 1–10, mid 10–20, late 20–last day.
const DP_PARTS = { early: [1, 10], mid: [10, 20], late: [20, 31] };

const dpIso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dpLastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const dpDate = (iso) => new Date(iso + 'T00:00:00Z');

/** "Sat Feb 20". */
export function dpShort(iso) {
  const d = dpDate(iso);
  return `${DP_DAY_SHORT[d.getUTCDay()]} ${DP_MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "Saturday, February 20, 2027". */
export function dpLong(iso) {
  const d = dpDate(iso);
  return `${DP_DAY_LONG[d.getUTCDay()]}, ${DP_MONTH_LONG[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** The stated window as real dates, or null. */
export function dateWindow(dates, today) {
  const w = dates && dates.window;
  if (!w) return null;
  if (w.start && w.end) return { start: w.start, end: w.end, label: w.label || '', quote: w.quote || w.label || '' };
  if (Number.isInteger(w.month)) {
    const [a, b] = DP_PARTS[w.part] || [1, 31];
    const make = (y) => ({ start: dpIso(y, w.month, a), end: dpIso(y, w.month, Math.min(b, dpLastDay(y, w.month))) });
    let r = make(Number(today.slice(0, 4)));
    if (r.end <= today) r = make(Number(today.slice(0, 4)) + 1);
    return { ...r, label: w.label || '', quote: w.label || '' };
  }
  return null;
}

/** Stay length for the panel: what the traveler said, else 7 (and say it's our guess). */
export function panelNights(dates) {
  const n = dates && Number.isInteger(dates.nights) ? dates.nights : null;
  const guess = n === null || dates.nights_mark === 'default';
  return { nights: n || 7, guess };
}

/**
 * Design §2: week options inside the window. Start on or after window.start,
 * end on or before window.end; a short window lets the last start be
 * window.start + 4. Up to 4 evenly spaced starts; past starts dropped.
 */
export function weekOptions(dates, today) {
  const w = dateWindow(dates, today);
  if (!w) return [];
  const { nights } = panelNights(dates);
  let last = addDays(w.end, -nights);
  if (nightsBetween(w.start, last) < 4) last = addDays(w.start, 4);
  const span = nightsBetween(w.start, last);
  const count = Math.min(4, Math.floor(span / 3) + 1);
  const starts = [...new Set(Array.from({ length: count }, (_, i) => addDays(w.start, count === 1 ? 0 : Math.round((i * span) / (count - 1)))))];
  const tomorrow = addDays(today, 1);
  return starts.filter((s) => s >= tomorrow).map((start) => {
    const end = addDays(start, nights);
    return { start, end, label: fmtDateRange(start, end), sub: `${DP_DAY_SHORT[dpDate(start).getUTCDay()]} to ${DP_DAY_SHORT[dpDate(end).getUTCDay()]} · ${nights} nights` };
  });
}

/** Weeks mode header: From “late february or early march” · 7 nights (our guess). */
export function weeksHeader(dates, today) {
  const w = dateWindow(dates, today);
  const { nights, guess } = panelNights(dates);
  return w ? `From “${w.quote}” · ${nights} nights${guess ? ' (our guess)' : ''}` : '';
}

// ---- Calendar ----------------------------------------------------------------------

/**
 * Design §3.3: a tap on day `date`. sel = { start, end, proposed, error }.
 * First tap (or a tap on/before the start) sets the start and proposes the end
 * at start + nights; a later tap sets the end, up to 21 nights.
 */
export function calendarTap(sel, date, nights) {
  if (!sel.start || date <= sel.start) {
    const proposed = nights && nights <= DP_MAX_NIGHTS ? addDays(date, nights) : null;
    return { start: date, end: null, proposed, error: null };
  }
  if (nightsBetween(sel.start, date) > DP_MAX_NIGHTS) return { ...sel, error: 'cap' };
  return { start: sel.start, end: date, proposed: null, error: null };
}

/** The end that "Use these dates" would set: the picked end, else the proposed one. */
export const calendarEnd = (sel) => sel.end || sel.proposed || null;

/** Status line under the calendar (design §3.2). `hover`: a day being hovered or focused. */
export function calendarStatus(sel, hover) {
  if (!sel.start) return 'Tap the day you leave.';
  if (sel.error === 'cap') return `Up to ${DP_MAX_NIGHTS} nights for now.`;
  const range = (end) => `${dpShort(sel.start)} – ${dpShort(end)} · ${nightsBetween(sel.start, end)} nights`;
  if (sel.end) return range(sel.end);
  if (hover && hover > sel.start && nightsBetween(sel.start, hover) <= DP_MAX_NIGHTS) return range(hover);
  if (sel.proposed) return `${range(sel.proposed)}. Tap another day to change the return.`;
  return `${dpShort(sel.start)} → tap the day you come back.`;
}

/** "2027-02" ± n months. */
export function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The first month shown: the picked start's, else the window's, else this month. Never before this month. */
export function firstMonth(sel, win, today) {
  const m = (sel.start || (win && win.start) || today).slice(0, 7);
  return m < today.slice(0, 7) ? today.slice(0, 7) : m;
}

/**
 * One month as weeks of cells (Sunday first). Each cell: { date, day,
 * disabled (today or past), inWindow, start, end, proposed, band, aria }.
 */
export function monthGrid(ym, sel, win, today, hover) {
  const [y, m] = ym.split('-').map(Number);
  const first = dpIso(y, m - 1, 1);
  const lead = dpDate(first).getUTCDay();
  const days = dpLastDay(y, m - 1);
  const to = sel.end || (hover && sel.start && hover > sel.start && nightsBetween(sel.start, hover) <= DP_MAX_NIGHTS ? hover : null) || sel.proposed;
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) {
    const date = dpIso(y, m - 1, d);
    const c = {
      date, day: d,
      disabled: date <= today,
      inWindow: Boolean(win && date >= win.start && date <= win.end),
      start: date === sel.start,
      end: date === sel.end,
      proposed: !sel.end && date === sel.proposed,
      band: Boolean(sel.start && to && date > sel.start && date < to),
    };
    c.aria = dpLong(date) + (c.start ? ', start' : '') + (c.end ? ', end' : '') + (c.inWindow ? ', in your window' : '') + (c.disabled ? ', unavailable' : '');
    cells.push(c);
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { ym, title: `${DP_MONTH_LONG[m - 1]} ${y}`, weeks };
}

/** Keyboard move on the grid (design §3.4): returns the new focused day. */
export function moveDay(date, key) {
  const dow = dpDate(date).getUTCDay();
  switch (key) {
    case 'ArrowLeft': return addDays(date, -1);
    case 'ArrowRight': return addDays(date, 1);
    case 'ArrowUp': return addDays(date, -7);
    case 'ArrowDown': return addDays(date, 7);
    case 'Home': return addDays(date, -dow);
    case 'End': return addDays(date, 6 - dow);
    case 'PageUp': case 'PageDown': {
      const ym = shiftMonth(date.slice(0, 7), key === 'PageUp' ? -1 : 1);
      const [y, m] = ym.split('-').map(Number);
      return dpIso(y, m - 1, Math.min(Number(date.slice(8)), dpLastDay(y, m - 1)));
    }
    default: return null;
  }
}
