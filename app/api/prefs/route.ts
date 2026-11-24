// GET/POST /api/prefs: the signed-in traveler's settings (Kamal, round 2: the theme, per user).
// Behind the sign-in like every API (proxy.ts). No paid call; one small store record per user.
import { serverDeps } from '../../../lib/server.ts';
import { prefsUser, readPrefs, writePrefs, cleanPrefs } from '../../../lib/prefs.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  const { store } = await serverDeps();
  return Response.json((await readPrefs(store, user)) || {}, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  const prefs = cleanPrefs(body);
  if (!prefs) return Response.json({ reason: 'bad_request' }, { status: 400 });
  const { store } = await serverDeps();
  let all;
  try { all = await writePrefs(store, user, prefs); } catch { return Response.json({ reason: 'store' }, { status: 503 }); }
  return Response.json(all);
}
