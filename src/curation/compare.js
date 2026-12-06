// ============================================================================
// COMPARE TWO PICKS (roadmap #17): two flights or two hotels side by side.
//
//   compareFlights(a, b, ctx)            → { cols, rows, diff }
//   compareHotels(a, b, { … })           → { cols, rows, diff }
//
// Plain code over the offers already on the page: no call, no model. Every
// value is the same text the cards show (flightCard / hotelCard), one row per
// fact. A row is marked only when the two values differ and the difference
// matters for the choice (audit 4), with the second column's delta. The columns are
// in price order (the cheaper first), and `diff` says how the second differs
// from the first ("$186 more, 49 m faster"), from the offer numbers only.
// ============================================================================

import { fmtMoney, fmtDuration } from './time.js';
import { flightCard, hotelCard, UNPRICED_TEXT } from './mix.js';
import { anchorMinutes } from './present.js';
import { cabinOf } from './handoff.js';

export const COMPARE_MAX = 2; // per part (a flight step, or one city's hotels)

const cpFinite = (n) => Number.isFinite(n);
const cpJourney = (f) => (cpFinite(f.journey_total_min) ? f.journey_total_min : (f.directions || []).reduce((t, d) => t + (d.journey_min || 0), 0));
const cpStops = (f) => (f.directions || []).reduce((t, d) => t + (d.stops || 0), 0);
const cpPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The two in price order (unpriced last); a tie keeps the order they were chosen in. */
function cpPriceOrder(pairs) {
  const p = (x) => (cpFinite(x.total) ? x.total : Infinity);
  return [...pairs].sort((x, y) => p(x) - p(y));
}

/** Column names that tell the two apart: the name, then with the price, then "Option 1 / 2". */
function cpNames(a, b, priceA, priceB) {
  if (a !== b) return [a, b];
  const x = priceA ? `${a}, ${priceA}` : a;
  const y = priceB ? `${b}, ${priceB}` : b;
  return x !== y ? [x, y] : [`${a} (option 1)`, `${b} (option 2)`];
}

/**
 * One row. differs: the two texts differ. Audit 4: marked = the difference matters for the choice
 * (flights: price, journey, stops, a layover over 3 h; hotels: price, class, rating, walk, cancellation),
 * and delta = how the second column differs from the first, printed in that column ("+$187", "−49 m").
 */
const cpRow = (label, values, { matters = false, delta = '' } = {}) => {
  const differs = values[0] !== values[1];
  return { label, values, differs, marked: Boolean(matters && differs), delta: differs ? delta : '' };
};
const MINUS = '\u2212';
const cpSigned = (d, fmt) => (!Number.isFinite(d) || d === 0 ? '' : `${d > 0 ? '+' : MINUS}${fmt(Math.abs(d))}`);
export const LONG_LAYOVER_MIN = 180; // a layover over 3 h is worth marking (a display rule, not a reading)
const cpLongest = (f) => Math.max(0, ...(f.directions || []).flatMap((d) => (d.layovers || []).map((l) => (Number.isFinite(l.minutes) ? l.minutes : 0))));
const cpLayText = (f) => {
  let best = null;
  for (const d of f.directions || []) for (const l of d.layovers || []) if (Number.isFinite(l.minutes) && (!best || l.minutes > best.minutes)) best = l;
  return best ? `${fmtDuration(best.minutes)}${best.airport ? ` at ${best.airport}` : ''}` : 'None';
};
const cpPerDir = (f) => {
  const ds = (f.directions || []).filter((d) => cpFinite(d.journey_min));
  return ds.length ? ds.map((d) => fmtDuration(d.journey_min)).join(' · ') : fmtDuration(cpJourney(f));
};

/** The price words: "$186 more" / "$40 less" / "" (same). */
const cpPriceWords = (d) => (d === 0 ? '' : `${fmtMoney(Math.abs(d))} ${d > 0 ? 'more' : 'less'}`);

/**
 * Two flights. ctx: the page context (brief, config, …) that flightCard reads.
 * → { kind, cols: [{ id, name }], rows: [{ label, values: [x, y], differs }], diff, price_delta }.
 */
export function compareFlights(f1, f2, ctx) {
  const [a, b] = cpPriceOrder([f1, f2]).map((f) => ({ f, card: flightCard(f, ctx) }));
  const names = cpNames(a.card.airline, b.card.airline, a.card.price, b.card.price);
  const dp0 = cpFinite(a.f.total) && cpFinite(b.f.total) ? b.f.total - a.f.total : null;
  const rows = [
    cpRow('Price', [a.card.price, b.card.price], { matters: true, delta: cpSigned(dp0, fmtMoney) }),
    // Audit 5: each direction's own journey; the delta is the whole trip's.
    cpRow('Journey', [cpPerDir(a.f), cpPerDir(b.f)], { matters: true, delta: cpSigned(cpJourney(b.f) - cpJourney(a.f), fmtDuration) }),
  ];
  const n = Math.max(a.card.dirs.length, b.card.dirs.length);
  for (let i = 0; i < n; i++) {
    const da = a.card.dirs[i];
    const db = b.card.dirs[i];
    const name = (da && da.label) || (db && db.label) || 'Flight';
    const when = (d) => (d ? `${d.times}, ${d.day}${d.arrDay ? ` → ${d.arrDay}` : ''}` : 'Not part of this flight');
    rows.push(cpRow(name === 'Flight' ? 'Times' : `${name} times`, [when(da), when(db)]));
    rows.push(cpRow(name === 'Flight' ? 'Stops' : `${name} stops`, [da ? da.stops : '', db ? db.stops : ''].map((s) => s.charAt(0).toUpperCase() + s.slice(1)), { matters: true }));
  }
  if (cpLongest(a.f) || cpLongest(b.f)) {
    rows.push(cpRow('Longest layover', [cpLayText(a.f), cpLayText(b.f)], {
      matters: Math.max(cpLongest(a.f), cpLongest(b.f)) > LONG_LAYOVER_MIN,
      delta: cpSigned(cpLongest(b.f) - cpLongest(a.f), fmtDuration),
    }));
  }
  rows.push(cpRow('Airline', [a.card.airline, b.card.airline]));
  rows.push(cpRow('Cabin', [cabinOf(a.f, ctx.brief), cabinOf(b.f, ctx.brief)]));
  // How the second differs from the first: the price, the journey, the stops.
  const dp = dp0;
  const dt = cpJourney(b.f) - cpJourney(a.f);
  const ds = cpStops(b.f) - cpStops(a.f);
  const parts = [
    dp ? cpPriceWords(dp) : '',
    dt ? `${fmtDuration(Math.abs(dt))} ${dt < 0 ? 'faster' : 'slower'}` : '',
    ds ? `${Math.abs(ds)} ${ds < 0 ? 'fewer' : 'more'} stop${Math.abs(ds) === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  const diff = parts.length ? `${names[1]}: ${parts.join(', ')} than ${names[0]}` : 'Same price, journey time and stops';
  return {
    kind: 'flight',
    cols: [{ id: a.f.id, name: names[0] }, { id: b.f.id, name: names[1] }],
    rows,
    diff,
    price_delta: dp,
  };
}

/**
 * Two hotels. o: { priced: [p1, p2], card?, anchor, place, notes } where p is hotelPrice()'s answer for
 * each (in the same order as s1, s2): { total, price, nights } or { unpriced }. card(s): the page's own
 * hotel card (same text as the cards above); else hotelCard(s, anchor, place, notes).
 */
export function compareHotels(s1, s2, o = {}) {
  const pr = o.priced || [{}, {}];
  const both = cpPriceOrder([
    { s: s1, p: pr[0] || {}, total: pr[0] && !pr[0].unpriced ? pr[0].total : null },
    { s: s2, p: pr[1] || {}, total: pr[1] && !pr[1].unpriced ? pr[1].total : null },
  ]).map((x) => ({ ...x, card: o.card ? o.card(x.s) : hotelCard(x.s, o.anchor, o.place, o.notes || {}) }));
  const [a, b] = both;
  const priceText = (x) => (x.p.unpriced ? (UNPRICED_TEXT[x.p.unpriced] || 'Not priced for these dates.') : `${x.p.price} for ${cpPlural(x.p.nights, 'night')}`);
  const names = cpNames(a.card.name, b.card.name, a.p.price, b.p.price);
  const rating = (c) => `${c.rating}${c.reviews ? ` (${c.reviews})` : ''}`;
  const area = (c) => [c.district, c.area_note ? `${c.area_note} (AI summary)` : ''].filter(Boolean).join(' · ') || 'Not listed';
  const dp = cpFinite(a.total) && cpFinite(b.total) ? b.total - a.total : null;
  const ra = a.s.review && cpFinite(a.s.review.score10) ? a.s.review.score10 : null;
  const rb = b.s.review && cpFinite(b.s.review.score10) ? b.s.review.score10 : null;
  const dr = ra !== null && rb !== null ? Math.round((rb - ra) * 10) / 10 : 0;
  const ma = anchorMinutes(a.s);
  const mb = anchorMinutes(b.s);
  const dw = cpFinite(ma.min) && cpFinite(mb.min) && ma.mode === mb.mode ? mb.min - ma.min : 0;
  const dst = cpFinite(a.s.stars) && cpFinite(b.s.stars) ? b.s.stars - a.s.stars : 0;
  const rows = [
    cpRow('Price for the stay', [priceText(a), priceText(b)], { matters: true, delta: cpSigned(dp, fmtMoney) }),
    cpRow('Class', [a.card.stars, b.card.stars], { matters: true, delta: cpSigned(dst, (x) => `${x}★`) }),
    cpRow('Rating', [rating(a.card), rating(b.card)], { matters: true, delta: cpSigned(dr, (x) => x.toFixed(1)) }),
    cpRow(a.card.spread ? 'Where it is' : 'Walk or transit', [a.card.walk || 'Not listed', b.card.walk || 'Not listed'], { matters: true, delta: cpSigned(dw, (x) => `${x} min`) }),
    cpRow('Area', [area(a.card), area(b.card)]),
    cpRow('Cancellation', [a.card.cancel, b.card.cancel], { matters: true }),
  ];
  const parts = [
    dp ? cpPriceWords(dp) : '',
    dr ? `rated ${Math.abs(dr).toFixed(1)} ${dr > 0 ? 'higher' : 'lower'}` : '',
    dw ? `${Math.abs(dw)} min ${dw < 0 ? 'closer' : 'farther'}` : '',
  ].filter(Boolean);
  const diff = parts.length ? `${names[1]}: ${parts.join(', ')} than ${names[0]}` : (dp === null ? 'One of these has no price for these dates' : 'Same price, rating and distance');
  return {
    kind: 'hotel',
    cols: [{ id: a.s.id, name: names[0] }, { id: b.s.id, name: names[1] }],
    rows,
    diff,
    price_delta: dp,
  };
}
