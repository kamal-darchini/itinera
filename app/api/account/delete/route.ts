// POST /api/account/delete { confirm: 'delete', trips: [run ids] } (B4, #127): deletes everything kept for the
// signed-in member (lib/delete-data.ts), then clears the session cookie. Behind the sign-in like every API (proxy.ts).
// JSON only (a cross-site form can't send it with the session: SameSite=Lax). No paid call.
import { serverDeps } from '../../../../lib/server.ts';
import { chatUser } from '../../../../lib/chat-thread.ts';
import { invitesFor } from '../../../../lib/invites.ts';
import { sessionCookie } from '../../../../lib/auth.ts';
import { handleDeleteData } from '../../../../lib/delete-data.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) return Response.json({ reason: 'bad_request' }, { status: 415 });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  const { store } = await serverDeps();
  const r = await handleDeleteData(body, chatUser(req.headers.get('cookie')), store, invitesFor(store));
  const headers: Record<string, string> = { 'cache-control': 'no-store' };
  if (r.status === 200) headers['set-cookie'] = sessionCookie('');
  return Response.json(r.body, { status: r.status, headers });
}
