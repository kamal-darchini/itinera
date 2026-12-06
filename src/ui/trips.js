// Roadmap #10 "Your trips": the pure parts, kept out of app.js so they can be tested in Node.
//
// The list: the last 10 trips searched (or opened from a share link) in this browser, in
// localStorage (the prototype: sessionStorage, next to the sample runs its tab can reopen).
// Storage can be off, full or throw: every read and write is wrapped and the page works
// without it. Nothing here leaves the browser; a row only holds what the page already showed.
//
// The compare: two trips side by side, each summarised from its stored snapshot (the existing
// GET /api/runs/<id>/trip read, no search, no provider call). Rows that differ are marked like
// the #17 compare panel, and the difference in total comes first ("April is $412 less than March").

import { fmtMoney, fmtDateRange, fmtAge, nightsBetween } from '../curation/time.js';
import { pricesCheckedLine } from './share.js';
import { pwTripWords } from '../curation/price-watch.js';
import { cleanIdeas } from './discover.js';

export const TRIPS_KEY = 'itinera-trips';
export const TRIPS_MAX = 10;
export const TRIPS_COMPARE = 2;

const TP_RUN_RE = /^[0-9a-f-]{36}$/;
const TP_ID_RE = /^[A-Za-z0-9._:~+-]{1,120}$/;
const TP_TEXT_MAX = 160;
const TP_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const tpText = (x) => typeof x === 'string' && x.length > 0;
const tpShort = (x) => (tpText(x) ? x.slice(0, TP_TEXT_MAX) : null);
const tpFinite = (n) => Number.isFinite(n);
const tpIso = (x) => typeof x === 'string' && Number.isFinite(Date.parse(x));
const tpPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * Where the list lives: localStorage, or sessionStorage when the backend keeps its runs in
 * the tab (the prototype). null when the browser refuses it (reading it can throw).
 */
export function tripsStore(inTab = false) {
  try {
    if (inTab) return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** One stored row, checked field by field; null when it can't be a trip. */
export function cleanTrip(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.run_id !== 'string' || !TP_RUN_RE.test(raw.run_id)) return null;
  const t = { run_id: raw.run_id, title: tpShort(raw.title) || 'A trip' };
  if (tpIso(raw.checked_at)) t.checked_at = raw.checked_at;
  if (tpIso(raw.seen_at)) t.seen_at = raw.seen_at;
  if (tpFinite(raw.cheapest) && raw.cheapest >= 0) t.cheapest = Math.round(raw.cheapest);
  const c = raw.chosen;
  if (c && typeof c === 'object' && !Array.isArray(c) && typeof c.f === 'string' && typeof c.s === 'string' && TP_ID_RE.test(c.f) && TP_ID_RE.test(c.s)) {
    t.chosen = { f: c.f, s: c.s };
    if (tpText(c.flight)) t.chosen.flight = tpShort(c.flight);
    if (tpText(c.stay)) t.chosen.stay = tpShort(c.stay);
    if (tpFinite(c.total) && c.total >= 0) t.chosen.total = Math.round(c.total);
  }
  // Roadmap #23: after Check prices again, the move since the earlier check (whole dollars).
  if (raw.change && typeof raw.change === 'object' && tpFinite(raw.change.delta)) t.change = { delta: Math.round(raw.change.delta) };
  const sum = cleanSummary(raw.sum);
  if (sum) t.sum = sum;
  // Compare plans (#97): a trip with versions keeps one row: how many, the chosen one (its run opens), its label and total.
  const v = raw.versions;
  if (v && typeof v === 'object' && Number.isInteger(v.n) && v.n >= 2 && v.n <= 4 && typeof v.open === 'string' && TP_RUN_RE.test(v.open)) {
    t.versions = { n: v.n, open: v.open };
    if (tpText(v.label)) t.versions.label = v.label.slice(0, 40);
    if (tpFinite(v.total) && v.total >= 0) t.versions.total = Math.round(v.total);
  }
  // DISCOVER-1: where the trip flew from (the next discovery assumes it, and asks), and a discovery kept whole.
  if (typeof raw.from === 'string' && /^[a-z0-9_]{2,40}$/.test(raw.from)) t.from = raw.from;
  // Roadmap Now #2: where it went (the destination's key), for Home's "where to" chips.
  if (typeof raw.to === 'string' && /^[a-z0-9_]{2,40}$/.test(raw.to)) t.to = raw.to;
  const ideas = raw.ideas ? cleanIdeas(raw.ideas) : null;
  if (ideas && ideas.id === t.run_id) t.ideas = ideas;
  return t;
}

export const TP_SUM_MAX = 24;
const TP_SUM_TEXT = 120;
/**
 * AI-6c: the trip's summary line as the page last drew it ([{ t: text, s: 'set' | 'guess' }]), so reopening it from
 * this browser draws the line whole before the store answers (no line added under the first ones when it lands).
 * Only what the page already showed; null when it can't be one.
 */
export function cleanSummary(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out = [];
  for (const x of raw.slice(0, TP_SUM_MAX)) {
    if (!x || typeof x !== 'object' || !tpText(x.t) || !['set', 'guess'].includes(x.s)) return null;
    out.push({ t: x.t.slice(0, TP_SUM_TEXT), s: x.s });
  }
  return out;
}

/** The list, newest first, at most 10, one row per run. A corrupt or foreign value reads as []. Never throws. */
export function readTrips(storage) {
  if (!storage) return [];
  let raw;
  try { raw = JSON.parse(storage.getItem(TRIPS_KEY) || 'null'); } catch { return []; }
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.trips) ? raw.trips : [];
  const seen = new Set();
  const out = [];
  for (const r of list) {
    const t = cleanTrip(r);
    if (!t || seen.has(t.run_id)) continue;
    seen.add(t.run_id);
    out.push(t);
    if (out.length === TRIPS_MAX) break;
  }
  return out;
}

/** Keep `list` (cleaned, capped). → true when stored. Never throws. */
export function writeTrips(storage, list) {
  if (!storage) return false;
  const clean = [];
  const seen = new Set();
  for (const r of list || []) {
    const t = cleanTrip(r);
    if (!t || seen.has(t.run_id)) continue;
    seen.add(t.run_id);
    clean.push(t);
    if (clean.length === TRIPS_MAX) break;
  }
  try {
    if (clean.length) storage.setItem(TRIPS_KEY, JSON.stringify({ v: 1, trips: clean }));
    else if (typeof storage.removeItem === 'function') storage.removeItem(TRIPS_KEY);
    else storage.setItem(TRIPS_KEY, JSON.stringify({ v: 1, trips: [] }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Record a trip: it moves to the top (one row per run id, the oldest past 10 drops off).
 * A row already kept keeps its chosen pair unless the new one brings its own.
 * Roadmap #23: entry.replaces (the run Check prices again compared with) drops that run's
 * row, so a re-checked trip stays one row; its own link still opens it. → the new list.
 */
export function recordTrip(storage, entry) {
  const t = cleanTrip(entry);
  const list = readTrips(storage);
  if (!t) return list;
  const replaces = entry && typeof entry.replaces === 'string' && entry.replaces !== t.run_id ? entry.replaces : null;
  const old = list.find((x) => x.run_id === t.run_id);
  const merged = { ...(old || {}), ...t, chosen: t.chosen || (old && old.chosen) };
  if (!merged.chosen) delete merged.chosen;
  const next = [merged, ...list.filter((x) => x.run_id !== t.run_id && x.run_id !== replaces)].slice(0, TRIPS_MAX);
  writeTrips(storage, next);
  return next;
}

/** Update a kept row in place (the chosen pair after Plans); no row → nothing changes. → the list. */
export function updateTrip(storage, runId, patch) {
  const list = readTrips(storage);
  const i = list.findIndex((x) => x.run_id === runId);
  if (i < 0) return list;
  const row = cleanTrip({ ...list[i], ...patch });
  if (!row) return list;
  if (patch && patch.chosen === null) delete row.chosen;
  list[i] = row;
  writeTrips(storage, list);
  return list;
}

/** Remove one row. → the new list. */
export function removeTrip(storage, runId) {
  const next = readTrips(storage).filter((x) => x.run_id !== runId);
  writeTrips(storage, next);
  return next;
}

/** Clear the list (the trips themselves stay reopenable by their links). → []. */
export function clearTrips(storage) {
  writeTrips(storage, []);
  return [];
}

// ---- The row a trip is kept as ---------------------------------------------------------

const tpCity = (places, k) => (k && places && places.cities && places.cities[k] ? places.cities[k].name : k || null);

/** "2 adults" / "2 adults, 1 child" / null. */
export function travelersLine(b) {
  const t = b && b.travelers;
  if (!t || !tpFinite(t.adults) || t.adults <= 0) return null;
  const kids = Array.isArray(t.children) ? t.children.length : 0;
  return `${tpPlural(t.adults, 'adult')}${kids ? `, ${kids} ${kids === 1 ? 'child' : 'children'}` : ''}`;
}

/** "Seattle → Lisbon" (2 cities: "Seattle → Lisbon → Porto"), or ''. */
export function routeLine(b, places) {
  if (!b) return '';
  const o = tpCity(places, b.origin && b.origin.value);
  const ds = [b.destination && b.destination.value, ...(Array.isArray(b.extra_destinations) ? b.extra_destinations : [])].map((k) => tpCity(places, k)).filter(Boolean);
  return [o, ...ds].filter(Boolean).join(' → ');
}

/** "Seattle → Lisbon · Feb 24 – Mar 3 · 2 adults" from the brief; the parts it doesn't know are left out. */
export function tripTitle(b, places) {
  const d = b && b.dates;
  const dates = d && tpText(d.start) && tpText(d.end) ? fmtDateRange(d.start, d.end) : '';
  return [routeLine(b, places), dates, travelersLine(b)].filter(Boolean).join(' · ') || 'A trip';
}

const tpPlans = (result) => (result && Array.isArray(result.plans) ? result.plans : []);

/** The lowest plan total, or null. */
export function cheapestTotal(result) {
  const ts = tpPlans(result).map((p) => p.total).filter(tpFinite);
  return ts.length ? Math.min(...ts) : null;
}

/** The stays the snapshot has for a flight's stay window (the live object or the stored JSON). */
function tpStaysFor(result, f) {
  if (!result || !f) return [];
  if (typeof result.staysFor === 'function') { try { return result.staysFor(f) || []; } catch { return []; } }
  const k = f.stay_window && f.stay_window.key;
  return (k && result.stays_by_window && result.stays_by_window[k]) || [];
}

const tpFlights = (result) => [...((result && result.flights) || []), ...((result && result.upgrade_flights) || [])];

/**
 * The pair picked on Plans, found in the snapshot: { flight, stay, total } or null. Only a whole
 * pick counts (a flight and a hotel, 1 city); anything the snapshot doesn't have falls back.
 */
export function resolvePick(result, chosen) {
  if (!result || result.multi || !chosen || typeof chosen.f !== 'string' || typeof chosen.s !== 'string') return null;
  const flight = tpFlights(result).find((f) => f && f.id === chosen.f);
  if (!flight || !tpFinite(flight.total)) return null;
  const stay = tpStaysFor(result, flight).find((s) => s && s.id === chosen.s);
  if (!stay || !tpFinite(stay.total)) return null;
  return { flight, stay, total: flight.total + stay.total };
}

/**
 * The row to keep for a run: { run_id, title, checked_at, cheapest, chosen?, change?, replaces? }.
 * Roadmap #23: change = { delta, of_run } from Check prices again (delta in whole dollars, null when a part is gone).
 */
export function tripEntry({ runId, brief, result, checkedAt, chosen, places, now, change, summary }) {
  const e = { run_id: runId, title: tripTitle(brief, places), checked_at: checkedAt, seen_at: new Date(tpFinite(now) ? now : Date.now()).toISOString() };
  if (brief && brief.origin && typeof brief.origin.value === 'string') e.from = brief.origin.value;
  if (brief && brief.destination && typeof brief.destination.value === 'string') e.to = brief.destination.value;
  const sum = cleanSummary((summary || []).map((x) => ({ t: x && x.text, s: x && x.state })));
  if (sum) e.sum = sum;
  if (change && tpFinite(change.delta)) e.change = { delta: change.delta };
  if (change && typeof change.of_run === 'string' && TP_RUN_RE.test(change.of_run)) e.replaces = change.of_run;
  const c = cheapestTotal(result);
  if (c !== null) e.cheapest = c;
  const pick = resolvePick(result, chosen);
  if (pick) e.chosen = { f: chosen.f, s: chosen.s, flight: pick.flight.airline || null, stay: pick.stay.name || null, total: pick.total };
  return e;
}

/** "Prices checked 2 days ago" / "3 h ago" / "just now", or ''. */
export function checkedAgo(checkedAt, nowMs) {
  const t = Date.parse(checkedAt);
  if (!tpFinite(t)) return '';
  const min = (nowMs - t) / 60000;
  if (min < 1) return 'Prices checked just now';
  return `Prices checked ${fmtAge(min)} ago`;
}

/**
 * The quiet line under a row: "From $2,492 · Your pick: United, Casa Graça · Prices checked 2 days ago",
 * and after Check prices again "… · Prices checked just now, down $86 since the earlier check".
 */
export function tripMeta(t, nowMs) {
  const checked = checkedAgo(t.checked_at, nowMs);
  const moved = t.change ? pwTripWords(t.change.delta) : '';
  // Compare plans (#97): "3 versions · Sep 28 – Oct 5 chosen · $2,286 · Prices checked 2 h ago".
  if (t.ideas) return [tpPlural(t.ideas.cards.length, 'idea'), t.ideas.cards.map((c) => c.name).join(', ')].join(' · ');
  if (t.versions) return [`${t.versions.n} versions`, t.versions.label ? `${t.versions.label} chosen` : '', tpFinite(t.versions.total) ? fmtMoney(t.versions.total) : '', checked].filter(Boolean).join(' · ');
  return [
    tpFinite(t.cheapest) ? `From ${fmtMoney(t.cheapest)}` : '',
    t.chosen && (t.chosen.flight || t.chosen.stay) ? `Your pick: ${[t.chosen.flight, t.chosen.stay].filter(Boolean).join(', ')}` : '',
    checked && moved ? `${checked}, ${moved}` : checked,
  ].filter(Boolean).join(' · ');
}

// ---- The compare -----------------------------------------------------------------------

/**
 * One trip's facts from its stored run ({ id, checked_at, brief, result }), and the chosen pair
 * kept with its row. Every number is the snapshot's own. → the summary the table is built from.
 */
export function tripSummary(run, chosen, places) {
  const b = (run && run.brief) || {};
  const r = (run && run.result) || {};
  const plans = tpPlans(r);
  const lead = plans.find((p) => tpFinite(p.total)) || null;
  const pick = resolvePick(r, chosen);
  const flightsOf = (p) => (p ? (Array.isArray(p.flights) ? p.flights : [p.flight]).filter(Boolean) : []);
  const staysOf = (p) => (p ? (Array.isArray(p.stays) ? p.stays : [p.stay]).filter(Boolean) : []);
  // Cheapest flight: the lowest priced flight of a 1-city trip; a 2-city trip's flights come as a set.
  let cheapFlight = null;
  if (!r.multi) {
    const fs = tpFlights(r).filter((f) => f && tpFinite(f.total));
    if (fs.length) { const f = fs.reduce((a, x) => (x.total < a.total ? x : a)); cheapFlight = { name: f.airline || 'Flight', total: f.total }; }
  } else if (lead) {
    const fs = flightsOf(lead);
    if (fs.length && fs.every((f) => tpFinite(f.total))) cheapFlight = { name: tpPlural(fs.length, 'flight'), total: fs.reduce((t, f) => t + f.total, 0) };
  }
  const stays = pick ? [pick.stay] : staysOf(lead);
  const nights = stays.reduce((t, s) => t + (tpFinite(s.nights) ? s.nights : 0), 0)
    || (b.dates && tpFinite(b.dates.nights) ? b.dates.nights : b.dates && tpText(b.dates.start) && tpText(b.dates.end) ? nightsBetween(b.dates.start, b.dates.end) : null);
  const d = b.dates || {};
  return {
    run_id: run && run.id,
    route: routeLine(b, places),
    dest: tpCity(places, b.destination && b.destination.value) || '',
    start: tpText(d.start) ? d.start : null,
    dates: tpText(d.start) && tpText(d.end) ? fmtDateRange(d.start, d.end) : null,
    nights: tpFinite(nights) && nights > 0 ? nights : null,
    travelers: travelersLine(b),
    cheapest_flight: cheapFlight,
    hotel: stays.length ? stays.map((s) => s.name).filter(Boolean).join(' + ') : null,
    hotel_kind: pick ? 'pick' : 'suggested',
    total: pick ? pick.total : lead ? lead.total : null,
    total_kind: pick ? 'pick' : 'suggested',
    checked_at: run && tpIso(run.checked_at) ? run.checked_at : null,
  };
}

/** Names that tell two trips apart: the month ("March" / "April"), else the city, else the dates, else Trip 1 / 2. */
export function tripNames(a, b) {
  const month = (s) => (s.start ? TP_MONTHS[Number(s.start.slice(5, 7)) - 1] : null);
  const year = (s) => (s.start ? s.start.slice(0, 4) : null);
  const tries = [
    (s) => month(s),
    (s) => (month(s) && year(s) ? `${month(s)} ${year(s)}` : null),
    (s) => s.dest || null,
    (s) => (s.dest && month(s) ? `${s.dest} in ${month(s)}` : null),
    (s) => s.dates,
  ];
  for (const f of tries) {
    const x = f(a);
    const y = f(b);
    if (x && y && x !== y) return [x, y];
  }
  return ['Trip 1', 'Trip 2'];
}

const tpRow = (label, values) => ({ label, values, differs: values[0] !== values[1] });

/**
 * Two trips side by side. a, b: tripSummary()s. The cheaper total comes first (like #17).
 * → { cols: [{ run_id, name }], rows: [{ label, values, differs }], diff, total_delta }.
 */
export function compareTrips(s1, s2, nowMs) {
  const p = (s) => (tpFinite(s.total) ? s.total : Infinity);
  const [a, b] = p(s2) < p(s1) ? [s2, s1] : [s1, s2];
  const names = tripNames(a, b);
  const money = (n) => (tpFinite(n) ? fmtMoney(n) : 'Not priced');
  const kind = (s) => (s.total_kind === 'pick' ? 'your pick' : 'lowest-price plan');
  const checked = (s) => {
    if (!s.checked_at) return 'Not known';
    const line = pricesCheckedLine(s.checked_at, nowMs).replace(/^Prices checked /, '').replace(/, may have changed\.$/, '');
    const ago = checkedAgo(s.checked_at, nowMs).replace(/^Prices checked /, '');
    return `${line} (${ago})`;
  };
  const rows = [
    tpRow('Total', [a, b].map((s) => (tpFinite(s.total) ? `${money(s.total)}, ${kind(s)}` : 'Not priced'))),
    tpRow('Route', [a.route || 'Not known', b.route || 'Not known']),
    tpRow('Dates', [a.dates || 'Not known', b.dates || 'Not known']),
    tpRow('Nights', [a, b].map((s) => (s.nights ? tpPlural(s.nights, 'night') : 'Not known'))),
    tpRow('Travelers', [a.travelers || 'Not known', b.travelers || 'Not known']),
    tpRow('Cheapest flight', [a, b].map((s) => (s.cheapest_flight ? `${s.cheapest_flight.name}, ${money(s.cheapest_flight.total)}` : 'None found'))),
    tpRow('Hotel', [a, b].map((s) => (s.hotel ? `${s.hotel} (${s.hotel_kind === 'pick' ? 'your pick' : 'lowest-price plan'})` : 'None found'))),
    tpRow('Prices checked', [checked(a), checked(b)]),
  ];
  const dt = tpFinite(a.total) && tpFinite(b.total) ? b.total - a.total : null;
  const dn = a.nights && b.nights ? b.nights - a.nights : 0;
  let diff;
  if (dt === null) diff = 'One of these trips has no priced plan to compare';
  else if (dt === 0) diff = `${names[0]} and ${names[1]} cost the same`;
  else diff = `${names[0]} is ${fmtMoney(dt)} less than ${names[1]}`;
  if (dn && dt !== null) diff += `, with ${tpPlural(Math.abs(dn), 'night')} ${dn > 0 ? 'fewer' : 'more'}`;
  return { cols: [{ run_id: a.run_id, name: names[0] }, { run_id: b.run_id, name: names[1] }], rows, diff, total_delta: dt };
}
