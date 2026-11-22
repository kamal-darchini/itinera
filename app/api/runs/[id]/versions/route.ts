// GET/POST /api/runs/:id/versions (compare plans, #97): the signed-in traveler's versions of the trip whose first
// run is :id, so Your trips shows one row and reopening the trip draws its versions. Behind the sign-in like every
// API (proxy.ts), and checked here too: no session → 401; a record that isn't theirs → 403. Reads and writes only,
// no paid call. The rules (what is kept, the limits, the owner) are in lib/versions.ts.
import { serverDeps } from '../../../../../lib/server.ts';
import { chatUser } from '../../../../../lib/chat-thread.ts';
import { readVersions, writeVersions } from '../../../../../lib/versions.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = chatUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401, headers: NO_STORE });
  const { store } = await serverDeps();
  const r = await readVersions(store, user, id);
  return Response.json(r.body, { status: r.status, headers: NO_STORE });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = chatUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401, headers: NO_STORE });
  let text = '';
  try { text = await req.text(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400, headers: NO_STORE }); }
  if (text.length > 20_000) return Response.json({ reason: 'too_large' }, { status: 413, headers: NO_STORE });
  let body: any;
  try { body = JSON.parse(text); } catch { return Response.json({ reason: 'bad_request' }, { status: 400, headers: NO_STORE }); }
  const { store } = await serverDeps();
  const r = await writeVersions(store, user, id, body);
  return Response.json(r.body, { status: r.status, headers: NO_STORE });
}
