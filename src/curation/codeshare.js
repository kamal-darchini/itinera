// ============================================================================
// CODESHARE TWINS AS ONE FLIGHT (roadmap "Now" #1).
//
//   mergeCodeshares(flights) → flights, each plane once
//
// The same plane is often sold under two or more airlines (TAP TP 1234 is also
// United UA 5678). The source lists each sale as its own offer, so the page showed
// the same flight twice. Twins are offers with the same route, the same local
// departure and arrival time for every flight (so the same stops and journey),
// the same cabin and the same ticketing, sold under other flight numbers (the same
// numbers twice are two fares for one sale, both kept). When the source names the operating
// airline on both, they must agree (Ignav gives `operating_carrier_name` on some
// flights only). The cheaper twin is kept — it is the one priced, chosen and
// booked — and it carries the other airlines' names (`also_sold_as`) and ids
// (`twin_ids`). Cached fares without the connecting flights are never merged.
//
// Runs once per list, right after normalizing (engine.js, multi.js), so
// counts, tabs, Recommended and plans all see one card per plane. Plain code over
// facts the source gave: no call, no model. Same input → same answer.
// ============================================================================

import { known } from './time.js';

const segKey = (s) => `${s.from}${s.dep}>${s.to}${s.arr}`;

/** The plane(s) an offer flies: route and local times per flight, cabin and ticketing. '' when it can't be told. */
export function planeKey(f) {
  const dirs = (f && f.directions) || [];
  if (!dirs.length || dirs.some((d) => d.connections_known === false || !Array.isArray(d.segments) || !d.segments.length)) return '';
  if (dirs.some((d) => d.segments.some((s) => !s.from || !s.to || !s.dep || !s.arr))) return '';
  if (!saleKey(f)) return '';
  return [f.provider_cabin || f.cabin || '', f.ticketing || '', ...dirs.map((d) => d.segments.map(segKey).join('+'))].join('|');
}

/** The sale: its flight numbers ("TP 1234>UA 65"), '' when one isn't listed. The same numbers are the same sale
 * (another fare for the same flights, kept as its own option), never a codeshare twin. */
export function saleKey(f) {
  const nos = ((f && f.directions) || []).flatMap((d) => (d.segments || []).map((s) => (known(s.flight_no) ? String(s.flight_no).replace(/\s+/g, '') : '')));
  return nos.length && nos.every(Boolean) ? nos.join('>') : '';
}

/** False when the source names a different operating airline for the same flight on the two offers. */
function sameOperators(a, b) {
  return a.directions.every((d, i) => d.segments.every((s, j) => {
    const t = b.directions[i].segments[j];
    return !(known(s.operating) && known(t && t.operating)) || String(s.operating).toLowerCase() === String(t.operating).toLowerCase();
  }));
}

const cheaper = (a, b) => {
  const ta = Number.isFinite(a.total) ? a.total : Infinity;
  const tb = Number.isFinite(b.total) ? b.total : Infinity;
  return ta < tb;
};
/** The airlines an offer is sold under (each flight's name, as present.js directionAirline reads it). */
const soldAs = (f) => [...new Set(f.directions.flatMap((d) => d.segments.map((s) => (known(s.airline) ? s.airline : s.carrier)).filter(known).map(String)))];
/** The one airline an offer is sold under, or '' when mixed or unnamed. */
const shownName = (f) => { const n = soldAs(f); return n.length === 1 ? n[0] : ''; };

/** Each plane once: the cheapest twin, with the others' airline names and ids. Keeps the list's order. */
export function mergeCodeshares(flights) {
  if (!Array.isArray(flights) || flights.length < 2) return flights;
  const groups = []; // [{ key, members: [] }]
  const byKey = new Map();
  for (const f of flights) {
    const key = planeKey(f);
    if (!key) { groups.push({ members: [f] }); continue; }
    const cands = byKey.get(key) || [];
    const g = cands.find((x) => x.members.every((m) => saleKey(m) !== saleKey(f) && sameOperators(m, f)));
    if (g) { g.members.push(f); continue; }
    const ng = { members: [f] };
    groups.push(ng);
    byKey.set(key, [...cands, ng]);
  }
  if (groups.length === flights.length) return flights;
  return groups.map(({ members }) => {
    if (members.length === 1) return members[0];
    const best = members.reduce((b, f) => (cheaper(f, b) ? f : b));
    // Names the kept sale already shows (its own airline, or each of a mixed sale's) are not repeated.
    const own = new Set(soldAs(best));
    const names = [...new Set([...(best.also_sold_as || []), ...members.filter((m) => m !== best).flatMap((m) => [shownName(m), ...(m.also_sold_as || [])])])]
      .filter((n) => n && !own.has(n));
    const ids = [...new Set([...(best.twin_ids || []), ...members.filter((m) => m !== best).flatMap((m) => [m.id, ...(m.twin_ids || [])])])];
    return { ...best, also_sold_as: names, twin_ids: ids };
  });
}

/** "Also sold as United" / "Also sold as American Airlines and Iberia"; '' when there are none. */
export function alsoSoldText(f) {
  const n = (f && Array.isArray(f.also_sold_as) ? f.also_sold_as : []).filter(Boolean);
  if (!n.length) return '';
  const list = n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `also sold as ${list}`;
}

