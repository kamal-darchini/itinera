// POST /api/login/google { credential, code?, next } → sets the session cookie (B1, #127; lib/google-signin.ts).
// 404 unless ITINERA_GOOGLE_SIGNIN=on with ITINERA_GOOGLE_CLIENT_ID. Failed tries count toward the same per-IP and
// daily limits as password sign-in.
import { serverDeps } from '../../../../lib/server.ts';
import { clientIp } from '../../../../lib/auth.ts';
import { handleGoogleLogin, verifyGoogleIdToken } from '../../../../lib/google-signin.ts';
import { invitesFor } from '../../../../lib/invites.ts';

import { funnelHit } from '../../../../lib/funnel.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ message: 'Send JSON.' }, { status: 400 }); }
  const { store, fetch: get } = await serverDeps();
  const r = await handleGoogleLogin(body, clientIp(req.headers.get('x-forwarded-for')), store, invitesFor(store), (t, id) => verifyGoogleIdToken(t, id, get as any));
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (r.cookie) {
    headers['set-cookie'] = r.cookie;
    await funnelHit(store, 'signin'); // roadmap 12: the step only, never who
  }
  return Response.json(r.body, { status: r.status, headers });
}
