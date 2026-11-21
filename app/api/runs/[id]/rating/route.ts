// POST /api/runs/:id/rating { rating?: 1–5, chosen_plan?: <plan key> | "none", plan_key? }
// → the run's rating and chosen plan (L7-T2, roadmap #7).
// Private: Authorization: Bearer <ITINERA_ADMIN_TOKEN>; or, while ITINERA_RATING_OPEN=true
// (the service is private behind Cloud Run sign-in; off before gate #2), from the page.
import { serverDeps, jsonError } from '../../../../../lib/server.ts';
import { rateRun } from '../../../../../lib/run-log.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  const r = await rateRun(deps.store, deps.settings.adminToken, id, req.headers.get('authorization'), body, new Date(),
    { open: deps.settings.ratingOpen, fetchSite: req.headers.get('sec-fetch-site') });
  return Response.json(r.body, { status: r.status });
}
