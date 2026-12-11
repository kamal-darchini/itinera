// B2 (public release, #127): each signed-in person's own daily caps, generalised from the DEMO-1 guest caps (#111).
//
// Every signed-in person has a role, read from their sign-in line (ITINERA_LOGINS, decision #90):
//   owner   no caps of their own, only the global ones. A line ending in the word `owner`, or a username listed
//           in ITINERA_OWNERS (comma-separated; not a secret). Kamal's own login.
//   guest   a line ending in `guest` (scripts/add-login.mjs --guest): GUEST_LIMITS below.
//   member  everyone else (family, invite beta): settings.limits.perUser (ITINERA_USER_*_PER_DAY; 3 searches,
//           40 chat messages, 1 version search, 5 discoveries, 2 cabin fare checks a day by default).
// Local only (ITINERA_AUTH=off, never on Cloud Run): the user `local` is an owner, or ITINERA_LOCAL_ROLE=guest|member.
//
// The caps sit on top of every global cap (Anthropic $2/day and $50/month, 100 searches/day, the provider caps,
// ITINERA_ASK_PER_DAY, ITINERA_VERSIONS_PER_DAY), which all still apply. Counted with the store's atomic
// incrementIfBelow (a hard cap) as `<role>_<kind>_<user>_<day>`. A refusal spends nothing; a count whose action is
// then refused elsewhere is given back (capGive). A refusal carries a calm line that says what happened and when it
// resets (midnight UTC: 4 pm Pacific, 5 pm in summer).

import { authConfig, knownUser, GOOGLE_USER_RE } from './auth.ts';
import { dayKey } from './cost.ts';
import { readSettings } from './settings.ts';
import type { Store } from './store/types.ts';
import { funnelHit } from './funnel.ts';

type Env = Record<string, string | undefined>;

export type Role = 'owner' | 'guest' | 'member';
export type CapKind = 'ask' | 'searches' | 'versions' | 'discover' | 'cabin';

export const GUEST_LIMITS: Record<CapKind, number> = { ask: 60, searches: 5, versions: 2, discover: 10, cabin: 4 };

export const RESETS = 'midnight UTC (4 pm Pacific, 5 pm in summer)';

export const GUEST_TEXT: Record<CapKind, string> = {
  ask: "That's all the chat for today on this guest login. It resets at midnight UTC; the sample trips stay open.",
  searches: "This guest login has used today's searches. It resets at midnight UTC; the sample trips stay open, with nothing to search.",
  versions: "This guest login has used today's version searches. It resets at midnight UTC.",
  discover: "This guest login has used today's discoveries. It resets at midnight UTC.",
  cabin: "This guest login has used today's cabin fare checks. It resets at midnight UTC.",
};

const NOUN: Record<CapKind, [string, string]> = {
  ask: ['chat message', 'chat messages'],
  searches: ['search', 'searches'],
  versions: ['version search', 'version searches'],
  discover: ['discovery', 'discoveries'],
  cabin: ['cabin fare check', 'cabin fare checks'],
};

/** The line a member sees at their own cap: what happened, and when it resets. */
export function memberText(kind: CapKind, limit: number): string {
  const [one, many] = NOUN[kind];
  const what = limit === 1 ? `today's ${one}` : `your ${limit} ${many} for today`;
  return `You've used ${what}. ${limit === 1 ? 'It resets' : 'They reset'} at ${RESETS}; your trip stays here until then.`;
}

const ownersEnv = (env: Env) => new Set(String(env.ITINERA_OWNERS || '').split(',').map((u) => u.trim().toLowerCase()).filter(Boolean));

/** This signed-in user's role; null when there is no user to count (no sign-in, or sign-in not set up). */
export function roleOf(user: string | null | undefined, env: Env = process.env): Role | null {
  if (!user) return null;
  const cfg = authConfig(env);
  if (cfg.mode === 'off') {
    if (user !== 'local') return null;
    return env.ITINERA_LOCAL_ROLE === 'guest' ? 'guest' : env.ITINERA_LOCAL_ROLE === 'member' ? 'member' : 'owner';
  }
  if (cfg.mode !== 'on' || !knownUser(cfg, user)) return null;
  // B1: a Google account admitted with an invite code is a member (an owner only when listed in ITINERA_OWNERS).
  if (GOOGLE_USER_RE.test(user)) return ownersEnv(env).has(user) ? 'owner' : 'member';
  if (cfg.guests.has(user)) return 'guest'; // a guest flag wins over owner: the smaller caps
  if (cfg.owners.has(user) || ownersEnv(env).has(user)) return 'owner';
  return 'member';
}

/** True when this signed-in user is a guest. */
export const isGuest = (user: string | null | undefined, env: Env = process.env) => roleOf(user, env) === 'guest';

/** The role's own daily limit for one kind; Infinity for an owner or no user. */
export function capLimit(role: Role | null, kind: CapKind, env: Env = process.env): number {
  if (role === 'guest') return GUEST_LIMITS[kind];
  if (role === 'member') return readSettings(env).limits.perUser[kind];
  return Infinity;
}

const capKey = (role: Role, kind: CapKind, user: string, now: number) => `${role}_${kind}_${user}_${dayKey(new Date(now))}`;

export type CapTake = { ok: boolean; key: string | null; role: Role | null; message?: string };

/** Count one action for this person; refused (nothing counted) at their cap, with the line to show. Owners pass uncounted. */
export async function capTake(store: Store, user: string | null | undefined, kind: CapKind, now = Date.now(), env: Env = process.env): Promise<CapTake> {
  const role = roleOf(user, env);
  if (!role || role === 'owner') return { ok: true, key: null, role };
  const limit = capLimit(role, kind, env);
  const key = capKey(role, kind, user!, now);
  const r = await store.incrementIfBelow(key, 1, limit);
  if (r.ok) {
    if (role === 'member' && r.value === 1) await noteActive(store, user!, kind, now);
    return { ok: true, key, role };
  }
  console.log(`[user-cap] ${role} ${kind} ${limit}/day reached`); // no username in the log line
  return { ok: false, key: null, role, message: role === 'guest' ? GUEST_TEXT[kind] : memberText(kind, limit) };
}

const KINDS: CapKind[] = ['ask', 'searches', 'versions', 'discover', 'cabin'];

/**
 * Roadmap 12: a member's first counted action of the UTC day adds one to `funnel_active_<day>` (lib/funnel.ts), the
 * "active members" count behind cost per active member. It reads only this person's own cap counters, which exist
 * already; the count it writes carries no name. Never throws.
 */
async function noteActive(store: Store, user: string, kind: CapKind, now: number): Promise<void> {
  try {
    const others = await Promise.all(KINDS.filter((k) => k !== kind).map((k) => store.getCounter(capKey('member', k, user, now))));
    if (others.every((n) => !n)) await funnelHit(store, 'active', now);
  } catch { /* uncounted */ }
}

/** Give a count back (the action it was for didn't happen). */
export async function capGive(store: Store, key: string | null): Promise<void> {
  if (key) await store.increment(key, -1).catch(() => 0);
}

/** How many of this kind the person has left today (read only); Infinity for an owner or no user. */
export async function capLeft(store: Store, user: string | null | undefined, kind: CapKind, now = Date.now(), env: Env = process.env): Promise<number> {
  const role = roleOf(user, env);
  if (!role || role === 'owner') return Infinity;
  const limit = capLimit(role, kind, env);
  const used = await store.getCounter(capKey(role, kind, user!, now)).catch(() => limit);
  return Math.max(0, limit - used);
}
