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

// CHAT-SPEED (roadmap 9): a page that accepts application/x-ndjson gets the first reaction as soon as the model picks
// a tool ({"progress":"Preparing the change…"}, code-made labels), then one last line {"status","body"} with the
// same answer as the JSON. Any other client gets the plain JSON as before.
const NDJSON = 'application/x-ndjson';

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  const user = chatUser(req.headers.get('cookie')); // DEMO-1: a guest's own caps
  const input = { ...body, today: todayFrom(body?.today) };
  if (!String(req.headers.get('accept') || '').includes(NDJSON)) {
    try {
      const deps = await serverDeps();
      const r = await askItinera(input, { ...deps, user });
      return Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });
    } catch (e: any) {
      console.error('ask failed', e?.message);
      return Response.json({ reason: 'llm' }, { status: 500 });
    }
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const line = (o: any) => { try { ctrl.enqueue(enc.encode(`${JSON.stringify(o)}\n`)); } catch { /* the page left */ } };
      try {
        const deps = await serverDeps();
        const r = await askItinera(input, { ...deps, user, onProgress: (label: string) => line({ progress: label }) });
        line({ status: r.status, body: r.body });
      } catch (e: any) {
        console.error('ask failed', e?.message);
        line({ status: 500, body: { reason: 'llm' } });
      }
      try { ctrl.close(); } catch { /* closed */ }
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': `${NDJSON}; charset=utf-8`, 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}
