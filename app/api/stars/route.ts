// GET/POST /api/stars (STAR-1): the signed-in traveler's starred hotels. Behind the sign-in like every API (proxy.ts);
// the record is the session user's own (lib/stars.ts). No paid call; one small store record per user.
import { serverDeps } from '../../../lib/server.ts';
import { prefsUser } from '../../../lib/prefs.ts';
import { readStars, changeStars } from '../../../lib/stars.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  const { store } = await serverDeps();
  return Response.json({ stars: await readStars(store, user) }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  const { store } = await serverDeps();
  let stars;
  try { stars = await changeStars(store, user, body); } catch { return Response.json({ reason: 'store' }, { status: 503 }); }
  if (!stars) return Response.json({ reason: 'bad_request' }, { status: 400 });
  return Response.json({ stars }, { headers: { 'cache-control': 'no-store' } });
}
