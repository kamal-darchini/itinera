// ============================================================================
// TRIP CALENDAR (Kamal round 10): "in the final Your plan page, show dates on a
// calendar, helps travelers visualize when they are going."
//
// Plain code from the plan's own dates: flight days (departure and arrival,
// local), and the nights at each stay (check-in to the night before check-out).
// Returns month grids (Sunday first, like the date panel) with marks per day.
// ============================================================================

import { localDate, addDays } from './time.js';

const TC_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const tcDate = (iso) => new Date(`${iso}T00:00:00Z`);
const tcIso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * The trip's days. plan: a 1-city plan ({ flight, stay }) or a 2-city plan ({ flights, stays }).
 * Returns { days: Map(iso → { fly: ['out'|'back'|'between'], stay: index|null, city }), start, end }.
 */
export function tripDates(plan, cityNames = []) {
  const flights = plan.flights || (plan.flight ? [plan.flight] : []);
  const stays = plan.stays || (plan.stay ? [plan.stay] : []);
  const days = new Map();
  const day = (iso) => { if (!days.has(iso)) days.set(iso, { fly: [], stay: null, city: '', stayStart: false }); return days.get(iso); };
  const dirs = flights.flatMap((f) => f.directions || []);
  dirs.forEach((d, i) => {
    const kind = i === 0 ? 'out' : i === dirs.length - 1 ? 'back' : 'between';
    for (const iso of [localDate(d.dep), localDate(d.arr)]) if (iso && !day(iso).fly.includes(kind)) day(iso).fly.push(kind);
  });
  stays.forEach((s, i) => {
    if (!s || !s.check_in_date || !s.check_out_date) return;
    for (let iso = s.check_in_date; iso < s.check_out_date; iso = addDays(iso, 1)) {
      const d = day(iso);
      d.stay = i;
      d.city = cityNames[i] || '';
      d.stayStart = iso === s.check_in_date;
    }
  });
  const all = [...days.keys()].sort();
  return { days, start: all[0] || null, end: all[all.length - 1] || null };
}

/** Month grids covering the trip: [{ title, weeks: [[cell|null ×7]] }], cell = { date, day, fly, stay, city, first, last }. */
export function tripMonths(plan, cityNames = []) {
  const t = tripDates(plan, cityNames);
  if (!t.start) return [];
  const months = [];
  let [y, m] = t.start.split('-').map(Number);
  const [ey, em] = t.end.split('-').map(Number);
  m -= 1;
  while (y < ey || (y === ey && m <= em - 1)) {
    const lead = tcDate(tcIso(y, m, 1)).getUTCDay();
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells = Array(lead).fill(null);
    for (let d = 1; d <= last; d++) {
      const date = tcIso(y, m, d);
      const info = t.days.get(date);
      cells.push({ date, day: d, fly: info ? info.fly : [], stay: info ? info.stay : null, city: info ? info.city : '', stayStart: Boolean(info && info.stayStart), first: date === t.start, last: date === t.end });
    }
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    months.push({ title: `${TC_MONTHS[m]} ${y}`, weeks });
    m += 1;
    if (m === 12) { m = 0; y += 1; }
  }
  return months;
}

/** A screen-reader label for one day: "Wed, Feb 24: flight out; night 1 in Lisbon". */
export function dayLabel(cell, nightNo) {
  const parts = [];
  if (cell.fly.includes('out')) parts.push('flight out');
  if (cell.fly.includes('between')) parts.push('flight between cities');
  if (cell.fly.includes('back')) parts.push('flight home');
  if (cell.stay !== null) parts.push(`night ${nightNo}${cell.city ? ` in ${cell.city}` : ''}`);
  const d = tcDate(cell.date);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  return `${wd}, ${TC_MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}${parts.length ? `: ${parts.join('; ')}` : ''}`;
}
