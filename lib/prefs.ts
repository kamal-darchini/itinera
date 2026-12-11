// The traveler's own settings, kept per user (Kamal, round 2: the theme is remembered per user).
// Stored with the session's username in the store (Firestore in the cloud), as a small JSON record
// beside the runs (the same way Ask keeps its proposals). The browser keeps a copy as a fallback.
import { authConfig, readCookie, verifySession } from './auth.ts';
import type { Store } from './store/types.ts';
import { packJson, snapshotResult } from './trip.ts';
import { cleanFactKeys, cleanFactPlace } from '../src/curation/card-facts.js';
import { randomUUID } from 'node:crypto';
import { cleanProfile, profileOp, profileField, cleanFieldValue, fieldText } from '../src/curation/profile.js';

export const THEMES = ['classic', 'coastal', 'alpine', 'desert', 'city'] as const;
/** DEMO-1 (Kamal: "why does the AI keep asking 'From Seattle?'"): `home` is where they fly from, once confirmed or said. */
export type Home = { city: string; name: string };
/** HOTEL-2: the facts every hotel card shows, as the traveler picked them, and the place a distance is measured to, per city. */
export type CardFacts = { keys: string[]; places?: Record<string, { name: string; lat: number; lng: number }> };
/** PROFILE-1 (docs/specs/profile.md): "What Itinera knows about you", the `profile` key of the same record (≤ 4 KB). */
export type Prefs = { theme?: string; home?: Home; card_facts?: CardFacts; profile?: any };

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
  const pr = cleanProfile(p.profile);
  if (pr) out.profile = pr;
  return out.theme || out.home || out.card_facts || out.profile ? out : null;
}

export async function readPrefs(store: Store, user: string): Promise<Prefs | null> {
  try { const snap = await store.getResult(key(user)); return snap ? cleanPrefs(snapshotResult(snap)) : null; } catch { return null; }
}

/** Keep these settings; the ones not sent stay as they were (a theme pick never forgets the home). Returns all of them. */
export async function writePrefs(store: Store, user: string, prefs: Prefs): Promise<Prefs> {
  const old = (await readPrefs(store, user)) || {};
  const all: Prefs = { ...old, ...prefs };
  // PROFILE-1: a home kept by the chat or the page is the profile's usual airport too (one source for field 1).
  if (prefs.home && !prefs.profile && old.profile) all.profile = homeIntoProfile(old.profile, prefs.home);
  await savePrefs(store, user, all);
  return all;
}

async function savePrefs(store: Store, user: string, all: Prefs) {
  await store.saveResult({ run_id: key(user), checked_at: new Date().toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify(all)) });
}

const today = () => new Date().toISOString().slice(0, 10);
function homeIntoProfile(profile: any, home: Home) {
  const was = (profile && profile.f && profile.f.home && profile.f.home.v) || [];
  return profileOp(profile, { set: { home: [home, ...was.filter((h: Home) => h.city !== home.city)] }, src: 'confirmed' }, today());
}

/**
 * PROFILE-1: one change to the profile (a tap on the page, or a chat change after the traveler's yes), then the
 * record kept whole. The home airport follows field 1's first entry (forgetting it forgets the stored home too).
 * Owner-only: `user` is the signed-in username. Returns the profile now.
 */
export async function writeProfile(store: Store, user: string, op: any, day = today()): Promise<any> {
  const old = (await readPrefs(store, user)) || {};
  // The home kept before the profile existed (DEMO-1) is field 1 from the first change on.
  const was = old.profile && old.profile.f && old.profile.f.home ? old.profile : old.home ? homeIntoProfile(old.profile || null, old.home) : old.profile || null;
  const profile: any = profileOp(was, op, day);
  const all: Prefs = { ...old, profile };
  const home = profile.f.home ? profile.f.home.v[0] : null;
  if (op && op.set && op.set.home && home) all.home = { city: home.city, name: home.name };
  if (op && Array.isArray(op.forget) && op.forget.includes('home')) delete all.home;
  await savePrefs(store, user, all);
  return profile;
}

/**
 * PROFILE-1: a profile change waiting for the traveler's yes (spec §2, §4: never saved silently). Kept like the chat's
 * other confirmations (askconf_<id>, lib/ask/tools.ts), with its owner; the chat's profile tool applies it after a typed
 * yes, a tap on the page applies it directly. change: { key, value } (remember) or { key, forget: true }.
 */
export type ProfileChange = { key: string; value?: any; forget?: boolean; src?: 'said' | 'confirmed' };
export async function profileConfirm(store: Store, user: string, change: ProfileChange, now = Date.now()): Promise<{ id: string; what: string } | null> {
  const f = profileField(String(change && change.key || ''));
  if (!f) return null;
  const forget = change.forget === true;
  const value = forget ? null : cleanFieldValue(f.key, change.value);
  if (!forget && value === null) return null;
  const id = randomUUID();
  const what = forget ? `Forget ${f.label.toLowerCase()}` : `Remember ${f.label.toLowerCase()}: ${fieldText(f.key, value)}`;
  const k = { id, steps: [], what, at: now, used: false, user, profile: { key: f.key, ...(forget ? { forget: true } : { value, src: change.src === 'said' ? 'said' : 'confirmed' }) } };
  await store.saveResult({ run_id: `askconf_${id}`, checked_at: new Date(now).toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify(k)) });
  return { id, what };
}
/**
 * The traveler's yes to a waiting profile change (the chat's profile tool, only for the confirmation its previous reply
 * asked): applied once, by its owner only, within 30 minutes. → what was done, or why not.
 */
export async function profileYes(store: Store, user: string, id: string, now = Date.now()): Promise<{ what: string } | { error: string }> {
  let k: any = null;
  try { const snap = await store.getResult(`askconf_${id}`); k = snap ? snapshotResult(snap) : null; } catch { k = null; }
  if (!k || k.id !== id || !k.profile || k.user !== user) return { error: 'That change is not known; ask them again.' };
  if (k.used) return { error: 'That was already done.' };
  if (now - k.at > 30 * 60 * 1000) return { error: 'That question is too old; ask them again.' };
  await store.saveResult({ run_id: `askconf_${id}`, checked_at: new Date(now).toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify({ ...k, used: true })) });
  const pc = k.profile;
  await writeProfile(store, user, pc.forget ? { forget: [pc.key] } : { set: { [pc.key]: pc.value }, src: pc.src === 'said' ? 'said' : 'confirmed' }, new Date(now).toISOString().slice(0, 10));
  return { what: k.what };
}

/** The page's "Remember …?" (learnProposal): a learnable field only (accessibility is never proposed). */
export async function profileOffer(store: Store, user: string, offer: any) {
  const f = profileField(String(offer && offer.key || ''));
  return f && f.learn ? profileConfirm(store, user, { key: f.key, value: offer.value }) : null;
}

/** PROFILE-1 (spec §5, AC9): "Forget everything": no `profile` key and no home (field 1); the look and card facts stay. */
export async function forgetProfile(store: Store, user: string): Promise<Prefs> {
  const old = (await readPrefs(store, user)) || {};
  const { profile: _gone, home: _home, ...rest } = old;
  await savePrefs(store, user, rest);
  return rest;
}
