// Checks: the PM's definition of "good" (spec §3), one small function per check.
//
// Each check reads its threshold from config/good-criteria.json and returns
// true when the offer passes. failuresFor*() returns the ids of every check an
// offer fails, in a fixed order, so "How we picked" can count each dropped
// offer under its first failure and the "no good plan" view can see them all.

import { known, timeOfDayMin, clockToMin } from './time.js';
import { partySize } from './normalize.js';
import { styleFirm, styleFits, stylePlural, styleWant, styleSpread, styleRank, hotelKinds } from './style.js';

// ---- Toggles ---------------------------------------------------------------

/** A toggle counts when it is on and not suspended for this run (overnight fallback). */
export function toggleOn(brief, name, suspended) {
  const t = brief.toggles[name];
  return Boolean(t && t.on) && !(suspended && suspended.has(name));
}

/**
 * R61 + decision #57: the walk limit for this trip, in minutes on foot. The
 * brief may carry its own (toggles.walkable.max_walk_min, set by the intake
 * or a one-tap row); otherwise the config default. A set-aside soft wish
 * widens only to the fallback walk, never to "30 min by any means".
 */
export function walkLimit(brief, cfg, suspended) {
  const t = brief.toggles.walkable || {};
  const own = Number.isFinite(t.max_walk_min) && t.max_walk_min > 0 ? t.max_walk_min : cfg.toggles.walkable_max_walk_min;
  return suspended && suspended.has('walkable') ? walkCeiling(own, cfg) : own;
}

/** The fallback ceiling: 2 × the trip's walk limit, at most 45 min (15 → 30, "very walkable" 10 → 20). */
export function walkCeiling(limit, cfg) {
  const t = cfg.toggles;
  return Math.max(limit, Math.min(Math.round(limit * (t.walkable_fallback_ratio || 2)), t.walkable_fallback_max_min || 45));
}

/** Toggles that filter flights / stays, in spec §3.3 table order (the R22 set-aside order). */
export const FLIGHT_TOGGLES = ['nonstop_only', 'no_overnight', 'depart_after', 'arrive_before'];
export const STAY_TOGGLES = ['walkable', 'free_cancellation_only', 'separate_beds', 'must_haves', 'hotel_class'];

/**
 * A soft toggle (R22) filters only while something passes it. Soft = said with
 * soft wording ("nonstop if possible": strength 'soft'), or guessed by us
 * (`inferred`), unless the traveler picked the hard option (strength 'hard').
 */
export function isSoft(t) {
  return Boolean(t && t.on) && (t.strength === 'soft' || (t.mark === 'inferred' && t.strength !== 'hard'));
}

// ---- Stay wishes (Loop 4, spec R25) ------------------------------------------

/** Every stay wish a source may state: must-have items plus Separate beds. */
export const STAY_WISHES = ['breakfast', 'separate_beds', 'parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac'];
/** Plain words for a wish, as the traveler would say it. */
export const WISH_NAMES = { breakfast: 'breakfast', separate_beds: 'separate beds', parking: 'parking', pets: 'pets', crib: 'crib', accessibility: 'accessibility', kitchen: 'kitchen', ac: 'A/C' };
export const wishName = (w) => WISH_NAMES[w] || w;
/**
 * R53 (L7-D5, copy-loop-6-7.md §E1): three forms per wish, so each sentence
 * reads right: noun ("says no to pets"), confirm ("confirms pets are allowed"),
 * if ("don't say if they allow pets"). "Have pets" read as the hotel's own animals.
 */
export const WISH_FORMS = {
  breakfast: { noun: 'breakfast', confirm: 'breakfast is included', if: 'breakfast is included' },
  separate_beds: { noun: 'separate beds', confirm: 'separate beds', if: 'there are separate beds' },
  parking: { noun: 'parking', confirm: 'parking', if: 'they have parking' },
  pets: { noun: 'pets', confirm: 'pets are allowed', if: 'they allow pets' },
  crib: { noun: 'a crib', confirm: 'a crib', if: 'they have a crib' },
  accessibility: { noun: 'step-free access', confirm: 'step-free access', if: 'they have step-free access' },
  kitchen: { noun: 'a kitchen', confirm: 'a kitchen', if: 'they have a kitchen' },
  ac: { noun: 'A/C', confirm: 'A/C', if: 'they have A/C' },
};
const wishForm = (w, form) => (WISH_FORMS[w] ? WISH_FORMS[w][form] : form === 'if' ? `they have ${wishName(w)}` : wishName(w));
export const wishNoun = (w) => wishForm(w, 'noun');
export const wishConfirm = (w) => wishForm(w, 'confirm');
export const wishIf = (w) => wishForm(w, 'if');

/** Is one must-have item soft? The whole toggle soft (inferred or "if possible"), or that item said softly (R25). */
export function softWish(t, item) {
  return isSoft(t) || Boolean(t && t.on && Array.isArray(t.soft_items) && t.soft_items.includes(item));
}

/**
 * The stay wishes this brief requires right now, with the toggle each comes
 * from: Separate beds, and each must-have item not set aside for this run.
 */
export function requiredWishes(brief, suspended) {
  const out = [];
  if (toggleOn(brief, 'separate_beds', suspended)) out.push({ wish: 'separate_beds', toggle: 'separate_beds' });
  if (toggleOn(brief, 'must_haves', suspended)) {
    for (const item of brief.toggles.must_haves.items || []) {
      if (!(suspended && suspended.has(`must_haves:${item}`))) out.push({ wish: item, toggle: 'must_haves' });
    }
  }
  return out;
}

/** "Not stated" passes when the run (R22 fallback) or the traveler (R8 row) allows it for that wish. */
export const unstatedOk = (brief, wish, toggle, suspended) =>
  Boolean(suspended && suspended.has(`unstated:${wish}`)) || Boolean((brief.toggles[toggle].unstated_ok || []).includes(wish));

// ---- Connection causes (Loop 4, spec R28) --------------------------------------

/** Why a flight fails F3, the first cause in this order (How we picked splits the line by it). */
export function f3Cause(f, cfg) {
  const c = cfg.flight_checks;
  if (f.ticketing === 'missing') return 'tickets_unstated';
  if (f.ticketing !== 'single') return 'separate_tickets';
  const lays = f.directions.flatMap((d) => d.layovers);
  if (lays.some((l) => l.airport_change)) return 'airport_change';
  const tooShort = (l) => l.minutes < (l.international || l.terminal_change ? c.F3_min_layover_international_or_terminal_change_min : c.F3_min_layover_domestic_min);
  if (lays.some(tooShort)) return 'too_short';
  return 'too_long';
}
export const F3_CAUSE_ORDER = ['tickets_unstated', 'separate_tickets', 'airport_change', 'too_short', 'too_long'];
export const F3_CAUSE_NAMES = {
  // R53 (L7-D6): "on" makes the count a number of flights, not of tickets.
  tickets_unstated: 'may be on separate tickets (mixed airlines)',
  separate_tickets: 'on separate tickets',
  airport_change: 'airport change',
  too_short: 'too short',
  too_long: 'over 5 h',
};

// ---- Shared ---------------------------------------------------------------

/** AC30c: an offer we can't link to its source can't be shown. */
export function hasLink(offer) {
  return known(offer.item_url) || known(offer.search_url);
}

/** AC19: a cached price past the source's expiry is dropped. */
export function isExpired(offer, now) {
  return offer.price_type === 'cached' && known(offer.expires_at) && Date.parse(offer.expires_at) < now;
}

// ---- Flights (F1–F5) -------------------------------------------------------

export const F1 = (f, cfg) => f.directions.every((d) => d.stops <= cfg.flight_checks.F1_max_stops);

/** F2: each direction ≤ 1.5 × the fastest offer on that route and date. */
export const F2 = (f, cfg, fastest) =>
  f.directions.every((d, i) => d.journey_min <= cfg.flight_checks.F2_max_journey_ratio * fastest[i]);

/** F3: safe connections — enough time, not too long, same airport, one ticket. */
export const F3 = (f, cfg) => {
  const c = cfg.flight_checks;
  if (f.ticketing !== 'single') return false;
  return f.directions.every((d) =>
    d.layovers.every((l) => {
      if (l.airport_change) return false;
      const min = l.international || l.terminal_change
        ? c.F3_min_layover_international_or_terminal_change_min
        : c.F3_min_layover_domestic_min;
      return l.minutes >= min && l.minutes <= c.F3_max_layover_min;
    }),
  );
};

/**
 * F4: sensible hours, local time. Each direction departs at or after 06:00
 * and lands between 06:00 and 23:59 (so a 00:20 landing fails, an 08:15
 * next-morning landing passes).
 */
export const F4 = (f, cfg) => {
  const earliestDep = clockToMin(cfg.flight_checks.F4_earliest_departure);
  const earliestArr = clockToMin(cfg.flight_checks.F4_earliest_arrival);
  return f.directions.every((d) => timeOfDayMin(d.dep) >= earliestDep && timeOfDayMin(d.arr) >= earliestArr);
};

/** F5 (drop part): the base fare incl. taxes must be known. Missing bags are estimated, not dropped. */
export const F5_fare = (f) => known(f.fare_total);

// ---- Stays (S1–S5) ---------------------------------------------------------

export const S1 = (s, cfg) => known(s.minutes_to_anchor) && s.minutes_to_anchor <= cfg.stay_checks.S1_max_minutes_to_anchor;

/**
 * S2 (STAY-1): a check only when the traveler asked for a rating ("8.5 or more", brief.prefs.min_review); otherwise
 * ratings only rank (stayTier below). Asked for: a lower score, or none, isn't what they asked.
 */
export const S2 = (s, cfg, brief) =>
  !(brief && brief.prefs && brief.prefs.min_review) || (known(s.review.score10) && s.review.score10 >= cfg.stay_checks.S2_min_score_out_of_10);

/**
 * S3 (STAY-1, Kamal: "remove rule 3: rooms that don't say how many"): a stated capacity must sleep everyone, with
 * ≤ 2 adults per room. A capacity the source doesn't state is shown ("Sleeps: not stated"), ranked below the stated.
 */
export const S3 = (s, cfg, brief) => !known(s.room.sleeps) || (
  s.room.sleeps >= partySize(brief) &&
  (!known(s.room.rooms) || brief.travelers.adults <= cfg.stay_checks.S3_max_adults_per_room * s.room.rooms));
/** The source doesn't state how many the room sleeps. */
export const sleepsUnstated = (s) => Boolean(s && s.room && s.room.sleeps === 'missing');

/** "Apart-hotel", "ApartHotel", "apart hotel" → "aparthotel". */
// Lower-case letters only, singular: "Hotels" (LiteAPI's type name) matches "hotel".
export const typeKey = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');

/** A dorm bed, as the source's own type or room name says ("Hostel dorm", "Bed in 6-Bed Mixed Dormitory"). */
export const isDorm = (s) => /\bdorm(itory|itories|s)?\b|\bbed in (a |an )?\d*-?\s?(bed|person|shared)/i.test([s.type, s.room && s.room.type].filter((x) => typeof x === 'string').join(' · '));

/**
 * S4 (STAY-1, replaces #39's drop): only a stated problem fails, a shared bathroom or a dorm bed. A bathroom the source
 * doesn't state is shown ("Bathroom not stated"); hotels and aparthotels still count as private, marked as assumed.
 */
export const S4 = (s) => !isDorm(s) && (s.room.bathroom === 'private' || s.room.bathroom === 'missing');

/** True when the bathroom isn't stated and the type is one we assume private for (config, #39). */
export const bathroomAssumed = (s, cfg) => s.room.bathroom === 'missing' && S4(s)
  && ((cfg && cfg.stay_checks.S4_assume_private_for_types) || []).map(typeKey).includes(typeKey(s.type));

/** STAY-1: a hostel, a guesthouse or a place of no stated type that doesn't state its bathroom: shown, ranked low. */
const bathroomDoubt = (s, cfg) => Boolean(s.room) && s.room.bathroom === 'missing' && !s.bathroom_assumed
  && (cfg.stay_checks.S4_rank_low_types || []).map(typeKey).some((t) => typeKey(s.type).includes(t));

const TIER_DEFAULTS = { stay_checks: { S2_min_score_out_of_10: 8, S2_min_reviews: 50, S2_fair_below: 1, S4_rank_low_types: ['hostel', 'guesthouse', 'homestay', 'capsule', 'missing'] } };
export const hasScore = (s) => Boolean(s && s.review && Number.isFinite(s.review.score10) && s.review.score10 > 0);
/**
 * STAY-1 (Kamal: ratings rank, they don't cut): where a stay stands before price.
 *   4 = well rated (S2's score from its number of reviews), 3 = a little under that score (S2_fair_below), 2 = a lower
 *   score or few reviews, 1 = no score, 0 = a hostel or guesthouse that doesn't state its bathroom.
 */
export function stayTier(s, cfg = TIER_DEFAULTS) {
  const c = cfg.stay_checks;
  if (bathroomDoubt(s, cfg)) return 0;
  if (!hasScore(s)) return 1;
  if (!(s.review.count >= c.S2_min_reviews)) return 2;
  const under = c.S2_min_score_out_of_10 - s.review.score10;
  return under <= 1e-9 ? 4 : under <= c.S2_fair_below + 1e-9 ? 3 : 2;
}
const tierOf = (s) => (Number.isFinite(s.rating_tier) ? s.rating_tier : stayTier(s));
/** Rated as well as plans ask for, or better. */
export const wellRated = (s) => tierOf(s) === 4 && !sleepsUnstated(s);

/**
 * STAY-1: which of these stays a pre-pick may come from (plans, Recommended, Best value, Top rated): never a lower rated
 * or unscored one while a well-rated one fits. Well or fairly rated first, then the kind of stay the trip is about
 * (RESORT-1), then the well rated; a stay that states its capacity before any that doesn't. → (stay) => boolean, so several windows share one answer. Everything else stays listed.
 */
export function pickable(stays, brief) {
  const want = styleWant(brief);
  const kind = (s) => (want ? styleRank(s, want.kind) : 0);
  const rank = (s) => { const t = tierOf(s); return (sleepsUnstated(s) ? 0 : 1e4) + (t >= 3 ? 1000 + kind(s) * 10 + t : t * 10 + kind(s)); };
  const top = Math.max(-1, ...stays.map(rank));
  return (s) => rank(s) === top;
}
/** The stays a pre-pick may come from. */
export const pickableStays = (stays, brief) => stays.filter(pickable(stays, brief));
/** Added to a Recommended score (lower first), so lists follow the same order; 0 for a well-rated stay on a trip with no kind. */
export function tierCost(s, brief) {
  const want = styleWant(brief);
  const t = tierOf(s);
  return (sleepsUnstated(s) ? 1e9 : 0) + (t >= 3 ? (4 - t) * 1e6 : (4 - t) * 1e8) - (want ? styleRank(s, want.kind) * 1e7 : 0);
}
const ratedText = (s) => `Rated ${s.review.score10.toFixed(1)}/10 from ${(Number.isFinite(s.review.count) ? s.review.count : 0).toLocaleString('en-US')} reviews`;
/** STAY-1: why a stay that passed every check ranks below the well rated ("Rated 7.6/10 from 900 reviews"), or ''. */
export const lowTierText = (s) => { const t = tierOf(s); return t === 0 ? 'Bathroom not stated' : t === 4 ? '' : hasScore(s) ? ratedText(s) : 'No review score'; };

/** S5 (drop part): the nightly rate must be known. Unknown fees are labeled, not dropped. */
export const S5_price = (s) => known(s.total);

// ---- Failure lists ----------------------------------------------------------

/**
 * Every check a flight fails, in display order.
 * ctx = { config, brief, now, fastest: [outMin, backMin], suspended: Set of toggle names }
 */
export function flightFailures(f, ctx) {
  const { config: cfg, brief, now, fastest, suspended } = ctx;
  const fails = [];
  if (!hasLink(f)) fails.push('no_link');
  if (isExpired(f, now)) fails.push('expired');
  if (!F5_fare(f)) fails.push('F5_fare');
  if (!F1(f, cfg)) fails.push('F1');
  if (!F2(f, cfg, fastest)) fails.push('F2');
  // Decision #65 (rev 00044): mixed airlines with no stated ticketing is the only F3 problem → a caveat-able preference.
  f.f3_mixed_only = false;
  if (!F3(f, cfg)) { fails.push('F3'); f.f3_cause = f3Cause(f, cfg); f.f3_mixed_only = f.ticketing === 'missing' && F3({ ...f, ticketing: 'single' }, cfg); }
  // F3 needs the connection times; a cached fare with stops but no detail can't show they're safe.
  else if (f.directions.some((d) => d.stops > 0 && !d.connections_known)) fails.push('F3_unknown');
  if (!F4(f, cfg)) fails.push('F4');

  if (toggleOn(brief, 'nonstop_only', suspended) && f.directions.some((d) => d.stops > 0)) fails.push('T_nonstop');
  if (toggleOn(brief, 'no_overnight', suspended) && f.directions.some((d) => d.overnight)) fails.push('T_no_overnight');
  if (toggleOn(brief, 'depart_after', suspended)) {
    const after = clockToMin(brief.toggles.depart_after.value);
    if (f.directions.some((d) => timeOfDayMin(d.dep) < after)) fails.push('T_depart_after');
  }
  if (toggleOn(brief, 'arrive_before', suspended)) {
    const before = clockToMin(brief.toggles.arrive_before.value);
    if (f.directions.some((d) => timeOfDayMin(d.arr) > before)) fails.push('T_arrive_before');
  }
  return fails;
}

/** Every check a stay fails, in display order. ctx = { config, brief, now, suspended } */
export function stayFailures(s, ctx) {
  const { config: cfg, brief, now, suspended } = ctx;
  const fails = [];
  // AC30c drops a stay with no link, except one an adapter kept in test mode
  // (ITINERA_ALLOW_UNLINKED_STAYS); its row then says it has no booking link.
  if (!hasLink(s) && !s.unlinked_test_mode) fails.push('no_link');
  if (isExpired(s, now)) fails.push('expired');
  if (!S5_price(s)) fails.push('S5_price');
  // RESORT-2: a stay region's hotels were searched inside its areas; no minutes to a point or to the airport's city drop one.
  const spread = styleSpread(brief);
  if (!spread && !S1(s, cfg)) fails.push('S1');
  if (!S2(s, cfg, brief)) fails.push('S2');
  if (!S3(s, cfg, brief)) fails.push('S3');
  if (!S4(s)) fails.push('S4');
  // RESORT-1: on a trip about a kind of stay, a place the source types as a resort, an all-inclusive, a villa or a lodge
  // counts as a hotel does (#39), and says so. Any other type that doesn't state its bathroom says that (STAY-1).
  const typed = s.room.bathroom === 'missing' && S4(s) && Boolean(styleWant(brief)) && hotelKinds(s).some((k) => k !== 'beachfront');
  // Remember the assumption so the page can say so (decision #39).
  s.bathroom_assumed = typed || bathroomAssumed(s, cfg);
  s.rating_tier = stayTier(s, cfg);

  // R61 "walkable means walkable": measured on foot only, against this trip's
  // limit. A soft or guessed wish set aside (R22) only widens to the fallback
  // walk; "Allow stays up to 30 min by transit" (transit_ok) lets S1 decide,
  // and the stay is then marked not walkable. Either way the page shows the walk.
  const wk = brief.toggles.walkable;
  s.walk_shown = Boolean(wk && wk.on) && !spread && known(s.walk_min);
  s.not_walkable = false;
  if (wk && wk.on && !spread) {
    const limit = walkLimit(brief, cfg, suspended);
    const walks = known(s.walk_min) && s.walk_min <= limit;
    if (!walks && wk.transit_ok) s.not_walkable = true;
    else if (!walks) fails.push('T_walkable');
  }
  if (toggleOn(brief, 'free_cancellation_only', suspended) && !s.cancellation.free) fails.push('T_free_cancel');

  // Hotel class N★ or more (Loop 1, spec §3.3): the class must be listed by the source and ≥ N.
  if (toggleOn(brief, 'hotel_class', suspended)) {
    const min = brief.toggles.hotel_class.min_stars;
    if (!known(s.stars) || s.stars < min) fails.push('T_hotel_class');
  }
  // RESORT-1: the kind of stay they said plainly (only resorts). A soft wish or the AI's assumption only orders.
  if (styleFirm(brief) && !(suspended && suspended.has('stay_style')) && !styleFits(s, brief.toggles.stay_style.kind)) fails.push('T_stay_style');
  // Stay wishes (R25): pass only on "yes". "No" and "not stated" fail with
  // their own ids, so How we picked never blames a hotel for data the source
  // didn't send. A not-stated wish that was let in is remembered for the plan.
  s.unconfirmed = [];
  for (const { wish, toggle } of requiredWishes(brief, suspended)) {
    const state = (s.wish_states && s.wish_states[wish]) || 'unknown';
    if (state === 'yes') continue;
    if (state === 'unknown' && unstatedOk(brief, wish, toggle, suspended)) { s.unconfirmed.push(wish); continue; }
    fails.push(state === 'no' ? `T_no:${wish}` : `T_unstated:${wish}`);
  }
  // RESORT-2: the checks set aside for this run on a resort trip no stay passes (engine.js): kept as what this stay
  // misses, so its card and plan say so. Facts (price, link, party, a shared bathroom) are never set aside.
  delete s.missed;
  const off = suspended ? fails.filter((id) => suspended.has(`stay:${id}`) && asideStayCheck(id)) : [];
  if (off.length) { s.missed = off; return fails.filter((id) => !off.includes(id)); }
  return fails;
}

/** RESORT-2: a stay check that may be set aside when no stay passes on a resort trip: a preference, or a fact the source doesn't state. */
export function asideStayCheck(id) {
  if (id === 'S1' || id === 'S2' || id === 'T_stay_style' || id === 'T_walkable' || id === 'T_free_cancel' || id === 'T_hotel_class') return true;
  return id.startsWith('T_unstated:');
}

/** Fastest journey per direction across every offer on the route (F2's yardstick). */
export function fastestPerDirection(flights) {
  const n = Math.max(...flights.map((f) => f.directions.length));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(Math.min(...flights.filter((f) => f.directions[i]).map((f) => f.directions[i].journey_min)));
  }
  return out;
}

/**
 * Plain-words label for a check id (How we picked, no-good-plan sentence).
 * `kind` ('flight' | 'stay') names the type for the two checks both share,
 * so "How we picked" never shows two identical rows.
 */
export function checkLabel(id, cfg, brief, kind) {
  const anchor = brief.anchor.value;
  const fc = cfg.flight_checks;
  const sc = cfg.stay_checks;
  const type = kind === 'stay' ? 'Stays: ' : kind === 'flight' ? 'Flights: ' : '';
  const labels = {
    no_link: `${type}${type ? 'no' : 'No'} link to the source`,
    expired: `${type}${type ? 'price' : 'Price'} expired at the source`,
    F5_fare: 'Flights: fare unknown',
    F1: `Flights: more than ${fc.F1_max_stops} stop`,
    F2: `Flights: journey over ${fc.F2_max_journey_ratio} × the fastest`,
    F3: 'Flights: risky connection (too short, over 5 h, airport change or separate tickets)',
    F3_unknown: 'Flights: connection times unknown (cached fare, not confirmed)',
    F4: 'Flights: departs before 6 am or lands between midnight and 6 am',
    T_nonstop: 'Flights: not nonstop',
    T_no_overnight: 'Flights: overnight',
    T_depart_after: `Flights: departs before ${brief.toggles.depart_after ? brief.toggles.depart_after.value : ''}`,
    T_arrive_before: `Flights: arrives after ${brief.toggles.arrive_before ? brief.toggles.arrive_before.value : ''}`,
    S5_price: 'Stays: price unknown',
    S1: `Stays: more than ${sc.S1_max_minutes_to_anchor} min from ${anchor}`,
    S2: `Stays: rated under the ${sc.S2_min_score_out_of_10.toFixed(1)} you asked, or no score`,
    S3: "Stays: doesn't fit the party",
    S4: 'Stays: shared bathroom or dorm bed',
    T_walkable: `Stays: more than ${walkLimit(brief, cfg)} min walk from ${anchor}`,
    T_free_cancel: 'Stays: no free cancellation',

    T_stay_style: `Stays: not ${stylePlural(brief.toggles.stay_style && brief.toggles.stay_style.kind)}, as far as their listings say`,
    T_hotel_class: `Stays: hotel class not listed, or under ${brief.toggles.hotel_class ? brief.toggles.hotel_class.min_stars : ''}★`,
  };
  if (id.startsWith('T_no:')) return `Stays: no ${wishName(id.slice(5))}`;
  if (id.startsWith('T_unstated:')) return `Stays: the source doesn't say if ${wishIf(id.slice(11))}`;
  return labels[id] || id;
}

/** Short names for the R23 dead-end line ("risky connection (1)"). */
export function failName(id, cfg, brief) {
  const names = {
    no_link: 'no link to the source',
    expired: 'price expired at the source',
    F5_fare: 'fare unknown',
    F1: `${cfg.flight_checks.F1_max_stops + 1} or more stops`,
    F2: 'journey too long',
    F3: 'risky connection',
    F3_unknown: 'connection times unknown',
    F4: 'leaves or lands at night',
    S5_price: 'price unknown',
    S1: `more than ${cfg.stay_checks.S1_max_minutes_to_anchor} min from ${brief.anchor.value}`,
    S2: `rated under the ${cfg.stay_checks.S2_min_score_out_of_10.toFixed(1)} you asked, or no score`,
    S3: "doesn't fit the party",
    S4: 'shared bathroom or dorm bed',
  };
  if (id.startsWith('T_no:')) return `no ${wishName(id.slice(5))}`;
  if (id.startsWith('T_unstated:')) return `${wishName(id.slice(11))} not stated`;
  return names[id] || checkShortName(id, cfg, brief);
}

/** Short name of a check for the "<Check> ruled out every flight" sentence. */
export function checkShortName(id, cfg, brief) {
  const names = {
    T_nonstop: 'Nonstop only',
    T_no_overnight: 'No overnight flights',
    T_depart_after: 'Depart after',
    T_arrive_before: 'Arrive before',
    T_walkable: `Walkable to ${brief.anchor.value}`,
    T_free_cancel: 'Free cancellation only',

    T_stay_style: `Only ${stylePlural(brief.toggles.stay_style && brief.toggles.stay_style.kind)}`,
    T_hotel_class: `Hotel class ${brief.toggles.hotel_class ? brief.toggles.hotel_class.min_stars : ''}★ or more`,
  };
  // R53: never "Requiring pets" (read as the stays requiring them); blockingSentence words these itself.
  if (id.startsWith('T_no:') || id.startsWith('T_unstated:')) return `Must have ${wishNoun(id.split(':')[1])}`;
  return names[id] || checkLabel(id, cfg, brief).replace(/^(Flights|Stays): /, '');
}

