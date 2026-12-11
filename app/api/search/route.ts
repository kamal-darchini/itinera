// POST /api/search { brief, relaxations, layout?, fresh? } → newline-delimited JSON events:
//   {type:"step",...} as the search runs, then one {type:"result"|"blocked"|"error"}.
//   North-star #6: also {type:"run",run_id} once the run is stored and {type:"ping"} every 10 s.
// The brief comes from the browser, so it is validated before anything runs.
// fresh: true ("Check prices again") skips the saved result of the same search (roadmap #1).
// With fresh, compare_to (the run on screen) and pick ({ f, s } ids) ask for the price compare (roadmap #23, 0 calls).
// version: { trip, id } (compare plans, #97): a version of the signed-in traveler's trip, checked against the version
// limits (lib/versions.ts); its AI layout waits until it is first opened (POST /api/runs/:id/layout).

import { serverDeps, todayFrom, jsonError } from '../../../lib/server.ts';
import { runSearch } from '../../../lib/orchestrator.ts';
import { validateBrief, BadBrief } from '../../../lib/validate.ts';
import { cleanPick, cleanRunId } from '../../../lib/price-watch.ts';
import { searchStream } from '../../../lib/search-stream.ts';
import { cleanVersionAsk } from '../../../lib/versions.ts';
import { chatUser } from '../../../lib/chat-thread.ts';
import { tripOf } from '../../../src/trip/model.js';
import { funnelHit, searchFunnelSteps } from '../../../lib/funnel.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 270; // seconds; the run itself stops at ITINERA_RUN_TIMEOUT_MS (240 s), then the layout; Cloud Run cuts at 300 s

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const deps = await serverDeps();
  let brief;
  try {
    brief = validateBrief(body?.brief, deps.data.places, todayFrom(null), { multiCity: deps.settings.multiCity });
  } catch (e) {
    // Hotfix: the reason is logged (a fixed phrase from validateBrief: no trip details, no personal data).
    console.warn(`[search] 400 ${e instanceof BadBrief ? e.message : 'bad request'}`);
    return jsonError(400, e instanceof BadBrief ? `This trip can't be searched: ${e.message}.` : 'Bad request.');
  }
  // Trip model P1 (decision 122): the trip as segments, logged by shape only (no places or dates); nothing reads it yet.
  console.log(tripOf(brief, deps.data.places).line);
  const user = chatUser(req.headers.get('cookie'));
  const version = body?.version ? cleanVersionAsk(body.version, user) : null;
  if (body?.version && !version) return jsonError(400, 'This version can\'t be searched.');
  const known = new Set(deps.data.config.relaxations.map((r: any) => r.id));
  const relaxations = Array.isArray(body?.relaxations) ? body.relaxations.filter((id: unknown) => typeof id === 'string' && known.has(id)).slice(0, 5) : [];

  // North-star #6: a ping every 10 s while the run works, and the run id as soon as the run
  // exists, so the page can resume by id if the stream drops (lib/search-stream.ts).
  // Roadmap 12: the funnel's search and plan steps, counted from the events only (lib/funnel.ts; no trip, no person).
  const counts = { newTrip: !version && body?.fresh !== true, search: false, plan: false };
  const stream = searchStream(async (send) => {
    const tell = (e: any) => { for (const step of searchFunnelSteps(e, counts)) void funnelHit(deps.store, step); send(e); };
    await runSearch(brief, { relaxations, intakeId: body?.intake_id, onRun: (id: string) => tell({ type: 'run', run_id: id }), ...(body?.layout === 'ai' ? { layout: 'ai' as const } : {}), ...(body?.fresh === true ? { fresh: true, compareTo: cleanRunId(body?.compare_to), pick: cleanPick(body?.pick) } : {}), ...(version ? { version, lazy: true } : {}), user }, deps, (e) => tell(e.type === 'result' ? { ...e, now: Date.now(), rating_open: deps.settings.ratingOpen } : e));
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
