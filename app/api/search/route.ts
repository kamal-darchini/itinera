// POST /api/search { brief, relaxations, layout?, fresh? } → newline-delimited JSON events:
//   {type:"step",...} as the search runs, then one {type:"result"|"blocked"|"error"}.
// The brief comes from the browser, so it is validated before anything runs.
// fresh: true ("Check prices again") skips the saved result of the same search (roadmap #1).
// With fresh, compare_to (the run on screen) and pick ({ f, s } ids) ask for the price compare (roadmap #23, 0 calls).

import { serverDeps, todayFrom, jsonError } from '../../../lib/server.ts';
import { runSearch } from '../../../lib/orchestrator.ts';
import { validateBrief, BadBrief } from '../../../lib/validate.ts';
import { cleanPick, cleanRunId } from '../../../lib/price-watch.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 100; // seconds; the run itself stops at ITINERA_RUN_TIMEOUT_MS (90 s)

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  let brief;
  try {
    brief = validateBrief(body?.brief, deps.data.places, todayFrom(null), { multiCity: deps.settings.multiCity });
  } catch (e) {
    return jsonError(400, e instanceof BadBrief ? `This trip can't be searched: ${e.message}.` : 'Bad request.');
  }
  const known = new Set(deps.data.config.relaxations.map((r: any) => r.id));
  const relaxations = Array.isArray(body?.relaxations) ? body.relaxations.filter((id: unknown) => typeof id === 'string' && known.has(id)).slice(0, 5) : [];

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: unknown) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        await runSearch(brief, { relaxations, intakeId: body?.intake_id, ...(body?.layout === 'ai' ? { layout: 'ai' as const } : {}), ...(body?.fresh === true ? { fresh: true, compareTo: cleanRunId(body?.compare_to), pick: cleanPick(body?.pick) } : {}) }, deps, (e) => send(e.type === 'result' ? { ...e, now: Date.now(), rating_open: deps.settings.ratingOpen } : e));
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
