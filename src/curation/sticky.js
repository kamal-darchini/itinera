// ============================================================================
// SAME PICKS ON A REPEAT SEARCH (Kamal: "porto hotels in Recommended list changed. is
// there a way to ensure the hotels are consistent?").
//
//   stickyParts(result, brief)               → each part's pools as the Plans page reads them
//   picksRecord(result, brief, config)       → the small record a run keeps (Recommended per part)
//   applySticky(result, brief, config, rec)  → result.sticky: the last search's picks, whether
//                                              they held, and the flights that didn't come back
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

const stPasses = (o) => o && Number.isFinite(o.total) && !(o.failures || []).length;
const stBaseCabin = (brief) => (brief && brief.cabin && brief.cabin.value) || 'economy';

/** The stay window a 2-city part needs (as mix.js cityWindowFor). */
function stCityWindow(i, flights, result) {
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
      { kind: 'flight', part: 'trip', pool: flights, planIds: plans.map((p) => p.flight && p.flight.id) },
      { kind: 'hotel', part: '0', pool: onePerHotel(win, win.find((s) => s.id === base.stay.id) || null) },
    ];
  }
  const out = (result.legs || []).map((l, i) => ({ kind: 'flight', part: l.key, pool: l.flights || [], planIds: plans.map((p) => p.flights[i] && p.flights[i].id) }));
  (result.cities || []).forEach((c, i) => {
    const w = stCityWindow(i, base.flights, result);
    const win = (c.stays || []).filter((s) => s.check_in_date === w.check_in && (!w.check_out || s.check_out_date === w.check_out));
    const sel = base.stays[i];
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
    rec.flights[c.part] = { rec: c.key, offered: offered.map((f) => ({ key: flightKey(f), line: flightLine(f) })) };
  }
  return rec;
}

/**
 * result.sticky for the page, or null when there is no earlier record:
 *   { flights: { part: key }, hotels: { part: key }, held, gone: { part: [line] }, from_run, checked_at }
 * `held`: every part that had a pick kept it ("Same picks as your last search"). `gone`: flights the
 * last search offered as a pick or a plan that this search didn't get back at all (no price guessed).
 */
export function applySticky(result, brief, config, prior, meta = {}) {
  if (!prior || prior.v !== STICKY_VERSION) return null;
  const chosen = stChoose(result, brief, config, prior);
  const flights = {};
  const hotels = {};
  const gone = {};
  for (const c of chosen) {
    if (!c.prior) continue;
    (c.kind === 'flight' ? flights : hotels)[c.part] = c.prior;
    if (c.kind !== 'flight') continue;
    const here = new Set(c.pool.map(flightKey));
    const lost = ((prior.flights[c.part] || {}).offered || []).filter((o) => o && !here.has(o.key)).map((o) => o.line);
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
