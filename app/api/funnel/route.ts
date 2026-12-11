// POST /api/funnel { step } (roadmap 12, lib/funnel.ts): the page reports a funnel step only it can see (today: book,
// a booking link opened). Behind sign-in like every API. Counts the step for the UTC day and nothing else: the body,
// the cookie and the address are not read or kept.
import { serverDeps } from '../../../lib/server.ts';
import { CLIENT_STEPS, funnelHit, type FunnelStep } from '../../../lib/funnel.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const text = await req.text().catch(() => '');
  let step = '';
  try { step = text.length <= 200 ? String(JSON.parse(text)?.step || '') : ''; } catch { step = ''; }
  if (!CLIENT_STEPS.has(step)) return new Response(null, { status: 400, headers: { 'cache-control': 'no-store' } });
  const { store } = await serverDeps();
  await funnelHit(store, step as FunnelStep);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}
