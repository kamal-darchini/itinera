// ============================================================================
// Kamal #72: a varied short list for the mix-and-match page. Plain code, no LLM.
//
//   varietyHotels(goodStays, { plans, cap })  → up to 6 hotels per city, chosen
//       for variety (price band, area, hotel class), not just the cheapest:
//         1. hotels already in the plans ('in_plan', with in_plans: [plan keys])
//         2. the cheapest, the closest to the anchor, the best rated (each skipped
//            when that hotel is already listed, e.g. as a plan's stay)
//         3. then fill: a new price band first, then a new area, then a new class
//            (ties: rating, then price, then id)
//       Each hotel carries its photo, description, address, coordinates and its
//       cheapest good offer per stay window (`windows[key].offer_id` is the id of
//       that offer in result.stays / stays_by_window, so the page can swap it in).
//   flightChoices(flights, cap)  → up to 5 good flights, by total, then journey, then id.
//
// Only offers that passed every check go in. Same input → same list.
// ============================================================================

import { known } from './time.js';
import { pickable } from './checks.js';

export const HOTELS_PER_CITY = 6;
export const FLIGHTS_PER_LEG = 5;

const orNull = (v) => (known(v) ? v : null);
const hotelKey = (s) => (known(s.hotel_id) ? String(s.hotel_id) : `name:${s.name}`);
const nightlyOf = (s) => (Number.isFinite(s.total) && s.nights > 0 ? s.total / s.nights : Infinity);
const scoreOf = (h) => (Number.isFinite(h.review.score10) ? h.review.score10 : -1);

/** One hotel from its good offers (any windows): facts from its cheapest offer, prices per window. */
function hotelFrom(offers) {
  const byPrice = [...offers].sort((a, b) => nightlyOf(a) - nightlyOf(b) || String(a.id).localeCompare(String(b.id)));
  const rep = byPrice[0];
  const windows = {};
  for (const s of byPrice) {
    const key = `${s.check_in_date}>${s.check_out_date}`;
    if (windows[key]) continue; // byPrice: the first is the cheapest for these dates
    windows[key] = {
      offer_id: s.id, check_in: s.check_in_date, check_out: s.check_out_date, nights: s.nights,
      total: s.total, nightly: Math.round(nightlyOf(s) * 100) / 100,
      refundable: Boolean(s.cancellation && s.cancellation.free), cancellation_deadline: orNull(s.cancellation && s.cancellation.deadline),
      room_type: orNull(s.room && s.room.type), price_type: orNull(s.price_type), item_url: orNull(s.item_url),
    };
  }
  return {
    hotel_id: hotelKey(rep),
    name: rep.name, type: orNull(rep.type), stars: orNull(rep.stars), area: orNull(rep.area),
    address: orNull(rep.address),
    lat: orNull(rep.lat), lng: orNull(rep.lng),
    walk_min: orNull(rep.walk_min), transit_min: orNull(rep.transit_min),
    minutes_to_anchor: orNull(rep.minutes_to_anchor), anchor_mode: orNull(rep.anchor_mode),
    review: { score10: orNull(rep.review && rep.review.score10), count: orNull(rep.review && rep.review.count) },
    photo: rep.photo || { main: null, thumb: null, credit: null, sample: false },
    description: orNull(rep.description),
    nightly_from: nightlyOf(rep),
    windows,
  };
}

/**
 * goodStays: normalized stays that passed every check, across the searched windows.
 * opts.plans: the plans (1-city: plan.stay; 2-city: plan.stays[opts.cityIndex]).
 */
export function varietyHotels(goodStays, opts = {}) {
  const cap = opts.cap || HOTELS_PER_CITY;
  const groups = new Map();
  for (const s of goodStays || []) {
    if (!s || (s.failures && s.failures.length)) continue;
    const k = hotelKey(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  // RESORT-1: the short list is of the kind of stay the trip wants, while any passes (opts.brief). STAY-1: and of the
  // well-rated ones while any fits; a plan's own hotel is always in it.
  const inPlan = new Set((opts.plans || []).map((p) => (Number.isInteger(opts.cityIndex) ? (p.stays || [])[opts.cityIndex] : p.stay)).filter(Boolean).map(hotelKey));
  const fit = pickable([...groups.values()].flat(), opts.brief);
  const all = [...groups.keys()].filter((k) => inPlan.has(k) || groups.get(k).some(fit)).sort().map((k) => hotelFrom(groups.get(k)));
  if (!all.length) return [];

  // Price bands: tertiles of the nightly price among the good hotels.
  const byNightly = [...all].sort((a, b) => a.nightly_from - b.nightly_from || a.hotel_id.localeCompare(b.hotel_id));
  byNightly.forEach((h, i) => { h.band = ['low', 'mid', 'high'][Math.min(2, Math.floor((i * 3) / byNightly.length))]; });

  const picked = [];
  const has = (h) => picked.includes(h);
  const add = (h, why) => { if (h && !has(h) && picked.length < cap) { h.picked_for = why; picked.push(h); } };

  // 1. Hotels in the plans, in plan order, with their plan keys.
  const inPlans = new Map();
  for (const p of opts.plans || []) {
    const s = Number.isInteger(opts.cityIndex) ? (p.stays || [])[opts.cityIndex] : p.stay;
    if (!s) continue;
    const h = all.find((x) => x.hotel_id === hotelKey(s));
    if (!h) continue; // a closest plan's stay that failed a check is not in the good list
    if (!inPlans.has(h)) inPlans.set(h, []);
    inPlans.get(h).push(p.key);
  }
  for (const [h, keys] of inPlans) { h.in_plans = keys; add(h, 'in_plan'); }

  // 2. The cheapest, the closest and the best rated of all good hotels (skipped when already listed).
  const by = (f) => [...all].sort(f)[0];
  add(byNightly[0], 'lowest_price');
  add(by((a, b) => (a.minutes_to_anchor ?? Infinity) - (b.minutes_to_anchor ?? Infinity) || a.nightly_from - b.nightly_from || a.hotel_id.localeCompare(b.hotel_id)), 'closest');
  add(by((a, b) => scoreOf(b) - scoreOf(a) || (b.review.count || 0) - (a.review.count || 0) || a.nightly_from - b.nightly_from || a.hotel_id.localeCompare(b.hotel_id)), 'top_rated');

  // 3. Variety: a new price band, then a new area, then a new class.
  while (picked.length < cap) {
    const rest = all.filter((h) => !has(h));
    if (!rest.length) break;
    const bands = new Set(picked.map((h) => h.band));
    const areas = new Set(picked.map((h) => h.area));
    const classes = new Set(picked.map((h) => h.stars));
    const novelty = (h) => (bands.has(h.band) ? 0 : 4) + (areas.has(h.area) ? 0 : 2) + (classes.has(h.stars) ? 0 : 1);
    rest.sort((a, b) => novelty(b) - novelty(a) || scoreOf(b) - scoreOf(a) || a.nightly_from - b.nightly_from || a.hotel_id.localeCompare(b.hotel_id));
    add(rest[0], 'variety');
  }
  return picked.map(({ nightly_from, ...h }) => ({ in_plans: [], ...h, nightly_from: Math.round(nightly_from * 100) / 100 }));
}

/**
 * Up to `cap` flights that passed every check: lowest total first, then shortest journey, then id.
 * Decision #86: a flight a re-check by id brought back keeps a place (the traveler saw it last time).
 */
export function flightChoices(flights, cap = FLIGHTS_PER_LEG) {
  const total = (f) => (Number.isFinite(f.total) ? f.total : Infinity);
  const journey = (f) => (Number.isFinite(f.journey_total_min) ? f.journey_total_min : (f.directions || []).reduce((n, d) => n + (d.journey_min || 0), 0));
  const order = (a, b) => total(a) - total(b) || journey(a) - journey(b) || String(a.id).localeCompare(String(b.id));
  const ok = (flights || []).filter((f) => f && f.failures && f.failures.length === 0).sort(order);
  const back = ok.filter((f) => f.rechecked).slice(0, cap);
  return [...back, ...ok.filter((f) => !f.rechecked).slice(0, cap - back.length)].sort(order);
}
