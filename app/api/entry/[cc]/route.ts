// GET /api/entry/<CC> → the official entry-rules page for a destination country (north-star #9),
// for a Plan page whose country had none yet. Hand-checked or already kept: no call. Otherwise
// one Haiku call per country, ever, checked in code (lib/entry-sources.ts), refused with the
// kill switch or at the Anthropic caps. Only countries of cities we plan for.

import { serverDeps } from '../../../../lib/server.ts';
import { entrySourceFor } from '../../../../lib/places-learned.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(_req: Request, { params }: { params: Promise<{ cc: string }> }) {
  const { cc } = await params;
  try {
    const deps = await serverDeps();
    const r = await entrySourceFor(cc, deps);
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('entry source failed', e?.message);
    return Response.json({ reason: 'error' }, { status: 500 });
  }
}
