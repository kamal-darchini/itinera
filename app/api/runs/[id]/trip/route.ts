// GET /api/runs/:id/trip → the stored result of a finished search, so the share
// link #/trip/<run_id> reopens the Plans page. A read only: no search, no paid call.
// Same access as GET /api/runs/:id (the service is private; see lib/trip.ts).
import { serverDeps } from '../../../../../lib/server.ts';
import { readTrip } from '../../../../../lib/trip.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deps = await serverDeps();
  const r = await readTrip(deps.store, id, { tripModel: deps.settings.tripModel, places: deps.data.places });
  // Roadmap #7: the page shows the rating card only while rating from the page is on.
  const body = r.status === 200 ? { ...r.body, rating_open: deps.settings.ratingOpen } : r.body;
  return Response.json(body, { status: r.status, headers: { 'cache-control': 'no-store' } });
}
