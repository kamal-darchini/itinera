// POST /api/runs/:id/rating { rating: 1–5, plan_key? } → the run's rating (L7-T2).
// Private: Authorization: Bearer <ITINERA_ADMIN_TOKEN>; off when no token is set.
// No UI yet: Kamal rates runs from the terminal (docs/build-notes/l7-t2.md).
import { serverDeps, jsonError } from '../../../../../lib/server.ts';
import { rateRun } from '../../../../../lib/run-log.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  const r = await rateRun(deps.store, deps.settings.adminToken, id, req.headers.get('authorization'), body);
  return Response.json(r.body, { status: r.status });
}
