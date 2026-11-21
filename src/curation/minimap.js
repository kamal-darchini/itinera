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
