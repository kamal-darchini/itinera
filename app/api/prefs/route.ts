// GET/POST /api/prefs: the signed-in traveler's settings (Kamal, round 2: the theme, per user).
// Behind the sign-in like every API (proxy.ts). No paid call; one small store record per user.
// PROFILE-1 (docs/specs/profile.md): the same record keeps "What Itinera knows about you" (owner-only):
//   POST { profile: op }               one tap: set, forget, skip, asked, later, no_ask, pick, offered (lib/prefs.ts writeProfile)
//   POST { profile: { offer } }        a "Remember …?" the page asks, kept for the traveler's typed yes (the chat's profile tool)
//   POST { profile: { forget_all } }   Forget everything: the record keeps no profile key
//   GET ?download=profile              every field with its source and date, as a JSON file
// Logs hold field names, never values.
import { serverDeps } from '../../../lib/server.ts';
import { prefsUser, readPrefs, writePrefs, cleanPrefs, writeProfile, forgetProfile, profileOffer } from '../../../lib/prefs.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  const { store } = await serverDeps();
  const prefs = (await readPrefs(store, user)) || {};
  if (new URL(req.url).searchParams.get('download') === 'profile') {
    const body = JSON.stringify({ what: 'What Itinera knows about you', downloaded: new Date().toISOString(), home: prefs.home || null, profile: prefs.profile || null }, null, 2);
    return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="itinera-profile.json"', 'cache-control': 'no-store' } });
  }
  return Response.json(prefs, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request) {
  const user = prefsUser(req.headers.get('cookie'));
  if (!user) return Response.json({ reason: 'signed_out' }, { status: 401 });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ reason: 'bad_request' }, { status: 400 }); }
  const { store } = await serverDeps();
  if (body && body.profile && typeof body.profile === 'object') {
    const op = body.profile;
    try {
      if (op.forget_all === true) { await forgetProfile(store, user); return Response.json({ profile: null }); }
      if (op.offer && typeof op.offer === 'object') {
        const confirm = await profileOffer(store, user, op.offer);
        return confirm ? Response.json({ confirm }) : Response.json({ reason: 'bad_request' }, { status: 400 });
      }
      return Response.json({ profile: await writeProfile(store, user, op) });
    } catch { return Response.json({ reason: 'store' }, { status: 503 }); }
  }
  const prefs = cleanPrefs(body);
  if (prefs) delete prefs.profile; // the profile changes only through its own ops above
  if (!prefs || !Object.keys(prefs).length) return Response.json({ reason: 'bad_request' }, { status: 400 });
  let all;
  try { all = await writePrefs(store, user, prefs); } catch { return Response.json({ reason: 'store' }, { status: 503 }); }
  return Response.json(all);
}
