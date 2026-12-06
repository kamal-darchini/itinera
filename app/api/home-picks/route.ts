// GET /api/home-picks → a few places good to visit this month, for Home's "where to" chips (roadmap "Now" #2).
// At most one Haiku call per calendar month for everyone (cached in the store and in memory), none with the
// kill switch or at the Anthropic caps (then { places: [] } and the page uses recent trips or its fixed set).
// The logic and its cost rules are in lib/home-picks.ts.

import { serverDeps } from '../../../lib/server.ts';
import { homePicks } from '../../../lib/home-picks.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET() {
  try {
    const deps = await serverDeps();
    const r = await homePicks(deps);
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('home picks failed', e?.message);
    return Response.json({ places: [], reason: 'error' }, { status: 200 });
  }
}
