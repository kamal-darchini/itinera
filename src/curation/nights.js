// ============================================================================
// NIGHTS (decision #100, UX-1 H5): one meaning of "nights" on the whole page.
//
// The trip's dates are the days you fly: out on the first, home on the last (what the date question
// and the calendar show). Nights are nights at the hotel, and they start the day you land. An
// overnight flight (Seattle → Lisbon lands the next morning) gives one night less at the hotel than
// the trip has days, so wherever nights show (the summary, the steps bar, the hotel step, the plan)
// they are the hotel's, with the reason said once where the dates are: "6 nights in Lisbon, you land
// Sat Oct 2". No other number for nights is shown once the flights are on screen.
//
// Nights per city the traveler asks for ("4 in Lisbon, 3 in Porto") are hotel nights. The search
// plans the change of city from the day you leave (the server's split, lib/validate.ts), so when the
// flight out lands a day later the first city gets fewer than asked. The page then says so plainly and
// offers the fix in one tap: leave that many days earlier, with 4 and 3 hotel nights (a new search,
// only on the traveler's own tap or typed yes). The days the flight out takes are kept on the brief
// as `dates.lead`, so the city nights read as hotel nights before and after that search.
//
// Plain code over the flights on screen: no call, no model. The keyword reader and the AI both fill
// the brief; this only decides how its nights are counted and shown.
// ============================================================================

import { localDate, addDays, nightsBetween, fmtDay, fmtDateRange } from './time.js';

/** Days between leaving and landing on the way out (0: the same day; 1: the next morning). */
export function landDays(flight) {
  const d = flight && Array.isArray(flight.directions) ? flight.directions[0] : null;
  if (!d || typeof d.dep !== 'string' || typeof d.arr !== 'string') return 0;
  const n = nightsBetween(localDate(d.dep), localDate(d.arr));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The day you land on the way out ("2027-10-02"), or null. */
export function landDate(flight) {
  const d = flight && Array.isArray(flight.directions) ? flight.directions[0] : null;
  return d && typeof d.arr === 'string' ? localDate(d.arr) : null;
}

/** "you land Sat Oct 2" */
export const landWords = (date) => `you land ${fmtDay(date)}`;

/** The days of travel before the first city's nights (the brief's `dates.lead`, set by the fix; else 0). */
export function briefLead(brief) {
  const l = brief && brief.dates ? brief.dates.lead : 0;
  return Number.isInteger(l) && l > 0 && l <= 3 ? l : 0;
}

/**
 * The nights a 2-city traveler asked for, per city, as hotel nights: the brief keeps the first city's
 * from the day you leave (the server's split), less the days the flight out takes once that is known.
 */
export function askedCityNights(brief) {
  const lead = briefLead(brief);
  return (brief.cities || []).map((c, i) => (Number.isInteger(c.nights) ? c.nights - (i === 0 ? lead : 0) : null));
}

/**
 * 1 city: the stay the chosen flight gives, and the dates chip that says it.
 * → { nights, check_in, check_out, land, late, chip } ; late: you land after the day you leave.
 */
export function oneCityNights(brief, flight, cityName) {
  const w = flight && flight.stay_window;
  const out = flight && flight.directions && flight.directions[0];
  const back = flight && flight.directions && flight.directions.length > 1 ? flight.directions[flight.directions.length - 1] : null;
  const checkIn = w ? w.check_in : landDate(flight) || brief.dates.start;
  const checkOut = w ? w.check_out : back && back.dep ? localDate(back.dep) : brief.dates.end;
  const nights = nightsBetween(checkIn, checkOut);
  const late = Boolean(out && out.dep) && checkIn > localDate(out.dep);
  const range = fmtDateRange(brief.dates.start, brief.dates.end);
  const chip = `${range} · ${nights} night${nights === 1 ? '' : 's'}${cityName ? ` in ${cityName}` : ''}${late ? `, ${landWords(checkIn)}` : ''}`;
  return { nights, check_in: checkIn, check_out: checkOut, land: checkIn, late, chip };
}

/**
 * 2 cities: each city's hotel nights for the flights on screen (windows from mix.js cityWindowFor), what
 * the traveler asked, and the one fix when the flight out cuts the first city short.
 * windows: [{ check_in, check_out }] per city; outFlight: the leg out.
 * → { cities: [{ nights, asked, check_in, check_out, short }], land, late, lateDays, chip, fix }
 *   fix: { days, start, words } or null (leave `days` earlier, on `start`, for the nights asked).
 */
export function twoCityNights(brief, windows, outFlight) {
  const asked = askedCityNights(brief);
  const cities = windows.map((w, i) => {
    const nights = nightsBetween(w.check_in, w.check_out);
    return { nights, asked: asked[i], check_in: w.check_in, check_out: w.check_out, short: Number.isInteger(asked[i]) ? Math.max(0, asked[i] - nights) : 0 };
  });
  const land = landDate(outFlight);
  const lateDays = land ? Math.max(0, nightsBetween(brief.dates.start, land)) : 0;
  const late = lateDays > 0;
  const range = fmtDateRange(brief.dates.start, brief.dates.end);
  const total = cities.reduce((t, c) => t + c.nights, 0);
  const chip = late ? `${range} · ${landWords(land)}` : `${range} · ${total} night${total === 1 ? '' : 's'}`;
  // The fix: only the first city, only when the days the flight out takes are what it lost (a hop or a
  // hotel window the search didn't have is another story, said by the step itself).
  const lost = cities[0] ? cities[0].short : 0;
  const fix = lost > 0 && lost <= lateDays && lost <= 3 && cities.slice(1).every((c) => !c.short)
    ? { days: lost, start: addDays(brief.dates.start, -lost), words: `Fly out ${fmtDay(addDays(brief.dates.start, -lost))} instead` }
    : null;
  return { cities, land, late, lateDays, chip, fix };
}

/** The city chip's words: "Lisbon · 3 nights, Feb 21 – 24" (hotel nights and dates once known). */
export function cityChipWords(name, nights, checkIn, checkOut) {
  return `${name} · ${Number.isInteger(nights) ? `${nights} night${nights === 1 ? '' : 's'}` : 'nights to choose'}${checkIn && checkOut ? `, ${fmtDateRange(checkIn, checkOut)}` : ''}`;
}

/**
 * The hotel step's window line: "Priced for Oct 2 – 8 · 6 nights: you land Sat Oct 2." (the reason is
 * said only when you land after the day you leave). priced: false → the step's own "not searched" line.
 */
export function stayWindowLine(checkIn, checkOut, late) {
  const n = nightsBetween(checkIn, checkOut);
  return `Priced for ${fmtDateRange(checkIn, checkOut)} · ${n} night${n === 1 ? '' : 's'}${late ? `: ${landWords(checkIn)}` : ''}.`;
}

/**
 * The fix's plain words for the first city's step, under its window line (which already says the day you land):
 * "You asked for 4 nights in Lisbon; this flight leaves it 3."
 */
export function shortWords(cityName, asked, got) {
  return `You asked for ${asked} night${asked === 1 ? '' : 's'} in ${cityName}; these flights leave ${got}.`;
}

/**
 * The brief for the fix: the same trip, leaving `days` earlier, with the first city's split counting those
 * days (so the hotel nights are the ones asked) and `dates.lead` saying so. Returns a plain copy; the caller
 * finishes it (finishBrief) as any other change.
 */
export function leaveEarlierBrief(brief, days) {
  const b = JSON.parse(JSON.stringify(brief));
  const start = addDays(b.dates.start, -days);
  b.cities = b.cities.map((c, i) => (i === 0 ? { ...c, nights: c.nights + days } : c));
  b.dates = { ...b.dates, start, nights: nightsBetween(start, b.dates.end), mark: 'set', lead: briefLead(brief) + days };
  return b;
}
