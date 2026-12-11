// The AI owns the page, phase 1 (approved item 6, docs/design/ai-owned-page.md).
//
// One arrangement model for every card grid of the one page (a step's flights, each leg's flights, each
// city's hotels) and for Your plan. The AI layout writes it once per search (lib/layout.ts), the chat
// changes it when asked (the `arrange` tool), and this code checks it every time a scope is drawn:
//   - normStep()    the shape: enums, lengths, plain strings (no pool needed; the server and the page);
//   - drawStep()    the groups a scope draws, checked against the cards it can really offer: only real
//                   ids, each basis verified per card, numbers only from the cards' facts or the traveler's
//                   words, every labelled pick reachable (at most folded, with its count and labels), the
//                   chosen card and the ones the traveler asked to see never folded. Any failure: default;
//   - normPlan() / planOrder()  Your plan: the order of its parts and which are folded (never hidden).
// The model decides what matters to this traveler (#57); code only checks (#58). Pure: no DOM, no calls.

import { shelfTest } from './shelves.js';
import { hotelKinds, kindsText, nearAreaText, inSpread } from './style.js';
import { tradeNumbers } from './tradeoff.js';
import { fmtDuration, fmtMoney, fmtTime } from './time.js';

export const ARR_LIMITS = { groups: 3, byGroups: 5, perGroup: 6, cards: 9, featured: 2, title: 40, reason: 90 };
/** What puts a flight in a group, each verified on the card by code. */
export const ARR_FLIGHT_BASES = ['any', 'pick', 'nonstop', 'max_one_stop', 'no_overnight', 'depart_morning', 'depart_afternoon', 'depart_evening', 'one_airline'];
/** What puts a hotel in a group: the categories' own tests (src/curation/shelves.js), verified by code. */
export const ARR_HOTEL_BASES = ['any', 'pick', 'closest', 'five', 'four', 'toprated', 'value', 'freecancel', 'family', 'underbudget', 'story'];
export const ARR_BASES = [...new Set([...ARR_FLIGHT_BASES, ...ARR_HOTEL_BASES])];
/** Grouping by a fact instead: code forms the groups and their titles from the data. */
// No code grouping by neighbourhood: the source's "area" is mostly a street address (live: "Rua da Madalena",
// "104"), so neighbourhoods are the model's own groups, titled by the neighbourhood it knows each address is in.
export const ARR_GROUP_BY = { flight: ['none', 'stops', 'airline', 'depart'], hotel: ['none', 'stars'] };
export const ARR_GROUP_BY_ALL = ['none', 'stops', 'airline', 'depart', 'stars'];
/**
 * Kamal (2026-11-22, decision #99): cards stay small. The arrangement orders, groups, folds and gives a quiet emphasis
 * (a featured card's reason line); it never changes a card's size ("make all small cards"). An older arrangement's
 * size (big, compact: from the store or a chat) is read as the standard card.
 */
export const ARR_SIZES = ['regular'];
export const ARR_REST = ['show', 'fold'];
/** Your plan's parts the arrangement can order or fold (the head, the total bar and Book stay where they are). */
export const ARR_PLAN_PARTS = ['journey', 'guides', 'flight', 'stay', 'costs', 'before-you-go'];
export const ARR_PLAN_FOLD_MAX = 3;
const SCOPE_RE = /^(flights(-[1-9])?|hotels-[a-z0-9_]{1,40}|plan)$/;
const ARR_PART_RE = /^(journey|guides|flight|stay|stay-[a-z0-9_]{1,40}|costs|before-you-go)$/;

export const isScope = (s) => typeof s === 'string' && SCOPE_RE.test(s);
export const scopeKind = (s) => (String(s).startsWith('flights') ? 'flight' : String(s).startsWith('hotels-') ? 'hotel' : String(s) === 'plan' ? 'plan' : null);
const basesOf = (kind) => (kind === 'flight' ? ARR_FLIGHT_BASES : ARR_HOTEL_BASES);

const BASIS_TITLE = {
  pick: 'Our picks', nonstop: 'Nonstop', max_one_stop: 'At most one stop', no_overnight: 'No overnight flights',
  depart_morning: 'Morning departures', depart_afternoon: 'Afternoon departures', depart_evening: 'Evening departures', one_airline: '',
  closest: 'Closest', five: '5★ hotels', four: '4★ hotels', toprated: 'Top rated', value: 'Best value', freecancel: 'Free cancellation',
  family: 'Apartments and family rooms', underbudget: 'Within your budget', story: 'Historic & unique', any: '',
};

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').slice(0, max + 1) : '');
const ids = (v, max) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().replace(/^(flight|hotel):/, '')))].slice(0, max) : []);

/**
 * One scope's arrangement, shape only (from the model, the chat or the store). kind: 'flight' | 'hotel'.
 * → { group_by, groups: [{ title, basis, ids|null, fold, size: 'regular' }], featured: [{ id, reason }], rest } or null.
 * ids null = every card that fits the basis. Unknown enums fall back to their default, never to a guess.
 */
export function normStep(raw, kind) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !['flight', 'hotel'].includes(kind)) return null;
  const group_by = ARR_GROUP_BY[kind].includes(raw.group_by) ? raw.group_by : 'none';
  const groups = [];
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!g || typeof g !== 'object') continue;
    const basis = basesOf(kind).includes(g.basis) ? g.basis : 'any';
    const list = ids(g.cards ?? g.ids, ARR_LIMITS.perGroup * 2);
    if (basis === 'any' && !list.length) continue; // nothing to put in it
    groups.push({ title: clean(g.title, ARR_LIMITS.title), basis, ids: list.length ? list : null, fold: g.fold === true, size: 'regular' }); // #99: never a bigger or slimmer card
    if (groups.length >= ARR_LIMITS.groups) break;
  }
  const featured = [];
  for (const f of Array.isArray(raw.featured) ? raw.featured : []) {
    const id = typeof f === 'string' ? f : f && typeof f.card === 'string' ? f.card : f && typeof f.id === 'string' ? f.id : '';
    const one = ids([id], 1)[0];
    if (!one || featured.some((x) => x.id === one)) continue;
    featured.push({ id: one, reason: f && typeof f === 'object' ? clean(f.reason, ARR_LIMITS.reason) : '' });
    if (featured.length >= ARR_LIMITS.featured) break;
  }
  const rest = ARR_REST.includes(raw.rest) ? raw.rest : 'show';
  if (group_by === 'none' && !groups.length && !featured.length) return null;
  return { group_by, groups, featured, rest };
}

// ---- The facts a basis or a grouping reads ------------------------------------------------------

const minutesOf = (iso) => { const m = /T(\d\d):(\d\d)/.exec(String(iso || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** A flight card's facts for the bases, and the facts line the model reads (its numbers are the allowed ones). */
export function arrFlightFacts(f, airline) {
  const dirs = f.directions || [];
  const stops = Number.isFinite(f.stops_max) ? f.stops_max : Math.max(0, ...dirs.map((d) => (d.layovers || []).length));
  const stopsW = dirs.map((d, i) => `${(d.layovers || []).length === 0 ? 'nonstop' : `${(d.layovers || []).length} stop${(d.layovers || []).length === 1 ? '' : 's'}`}${dirs.length > 1 ? (i === 0 ? ' out' : ' back') : ''}`).join(', ');
  const times = dirs.map((d, i) => `${dirs.length > 1 ? (i === 0 ? 'out ' : 'back ') : ''}${d.dep ? `departs ${fmtTime(d.dep)}, ` : ''}${Number.isFinite(d.journey_min) ? fmtDuration(d.journey_min) : ''}${d.overnight ? ', overnight' : ''}`).join('; ');
  return {
    airline: airline || '', stops, dep_min: dirs[0] ? minutesOf(dirs[0].dep) : null, overnight: dirs.some((d) => d.overnight),
    // B5 fare truth: the arrangement sees an unconfirmed fare as such (it weighs it against confirmed ones, #57).
    text: [airline, stopsW, times, Number.isFinite(f.total) ? fmtMoney(f.total) : '', f.price_unconfirmed === true ? 'fare not confirmed by the airline' : ''].filter(Boolean).join(' · '),
  };
}

/** A hotel card's facts: class, rating, distance, cancellation, area, the price for these dates. */
export function arrHotelFacts(s, total = s.total) {
  const stars = Number.isFinite(s.stars) && s.stars > 0 ? s.stars : null;
  const r = s.review && Number.isFinite(s.review.score10) ? s.review : null;
  const mins = Number.isFinite(s.minutes_to_anchor) ? s.minutes_to_anchor : Number.isFinite(s.walk_min) ? s.walk_min : null;
  const area = typeof s.area === 'string' && s.area && s.area !== 'Address not listed' && s.area !== 'missing' ? s.area.split(',')[0].trim().slice(0, 40) : null;
  return {
    name: s.name, area, stars,
    text: [stars ? `${stars}★` : '', r ? `rated ${r.score10}/10 from ${Number(r.count || 0).toLocaleString('en-US')} reviews` : '', inSpread(s) ? nearAreaText(s) : mins !== null ? `${mins} min away` : '', Array.isArray(s.stay_kinds) && kindsText(s) ? kindsText(s).text.toLowerCase() : '', s.cancellation && s.cancellation.free ? 'free cancellation' : '', area ? `in ${area}` : '', Number.isFinite(total) ? fmtMoney(total) : ''].filter(Boolean).join(' · '),
  };
}

/** The flight bases, verified on a card's facts. */
export function flightTest(basis, cards) {
  const airlines = new Set();
  return {
    any: () => true,
    pick: (c) => Boolean(c.labels && c.labels.length),
    nonstop: (c) => c.stops === 0,
    max_one_stop: (c) => c.stops <= 1,
    no_overnight: (c) => !c.overnight,
    depart_morning: (c) => c.dep_min !== null && c.dep_min >= 5 * 60 && c.dep_min < 12 * 60,
    depart_afternoon: (c) => c.dep_min !== null && c.dep_min >= 12 * 60 && c.dep_min < 17 * 60,
    depart_evening: (c) => c.dep_min !== null && (c.dep_min >= 17 * 60 || c.dep_min < 5 * 60),
    // One airline: every card of the group flies the same one (the first card's).
    one_airline: (c) => { if (!c.airline || c.airline === 'mixed airlines') return false; if (!airlines.size) airlines.add(c.airline); return airlines.has(c.airline); },
  }[basis] || (() => false);
}

/** The hotel bases: the categories' own membership tests over this window's hotels (one per hotel). opts as shelfTest. */
export function hotelTester(pool, opts = {}) {
  return (basis) => {
    if (basis === 'any') return () => true;
    if (basis === 'pick') return (c) => Boolean(c.labels && c.labels.length);
    const t = shelfTest(basis, pool, opts);
    return (c) => Boolean(t(c.offer));
  };
}

// ---- Drawing a scope ------------------------------------------------------------------------------

const numbersOf = (text) => new Set(tradeNumbers(text || ''));
/** A title or a reason may carry a number only when its cards' facts (or the traveler's words) have it. */
function honest(text, allowed, max) {
  if (!text) return '';
  if (text.length > max) return null;
  return tradeNumbers(text).every((n) => allowed.has(n)) ? text : null;
}

/**
 * A title or a reason that claims a pick's distinction ("the cheapest", "fastest", "top rated", "closest", "nonstop")
 * stands only when the data says so: a card in it carries that label code gave it, or the group's basis is that
 * very test (live: "Fastest of the set" on a card that wasn't; "Closest to Chiado" over a group the closest wasn't in).
 * A check on the AI's words against our labels, like the trade-off line's (src/curation/tradeoff.js aiFits).
 */
const arrHas = (cs, label) => cs.some((c) => (c.labels || []).includes(label));
const arrKind = (cs, kind) => !cs.some((c) => c.offer && Array.isArray(c.offer.stay_kinds)) || cs.every((c) => hotelKinds(c.offer).includes(kind));
const ARR_CLAIMS = {
  flight: [
    { re: /\b(cheapest|lowest[- ](price|priced|total|fare)|least expensive)\b/i, ok: (cs) => arrHas(cs, 'Cheapest') },
    { re: /\b(fastest|quickest|shortest)\b/i, ok: (cs) => arrHas(cs, 'Fastest') },
    { re: /\b(non-?stops?|direct)\b/i, ok: (cs) => cs.every((c) => c.stops === 0) },
  ],
  hotel: [
    { re: /\b(cheapest|lowest[- ](price|priced|total)|least expensive|best value)\b/i, ok: (cs, b) => b === 'value' || arrHas(cs, 'Best value') },
    { re: /\b(top[- ]rated|best[- ]rated|highest[- ]rated)\b/i, ok: (cs, b) => b === 'toprated' || arrHas(cs, 'Top rated') },
    { re: /\b(closest|nearest)\b/i, ok: (cs, b) => b === 'closest' || arrHas(cs, 'Closest') },
    // RESORT-1: where the hotels were judged, a kind is claimed only for cards that are it (never an invented "beachfront").
    { re: /\bresorts?\b/i, ok: (cs) => arrKind(cs, 'resort') },
    { re: /\b(beach-?front|ocean-?front|on the beach)\b/i, ok: (cs) => arrKind(cs, 'beachfront') },
    { re: /\ball[- ]inclusive\b/i, ok: (cs) => arrKind(cs, 'all_inclusive') },
  ],
};
export function claimsFit(text, cards, basis, kind) {
  return (ARR_CLAIMS[kind] || []).every((k) => !k.re.test(String(text || '')) || k.ok(cards, basis));
}

const STOP_TITLE = (n) => (n === 0 ? 'Nonstop' : n === 1 ? '1 stop' : `${n} stops`);
const DAYPART = (m) => (m === null ? 'Other times' : m >= 5 * 60 && m < 12 * 60 ? 'Morning departures' : m >= 12 * 60 && m < 17 * 60 ? 'Afternoon departures' : 'Evening departures');
const DAYPART_ORDER = ['Morning departures', 'Afternoon departures', 'Evening departures', 'Other times'];

/** group_by: code forms the groups (and their titles) from the data, in a natural order. */
function byFact(groupBy, cards) {
  const keyOf = {
    stops: (c) => STOP_TITLE(Math.min(c.stops, 2)).replace('2 stops', '2+ stops'),
    airline: (c) => c.airline || 'Other airlines',
    depart: (c) => DAYPART(c.dep_min),
    area: (c) => c.area || 'Other areas',
    stars: (c) => (c.stars ? `${c.stars}★` : 'Other hotels'),
  }[groupBy];
  const m = new Map();
  for (const c of cards) { const k = keyOf(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
  let keys = [...m.keys()];
  if (groupBy === 'stops') keys.sort((a, b) => ['Nonstop', '1 stop', '2+ stops'].indexOf(a) - ['Nonstop', '1 stop', '2+ stops'].indexOf(b));
  if (groupBy === 'depart') keys.sort((a, b) => DAYPART_ORDER.indexOf(a) - DAYPART_ORDER.indexOf(b));
  if (groupBy === 'stars') keys.sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0));
  // A catch-all ("Other areas") goes last; the rest keep the order of their best card.
  keys = [...keys.filter((k) => !/^Other /.test(k)), ...keys.filter((k) => /^Other /.test(k))];
  return keys.map((k) => ({ title: k, basis: 'any', cards: m.get(k), ...(/^Other /.test(k) ? { fallback: true } : {}) }));
}

/**
 * AI-6c: the title of a grid's first group when the title it came with can't stand first: a group the arrangement
 * put before it found no card (its title was written to follow that one: "Other connecting options" under
 * "Nonstop, as you asked"), or it is code's own catch-all ("Other times"). From the cards' facts or the basis code
 * verified on each of them, never from the words it came with; '' when the facts don't share one.
 */
export function neutralTitle(g, kind) {
  const cards = g.cards || [];
  if (!cards.length) return '';
  if (kind === 'flight') {
    if (['depart_morning', 'depart_afternoon', 'depart_evening', 'no_overnight'].includes(g.basis)) return BASIS_TITLE[g.basis];
    if (g.basis === 'one_airline') return cards[0].airline || '';
    const stops = new Set(cards.map((c) => Math.min(Number.isFinite(c.stops) ? c.stops : 0, 2)));
    if (stops.size === 1) return STOP_TITLE([...stops][0]).replace('2 stops', '2+ stops');
    return [...stops].every((n) => n > 0) ? 'Connecting flights' : '';
  }
  if (!['any', 'pick'].includes(g.basis)) return BASIS_TITLE[g.basis] || '';
  const stars = new Set(cards.map((c) => c.stars || 0));
  return stars.size === 1 && !stars.has(0) ? `${[...stars][0]}★ hotels` : '';
}

/**
 * AI-6c: the one calm line a flight grid says when a nonstop was wished (the traveler's toggle, or a group the
 * arrangement asked for) and none of its flights is one: from the flights themselves, said once above the grid,
 * instead of a title that reads as if there were nonstops above it. offers: the grid's flights (priced);
 * o: { wished, missed: drawStep's missed bases, leg: true on a 2-city trip's one-way leg, hard: "Nonstop only" }. → '' or the line.
 */
export function nonstopLine(offers, o = {}) {
  const list = (offers || []).filter((f) => f && Number.isFinite(f.total));
  if (!list.length || !(o.wished || (o.missed || []).includes('nonstop'))) return '';
  const dirs = (f) => (Array.isArray(f.directions) && f.directions.length ? f.directions : [{ layovers: Array.from({ length: Number(f.stops_max) || 0 }) }]);
  const stopsOf = (d) => (Array.isArray(d.layovers) ? d.layovers.length : Array.isArray(d.segments) ? Math.max(0, d.segments.length - 1) : 0);
  const both = (f) => (Number.isFinite(f.stops_max) ? f.stops_max === 0 : dirs(f).every((d) => stopsOf(d) === 0));
  if (list.some(both)) return '';
  const base = o.leg ? 'No nonstop on this leg' : list.some((f) => dirs(f).some((d) => stopsOf(d) === 0)) ? 'No nonstop both ways' : 'No nonstop on this route';
  // STOPS-1: they said "Nonstop only" and none exists: say so plainly, and that the cards are the best with a stop (never a dead end).
  if (!o.hard) return base;
  const fewest = Math.min(...list.map((f) => (Number.isFinite(f.stops_max) ? f.stops_max : Math.max(...dirs(f).map(stopsOf)))));
  return `${base}, so here are the best ${fewest === 1 ? '1-stop' : 'connecting'} flights`;
}

/**
 * The groups one scope draws. step: {
 *   kind, scope,
 *   cards: [{ id, offer, labels: [], text, airline, stops, dep_min, overnight, area, stars }]  every card the scope
 *          can offer (priced, passing; the code order, best first),
 *   picks: [id]       the labelled picks code would show (always reachable),
 *   sel:   id | null  the card chosen now (never folded),
 *   asked: [id]       cards the traveler asked to see (never folded),
 *   test(basis) → (card) → boolean   (hotels: hotelTester; flights: flightTest),
 *   resolve(id) → id | null           a ref seen elsewhere (another window's offer of the same hotel) → this pool's id,
 *   words: string     the traveler's own words (their numbers may be repeated in a title),
 * }
 * arr: normStep's object (+ by), or null for the default.
 * → { groups: [{ key, title, basis, cards: [card + { size, reason }], fold, size, count, labels, rest? }], dropped, source,
 *     missed: [bases of groups no card of the whole grid fits, e.g. 'nonstop' on a leg with none] }
 */
export function drawStep(arr, step) {
  const dropped = [];
  const missed = [];
  const byId = new Map((step.cards || []).map((c) => [c.id, c]));
  const resolve = (id) => (byId.has(id) ? id : step.resolve ? step.resolve(id) : null);
  const picks = (step.picks || []).filter((id) => byId.has(id));
  const asked = new Set((step.asked || []).map(resolve).filter(Boolean));
  const sel = step.sel && byId.has(step.sel) ? step.sel : null;
  const base = (list) => list.map((c) => ({ ...c, size: 'regular', reason: '' }));
  const fallback = (why) => {
    if (why) dropped.push(why);
    return { groups: picks.length ? [{ key: 'g0', title: '', basis: 'pick', cards: base(picks.map((id) => byId.get(id))), fold: false, size: 'regular', count: picks.length, labels: [] }] : [], dropped, source: 'default', missed };
  };
  if (!arr) return { ...fallback(null), dropped: [] };
  const words = numbersOf(step.words || '');
  const test = (basis) => (step.test ? step.test(basis) : flightTest(basis));
  let groups = [];
  const used = new Set();
  // Its own groups win; group_by (code's groups from a fact) only when it named none (live: "only the 5★ big" came
  // as group_by stars plus a 5★ group: the group is what they asked). With rest "fold", the groups after the first fold.
  if (!(arr.groups || []).length && arr.group_by && arr.group_by !== 'none') {
    const order = [...picks, ...(step.cards || []).map((c) => c.id).filter((id) => !picks.includes(id))].slice(0, ARR_LIMITS.cards);
    groups = byFact(arr.group_by, order.map((id) => byId.get(id))).slice(0, ARR_LIMITS.byGroups)
      .map((g, i) => ({ ...g, cards: g.cards.slice(0, ARR_LIMITS.perGroup), fold: i > 0 && arr.rest === 'fold', size: 'regular' }));
    for (const g of groups) for (const c of g.cards) used.add(c.id);
    // AI-6c: code's own catch-all ("Other times", "Other hotels") is never the first title (it is the only group).
    if (groups[0] && groups[0].fallback) groups[0] = { ...groups[0], title: neutralTitle(groups[0], step.kind) };
  } else {
    let total = 0;
    let gone = false; // a group before the first one kept found no card: the first kept one's title can't stand first
    for (const g of arr.groups || []) {
      const t = test(g.basis);
      const want = g.ids ? g.ids.map((x) => { const r = resolve(x); if (!r) dropped.push(`card:${String(x).slice(0, 30)}`); return r; }).filter(Boolean)
        : (step.cards || []).filter((c) => t(c)).map((c) => c.id);
      const members = [];
      for (const id of want) {
        if (used.has(id) || members.includes(id)) continue;
        if (!t(byId.get(id))) { dropped.push(`basis:${g.basis}:${String(id).slice(0, 20)}`); continue; } // a 1-stop flight never sits in "Nonstop"
        if (members.length >= ARR_LIMITS.perGroup || total + members.length >= ARR_LIMITS.cards) break;
        members.push(id);
      }
      if (!members.length) {
        dropped.push(`group:${g.basis}`);
        // An empty group is dropped (an "Other …" title after it is retitled below); a wish no card of the grid fits is said once.
        if (!groups.length) gone = true;
        if (g.basis !== 'any' && g.basis !== 'pick' && !(step.cards || []).some((c) => t(c)) && !missed.includes(g.basis)) missed.push(g.basis);
        continue;
      }
      const cards = members.map((id) => byId.get(id));
      const allowed = new Set([...words, ...cards.flatMap((c) => [...numbersOf(c.text)])]);
      let title = honest(g.title, allowed, ARR_LIMITS.title);
      if (title === null) { dropped.push(`title:${g.basis}`); title = ''; }
      if (title && !claimsFit(title, cards, g.basis, step.kind)) { dropped.push(`claim:${g.basis}`); title = ''; }
      // AI-6c: the first group shown, when the arrangement's own first group found no card: a title from data.
      if (!groups.length && gone) { if (title) dropped.push(`after-empty:${g.basis}`); title = neutralTitle({ basis: g.basis, cards }, step.kind); }
      else if (!title) title = g.basis === 'one_airline' ? cards[0].airline : BASIS_TITLE[g.basis] || '';
      members.forEach((id) => used.add(id));
      total += members.length;
      groups.push({ title, basis: g.basis, cards, fold: g.fold, size: 'regular' });
    }
    if (!groups.length) return fallback('empty');
  }
  // Every labelled pick stays reachable: the ones no group took go to the end, shown or folded as the arrangement says.
  const left = picks.filter((id) => !used.has(id));
  if (sel && !used.has(sel) && !left.includes(sel)) left.unshift(sel);
  if (left.length) groups.push({ title: groups.length ? (step.kind === 'hotel' ? 'More hotels' : 'More flights') : '', basis: 'pick', cards: left.map((id) => byId.get(id)), fold: arr.rest === 'fold', size: 'regular', rest: true });
  // Featured: up to 2 cards that are on the page, each with a reason from its own facts (or the traveler's words).
  const feat = new Map();
  for (const f of arr.featured || []) {
    const id = resolve(f.id);
    if (!id || !groups.some((g) => g.cards.some((c) => c.id === id))) { dropped.push(`featured:${String(f.id).slice(0, 20)}`); continue; }
    const allowed = new Set([...words, ...numbersOf(byId.get(id).text)]);
    let reason = honest(f.reason, allowed, ARR_LIMITS.reason);
    if (reason === null) { dropped.push(`reason:${String(f.id).slice(0, 20)}`); reason = ''; }
    const home = groups.find((g) => g.cards.some((c) => c.id === id));
    if (reason && !claimsFit(reason, [byId.get(id)], home && home.basis, step.kind)) { dropped.push(`claim:${String(f.id).slice(0, 20)}`); reason = ''; }
    feat.set(id, reason);
  }
  const has = (g, set) => g.cards.some((c) => set.has(c.id));
  groups = groups.map((g, i) => {
    // The chosen card and a card the traveler asked to see are never folded; nor is the first group.
    const fold = Boolean(g.fold) && i > 0 && !(sel && has(g, new Set([sel]))) && !has(g, asked);
    const cards = g.cards.map((c) => ({ ...c, size: feat.has(c.id) ? 'featured' : 'regular', reason: feat.get(c.id) || '' }));
    const labels = [...new Set(cards.flatMap((c) => c.labels || []))];
    return { key: g.rest ? 'rest' : `g${i}`, title: g.title, basis: g.basis, cards, fold, size: 'regular', count: cards.length, labels, ...(g.rest ? { rest: true } : {}) };
  });
  return { groups, dropped, source: arr.by || 'ai', missed };
}

/** True when the groups are the default (one untitled group of the picks): the page draws exactly as before. */
export const isDefaultDraw = (d) => !d || d.source === 'default';

/** The words the chat and the status say for an arrangement ("Nonstop first, the rest folded"). */
export function arrangeWords(d) {
  if (!d || !d.groups.length || d.source === 'default') return 'The usual order';
  const shown = d.groups.filter((g) => !g.fold && g.title).map((g) => g.title);
  const folded = d.groups.filter((g) => g.fold).reduce((t, g) => t + g.count, 0);
  return `${shown.length ? `${shown.join(', ')} first` : 'Arranged'}${folded ? `, ${folded} more folded` : ''}`;
}

// ---- Your plan ------------------------------------------------------------------------------------

/** The plan's arrangement, shape only: { order: [part ids], folded: [part ids] } or null. */
export function normPlan(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ARR_PART_RE.test(x)))] : []);
  const order = list(raw.order).slice(0, 12);
  const folded = list(raw.folded).slice(0, ARR_PLAN_FOLD_MAX);
  if (!order.length && !folded.length) return null;
  return { order, folded };
}

/** A part id the plan has: 'stay' names every city's stay on 2 cities ('stay-lisbon', 'stay-porto'). */
const expand = (id, present) => (present.includes(id) ? [id] : id === 'stay' ? present.filter((x) => x.startsWith('stay-')) : []);

/**
 * SMALL-1 (Kamal: "on Your plan the flights appeared at the bottom of the page; flights stay at the top"): the flight
 * parts ('flight', 'flight-<n>') right after the head, every other part in the order given. Code's rule: the AI's
 * arrangement orders only the other parts. (A move the traveler asks the chat for is theirs: planMove.)
 */
export function flightsFirst(order) {
  const isF = (x) => /^flight(-|$)/.test(String(x));
  return [...order.filter((x) => x === 'plans'), ...order.filter(isF), ...order.filter((x) => x !== 'plans' && !isF(x))];
}

/**
 * The plan's order and folds from an arrangement, over the parts drawn now. present: the movable section ids in
 * the page's default order ('plans' first: the head, which never moves or folds). Parts the arrangement leaves
 * out keep their default place after the ones it lists. → { order, collapsed }.
 */
export function planOrder(plan, present) {
  const head = present.filter((x) => x === 'plans');
  const rest = present.filter((x) => x !== 'plans');
  if (!plan) return { order: flightsFirst([...head, ...rest]), collapsed: [] };
  const listed = [...new Set((plan.order || []).flatMap((id) => expand(id, rest)))];
  const order = flightsFirst([...head, ...listed, ...rest.filter((x) => !listed.includes(x))]);
  const collapsed = [...new Set((plan.folded || []).flatMap((id) => expand(id, rest)))].slice(0, ARR_PLAN_FOLD_MAX);
  return { order, collapsed };
}

/** Move one part just before another (or to the end with before = ''); the head stays first. */
export function planMove(order, move, before) {
  if (!order.includes(move) || move === 'plans' || (before && !order.includes(before)) || move === before) return null;
  const out = order.filter((x) => x !== move);
  const at = before ? out.indexOf(before) : out.length;
  out.splice(Math.max(at, out[0] === 'plans' ? 1 : 0), 0, move);
  return out;
}

/** The fewest parts that moved between two orders (the rest kept their order): the longest common run stays. */
export function movedParts(from, to) {
  const idx = to.map((x) => from.indexOf(x)).filter((i) => i >= 0);
  // The longest run of parts still in their old order (an increasing run of old positions) held still.
  const len = idx.map(() => 1);
  const prev = idx.map(() => -1);
  for (let i = 0; i < idx.length; i++) for (let j = 0; j < i; j++) if (idx[j] < idx[i] && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
  let end = -1;
  idx.forEach((_, i) => { if (end < 0 || len[i] > len[end]) end = i; });
  const kept = new Set();
  for (let i = end; i >= 0; i = prev[i]) kept.add(from[idx[i]]);
  return to.filter((x) => from.includes(x) && !kept.has(x));
}

// ---- The schema the model fills (the layout call and the chat's arrange tool share it) -----------

/**
 * One scope's arrangement as a JSON schema. kind: 'flight' | 'hotel'; scopes: the scope ids this call may
 * arrange; cards: the card ids it may name (short ids in the layout call). No unions; every field required.
 */
export function stepSchema(kind, scopes, cards) {
  const str = (description) => ({ type: 'string', description });
  const cardList = (description) => ({ type: 'array', description, items: cards && cards.length ? { type: 'string', enum: cards } : { type: 'string', description: 'A card id from that grid (f1, h3 …).' } });
  return {
    type: 'object', additionalProperties: false,
    required: ['scope', 'group_by', 'groups', 'featured', 'rest'],
    properties: {
      scope: scopes && scopes.length ? { type: 'string', enum: scopes } : str('The grid\'s scope from "grids" (flights, flights-<leg>, hotels-<city>).'),
      group_by: { type: 'string', enum: ARR_GROUP_BY[kind], description: kind === 'flight' ? 'With no groups of your own: every card grouped by a fact (stops, airline, departure time of day); else "none".' : 'With no groups of your own: every card grouped by hotel class (stars); else "none". Neighbourhoods are your own groups (basis any), titled by the neighbourhood each address is in.' },
      groups: {
        type: 'array', description: `Up to ${ARR_LIMITS.groups} groups, most useful to this traveler first. Code checks every card against its basis and drops what does not fit.`,
        items: {
          type: 'object', additionalProperties: false, required: ['title', 'basis', 'cards', 'fold'],
          properties: {
            title: str(`A short heading in the traveler's terms (under ${ARR_LIMITS.title} characters), e.g. "Nonstop, as you asked". No numbers that are not in the cards' facts. "" for none.`),
            basis: { type: 'string', enum: basesOf(kind), description: 'What puts a card in this group (checked by code on each card). any = no fact (then name the cards); pick = our labelled picks.' },
            cards: cardList('The cards in this group, best first; [] = every card that fits the basis.'),
            fold: { type: 'boolean', description: 'true to fold it under "Show N more" (the first group never folds).' },
          },
        },
      },
      featured: {
        type: 'array', description: `Up to ${ARR_LIMITS.featured} cards to make stand out (quietly: a line with your reason; cards are all one size), each with a short reason in the traveler's terms (under ${ARR_LIMITS.reason} characters, numbers only from its facts).`,
        items: { type: 'object', additionalProperties: false, required: ['card', 'reason'], properties: { card: cards && cards.length ? { type: 'string', enum: cards } : str('A card id from that grid (f1, h3 …).'), reason: str('Why it suits them.') } },
      },
      rest: { type: 'string', enum: ARR_REST, description: 'Our labelled picks you did not place: shown after your groups, or folded (always reachable, with their count).' },
    },
  };
}

/** The plan's arrangement as a JSON schema (the order of its parts and which fold). parts: the ids this trip has. */
export function planSchema(parts) {
  const list = (description) => ({ type: 'array', description, items: parts && parts.length ? { type: 'string', enum: parts } : { type: 'string' } });
  return {
    type: 'object', additionalProperties: false, required: ['order', 'folded'],
    properties: {
      order: list('The plan\'s parts from "plan_parts", most useful to this traveler first (journey = day by day, guides = the city guide, flight = the flights, stay or stay-<city> = the hotels, costs = the price breakdown, before-you-go = the checklist). Parts left out keep their usual place after these.'),
      folded: list(`Up to ${ARR_PLAN_FOLD_MAX} parts this traveler needs least, folded to one line (never hidden). [] for none.`),
    },
  };
}

export const isPlanPart = (s) => typeof s === 'string' && ARR_PART_RE.test(s);
