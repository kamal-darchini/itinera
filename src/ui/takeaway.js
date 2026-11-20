// Take it with you (roadmap #5): a calendar file and a plain-text summary of
// one plan, made in the browser from the plan on the page. No server call.
//
//   planIcs(plan, brief, data, opts)          → an RFC 5545 calendar (string, CRLF lines)
//   planSummaryText(plan, brief, data, opts)  → "Send to my partner" text
//   downloadIcs / sendSummary                 → the browser side (env injected for tests)
//
// Flights: one timed event per segment. Our times are local clock + UTC offset
// (dep_tz / arr_tz), so each event is written in UTC ("…Z"): exact in every
// calendar, shown in the viewer's own zone, and valid without VTIMEZONE blocks.
// The local times and offsets are written out in the description too.
// Hotel check-in and check-out: all-day events on their dates (the hotel's
// clock time, when the source lists it, is in the title), so they never move
// with the viewer's time zone.
// The summary never shows offer ids or sources' internal codes; the only id
// is the run id inside the share link, which is the link itself.

import { known, toUtcMs, fmtDay, fmtTime, fmtMoney, fmtDateRange, addDays } from '../curation/time.js';
import { pricesCheckedLine, copyText } from './share.js';

// ---- Shared helpers -------------------------------------------------------------

const takeawayCity = (places, key) => (places && places.cities && places.cities[key] ? places.cities[key].name : key);
const takeawayAirportCity = (airports, code) => (airports && airports[code] && airports[code].city) || code;

/** "UA 1288", or "" for a cached fare whose flight number we don't know ("UA ?"). */
function takeawayFlightNo(seg) {
  const n = known(seg.flight_no) ? String(seg.flight_no) : '';
  return /\?$/.test(n) ? '' : n;
}

/** "2 adults, 1 child (age 9)". */
export function takeawayParty(brief) {
  const t = (brief && brief.travelers) || { adults: 1, children: [] };
  const kids = t.children || [];
  const a = `${t.adults} adult${t.adults === 1 ? '' : 's'}`;
  if (!kids.length) return a;
  return `${a}, ${kids.length} ${kids.length === 1 ? 'child' : 'children'} (age${kids.length === 1 ? '' : 's'} ${kids.join(', ')})`;
}

/**
 * The plan as a trip: flight legs (each with its segments) and stays (each with
 * its city), in order. 1-city: out and back; 2-city: the plan's legs and its two stays.
 */
export function takeawayParts(plan, brief, places) {
  if (plan.multi || Array.isArray(plan.flights)) {
    const cities = (brief.cities || []).map((c) => takeawayCity(places, c.value));
    const flights = (plan.flights || []).flatMap((f) => f.directions.map((d) => ({ dir: d })));
    const stays = (plan.stays || []).map((s, i) => ({ stay: s, city: cities[i] || '' }));
    const between = brief.between && brief.between[0] && brief.between[0].mode !== 'flight' && stays[1]
      ? { from: cities[0], to: cities[1], date: stays[1].stay.check_in_date, mode: brief.between[0].mode } : null;
    return { cities, flights, stays, between, multi: true };
  }
  const city = takeawayCity(places, brief.destination && brief.destination.value);
  return { cities: [city], flights: plan.flight.directions.map((d) => ({ dir: d })), stays: [{ stay: plan.stay, city }], between: null, multi: false };
}

/** The trip's first and last day, from the flights (else the brief). */
function takeawaySpan(parts, brief) {
  const deps = parts.flights.map((f) => f.dir.segments[0].dep.slice(0, 10)).sort();
  const arrs = parts.flights.map((f) => f.dir.segments[f.dir.segments.length - 1].arr.slice(0, 10)).sort();
  return { start: deps[0] || brief.dates.start, end: arrs[arrs.length - 1] || brief.dates.end };
}

const takeawayTitle = (parts) => `Trip to ${parts.cities.filter(Boolean).join(' and ')}`;

// ---- Calendar (.ics, RFC 5545) ----------------------------------------------------

/** TEXT value escaping (RFC 5545 §3.3.11): backslash, semicolon, comma, newline. */
export function icsEscape(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 octets (§3.1): CRLF + one space, never inside a UTF-8 character. */
export function icsFold(line) {
  const enc = (c) => { const n = c.codePointAt(0); return n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4; };
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc(ch);
    const max = out.length ? 74 : 75; // a continuation line starts with the space
    if (bytes + b > max) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** ms → "20271004T140500Z". */
export function icsUtc(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

const icsDate = (date) => date.replace(/-/g, '');

/** A short stable hash for UIDs (same plan → same UIDs, so a re-import updates instead of duplicating). */
function icsHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** "UTC−07:00" style, from "-07:00". */
const takeawayOffset = (tz) => `UTC${String(tz).replace('-', '−')}`;

/**
 * The plan as a calendar. opts: { now (ms, for DTSTAMP), url (the share link), airports }.
 * Lines end in CRLF; long lines are folded.
 */
export function planIcs(plan, brief, data, opts = {}) {
  const airports = data.airports || {};
  const parts = takeawayParts(plan, brief, data.places);
  const stamp = icsUtc(Number.isFinite(opts.now) ? opts.now : Date.now());
  const url = opts.url || '';
  const events = [];

  for (const { dir } of parts.flights) {
    for (const s of dir.segments) {
      const no = takeawayFlightNo(s);
      const fromCity = takeawayAirportCity(airports, s.from);
      const toCity = takeawayAirportCity(airports, s.to);
      const desc = [
        `${no ? `${no}${known(s.airline) && s.airline !== s.carrier ? ` (${s.airline})` : ''}` : (known(s.airline) ? s.airline : 'Flight')}`,
        `Departs ${fromCity} (${s.from}) ${fmtDay(s.dep.slice(0, 10))}, ${fmtTime(s.dep)} local time (${takeawayOffset(s.dep_tz)})`,
        `Lands ${toCity} (${s.to}) ${fmtDay(s.arr.slice(0, 10))}, ${fmtTime(s.arr)} local time (${takeawayOffset(s.arr_tz)})`,
        dir.connections_known === false ? 'Connecting flights not confirmed: check with the airline.' : 'Check times with the airline before you go.',
        url,
      ].filter(Boolean).join('\n');
      events.push({
        key: `f|${no}|${s.from}|${s.dep}`,
        lines: [
          `DTSTART:${icsUtc(toUtcMs(s.dep, s.dep_tz))}`,
          `DTEND:${icsUtc(toUtcMs(s.arr, s.arr_tz))}`,
          `SUMMARY:${icsEscape(`Flight${no ? ` ${no}` : ''}: ${fromCity} → ${toCity}`)}`,
          `LOCATION:${icsEscape(`${fromCity} (${s.from})`)}`,
          `DESCRIPTION:${icsEscape(desc)}`,
        ],
      });
    }
  }
  if (parts.between) {
    const p = parts.between;
    events.push({
      key: `b|${p.date}`,
      lines: [
        `DTSTART;VALUE=DATE:${icsDate(p.date)}`,
        `DTEND;VALUE=DATE:${icsDate(addDays(p.date, 1))}`,
        `SUMMARY:${icsEscape(`${p.from} to ${p.to} (${p.mode === 'self' ? 'on your own' : 'train or bus'}, not booked)`)}`,
        `DESCRIPTION:${icsEscape(['This plan has no transport this day.', url].filter(Boolean).join('\n'))}`,
      ],
    });
  }
  for (const { stay, city } of parts.stays) {
    const where = known(stay.address) ? stay.address : known(stay.area) ? stay.area : city;
    const nights = `${stay.nights} night${stay.nights === 1 ? '' : 's'}, ${fmtDateRange(stay.check_in_date, stay.check_out_date)}`;
    const day = (date, what, clock) => ({
      key: `s|${what}|${stay.name}|${date}`,
      lines: [
        `DTSTART;VALUE=DATE:${icsDate(date)}`,
        `DTEND;VALUE=DATE:${icsDate(addDays(date, 1))}`,
        `SUMMARY:${icsEscape(`${what}: ${stay.name}${known(clock) ? ` (${what === 'Check in' ? 'from' : 'by'} ${fmtTime(String(clock).slice(0, 5))})` : ''}`)}`,
        `LOCATION:${icsEscape([where, city].filter((x, i, a) => x && a.indexOf(x) === i).join(', '))}`,
        `DESCRIPTION:${icsEscape([`${stay.name}, ${city}`, nights, url].filter(Boolean).join('\n'))}`,
        'TRANSP:TRANSPARENT',
      ],
    });
    events.push(day(stay.check_in_date, 'Check in', stay.check_in));
    events.push(day(stay.check_out_date, 'Check out', stay.check_out));
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Itinera//Trip plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(takeawayTitle(parts))}`,
  ];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${icsHash(`${plan.key}|${e.key}`)}-${icsHash(e.key)}@itinera`, `DTSTAMP:${stamp}`, ...e.lines);
    if (url) lines.push(`URL:${url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

/** "itinera-lisbon-2027-10-04.ics". */
export function icsFileName(plan, brief, places) {
  const parts = takeawayParts(plan, brief, places);
  const slug = parts.cities.filter(Boolean).join('-').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `itinera-${slug || 'trip'}-${takeawaySpan(parts, brief).start}.ics`;
}

// ---- "Send to my partner" ----------------------------------------------------------

/** One flight segment: "Mon Oct 4  UA 1288  Seattle (SEA) 7:05 am → Newark (EWR) 3:30 pm". */
function takeawaySegLine(s, airports) {
  const no = takeawayFlightNo(s);
  const nextDay = s.arr.slice(0, 10) !== s.dep.slice(0, 10) ? ` (${fmtDay(s.arr.slice(0, 10))})` : '';
  return `${fmtDay(s.dep.slice(0, 10))}: ${no || (known(s.airline) ? s.airline : 'Flight')} ${takeawayAirportCity(airports, s.from)} (${s.from}) ${fmtTime(s.dep)} → ${takeawayAirportCity(airports, s.to)} (${s.to}) ${fmtTime(s.arr)}${nextDay}`;
}

/**
 * Plain text, local times as the page shows them. opts: { url, checkedAt (ISO),
 * now (ms), timeZone (tests) }. No offer ids, no sources' codes.
 */
export function planSummaryText(plan, brief, data, opts = {}) {
  const airports = data.airports || {};
  const parts = takeawayParts(plan, brief, data.places);
  const span = takeawaySpan(parts, brief);
  const out = [];
  const year = span.end.slice(0, 4);
  out.push(`${takeawayTitle(parts)}: ${fmtDay(span.start)} – ${fmtDay(span.end)}, ${year} · ${takeawayParty(brief)}`);
  out.push('');
  out.push('Flights (local times)');
  for (const { dir } of parts.flights) {
    for (const s of dir.segments) out.push(`  ${takeawaySegLine(s, airports)}`);
    if (dir.connections_known === false) out.push('  (connecting flights not confirmed yet)');
  }
  if (parts.between) out.push(`  ${fmtDay(parts.between.date)}: ${parts.between.from} to ${parts.between.to} ${parts.between.mode === 'self' ? 'on your own' : 'by train or bus'} (not in this plan)`);
  out.push('');
  out.push(parts.stays.length > 1 ? 'Hotels' : 'Hotel');
  for (const { stay, city } of parts.stays) {
    const where = known(stay.address) ? stay.address : known(stay.area) ? stay.area : null;
    out.push(`  ${parts.multi ? `${city}: ` : ''}${stay.name}${where ? `, ${where}` : ''}`);
    out.push(`  ${fmtDateRange(stay.check_in_date, stay.check_out_date)} (${stay.nights} night${stay.nights === 1 ? '' : 's'})${stay.cancellation && stay.cancellation.free ? ' · free cancellation' : ' · non-refundable'}`);
  }
  out.push('');
  const n = ((brief.travelers && brief.travelers.adults) || 1) + ((brief.travelers && brief.travelers.children) || []).length;
  out.push(`Total ${fmtMoney(plan.total)} for ${n} traveler${n === 1 ? '' : 's'}, flights and ${parts.stays.length > 1 ? 'hotels' : 'hotel'}. Not booked yet.`);
  const checked = opts.checkedAt ? pricesCheckedLine(opts.checkedAt, Number.isFinite(opts.now) ? opts.now : Date.now(), opts.timeZone ? { timeZone: opts.timeZone } : {}) : '';
  if (checked) out.push(checked);
  if (opts.url) { out.push(''); out.push(opts.url); }
  return out.join('\n');
}

// ---- Browser side --------------------------------------------------------------------

/**
 * Save the .ics: a Blob link with `download` (phones open it in Calendar).
 * env = { document, URL, Blob } (the browser's by default). Returns true or false; never throws.
 */
export function downloadIcs(text, name, env = {}) {
  try {
    const doc = env.document || document;
    const U = env.URL || URL;
    const B = env.Blob || Blob;
    const href = U.createObjectURL(new B([text], { type: 'text/calendar;charset=utf-8' }));
    const a = doc.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noopener';
    doc.body.appendChild(a);
    a.click();
    doc.body.removeChild(a);
    setTimeout(() => U.revokeObjectURL(href), 1000);
    return true;
  } catch {
    return false;
  }
}

/**
 * "Send to my partner": the phone's share sheet when there is one, else copy.
 * env = { navigator, clipboard, document }. Resolves 'shared' | 'copied' | 'cancelled' | 'failed'.
 */
export async function sendSummary(text, title, env = {}) {
  const nav = 'navigator' in env ? env.navigator : (typeof navigator !== 'undefined' ? navigator : null);
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title, text });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled'; // the traveler closed the sheet
      /* any other error: fall back to copying */
    }
  }
  const ok = await copyText(text, { ...('clipboard' in env ? { clipboard: env.clipboard } : {}), ...('document' in env ? { document: env.document } : {}) });
  return ok ? 'copied' : 'failed';
}

/** What the quiet status next to the button says. */
export function sendFeedback(outcome) {
  return { shared: 'Sent.', copied: 'Copied. Paste it in a message.', cancelled: '', failed: "Couldn't copy. Select the text and copy it." }[outcome] || '';
}
