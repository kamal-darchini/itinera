// Roadmap 12 (#127): cookieless funnel counts. Steps are counted, never people: one store counter per step per UTC
// day, `funnel_<step>_<day>`, and nothing else. No cookie, no ID, no IP, no user name, no trip detail is written or
// logged. Why store counters and not log lines: the store already has atomic counters (the cost guard's), one
// increment is one small Firestore write (well inside the free tier at beta scale), and /stats reads 14 days back
// with a handful of reads. Reading log lines back would need the Logging API and a new permission on the service.
//
// The steps, in funnel order:
//   landing   the signed-out front door was shown (app/page.tsx)
//   sample    /sample was opened
//   invite    an invite request was kept (/api/waitlist; the honeypot and refusals don't count)
//   signin    a sign-in succeeded (password or Google)
//   search    a new trip search started (/api/search; not a version and not "Check prices again")
//   plan      a search ended with at least one plan on screen
//   book      a booking link was opened from the Book step (the page's beacon, POST /api/funnel)
//   active    a member's first counted action of the day (lib/user-caps.ts): the "active member" count, still no name
// Cost per active member per day reads the cost guard's own day counters (Anthropic spend, searches).

import { dayKey } from './cost.ts';
import { roleOf } from './user-caps.ts';
import type { Store } from './store/types.ts';

type Env = Record<string, string | undefined>;
type Counters = Pick<Store, 'increment' | 'getCounter'>;

export const FUNNEL_STEPS = ['landing', 'sample', 'invite', 'signin', 'search', 'plan', 'book'] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number] | 'active';

/** The steps the browser may report itself (everything else is counted on the server). */
export const CLIENT_STEPS = new Set<string>(['book']);

export const funnelKey = (step: FunnelStep, day: string) => `funnel_${step}_${day}`;

/** Count one step today. Never throws and never blocks the page: a count is not worth a failed request. */
export async function funnelHit(store: Counters | null | undefined, step: FunnelStep, now = Date.now()): Promise<void> {
  if (!store) return;
  try {
    await store.increment(funnelKey(step, dayKey(new Date(now))), 1);
  } catch { /* the store is down: the step goes uncounted */ }
}

/**
 * /api/search: the funnel steps this stream event is, each at most once per request. A new trip's search counts when
 * its run starts, or when a saved answer comes back (that has no run event); plan when a result carries at least one
 * plan. A version or "Check prices again" is not a new search, but its plans still count as plans shown.
 */
export function searchFunnelSteps(e: any, seen: { newTrip: boolean; search: boolean; plan: boolean }): FunnelStep[] {
  const t = e && e.type;
  const out: FunnelStep[] = [];
  if ((t === 'run' || t === 'result') && seen.newTrip && !seen.search) {
    seen.search = true;
    out.push('search');
  }
  if (t === 'result' && !seen.plan && Array.isArray(e.result?.plans) && e.result.plans.length > 0) {
    seen.plan = true;
    out.push('plan');
  }
  return out;
}

export type StatsRow = { day: string; steps: Record<FunnelStep, number>; searches: number; llm_usd: number; usd_per_active: number | null };

/** The last `days` UTC days, newest first: each step's count, and the cost guard's spend for the day. */
export async function funnelDays(store: Counters, days = 14, now = Date.now()): Promise<StatsRow[]> {
  const rows: StatsRow[] = [];
  const get = (k: string) => store.getCounter(k).catch(() => 0);
  for (let i = 0; i < days; i++) {
    const day = dayKey(new Date(now - i * 86_400_000));
    const all: FunnelStep[] = [...FUNNEL_STEPS, 'active'];
    const counts = await Promise.all(all.map((s) => get(funnelKey(s, day))));
    const steps = Object.fromEntries(all.map((s, j) => [s, counts[j]])) as Record<FunnelStep, number>;
    const [searches, micro] = await Promise.all([get(`searches_${day}`), get(`llm_microusd_${day}`)]);
    const llm_usd = micro / 1_000_000;
    rows.push({ day, steps, searches, llm_usd, usd_per_active: steps.active > 0 ? llm_usd / steps.active : null });
  }
  return rows;
}

/** /stats: the rows for an owner (ITINERA_OWNERS or an owner login line); null for anyone else, so the page 404s. */
export async function statsFor(store: Counters, user: string | null | undefined, env: Env = process.env, now = Date.now()): Promise<StatsRow[] | null> {
  if (roleOf(user, env) !== 'owner') return null;
  return funnelDays(store, 14, now);
}
