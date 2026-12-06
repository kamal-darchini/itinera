// Journey table (spec R10, design §5.3): a day-by-day view built only from
// the plan's data. It never adds facts the traveler didn't give.

import { nearAreaText, inSpread } from './style.js';
import { known, fmtDay, fmtTime, fmtDuration, addDays, localDate, fmtDateRange } from './time.js';

/** Subtract minutes from a local "YYYY-MM-DDTHH:MM" time (may cross midnight). */
export function minusMinutes(local, minutes) {
  const t = Date.parse(local + ':00Z') - minutes * 60000;
  return new Date(t).toISOString().slice(0, 16);
}

/** Is the trip international (origin and destination in different countries)? */
export function isInternational(plan, airports) {
  const out = plan.flight.directions[0];
  const a = airports[out.from];
  const b = airports[out.to];
  return Boolean(a && b && a.country !== b.country);
}

/**
 * Leave-home time = first departure − airport buffer (2 h domestic, 3 h
 * international) − ground time to the airport (R10, AC25).
 */
export function leaveHomeTime(depLocal, international, groundMin, config) {
  const buffer = international ? config.journey.airport_buffer_international_min : config.journey.airport_buffer_domestic_min;
  return minusMinutes(depLocal, buffer + groundMin);
}

function cityOf(code, airports) {
  return airports[code] ? airports[code].city : code;
}

/** Rows: { day, time, text, free } */
export function journeyRows(plan, brief, config, airports) {
  const rows = [];
  const intl = isInternational(plan, airports);
  const ground = brief.ground_time_min || config.journey.default_ground_time_to_airport_min;
  const bufferH = (intl ? config.journey.airport_buffer_international_min : config.journey.airport_buffer_domestic_min) / 60;
  const [out, back] = plan.flight.directions;
  const stay = plan.stay;
  const anchor = brief.anchor.value;

  const leave = leaveHomeTime(out.dep, intl, ground, config);
  rows.push({
    day: fmtDay(localDate(leave)),
    time: fmtTime(leave),
    icon: 'leave',
    text: `Leave home. ${ground} min to ${out.from}, ${bufferH} h before ${intl ? 'an international' : 'a domestic'} flight.`,
  });

  out.segments.forEach((s, i) => {
    const text = i === 0
      ? `${s.flight_no} ${s.from} → ${s.to}, lands ${fmtTime(s.arr)}.`
      : `${s.flight_no} ${s.from} → ${s.to}, after ${fmtDuration(out.layovers[i - 1].minutes)} to connect.`;
    rows.push({ day: fmtDay(localDate(s.dep)), time: fmtTime(s.dep), icon: i === 0 ? 'depart' : 'connect', text });
  });

  // Our transfer estimate when the source gives one; otherwise say we don't know, and don't assume a taxi (rev 00023 review).
  const toStay = known(stay.airport_transfer_min)
    ? `Taxi to ${stay.name}, about ${stay.airport_transfer_min} min (estimate).`
    : `Taxi or train to ${stay.name} (time not known).`;
  // The stay starts the day the flight lands (spec §4 Stay dates), so the
  // landing row is where the itinerary states the nights (AC32).
  const nights = `${stay.nights} night${stay.nights === 1 ? '' : 's'}`;
  // Design spec §8: "Check-in from <time> · <n> nights."
  const checkIn = known(stay.check_in) ? ` Check-in from ${fmtTime(stay.check_in)} · ${nights}.` : ` ${nights[0].toUpperCase()}${nights.slice(1)}.`;
  rows.push({
    day: fmtDay(localDate(out.arr)),
    time: fmtTime(out.arr),
    icon: 'arrive',
    text: `Land in ${cityOf(out.to, airports)}. ${toStay}${checkIn}`,
  });

  if (back) {
    const firstFree = addDays(localDate(out.arr), 1);
    const lastFree = addDays(localDate(back.dep), -1);
    if (firstFree <= lastFree) {
      // R33: the minutes are our estimate ("about"); one free day is "Free day" (L4-D7, L4-D11).
      // R61: with Walkable on, the walk (and, if let in by transit, both).
      const near = nearAreaText(stay); // RESORT-1
      const how = inSpread(stay) ? near : stay.walk_shown
        ? `about ${stay.walk_min} min walk${stay.not_walkable && known(stay.transit_min) ? `, about ${stay.transit_min} min by transit` : ''}`
        : stay.anchor_mode === 'walk' ? `about ${stay.minutes_to_anchor} min walk` : `about ${stay.minutes_to_anchor} min by transit`;
      const terrain = known(stay.terrain_note) && !/estimate/i.test(stay.terrain_note) ? `, ${stay.terrain_note.toLowerCase()}` : '';
      const oneDay = firstFree === lastFree;
      rows.push({
        day: oneDay ? fmtDay(firstFree) : fmtDateRange(firstFree, lastFree),
        time: '—',
        text: inSpread(stay) ? `Free ${oneDay ? 'day' : 'days'}${near ? `, your stay ${near}` : ''}.` : `Free ${oneDay ? 'day' : 'days'} near ${anchor}, ${how}${terrain}.`,
        free: true,
        icon: 'free',
      });
    }
    const transferMin = known(stay.airport_transfer_min) ? stay.airport_transfer_min : 0;
    const leaveStay = minusMinutes(back.dep, (intl ? config.journey.airport_buffer_international_min : config.journey.airport_buffer_domestic_min) + transferMin);
    rows.push({ day: fmtDay(localDate(leaveStay)), time: fmtTime(leaveStay), icon: 'leave', text: 'Check out and leave for the airport.' });

    const nos = back.segments.map((s) => s.flight_no).join(' · ');
    const path = [back.segments[0].from, ...back.segments.map((s) => s.to)].join(' → ');
    const landDay = localDate(back.arr) !== localDate(back.dep) ? ` on ${fmtDay(localDate(back.arr))}` : '';
    rows.push({ day: fmtDay(localDate(back.dep)), time: fmtTime(back.dep), icon: 'depart', text: `${nos} ${path}, lands ${fmtTime(back.arr)}${landDay}.` });
  }
  return rows;
}
