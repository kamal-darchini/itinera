// ============================================================================
// HOTEL-2 (decision 116, Kamal: "the traveler picks the card facts"): which small facts every hotel card shows, chosen
// by the traveler ("Show on cards" in the hotel step, or the chat: "show breakfast and distance to the beach on cards").
//
//   CARD_FACT_KEYS                      the facts one can pick; CARD_FACTS_MAX of them on a card
//   cleanFactKeys(keys)                 known keys only, once each, at most CARD_FACTS_MAX
//   cleanFactPlace(p)                   a place the distance is measured to: { name, lat, lng, city? } or null
//   suggestFacts(brief, { place })      a starting set from the trip (resort: meals + distance to its beach area;
//                                       city: walk to the anchor + cancellation): shown as "Suggested", changeable
//   cardFactItems(stay, keys, ctx)      the card's facts in order: [{ key, label, text, missing }]
//
// Plain code over the stay already on the page; no call. A fact the hotel doesn't give reads "not stated" (#115); a fact
// that comes with the hotel's details (room size, beds, check-in) reads "…" while those load. The distance is ours, from
// coordinates (straight line × 1.3 at 4.8 km/h, as lib/geo.ts), so it says "about".
// ============================================================================

import { known, fmtShortDate } from './time.js';
import { kmApart } from './prefs.js';
import { hotelClock, boardOf } from './present.js';
import { styleWant, styleSpread } from './style.js';

export const CARD_FACT_KEYS = ['board', 'place', 'cancel', 'room_size', 'beds', 'check_in'];
export const CARD_FACTS_MAX = 4;
/** What each fact is called in the "Show on cards" control. */
export const CARD_FACT_NAMES = { board: 'Meals', place: 'Distance', cancel: 'Free cancellation until', room_size: 'Room size', beds: 'Bed type', check_in: 'Check-in time' };
/** The facts that come with the hotel's details (GET /api/hotel), not the search. */
export const DETAIL_FACTS = ['room_size', 'beds', 'check_in'];

const cfFin = Number.isFinite;

export function cleanFactKeys(keys) {
  const out = [];
  for (const k of Array.isArray(keys) ? keys : []) if (CARD_FACT_KEYS.includes(k) && !out.includes(k) && out.length < CARD_FACTS_MAX) out.push(k);
  return out;
}

export function cleanFactPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const name = typeof p.name === 'string' ? p.name.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (!name || !cfFin(p.lat) || !cfFin(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  const city = typeof p.city === 'string' && /^[a-z0-9_]{2,40}$/.test(p.city) ? p.city : '';
  return { name, lat: Math.round(p.lat * 1e4) / 1e4, lng: Math.round(p.lng * 1e4) / 1e4, ...(city ? { city } : {}), ...(p.anchor === true ? { anchor: true } : {}) };
}

/**
 * A starting set from the trip, before the traveler picks: a resort trip leads with meals and the distance to its stay
 * region (its beach), a city trip with the walk to where they stay near and the cancellation. place: the trip's own
 * point ({ name, lat, lng }: the stay region's main area, else the anchor). → { keys, place, why }.
 */
/** @param {any} brief @param {{ place?: any }} [o] */
export function suggestFacts(brief, { place = null } = {}) {
  const resort = Boolean(styleWant(brief)) || styleSpread(brief);
  const pl = cleanFactPlace(place);
  const keys = resort ? ['board', 'place', 'cancel'] : ['place', 'cancel', 'board'];
  return { keys: cleanFactKeys(pl ? keys : keys.filter((k) => k !== 'place')), place: pl, why: resort ? 'resort' : 'city' };
}

/** Minutes on foot from a stay to a point, our estimate (lib/geo.ts: straight line × 1.3 at 4.8 km/h). */
export function walkMinutesTo(s, p) {
  if (!s || !p || !cfFin(s.lat) || !cfFin(s.lng) || !cfFin(p.lat) || !cfFin(p.lng)) return null;
  return Math.max(1, Math.round((kmApart(s.lat, s.lng, p.lat, p.lng) * 1.3 / 4.8) * 60));
}

function placeItem(s, p) {
  const label = p ? `To ${p.name}` : 'Distance';
  const min = walkMinutesTo(s, p);
  if (min === null) return { key: 'place', label, text: 'not stated', missing: true };
  if (min <= 45) return { key: 'place', label, text: `about ${min} min walk`, missing: false };
  const km = kmApart(s.lat, s.lng, p.lat, p.lng);
  return { key: 'place', label, text: `about ${km < 10 ? km.toFixed(1) : Math.round(km)} km`, missing: false };
}

/**
 * The card's chosen facts, in the order chosen: [{ key, label, text, missing }]. ctx: { place (for 'place'),
 * lead (the tab key: Closest already leads with the walk to the anchor, so that distance isn't said twice),
 * loading (the hotel's details are on their way: room size, beds and check-in read "…") }.
 */
export function cardFactItems(s, keys, ctx = {}) {
  const out = [];
  const nf = (key, label) => ({ key, label, text: ctx.loading && DETAIL_FACTS.includes(key) ? '…' : 'not stated', missing: true });
  for (const k of cleanFactKeys(keys)) {
    if (k === 'board') { const b = boardOf(s); out.push(b ? { key: k, label: 'Meals', text: b, missing: false } : nf(k, 'Meals')); }
    if (k === 'place') { if (!(ctx.lead === 'closest' && ctx.place && ctx.place.anchor)) out.push(placeItem(s, ctx.place)); }
    if (k === 'cancel') {
      const c = s && s.cancellation;
      if (!c || typeof c.free !== 'boolean') out.push(nf(k, 'Cancellation'));
      else out.push({ key: k, label: 'Cancellation', text: !c.free ? 'non-refundable' : known(c.deadline) ? `free until ${fmtShortDate(c.deadline)}` : 'free', missing: false });
    }
    if (k === 'room_size') { const m = s && s.room && s.room.size_m2; out.push(cfFin(m) && m > 0 ? { key: k, label: 'Room', text: `${Math.round(m)} m²`, missing: false } : nf(k, 'Room size')); }
    if (k === 'beds') { const b = s && s.room && known(s.room.beds) ? String(s.room.beds).trim() : ''; out.push(b ? { key: k, label: 'Beds', text: b.replace(/^Rooms have: /, ''), missing: false } : nf(k, 'Beds')); }
    if (k === 'check_in') { const t = hotelClock(s && s.check_in); out.push(t ? { key: k, label: 'Check-in', text: `from ${t}`, missing: false } : nf(k, 'Check-in')); }
  }
  return out;
}
