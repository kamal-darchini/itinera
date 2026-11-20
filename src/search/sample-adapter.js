// Sample search adapter (Phase 0).
//
// Plays the part a real provider adapter (Travelpayouts, Ignav, LiteAPI) will
// play in Phase 1: given a trip brief, return raw flight and stay offers in
// the shape normalize.js expects. Here the offers come from
// fixtures/sample-offers.json, which stores times relative to the trip
// ("day 1, 08:15") so the sample works for any dates the traveler picks.
//
// What this file does, and nothing more:
//   - put each segment on a real calendar date and attach the UTC offset of
//     its airport *on that date* (so daylight saving is handled);
//   - turn "seen 3 h ago" / "expires in 2 days" into timestamps;
//   - date stays for the win asked (landing date → return departure);
//   - build the links the source would give: the item's own page, or a
//     search pre-filled with route, dates, travelers and flight/property.
// It never decides whether an offer is good; that's the curation engine.

import { addDays } from '../curation/time.js';
import { briefWindow } from '../curation/normalize.js';
import { minutesFrom } from '../curation/prefs.js';

/** Minutes east of UTC for a zone at a UTC instant, e.g. Lisbon in October → 60. */
function offsetMinutesAt(utcMs, tz) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcMs))
    .find((p) => p.type === 'timeZoneName').value; // "GMT-07:00", or "GMT" for zero
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** UTC offset string ("-07:00") of a local time "YYYY-MM-DDTHH:MM" in a zone. */
export function offsetFor(local, tz) {
  const asUtc = Date.parse(local + ':00Z');
  // First guess, then correct once: enough for every real zone (DST jumps are ≤ 1 h).
  const first = offsetMinutesAt(asUtc, tz);
  const off = offsetMinutesAt(asUtc - first * 60000, tz);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function travelerParams(brief) {
  const kids = brief.travelers.children.length;
  return `adults=${brief.travelers.adults}` + (kids ? `&children=${kids}` : '');
}

/** Flight links: the source's item page, or its search pre-filled for this flight (R15). */
function flightLinks(fx, host, brief, out) {
  const from = out.segments[0].from;
  const to = out.segments[out.segments.length - 1].to;
  const numbers = out.segments.map((s) => s.flight_no.replace(' ', '')).join(',');
  const q = `from=${from}&to=${to}&depart=${brief.dates.start}&return=${brief.dates.end}&${travelerParams(brief)}&flights=${numbers}`;
  if (fx.link === 'item') return { item_url: `https://${host}/flight/${fx.id}?${q}`, search_url: `https://${host}/search?${q}` };
  if (fx.link === 'search') return { item_url: null, search_url: `https://${host}/search?${q}` };
  return { item_url: null, search_url: null };
}

function stayLinks(fx, host, brief, win) {
  const q = `checkin=${win.check_in}&checkout=${win.check_out}&${travelerParams(brief)}`;
  if (fx.link === 'item') return { item_url: `https://${host}/stay/${fx.id}?${q}`, search_url: `https://${host}/search?${q}&property=${fx.id}` };
  if (fx.link === 'search') return { item_url: null, search_url: `https://${host}/search?${q}&property=${fx.id}` };
  return { item_url: null, search_url: null };
}

function common(fx, kind, now) {
  return {
    id: fx.id,
    kind,
    source: fx.source,
    price_type: fx.price_type,
    retrieved_at: iso(now - fx.retrieved_min_ago * 60000),
    expires_at: fx.expires_in_min === undefined ? null : iso(now + fx.expires_in_min * 60000),
    currency: 'USD',
  };
}

/** One fixture flight → raw flight offer on the brief's dates. */
export function datedFlight(fx, brief, airports, sources, now, legBases = null) {
  // Day 0 per direction: the trip's start and end; a one-way leg passes its own date (Loop 7).
  const bases = legBases || [brief.dates.start, brief.dates.end];
  const directions = fx.directions.map((d, i) => ({
    layovers: d.layovers,
    segments: d.segments.map((s) => {
      const dep = `${addDays(bases[i], s.dep_day)}T${s.dep}`;
      const arr = `${addDays(bases[i], s.arr_day)}T${s.arr}`;
      return {
        carrier: s.carrier,
        airline: s.airline,
        flight_no: s.flight_no,
        from: s.from,
        to: s.to,
        dep,
        dep_tz: offsetFor(dep, airports[s.from].tz),
        arr,
        arr_tz: offsetFor(arr, airports[s.to].tz),
        dep_terminal: s.dep_terminal,
        arr_terminal: s.arr_terminal,
      };
    }),
  }));
  return {
    ...common(fx, 'flight', now),
    ...flightLinks(fx, sources[fx.source].host, brief, fx.directions[0]),
    carrier_type: fx.carrier_type,
    ticketing: fx.ticketing,
    fare: fx.fare,
    bags: fx.bags,
    directions,
  };
}

/** One fixture stay → raw stay offer for one stay win (check-in on the landing date). */
export function datedStay(fx, brief, sources, now, win) {
  const p = fx.price || {};
  const free = fx.cancellation && fx.cancellation.free;
  return {
    ...common(fx, 'stay', now),
    ...stayLinks(fx, sources[fx.source].host, brief, win),
    name: fx.name,
    type: fx.type,
    stars: fx.stars ?? null, // hotel class as the sample source lists it; null = not listed
    area: fx.area,
    lat: fx.lat,
    lng: fx.lng,
    // Loop 10: with an area the traveler named, measure to it (estimate from the map, like LiteAPI).
    to_anchor: brief.prefs && brief.prefs.area && Number.isFinite(brief.prefs.area.lat) && Number.isFinite(fx.lat) ? minutesFrom(fx.lat, fx.lng, brief.prefs.area) : fx.to_anchor,
    terrain_note: fx.terrain_note,
    airport_transfer_min: fx.airport_transfer_min,
    review: fx.review,
    room: fx.room,
    price: {
      nightly: p.nightly,
      taxes_per_night: p.taxes_per_night,
      fees_per_night: p.fees_per_night,
    },
    cancellation: {
      free: Boolean(free),
      deadline: free && fx.cancellation.free_until_days_before !== undefined
        ? addDays(win.check_in, -fx.cancellation.free_until_days_before)
        : null,
    },
    amenities: fx.amenities,
    check_in: fx.check_in,
    check_out: fx.check_out,
    // Decision #71: sample stays have no photo (the page draws a placeholder) and a sample description.
    photo: { main: null, thumb: null, credit: 'Sample placeholder', sample: true },
    description: fx.description || `${fx.name} is a sample ${String(fx.type || 'hotel').toLowerCase()} in ${fx.area}. With live data, this is the hotel's own description, from LiteAPI.`,
  };
}

/**
 * Loop 7 (multi-city, R49): the sample one-way flights for one leg
 * ({ from, to, date } with city keys), dated on the leg's day.
 */
export function searchSampleOneWay(brief, leg, offers, airports, now) {
  const list = (offers.one_way || {})[`${leg.from}>${leg.to}`] || [];
  return list.map((fx) => datedFlight(fx, brief, airports, offers.sources, now, [leg.date]));
}

/** Sample stays for one city and window: its round-trip route's stays, else `city_stays` (Loop 7). */
export function sampleCityStays(brief, city, win, offers, now) {
  const route = Object.entries(offers.routes).find(([k]) => k.endsWith(`>${city}`));
  const list = route ? route[1].stays : (offers.city_stays || {})[city] || [];
  return list.map((fx) => datedStay(fx, brief, offers.sources, now, win));
}

/**
 * Search the sample data for a brief.
 * Returns { route, flights, stays, searchStays } or { route: null } when Phase 0
 * has no sample for this origin and destination. `searchStays(win)` returns
 * the stays for one stay win (spec §4 Stay dates); the engine calls it once
 * per landing date. `stays` is the same for the trip dates.
 */
export function searchSample(brief, offers, airports, now) {
  const route = `${brief.origin.value}>${brief.destination.value}`;
  const data = offers.routes[route];
  if (!data) return { route: null, flights: [], stays: [], searchStays: () => [] };
  const searchStays = (win) => data.stays.map((fx) => datedStay(fx, brief, offers.sources, now, win));
  return {
    route,
    flights: data.flights.map((fx) => datedFlight(fx, brief, airports, offers.sources, now)),
    stays: searchStays(briefWindow(brief)),
    searchStays,
  };
}
