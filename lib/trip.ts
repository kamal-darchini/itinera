// Share link (docs/build-notes/share-link.md): every finished search keeps the
// result the traveler saw, so #/trip/<run_id> reopens the Plans page from the
// store. Reopening is a read: no new search, no provider or Anthropic call.
//
// Privacy: the service is private (Cloud Run IAM), so GET /api/runs/:id/trip has
// the same access as GET /api/runs/:id. If the service ever goes public (gate #2),
// see the build notes: the run id would become a bearer secret, and this read
// should stop returning the brief's raw text.

import { gzipSync, gunzipSync } from 'node:zlib';
import type { Store, ResultSnapshot, PriceRecord, PicksRecord } from './store/types.ts';
import { tripOf } from '../src/trip/model.js';

/** Firestore caps a document at 1 MiB; leave room for the other fields. Checked on the stored (compressed) text. */
export const MAX_SNAPSHOT_BYTES = 900_000;

/**
 * Results grew past 1 MiB with the 200-hotel pool (#72), so they are stored gzipped, as
 * "gz:" + base64 (about 6× smaller). Old snapshots are plain JSON; both read back here.
 */
export function packJson(json: string): string {
  return `gz:${gzipSync(Buffer.from(json, 'utf8')).toString('base64')}`;
}
export function snapshotResult(snap: { json: string }): any {
  const t = snap.json;
  return JSON.parse(t.startsWith('gz:') ? gunzipSync(Buffer.from(t.slice(3), 'base64')).toString('utf8') : t);
}

/**
 * Keep the result of a finished run. Never throws: a run whose result can't be
 * kept still worked, its link just says it can't be reopened.
 */
export async function saveSnapshot(store: Store, runId: string, result: unknown, o: { checkedAt: number; sample: boolean; relaxations?: string[]; prices?: PriceRecord | null; picks?: PicksRecord | null }): Promise<boolean> {
  try {
    const json = packJson(JSON.stringify(result));
    const bytes = Buffer.byteLength(json, 'utf8');
    if (bytes > MAX_SNAPSHOT_BYTES) {
      console.warn(`[run ${runId}] result not kept for the share link: ${bytes} bytes`);
      return false;
    }
    const snap: ResultSnapshot = { run_id: runId, checked_at: new Date(o.checkedAt).toISOString(), sample: o.sample, relaxations: o.relaxations || [], json, ...(o.prices ? { prices: o.prices } : {}), ...(o.picks ? { picks: o.picks } : {}) };
    await store.saveResult(snap);
    return true;
  } catch (e: any) {
    console.warn(`[run ${runId}] result not kept for the share link: ${e?.message || e}`);
    return false;
  }
}

/**
 * GET /api/runs/:id/trip as a plain function.
 *   200 { id, status:'done', checked_at, sample, relaxations, text, brief, result, price_change }
 *   404 { reason:'missing' }            no such run
 *   409 { reason:'unfinished'|'failed'|'not_kept', status }   a run with nothing to reopen
 * Trip model P1 (decision 122): with `tripModel`, the 200 body also carries `trip`, the kept brief as segments
 * (toTrip(oldBrief), so every old trip opens: 1-city, 2-city, resort, no-airport). Nothing reads it yet.
 */
export async function readTrip(store: Store, id: string, opts: { tripModel?: boolean; places?: any } = {}): Promise<{ status: number; body: any }> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return { status: 404, body: { reason: 'missing', message: 'No such trip.' } };
  const run = await store.getRun(id);
  if (!run) return { status: 404, body: { reason: 'missing', message: 'No such trip.' } };
  if (run.status === 'running') return { status: 409, body: { reason: 'unfinished', status: run.status } };
  if (run.status !== 'done') return { status: 409, body: { reason: 'failed', status: run.status } };
  const snap = await store.getResult(id);
  if (!snap) return { status: 409, body: { reason: 'not_kept', status: run.status } };
  let result: unknown;
  try { result = snapshotResult(snap); } catch { return { status: 409, body: { reason: 'not_kept', status: run.status } }; }
  return {
    status: 200,
    // Roadmap #7: the earlier answers, so the rating card opens as the traveler left it.
    body: { id, status: 'done', checked_at: snap.checked_at, sample: snap.sample, relaxations: snap.relaxations, text: run.text || '', brief: run.brief, result, rated: { value: run.rating ? run.rating.value : null, chosen: run.chosen_plan ?? null },
      // Roadmap #23: the compare this run made when it re-checked an earlier one (stored numbers only).
      price_change: (snap.prices && snap.prices.change) || null,
      // Compare plans (#97): the trip this run is a version of, and whether its AI layout waits for its first opening.
      ...(run.version_of ? { version_of: run.version_of } : {}),
      // G2 (review 5): a sample's stored note on how its sentence was read (data in the sample file, never made up here).
      ...((run as any).read_note ? { read_note: String((run as any).read_note) } : {}), ...(run.lazy_layout ? { lazy_layout: true } : {}),
      ...(opts.tripModel && run.brief ? { trip: tripOf(run.brief, opts.places || null).trip } : {}) },
  };
}
