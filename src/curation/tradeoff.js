// ============================================================================
// THE TRADE-OFF LINE (approved backlog 5; roadmap #2 for the plans)
//
// One quiet, code-built line on each option against the cheapest option in its group (a step's
// flight cards, one leg's, one city's hotel cards, the three plans):
//
//   "+$106 · 4 h 15 m less travel"         "+$160 · 5★, rated 9.4, 6 min closer"
//   "−$80 · 1 stop, arrives 9:40 pm"        "+$408 · 4★, rated 9.2, 10 min closer to Chiado · same flight"
//
// The cheapest says nothing. Every number comes from the two options (a price difference, a cabin,
// stops, travel time, a clock time, a class, a rating, walk minutes); only what differs is named, at
// most TRADE_MAX facts, the most decision-relevant first: the price, then what it buys (cabin, stops,
// travel time, the hours; class, rating, the walk, free cancellation). Plain code, no model, no call.
// An AI line beside it stays only when it agrees (aiFits); on a conflict the code line wins.
// ============================================================================

import { fmtMoney, fmtDuration, fmtTime } from './time.js';
import { CABIN_WORDS, flightCabinKey } from './cabin-label.js';

/** Facts named after the price, at most. */
export const TRADE_MAX = 3;
/** Travel time that counts as a difference, in minutes (the plans' line used 10 since roadmap #2). */
export const TRADE_MIN_TRAVEL = 10;
/** Hours of the day: the same defaults as rank.js RANK_DEFAULTS (red_eye_from, red_eye_to, good_times_from). */
export const TRADE_HOURS = { night_from: 21, night_to: 5, early_to: 8 };

const trFin = (n) => typeof n === 'number' && Number.isFinite(n);
const TR_CABIN_RANK = { economy: 0, premium_economy: 1, business: 2, first: 3 };
const trStops = (f) => (f.directions || []).reduce((t, d) => t + (d.stops || 0), 0);
const trJourney = (f) => (trFin(f.journey_total_min) ? f.journey_total_min : (f.directions || []).reduce((t, d) => t + (d.journey_min || 0), 0));
const trScore = (s) => (s && s.review && trFin(s.review.score10) ? s.review.score10 : null);
const trStars = (s) => (s && trFin(s.stars) ? s.stars : null);
const trFree = (s) => Boolean(s && s.cancellation && s.cancellation.free === true);
/** The walk the card shows (present.js anchorMinutes): the walk when shown, else the time to the anchor and how. */
const trWalk = (s) => (s.walk_shown ? { min: s.walk_min, mode: 'walk' } : { min: s.minutes_to_anchor, mode: s.anchor_mode || 'walk' });
/** Stops as the card counts them, per direction: "1 stop" (one way), "1 stop each way", "1 stop out, nonstop back". */
function trStopsWord(f) {
  const word = (n) => (n === 0 ? 'nonstop' : `${n} stop${n === 1 ? '' : 's'}`);
  const ds = (f.directions || []).map((d) => d.stops || 0);
  if (ds.length < 2) return word(ds[0] || 0);
  if (ds.every((x) => x === ds[0])) return ds[0] === 0 ? 'nonstop' : `${word(ds[0])} each way`;
  return `${word(ds[0])} out, ${word(ds[ds.length - 1])} back`;
}
/** A local time's part of the day: night (a red-eye's hours), early (before the good times), day. */
function trHourKind(local) {
  const h = Number(String(local || '').slice(11, 13));
  if (!/T\d\d:\d\d/.test(String(local || '')) || !trFin(h)) return null;
  if (h >= TRADE_HOURS.night_from || h < TRADE_HOURS.night_to) return 'night';
  return h < TRADE_HOURS.early_to ? 'early' : 'day';
}

/**
 * What a flight changes against the base flight, most relevant first: [{ k, dir, text }].
 * k: cabin | stops | travel | dep | arr; dir: the direction against the base (read by aiFits).
 * o: { brief, cabin (the option's cabin key, e.g. a plan's upgrade cabin), combined (say a round trip's
 * travel time is out + back, R30) }.
 */
export function flightTradeFacts(f, b, o = {}) {
  const out = [];
  const ck = o.cabin || flightCabinKey(f, o.brief);
  const bk = o.baseCabin || flightCabinKey(b, o.brief);
  if (ck !== bk && CABIN_WORDS[ck]) out.push({ k: 'cabin', dir: (TR_CABIN_RANK[ck] || 0) > (TR_CABIN_RANK[bk] || 0) ? 'higher' : 'lower', text: CABIN_WORDS[ck].toLowerCase() });
  const sf = trStops(f);
  const sb = trStops(b);
  if (sf !== sb) {
    const text = sf === 0 ? 'nonstop' : sb === 0 ? trStopsWord(f) : `${Math.abs(sb - sf)} ${sf < sb ? 'fewer' : 'more'} stop${Math.abs(sb - sf) === 1 ? '' : 's'}`;
    out.push({ k: 'stops', dir: sf < sb ? 'fewer' : 'more', text });
  }
  const saved = trJourney(b) - trJourney(f);
  if (trFin(saved) && Math.abs(saved) >= TRADE_MIN_TRAVEL) {
    const both = o.combined && (f.directions || []).length > 1 ? ', both ways combined' : '';
    out.push({ k: 'travel', dir: saved > 0 ? 'less' : 'more', text: `${fmtDuration(Math.abs(saved))} ${saved > 0 ? 'less' : 'more'} travel${both}` });
  }
  // The hours, only where the part of the day differs (a night or early start or arrival, or one avoided).
  const fd = f.directions || [];
  const bd = b.directions || [];
  for (const [k, word] of [['dep', 'departs'], ['arr', 'arrives']]) {
    fd.forEach((d, i) => {
      const x = bd[i];
      if (!x) return;
      const kf = trHourKind(d[k]);
      const kb = trHourKind(x[k]);
      if (!kf || !kb || kf === kb) return;
      out.push({ k, dir: kf, text: `${i > 0 ? 'back ' : ''}${word} ${fmtTime(d[k])}` });
    });
  }
  // Nothing else differs (live: three TAP nonstops at one price): the departure is what tells them apart.
  if (!out.length) {
    fd.forEach((d, i) => {
      const x = bd[i];
      if (x && d.dep && x.dep && String(d.dep).slice(11, 16) !== String(x.dep).slice(11, 16)) out.push({ k: 'dep', dir: trHourKind(d.dep) || 'day', text: `${i > 0 ? 'back ' : ''}departs ${fmtTime(d.dep)}` });
    });
  }
  return out;
}

/**
 * What a stay changes against the base stay, most relevant first: class, rating, the walk, free
 * cancellation. o: { anchor (named in the plans' line: "closer to Chiado") }.
 */
export function stayTradeFacts(s, b, o = {}) {
  const out = [];
  const st = trStars(s);
  const sb = trStars(b);
  if (st !== null && st !== sb) out.push({ k: 'stars', dir: sb === null || st > sb ? 'higher' : 'lower', text: `${st}★` });
  const r = trScore(s);
  const rb = trScore(b);
  if (r !== null && (rb === null || r.toFixed(1) !== rb.toFixed(1))) out.push({ k: 'rating', dir: rb === null || r > rb ? 'higher' : 'lower', text: `rated ${r.toFixed(1)}` });
  const w = trWalk(s);
  const wb = trWalk(b);
  // RESORT-1: on a spread-out trip each stay is measured to its own beach: no minutes compared.
  if (!s.near_area && trFin(w.min) && trFin(wb.min) && w.mode === wb.mode && Math.round(w.min) !== Math.round(wb.min)) {
    const d = Math.round(wb.min) - Math.round(w.min);
    out.push({ k: 'walk', dir: d > 0 ? 'closer' : 'farther', text: `${Math.abs(d)} min ${d > 0 ? 'closer' : 'farther'}${o.anchor ? ` ${d > 0 ? 'to' : 'from'} ${o.anchor}` : ''}` });
  }
  if (trFree(s) !== trFree(b)) out.push({ k: 'cancel', dir: trFree(s) ? 'free' : 'not_free', text: trFree(s) ? 'free cancellation' : 'no free cancellation' });
  return out;
}

/** "+$106", "−$80", or "Same price" (a difference under half a dollar). */
export function tradePriceText(delta) {
  const d = Math.round(delta);
  return d === 0 ? 'Same price' : `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))}`;
}

/**
 * The line from its parts. groups: [{ name, facts }] in the order they read (a plan's flight, then its
 * stay; a 2-city plan's legs, then its cities). At most `max` facts in all, taken in turn from each
 * group (each group's most relevant first), so a plan that changes both parts names both.
 * → { line, pieces, delta, price, facts: [{ k, dir, text, part }], same }.
 */
export function tradeOf(delta, groups, same = null, max = TRADE_MAX) {
  const take = groups.map(() => 0);
  let left = max;
  for (let round = 0; left > 0; round++) {
    let any = false;
    groups.forEach((g, i) => {
      if (left > 0 && g.facts.length > round) { take[i]++; left--; any = true; }
    });
    if (!any) break;
  }
  const kept = groups.map((g, i) => ({ name: g.name || '', facts: g.facts.slice(0, take[i]) })).filter((g) => g.facts.length);
  const price = tradePriceText(delta);
  // The line in pieces, each with its own separator: a card too narrow for all of them drops the last
  // whole pieces (the least relevant), never half a word (styles.css .mtrade).
  const pieces = [price, ...kept.flatMap((g) => g.facts.map((x, i) => `${i ? ', ' : ` · ${g.name ? `${g.name}: ` : ''}`}${x.text}`)), ...(same ? [` · same ${same}`] : [])];
  return { line: pieces.join(''), pieces, delta: Math.round(delta), price, facts: kept.flatMap((g) => g.facts.map((x) => ({ ...x, part: g.name }))), same };
}

/** One flight against the base flight of its group (null for the base itself: the cheapest says nothing). */
export function flightTrade(f, base, o = {}) {
  if (!f || !base || f.id === base.id || !trFin(f.total) || !trFin(base.total)) return null;
  return tradeOf((trFin(o.price) ? o.price : f.total) - (trFin(o.basePrice) ? o.basePrice : base.total), [{ name: '', facts: flightTradeFacts(f, base, o) }]);
}

/** One stay against the base stay of its group; o.price / o.basePrice: the totals for the dates shown. */
export function stayTrade(s, base, o = {}) {
  if (!s || !base || s.id === base.id) return null;
  const p = trFin(o.price) ? o.price : s.total;
  const pb = trFin(o.basePrice) ? o.basePrice : base.total;
  if (!trFin(p) || !trFin(pb)) return null;
  return tradeOf(p - pb, [{ name: '', facts: stayTradeFacts(s, base, o) }]);
}

/**
 * The trade-offs of one group of options (the cards drawn together): the base is the cheapest option
 * that passes every check, else the cheapest priced one. items: [{ offer, total, ok }] (total: the price
 * shown, ok: passes every check). o.baseId: the card the page already calls the cheapest ("Cheapest",
 * "Best value"), so a tie never puts the silent line on another card; else ties go to the shorter journey
 * (flights) or the better rating (stays), then the id. → Map(offer id → trade | null); the base and
 * unpriced options are null.
 */
export function groupTrades(items, kind, o = {}) {
  const out = new Map();
  const priced = items.filter((x) => x && x.offer && trFin(x.total));
  const pool = priced.some((x) => x.ok) ? priced.filter((x) => x.ok) : priced;
  const tie = (a, b) => (kind === 'flight' ? trJourney(a.offer) - trJourney(b.offer) : (trScore(b.offer) ?? -1) - (trScore(a.offer) ?? -1)) || String(a.offer.id).localeCompare(String(b.offer.id));
  const sorted = [...pool].sort((a, b) => a.total - b.total || tie(a, b));
  const named = o.baseId !== undefined ? pool.find((x) => x.offer.id === o.baseId) : null;
  const base = (named && named.total === (sorted[0] || {}).total ? named : sorted[0]) || null;
  for (const x of items) {
    if (!x || !x.offer) continue;
    if (!base || !trFin(x.total) || x.offer.id === base.offer.id) { out.set(x.offer.id, null); continue; }
    const t = kind === 'flight'
      ? flightTrade(x.offer, base.offer, { ...o, price: x.total, basePrice: base.total })
      : stayTrade(x.offer, base.offer, { ...o, price: x.total, basePrice: base.total });
    out.set(x.offer.id, t);
  }
  return out;
}

/** A 1-city plan against Lowest price: its flight, then its stay ("same flight" / "same stay" when shared). */
export function planTrade(plan, base, brief) {
  const sameFlight = plan.flight.id === base.flight.id;
  const sameStay = plan.stay.id === base.stay.id;
  const groups = [
    { name: '', facts: sameFlight ? [] : flightTradeFacts(plan.flight, base.flight, { brief, cabin: plan.cabin, combined: true }) },
    { name: '', facts: sameStay ? [] : stayTradeFacts(plan.stay, base.stay, { anchor: brief && brief.anchor && brief.anchor.value }) },
  ];
  return tradeOf(plan.total - base.total, groups, sameFlight ? 'flight' : sameStay ? 'stay' : null);
}

/**
 * A 2-city plan against Lowest price, per leg and per city: "+$612 · Lisbon: 5★, rated 9.4 · Porto: 3 min
 * closer to Ribeira · same flights". names: { legs: [name], cities: [name], anchors: [anchor] }.
 */
export function multiPlanTrade(plan, base, names, brief) {
  const fl = plan.flights.map((f, i) => ({ name: names.legs[i], facts: f.id === base.flights[i].id ? [] : flightTradeFacts(f, base.flights[i], { brief }) }));
  const st = plan.stays.map((s, i) => ({ name: names.cities[i], facts: s.id === base.stays[i].id ? [] : stayTradeFacts(s, base.stays[i], { anchor: (names.anchors || [])[i] }) }));
  const same = plan.flights.every((f, i) => f.id === base.flights[i].id) ? 'flights' : plan.stays.every((s, i) => s.id === base.stays[i].id) ? 'stays' : null;
  return tradeOf(plan.total - base.total, [...fl, ...st], same);
}

// ---- The AI line beside it ---------------------------------------------------------------------

/** Numbers as written in a text ("$3,008" → 3008, "8.7" → 8.7, "9 min" → 9). */
export function tradeNumbers(text) {
  return (String(text).match(/\d+(?:[.,]\d+)*/g) || []).map((s) => Number(s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.')));
}

// Words that say the other way of each fact (a check on what the AI line claims, not a reading of the traveler).
const TR_AGAINST = {
  stops: { fewer: /\b(more stops|extra stops?|longer layovers?)\b/, more: /\b(nonstop|non-stop|direct|fewer stops)\b/ },
  travel: { less: /\b(longer|slower|more travel)\b/, more: /\b(faster|shorter|quicker|less travel)\b/ },
  walk: { closer: /\b(farther|further|more walking)\b/, farther: /\b(closer|nearer|less walking)\b/ },
  stars: { higher: /\b(lower class|fewer stars|simpler)\b/, lower: /\b(higher class|more stars|more luxurious|fancier)\b/ },
  rating: { higher: /\b(lower[- ]rated|worse reviews)\b/, lower: /\b(better[- ]rated|higher[- ]rated|top[- ]rated|best[- ]rated|better reviews)\b/ },
  cabin: { higher: /\b(lower cabin|basic economy)\b/, lower: /\b(upgrade|better cabin|roomier seats)\b/ },
  cancel: { free: /\b(no free cancellation|non-?refundable)\b/, not_free: /\b(free cancellation|refundable)\b/ },
};

/**
 * May an AI line stand beside the code-built trade-off? No when it says the price goes the other way,
 * calls a changed part "same" (or a same part changed), says the other way of a fact the line names
 * (fewer stops, less travel, closer, a higher class or rating, free cancellation), or has a number the
 * line doesn't. The code line wins: the caller drops a line that doesn't fit.
 */
export function aiFits(line, t, o = {}) {
  if (!line || !t) return false;
  const l = String(line).toLowerCase();
  if (t.delta > 0 && /\b(cheaper|saves?|saving|less expensive|costs? less|lower (price|total))\b/.test(l)) return false;
  if (t.delta < 0 && /\b(pricier|more expensive|costs? more|extra cost|higher (price|total))\b/.test(l)) return false;
  if (t.delta === 0 && /\b(cheaper|pricier|more expensive|costs? (more|less)|saves?)\b/.test(l)) return false;
  const sameFlight = t.same === 'flight' || t.same === 'flights';
  const sameStay = t.same === 'stay' || t.same === 'stays';
  if (!sameFlight && /\bsame flights?\b/.test(l)) return false;
  if (!sameStay && /\bsame (stays?|hotels?)\b/.test(l)) return false;
  if (sameFlight && /\b(another|different|other|faster|shorter|nonstop) flights?\b/.test(l)) return false;
  if (sameStay && /\b(another|different|other|better|closer|nicer) (stays?|hotels?)\b/.test(l)) return false;
  for (const f of t.facts || []) {
    const re = TR_AGAINST[f.k] && TR_AGAINST[f.k][f.dir];
    if (re && re.test(l)) return false;
  }
  // o.numbers false (approved item 6: an arrangement's reason, its numbers already checked against the card's own
  // facts): only the contradictions above count.
  if (o.numbers === false) return true;
  const ok = new Set(tradeNumbers(t.line));
  return tradeNumbers(line).every((n) => ok.has(n));
}
