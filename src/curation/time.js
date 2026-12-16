// Time, money and duration helpers. Pure functions, no dependencies.
//
// Flight times arrive as *local* clock times plus a UTC offset
// ("2027-03-12T13:05" + "-08:00"). We keep the local string for display
// (travelers think in local time) and convert to UTC only to measure durations.

export const MISSING = 'missing';

/** True when a value is present (not null, undefined or the 'missing' marker). */
export function known(v) {
  return v !== null && v !== undefined && v !== MISSING;
}

/** Local ISO time + offset → milliseconds since epoch (UTC). */
export function toUtcMs(local, offset) {
  return Date.parse(local + ':00' + offset);
}

/** Whole minutes between two local times with offsets. */
export function minutesBetween(fromLocal, fromTz, toLocal, toTz) {
  return Math.round((toUtcMs(toLocal, toTz) - toUtcMs(fromLocal, fromTz)) / 60000);
}

/** "2027-03-12T13:05" → 785 (minutes after local midnight). */
export function timeOfDayMin(local) {
  const [h, m] = local.slice(11, 16).split(':').map(Number);
  return h * 60 + m;
}

/** "06:00" → 360. */
export function clockToMin(clock) {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

/** "2027-03-12T13:05" → "2027-03-12". */
export function localDate(local) {
  return local.slice(0, 10);
}

/** Add whole days to a "YYYY-MM-DD" date. */
export function addDays(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Nights between two "YYYY-MM-DD" dates. */
export function nightsBetween(start, end) {
  return Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2027-03-12" → "Fri Mar 12". */
export function fmtDay(date) {
  const d = new Date(date + 'T00:00:00Z');
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "2027-03-12" → "Mar 12". */
export function fmtShortDate(date) {
  const d = new Date(date + 'T00:00:00Z');
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** Two dates → "Mar 12 – 16" or "Mar 30 – Apr 3". */
export function fmtDateRange(start, end) {
  const a = new Date(start + 'T00:00:00Z');
  const b = new Date(end + 'T00:00:00Z');
  if (start === end) return fmtShortDate(start); // a one-day trip (a one-way to their own place)
  if (a.getUTCMonth() === b.getUTCMonth()) return `${fmtShortDate(start)} – ${b.getUTCDate()}`;
  return `${fmtShortDate(start)} – ${fmtShortDate(end)}`;
}

/** "2027-03-12T13:05" or "13:05" → "1:05 pm". */
export function fmtTime(localOrClock) {
  const clock = localOrClock.length > 5 ? localOrClock.slice(11, 16) : localOrClock;
  let [h, m] = clock.split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 === 0 ? 12 : h % 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

/**
 * Minutes → "17 h 10 m", "16 h 00 m", "45 m". Multi-hour durations always
 * show minutes, so numbers line up in comparison tables (review D-16).
 */
export function fmtDuration(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} m`;
  return `${h} h ${String(m).padStart(2, '0')} m`;
}

/** Same format for "why this one": 360 → "6 h 00 m", 255 → "4 h 15 m". */
export function fmtHours(min) {
  return fmtDuration(min);
}

/** 2613 → "$2,613". Whole dollars only: v0 never shows cents. */
export function fmtMoney(n) {
  return '$' + Math.round(n).toLocaleString('en-US');
}

/** Age of a price for labels: 12 → "12 min", 180 → "3 h", 3000 → "2 days". */
export function fmtAge(min) {
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} days`;
}

/**
 * G3 (review 5): a default for a tie only (#57: the AI layout weighs comfort from the traveler's words): at the same price,
 * the flight that leaves later than dawn. Minutes a flight's directions leave before EASY_START_FROM, summed (0 = none early).
 */
export const EASY_START_FROM = 10;
export const earlyStartMin = (f) => ((f && f.directions) || []).reduce((t, d) => { const m = Number(String(d.dep).slice(11, 13)) * 60 + Number(String(d.dep).slice(14, 16)); return t + (Number.isFinite(m) ? Math.max(0, EASY_START_FROM * 60 - m) : 0); }, 0);
