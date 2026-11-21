// ============================================================================
// HOTEL MAP SNAPSHOT (Kamal round 8, decision #73): "a snapshot of map of the
// hotel, so users get a general idea of where in town the hotel is."
//
// Plain code, no API key and no paid call: a few OpenStreetMap tiles placed
// around the hotel, with a pin for the hotel and a dot for the place the walk
// time is measured to (the traveler's area, else the city centre), when both
// fit. The browser loads the tiles; attribution "© OpenStreetMap" is required.
// Before anything public (gate #2) the tile source must be reviewed (the OSM
// tile policy is for light use).
// ============================================================================

export const MAP_W = 320;
export const MAP_H = 150;
export const TILE = 256;
export const TILE_URL = 'https://tile.openstreetmap.org';

const ok = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) < 85;

/** World pixel position at zoom z (Web Mercator). */
export function worldPx(lat, lng, z) {
  const n = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

/**
 * The snapshot for a hotel: { zoom, tiles: [{ url, left, top }], pin: {x, y}, anchor: {x, y, name} | null }
 * in box pixels (w × h). The closest zoom (16 down to 13) that fits both the hotel and
 * the anchor with a margin; when the anchor is too far, zoom 15 on the hotel alone.
 * null without hotel coordinates.
 */
export function minimap(hotel, anchor, w = MAP_W, h = MAP_H) {
  if (!ok(hotel)) return null;
  const pad = 22;
  let zoom = 15;
  let both = false;
  if (ok(anchor)) {
    for (let z = 16; z >= 13; z--) {
      const a = worldPx(hotel.lat, hotel.lng, z);
      const b = worldPx(anchor.lat, anchor.lng, z);
      if (Math.abs(a.x - b.x) <= w - 2 * pad && Math.abs(a.y - b.y) <= h - 2 * pad) { zoom = z; both = true; break; }
    }
  }
  const hp = worldPx(hotel.lat, hotel.lng, zoom);
  const ap = both ? worldPx(anchor.lat, anchor.lng, zoom) : null;
  const cx = ap ? (hp.x + ap.x) / 2 : hp.x;
  const cy = ap ? (hp.y + ap.y) / 2 : hp.y;
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const max = 2 ** zoom;
  const tiles = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
    if (ty < 0 || ty >= max) continue;
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
      const wx = ((tx % max) + max) % max;
      tiles.push({ url: `${TILE_URL}/${zoom}/${wx}/${ty}.png`, left: Math.round(tx * TILE - x0), top: Math.round(ty * TILE - y0) });
    }
  }
  const at = (p) => ({ x: Math.round(p.x - x0), y: Math.round(p.y - y0) });
  return { zoom, tiles, pin: at(hp), anchor: ap ? { ...at(ap), name: anchor.name || '' } : null };
}

// ============================================================================
// MAP-FIRST HOTEL STEP (Designer option, decisions #73, #80): one calm grey map
// of the chosen category's hotels, with a price pin each and the walk anchor's
// dot. Same tiles, projection and credit as the snapshot above; no key, no call.
//
// Two boxes are drawn from the same hotels: 'desk' (520 px tall, beside the list
// when the step is wide) and 'phone' (260 px tall, above it). Each renders a wider mosaic (w × h) than
// the part every pin must fit in (fitW × fitH, centred), so a wider screen just
// shows more streets around the same pins.
// ============================================================================

export const HOTEL_MAP = {
  desk: { w: 640, h: 520, fitW: 320, fitH: 480 },
  phone: { w: 1024, h: 260, fitW: 300, fitH: 260 },
};
export const PIN_H = 24;
const PIN_GAP = 4;
const ZOOM_MAX = 17;
const ZOOM_MIN = 10;

/** A price pin's width in px for its label (12 px semibold digits, 9 px padding each side). */
export const pinWidth = (label) => Math.round(String(label).length * 7 + 18);

/**
 * The closest zoom (17 down to 10) at which every point fits in fitW × fitH, leaving room
 * for a pin's half width and height at each edge. 10 when even that is too close.
 */
export function fitZoom(points, fitW, fitH, padX = 48, padY = PIN_H) {
  const pts = points.filter(ok);
  for (let z = ZOOM_MAX; z >= ZOOM_MIN; z--) {
    const px = pts.map((p) => worldPx(p.lat, p.lng, z));
    const xs = px.map((p) => p.x);
    const ys = px.map((p) => p.y);
    if (Math.max(...xs) - Math.min(...xs) <= fitW - 2 * padX && Math.max(...ys) - Math.min(...ys) <= fitH - 2 * padY) return z;
  }
  return ZOOM_MIN;
}

const collide = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + PIN_GAP && Math.abs(a.y - b.y) < PIN_H + PIN_GAP;

function groupLabel(members) {
  const priced = members.filter((m) => Number.isFinite(m.total));
  if (!priced.length) return `${members.length} hotels`;
  const low = priced.reduce((a, b) => (b.total < a.total ? b : a));
  return `${members.length} hotels · from ${low.label}`;
}

function asItem(members, x, y, at = null) {
  const label = members.length === 1 ? members[0].label : groupLabel(members);
  return { members, x, y, at, label, w: pinWidth(label) };
}

/**
 * Pins that never overlap illegibly. pins: [{ id, x, y, label, total }] in box px; selId: the chosen
 * hotel (placed first, so it moves least); bounds: { x0, y0, x1, y1 } a moved pin must stay in.
 * A pin that collides moves one pin-height up or down, or one width aside (a small dot keeps its true
 * spot, item.at); when no move is free, it joins the pin it hit as "2 hotels · from $480", and groups
 * that then touch merge too. keep: boxes a pin moves off when it can (the anchor's dot and name),
 * never merged. → [{ members, x, y, at, label, w }] (members in the order given).
 */
export function pinLayout(pins, selId = null, bounds = null, keep = []) {
  const order = [...pins.filter((p) => p.id === selId), ...pins.filter((p) => p.id !== selId)];
  const inside = (it) => !bounds || (it.x - it.w / 2 >= bounds.x0 && it.x + it.w / 2 <= bounds.x1 && it.y - PIN_H / 2 >= bounds.y0 && it.y + PIN_H / 2 <= bounds.y1);
  const items = [];
  for (const p of order) {
    const it = asItem([p], p.x, p.y);
    const hit = items.find((o) => collide(o, it));
    const onKeep = keep.find((o) => collide(o, it));
    if (!hit && !onKeep) { items.push(it); continue; }
    // Spots just clear of what it hit (above, below, either side, the corners), nearest first.
    const step = PIN_H + PIN_GAP;
    const moves = [];
    for (const o of [hit, onKeep].filter(Boolean)) {
      const side = (o.w + it.w) / 2 + PIN_GAP;
      for (const [x, y] of [[p.x, o.y - step], [p.x, o.y + step], [o.x + side, p.y], [o.x - side, p.y], [o.x + side, o.y - step], [o.x - side, o.y - step], [o.x + side, o.y + step], [o.x - side, o.y + step]]) {
        moves.push(asItem([p], Math.round(x), Math.round(y), { x: p.x, y: p.y }));
      }
    }
    moves.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    const free = (m) => inside(m) && !items.some((o) => collide(o, m)) && !keep.some((o) => collide(o, m));
    // One pin moves aside per spot: when another already moved off this spot, a third merges instead of a stack.
    const crowded = items.some((o) => o.at && Math.abs(o.at.x - p.x) < it.w && Math.abs(o.at.y - p.y) < PIN_H);
    const moved = crowded ? null : moves.find(free) || (hit ? moves.find((m) => inside(m) && !items.some((o) => collide(o, m))) : null);
    if (moved) { items.push(moved); continue; }
    if (!hit) { items.push(it); continue; } // only the anchor in the way, and nowhere to go: the pin wins
    const at = items.indexOf(hit);
    items[at] = asItem([...hit.members, p], hit.x, hit.y, hit.at);
  }
  // A group grows wider as it gains a member: merge any that now touch, until none do.
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < items.length && !again; i++) {
      for (let j = i + 1; j < items.length; j++) {
        if (!collide(items[i], items[j])) continue;
        items[i] = asItem([...items[i].members, ...items[j].members], items[i].x, items[i].y, items[i].at);
        items.splice(j, 1);
        again = true;
        break;
      }
    }
  }
  // Members read in the order they were given (the list's order).
  const rank = new Map(pins.map((p, i) => [p.id, i]));
  for (const it of items) it.members.sort((a, b) => rank.get(a.id) - rank.get(b.id));
  return items;
}

/** The anchor's dot and its name to the right of it (as .manc and .manl draw them), as a box pins keep off. */
export function anchorBox(a) {
  const w = Math.round(String(a.name || '').length * 6.5 + 28);
  return { x: a.x - 6 + w / 2, y: a.y, w };
}

/**
 * The hotel map for one box size ('desk' | 'phone'). hotels: [{ id, lat, lng, label, total }] (label: "$542");
 * anchor: { name, lat, lng } | null. → { zoom, w, h, tiles, items, anchor } in box px, or null when no hotel
 * has coordinates. The anchor is left out when keeping it would push the zoom below 13 (too far to read).
 */
export function hotelMap(hotels, anchor, size = 'desk', selId = null) {
  const box = HOTEL_MAP[size] || HOTEL_MAP.desk;
  const pts = (hotels || []).filter(ok);
  if (!pts.length) return null;
  let zoom = fitZoom(pts, box.fitW, box.fitH);
  let withAnchor = false;
  if (ok(anchor)) {
    const z = fitZoom([...pts, anchor], box.fitW, box.fitH);
    if (z >= Math.min(13, zoom)) { zoom = z; withAnchor = true; }
  }
  const px = [...pts, ...(withAnchor ? [anchor] : [])].map((p) => worldPx(p.lat, p.lng, zoom));
  const cx = (Math.min(...px.map((p) => p.x)) + Math.max(...px.map((p) => p.x))) / 2;
  const cy = (Math.min(...px.map((p) => p.y)) + Math.max(...px.map((p) => p.y))) / 2;
  const { w, h } = box;
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const max = 2 ** zoom;
  const tiles = [];
  for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
    if (ty < 0 || ty >= max) continue;
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
      const wx = ((tx % max) + max) % max;
      tiles.push({ url: `${TILE_URL}/${zoom}/${wx}/${ty}.png`, left: Math.round(tx * TILE - x0), top: Math.round(ty * TILE - y0) });
    }
  }
  const at = (p) => { const q = worldPx(p.lat, p.lng, zoom); return { x: Math.round(q.x - x0), y: Math.round(q.y - y0) }; };
  const pins = pts.map((p) => ({ id: p.id, label: p.label, total: p.total, ...at(p) }));
  const bounds = { x0: (w - box.fitW) / 2, y0: (h - box.fitH) / 2, x1: (w + box.fitW) / 2, y1: (h + box.fitH) / 2 };
  const a = withAnchor ? { ...at(anchor), name: anchor.name || '' } : null;
  return { zoom, w, h, tiles, items: pinLayout(pins, selId, bounds, a ? [anchorBox(a)] : []), anchor: a };
}
