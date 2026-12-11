// POST /api/waitlist { email, where?, company? } (roadmap 8, #127): an invite request from the signed-out landing page.
// Open without a session. Stores one entry, rate-limited per IP; never searches and never calls the AI (lib/waitlist.ts).
import { serverDeps } from '../../../lib/server.ts';
import { clientIp } from '../../../lib/auth.ts';
import { handleWaitlist, waitlistFor } from '../../../lib/waitlist.ts';
import { funnelHit } from '../../../lib/funnel.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const headers = { 'cache-control': 'no-store' };
  const text = await req.text().catch(() => '');
  if (text.length > 4000) return Response.json({ message: 'Too long.' }, { status: 413, headers });
  let body: any;
  try { body = JSON.parse(text); } catch { return Response.json({ message: 'Send JSON.' }, { status: 400, headers }); }
  const { store } = await serverDeps();
  const r = await handleWaitlist(body, clientIp(req.headers.get('x-forwarded-for')), store, waitlistFor(store));
  if (r.counted) await funnelHit(store, 'invite'); // roadmap 12: a kept request only (not the honeypot), no data
  return Response.json(r.body, { status: r.status, headers });
}
