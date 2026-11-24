// POST /api/cabin { run_id, cabin } → that run's flights in another cabin (decision #73).
// One Ignav call on a miss, none on a hit (3 h), refused with the kill switch or at
// the Ignav daily cap. The logic and its cost rules are in lib/cabin.ts.

import { serverDeps, jsonError } from '../../../lib/server.ts';
import { cabinFlights } from '../../../lib/cabin.ts';
import { chatUser } from '../../../lib/chat-thread.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  try {
    const r = await cabinFlights(body, { ...deps, user: chatUser(req.headers.get('cookie')) }); // DEMO-1: a guest's own cap
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('cabin failed', e?.message);
    return jsonError(500, "Couldn't load these prices. Try again");
  }
}
