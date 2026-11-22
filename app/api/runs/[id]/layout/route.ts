// POST /api/runs/:id/layout (compare plans, #97, AC-V12): a version's AI layout and arrangement, asked for when the
// version is first opened (a version never opened never spends them). Once per run; a second ask reads what was kept.
// Behind the sign-in like every API (proxy.ts). Anthropic only (≈ $0.002), through the cost guard's $ caps.
import { serverDeps } from '../../../../../lib/server.ts';
import { layoutLater } from '../../../../../lib/orchestrator.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deps = await serverDeps();
  const r = await layoutLater(id, deps);
  return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
}
