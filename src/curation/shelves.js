// ============================================================================
// HOTEL SHELVES (decision #75, Kamal round 10): "if you receive all hotels with
// one API call, why show only 3 options? Show more, but organized and
// categorized so the user is not overwhelmed."
//
//   readingSignals(brief, opts)        → how strongly the reading asks for each theme (0..1)
//   hotelShelves(pool, brief, opts)    → 3–5 shelves: { key, label, sub, count, cards, sort }
//   shelfTest(key, pool, opts)         → the shelf's membership test, for "See all" pre-filtered
//   shelfLabel(key, opts)              → the shelf's name ("5★ luxury", "Closest to Baixa")
//   shelfMembers(key, pool, brief, o)  → decision #80: every hotel of one category, in its order
//
// Plain code over the stays already priced for one window (onePerHotel of the window's
// stays): no call, no model. Every label and number is built here from the offers
// (stars, ratings, review counts, minutes, totals) or the brief (the budget figure).
//
// #57 (no hard rules): WHICH shelves show and in WHAT ORDER follows the traveler's
// reading: the structured fields the Claude intake already filled (toggles, prefs,
// party, budget) and the AI layout's emphasis. Nothing here reads the traveler's raw
// words. The weights in SHELF_TABLE are defaults; the reading moves them.
// ============================================================================

import { fmtMoney } from './time.js';
import { hasScore, wellRated } from './checks.js';
import { styleWant, styleFits, styleFirst, styleLabel, styleFirm } from './style.js';

/** Cards per shelf, shelves per city, the fewest hotels a shelf needs, shelves one hotel may sit on. */
export const SHELF_MAX_CARDS = 6;
/** Decision #80: a category shows this many hotels, then "Show 6 more". */
export const CATEGORY_STEP = 6;
export const SHELF_MAX = 5;
export const SHELF_MIN_CARDS = 3;
export const SHELF_MAX_PER_HOTEL = 2;
/** "Top rated": at least this score out of 10 (or the trip's own minimum, when higher) from this many reviews. */
export const SHELF_TOP_SCORE = 9;
export const SHELF_TOP_REVIEWS = 100;

/**
 * The shelves and how the reading moves them. A shelf's weight = base + Σ (signal × w[signal]);
 * the shelves are shown highest weight first. Signals (readingSignals) run 0..1:
 *   walk     the walk toggle or limit, a named area, a "stay near" limit, or the layout's 'walk' emphasis
 *   luxury   a 5★ ask (1), or a premium cabin / upgrade interest (0.5)
 *   cls      a hotel class was asked (any), or the layout's 'class' emphasis
 *   reviews  a minimum rating was set, or the layout's 'reviews' emphasis
 *   budget   a budget stay (1), or a trip budget figure / the layout's 'total' emphasis (0.5)
 *   family   children in the party (1), or separate beds, a crib or a kitchen asked (0.5)
 *   cancel   the layout's 'cancel' emphasis
 *   story    the layout's 'story' emphasis (the model read history, culture or character in the traveler's words)
 * Examples (see tests): luxury + walkable → Closest, 5★, Top rated, Best value, Free cancellation;
 * a budget trip → Best value, Within your budget, Closest …; a family → Family rooms, Best value,
 * Free cancellation … With nothing said: Closest, Best value, Top rated, 5★, Free cancellation.
 */
export const SHELF_TABLE = [
  { key: 'closest', base: 3, w: { walk: 4, luxury: 1 }, sort: 'walk' },
  { key: 'five', base: 2, w: { luxury: 4, cls: 1, budget: -3 }, sort: 'rec' },
  { key: 'four', base: 1.5, w: { cls: 2, luxury: -2, budget: -1 }, sort: 'rec' },
  { key: 'toprated', base: 2.5, w: { reviews: 3, luxury: 2 }, sort: 'rating' },
  { key: 'value', base: 2.6, w: { budget: 5, family: 2 }, sort: 'price' },
  { key: 'freecancel', base: 1.8, w: { cancel: 3, family: 1.5, luxury: 0.5 }, sort: 'rec' },
  { key: 'family', base: 0, w: { family: 6 }, sort: 'rec' },
  { key: 'underbudget', base: 1, w: { budget: 4 }, sort: 'price' },
  // Kamal: hotels with something interesting (a historic building, a former palace, inside a UNESCO-listed area).
  // Members are the hotels the AI layout gave a story (opts.stories); with nothing said it sits just after Best value.
  // RESORT-1: the kind of stay the trip is about (Resorts, All-inclusive …); drawn only when the trip wants one.
  { key: 'style', base: -9, w: {}, sort: 'rec' },
  { key: 'story', base: 2.55, w: { story: 4, luxury: 1.5 }, sort: 'rec' },
];
export const SHELF_KEYS = SHELF_TABLE.map((r) => r.key);

const shFinite = (n) => Number.isFinite(n);
const shRating = (s) => (hasScore(s) ? s.review.score10 : null);
const shReviews = (s) => (s.review && shFinite(s.review.count) ? s.review.count : 0);
/** Minutes to the anchor, on foot or by transit (the quicker, as the stay check reads it). */
const shMinutes = (s) => (shFinite(s.minutes_to_anchor) ? s.minutes_to_anchor : shFinite(s.walk_min) ? s.walk_min : null);
const shMedian = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };
const shParty = (b) => (b && b.travelers ? (b.travelers.adults || 0) + (b.travelers.children || []).length : 0) || 1;

/** How strongly the reading asks for each theme (0..1), from structured fields only (#57, #58). */
export function readingSignals(brief, { emphasis = [], walkStressed = false } = {}) {
  const b = brief || {};
  const t = b.toggles || {};
  const p = b.prefs || {};
  const hc = t.hotel_class || {};
  const em = new Set(emphasis || []);
  const cabin = b.cabin && b.cabin.value;
  const items = (t.must_haves && t.must_haves.on && t.must_haves.items) || [];
  const on = (x) => Boolean(x && x.on);
  return {
    walk: walkStressed || on(t.walkable) || p.walk_max_min || p.stay_max_min || p.area || em.has('walk') ? 1 : 0,
    luxury: hc.on && hc.min_stars >= 5 ? 1 : cabin === 'business' || cabin === 'first' || (p.upgrade_interest && p.upgrade_interest.value === true) ? 0.5 : 0,
    cls: hc.on || em.has('class') ? 1 : 0,
    reviews: p.min_review || em.has('reviews') ? 1 : 0,
    budget: hc.budget ? 1 : (b.budget && shFinite(b.budget.amount)) || em.has('total') ? 0.5 : 0,
    family: (b.travelers && (b.travelers.children || []).length) ? 1 : on(t.separate_beds) || items.some((x) => ['crib', 'kitchen'].includes(x)) ? 0.5 : 0,
    cancel: em.has('cancel') ? 1 : 0,
    story: em.has('story') ? 1 : 0,
  };
}

/** Each shelf's weight for this reading, highest first: [{ key, weight }]. Ties keep the table order. */
export function shelfOrder(signals) {
  return SHELF_TABLE
    .map((r, i) => ({ key: r.key, i, weight: r.base + Object.entries(r.w).reduce((t, [k, v]) => t + v * (signals[k] || 0), 0) }))
    .sort((a, b) => b.weight - a.weight || a.i - b.i)
    .map(({ key, weight }) => ({ key, weight }));
}

/** A stay the data marks as fit for a family or a longer stay: an apartment or family room type, 2+ rooms, a kitchen, separate beds, or sleeps the party (3+). */
function shFamily(s, party) {
  const types = [s.type, s.room && s.room.type].filter((x) => typeof x === 'string').join(' ').toLowerCase();
  const room = s.room || {};
  return /apartment|family|suite|loft/.test(types) // the source's own type labels, not the traveler's words
    || (shFinite(room.rooms) && room.rooms >= 2)
    || Boolean(room.separate_beds)
    || (s.wish_states && s.wish_states.kitchen === 'yes')
    || (party >= 3 && shFinite(room.sleeps) && room.sleeps >= party);
}

/** HOTEL-2: a stay's price a night (the whole stay's total over its nights), Infinity when not priced. */
export const shNightly = (s) => (shFinite(s.total) ? s.total / (s.nights > 0 ? s.nights : 1) : Infinity);

/**
 * HOTEL-2 (decision 116): Best value is the price/rating frontier: a stay is on it when no other stay is both cheaper
 * (or the same price) and better rated (or the same), one of the two strictly. Measured on the stays with a score,
 * the well rated while any (STAY-1), and within what is left of the trip budget when there is one (all, if none fits).
 */
/** @param {any[]} stays @param {number|null} [budgetLeft] */
export function valueFrontier(stays, budgetLeft = null) {
  const scored = (stays || []).filter((s) => shFinite(s.total) && shRating(s) !== null);
  const within = shFinite(budgetLeft) ? scored.filter((s) => s.total <= budgetLeft) : scored;
  const pool = within.length ? within : scored;
  return new Set(pool.filter((s) => !pool.some((t) => t !== s
    && shNightly(t) <= shNightly(s) && shRating(t) >= shRating(s) && (shNightly(t) < shNightly(s) || shRating(t) > shRating(s)))));
}

/** The context every test reads: medians of the pool, the walk limit, the budget left. */
function shContext(pool, opts) {
  const priced = pool.filter((s) => shFinite(s.total));
  const well = priced.filter(wellRated); // STAY-1: Best value is measured on, and made of, the well rated while any
  const basis = well.length ? well : priced;
  const near = priced.filter((s) => shMinutes(s) !== null && shMinutes(s) <= (opts.walkMax || 15));
  return {
    frontier: valueFrontier(basis, shFinite(opts.budgetLeft) ? opts.budgetLeft : null),
    walkMax: opts.walkMax || 15,
    // Closest: the hotels within the traveler's walk limit; when fewer than a shelf, every hotel with a known distance, nearest first.
    closestAll: near.length < SHELF_MIN_CARDS,
    topMin: Math.max(SHELF_TOP_SCORE, shFinite(opts.minReview) ? opts.minReview : 0),
    valueOf: new Set(basis),
    medPrice: shMedian(basis.map((s) => s.total)),
    medRating: shMedian(basis.map(shRating).filter((r) => r !== null)),
    budgetLeft: shFinite(opts.budgetLeft) ? opts.budgetLeft : null,
    party: opts.party || 1,
    stories: opts.stories && typeof opts.stories === 'object' ? opts.stories : {},
    style: styleWant(opts.brief),
  };
}

function shTestOf(key, cx) {
  return {
    closest: (s) => shMinutes(s) !== null && (cx.closestAll || shMinutes(s) <= cx.walkMax),
    five: (s) => s.stars === 5,
    four: (s) => s.stars === 4,
    toprated: (s) => shRating(s) !== null && shRating(s) >= cx.topMin && shReviews(s) >= SHELF_TOP_REVIEWS,
    // HOTEL-2: on the price/rating frontier (no other stay here is both cheaper and better rated).
    value: (s) => cx.frontier.has(s),
    freecancel: (s) => Boolean(s.cancellation && s.cancellation.free === true),
    family: (s) => shFamily(s, cx.party),
    underbudget: (s) => cx.budgetLeft !== null && shFinite(s.total) && s.total <= cx.budgetLeft,
    style: (s) => Boolean(cx.style) && styleFits(s, cx.style.kind),
    story: (s) => typeof cx.stories[s.name] === 'string' && cx.stories[s.name] !== '',
  }[key] || (() => false);
}

/**
 * The membership test of shelf `key`, for "See all" opened from its header. pool: the window's
 * priced and passing hotels (the same pool the shelves read), so the counts agree. opts as hotelShelves.
 */
export function shelfTest(key, pool, opts = {}) {
  const cx = shContext((pool || []).filter((s) => shFinite(s.total) && !(s.failures || []).length), { ...opts, party: opts.party || shParty(opts.brief) });
  return shTestOf(key, cx);
}

/**
 * Decision #80 (Kamal: "select each category and then see the hotels"): every hotel of category `key`,
 * in the category's own order (nearest first, best rated first, rating per dollar, or Recommended).
 * pool and opts as hotelShelves; the length is the category's count.
 */
export function shelfMembers(key, pool, brief, opts = {}) {
  const ok = (pool || []).filter((s) => shFinite(s.total) && !(s.failures || []).length);
  const cx = shContext(ok, { ...opts, brief, party: shParty(brief) });
  const first = styleFirst(brief); // RESORT-1: the kind of stay they want first in every category
  const by = shSorter(key, opts.score);
  return ok.filter(shTestOf(key, cx)).sort((a, b) => first(a, b) || by(a, b));
}

/**
 * HOTEL-2 (decision 116): the line a card leads with in tab `key`, the tab's own measure, so a tab shows why each hotel
 * is in it. The same hotel may lead differently per tab. → { text, ai } (ai: a judgment, labelled AI), or null.
 *   toprated "9.4 · 1,820 reviews"   value "$210/night · 9.1"   closest "4 min walk to Chiado" / "In the Palm Beach area"
 *   five/four "5★ · 9.2"   story: the AI's phrase   style: what the AI read from its listing   rec: its one-line reason
 * opts: { anchor (the walk's place name), reason (Recommended's line), stories (by hotel name), kinds(s) → text }.
 */
export function shelfLead(key, s, opts = {}) {
  if (!s) return null;
  const r = shRating(s);
  const score = r !== null ? r.toFixed(1) : 'No score';
  const reviews = shReviews(s) ? `${shReviews(s).toLocaleString('en-US')} review${shReviews(s) === 1 ? '' : 's'}` : '';
  if (key === 'toprated') return { text: [score, reviews].filter(Boolean).join(' · '), ai: false };
  if (key === 'value') return shFinite(s.total) ? { text: `${fmtMoney(shNightly(s))}/night · ${score}`, ai: false } : null;
  if (key === 'five' || key === 'four') return { text: `${Number.isInteger(s.stars) ? `${s.stars}★` : 'Class not listed'} · ${score}`, ai: false };
  if (key === 'closest') {
    if (s.near_area && s.near_area.name) return { text: `In the ${s.near_area.name} area`, ai: true };
    const m = shMinutes(s);
    if (m === null) return { text: 'Distance not stated', ai: false };
    const walk = s.walk_shown || s.anchor_mode === 'walk' || (!shFinite(s.minutes_to_anchor) && shFinite(s.walk_min));
    const min = walk && shFinite(s.walk_min) ? s.walk_min : m;
    return { text: `${min} min ${walk ? 'walk' : 'by transit'}${opts.anchor ? ` to ${opts.anchor}` : ''}`, ai: false };
  }
  if (key === 'story') {
    const t = opts.stories && typeof opts.stories[s.name] === 'string' ? opts.stories[s.name] : '';
    return t ? { text: t.charAt(0).toUpperCase() + t.slice(1), ai: true } : null;
  }
  if (key === 'style') { const t = typeof opts.kinds === 'function' ? opts.kinds(s) : ''; return t ? { text: t, ai: 'AI, from its listing' } : null; }
  if (key === 'rec') { const t = String(opts.reason || '').split(' · ')[0].trim(); return t ? { text: t, ai: false } : null; }
  return null;
}

/** The shelf's name. opts: { anchor } (the place the walk is measured to). */
export function shelfLabel(key, opts = {}) {
  return {
    closest: opts.anchor ? `Closest to ${opts.anchor}` : 'Closest',
    five: '5★',
    four: '4★',
    toprated: 'Top rated',
    value: 'Best value',
    freecancel: 'Free cancellation',
    family: 'Apartments and family rooms',
    underbudget: 'Within your budget',
    story: 'Historic & unique',
    style: styleLabel((styleWant(opts.brief) || {}).kind),
  }[key] || key;
}

/** The one quiet line under a shelf's header: what puts a hotel on it (numbers from the offers or the brief). */
function shSub(key, cx, opts) {
  if (key === 'closest') return cx.closestAll ? 'Nearest first, on foot or by transit' : `Within ${cx.walkMax} min, nearest first`;
  if (key === 'toprated') return `${cx.topMin.toFixed(1)}/10 or more from ${SHELF_TOP_REVIEWS}+ reviews`;
  if (key === 'value') return `No other stay here is both cheaper and better rated${cx.budgetLeft !== null ? ', within your budget' : ''}; cheapest first`;
  if (key === 'five' || key === 'four') return `Listed as ${key === 'five' ? 5 : 4}★ by the hotel; best guest score first`;
  if (key === 'underbudget') return `Fits your ${fmtMoney(opts.budget)} with ${opts.multi ? 'your flights and other hotel' : 'this flight'}`;
  if (key === 'family') return 'Apartments, family rooms, more than one room, or a kitchen';
  if (key === 'style') return styleFirm(opts.brief) ? 'As their listings say, read by the AI' : 'As their listings say, read by the AI; the other stays are in the other tabs';
  if (key === 'story') return cx.storyCount ? 'Historic buildings, restored old places, former palaces and convents, UNESCO sites, one-of-a-kind stays (as the AI reads them)' : 'None of these hotels stands out as historic or one of a kind (as the AI reads them).';
  return '';
}

/** The order of the cards on one shelf. score: the Recommended score (lower first). */
// HOTEL-1 (Kamal: "categories inconsistent across searches"): every order ends on the source's hotel id, so the same
// hotels always come out in the same order, whatever order the source listed them in.
const shKey = (s) => String(s.hotel_id && s.hotel_id !== 'missing' ? s.hotel_id : s.id);
const shTie = (a, b) => (shKey(a) < shKey(b) ? -1 : shKey(a) > shKey(b) ? 1 : 0);
function shSorter(key, score) {
  const tp = (s) => (shFinite(s.total) ? s.total : Infinity);
  const rec = (a, b) => (score ? score(a) - score(b) : 0) || tp(a) - tp(b) || shTie(a, b);
  if (key === 'closest') return (a, b) => shMinutes(a) - shMinutes(b) || tp(a) - tp(b) || shTie(a, b);
  if (key === 'toprated') return (a, b) => shRating(b) - shRating(a) || shReviews(b) - shReviews(a) || tp(a) - tp(b) || shTie(a, b);
  // HOTEL-2: along the frontier, cheapest a night first (each next card pays more for a better score).
  if (key === 'value') return (a, b) => shNightly(a) - shNightly(b) || (shRating(b) || 0) - (shRating(a) || 0) || shTie(a, b);
  if (key === 'five' || key === 'four') return (a, b) => shRating(b) - shRating(a) || tp(a) - tp(b) || shTie(a, b);
  // Historic & unique: a code order, never the Recommended score (which follows earlier picks): best class, then rating.
  if (key === 'story') return (a, b) => (b.stars || 0) - (a.stars || 0) || (shRating(b) || 0) - (shRating(a) || 0) || tp(a) - tp(b) || shTie(a, b);
  return rec;
}

/**
 * The shelves of one city's hotel step. pool: the window's hotels (one per hotel); only priced
 * ones passing every check go on a shelf. opts:
 *   picks       the Recommended row's offers (shelves after the first avoid repeating them)
 *   score       the Recommended score (rank.js hotelPicks)
 *   walkMax, minReview, emphasis, walkStressed   the reading (#57)
 *   anchor      the place the walk is measured to (for "Closest to …")
 *   budget      the trip budget (brief), budgetLeft: what is left for this hotel after the flights (and other hotels)
 *   multi       2 cities (the budget line names "your flights and other hotel")
 * → [{ key, label, sub, count, cards: [offer], sort }]: 3–5 shelves when the data allows, each with
 *   3–6 cards; a hotel sits on 2 shelves at most. count: every hotel of the pool on that shelf.
 */
/**
 * Kamal round 12 (#87): the hotel categories are fixed: Recommended (the picks row, drawn by the page),
 * then Best value, Top rated and Historic & unique, always in that order. Each shows when it has at
 * least one hotel; Historic & unique always shows, saying so when none stands out. A hotel may sit
 * in several categories. The other filters (closest, 5★, free cancellation …) live in See all.
 */
// HOTEL-2 (decision 116): one measure per tab: Best value (the price/rating frontier), Top rated (guest score from enough
// reviews), Closest (time to the trip's anchor or stay region), the stars as their own tab (5★; 4★ only when no hotel
// here is 5★), Historic & unique (as the AI judged each hotel). A tab with no hotel isn't drawn (#105).
export const FIXED_CATEGORIES = ['value', 'toprated', 'closest', 'five', 'four', 'story'];
export function hotelShelves(pool, brief, opts = {}) {
  const ok = (pool || []).filter((s) => shFinite(s.total) && !(s.failures || []).length);
  if (!ok.length) return [];
  const cx = shContext(ok, { ...opts, brief, party: shParty(brief) });
  const first = styleFirst(brief);
  const out = [];
  // RESORT-1: the kind of stay the trip is about leads, when it wants one.
  for (const key of cx.style ? ['style', ...FIXED_CATEGORIES] : FIXED_CATEGORIES) {
    if (key === 'four' && out.some((x) => x.key === 'five')) continue;
    const by = shSorter(key, opts.score);
    const members = ok.filter(shTestOf(key, cx)).sort((a, b) => first(a, b) || by(a, b));
    if (key === 'story') cx.storyCount = members.length;
    if (!members.length && key !== 'story') continue;
    const row = SHELF_TABLE.find((r) => r.key === key);
    out.push({ key, label: shelfLabel(key, { ...opts, brief }), sub: shSub(key, cx, { ...opts, brief }), count: members.length, cards: members.slice(0, SHELF_MAX_CARDS), sort: row.sort });
  }
  return out;
}
