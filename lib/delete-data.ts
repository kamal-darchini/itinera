// B4 "Delete my data" (public release, #127; docs/specs/public-release.md). A signed-in member deletes everything kept
// for them, in one step after a plain confirmation, and is signed out.
//
// What goes (every per-user record in lib/, checked when this was written):
//   runs they started (runs/{id} + steps + run_results/{id}, the share link) and the 3 h cache pointer to each
//   prefs_<u> (theme, home, card facts, "What Itinera knows about you"), stars_<u>
//   chat_<run>_<u>, picks_<run>_<u>, versions_<trip>_<u>, askprop_/askconf_ records they own
//   their daily usage counters (<role>_<kind>_<u>_<day>)
//   accounts/<u> (Google sign-in) and the email kept on the invite they used (the invite stays spent, as 'deleted')
// Found two ways: the top-level `owner` field (lib/store: runs and per-user records carry it from B4 on; chats always
// did), and the trips this browser lists (Your trips), for records keyed by the user that predate the field. A run is
// deleted only when it is the user's own (owner === user): a trip someone shared with them stays for its owner, and
// only their own chat, picks and versions on it go.
//
// Who may: members (Google accounts and family username logins). Not a guest (one shared login: one person can't wipe
// what the next one sees) and not an owner (the operator's login; it keeps the samples and the history). A username
// login itself lives in Secret Manager, so the sign-in stays until the operator removes the line; the data goes.
//
// Logs: counts only, never the user id.

import type { Store } from './store/types.ts';
import type { InviteStore } from './invites.ts';
import { roleOf, type CapKind } from './user-caps.ts';
import { snapshotResult } from './trip.ts';

type Env = Record<string, string | undefined>;

export const DELETE_CONFIRM = 'delete';
const RUN_RE = /^[0-9a-f-]{36}$/;
const MAX_TRIPS = 50;
const KINDS: CapKind[] = ['ask', 'searches', 'versions', 'discover', 'cabin'];
const ROLES = ['owner', 'guest', 'member'] as const;

export type DeleteResult = { runs: number; records: number; counters: number; account: boolean; invites: number };

/** Who may delete their own data here: a member. Guests and owners: no (see the header). */
export function canDeleteData(user: string | null | undefined, env: Env = process.env): boolean {
  return roleOf(user, env) === 'member';
}

/** The run ids the page sends (its Your trips list): uuids only, at most 50. */
export function cleanTripIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && RUN_RE.test(x)))].slice(0, MAX_TRIPS);
}

/** Everything kept for `user`. Runs only when theirs; records keyed by them always. */
export async function deleteUserData(store: Store, invites: InviteStore, user: string, tripIds: string[] = []): Promise<DeleteResult> {
  const owned = await store.ownedIds(user);
  const results = new Set<string>(owned.results);
  results.add(`prefs_${user}`);
  results.add(`stars_${user}`);

  // Runs to look at: theirs by owner, the browser's list, and the versions of each trip in their versions records.
  const candidates = new Set<string>([...owned.runs, ...cleanTripIds(tripIds)]);
  for (const id of [...candidates]) {
    try {
      const snap = await store.getResult(`versions_${id}_${user}`);
      const rec: any = snap ? snapshotResult(snap) : null;
      if (rec && rec.owner === user && Array.isArray(rec.versions)) for (const v of rec.versions) if (typeof v?.run === 'string' && RUN_RE.test(v.run)) candidates.add(v.run);
    } catch { /* a record that can't be read is still deleted below */ }
  }

  let runs = 0;
  for (const id of candidates) {
    // Their own records on any trip (keyed by them, so nobody else's).
    results.add(`chat_${id}_${user}`);
    results.add(`picks_${id}_${user}`);
    results.add(`versions_${id}_${user}`);
    const run = await store.getRun(id);
    if (!run || run.owner !== user) continue;
    // The 3 h cache pointer, when it still points at this run (another search may have replaced it).
    if (run.brief_key && /^[0-9a-f]{64}$/.test(run.brief_key)) {
      const entry = await store.getBriefCache(run.brief_key).catch(() => null);
      if (entry && entry.run_id === id) results.add(`brief_${run.brief_key}`);
    }
    await store.deleteRun(id);
    runs++;
  }

  let records = 0;
  for (const id of results) {
    const had = id.startsWith('chat_') ? await hasChat(store, id) : Boolean(await store.getResult(id).catch(() => null));
    await store.deleteResult(id);
    if (had) records++;
  }

  const counters = await store.deleteCounters(ROLES.flatMap((r) => KINDS.map((k) => `${r}_${k}_${user}_`)));
  // The account last: if anything above failed, they are still signed in and can try again.
  const forgot = await invites.forget(user);
  return { runs, records, counters, account: forgot.account, invites: forgot.invites };
}

async function hasChat(store: Store, id: string): Promise<boolean> {
  const rest = id.slice(5);
  const i = rest.indexOf('_');
  return i > 0 ? Boolean(await store.getChat(rest.slice(0, i), rest.slice(i + 1)).catch(() => null)) : false;
}

/**
 * POST /api/account/delete, without Next. Needs { confirm: 'delete' } (the page's second step), a member's session,
 * and the trips the browser lists. → status and body; the route clears the session cookie on 200.
 */
export async function handleDeleteData(
  body: any, user: string | null, store: Store, invites: InviteStore, env: Env = process.env,
): Promise<{ status: number; body: any }> {
  if (!user) return { status: 401, body: { reason: 'signed_out', message: 'Sign in first.' } };
  if (!canDeleteData(user, env)) return { status: 403, body: { reason: 'not_offered', message: "This login can't delete data here." } };
  if (!body || body.confirm !== DELETE_CONFIRM) return { status: 400, body: { reason: 'confirm', message: 'Confirm the deletion first.' } };
  try {
    const r = await deleteUserData(store, invites, user, cleanTripIds(body.trips));
    console.log(`[delete-data] done runs=${r.runs} records=${r.records} counters=${r.counters} account=${r.account} invites=${r.invites}`); // counts only
    return { status: 200, body: { ok: true, deleted: r } };
  } catch (e: any) {
    console.warn(`[delete-data] failed: ${String(e?.message || e).slice(0, 120)}`);
    return { status: 503, body: { reason: 'store', message: "Some of your data couldn't be deleted just now. Try again in a minute." } };
  }
}
