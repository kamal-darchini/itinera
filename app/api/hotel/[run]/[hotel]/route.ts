// GET /api/hotel/<run_id>/<hotel_id> → one hotel's check-in/check-out times and bed types
// (decision #78). One LiteAPI call on a miss, none on a hit (7 days), refused with the kill
// switch or at the LiteAPI daily cap. The logic and its cost rules are in lib/hotel-details.ts.

import { serverDeps } from '../../../../../lib/server.ts';
import { hotelDetails } from '../../../../../lib/hotel-details.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 40;

export async function GET(_req: Request, { params }: { params: Promise<{ run: string; hotel: string }> }) {
  const { run, hotel } = await params;
  try {
    const deps = await serverDeps();
    const r = await hotelDetails(run, hotel, deps);
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('hotel details failed', e?.message);
    return Response.json({ reason: 'error' }, { status: 500 });
  }
}
