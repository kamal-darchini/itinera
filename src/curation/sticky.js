// ============================================================================
// SAME PICKS ON A REPEAT SEARCH (Kamal: "porto hotels in Recommended list changed. is
// there a way to ensure the hotels are consistent?").
//
//   stickyParts(result, brief)               → each part's pools as the Plans page reads them
//   picksRecord(result, brief, config)       → the small record a run keeps (Recommended per part)
//   applySticky(result, brief, config, rec)  → result.sticky: the last search's picks, whether
//                                              they held, and the flights that didn't come back
//
// Decision #86: the record also keeps each offered flight's Ignav id (and the flight choices'),
// so the next search can re-check a missing one by id (lib/flight-recheck.ts), and a Google
// Flights search link for the "didn't come back" line ("Check on United ↗").
//
// A part is the trip's flight ('trip') or a leg ('out' / 'between' / 'home'), and a city's
// hotels ('0' / '1'; one city: '0'). Recommended is chosen by rank.js with `prior`: the last
// search's Recommended keeps its slot while it is still offered and stPasses every check,
// unless a new option is clearly better (RANK_DEFAULTS.sticky_margin). Best value, Top rated,
// Closest and Lowest price stay facts of this search and are never carried forward.
// Plain code over offers already found: no call, no model. Same input → same answer.
// ============================================================================

import { flightPicks, hotelPicks, onePerHotel, rankOptsFor, flightKey, hotelKey } from './rank.js';
import { offerAirline } from './present.js';
import { fmtTime, localDate } from './time.js';

export const STICKY_VERSION = 1;
/** Flights per part a record remembers for "didn't come back" (Recommended + the plans' flights). */
const ST_KEPT_MAX = 4;
/** Decision #86: the flight choices per part a record remembers too, only to re-check them by id. */
const ST_CHOICES_MAX = 3;

const stPasses = (o) => o && Number.isFinite(o.total) && !(o.failures || []).length;
const stBaseCabin = (brief) => (brief && brief.cabin && brief.cabin.value) || 'economy';

/**
 * The stay window a chain's city needs (as mix.js cityWindowFor). The plan's own stay says it best: it was
 * priced for exactly that window, whatever the shape (stay-only, their own place on a stop, 3+ stops).
 * Without it, the 2-city reading from the flights (each leg present).
 */
function stCityWindow(i, flights, result, sel) {
  if (sel && sel.check_in_date && sel.check_out_date) return { check_in: sel.check_in_date, check_out: sel.check_out_date };
  const land = (f) => localDate(f.directions[f.directions.length - 1].arr);
  const between = flights.length === 3;
  const c = result.cities[i];
  const out = (c.windows || [])[0];
  if (i === 0) return { check_in: land(flights[0]), check_out: out ? out.check_out : null };
  return { check_in: between ? land(flights[1]) : (out ? out.check_in : null), check_out: out ? out.check_out : null };
}

/**
 * The pools the Plans page picks from, for the preselected pair (plans[0]); [] with no plan.
 * [{ kind: 'flight', part, pool }, { kind: 'hotel', part, pool }]. `result` is the serialized one.
 */
export function stickyParts(result, brief) {
  const plans = (result && result.plans) || [];
  if (!plans.length) return [];
  const base = plans[0];
  if (!result.multi) {
    const cab = stBaseCabin(brief);
    const flights = (result.flights || []).filter((f) => !f.cabin || f.cabin === cab);
    const w = base.flight && base.flight.stay_window;
    const win = (w && result.stays_by_window && result.stays_by_window[w.key]) || [];
    return [
      { kind: 'flight', part: 'trip', pool: flights, planIds: plans.map((p) => p.flight && p.flight.id), choices: result.flight_choices || [] },
      { kind: 'hotel', part: '0', pool: onePerHotel(win, win.find((s) => s.id === base.stay.id) || null) },
    ];
  }
  const out = (result.legs || []).map((l, i) => ({ kind: 'flight', part: l.key, pool: l.flights || [], planIds: plans.map((p) => p.flights[i] && p.flights[i].id), choices: l.flight_choices || [] }));
  (result.cities || []).forEach((c, i) => {
    const sel = (base.stays || [])[i];
    if (!sel) return;
    const w = stCityWindow(i, base.flights || [], result, sel);
    const win = (c.stays || []).filter((s) => s.check_in_date === w.check_in && (!w.check_out || s.check_out_date === w.check_out));
    out.push({ kind: 'hotel', part: String(i), pool: onePerHotel(win, win.find((s) => s.id === sel.id) || null) });
  });
  return out;
}

/** "United 12:35 pm (1 stop via EWR)"; a round trip names the outbound. Facts of the offer only. */
export function flightLine(f) {
  const d = f.directions[0];
  const air = offerAirline(f);
  const via = (d.layovers || []).map((l) => l && l.airport).filter(Boolean);
  const stops = d.stops === 0 ? 'nonstop' : `${d.stops} stop${d.stops === 1 ? '' : 's'}${via.length ? ` via ${via.join(', ')}` : ''}`;
  return `${air.charAt(0).toUpperCase()}${air.slice(1)} ${fmtTime(d.dep)}${f.directions.length > 1 ? ' out' : ''} (${stops})`;
}

/** Decision #86: the Ignav id of an offer (its own id, or the one in its on-click link after a live check), else null. */
export function ignavIdOf(f) {
  let v = f && typeof f.id === 'string' && f.id.startsWith('ig-') ? f.id.slice(3) : null;
  const m = !v && f && typeof f.item_url === 'string' ? /^\/api\/go\/ignav\/([^/?#]+)(?:\?[^#]*)?$/.exec(f.item_url) : null;
  if (m) { try { v = decodeURIComponent(m[1]); } catch { v = null; } }
  return v && /^[A-Za-z0-9_-]{1,100}$/.test(v) ? v : null;
}

/** "United"; '' when the flight mixes airlines. */
const stAirName = (f) => {
  const a = offerAirline(f);
  return a === 'mixed airlines' ? '' : `${a.charAt(0).toUpperCase()}${a.slice(1)}`;
};
const stHttps = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

/**
 * Decision #86: a plain Google Flights search for this flight's route, day(s) and airline (no API,
 * no call): https://www.google.com/travel/flights?q=Flights%20from%20OPO%20to%20SEA%20on%202027-02-27%20on%20United.
 * null when the flight doesn't say where or when it flies.
 */
export function flightSearchLink(f) {
  const d = (f && f.directions) || [];
  const first = d[0];
  if (!first || !first.from || !first.to || !first.dep) return null;
  const back = d.length > 1 && d[d.length - 1].dep ? ` through ${localDate(d[d.length - 1].dep)}` : '';
  const air = stAirName(f);
  const q = `Flights from ${first.from} to ${first.to} on ${localDate(first.dep)}${back}${air ? ` on ${air}` : ''}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`;
}

/** One remembered flight: its key and line, and (#86) its airline, Ignav id and search link when known. */
function stOffered(f) {
  const o = { key: flightKey(f), line: flightLine(f), air: stAirName(f) };
  const ig = ignavIdOf(f);
  if (ig) o.ignav = ig;
  const url = flightSearchLink(f);
  if (url) o.url = url;
  return o;
}

/** The prior key for one part, or undefined. */
const stPriorOf = (rec, kind, part) => (rec && rec[kind === 'flight' ? 'flights' : 'hotels'] && rec[kind === 'flight' ? 'flights' : 'hotels'][part] ? rec[kind === 'flight' ? 'flights' : 'hotels'][part].rec : undefined);

/** Recommended per part with the last search's picks applied: [{ kind, part, key, held, offer }]. */
function stChoose(result, brief, config, prior) {
  const ro = rankOptsFor(result, brief, config);
  return stickyParts(result, brief).map((p) => {
    const pr = stPriorOf(prior, p.kind, p.part);
    const r = p.kind === 'flight' ? flightPicks(p.pool, brief, { ...ro, prior: pr }) : hotelPicks(p.pool, brief, { ...ro, prior: pr });
    const rec = r.picks.find((c) => c.labels.includes('Recommended'));
    return { ...p, prior: pr, key: rec ? (p.kind === 'flight' ? flightKey(rec.offer) : hotelKey(rec.offer)) : null, held: Boolean(pr && r.held), offer: rec ? rec.offer : null };
  });
}

/**
 * The record this run keeps (small: keys and short lines). Recommended per part, after the
 * last search's picks were applied, and per flight part the passing flights it offered
 * (Recommended and the plans'), for "didn't come back" on the next repeat.
 */
/** @param {any} result @param {any} brief @param {any} config @param {any} [prior] */
export function picksRecord(result, brief, config, prior = null) {
  const rec = { v: STICKY_VERSION, flights: {}, hotels: {} };
  for (const c of stChoose(result, brief, config, prior)) {
    if (!c.key) continue;
    if (c.kind === 'hotel') { rec.hotels[c.part] = { rec: c.key, name: typeof c.offer.name === 'string' ? c.offer.name.slice(0, 80) : '' }; continue; }
    const offered = [c.offer, ...c.planIds.map((id) => c.pool.find((f) => f.id === id))].filter(stPasses)
      .filter((f, i, a) => a.findIndex((x) => flightKey(x) === flightKey(f)) === i).slice(0, ST_KEPT_MAX);
    const kept = new Set(offered.map(flightKey));
    // #86: the flight choices too, only those with an Ignav id: they are kept to re-check, not for a line.
    const choices = (c.choices || []).map((fc) => c.pool.find((f) => f.id === fc.id) || fc).filter(stPasses)
      .filter((f, i, a) => !kept.has(flightKey(f)) && ignavIdOf(f) && a.findIndex((x) => flightKey(x) === flightKey(f)) === i).slice(0, ST_CHOICES_MAX);
    rec.flights[c.part] = { rec: c.key, offered: offered.map(stOffered), ...(choices.length ? { choices: choices.map((f) => ({ key: flightKey(f), line: flightLine(f), ignav: ignavIdOf(f) })) } : {}) };
  }
  return rec;
}

/**
 * result.sticky for the page, or null when there is no earlier record:
 *   { flights: { part: key }, hotels: { part: key }, held, gone: { part: [{ line, air, url, airline_link }] }, from_run, checked_at }
 * `held`: every part that had a pick kept it ("Same picks as your last search"). `gone`: flights the
 * last search offered as a pick or a plan that this search didn't get back at all (no price guessed),
 * not even by a re-check by id (#86). `url`: the airline's own link that re-check gave (meta.links,
 * by flight key), else the record's Google Flights search; null for a record from before #86.
 */
export function applySticky(result, brief, config, prior, meta = {}) {
  if (!prior || prior.v !== STICKY_VERSION) return null;
  const chosen = stChoose(result, brief, config, prior);
  const flights = {};
  const hotels = {};
  const gone = {};
  const links = (meta && meta.links) || {};
  for (const c of chosen) {
    if (!c.prior) continue;
    (c.kind === 'flight' ? flights : hotels)[c.part] = c.prior;
    if (c.kind !== 'flight') continue;
    const here = new Set(c.pool.map(flightKey));
    const lost = ((prior.flights[c.part] || {}).offered || []).filter((o) => o && !here.has(o.key)).map((o) => {
      const airlineUrl = stHttps(links[o.key]);
      return { line: o.line, air: typeof o.air === 'string' ? o.air : '', url: airlineUrl || stHttps(o.url), airline_link: Boolean(airlineUrl) };
    });
    if (lost.length) gone[c.part] = lost;
  }
  const withPrior = chosen.filter((c) => c.prior);
  return {
    flights, hotels, gone,
    held: withPrior.length > 0 && withPrior.every((c) => c.held),
    from_run: meta.fromRun || null, checked_at: meta.checkedAt || null,
  };
}

/** The calm line for a flight the last search offered that didn't come back (Kamal's United OPO→SEA). */
export const goneText = (line) => `${line}, offered in your last search, didn't come back this time. It may be sold out or not listed right now.`;

/**
 * Decision #86: the line's link, { text: "Check on United", url } or null. A gone entry from before
 * #86 is a plain string (no link). A flight that mixes airlines says where the link goes instead.
 */
export function goneLink(g) {
  const url = g && typeof g === 'object' ? stHttps(g.url) : null;
  if (!url) return null;
  return { text: `Check on ${g.air || (g.airline_link ? 'the airline' : 'Google Flights')}`, url };
}
