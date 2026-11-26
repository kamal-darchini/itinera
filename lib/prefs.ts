// The traveler's own settings, kept per user (Kamal, round 2: the theme is remembered per user).
// Stored with the session's username in the store (Firestore in the cloud), as a small JSON record
// beside the runs (the same way Ask keeps its proposals). The browser keeps a copy as a fallback.
import { authConfig, readCookie, verifySession } from './auth.ts';
import type { Store } from './store/types.ts';
import { packJson, snapshotResult } from './trip.ts';
import { cleanFactKeys, cleanFactPlace } from '../src/curation/card-facts.js';

export const THEMES = ['classic', 'coastal', 'alpine', 'desert', 'city'] as const;
/** DEMO-1 (Kamal: "why does the AI keep asking 'From Seattle?'"): `home` is where they fly from, once confirmed or said. */
export type Home = { city: string; name: string };
/** HOTEL-2: the facts every hotel card shows, as the traveler picked them, and the place a distance is measured to, per city. */
export type CardFacts = { keys: string[]; places?: Record<string, { name: string; lat: number; lng: number }> };
export type Prefs = { theme?: string; home?: Home; card_facts?: CardFacts };

/** Only known facts (at most 4) and checked places (at most 8 cities); null when the value isn't one. */
export function cleanCardFacts(v: any): CardFacts | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.keys)) return null;
  const keys = cleanFactKeys(v.keys);
  const places: Record<string, { name: string; lat: number; lng: number }> = {};
  for (const [city, p] of Object.entries<any>(v.places && typeof v.places === 'object' ? v.places : {}).slice(0, 8)) {
    const c = /^[a-z0-9_]{2,40}$/.test(city) ? cleanFactPlace(p) : null;
    if (c) places[city] = { name: c.name, lat: c.lat, lng: c.lng };
  }
  return { keys, ...(Object.keys(places).length ? { places } : {}) };
}

/** Who is asking: the signed-in username; 'local' with sign-in off (local only); null otherwise. */
export function prefsUser(cookieHeader: string | null, env: Record<string, string | undefined> = process.env, now = Date.now()): string | null {
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return 'local';
  if (cfg.mode !== 'on') return null;
  const s = verifySession(readCookie(cookieHeader), cfg.key, now);
  return s ? s.u : null;
}

const key = (user: string) => `prefs_${user}`;

const CITY_RE = /^[a-z0-9_]{2,40}$/;
export function cleanHome(h: any): Home | null {
  if (!h || typeof h !== 'object' || !CITY_RE.test(String(h.city || ''))) return null;
  const name = typeof h.name === 'string' ? h.name.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return { city: h.city, name: name || h.city };
}

/** Only known values are kept; null when nothing is. */
export function cleanPrefs(p: any): Prefs | null {
  if (!p || typeof p !== 'object') return null;
  const out: Prefs = {};
  if ((THEMES as readonly string[]).includes(p.theme)) out.theme = p.theme;
  const home = cleanHome(p.home);
  if (home) out.home = home;
  const cf = cleanCardFacts(p.card_facts);
  if (cf) out.card_facts = cf;
  return out.theme || out.home || out.card_facts ? out : null;
}

export async function readPrefs(store: Store, user: string): Promise<Prefs | null> {
  try { const snap = await store.getResult(key(user)); return snap ? cleanPrefs(snapshotResult(snap)) : null; } catch { return null; }
}

/** Keep these settings; the ones not sent stay as they were (a theme pick never forgets the home). Returns all of them. */
export async function writePrefs(store: Store, user: string, prefs: Prefs): Promise<Prefs> {
  const all = { ...((await readPrefs(store, user)) || {}), ...prefs };
  await store.saveResult({ run_id: key(user), checked_at: new Date().toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify(all)) });
  return all;
}
