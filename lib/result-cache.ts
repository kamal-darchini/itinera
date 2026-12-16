// Roadmap #1, same search, no new spend (docs/build-notes/cache.md).
//
// A live search that finished cleanly leaves a small pointer in `run_results`
// (doc id `brief_<sha256>`) to its share-link snapshot. The same brief again
// within ITINERA_RESULT_CACHE_MIN (180 min by default) is answered from that
// snapshot: no Ignav, LiteAPI or Claude-layout call, and no daily search counted.
// "Check prices again" sends `fresh: true`, which skips the lookup.
//
// The key is the brief as the search reads it, without the traveler's own words:
// a rewording that reads the same is the same search. Anything that can change
// the plans is in it: every field and its mark, prefs, the config version, the
// tapped relaxations, the sources (sample / live) and the deployed revision.
// Never throws: a store error is a miss.

import { snapshotResult } from './trip.ts';
import { createHash } from 'node:crypto';
import type { Store, BriefCacheEntry, ResultSnapshot } from './store/types.ts';

/** Bump when the cached result's shape or meaning changes in code. */
export const CACHE_VERSION = 1;

/** Fields of the brief that are not part of the search: the words, the day it was read, who read it, open questions. */
export const NOT_SEARCH = new Set(['text', 'today', 'reader', 'questions', 'ai_questions']);

/** JSON with sorted keys, so the same brief always hashes the same. */
export function stable(v: any): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** The brief as the search reads it (free text and reading metadata dropped). */
export function normalizeBrief(brief: any): any {
  const out: any = {};
  for (const [k, v] of Object.entries(brief || {})) if (!NOT_SEARCH.has(k)) out[k] = v;
  return out;
}

export type CacheKeyParts = { configVersion: string; relaxations: string[]; sources: string; revision?: string };

export function briefKey(brief: any, p: CacheKeyParts): string {
  const body = stable({
    v: CACHE_VERSION, brief: normalizeBrief(brief), config: p.configVersion,
    relaxations: [...(p.relaxations || [])].sort(), sources: p.sources, revision: p.revision || '',
  });
  return createHash('sha256').update(body).digest('hex');
}

export type CacheHit = { entry: BriefCacheEntry; snapshot: ResultSnapshot; result: any; ageMs: number };

/** A saved result for this key that is younger than ttlMs, or null. */
export async function lookup(store: Store, key: string, nowMs: number, ttlMs: number): Promise<CacheHit | null> {
  if (!(ttlMs > 0)) return null;
  try {
    const entry = await store.getBriefCache(key);
    if (!entry) return null;
    const ageMs = nowMs - Date.parse(entry.checked_at);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs >= ttlMs) return null;
    const snapshot = await store.getResult(entry.run_id);
    if (!snapshot || snapshot.sample) return null;
    return { entry, snapshot, result: snapshotResult(snapshot), ageMs };
  } catch (e: any) {
    console.warn(`result cache lookup failed: ${e?.message || e}`);
    return null;
  }
}

/** Point this key at a finished run's snapshot. Never throws. */
export async function remember(store: Store, key: string, runId: string, checkedAtMs: number): Promise<boolean> {
  try {
    await store.saveBriefCache({ key, run_id: runId, checked_at: new Date(checkedAtMs).toISOString() });
    return true;
  } catch (e: any) {
    console.warn(`[run ${runId}] result cache not saved: ${e?.message || e}`);
    return false;
  }
}

/**
 * Roadmap #23: the same trip, for "prices changed since you looked". The brief as the
 * search reads it, without the deploy, sources or relaxations (those don't change which
 * flight and hotel are compared). Read from the stored record, never from the page.
 */
export function briefSig(brief: any): string {
  return createHash('sha256').update(stable({ v: CACHE_VERSION, brief: normalizeBrief(brief) })).digest('hex').slice(0, 32);
}
