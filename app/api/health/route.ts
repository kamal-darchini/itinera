// GET /api/health → which parts are live, the limits, and today's usage. Never keys.
import { serverDeps } from '../../../lib/server.ts';
import { publicStatus } from '../../../lib/settings.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const deps = await serverDeps();
  return Response.json({ ok: true, ...publicStatus(deps.settings), sources: deps.sources.why, usage: await deps.budget.usage() });
}
