// STAR-1 (Kamal: "add a feature to star a hotel in a city and later searches show a category for starred hotels in
// that city"): the traveler's starred hotels, kept per signed-in user (#90) in the existing store, like /api/prefs:
// one small JSON record beside the runs (`stars_<username>` in run_results; no new resource, no index). Readable and
// writable only by its owner (the session's username; a record is never read for anyone else). Free: no provider call.
//
// A star is a hotel of one city, by the source's own hotel id (LiteAPI's id; the stay id where the source has none),
// with its name and a few display facts (stars, area) so Your trips can list it when it isn't in any results.
//
// GET  /api/stars → 200 { stars: Star[] }                       (no session 401)
// POST /api/stars { star: Star } | { unstar: { city, hotel_id } } → 200 { stars: Star[] }  (bad input 400)

import type { Store } from './store/types.ts';
import { packJson, snapshotResult } from './trip.ts';
import { isGuest } from './guest.ts';
import { sampleStars } from './samples.ts';

export type Star = { city: string; hotel_id: string; name: string; stars?: number; area?: string; at: number };
export const STARS_MAX = 100;
export const STARS_PER_CITY = 20;

const key = (user: string) => `stars_${user}`;
const CITY_RE = /^[a-z0-9_]{2,40}$/;
const ID_RE = /^[A-Za-z0-9_:.|-]{1,80}$/;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** One star from the browser, checked field by field; null when it can't be one. */
export function cleanStar(s: any, now = Date.now()): Star | null {
  if (!s || typeof s !== 'object' || typeof s.city !== 'string' || !CITY_RE.test(s.city) || typeof s.hotel_id !== 'string' || !ID_RE.test(s.hotel_id)) return null;
  const name = text(s.name, 80);
  if (!name) return null;
  const out: Star = { city: s.city, hotel_id: s.hotel_id, name, at: Number.isFinite(s.at) && s.at > 0 ? Math.round(s.at) : now };
  if (Number.isInteger(s.stars) && s.stars >= 1 && s.stars <= 5) out.stars = s.stars;
  const area = text(s.area, 60);
  if (area) out.area = area;
  return out;
}

export async function readStars(store: Store, user: string): Promise<Star[]> {
  try {
    const snap = await store.getResult(key(user));
    // DEMO-1 (#111): a guest with no stars of their own starts from the sample trip's (kept as theirs once they change one).
    if (!snap && isGuest(user)) return sampleStars();
    const raw = snap ? snapshotResult(snap) : null;
    return Array.isArray(raw && raw.stars) ? raw.stars.map((x: any) => cleanStar(x)).filter(Boolean) as Star[] : [];
  } catch { return []; }
}

async function writeStars(store: Store, user: string, stars: Star[]): Promise<void> {
  await store.saveResult({ run_id: key(user), checked_at: new Date().toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify({ owner: user, stars })) });
}

/**
 * Star or unstar, merged with what is kept (the newest star first; the same hotel once). → the stars now, or null
 * for a bad request. At most 20 a city and 100 in all (the oldest go).
 */
export async function changeStars(store: Store, user: string, body: any, now = Date.now()): Promise<Star[] | null> {
  const have = await readStars(store, user);
  let next: Star[];
  if (body && body.star) {
    const s = cleanStar(body.star, now);
    if (!s) return null;
    next = [s, ...have.filter((x) => !(x.city === s.city && x.hotel_id === s.hotel_id))];
    const city = next.filter((x) => x.city === s.city);
    if (city.length > STARS_PER_CITY) { const drop = new Set(city.slice(STARS_PER_CITY)); next = next.filter((x) => !drop.has(x)); }
    next = next.slice(0, STARS_MAX);
  } else if (body && body.unstar && typeof body.unstar.city === 'string' && typeof body.unstar.hotel_id === 'string') {
    next = have.filter((x) => !(x.city === body.unstar.city && x.hotel_id === body.unstar.hotel_id));
  } else return null;
  await writeStars(store, user, next);
  return next;
}
