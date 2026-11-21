// The traveler's own settings, kept per user (Kamal, round 2: the theme is remembered per user).
// Stored with the session's username in the store (Firestore in the cloud), as a small JSON record
// beside the runs (the same way Ask keeps its proposals). The browser keeps a copy as a fallback.
import { authConfig, readCookie, verifySession } from './auth.ts';
import type { Store } from './store/types.ts';
import { packJson, snapshotResult } from './trip.ts';

export const THEMES = ['classic', 'coastal', 'alpine', 'desert', 'city'] as const;
export type Prefs = { theme: string };

/** Who is asking: the signed-in username; 'local' with sign-in off (local only); null otherwise. */
export function prefsUser(cookieHeader: string | null, env: Record<string, string | undefined> = process.env, now = Date.now()): string | null {
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return 'local';
  if (cfg.mode !== 'on') return null;
  const s = verifySession(readCookie(cookieHeader), cfg.key, now);
  return s ? s.u : null;
}

const key = (user: string) => `prefs_${user}`;

/** Only known values are kept. */
export function cleanPrefs(p: any): Prefs | null {
  return p && typeof p === 'object' && (THEMES as readonly string[]).includes(p.theme) ? { theme: p.theme } : null;
}

export async function readPrefs(store: Store, user: string): Promise<Prefs | null> {
  try { const snap = await store.getResult(key(user)); return snap ? cleanPrefs(snapshotResult(snap)) : null; } catch { return null; }
}

export async function writePrefs(store: Store, user: string, prefs: Prefs): Promise<void> {
  await store.saveResult({ run_id: key(user), checked_at: new Date().toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify(prefs)) });
}
