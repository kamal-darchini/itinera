// The date panel (P0, decision #55, docs/design/dates-fix.md): plain logic only,
// so it can be unit-tested. The page (app.js) draws it and wires the keys.
//
//   Weeks mode:    stays of the traveler's length that fit the window they wrote.
//   Calendar mode: one hand-built range calendar; start, then end, nights live.
//
// The window comes from the intake as real dates: dates.window = { start, end,
// label, quote }, filled by the Claude reader (keywords as the fallback). The
// UI never interprets the traveler's words (decisions #57, #58): a window
// without real dates is treated as no window (Calendar mode).

import { addDays, nightsBetween, fmtDateRange } from '../curation/time.js';

export const DP_MAX_NIGHTS = 21;
const DP_DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DP_DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DP_MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DP_MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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

/** The stated window as the brief gives it ({ start, end, label, quote }), or null. */
export function dateWindow(dates) {
  const w = dates && dates.window;
  if (!w || !w.start || !w.end) return null;
  return { start: w.start, end: w.end, label: w.label || '', quote: w.quote || w.label || '' };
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
    return { start, end, label: fmtDateRange(start, end), sub: `${DP_DAY_SHORT[dpDate(start).getUTCDay()]} to ${DP_DAY_SHORT[dpDate(end).getUTCDay()]} · ${nights} nights away` }; // UX-2 (H8): the days you fly; the hotel nights come with the flights (#100)
  });
}

/** Weeks mode header: From “late february or early march” · 7 nights (our guess). */
export function weeksHeader(dates, today) {
  const w = dateWindow(dates, today);
  const { nights, guess } = panelNights(dates);
  return w ? `From “${w.quote}” · ${nights} nights away${guess ? ' (our guess)' : ''}` : '';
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
  const range = (end) => `${dpShort(sel.start)} – ${dpShort(end)} · ${nightsBetween(sel.start, end)} nights away`; // UX-2 (H8)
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

// ---- UX-2: the calendar under a date proposal (Kamal: "when user directs AI to search for new dates, AI opens a
// calendar for user to visualize the dates") -------------------------------------------------------------------
// One compact grid of the weeks that hold the trip on screen and the proposed dates (never more than 9 weeks, so at
// most 2 months), Sunday first like the trip check's calendar: the trip on screen in grey, the proposed range in ink,
// the days you fly marked, the nights at the hotel shaded (#100/#101; per city on 2 cities). Pure: the page draws it.

export const PROP_MAX_WEEKS = 9;

/**
 * o = { current: { start, end }, proposed: [{ start, end, label, nights: [{ check_in, check_out }] }], active,
 *       sel (an adjustment in progress: calendarTap's { start, end, proposed }) and its selNights, today }
 * → { weeks: [[cell × 7]], first, last }
 * cell: { date, day, mon (the month on the 1st and the first day shown), past, cur, curFly, prop, propFly, night (the
 *         city index of a hotel night of the proposed range, or -1), other (in another proposed range), aria }
 */
export function proposalWeeks(o) {
  const cur = o.current;
  const list = o.proposed || [];
  const act = list[o.active || 0] || list[0] || null;
  const sel = o.sel && o.sel.start ? o.sel : null;
  const p = sel ? { start: sel.start, end: sel.end || sel.proposed || sel.start, nights: o.selNights || [] } : act;
  const ends = [cur.start, cur.end, ...list.flatMap((x) => [x.start, x.end]), ...(p ? [p.start, p.end] : [])].filter(Boolean).sort();
  const sunday = (iso) => addDays(iso, -dpDate(iso).getUTCDay());
  let first = sunday(ends[0]);
  let last = addDays(sunday(ends[ends.length - 1]), 6);
  // At most 9 weeks: kept around the proposed range when the trips are far apart.
  if (nightsBetween(first, last) + 1 > PROP_MAX_WEEKS * 7 && p) { first = sunday(addDays(p.start, -7)); last = addDays(first, PROP_MAX_WEEKS * 7 - 1); }
  const inR = (d, r) => Boolean(r && r.start && r.end && d >= r.start && d <= r.end);
  const nightOf = (d) => (p && Array.isArray(p.nights) ? p.nights.findIndex((w) => w && d >= w.check_in && d < w.check_out) : -1);
  const weeks = [];
  let row = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const x = dpDate(d);
    const c = {
      date: d, day: x.getUTCDate(), mon: x.getUTCDate() === 1 || d === first ? DP_MONTH_SHORT[x.getUTCMonth()] : '',
      past: d <= o.today, cur: inR(d, cur), curFly: d === cur.start || d === cur.end,
      prop: inR(d, p), propFly: Boolean(p && (d === p.start || d === p.end)), night: nightOf(d),
      other: list.some((y) => y !== act && inR(d, y)),
    };
    const bits = [];
    if (c.cur) bits.push(d === cur.start ? 'your trip: fly out' : d === cur.end ? 'your trip: fly home' : 'your trip');
    if (c.prop) bits.push(p && d === p.start ? 'new dates: fly out' : p && d === p.end ? 'new dates: fly home' : c.night >= 0 ? 'new dates: a night at the hotel' : 'new dates');
    if (c.other) bits.push('another proposed version');
    c.aria = `${dpLong(d)}${bits.length ? `, ${bits.join('; ')}` : ''}${c.past ? ', unavailable' : ''}`;
    row.push(c);
    if (row.length === 7) { weeks.push(row); row = []; }
  }
  return { weeks, first, last };
}

/** UX-2: the calendar's key ("Your trip, Oct 1 – 8" / "Sep 28 – Oct 5 · 7 nights away"). */
export function proposalLegend(cur, p) {
  const n = p && p.start && p.end ? nightsBetween(p.start, p.end) : 0;
  return { current: `Your trip, ${fmtDateRange(cur.start, cur.end)}`, proposed: p ? `${fmtDateRange(p.start, p.end)} · ${n} night${n === 1 ? '' : 's'} away` : '' };
}
