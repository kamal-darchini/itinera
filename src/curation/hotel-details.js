// Decision #78: a hotel's details from GET /api/hotel/<run>/<hotel> (LiteAPI /data/hotel),
// merged into the page's stays. View logic only (no calls, no HTML).
//
// details = { hotel_id, check_in?: "15:00", check_out?: "12:00", rooms?: [{ name, beds }], bed_types?: [..] }
// Every field is optional; one that is missing drops its line (never "unknown").

import { known } from './time.js';
import { hotelClock } from './present.js';

/** Every stay offer in a result (any list, any window, any city, the plans), by walking it. */
function eachStay(root, fn) {
  const seen = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 10 || seen.has(v)) return;
    seen.add(v);
    if (!Array.isArray(v) && v.kind === 'stay' && typeof v.id === 'string') fn(v);
    for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x, depth + 1);
  };
  walk(root, 0);
}

/** The stay offer with this id in a result, or null. */
export function findStay(root, id) {
  let hit = null;
  eachStay(root, (s) => { if (!hit && s.id === id) hit = s; });
  return hit;
}

/** May this stay ask for details (a LiteAPI stay with its hotel id)? */
export const detailsHotelId = (s) => (s && s.source === 'LiteAPI' && known(s.hotel_id) && /^[A-Za-z0-9-]{1,40}$/.test(String(s.hotel_id)) ? String(s.hotel_id) : '');

const roomKey = (t) => String(t || '').replace(/^\d+\s+rooms\s+·\s+/i, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The beds for a booked room: that room's beds when its name matches one of the hotel's
 * rooms ({ text: "Double bed", matched: true }), else the hotel's bed types
 * ({ text: "Rooms have: Double bed, Single bed", matched: false }), else null.
 */
export function bedsForRoom(details, roomType) {
  if (!details) return null;
  const k = roomKey(roomType);
  const room = k && (details.rooms || []).find((r) => roomKey(r.name) === k);
  if (room && room.beds) return { text: room.beds, matched: true };
  const types = (details.bed_types || []).filter(Boolean);
  return types.length ? { text: `Rooms have: ${types.join(', ')}`, matched: false } : null;
}

/** HOTEL-2: the booked room's size in m² when its name matches one of the hotel's rooms; null otherwise (never guessed). */
export function sizeForRoom(details, roomType) {
  const k = details && roomKey(roomType);
  const room = k && (details.rooms || []).find((r) => roomKey(r.name) === k);
  return room && Number.isFinite(room.size_m2) && room.size_m2 > 0 ? room.size_m2 : null;
}

/** HOTEL-2: the hotel's photos from its details ([{ url, caption? }], https only), [] when none. */
export function photosOf(details) {
  return (details && Array.isArray(details.images) ? details.images : [])
    .filter((x) => x && typeof x.url === 'string' && /^https:\/\//.test(x.url))
    .slice(0, 12)
    .map((x) => (typeof x.caption === 'string' && x.caption ? { url: x.url, caption: x.caption } : { url: x.url }));
}

/**
 * HOTEL-2: a card's photos: the main photo first, then the hotel's own (deduped), at most `max`.
 * photo: { main, thumb, more? }. → [{ url, caption }]; [] when there is no photo at all.
 */
export function cardPhotos(photo, max = 5) {
  const p = photo || {};
  const out = [];
  const add = (url, caption = '') => { if (url && typeof url === 'string' && !out.some((x) => x.url === url) && out.length < max) out.push({ url, caption }); };
  add(p.main || p.thumb || '');
  for (const x of Array.isArray(p.more) ? p.more : []) add(x && x.url, (x && x.caption) || '');
  return out;
}

/** "Check-in from 3:00 pm · Check-out by 12:00 pm" (either part alone when only one is given), or ''. */
export function timesLine(details) {
  const inAt = hotelClock(details && details.check_in);
  const outAt = hotelClock(details && details.check_out);
  return [inAt ? `Check-in from ${inAt}` : '', outAt ? `Check-out by ${outAt}` : ''].filter(Boolean).join(' · ');
}

/** The pop-up's lines for one stay: [{ key, label, text }]; [] when the hotel gave nothing we show. */
export function detailsLines(details, roomType) {
  if (!details) return [];
  const out = [];
  const t = timesLine(details);
  if (t) out.push({ key: 'times', label: '', text: t });
  const beds = bedsForRoom(details, roomType);
  if (beds) out.push({ key: 'beds', label: beds.matched ? 'Beds' : '', text: beds.text });
  return out;
}

/**
 * Merge one hotel's details into every stay of that hotel in `root` (the result, the swaps):
 * check-in and check-out times where the stay has none, and the room's beds where the
 * stay lists none. Returns how many stays changed (0: nothing to redraw).
 */
export function applyHotelDetails(root, details) {
  if (!details || !details.hotel_id) return 0;
  let changed = 0;
  eachStay(root, (s) => {
    if (detailsHotelId(s) !== details.hotel_id) return;
    let c = false;
    if (!hotelClock(s.check_in) && hotelClock(details.check_in)) { s.check_in = details.check_in; c = true; }
    if (!hotelClock(s.check_out) && hotelClock(details.check_out)) { s.check_out = details.check_out; c = true; }
    const beds = bedsForRoom(details, s.room && s.room.type);
    if (beds && s.room && !known(s.room.beds)) { s.room.beds = beds.text; c = true; }
    // HOTEL-2: the booked room's size when its name matches one of the hotel's rooms, and the hotel's photos.
    const size = sizeForRoom(details, s.room && s.room.type);
    if (size && s.room && !Number.isFinite(s.room.size_m2)) { s.room.size_m2 = size; c = true; }
    const more = photosOf(details);
    if (more.length && !(s.photo && Array.isArray(s.photo.more) && s.photo.more.length)) { s.photo = { ...(s.photo || {}), more }; c = true; }
    if (c) changed += 1;
  });
  return changed;
}
