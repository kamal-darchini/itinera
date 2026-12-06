// GET /api/runs/:id → the trace of one search (steps, counts, timing).
// MEM-1: a run left running by a process that died is marked failed here, so a resuming page stops and says so.
import { serverDeps, jsonError } from '../../../../lib/server.ts';
import { settleRun } from '../../../../lib/run-alive.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, 'No such run.');
  const deps = await serverDeps();
  const run = await settleRun(deps.store, await deps.store.getRun(id), { now: Date.now(), runMs: deps.settings.timeouts.runMs });
  return run ? Response.json(run) : jsonError(404, 'No such run.');
}
