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
  { key: 'story', base: 2.55, w: { story: 4, luxury: 1.5 }, sort: 'rec' },
];
export const SHELF_KEYS = SHELF_TABLE.map((r) => r.key);

const shFinite = (n) => Number.isFinite(n);
const shRating = (s) => (s.review && shFinite(s.review.score10) ? s.review.score10 : null);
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

/** The context every test reads: medians of the pool, the walk limit, the budget left. */
function shContext(pool, opts) {
  const priced = pool.filter((s) => shFinite(s.total));
  const near = priced.filter((s) => shMinutes(s) !== null && shMinutes(s) <= (opts.walkMax || 15));
  return {
    walkMax: opts.walkMax || 15,
    // Closest: the hotels within the traveler's walk limit; when fewer than a shelf, every hotel with a known distance, nearest first.
    closestAll: near.length < SHELF_MIN_CARDS,
    topMin: Math.max(SHELF_TOP_SCORE, shFinite(opts.minReview) ? opts.minReview : 0),
    medPrice: shMedian(priced.map((s) => s.total)),
    medRating: shMedian(priced.map(shRating).filter((r) => r !== null)),
    budgetLeft: shFinite(opts.budgetLeft) ? opts.budgetLeft : null,
    party: opts.party || 1,
    stories: opts.stories && typeof opts.stories === 'object' ? opts.stories : {},
  };
}

function shTestOf(key, cx) {
  return {
    closest: (s) => shMinutes(s) !== null && (cx.closestAll || shMinutes(s) <= cx.walkMax),
    five: (s) => s.stars === 5,
    four: (s) => s.stars === 4,
    toprated: (s) => shRating(s) !== null && shRating(s) >= cx.topMin && shReviews(s) >= SHELF_TOP_REVIEWS,
    // Good rating for the price: rated at or above the middle of these hotels, priced at or below the middle.
    value: (s) => shFinite(s.total) && shRating(s) !== null && cx.medPrice !== null && cx.medRating !== null && s.total <= cx.medPrice && shRating(s) >= cx.medRating,
    freecancel: (s) => Boolean(s.cancellation && s.cancellation.free === true),
    family: (s) => shFamily(s, cx.party),
    underbudget: (s) => cx.budgetLeft !== null && shFinite(s.total) && s.total <= cx.budgetLeft,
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
  const cx = shContext(ok, { ...opts, party: shParty(brief) });
  return ok.filter(shTestOf(key, cx)).sort(shSorter(key, opts.score));
}

/** The shelf's name. opts: { anchor } (the place the walk is measured to). */
export function shelfLabel(key, opts = {}) {
  return {
    closest: opts.anchor ? `Closest to ${opts.anchor}` : 'Closest',
    five: '5★ luxury',
    four: '4★ comfort',
    toprated: 'Top rated',
    value: 'Best value',
    freecancel: 'Free cancellation',
    family: 'Apartments and family rooms',
    underbudget: 'Within your budget',
    story: 'Stays with a story',
  }[key] || key;
}

/** The one quiet line under a shelf's header: what puts a hotel on it (numbers from the offers or the brief). */
function shSub(key, cx, opts) {
  if (key === 'closest') return cx.closestAll ? 'Nearest first, on foot or by transit' : `Within ${cx.walkMax} min, nearest first`;
  if (key === 'toprated') return `${cx.topMin.toFixed(1)}/10 or more from ${SHELF_TOP_REVIEWS}+ reviews`;
  if (key === 'value') return `Rated ${cx.medRating.toFixed(1)}/10 or more, at ${fmtMoney(cx.medPrice)} or less: the middle of these hotels`;
  if (key === 'underbudget') return `Fits your ${fmtMoney(opts.budget)} with ${opts.multi ? 'your flights and other hotel' : 'this flight'}`;
  if (key === 'family') return 'Apartments, family rooms, more than one room, or a kitchen';
  if (key === 'story') return 'Historic buildings, landmarks and UNESCO-listed areas, as the AI reads them';
  return '';
}

/** The order of the cards on one shelf. score: the Recommended score (lower first). */
function shSorter(key, score) {
  const tp = (s) => (shFinite(s.total) ? s.total : Infinity);
  const rec = (a, b) => (score ? score(a) - score(b) : 0) || tp(a) - tp(b);
  if (key === 'closest') return (a, b) => shMinutes(a) - shMinutes(b) || tp(a) - tp(b);
  if (key === 'toprated') return (a, b) => shRating(b) - shRating(a) || shReviews(b) - shReviews(a) || tp(a) - tp(b);
  if (key === 'value') return (a, b) => shRating(b) / b.total - shRating(a) / a.total || tp(a) - tp(b); // rating per dollar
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
export function hotelShelves(pool, brief, opts = {}) {
  const ok = (pool || []).filter((s) => shFinite(s.total) && !(s.failures || []).length);
  if (ok.length < SHELF_MIN_CARDS) return [];
  const cx = shContext(ok, { ...opts, party: shParty(brief) });
  const signals = readingSignals(brief, opts);
  const pickIds = new Set((opts.picks || []).map((s) => s.id));
  const uses = new Map();
  const out = [];
  for (const { key } of shelfOrder(signals)) {
    if (out.length >= SHELF_MAX) break;
    if (key === 'underbudget' && cx.budgetLeft === null) continue;
    if (key === 'family' && !signals.family) continue; // shown when the reading names a family or a family's needs
    const test = shTestOf(key, cx);
    const members = ok.filter(test).sort(shSorter(key, opts.score));
    // A filter shelf holding every hotel adds nothing the Recommended row and See all don't.
    if (key !== 'closest' && key !== 'value' && key !== 'toprated' && members.length === ok.length) continue;
    const free = members.filter((s) => (uses.get(s.id) || 0) < SHELF_MAX_PER_HOTEL);
    let cards;
    // "Stays with a story" is defined by a rare trait, not a slice of the pool: it shows when 3+ hotels have one,
    // whichever other shelves they sit on (and it takes no place from them).
    if (key === 'story') {
      if (members.length < SHELF_MIN_CARDS) continue;
      const row = SHELF_TABLE.find((r) => r.key === key);
      out.push({ key, label: shelfLabel(key, opts), sub: shSub(key, cx, opts), count: members.length, cards: members.slice(0, SHELF_MAX_CARDS), sort: row.sort });
      continue;
    }
    if (!out.length) cards = free.slice(0, SHELF_MAX_CARDS);
    else {
      // After the first shelf, the Recommended row's hotels step aside; they come back only to reach the minimum.
      cards = free.filter((s) => !pickIds.has(s.id)).slice(0, SHELF_MAX_CARDS);
      if (cards.length < SHELF_MIN_CARDS) {
        const back = free.filter((s) => pickIds.has(s.id)).slice(0, SHELF_MIN_CARDS - cards.length);
        cards = free.filter((s) => cards.includes(s) || back.includes(s));
      }
    }
    if (cards.length < SHELF_MIN_CARDS) continue;
    for (const s of cards) uses.set(s.id, (uses.get(s.id) || 0) + 1);
    const row = SHELF_TABLE.find((r) => r.key === key);
    out.push({ key, label: shelfLabel(key, opts), sub: shSub(key, cx, opts), count: members.length, cards, sort: row.sort });
  }
  return out;
}
