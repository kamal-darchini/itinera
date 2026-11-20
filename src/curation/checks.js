// Checks: the PM's definition of "good" (spec §3), one small function per check.
//
// Each check reads its threshold from config/good-criteria.json and returns
// true when the offer passes. failuresFor*() returns the ids of every check an
// offer fails, in a fixed order, so "How we picked" can count each dropped
// offer under its first failure and the "no good plan" view can see them all.

import { known, timeOfDayMin, clockToMin } from './time.js';
import { partySize } from './normalize.js';

// ---- Toggles ---------------------------------------------------------------

/** A toggle counts when it is on and not suspended for this run (overnight fallback). */
export function toggleOn(brief, name, suspended) {
  const t = brief.toggles[name];
  return Boolean(t && t.on) && !(suspended && suspended.has(name));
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

export const S2 = (s, cfg) =>
  known(s.review.score10) && known(s.review.count) &&
  s.review.score10 >= cfg.stay_checks.S2_min_score_out_of_10 && s.review.count >= cfg.stay_checks.S2_min_reviews;

/** S3: sleeps everyone, with ≤ 2 adults per room. */
export const S3 = (s, cfg, brief) =>
  known(s.room.sleeps) && known(s.room.rooms) &&
  s.room.sleeps >= partySize(brief) &&
  brief.travelers.adults <= cfg.stay_checks.S3_max_adults_per_room * s.room.rooms;

/** "Apart-hotel", "ApartHotel", "apart hotel" → "aparthotel". */
// Lower-case letters only, singular: "Hotels" (LiteAPI's type name) matches "hotel".
export const typeKey = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, '');

/**
 * S4: private room with a private bathroom.
 * The source said "private" → pass. It said "shared" → fail. It said nothing:
 * pass only for the property types in config S4_assume_private_for_types
 * (hotels, aparthotels: decision #39), marked as an assumption; anything else
 * (hostel, guesthouse, unknown type) stays unknown and fails.
 */
export function S4(s, cfg) {
  if (s.type === 'hostel dorm') return false;
  if (s.room.bathroom === 'private') return true;
  if (s.room.bathroom !== 'missing') return false;
  const assume = ((cfg && cfg.stay_checks.S4_assume_private_for_types) || []).map(typeKey);
  return assume.includes(typeKey(s.type));
}

/** True when S4 passed only by the hotel/aparthotel assumption (for "How we picked"). */
export const bathroomAssumed = (s, cfg) => s.room.bathroom === 'missing' && S4(s, cfg);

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
  if (!F3(f, cfg)) fails.push('F3');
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
  if (!S1(s, cfg)) fails.push('S1');
  if (!S2(s, cfg)) fails.push('S2');
  if (!S3(s, cfg, brief)) fails.push('S3');
  if (!S4(s, cfg)) fails.push('S4');
  // Remember the assumption so the page can say so (decision #39).
  s.bathroom_assumed = bathroomAssumed(s, cfg);

  if (toggleOn(brief, 'walkable', suspended)) {
    if (!known(s.walk_min) || s.walk_min > cfg.toggles.walkable_max_walk_min) fails.push('T_walkable');
  }
  if (toggleOn(brief, 'free_cancellation_only', suspended) && !s.cancellation.free) fails.push('T_free_cancel');
  if (toggleOn(brief, 'separate_beds', suspended) && !s.room.separate_beds) fails.push('T_separate_beds');
  // Hotel class N★ or more (Loop 1, spec §3.3): the class must be listed by the source and ≥ N.
  if (toggleOn(brief, 'hotel_class', suspended)) {
    const min = brief.toggles.hotel_class.min_stars;
    if (!known(s.stars) || s.stars < min) fails.push('T_hotel_class');
  }
  if (toggleOn(brief, 'must_haves', suspended)) {
    const need = brief.toggles.must_haves.items || [];
    if (need.some((item) => !s.amenities.includes(item))) fails.push('T_must_have');
  }
  return fails;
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
    S2: `Stays: rated under ${sc.S2_min_score_out_of_10.toFixed(1)}, or fewer than ${sc.S2_min_reviews} reviews`,
    S3: "Stays: doesn't fit the party",
    S4: 'Stays: shared or unknown bathroom',
    T_walkable: `Stays: more than ${cfg.toggles.walkable_max_walk_min} min walk from ${anchor}`,
    T_free_cancel: 'Stays: no free cancellation',
    T_separate_beds: 'Stays: no separate beds',
    T_must_have: 'Stays: missing a must-have',
    T_hotel_class: `Stays: hotel class not listed, or under ${brief.toggles.hotel_class ? brief.toggles.hotel_class.min_stars : ''}★`,
  };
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
    S2: 'too few or too low reviews',
    S3: "doesn't fit the party",
    S4: 'shared or unknown bathroom',
  };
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
    T_separate_beds: 'Separate beds',
    T_must_have: 'Your must-haves',
    T_hotel_class: `Hotel class ${brief.toggles.hotel_class ? brief.toggles.hotel_class.min_stars : ''}★ or more`,
  };
  return names[id] || checkLabel(id, cfg, brief).replace(/^(Flights|Stays): /, '');
}

