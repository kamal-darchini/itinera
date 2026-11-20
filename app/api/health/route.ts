// GET /api/health → which parts are live, the limits, and today's usage, and the last failure per source (roadmap #6). Never keys.
import { serverDeps } from '../../../lib/server.ts';
import { publicStatus } from '../../../lib/settings.ts';
import { lastFailures } from '../../../lib/provider-health.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const deps = await serverDeps();
  return Response.json({ ok: true, ...publicStatus(deps.settings), sources: deps.sources.why, usage: await deps.budget.usage(), failures: lastFailures() });
}
