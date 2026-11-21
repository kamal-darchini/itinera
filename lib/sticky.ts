// Same picks on a repeat search (src/curation/sticky.js).
//
// A finished run keeps its Recommended flight and hotel per part in a small record:
//   - on its snapshot (run_results/{runId}.picks, next to the price record), and
//   - in a pointer for its brief, run_results/brief_<sha256("picks|" + briefSig)>, so the next
//     search of the same brief finds it with one Firestore read (no new collection, no provider
//     or Anthropic call). The pointer carries the record itself: a 2-city result can be too big
//     to keep as a snapshot, and its picks should still carry forward.
// "Check prices again" (compare_to) uses the record of the run on screen when it has one.
// The brief key is the price watch's (briefSig): the trip as the search reads it, without the
// deploy, so a new revision doesn't reset the picks. Sample and live runs never mix.
// Never throws: a missing or unreadable record means "no earlier picks".

import { createHash } from 'node:crypto';
import { briefSig } from './result-cache.ts';
import { picksRecord, applySticky } from '../src/curation/sticky.js';
import type { Store, PicksRecord } from './store/types.ts';

/** The pointer key for a brief (64 hex, so the brief-cache store accepts it; apart from the result-cache keys). */
export function picksKey(brief: any, sample: boolean): string {
  return createHash('sha256').update(`picks|${sample ? 'sample' : 'live'}|${briefSig(brief)}`).digest('hex');
}

/** `links` (decision #86): an airline booking link per flight key, from a re-check by id that didn't bring the flight back. */
export type PriorPicks = { record: PicksRecord; run_id: string; checked_at: string; links?: Record<string, string> } | null;

/** The last search's picks for this brief: the compared run's own record first, else the brief's pointer. */
export async function loadPicks(store: Store, brief: any, o: { sample: boolean; compareTo?: string | null; runId: string }): Promise<PriorPicks> {
  try {
    if (o.compareTo && o.compareTo !== o.runId) {
      const snap: any = await store.getResult(o.compareTo);
      if (snap && snap.picks && snap.prices && snap.prices.brief_sig === briefSig(brief) && Boolean(snap.sample) === o.sample) {
        return { record: snap.picks, run_id: o.compareTo, checked_at: snap.checked_at };
      }
    }
    const e: any = await store.getBriefCache(picksKey(brief, o.sample));
    return e && e.picks && e.run_id !== o.runId ? { record: e.picks, run_id: e.run_id, checked_at: e.checked_at } : null;
  } catch (e: any) {
    console.warn(`picks not read: ${e?.message || e}`);
    return null;
  }
}

/** Put result.sticky on the (serialized) result from the earlier picks; null when there are none. */
export function stickOn(result: any, brief: any, config: any, prior: PriorPicks): any {
  if (!prior) return null;
  try {
    const s = applySticky(result, brief, config, prior.record, { fromRun: prior.run_id, checkedAt: prior.checked_at, links: prior.links || {} });
    if (s) result.sticky = s;
    return s;
  } catch (e: any) {
    console.warn(`picks not applied: ${e?.message || e}`);
    return null;
  }
}

/** This run's record (with the earlier picks applied, as the page shows them), or null. */
export function recordPicks(result: any, brief: any, config: any, prior: PriorPicks): PicksRecord | null {
  try {
    const rec: any = picksRecord(result, brief, config, (prior ? prior.record : null) as any);
    return Object.keys(rec.flights).length || Object.keys(rec.hotels).length ? rec : null;
  } catch (e: any) {
    console.warn(`picks record not built: ${e?.message || e}`);
    return null;
  }
}

/** Point the brief at this run's picks. Never throws. */
export async function rememberPicks(store: Store, brief: any, runId: string, checkedAtMs: number, sample: boolean, rec: PicksRecord | null): Promise<void> {
  if (!rec) return;
  try {
    await store.saveBriefCache({ key: picksKey(brief, sample), run_id: runId, checked_at: new Date(checkedAtMs).toISOString(), picks: rec });
  } catch (e: any) {
    console.warn(`[run ${runId}] picks not kept: ${e?.message || e}`);
  }
}
