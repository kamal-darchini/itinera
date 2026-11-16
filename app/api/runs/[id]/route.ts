// GET /api/runs/:id → the trace of one search (steps, counts, timing).
import { serverDeps, jsonError } from '../../../../lib/server.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, 'No such run.');
  const deps = await serverDeps();
  const run = await deps.store.getRun(id);
  return run ? Response.json(run) : jsonError(404, 'No such run.');
}
