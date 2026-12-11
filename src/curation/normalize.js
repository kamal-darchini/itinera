// Normalize: turn a raw offer from any source into one common Offer shape,
// and compute the derived numbers the checks and plans need
// (journey times, layovers, bag costs, totals).
//
// Every field from spec §5 is present on the result: either a value or the
// string 'missing' (AC5). Nothing here decides whether an offer is good;
// that is checks.js.

import { MISSING, known, minutesBetween, localDate, nightsBetween } from './time.js';
import { cabinKey } from './cabin-label.js';

/** Party size helpers. brief.travelers = { adults, children: [ages] }. */
export function partySize(brief) {
  return brief.travelers.adults + brief.travelers.children.length;
}

export function tripNights(brief) {
  return brief.dates.nights;
}

/**
 * Stay dates (spec §4, AC32): a stay runs from the local date the outbound
 * flight lands to the local date the return flight leaves, so an overnight
 * flight never pays for an unused night. Each flight therefore implies its
 * own stay window; stays are searched and priced per window.
 */
export function stayWindow(flight, brief) {
  const [out, back] = flight.directions;
  return makeWindow(localDate(out.arr), back ? localDate(back.dep) : brief.dates.end);
}

/** The window the traveler typed (trip dates), used when no flight sets one. */
export function briefWindow(brief) {
  return makeWindow(brief.dates.start, brief.dates.end);
}

function makeWindow(checkIn, checkOut) {
  return { check_in: checkIn, check_out: checkOut, nights: nightsBetween(checkIn, checkOut), key: `${checkIn}>${checkOut}` };
}

/** Decision #71: a photo URL the page may show: https only (no data:, javascript: or http:), else missing. */
const photoUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>()]+$/.test(u) ? u : MISSING);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
/**
 * Decision #71: the hotel's description (HTML from the source) as plain text.
 * Paragraphs and line breaks become new lines, every tag is dropped, entities
 * are decoded and spaces collapsed. The page escapes it again when it shows it.
 */
export function plainText(html) {
  if (typeof html !== 'string') return '';
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (ENTITIES[e.toLowerCase()] !== undefined) return ENTITIES[e.toLowerCase()];
      const n = e[0] === '#' ? (e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NaN;
      return Number.isFinite(n) && n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    });
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, 4000);
}

function orMissing(v) {
  return known(v) ? v : MISSING;
}

/** True when travelers must clear immigration/customs at this layover (a border is crossed). */
function isInternationalLayover(inSeg, outSeg, airports) {
  const country = (code) => (airports[code] ? airports[code].country : MISSING);
  const here = country(inSeg.to);
  return country(inSeg.from) !== here || country(outSeg.to) !== here;
}

function normalizeDirection(dir, airports) {
  const segs = dir.segments.map((s) => ({
    carrier: orMissing(s.carrier),
    airline: orMissing(s.airline),
    flight_no: orMissing(s.flight_no),
    // Roadmap Now #1: the operating airline, only when the source names it (codeshare twins, codeshare.js).
    ...(typeof s.operating === 'string' && s.operating.trim() ? { operating: s.operating.trim() } : {}),
    from: s.from,
    to: s.to,
    dep: s.dep,
    dep_tz: s.dep_tz,
    arr: s.arr,
    arr_tz: s.arr_tz,
    dep_terminal: orMissing(s.dep_terminal),
    arr_terminal: orMissing(s.arr_terminal),
    duration_min: minutesBetween(s.dep, s.dep_tz, s.arr, s.arr_tz),
    // Kamal round 6: the cabin of this flight, only when the source lists it.
    ...(cabinKey(s.cabin) ? { cabin: cabinKey(s.cabin) } : {}),
  }));

  const layovers = [];
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i];
    const b = segs[i + 1];
    // Spec §5 lists "international (immigration/customs)" and "terminal change"
    // as per-layover data from the source. When the source says, we believe it;
    // otherwise we derive a conservative guess from airports and terminals.
    const given = (dir.layovers && dir.layovers[i]) || {};
    layovers.push({
      airport: a.to,
      city: airports[a.to] ? airports[a.to].city : a.to,
      minutes: minutesBetween(a.arr, a.arr_tz, b.dep, b.dep_tz),
      airport_change: a.to !== b.from,
      // Unknown terminals count as no change; the 60/90-minute rule still applies.
      terminal_change: known(given.terminal_change)
        ? given.terminal_change
        : known(a.arr_terminal) && known(b.dep_terminal) && a.arr_terminal !== b.dep_terminal,
      international: known(given.international) ? given.international : isInternationalLayover(a, b, airports),
    });
  }

  const first = segs[0];
  const last = segs[segs.length - 1];
  // A cached fare (e.g. Travelpayouts) gives only the stop count, not the
  // connecting flights. Then `stops` comes from the source and the layovers
  // are unknown, which F3 must not read as "no risky layover".
  const detailed = dir.connections_known !== false;
  return {
    segments: segs,
    layovers,
    stops: detailed ? segs.length - 1 : dir.stops,
    connections_known: detailed,
    dep: first.dep,
    dep_tz: first.dep_tz,
    arr: last.arr,
    arr_tz: last.arr_tz,
    from: first.from,
    to: last.to,
    journey_min: minutesBetween(first.dep, first.dep_tz, last.arr, last.arr_tz),
    // Overnight = the trip lands on a later local calendar day than it departs.
    overnight: localDate(last.arr) > localDate(first.dep),
    airline: first.airline,
    carrier: first.carrier,
  };
}

/**
 * Bag cost for the party, per spec F5.
 * Per traveler per direction: 1 carry-on, plus 1 checked bag if the trip is
 * ≥ 7 nights or the traveler asked. A fee the source gives is `known`;
 * otherwise we estimate it from the config table and say so.
 */
export function computeBags(raw, directions, brief, config) {
  const est = config.bag_estimates;
  const travelers = partySize(brief);
  const asked = brief.toggles.checked_bags || { on: false, mark: 'default' };
  // D-5: a traveler who turned the checked-bag switch off by hand gets no assumed bag.
  // Loop 10 (row 14): "carry-on only" read from the text opts out the same way.
  const bagPref = brief.prefs && brief.prefs.checked_bag ? brief.prefs.checked_bag.value : null;
  const optedOut = (!asked.on && asked.mark === 'set') || bagPref === 'no';
  const needChecked =
    (!optedOut && tripNights(brief) >= config.flight_checks.F5_checked_bag_from_nights) || Boolean(asked.on) || bagPref === 'yes';
  const carrierFees = est.carrier_fees[directions[0].carrier] || null;
  const fees = raw.bags || {};

  let total = 0;
  let estimated = 0;
  for (const dir of directions) {
    const carry = config.flight_checks.F5_carry_on_per_traveler;
    let carryFee;
    if (known(fees.carry_on)) carryFee = fees.carry_on;
    else {
      carryFee = carrierFees ? carrierFees.carry_on
        : raw.carrier_type === 'low_cost' ? est.carry_on_low_cost : est.carry_on_full_service;
      estimated += carryFee * carry * travelers;
    }
    total += carryFee * carry * travelers;

    if (needChecked) {
      let checkedFee;
      if (known(fees.checked)) checkedFee = fees.checked;
      else {
        const long = dir.journey_min >= est.long_flight_from_hours * 60;
        checkedFee = carrierFees ? carrierFees.checked : long ? est.checked_long : est.checked_short;
        estimated += checkedFee * travelers;
      }
      total += checkedFee * travelers;
    }
  }

  const anyMissing = !known(fees.carry_on) || (needChecked && !known(fees.checked));
  return {
    total,
    estimated_part: estimated,
    status: anyMissing ? 'estimated' : 'known',
    checked_included: needChecked,
  };
}

/** Fare for the whole party, or null if a needed traveler-type fare is unknown. */
export function partyFare(raw, brief) {
  const fare = raw.fare || {};
  if (!known(fare.adult)) return null;
  const kids = brief.travelers.children.length;
  if (kids > 0 && !known(fare.child)) return null;
  return fare.adult * brief.travelers.adults + (kids > 0 ? fare.child * kids : 0);
}

const COMMON = (raw) => ({
  id: raw.id,
  kind: raw.kind,
  source: orMissing(raw.source),
  price_type: orMissing(raw.price_type),
  retrieved_at: orMissing(raw.retrieved_at),
  expires_at: orMissing(raw.expires_at),
  currency: orMissing(raw.currency),
  item_url: orMissing(raw.item_url),
  search_url: orMissing(raw.search_url),
  // Roadmap #4: the source gives only the oldest the price can be (Aviasales cache: 48 h).
  age_is_max: raw.age_is_max === true,
  // PRICE-TRUST: the source said it did not confirm this price with a seller (Ignav "unverified").
  ...(raw.price_unconfirmed === true ? { price_unconfirmed: true } : {}),
  // B5 fare truth (lib/fare-check.ts): what the check by id said (verified / changed / unverified), and the fare before a change.
  ...(['verified', 'changed', 'unverified'].includes(raw.fare_check) ? { fare_check: raw.fare_check } : {}),
  ...(raw.fare_check === 'changed' && Number.isFinite(raw.fare_was) ? { fare_was: raw.fare_was } : {}),
  // Test mode only (ITINERA_ALLOW_UNLINKED_STAYS): a stay kept without a link.
  unlinked_test_mode: raw.unlinked_test_mode === true,
});

/** Raw flight → normalized flight offer. */
export function normalizeFlight(raw, brief, config, airports) {
  const directions = raw.directions.map((d) => normalizeDirection(d, airports));
  const fare = partyFare(raw, brief);
  const bags = computeBags(raw, directions, brief, config);
  return {
    ...COMMON(raw),
    carrier_type: orMissing(raw.carrier_type),
    ticketing: orMissing(raw.ticketing),
    fare_per_traveler: { adult: orMissing(raw.fare && raw.fare.adult), child: orMissing(raw.fare && raw.fare.child) },
    bag_fees: { carry_on: orMissing(raw.bags && raw.bags.carry_on), checked: orMissing(raw.bags && raw.bags.checked) },
    directions,
    airline: directions[0].airline,
    stops_max: Math.max(...directions.map((d) => d.stops)),
    journey_total_min: directions.reduce((s, d) => s + d.journey_min, 0),
    fare_total: fare === null ? MISSING : fare,
    // PM-10: the source priced each child at the adult fare (searched as adults).
    children_as_adults: raw.children_priced_as_adults === true,
    // Kamal (seat choice): only what the source says. Ignav gives no fare brand or seat data, so this is
    // 'unknown' today; a source that does would set 'included' or 'not_included' (and the brand's name).
    seat_choice: ['included', 'not_included'].includes(raw.seat_choice) ? raw.seat_choice : 'unknown',
    fare_brand: typeof raw.fare_brand === 'string' && raw.fare_brand.trim() ? raw.fare_brand.trim().slice(0, 40) : null,
    // Kamal round 6: the fare's cabin as the source states it (Ignav's cabin_class); null when it doesn't say.
    provider_cabin: cabinKey(raw.cabin_class),
    // Decision #86: the last search offered it, this one didn't list it, and a re-check by its id priced it.
    rechecked: raw.rechecked === true,
    bags,
    total: fare === null ? MISSING : fare + bags.total,
  };
}

const WISH_KEYS = ['breakfast', 'separate_beds', 'parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac'];
function wishStates(raw) {
  const out = {};
  const amen = raw.amenities || [];
  for (const w of WISH_KEYS) out[w] = w === 'separate_beds' ? (raw.room && raw.room.separate_beds ? 'yes' : 'no') : amen.includes(w) ? 'yes' : 'no';
  const given = raw.wish_states || {};
  for (const w of WISH_KEYS) if (['yes', 'no', 'unknown'].includes(given[w])) out[w] = given[w];
  return out;
}

/** Raw stay → normalized stay offer, priced for one stay window (default: the trip dates). */
export function normalizeStay(raw, brief, win = briefWindow(brief)) {
  const nights = win.nights;
  const p = raw.price || {};
  const toAnchor = raw.to_anchor || {};
  const walk = known(toAnchor.walk_min) ? toAnchor.walk_min : null;
  const transit = known(toAnchor.transit_min) ? toAnchor.transit_min : null;
  // Minutes to the anchor "on foot or by public transit" (S1): the quicker one.
  let minutes = MISSING;
  let mode = MISSING;
  if (walk !== null && (transit === null || walk <= transit)) { minutes = walk; mode = 'walk'; }
  else if (transit !== null) { minutes = transit; mode = 'transit'; }

  const feesKnown = known(p.fees_per_night) || known(p.fees_per_stay);
  const fees = (known(p.fees_per_night) ? p.fees_per_night * nights : 0) + (known(p.fees_per_stay) ? p.fees_per_stay : 0);
  const priceKnown = known(p.nightly);
  // Taxes may come as a total for these dates or per night (scaled to the window).
  const taxes = known(p.taxes_total) ? p.taxes_total : known(p.taxes_per_night) ? p.taxes_per_night * nights : 0;
  const total = priceKnown ? p.nightly * nights + taxes + fees : MISSING;

  const review = raw.review || {};
  // STAY-1: 0 is how LiteAPI sends "no score" (never a rating of 0).
  const score10 = known(review.score) && known(review.scale) && review.score > 0 ? Math.round((review.score / review.scale) * 100) / 10 : MISSING;

  return {
    ...COMMON(raw),
    name: orMissing(raw.name),
    type: orMissing(raw.type),
    // Hotel class as the source lists it (spec R21). 0 or absent = not listed;
    // Itinera never estimates a class.
    stars: Number.isFinite(raw.stars) && raw.stars > 0 ? raw.stars : MISSING,
    area: orMissing(raw.area),
    address: orMissing(raw.address), // roadmap #5: the street address, when the source gives one
    lat: orMissing(raw.lat),
    lng: orMissing(raw.lng),
    walk_min: walk === null ? MISSING : walk,
    transit_min: transit === null ? MISSING : transit,
    minutes_to_anchor: minutes,
    anchor_mode: mode,
    // RESORT-1: what the hotel was judged to be (the AI's stored judgment), the area of a spread-out trip it is near,
    // and whether the rate itself is all-inclusive. Absent on every other trip.
    ...(Array.isArray(raw.stay_kinds) ? { stay_kinds: raw.stay_kinds } : {}),
    ...(raw.near_area ? { near_area: raw.near_area } : {}),
    ...(raw.board_all_inclusive === true ? { board_all_inclusive: true } : {}),
    terrain_note: orMissing(raw.terrain_note),
    // R43 (PM-9): the source's own hotel id, so offers at the same hotel can be matched.
    hotel_id: orMissing(raw.hotel_id),
    airport_transfer_min: orMissing(raw.airport_transfer_min),
    review: { score: review.score === 0 ? MISSING : orMissing(review.score), scale: orMissing(review.scale), count: orMissing(review.count), score10 },
    room: {
      type: orMissing(raw.room && raw.room.type),
      rooms: orMissing(raw.room && raw.room.rooms),
      sleeps: raw.room && raw.room.sleeps > 0 ? raw.room.sleeps : MISSING,
      beds: orMissing(raw.room && raw.room.beds),
      separate_beds: Boolean(raw.room && raw.room.separate_beds),
      bathroom: orMissing(raw.room && raw.room.bathroom),
    },
    nightly: orMissing(p.nightly),
    taxes_total: known(p.taxes_total) || known(p.taxes_per_night) ? taxes : MISSING,
    fees_total: feesKnown ? fees : MISSING,
    fees_known: feesKnown,
    nights,
    check_in_date: win.check_in,
    check_out_date: win.check_out,
    total,
    cancellation: {
      free: Boolean(raw.cancellation && raw.cancellation.free),
      deadline: orMissing(raw.cancellation && raw.cancellation.deadline),
    },
    amenities: raw.amenities || [],
    // Stay wishes (R25): yes / no / unknown each. A source that states them
    // (LiteAPI: board type, room name) sends `wish_states`; sample data gives
    // full amenity lists, so absent there means "no".
    wish_states: wishStates(raw),
    check_in: orMissing(raw.check_in),
    check_out: orMissing(raw.check_out),
    // Roadmap #20: the meal plan in the source's own words ("Breakfast Included"); missing drops its row.
    board: typeof raw.board === 'string' && raw.board.trim() ? raw.board.trim() : MISSING,
    // Decision #71: the hotel's photo (https only) and its own description as plain text.
    photo: {
      main: photoUrl(raw.photo && raw.photo.main),
      thumb: photoUrl(raw.photo && (raw.photo.thumb || raw.photo.main)),
      credit: orMissing(raw.photo && raw.photo.credit),
      sample: Boolean(raw.photo && raw.photo.sample),
    },
    description: plainText(raw.description) || MISSING,
  };
}
