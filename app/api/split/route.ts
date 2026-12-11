// POST /api/split { run_id, nights: [n1, n2], keep? } → a 2-city trip with a night moved
// between the cities (roadmap #27). At most 1 Ignav call (the hop flight on the new day;
// none for train/bus or "on my own") plus the two cities' LiteAPI stay windows, only on
// the traveler's press; 0 calls on a 3 h cache hit. Refused with the kill switch.
// The logic and its cost rules are in lib/split-shift.ts.

import { serverDeps, jsonError } from '../../../lib/server.ts';
import { shiftSplit } from '../../../lib/split-shift.ts';
import { chatUser } from '../../../lib/chat-thread.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 270; // seconds; the update itself stops at ITINERA_RUN_TIMEOUT_MS (240 s); Cloud Run cuts at 300 s

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  try {
    const r = await shiftSplit(body, { ...deps, user: chatUser(req.headers.get('cookie')) }); // B4: the run keeps its owner
    return Response.json(r.status === 200 ? { ...r.body, now: Date.now() } : r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('split failed', e?.message);
    return jsonError(500, "Couldn't update the plans for these nights. Try again");
  }
}
