// Roadmap #23, "Prices changed since you looked" (src/curation/price-watch.js).
//
// Each finished run keeps a small price record as a field on its snapshot document
// (run_results/{runId}.prices: no new collection). "Check prices again" sends the run
// on screen (compare_to) and the pair the traveler kept (pick, #18 ids); the new run
// reads that one stored document (a Firestore read, no provider or Anthropic call),
// compares, and keeps the change and the pair's history in its own record.
// Never throws: a compare that can't be made leaves the page as before.

import { snapshotResult } from './trip.ts';
import { briefSig } from './result-cache.ts';
import { pwCompare, pwEntryForPick, pwRecord } from '../src/curation/price-watch.js';
import type { Store, PriceRecord } from './store/types.ts';

const RUN_ID_RE = /^[0-9a-f-]{36}$/;
const ID_RE = /^[A-Za-z0-9._:~+-]{1,120}$/;

/** A pick from the request body, ids only ({ f, s }: a string, or up to 4 for two cities), or null. */
export function cleanPick(p: any): { f: string | string[]; s: string | string[] } | null {
  if (!p || typeof p !== 'object') return null;
  const ids = (v: any) => {
    const list = Array.isArray(v) ? v : [v];
    if (!list.length || list.length > 4 || !list.every((x) => typeof x === 'string' && ID_RE.test(x))) return null;
    return Array.isArray(v) ? list : list[0];
  };
  const f = ids(p.f);
  const s = ids(p.s);
  return f && s ? { f, s } : null;
}

export const cleanRunId = (v: any): string | null => (typeof v === 'string' && RUN_ID_RE.test(v) ? v : null);

export type Previous = { record: PriceRecord; pick: any } | null;

/** The earlier run's record and, when the traveler kept a pair, that pair from its own offers. One store read. */
export async function loadPrevious(store: Store, runId: string | null, pick: any): Promise<Previous> {
  if (!runId) return null;
  try {
    const snap = await store.getResult(runId);
    if (!snap || !snap.prices) return null;
    const entry = pick ? pwEntryForPick(snapshotResult(snap), pick) : null;
    return { record: snap.prices, pick: entry };
  } catch (e: any) {
    console.warn(`price compare: run ${runId} not read: ${e?.message || e}`);
    return null;
  }
}

/** The change against the earlier run (for the result event), or null. */
export function compareWith(prev: Previous, result: any, brief: any, o: { checkedAt: number; sample: boolean }) {
  if (!prev) return null;
  try {
    const r: any = pwCompare(prev, result, { checkedAt: new Date(o.checkedAt).toISOString(), sample: o.sample, briefSig: briefSig(brief) });
    if (r.refused) {
      console.log(`price compare with run ${prev.record.run_id}: not compared (${r.refused})`);
      return null;
    }
    return r;
  } catch (e: any) {
    console.warn(`price compare failed: ${e?.message || e}`);
    return null;
  }
}

/** The record this run keeps: its plans' prices, and the compare when there was one. */
export function priceRecord(result: any, brief: any, o: { runId: string; checkedAt: number; sample: boolean }, compared: any): PriceRecord | null {
  try {
    const rec: any = pwRecord(result, { runId: o.runId, checkedAt: new Date(o.checkedAt).toISOString(), sample: o.sample, briefSig: briefSig(brief) });
    if (compared) {
      rec.change = compared.change;
      rec.pick = compared.pick;
      rec.history = compared.history;
      rec.history_sig = compared.history_sig;
    }
    return rec;
  } catch (e: any) {
    console.warn(`[run ${o.runId}] price record not built: ${e?.message || e}`);
    return null;
  }
}
