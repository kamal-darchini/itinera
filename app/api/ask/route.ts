// POST /api/ask → one Ask Itinera answer (docs/specs/ask-itinera.md, roadmap #29).
// One short Claude Haiku tool-use loop per message. Nothing is booked or held, and no search runs
// here: a confirmed change comes back as an action the page runs through POST /api/search.
// Refused with the kill switch, at 40 messages a day (ITINERA_ASK_PER_DAY) or at the Anthropic
// $ caps, with no call. The logic and its guardrails are in lib/ask/loop.ts.

import { serverDeps, todayFrom } from '../../../lib/server.ts';
import { askItinera } from '../../../lib/ask/loop.ts';
import { chatUser } from '../../../lib/chat-thread.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 40;

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  try {
    const deps = await serverDeps();
    const r = await askItinera({ ...body, today: todayFrom(body?.today) }, { ...deps, user: chatUser(req.headers.get('cookie')) }); // DEMO-1: a guest's own caps
    return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
  } catch (e: any) {
    console.error('ask failed', e?.message);
    return Response.json({ reason: 'llm' }, { status: 500 });
  }
}
