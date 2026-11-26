// MEM-1: a run whose process died is marked failed, so the page stops waiting and says so.
//
// A search that runs past its time is failed by its own timeout (lib/orchestrator.ts). A search whose process
// died (out of memory, a restart) leaves its run "running" in the store for good, and a page that lost the stream
// polls it until it gives up (300 s), then says "It may still finish". Each run now records the process that runs
// it (`boot`) and the revision; GET /api/runs/<id> settles one that can no longer finish:
//   - the same revision, another process (max 1 instance a revision: its own process is gone), and nothing
//     written for QUIET_MS; or
//   - any run older than its time limit plus GRACE_MS (a live one has finished or failed by then).
// It is marked failed once (no call, no search: nothing is charged again); the page then shows its error.

import type { Store, RunRecord } from './store/types.ts';

const g = globalThis as unknown as { __itineraBoot?: string };
/** This process, for the runs it starts (kept on globalThis: one id per process, whatever the route bundles). */
export const BOOT: string = (g.__itineraBoot ||= crypto.randomUUID());

export const QUIET_MS = 45_000;
export const GRACE_MS = 60_000;
export const DIED_TEXT = "This search couldn't finish: the server stopped while it ran. Nothing more was charged; please search again.";

/** Where a run is running, for createRun. */
export const runHome = () => ({ boot: BOOT, revision: process.env.K_REVISION || null });

/** Why a run marked running can no longer finish, or null while it may. */
export function deadRun(run: RunRecord, o: { now: number; runMs: number; boot?: string; revision?: string | null }): 'process_gone' | 'past_limit' | null {
  if (!run || run.status !== 'running') return null;
  const started = Date.parse(run.created_at);
  if (!Number.isFinite(started)) return null;
  if (o.now - started > o.runMs + GRACE_MS) return 'past_limit';
  const boot = o.boot ?? BOOT;
  const revision = o.revision === undefined ? process.env.K_REVISION || null : o.revision;
  const r = run as RunRecord & { boot?: string; revision?: string | null };
  if (!r.boot || r.boot === boot || (r.revision || null) !== revision) return null;
  const last = Math.max(started, ...(run.steps || []).map((s) => Date.parse(s.at)).filter(Number.isFinite));
  return o.now - last > QUIET_MS ? 'process_gone' : null;
}

/** The run as the page should see it: a dead one is marked failed in the store (once) and returned failed. Never throws. */
export async function settleRun(store: Store, run: RunRecord | null, o: { now: number; runMs: number }): Promise<RunRecord | null> {
  if (!run) return run;
  const why = deadRun(run, o);
  if (!why) return run;
  const patch = { status: 'failed' as const, error: DIED_TEXT, died: why, ms: o.now - Date.parse(run.created_at) };
  try { await store.finishRun(run.id, patch as Partial<RunRecord>); } catch (e: any) { console.warn(`[run ${run.id}] could not mark failed: ${e?.message || e}`); }
  console.log(`[run ${run.id}] marked failed: ${why}`);
  return { ...run, ...patch };
}
