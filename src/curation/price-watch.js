// ============================================================================
// PRICES CHANGED SINCE YOU LOOKED (roadmap #23).
//
//   pwRecord(result, meta)                     → the small price record kept with a run
//   pwEntryForPick(result, pick)               → the traveler's kept pair as a record entry
//   pwCompare(prev, newResult, meta)           → { change, pick, history } or { refused }
//   pwHeadline(change, opts) / pwAgesLine(change, nowMs, opts) / pwHistoryRows(change)
//   pwMove / pwNextStep / pwTrackedLine / pwHistoryCols / pwIsPlanOf / pwTripWords (the page and Your trips)
//
// Plain code over stored numbers: no call, no model. "Check prices again" is the one
// normal search it reuses; the compare reads the earlier run's record and adds 0 calls.
// A part is matched by the same flight (its id, or the same airline, cabin and times)
// and the same hotel (hotel_id, else the stay id, with the same check-in and check-out).
// Sample prices are never compared, with each other or with live ones.
// ============================================================================

import { fmtMoney } from './time.js';

export const PW_VERSION = 1;
/** How many checks of one pair the record keeps (newest last). */
export const PW_HISTORY_MAX = 12;
/** The history list shows from this many checks (the first, a re-check, and one more). */
export const PW_HISTORY_MIN = 3;

const pwNum = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const pwKnown = (v) => typeof v === 'string' && v && v !== 'missing';

/** A flight's match key: the airline, the cabin and every direction's departure and arrival. */
export function pwFlightSig(f) {
  const dirs = (f && f.directions) || [];
  if (!dirs.length) return null;
  const airline = f.airline || (dirs[0] && dirs[0].airline) || '';
  return [airline, f.cabin || '', ...dirs.map((d) => `${d.dep || ''}>${d.arr || ''}`)].join('|');
}

/** A stay's match key: the hotel (hotel_id, else the stay id) and its dates. */
export function pwStaySig(s) {
  if (!s) return null;
  const hotel = pwKnown(s.hotel_id) ? `h:${s.hotel_id}` : `id:${s.id}`;
  return `${hotel}|${s.check_in_date || ''}|${s.check_out_date || ''}`;
}

const pwFlightPart = (f) => ({ id: f.id, sig: pwFlightSig(f), total: pwNum(f.total) });
const pwStayPart = (s) => ({ id: s.id, sig: pwStaySig(s), total: pwNum(s.total), name: typeof s.name === 'string' ? s.name.slice(0, 80) : '' });

/** Every flight and stay offer in a result (one city or two), each id once. */
export function pwOffers(result) {
  const flights = new Map();
  const stays = new Map();
  const seen = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 8 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (v.kind === 'flight' && typeof v.id === 'string') { if (!flights.has(v.id)) flights.set(v.id, v); return; }
    if (v.kind === 'stay' && typeof v.id === 'string') { if (!stays.has(v.id)) stays.set(v.id, v); return; }
    for (const k of Object.keys(v)) walk(v[k], depth + 1);
  };
  walk(result, 0);
  return { flights: [...flights.values()], stays: [...stays.values()] };
}

const pwList = (x) => (Array.isArray(x) ? x : x ? [x] : []);

/** A plan (one city: flight + stay; two cities: flights + stays) as a record entry. */
function pwPlanEntry(p) {
  const fl = pwList(p.flights || p.flight).filter(Boolean);
  const st = pwList(p.stays || p.stay).filter(Boolean);
  if (!fl.length || !st.length) return null;
  return { key: p.key || null, f: fl.map(pwFlightPart), s: st.map(pwStayPart), total: pwNum(p.total) };
}

/** The pair the traveler kept (#18 pick ids), looked up in that run's own offers; null when unknown. */
export function pwEntryForPick(result, pick) {
  if (!result || !pick) return null;
  const { flights, stays } = pwOffers(result);
  const fIds = pwList(pick.f);
  const sIds = pwList(pick.s);
  if (!fIds.length || !sIds.length) return null;
  const fl = fIds.map((id) => flights.find((f) => f.id === id));
  const st = sIds.map((id) => stays.find((s) => s.id === id));
  if (fl.some((x) => !x) || st.some((x) => !x)) return null;
  const f = fl.map(pwFlightPart);
  const s = st.map(pwStayPart);
  return { key: 'pick', f, s, total: pwSum([...f, ...s]) };
}

function pwSum(parts) {
  if (parts.some((p) => !Number.isFinite(p.total))) return null;
  return pwNum(parts.reduce((n, p) => n + p.total, 0));
}

/**
 * The record a finished run keeps with its snapshot: each suggested plan's parts and
 * totals, when they were checked and whether they were sample prices.
 * meta = { runId, checkedAt (ISO), sample, briefSig }.
 */
export function pwRecord(result, meta) {
  const plans = ((result && result.plans) || []).map(pwPlanEntry).filter(Boolean).slice(0, 6);
  return { v: PW_VERSION, run_id: meta.runId, checked_at: meta.checkedAt, sample: Boolean(meta.sample), brief_sig: meta.briefSig || '', plans, pick: null, history: [], change: null };
}

/** The offer in `list` that matches a stored part, or null: the same id first, then the same key (cheapest when several). */
function pwFind(list, part, sigOf) {
  const byId = list.find((x) => x.id === part.id && (!part.sig || sigOf(x) === part.sig));
  if (byId) return byId;
  if (!part.sig) return null;
  const same = list.filter((x) => sigOf(x) === part.sig && Number.isFinite(x.total));
  return same.reduce((best, x) => (!best || x.total < best.total ? x : best), null);
}

/**
 * A 2-city result's names for each flight leg and city stay, or null (one city, or counts
 * that don't line up). The legs and cities come from result.parts (multi.js), in order.
 */
export function pwPartLabels(result, nFlights, nStays) {
  if (!result || !result.multi || !Array.isArray(result.parts)) return null;
  const legs = result.parts.filter((x) => x && x.type === 'leg');
  const cities = result.parts.filter((x) => x && x.type === 'city');
  if (legs.length !== nFlights || cities.length !== nStays) return null;
  const f = legs.map((l) => (l.key === 'home' ? 'flight home' : l.toName ? `flight to ${l.toName}` : 'flight'));
  const s = cities.map((c) => (c.cityName ? `${c.cityName} hotel` : 'hotel'));
  return { f, s };
}

/** Flights and stays in trip order: out, the first stay, the next flight, the next stay, then home last. */
function pwTripOrder(fl, st) {
  if (fl.length < 2) return [...fl, ...st];
  const home = fl[fl.length - 1];
  const before = fl.slice(0, -1);
  const out = [];
  for (let i = 0; i < Math.max(before.length, st.length); i++) {
    if (before[i]) out.push(before[i]);
    if (st[i]) out.push(st[i]);
  }
  return [...out, home];
}

const pwPairSig = (e) => [...e.f.map((p) => p.sig || p.id), ...e.s.map((p) => p.sig || p.id)].join('#');

/**
 * Compare the earlier run's record with a new result of the same brief.
 *   prev = { record, pick? }   the earlier record and, when the traveler kept one, their pair
 *   meta = { checkedAt (ISO), sample, briefSig }
 * → { refused: 'sample'|'other_trip'|'no_record'|'nothing_to_compare' }
 *   or { change, pick, history }: `pick` is the same pair in the new result (ids may differ), or null.
 */
export function pwCompare(prev, result, meta) {
  const rec = prev && prev.record;
  if (!rec || rec.v !== PW_VERSION) return { refused: 'no_record' };
  if (rec.sample || meta.sample) return { refused: 'sample' };
  if (!rec.brief_sig || rec.brief_sig !== meta.briefSig) return { refused: 'other_trip' };
  const then = prev.pick || rec.pick || rec.plans[0] || null;
  if (!then) return { refused: 'nothing_to_compare' };
  // A pick that is the suggested plan's own pair is told as the suggested one (no "you chose" for a default).
  const lead = rec.plans[0] || null;
  const tracked = then !== lead && !(lead && pwPairSig(then) === pwPairSig(lead)) ? 'pick' : 'plan';
  const { flights, stays } = pwOffers(result);
  const fNow = then.f.map((p) => pwFind(flights, p, pwFlightSig));
  const sNow = then.s.map((p) => pwFind(stays, p, pwStaySig));
  const part = (kind, was, now) => {
    const nowTotal = now ? pwNum(now.total) : null;
    return { part: kind, then: was.total, now: nowTotal, delta: now && Number.isFinite(was.total) && Number.isFinite(nowTotal) ? pwNum(nowTotal - was.total) : null, gone: !now };
  };
  // Two cities: one row per flight leg and per city stay, in trip order, each named
  // ("flight to Lisbon", "Lisbon hotel", "flight home") from the result's own parts.
  const names = pwPartLabels(result, then.f.length, then.s.length);
  const fParts = then.f.map((p, i) => ({ ...part('flight', p, fNow[i]), ...(names ? { label: names.f[i] } : {}) }));
  const sParts = then.s.map((p, i) => ({ ...part('hotel', p, sNow[i]), ...(names ? { label: names.s[i] } : {}) }));
  const parts = pwTripOrder(fParts, sParts);
  const thenTotal = pwSum(then.f.concat(then.s));
  const allHere = parts.every((p) => !p.gone && Number.isFinite(p.now));
  const nowTotal = allHere ? pwNum(parts.reduce((n, p) => n + p.now, 0)) : null;
  const change = {
    since: rec.checked_at, at: meta.checkedAt, of_run: rec.run_id, tracked, plan_key: tracked === 'plan' && lead ? lead.key : null,
    then_total: thenTotal, now_total: nowTotal,
    delta: Number.isFinite(thenTotal) && Number.isFinite(nowTotal) ? pwNum(nowTotal - thenTotal) : null,
    parts,
  };
  const pickNow = allHere ? { key: 'pick', f: fNow.map(pwFlightPart), s: sNow.map(pwStayPart), total: nowTotal } : null;
  // The same pair in the new result, as #18 pick ids, so the page opens on it.
  const one = (ids) => (ids.length === 1 ? ids[0] : ids);
  change.now_ids = pickNow ? { f: one(pickNow.f.map((p) => p.id)), s: one(pickNow.s.map((p) => p.id)) } : null;
  // The history of this pair: the earlier run's own rows when they are of the same pair, else its one row.
  const sig = pwPairSig(then);
  const row = (at, total, ps) => ({ at, total, flight: pwSum(ps.filter((p) => p.part === 'flight').map((p) => ({ total: p.v }))), hotel: pwSum(ps.filter((p) => p.part === 'hotel').map((p) => ({ total: p.v }))), gone: ps.some((p) => p.v === null) });
  const prevRows = Array.isArray(rec.history) && rec.history.length && rec.history_sig === sig ? rec.history : [row(rec.checked_at, thenTotal, parts.map((p) => ({ part: p.part, v: p.then })))];
  const history = [...prevRows, row(meta.checkedAt, nowTotal, parts.map((p) => ({ part: p.part, v: p.now })))].slice(-PW_HISTORY_MAX);
  change.history = history;
  return { change, pick: pickNow, history, history_sig: sig };
}

// ---- Wording (the page) -----------------------------------------------------------

const pwMinus = '−';
/** "+$40", "−$26", "$0". */
export function pwSigned(n) {
  if (!Number.isFinite(n) || Math.round(n) === 0) return '$0';
  return `${n > 0 ? '+' : pwMinus}${fmtMoney(Math.abs(n))}`;
}

/** "Tue 3:40 pm" within the last 6 days, else "Nov 12, 3:40 pm" (the viewer's zone; opts.timeZone for tests). */
export function pwWhen(iso, nowMs, opts = {}) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const tz = opts.timeZone ? { timeZone: opts.timeZone } : {};
  const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, ...tz }).formatToParts(t);
  const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
  const time = `${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()}`;
  const near = Math.abs(nowMs - t) < 6 * 86400000;
  const day = new Intl.DateTimeFormat('en-US', near ? { weekday: 'short', ...tz } : { month: 'short', day: 'numeric', ...tz }).format(t);
  return `${day}${near ? '' : ','} ${time}`;
}

/** "4 min ago", "3 h ago", "2 days ago", "just now". */
export function pwAgo(iso, nowMs) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const min = (nowMs - t) / 60000;
  if (min < 1) return 'just now';
  if (min < 60) return `${Math.round(min)} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  const days = Math.max(1, Math.round(min / 1440));
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** A part's name: its 2-city label ("flight to Porto", "Lisbon hotel"), else "flight" / "hotel" (numbered when several). */
const pwPartName = (p, all) => {
  if (p.label) return p.label;
  const same = all.filter((x) => x.part === p.part);
  if (same.length < 2) return p.part;
  return `${p.part} ${same.indexOf(p) + 1}`;
};

/** A change in whole dollars, as the page shows the prices (so the words and the totals agree). */
const pwWhole = (now, then) => (Number.isFinite(now) && Number.isFinite(then) ? Math.round(now) - Math.round(then) : null);
const pwPartMove = (p) => (p.gone ? null : pwWhole(p.now, p.then));

/**
 * The total's move in whole dollars, the sum of the parts' shown moves (so "down $86" always
 * equals "−$60, −$26"); null when a part is gone or a price is unknown.
 */
export function pwMove(change) {
  const parts = (change && change.parts) || [];
  if (!change || !Number.isFinite(change.now_total) || !Number.isFinite(change.then_total)) return null;
  if (!parts.length) return pwWhole(change.now_total, change.then_total);
  const moves = parts.map(pwPartMove);
  return moves.some((m) => m === null) ? null : moves.reduce((n, m) => n + m, 0);
}

/** "a", "a and b", "a, b and c". */
function pwJoin(list) {
  return list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/**
 * The one calm line: "Total $2,140, down $86 since Tue 3:40 pm · flight −$60, hotel −$26",
 * "No change since Tue 3:40 pm · Total $2,140", or, per part, "That flight is no longer offered".
 * Up and down are words; the parts carry signs. A 2-city line names each leg and city and,
 * with 3 parts or more, lists only those that moved ("the rest unchanged").
 * opts = { nowMs, timeZone }.
 */
export function pwHeadline(change, opts = {}) {
  if (!change) return '';
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.parse(change.at);
  const when = pwWhen(change.since, nowMs, opts);
  const parts = change.parts || [];
  const many = parts.length > 2;
  const moved = (p) => { const m = pwPartMove(p); return m !== null && m !== 0; };
  const partText = (p) => `${pwPartName(p, parts)} ${moved(p) ? pwSigned(pwPartMove(p)) : 'unchanged'}`;
  // Few parts: each one. Many: those that moved, then "the rest unchanged".
  const partsText = (list) => {
    if (!many) return list.map(partText);
    const changed = list.filter(moved);
    if (!changed.length) return list.length ? [`${list.length === 1 ? pwPartName(list[0], parts) : 'the rest'} unchanged`] : [];
    return [...changed.map(partText), ...(changed.length < list.length ? ['the rest unchanged'] : [])];
  };
  const gone = parts.filter((p) => p.gone);
  if (gone.length) {
    const names = gone.map((p) => `that ${pwPartName(p, parts)}`);
    const head = `${pwJoin(names)} ${gone.length === 1 ? 'is' : 'are'} no longer offered`;
    const rest = partsText(parts.filter((p) => !p.gone));
    return `Since ${when}: ${head}${rest.length ? ` · ${rest.join(', ')}` : ''}`;
  }
  const d = pwMove(change);
  if (d === null) return '';
  if (d === 0 && !parts.some(moved)) return `No change since ${when} · Total ${fmtMoney(change.now_total)}`;
  const move = d === 0 ? 'unchanged' : `${d > 0 ? 'up' : 'down'} ${fmtMoney(Math.abs(d))}`;
  return `Total ${fmtMoney(change.now_total)}, ${move} since ${when} · ${partsText(parts).join(', ')}`;
}

/** The next step when a part is gone: "Choose another flight below." (or hotel, or both); '' otherwise. */
export function pwNextStep(change) {
  const gone = ((change && change.parts) || []).filter((p) => p.gone);
  if (!gone.length) return '';
  const kinds = [...new Set(gone.map((p) => p.part))];
  return `Choose another ${kinds.length > 1 ? 'flight and hotel' : kinds[0]} below.`;
}

/** Both ages: "Prices checked Thu 9:12 am (just now), compared with Tue 3:40 pm (2 days ago)." */
export function pwAgesLine(change, nowMs, opts = {}) {
  if (!change) return '';
  return `Prices checked ${pwWhen(change.at, nowMs, opts)} (${pwAgo(change.at, nowMs)}), compared with ${pwWhen(change.since, nowMs, opts)} (${pwAgo(change.since, nowMs)}).`;
}

const pwSeveral = (change, kind) => ((change && change.parts) || []).filter((p) => p.part === kind).length > 1;

/** Whose total the line is about ("flights and hotels" on a 2-city trip). */
export function pwTrackedLine(change) {
  if (!change) return '';
  const pair = `${pwSeveral(change, 'flight') ? 'flights' : 'flight'} and ${pwSeveral(change, 'hotel') ? 'hotels' : 'hotel'}`;
  return change.tracked === 'pick' ? `For the ${pair} you chose.` : `For the suggested ${pair}.`;
}

/** The history table's two part columns: "Flight" / "Hotel", or "Flights" / "Hotels" on a 2-city trip. */
export function pwHistoryCols(change) {
  return [pwSeveral(change, 'flight') ? 'Flights' : 'Flight', pwSeveral(change, 'hotel') ? 'Hotels' : 'Hotel'];
}

/**
 * The "Price history" rows, newest first, or [] under PW_HISTORY_MIN checks.
 * Each { when, total, flight, hotel, change } as text; the change is against the check before it.
 */
export function pwHistoryRows(change, nowMs, opts = {}) {
  const h = (change && change.history) || [];
  if (h.length < PW_HISTORY_MIN) return [];
  const money = (n) => (Number.isFinite(n) ? fmtMoney(n) : 'No longer offered');
  return h.map((r, i) => {
    const before = i > 0 ? h[i - 1] : null;
    const diff = before ? pwWhole(r.total, before.total) : null;
    const words = !before ? 'First check' : diff === null ? 'Not compared' : diff === 0 ? 'No change' : `${diff > 0 ? 'Up' : 'Down'} ${fmtMoney(Math.abs(diff))}`;
    return { when: `${pwWhen(r.at, nowMs, opts)} (${pwAgo(r.at, nowMs)})`, total: money(r.total), flight: money(r.flight), hotel: money(r.hotel), change: words };
  }).reverse();
}

/**
 * Whether the plan on screen is the pair the change is about (the Plan page shows the line
 * only then). plan = { flight, stay } or { flights, stays }.
 */
export function pwIsPlanOf(change, plan) {
  const ids = change && change.now_ids;
  if (!ids || !plan) return false;
  const fl = pwList(plan.flights || plan.flight).map((f) => f && f.id);
  const st = pwList(plan.stays || plan.stay).map((s) => s && s.id);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  return same(fl, pwList(ids.f)) && same(st, pwList(ids.s));
}

/**
 * Your trips: the short words for a row kept after Check prices again,
 * "down $86 since the earlier check"; '' when the change isn't known.
 */
export function pwTripWords(delta) {
  if (!Number.isFinite(delta)) return '';
  const d = Math.round(delta);
  return d === 0 ? 'no change since the earlier check' : `${d > 0 ? 'up' : 'down'} ${fmtMoney(Math.abs(d))} since the earlier check`;
}
