// POST /api/search { brief, relaxations } → newline-delimited JSON events:
//   {type:"step",...} as the search runs, then one {type:"result"|"blocked"|"error"}.
// The brief comes from the browser, so it is validated before anything runs.

import { serverDeps, todayFrom, jsonError } from '../../../lib/server.ts';
import { runSearch } from '../../../lib/orchestrator.ts';
import { validateBrief, BadBrief } from '../../../lib/validate.ts';
// @ts-ignore: plain JS module
import { isMultiCity } from '../../../src/intake/parse.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 100; // seconds; the run itself stops at ITINERA_RUN_TIMEOUT_MS (90 s)

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  let brief;
  try {
    brief = validateBrief(body?.brief, deps.data.places, todayFrom(null));
  } catch (e) {
    return jsonError(400, e instanceof BadBrief ? `This trip can't be searched: ${e.message}.` : 'Bad request.');
  }
  // Loop 7a: the 2-city brief is read and checked, but its search comes with the loop 7 ACs.
  if (isMultiCity(brief)) return jsonError(400, 'Searching two cities comes in the next build.');
  const known = new Set(deps.data.config.relaxations.map((r: any) => r.id));
  const relaxations = Array.isArray(body?.relaxations) ? body.relaxations.filter((id: unknown) => typeof id === 'string' && known.has(id)).slice(0, 5) : [];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: unknown) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        await runSearch(brief, { relaxations }, deps, (e) => send(e.type === 'result' ? { ...e, now: Date.now() } : e));
      } catch (e: any) {
        send({ type: 'error', run_id: null, message: 'The search failed unexpectedly.' });
        console.error('search failed', e?.message);
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
