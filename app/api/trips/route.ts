// POST /api/trips { text, today } → { brief, source, note }
// Reads the traveler's words: Claude Haiku if allowed by the cost guard,
// otherwise the keyword parser. Never fails because of the LLM.

import { serverDeps, todayFrom, jsonError } from '../../../lib/server.ts';
import { readTrip } from '../../../lib/intake/index.ts';
import { recordIntake } from '../../../lib/run-log.ts';
import { prefsUser, readPrefs } from '../../../lib/prefs.ts';
import { profileBlock, CODE_APPLIED } from '../../../src/curation/profile.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return jsonError(400, 'Send JSON.'); }
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return jsonError(400, 'Describe your trip first.');
  if (text.length > 1000) return jsonError(400, 'Keep it under 1,000 characters.');
  const deps = await serverDeps();
  // PROFILE-1: the signed-in traveler's saved profile goes beside their words (facts; the words win). Owner-only.
  const user = prefsUser(req.headers.get('cookie'));
  let profile = '';
  if (user) { try { profile = profileBlock((await readPrefs(deps.store, user))?.profile || null, deps.data.places, CODE_APPLIED); } catch { profile = ''; } }
  const r = await readTrip(text, todayFrom(body.today), { settings: deps.settings, budget: deps.budget, fetch: deps.fetch, places: deps.data.places, data: deps.data, store: deps.store, ...(profile ? { profile } : {}) });
  // L7-T2: keep who read the trip and what it cost; the page sends intake_id with the search.
  const intake_id = await recordIntake(deps.store, r);
  // Any city: the cities looked up for this reading, so the page can show and edit them.
  return Response.json({ brief: r.brief, source: r.source, note: r.note, intake_id, ...(r.learned ? { learned: r.learned } : {}) });
}
