// ============================================================================
// PICKS AND LISTS (decision #74, Kamal round 9): "keep the fastest, the
// cheapest, and the recommendation separate … show many options while making
// the decision easy and not overwhelming."
//
//   rankWeights(brief, opts)            → the Recommended weights for this trip
//   flightPicks(flights, brief, opts)   → up to 3 cards: Recommended / Cheapest / Fastest
//                                          (fallbacks Nonstop, Best times), each with a reason
//   hotelPicks(stays, brief, opts)      → up to 3 cards: Recommended / Best value / Top rated
//                                          (or Closest when walkability was stressed)
//   flightListView / hotelListView      → the "See all N" list: sort, filter chips, Show more,
//                                          and a bottom group for offers missing a check or a price
//
// Plain code over offers already found: no call, no model. Every number in a
// reason line comes from the offers themselves (a total, a difference of two
// totals, a journey time, a rating, a walk time); the labels are built here,
// never by the AI layout.
//
// #57 (no hard rules): the weights below are DEFAULTS only. The traveler's
// reading (the Claude intake, brief.prefs and brief.toggles) moves them:
// upgrade_interest or a luxury trip → time counts more; a budget trip → price
// counts more; a family → stops count more; a stressed walk, class or rating
// → that fit counts more. The weights only order the options; prices and the
// checks stay facts.
// ============================================================================

import { fmtMoney, fmtDuration, fmtTime, earlyStartMin, EASY_START_FROM } from './time.js';
import { isNearMiss, usableOffer } from './options.js';
import { pwFlightSig } from './price-watch.js';
import { walkLimit, pickableStays, tierCost, hasScore } from './checks.js';
import { inSpread, styleSpread } from './style.js';
import { profileRank } from './profile.js';

/** Defaults the reading moves (see rankWeights). Per traveler for flights; hotels in shares of the pool's median price. */
export const RANK_DEFAULTS = {
  flight: {
    hour_usd: 25, // what one traveler's extra hour in transit is worth, in dollars
    stop_usd: 40, // the cost of one more stop, per traveler
  },
  hotel: {
    fit_share: 0.25, // one full match (or miss) moves a hotel by 25% of the median stay price
    walk: 1, cls: 1, rating: 1, // relative weight of each fit
    min_reviews_top: 100, // "Top rated" needs at least this many reviews, so one 10/10 doesn't win
  },
  // Display filters, not readings of the traveler's words.
  red_eye_from: 21, red_eye_to: 5, // a departure from 9 pm to 5 am is a red-eye
  good_times_from: 8, // "Best times": every leg departs at 8 am or later, none a red-eye
  easy_start_from: EASY_START_FROM, // G3: only a tie-break between flights of the same price and score (no dawn check-out); the AI layout may say otherwise
  morning_to: 12, // "Morning departures": the outbound leaves before noon
  // Kamal: "is there a way to ensure the hotels are consistent?" A repeat of the same brief keeps
  // the last search's Recommended flight / hotel while it is still offered and passes every check,
  // unless a new one beats it clearly: its score is lower by more than this share of the kept
  // option's price. A default (#57); 0 turns stickiness off.
  sticky_margin: 0.08,
};

export const LIST_STEP = 10; // rows shown, then "Show 10 more"

const finite = (n) => Number.isFinite(n);
const priced = (o) => o && finite(o.total);
const passes = (o) => (o.failures || []).length === 0;
const partyOf = (brief) => (brief && brief.travelers ? (brief.travelers.adults || 0) + ((brief.travelers.children || []).length) : 1) || 1;
const hourOf = (local) => Number(String(local).slice(11, 13));
const stopsOf = (f) => (f.directions || []).reduce((t, d) => t + (d.stops || 0), 0);
const journeyOf = (f) => (finite(f.journey_total_min) ? f.journey_total_min : (f.directions || []).reduce((t, d) => t + (d.journey_min || 0), 0));
const rkRating = (s) => (hasScore(s) ? s.review.score10 : null);
const walkOf = (s) => (finite(s.walk_min) ? s.walk_min : finite(s.minutes_to_anchor) ? s.minutes_to_anchor : null);
const rkStars = (s) => (finite(s.stars) ? s.stars : null);

/** A flight's identity across runs (Ignav ids change each search): airline, cabin and times. */
export const flightKey = (f) => pwFlightSig(f) || String(f.id);
/** A hotel's identity across runs: the source's hotel id, else the offer id. */
export const hotelKey = (s) => (s.hotel_id && s.hotel_id !== 'missing' ? String(s.hotel_id) : String(s.id));
const byKey = (keyOf) => (a, b) => keyOf(a).localeCompare(keyOf(b));

/**
 * Stickiness: the option to label Recommended. `ranked` is sorted best first; `prior` the key the
 * last search of this brief recommended. The prior keeps the slot while it is in the pool and the
 * best is not ahead by more than sticky_margin × the prior's price. Same input → same answer.
 */
export function stickyBest(ranked, sc, keyOf, prior, margin = RANK_DEFAULTS.sticky_margin) {
  const best = ranked[0];
  if (!best || !prior || !(margin > 0)) return { offer: best, held: false };
  const kept = ranked.find((o) => keyOf(o) === prior);
  if (!kept) return { offer: best, held: false };
  if (kept === best) return { offer: best, held: true };
  const ahead = sc(kept) - sc(best);
  return ahead <= margin * Math.abs(kept.total) ? { offer: kept, held: true } : { offer: best, held: false };
}

/** The fits the Recommended score reads, from the result and the brief (the page and the server use the same). */
export function rankOptsFor(result, brief, config) {
  const cfg = (result && result.effective_config) || config;
  const emph = (result && result.layout && result.layout.emphasis) || [];
  return {
    walkMax: config ? walkLimit(brief, config) : undefined,
    minReview: cfg && cfg.stay_checks ? cfg.stay_checks.S2_min_score_out_of_10 : undefined,
    walkStressed: emph.includes('walk'),
    emphasis: emph, // decision #75: the shelves' order reads the layout's emphasis too
  };
}

/** Same hotel across stay windows: the offer id, else the source's hotel id. */
export function sameHotel(a, b) {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  const ka = a.hotel_id && a.hotel_id !== 'missing';
  return Boolean(ka && a.hotel_id === b.hotel_id && a.source === b.source);
}

/**
 * Kamal: "See all 331 hotels" from 200 hotels: each room rate was its own row. One row per hotel:
 * its cheapest offer that passes every check, else its cheapest offer. `keep` (the selected offer)
 * stands for its hotel when given.
 */
export function onePerHotel(stays, keep = null) {
  const best = new Map();
  const keyOf = (s) => (s.hotel_id && s.hotel_id !== 'missing' ? `${s.source}|${s.hotel_id}` : s.id);
  const rankOf = (s) => [(s.failures || []).length ? 1 : 0, Number.isFinite(s.total) ? s.total : Infinity];
  for (const s of stays) {
    const k = keyOf(s);
    const cur = best.get(k);
    if (keep && s.id === keep.id) { best.set(k, s); continue; }
    if (cur && keep && cur.id === keep.id) continue;
    if (!cur) { best.set(k, s); continue; }
    const [a1, a2] = rankOf(s); const [b1, b2] = rankOf(cur);
    if (a1 < b1 || (a1 === b1 && a2 < b2)) best.set(k, s);
  }
  return [...best.values()];
}

/**
 * The Recommended weights for this trip: the defaults, moved by what the reading set.
 * opts.walkStressed: the traveler stressed walkability (the walk toggle or pref, or the layout's emphasis).
 */
export function rankWeights(brief, opts = {}) {
  const b = brief || {};
  const p = b.prefs || {};
  const t = b.toggles || {};
  const hc = t.hotel_class || {};
  const cabin = b.cabin && b.cabin.value;
  const luxury = (hc.on && hc.min_stars >= 5) || cabin === 'business' || cabin === 'first';
  const budgetTrip = Boolean(hc.budget);
  const family = Boolean(b.travelers && (b.travelers.children || []).length);
  const f = { ...RANK_DEFAULTS.flight };
  const h = { ...RANK_DEFAULTS.hotel };
  if ((p.upgrade_interest && p.upgrade_interest.value === true) || luxury) f.hour_usd *= 2;
  if (budgetTrip) f.hour_usd *= 0.5;
  if (family) f.stop_usd *= 2;
  const walkStressed = Boolean(opts.walkStressed || (t.walkable && t.walkable.on) || p.walk_max_min);
  if (walkStressed) h.walk *= 1.5;
  if (hc.on) h.cls *= 1.5;
  if (p.min_review) h.rating *= 1.5;
  if (budgetTrip) h.fit_share *= 0.5;
  if (luxury) h.fit_share *= 1.5;
  // PROFILE-1 (spec §3): the traveler's saved priorities scale the components (1st ×2.0, 2nd ×1.6, 3rd ×1.3) and the
  // budget style scales price. Hard filters stay the trip's; only Recommended (and its order) moves.
  const rank = opts.profile ? profileRank(opts.profile) : null;
  let price = 1;
  if (rank) {
    const m = rank.mult;
    price = rank.price;
    f.hour_usd *= m.comfort;
    f.stop_usd *= m.nonstop;
    h.rating *= m.rating;
    h.walk *= m.location;
    h.cls *= m.comfort;
    h.cancel = rank.order.includes('flexibility') ? 0.5 * m.flexibility : 0;
  }
  return { flight: f, hotel: h, walkStressed, party: partyOf(b), price, ...(rank ? { rank } : {}) };
}

// ---- Flights -----------------------------------------------------------------------------

/** Lower is better: the total, plus the time over the fastest, plus the stops, in dollars. */
export function flightScore(f, w, fastest) {
  return (w.price || 1) * f.total + w.flight.hour_usd * w.party * Math.max(0, journeyOf(f) - fastest) / 60 + w.flight.stop_usd * w.party * stopsOf(f);
}

export const isRedEye = (d) => { const h = hourOf(d.dep); return h >= RANK_DEFAULTS.red_eye_from || h < RANK_DEFAULTS.red_eye_to; };
const goodTimes = (f) => f.directions.every((d) => !isRedEye(d) && hourOf(d.dep) >= RANK_DEFAULTS.good_times_from);
/** Audit 5: stops per direction, "1 stop each way" / "1 stop out, nonstop back" / "nonstop" (one way). */
const stopsWord1 = (n) => (n === 0 ? 'nonstop' : `${n} stop${n === 1 ? '' : 's'}`);
const rkStopsWord = (f) => {
  const ds = (f.directions || []).map((d) => d.stops || 0);
  if (ds.length < 2) return stopsWord1(ds[0] || 0);
  if (ds.every((x) => x === ds[0])) return ds[0] === 0 ? 'nonstop both ways' : `${stopsWord1(ds[0])} each way`;
  return `${stopsWord1(ds[0])} out, ${stopsWord1(ds[ds.length - 1])} back`;
};
// Audit 1: a reason names the other pick by its own label ("Cheapest", "Best value"), never a plan name.
const moreThan = (a, b, what) => (a.total === b.total ? `the same price as ${what}` : `${fmtMoney(Math.abs(a.total - b.total))} ${a.total > b.total ? 'more' : 'less'} than ${what}`);
/** Audit 5: each direction's own journey, "16 h 20 m · 17 h 19 m" (never the out + back sum on screen). */
export const journeyPerDirection = (f) => {
  const ds = (f.directions || []).filter((d) => Number.isFinite(d.journey_min));
  return ds.length ? ds.map((d) => fmtDuration(d.journey_min)).join(' · ') : fmtDuration(journeyOf(f));
};

/** The flights the picks choose from: priced and passing; when none pass, the near misses (closest: true). */
function flightPool(flights, brief) {
  const list = (flights || []).filter(priced);
  const pass = list.filter(passes);
  if (pass.length) return { pool: pass, closest: false };
  const near = list.filter((f) => isNearMiss(f, brief));
  // NOPLAN-1: no near miss either: the only flights found (each card says what it misses), never an empty step.
  return { pool: near.length ? near : list.filter(usableOffer), closest: true, only: !near.length };
}

/** "$118 more than Cheapest · 5 h 00 m faster": the price trade, then the bigger of the time and stops differences. */
function recFlightReason(rec, cheap, w) {
  const party = w.party;
  const dt = journeyOf(cheap) - journeyOf(rec);
  const ds = stopsOf(cheap) - stopsOf(rec);
  // The price is the trade, so it always shows; then the bigger of the time and stops differences; then the stops.
  const others = [
    { k: 'time', v: Math.abs(dt) * w.flight.hour_usd * party / 60, text: dt ? `${fmtDuration(Math.abs(dt))} ${dt > 0 ? 'faster' : 'slower'}` : '' },
    { k: 'stops', v: Math.abs(ds) * w.flight.stop_usd * party, text: ds ? `${Math.abs(ds)} ${ds > 0 ? 'fewer' : 'more'} stop${Math.abs(ds) === 1 ? '' : 's'}` : '' },
  ].filter((d) => d.text && d.v > 0).sort((x, y) => y.v - x.v);
  // The card shows its times and stops below; the reason names only the trade against Cheapest.
  const parts = [moreThan(rec, cheap, 'Cheapest')];
  if (others[0]) parts.push(others[0].text);
  return parts.join(' · ');
}

/**
 * Up to 3 flight cards: { offer, labels, reason }. A flight holding two labels shows both, and
 * the third slot goes to Nonstop (when one exists), else Best times. opts: { walkStressed } (unused here).
 */
export function flightPicks(flights, brief, opts = {}) {
  const w = opts.weights || rankWeights(brief, opts);
  const { pool, closest, only = false } = flightPool(flights, brief);
  if (!pool.length) return { picks: [], closest, only, weights: w };
  const fastestJ = Math.min(...pool.map(journeyOf));
  const sc = (f) => flightScore(f, w, fastestJ);
  // Ties broken by the flight's identity (airline and times), never by the order the source sent.
  const tie = byKey(flightKey);
  const byScore = [...pool].sort((a, b) => sc(a) - sc(b) || a.total - b.total || earlyStartMin(a) - earlyStartMin(b) || tie(a, b));
  const cheap = [...pool].sort((a, b) => a.total - b.total || journeyOf(a) - journeyOf(b) || earlyStartMin(a) - earlyStartMin(b) || tie(a, b))[0];
  const fast = [...pool].sort((a, b) => journeyOf(a) - journeyOf(b) || a.total - b.total || tie(a, b))[0];
  // PROFILE-1: a profile's ranking isn't held to the last search's default pick (same profile, same answer).
  const sticky = stickyBest(byScore, sc, flightKey, w.rank ? undefined : opts.prior, opts.margin);
  const rec = sticky.offer;
  const cards = [];
  const add = (f, label) => {
    const c = cards.find((x) => x.offer.id === f.id);
    if (c) c.labels.push(label); else cards.push({ offer: f, labels: [label] });
  };
  add(rec, 'Recommended');
  add(cheap, 'Cheapest');
  add(fast, 'Fastest');
  if (cards.length < 3) {
    const taken = (f) => cards.some((c) => c.offer.id === f.id);
    const nonstop = byScore.find((f) => f.stops_max === 0 && !taken(f));
    if (nonstop) add(nonstop, 'Nonstop');
  }
  if (cards.length < 3) {
    const taken = (f) => cards.some((c) => c.offer.id === f.id);
    const best = byScore.find((f) => goodTimes(f) && !taken(f));
    if (best) add(best, 'Best times');
  }
  for (const c of cards) c.reason = flightReason(c, cheap, fast, w);
  return { picks: cards, closest, only, weights: w, score: sc, held: sticky.held, key: flightKey(rec) };
}

/**
 * North-star #6, part 2 (first results): what the page may show while the hotels are still being
 * checked: the Flights step's own cards (flightPicks over the same judged flights, with the options the
 * step reads before any layout), as plain JSON. pv: previewFlights / previewLeg's { flights, good }.
 * → { looked, passed, closest, picks: [{ offer, labels, reason }] }. No call; never a price we didn't get.
 */
export function firstFlights(pv, brief, config) {
  const fp = flightPicks(pv.flights, brief, rankOptsFor(null, brief, config));
  return { looked: pv.flights.length, passed: pv.good.length, closest: Boolean(fp.closest), picks: fp.picks.map((p) => ({ offer: p.offer, labels: [...p.labels], reason: p.reason || '' })) };
}

function flightReason(c, cheap, fast, w) {
  const f = c.offer;
  const L = c.labels;
  const why = L.includes('Recommended') && w.rank ? firstForYou(w.rank, flightFits(f)) : '';
  if (why) return `${why} · ${f.id === cheap.id ? 'Lowest total' : moreThan(f, cheap, 'Cheapest')}`;
  if (L.includes('Recommended') && f.id !== cheap.id) return recFlightReason(f, cheap, w);
  if (L.includes('Cheapest') && L.includes('Fastest')) return `Lowest total and the shortest journey · ${rkStopsWord(f)}`;
  if (L.includes('Cheapest')) return `Lowest total · ${rkStopsWord(f)}`;
  if (L.includes('Fastest')) {
    const dt = journeyOf(cheap) - journeyOf(f);
    return `Shortest journey${dt > 0 ? `, ${fmtDuration(dt)} faster` : ''} · ${moreThan(f, cheap, 'Cheapest')}`;
  }
  if (L.includes('Nonstop')) return `Nonstop${f.directions.length > 1 ? ' both ways' : ''} · ${moreThan(f, cheap, 'Cheapest')}`;
  const deps = f.directions.map((d, i) => `${fmtTime(d.dep)}${f.directions.length > 1 ? (i === 0 ? ' out' : ' back') : ''}`);
  return `Departs ${deps.join(' and ')} · ${moreThan(f, cheap, 'Cheapest')}`;
}

// ---- Hotels ------------------------------------------------------------------------------

const clamp = (x) => Math.max(-1, Math.min(1, x));

/**
 * Lower is better: the price, less what the fits earn (each miss costs). opts: { walkMax, minReview, unit }.
 * Fits: the class asked (when asked), the walk limit, the rating against the trip's minimum.
 */
export function hotelScore(s, w, opts) {
  const hc = (opts.brief && opts.brief.toggles && opts.brief.toggles.hotel_class) || {};
  const h = w.hotel;
  let fit = 0;
  const st = rkStars(s);
  if (hc.on) fit += st === null ? -h.cls / 2 : st >= hc.min_stars ? h.cls : -h.cls;
  const wk = walkOf(s);
  const lim = opts.walkMax || 15;
  if (!styleSpread(opts.brief)) fit += wk === null ? -h.walk / 2 : clamp((lim - wk) / lim) * h.walk; // RESORT-1: no centre to walk to
  const r = rkRating(s);
  const min = finite(opts.minReview) ? opts.minReview : 8;
  fit += r === null ? -h.rating : clamp((r - min) / Math.max(0.5, 10 - min)) * h.rating;
  if (h.cancel) fit += s.cancellation && s.cancellation.free === true ? h.cancel : -h.cancel / 2; // PROFILE-1: flexibility ranked
  return (w.price || 1) * s.total - opts.unit * fit;
}

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : 0; };
/**
 * Up to 3 hotel cards: { offer, labels, reason }, from the stays priced for one window.
 * opts: { walkMax, minReview, walkStressed }. The third is Top rated, or Closest when the walk was stressed.
 */
export function hotelPicks(stays, brief, opts = {}) {
  const w = opts.weights || rankWeights(brief, opts);
  const all = (stays || []).filter((s) => priced(s) && passes(s));
  if (!all.length) return { picks: [], weights: w };
  // RESORT-1: the picks come from the kind of stay the trip wants, while any passes; STAY-1: from the well-rated ones while
  // any fits. The whole list keeps the others after them (tierCost).
  const pool = pickableStays(all, brief);
  const spread = styleSpread(brief);
  const o = { ...opts, brief, ranked: pool.length < all.length, unit: median(pool.map((s) => s.total)) * w.hotel.fit_share };
  const sc = (s) => hotelScore(s, w, o);
  // Ties broken by hotel id, never by the order LiteAPI sent.
  const tie = byKey(hotelKey);
  const byScore = [...pool].sort((a, b) => sc(a) - sc(b) || a.total - b.total || tie(a, b));
  const value = [...pool].sort((a, b) => a.total - b.total || (rkRating(b) || 0) - (rkRating(a) || 0) || tie(a, b))[0];
  const rated = pool.filter((s) => rkRating(s) !== null && s.review.count >= w.hotel.min_reviews_top).sort((a, b) => rkRating(b) - rkRating(a) || a.total - b.total || tie(a, b))[0];
  const close = pool.filter((s) => walkOf(s) !== null).sort((a, b) => walkOf(a) - walkOf(b) || a.total - b.total || tie(a, b))[0];
  const sticky = stickyBest(byScore, sc, hotelKey, w.rank ? undefined : opts.prior, opts.margin);
  const cards = [];
  const add = (s, label) => {
    if (!s) return;
    const c = cards.find((x) => x.offer.id === s.id);
    if (c) c.labels.push(label); else cards.push({ offer: s, labels: [label] });
  };
  add(sticky.offer, 'Recommended');
  add(value, 'Best value');
  const third = spread ? [[rated, 'Top rated'], [null, 'Closest']] : w.walkStressed ? [[close, 'Closest'], [rated, 'Top rated']] : [[rated, 'Top rated'], [close, 'Closest']];
  add(third[0][0], third[0][1]);
  // The other of Top rated / Closest: a second label when it is a card already, else the third card when there is room.
  const other = third[1][0];
  if (other && (cards.some((c) => c.offer.id === other.id) || cards.length < 3)) add(other, third[1][1]);
  for (const c of cards) c.reason = hotelReason(c, value, w, o);
  return { picks: cards, weights: w, score: (s) => sc(s) + tierCost(s, brief), held: sticky.held, key: hotelKey(sticky.offer) };
}

/**
 * Audit 2: the card already shows class, rating, reviews, walk and cancellation, so the reason names
 * only the trade-off not shown there: what this hotel gives over Best value (in words) and its price
 * against Best value ("Closer and better rated · $50 more than Best value").
 */
function hotelReason(c, value, w, o) {
  const s = c.offer;
  const L = c.labels;
  const price = moreThan(s, value, 'Best value');
  const why = L.includes('Recommended') && w.rank ? firstForYou(w.rank, hotelFits(s, o)) : '';
  if (why) return `${why} · ${s.id === value.id ? 'Lowest price among the best fits' : price}`;
  if (L.includes('Recommended') && s.id !== value.id) {
    const h = w.hotel;
    const hc = (o.brief && o.brief.toggles && o.brief.toggles.hotel_class) || {};
    const lim = o.walkMax || 15;
    const min = finite(o.minReview) ? o.minReview : 8;
    const diffs = [];
    const r = rkRating(s); const rv = rkRating(value);
    if (r !== null && (rv === null || r > rv)) diffs.push({ k: 0, v: h.rating * (r - (rv === null ? min : rv)) / Math.max(0.5, 10 - min), text: 'better rated' });
    const wk = walkOf(s); const wv = walkOf(value);
    if (!inSpread(s) && wk !== null && (wv === null || wk < wv)) diffs.push({ k: 1, v: h.walk * ((wv === null ? lim * 2 : wv) - wk) / lim, text: 'closer' });
    const st = rkStars(s); const sv = rkStars(value);
    if (st !== null && (sv === null || st > sv)) diffs.push({ k: 2, v: h.cls * (hc.on ? 0.5 : 0.15) * (st - (sv || 0)), text: 'a higher class' }); // class counts most when asked
    const parts = diffs.sort((a, b) => b.v - a.v).slice(0, 2).sort((a, b) => a.k - b.k).map((d) => d.text);
    const gain = parts.length ? parts.join(' and ') : 'the best fit for what you asked';
    return `${gain.charAt(0).toUpperCase()}${gain.slice(1)} · ${price}`;
  }
  if (L.includes('Best value')) return o.ranked ? 'Lowest price among the best fits' : 'Lowest price that passes every check';
  if (L.includes('Top rated')) return `Highest rated · ${price}`;
  return `Closest · ${price}`;
}

// ---- PROFILE-1: "First for you: rating 9.3, 6 min to Chiado (your top two)" -------------------------

/** What a flight's own facts say for each priority it can answer (numbers from the offer only). */
function flightFits(f) {
  return { price: `${fmtMoney(f.total)} in all`, comfort: journeyPerDirection(f), nonstop: stopsOf(f) === 0 ? rkStopsWord(f) : '' };
}
/** What a hotel's own facts say for each priority it can answer. */
function hotelFits(s, o) {
  const r = rkRating(s);
  const wk = walkOf(s);
  const st = rkStars(s);
  const walk = finite(s.walk_min) && (s.walk_shown || !finite(s.minutes_to_anchor));
  return {
    price: `${fmtMoney(s.total)} in all`,
    rating: r !== null ? `rating ${r.toFixed(1)}` : '',
    location: wk !== null && !inSpread(s) ? `${wk} min${walk ? ' walk' : ''}${o && o.anchor ? ` to ${o.anchor}` : ''}` : '',
    comfort: st !== null ? `${st}★` : '',
    flexibility: s.cancellation && s.cancellation.free === true ? 'free cancellation' : '',
  };
}
/** The code-built line naming the priorities that put this card first: the top two the card has a fact for. */
function firstForYou(rank, fits) {
  const named = rank.order.map((k, i) => ({ k, i, t: fits[k] || '' })).filter((x) => x.t).slice(0, 2);
  if (!named.length) return '';
  const whose = named.length === 2 && named[0].i === 0 && named[1].i === 1 ? 'your top two' : named.length === 1 && named[0].i === 0 ? 'your top priority' : 'your priorities';
  return `First for you: ${named.map((x) => x.t).join(', ')} (${whose})`;
}

// ---- "See all N": sort, filter, show more, the bottom group --------------------------------

export const FLIGHT_SORTS = [['rec', 'Recommended'], ['price', 'Price'], ['duration', 'Duration'], ['depart', 'Departure time']];
export const FLIGHT_FILTERS = [['nonstop', 'Nonstop only'], ['max1', 'Max 1 stop'], ['morning', 'Morning departures'], ['noredeye', 'Hide red-eyes']];
export const HOTEL_SORTS = [['rec', 'Recommended'], ['price', 'Price'], ['rating', 'Rating'], ['walk', 'Walk']];
/** The walk chip names the traveler's own limit: "Under 15 min walk". */
export const hotelFilters = (walkMax) => [['five', '5★ only'], ['four', '4★+'], ['freecancel', 'Free cancellation'], ['walk', `Under ${walkMax} min walk`]];

const FLIGHT_TEST = {
  nonstop: (f) => f.stops_max === 0,
  max1: (f) => f.stops_max <= 1,
  morning: (f) => { const h = hourOf(f.directions[0].dep); return h >= RANK_DEFAULTS.red_eye_to && h < RANK_DEFAULTS.morning_to; },
  noredeye: (f) => !f.directions.some(isRedEye),
};

/** Flights matching every chip on. */
export function filterFlights(list, filters = []) {
  return list.filter((f) => filters.every((k) => !FLIGHT_TEST[k] || FLIGHT_TEST[k](f)));
}

/** Flights in a sort order (price unknown last). score: the Recommended score (lower first). */
export function sortFlights(list, sort, score) {
  const tp = (f) => (priced(f) ? f.total : Infinity);
  const by = {
    rec: (a, b) => (score && priced(a) && priced(b) ? score(a) - score(b) : tp(a) - tp(b)) || tp(a) - tp(b),
    price: (a, b) => tp(a) - tp(b) || journeyOf(a) - journeyOf(b),
    duration: (a, b) => journeyOf(a) - journeyOf(b) || tp(a) - tp(b),
    depart: (a, b) => String(a.directions[0].dep).localeCompare(String(b.directions[0].dep)) || tp(a) - tp(b),
  }[sort] || ((a, b) => tp(a) - tp(b));
  return [...list].sort(by);
}

/** Hotels matching every chip on. walkMax: the traveler's walk limit. */
export function filterHotels(list, filters = [], walkMax = 15) {
  const t = {
    five: (s) => rkStars(s) === 5,
    four: (s) => rkStars(s) !== null && rkStars(s) >= 4,
    freecancel: (s) => Boolean(s.cancellation && s.cancellation.free === true),
    walk: (s) => walkOf(s) !== null && walkOf(s) <= walkMax,
  };
  return list.filter((s) => filters.every((k) => !t[k] || t[k](s)));
}

/** Hotels in a sort order (unknowns last). */
export function sortHotels(list, sort, score) {
  const tp = (s) => (priced(s) ? s.total : Infinity);
  const by = {
    rec: (a, b) => (score && priced(a) && priced(b) ? score(a) - score(b) : tp(a) - tp(b)) || tp(a) - tp(b),
    price: (a, b) => tp(a) - tp(b),
    rating: (a, b) => (rkRating(b) === null ? -1 : rkRating(b)) - (rkRating(a) === null ? -1 : rkRating(a)) || tp(a) - tp(b),
    walk: (a, b) => (walkOf(a) === null ? Infinity : walkOf(a)) - (walkOf(b) === null ? Infinity : walkOf(b)) || tp(a) - tp(b),
  }[sort] || ((a, b) => tp(a) - tp(b));
  return [...list].sort(by);
}

/**
 * The list one "See all" shows: { main, missed, count, matching }. main: priced and passing;
 * missed: the rest (a check missed, or no price), always after main. Both filtered and sorted;
 * `shown` counts across both. ok(o): is the offer in the main group (default: priced and passing).
 */
export function listView(all, { sort = 'rec', filters = [], shown = LIST_STEP } = {}, kind = 'flight', { score, walkMax, ok } = {}) {
  const good = ok || ((o) => priced(o) && passes(o));
  const filt = kind === 'flight' ? (l) => filterFlights(l, filters) : (l) => filterHotels(l, filters, walkMax);
  const srt = kind === 'flight' ? (l) => sortFlights(l, sort, score) : (l) => sortHotels(l, sort, score);
  const main = srt(filt(all.filter(good)));
  const missed = srt(filt(all.filter((o) => !good(o))));
  const rows = [...main, ...missed].slice(0, shown);
  return { main: rows.filter((o) => main.includes(o)), missed: rows.filter((o) => missed.includes(o)), count: all.length, matching: main.length + missed.length, more: Math.max(0, main.length + missed.length - shown) };
}
