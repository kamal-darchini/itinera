// DEMO-1 (decision #111): a guest login with its own small daily caps, for sharing Itinera with an outside guest.
//
// Who is a guest: a sign-in line (ITINERA_LOGINS, decision #90) that ends in the word `guest`:
//   alice:scrypt$32768$<salt>$<hash> guest
// made by `node scripts/add-login.mjs --guest`. Everyone else (Kamal, family) keeps today's limits. A revision older
// than DEMO-1 drops such a line as malformed, so a guest can never sign in where these caps don't exist.
// Local only (ITINERA_AUTH=off, not on Cloud Run): ITINERA_LOCAL_ROLE=guest makes the local user a guest, for checks.
//
// The caps, per guest per UTC day, on top of every global cap (the $2/day and $50/month Anthropic caps, 100 searches,
// the provider caps, ITINERA_ASK_PER_DAY, ITINERA_VERSIONS_PER_DAY), which all still apply:
//   ask 60 chat messages · searches 5 (a saved answer is free) · versions 2 version searches (each is also a search)
//   discover 10 discoveries · cabin 4 cabin fare checks
// Counted with the store's atomic incrementIfBelow (a hard cap, like the others), as `guest_<kind>_<user>_<day>`.
// A refusal spends nothing; a count whose action is then refused elsewhere is given back.

import { authConfig } from './auth.ts';
export { guestsOf } from './auth.ts';
import { dayKey } from './cost.ts';
import type { Store } from './store/types.ts';

type Env = Record<string, string | undefined>;

export const GUEST_LIMITS = { ask: 60, searches: 5, versions: 2, discover: 10, cabin: 4 } as const;
export type GuestKind = keyof typeof GUEST_LIMITS;

export const GUEST_TEXT: Record<GuestKind, string> = {
  ask: "That's all the chat for today on this guest login. It resets at midnight UTC; the sample trips stay open.",
  searches: "This guest login has used today's searches. It resets at midnight UTC; the sample trips stay open, with nothing to search.",
  versions: "This guest login has used today's version searches. It resets at midnight UTC.",
  discover: "This guest login has used today's discoveries. It resets at midnight UTC.",
  cabin: "This guest login has used today's cabin fare checks. It resets at midnight UTC.",
};

/** True when this signed-in user is a guest. */
export function isGuest(user: string | null | undefined, env: Env = process.env): boolean {
  if (!user) return false;
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return user === 'local' && env.ITINERA_LOCAL_ROLE === 'guest';
  if (cfg.mode !== 'on') return false;
  return cfg.logins.has(user) && cfg.guests.has(user);
}

const guestKey = (kind: GuestKind, user: string, now: number) => `guest_${kind}_${user}_${dayKey(new Date(now))}`;

/** Count one action for a guest; refused (nothing counted) at the cap. Non-guests always pass with no count. */
export async function guestTake(store: Store, user: string | null | undefined, kind: GuestKind, now = Date.now(), env: Env = process.env): Promise<{ ok: boolean; key: string | null }> {
  if (!user || !isGuest(user, env)) return { ok: true, key: null };
  const key = guestKey(kind, user, now);
  const r = await store.incrementIfBelow(key, 1, GUEST_LIMITS[kind]);
  return { ok: r.ok, key: r.ok ? key : null };
}

/** Give a count back (the action it was for didn't happen). */
export async function guestGive(store: Store, key: string | null): Promise<void> {
  if (key) await store.increment(key, -1).catch(() => 0);
}

/** How many of this kind a guest has left today (read only); Infinity for everyone else. */
export async function guestLeft(store: Store, user: string | null | undefined, kind: GuestKind, now = Date.now(), env: Env = process.env): Promise<number> {
  if (!user || !isGuest(user, env)) return Infinity;
  const used = await store.getCounter(guestKey(kind, user, now)).catch(() => GUEST_LIMITS[kind]);
  return Math.max(0, GUEST_LIMITS[kind] - used);
}
