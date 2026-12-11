// POST /api/login { username, password, next } → sets the session cookie (decision #90).
// Wrong name or password: 401 "That didn't match." (never says which). 10 failed tries
// per IP per 15 min and 50 a day in all, counted in the store (Firestore on Cloud Run).
import { serverDeps } from '../../../lib/server.ts';
import { handleLogin, clientIp } from '../../../lib/auth.ts';

import { funnelHit } from '../../../lib/funnel.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ message: 'Send JSON.' }, { status: 400 }); }
  const { store } = await serverDeps();
  const r = await handleLogin(body, clientIp(req.headers.get('x-forwarded-for')), store);
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (r.cookie) {
    headers['set-cookie'] = r.cookie;
    await funnelHit(store, 'signin'); // roadmap 12: the step only, never who
  }
  return Response.json(r.body, { status: r.status, headers });
}
