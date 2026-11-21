// GET /api/guide/<run_id>/<city> → a short AI "About <city>" guide for the Plan page (roadmap #25).
// One Haiku call per city per run on a miss, none on a hit (30 days), refused with the kill
// switch or at the Anthropic caps. The logic and its cost rules are in lib/city-guide.ts.

import { serverDeps } from '../../../../../lib/server.ts';
import { cityGuide } from '../../../../../lib/city-guide.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 40;

export async function GET(_req: Request, { params }: { params: Promise<{ run: string; city: string }> }) {
  const { run, city } = await params;
  try {
    const deps = await serverDeps();
    const r = await cityGuide(run, city, deps);
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('city guide failed', e?.message);
    return Response.json({ reason: 'error' }, { status: 500 });
  }
}
