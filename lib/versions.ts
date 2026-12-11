// Compare plans, phase 1 (decision #97, docs/specs/compare-plans.md): versions of a trip.
//
// A version is a normal search of the trip with other dates (or, on 1 city, another place), started by a
// typed yes in the chat. Each version is its own run (its own snapshot and #/trip/<run> link), linked to
// the trip's first run (`version_of` on the run record). The trip keeps one small owner-only record of its
// versions beside its chat thread in `run_results` (`versions_<trip>_<username>`; no new resource), so
// Your trips shows one row, reopening draws the strip, and another device sees the same versions.
//
// Limits (approved in #97; nothing else changes): at most 4 versions per trip (4 columns fit at 1280), at
// most 2 version searches of a trip running at once, and ITINERA_VERSIONS_PER_DAY (30) version searches a
// day across everyone, inside today's caps (100 searches a day, the provider and Anthropic caps), so
// versions can never use up the first searches. A refusal spends nothing.
//
// GET  /api/runs/:trip/versions → 200 { trip, chosen, versions, at } (versions [] when there is none yet)
// POST /api/runs/:trip/versions { chosen, versions, at } → 200 { kept: true, n } | { kept: false, reason: 'older' }
// Who can read it: its owner only (the signed-in username, #90); a record of someone else → 403. A shared
// link therefore opens the version on screen only: the person it was shared with has no versions record.

import { packJson, snapshotResult } from './trip.ts';
import { dayKey } from './cost.ts';
import type { Store } from './store/types.ts';
import type { Settings } from './settings.ts';
import { sampleVersions } from './samples.ts';

export const VERSIONS_PER_TRIP = 4;
/** One typed yes covers a named batch of up to 3 new versions. */
export const VERSION_BATCH_MAX = 3;
export const VERSION_SEARCHES_AT_ONCE = 2;

const RUN_RE = /^[0-9a-f-]{36}$/;
/** A version's id, made by the page: v0 is the trip's first search, then v1, v2 … */
export const VERSION_ID_RE = /^v[0-9a-z]{1,10}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATES = new Set(['searching', 'landed', 'empty', 'failed']);

export type VersionRow = { id: string; run: string | null; label: string; sub: string; state: string; start?: string; end?: string; dest?: string; total?: number; per?: number; air?: string; hotel?: string; cabin?: string };
export type VersionsRecord = { trip: string; owner: string; at: number; chosen: string | null; versions: VersionRow[] };

const recKey = (trip: string, user: string) => `versions_${trip}_${user}`;
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, '').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const money = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n) : undefined);

/** One version row from the browser, checked field by field; null when it can't be one. */
export function cleanVersion(v: any): VersionRow | null {
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !VERSION_ID_RE.test(v.id)) return null;
  const run = typeof v.run === 'string' && RUN_RE.test(v.run) ? v.run : null;
  const state = STATES.has(v.state) ? v.state : run ? 'landed' : 'failed';
  const row: VersionRow = { id: v.id, run, label: clip(v.label, 40) || 'A version', sub: clip(v.sub, 40), state };
  if (typeof v.start === 'string' && DATE_RE.test(v.start)) row.start = v.start;
  if (typeof v.end === 'string' && DATE_RE.test(v.end)) row.end = v.end;
  const dest = clip(v.dest, 40);
  if (dest && /^[a-z0-9_]{2,40}$/.test(dest)) row.dest = dest;
  const total = money(v.total);
  if (total !== undefined) row.total = total;
  const per = money(v.per);
  if (per !== undefined) row.per = per;
  const air = clip(v.air, 60);
  if (air) row.air = air;
  const hotel = clip(v.hotel, 60);
  if (hotel) row.hotel = hotel;
  // CABIN-2: a version that is its trip in another cabin (the same run, that cabin's flights).
  if (['economy', 'premium_economy', 'business', 'first'].includes(v.cabin) && run) row.cabin = v.cabin;
  return row;
}

/** The record as kept: unique ids, at most VERSIONS_PER_TRIP rows, the chosen run one of them (or null). */
export function cleanVersions(body: any): { chosen: string | null; versions: VersionRow[] } {
  const seen = new Set<string>();
  const versions: VersionRow[] = [];
  for (const raw of Array.isArray(body?.versions) ? body.versions.slice(0, 12) : []) {
    const v = cleanVersion(raw);
    if (!v || seen.has(v.id)) continue;
    seen.add(v.id);
    versions.push(v);
    if (versions.length === VERSIONS_PER_TRIP) break;
  }
  const chosen = typeof body?.chosen === 'string' && versions.some((v) => v.run === body.chosen) ? body.chosen : null;
  return { chosen, versions };
}

type Answer = { status: number; body: any };

async function getRecord(store: Store, trip: string, user: string): Promise<VersionsRecord | null> {
  const snap = await store.getResult(recKey(trip, user));
  if (!snap) return null;
  const rec = snapshotResult(snap);
  return rec && typeof rec === 'object' ? rec as VersionsRecord : null;
}

/** GET: this traveler's versions of the trip (none yet: []). */
export async function readVersions(store: Store, user: string | null, trip: string): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(trip)) return { status: 404, body: { reason: 'missing' } };
  let rec: VersionsRecord | null;
  try { rec = await getRecord(store, trip, user); } catch (e: any) {
    console.warn(`[versions ${trip}] read failed: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
  // DEMO-1 (#111): a sample trip's versions for anyone who has none of their own (their changes are then theirs).
  if (!rec) { const s = sampleVersions(trip); rec = s ? { ...s, owner: user } : null; }
  if (!rec) return { status: 200, body: { trip, chosen: null, versions: [], at: 0 } };
  // The record is keyed by its owner; this is the second check, in code.
  if (rec.owner !== user || rec.trip !== trip) return { status: 403, body: { reason: 'not_yours' } };
  const c = cleanVersions(rec);
  return { status: 200, body: { trip, chosen: c.chosen, versions: c.versions, at: Number(rec.at) || 0 } };
}

/** POST: keep this traveler's versions of the trip (a newer copy already kept wins). The trip's run must exist. */
export async function writeVersions(store: Store, user: string | null, trip: string, body: any, now = Date.now()): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(trip)) return { status: 404, body: { reason: 'missing' } };
  if (!body || typeof body !== 'object' || !Array.isArray(body.versions)) return { status: 400, body: { reason: 'bad_request' } };
  const c = cleanVersions(body);
  const at = typeof body.at === 'number' && Number.isFinite(body.at) && body.at > 1_600_000_000_000 && body.at <= now + 86_400_000 ? Math.round(body.at) : now;
  try {
    const was = await getRecord(store, trip, user);
    if (was && was.owner !== user) return { status: 403, body: { reason: 'not_yours' } };
    if (was && Number(was.at) > at) return { status: 200, body: { kept: false, reason: 'older' } };
    if (!was && !(await store.getRun(trip))) return { status: 404, body: { reason: 'missing' } };
    const rec: VersionsRecord = { trip, owner: user, at, chosen: c.chosen, versions: c.versions };
    await store.saveResult({ run_id: recKey(trip, user), checked_at: new Date(now).toISOString(), sample: false, relaxations: [], owner: user, json: packJson(JSON.stringify(rec)) });
  } catch (e: any) {
    console.warn(`[versions ${trip}] not kept: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
  return { status: 200, body: { kept: true, n: c.versions.length } };
}

// ---- The limits, checked when a version's search starts ---------------------------------------

export type VersionAsk = { trip: string; id: string; user: string };

/** The version part of POST /api/search ({ trip, id }), with the signed-in user; null when it isn't one. */
export function cleanVersionAsk(v: any, user: string | null): VersionAsk | null {
  if (!v || typeof v !== 'object' || !user) return null;
  if (typeof v.trip !== 'string' || !RUN_RE.test(v.trip) || typeof v.id !== 'string' || !VERSION_ID_RE.test(v.id) || v.id === 'v0') return null;
  return { trip: v.trip, id: v.id, user };
}

/** Version searches of each trip running in this instance (≤ VERSION_SEARCHES_AT_ONCE; the page queues the rest). */
const RUNNING = new Map<string, Set<string>>();
export function runningVersions(trip: string): number {
  return RUNNING.get(trip)?.size || 0;
}

export const VERSION_TEXT = {
  trip_cap: `This trip has ${VERSIONS_PER_TRIP} versions already. Drop one to add another.`,
  busy: `${VERSION_SEARCHES_AT_ONCE} versions of this trip are searching; this one starts when one of them lands.`,
  day_cap: "Today's limit for versions is reached; it resets at midnight UTC. The trip on screen is unchanged.",
};

/**
 * Before a version's search: the trip has room (≤ 4 versions, counting the first search) and fewer than 2 of
 * its versions are searching. → { ok, release } (release when the run ends) | { ok: false, reason, message }.
 * Reads only; nothing is counted here (the daily count comes once a real search starts: countVersion).
 */
export async function holdVersion(store: Store, v: VersionAsk): Promise<{ ok: true; release: () => void } | { ok: false; reason: string; message: string }> {
  let rec: VersionsRecord | null = null;
  try { rec = await getRecord(store, v.trip, v.user); } catch { rec = null; }
  if (rec && rec.owner !== v.user) rec = null;
  const others = (rec ? cleanVersions(rec).versions : []).filter((x) => x.id !== v.id);
  // The first search is a version too: with no record yet, it is the only other one.
  const count = Math.max(others.length, 1);
  if (count >= VERSIONS_PER_TRIP) return { ok: false, reason: 'version_trip_cap', message: VERSION_TEXT.trip_cap };
  const set = RUNNING.get(v.trip) || new Set<string>();
  if (!set.has(v.id) && set.size >= VERSION_SEARCHES_AT_ONCE) return { ok: false, reason: 'version_busy', message: VERSION_TEXT.busy };
  set.add(v.id);
  RUNNING.set(v.trip, set);
  let done = false;
  return { ok: true, release: () => { if (done) return; done = true; set.delete(v.id); if (!set.size) RUNNING.delete(v.trip); } };
}

/** A version that really searches (not a saved answer) counts against ITINERA_VERSIONS_PER_DAY. */
export async function countVersion(store: Store, settings: Settings, now: number): Promise<{ ok: boolean; key: string }> {
  const key = `versions_${dayKey(new Date(now))}`;
  const r = await store.incrementIfBelow(key, 1, settings.limits.versionsPerDay);
  return { ok: r.ok, key };
}

/** Version searches left today (read only), for the chat's proposal line. */
export async function versionsLeft(store: Store, settings: Settings, now: number): Promise<number> {
  const used = await store.getCounter(`versions_${dayKey(new Date(now))}`).catch(() => 0);
  return Math.max(0, settings.limits.versionsPerDay - used);
}
