// B1 (public release, #127): "Continue with Google", for the invite beta.
//
// Google Identity Services (GIS) gives the sign-in page an ID token (a JWT signed by Google). The server checks it
// here with node:crypto against Google's published keys: RS256 signature, issuer, audience (our OAuth client id),
// expiry, a verified email. No Firebase project, no SDK, no password stored; the only setup is one OAuth client id
// (docs/runbook.md). Fetching Google's keys is free (not a paid provider, so no cost gate) and cached; the real fetch
// comes from lib/server.ts like every other network call.
//
// Then the invite rule (lib/invites.ts): an account already let in signs in; a new one needs a valid, unused code.
// The session is the same signed cookie as a password login, with the user `g.<sub>` (Google's stable account id), so
// trips, chats, prefs, stars and the member caps are all keyed by it.
//
// Off unless ITINERA_GOOGLE_SIGNIN=on and ITINERA_GOOGLE_CLIENT_ID are set (lib/auth.ts googleClientId); off, the
// route answers 404 and the sign-in page shows the password form only, as before.

import { createPublicKey, verify as rsaVerify } from 'node:crypto';
import { authConfig, loginBlocked, recordFailure, safeNext, sessionCookie, signSession, GOOGLE_USER_RE } from './auth.ts';
import { normalizeCode, type InviteStore } from './invites.ts';

type Env = Record<string, string | undefined>;
type Counters = Parameters<typeof loginBlocked>[0];

export type GoogleClaims = { sub: string; email: string; email_verified: boolean; name?: string };
/** Checks one ID token; the claims, or null when it isn't a valid token for this client. */
export type VerifyToken = (token: string, clientId: string) => Promise<GoogleClaims | null>;

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const SKEW_SEC = 60;

let keys: { at: number; until: number; byKid: Map<string, any> } | null = null;

type Get = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any>; headers: { get(name: string): string | null } }>;

async function googleKeys(fetchFn: Get, now: number, force = false): Promise<Map<string, any>> {
  // A refresh for an unknown kid at most once a minute, so a forged token can't make us fetch on every try.
  if (keys && (now < keys.until) && !(force && now - keys.at > 60_000)) return keys.byKid;
  const res = await fetchFn(CERTS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`google certs ${res.status}`);
  const body: any = await res.json();
  const byKid = new Map<string, any>();
  for (const k of Array.isArray(body?.keys) ? body.keys : []) {
    if (k && k.kty === 'RSA' && typeof k.kid === 'string') byKid.set(k.kid, createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' }));
  }
  const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1]) || 3600;
  keys = { at: now, until: now + Math.min(age, 86400) * 1000, byKid };
  return byKid;
}

/** Test hook: forget the cached keys. */
export function resetGoogleKeys() { keys = null; }

/** Verify a GIS ID token (RS256) for `clientId`. Never throws; null on anything wrong. */
export async function verifyGoogleIdToken(token: string, clientId: string, fetchFn: Get, now = Date.now()): Promise<GoogleClaims | null> {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    let key = (await googleKeys(fetchFn, now)).get(header.kid);
    if (!key) key = (await googleKeys(fetchFn, now, true)).get(header.kid);
    if (!key) return null;
    const ok = rsaVerify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;
    const sec = now / 1000;
    if (!ISSUERS.has(p.iss)) return null;
    if (p.aud !== clientId) return null;
    if (typeof p.exp !== 'number' || p.exp + SKEW_SEC < sec) return null;
    if (typeof p.iat === 'number' && p.iat - SKEW_SEC > sec) return null;
    if (typeof p.sub !== 'string' || !p.sub) return null;
    const verified = p.email_verified === true || p.email_verified === 'true';
    return { sub: p.sub, email: typeof p.email === 'string' ? p.email : '', email_verified: verified, ...(typeof p.name === 'string' ? { name: p.name } : {}) };
  } catch {
    return null;
  }
}

export const GOOGLE_TEXT = {
  failed: "Google sign-in didn't go through. Try again.",
  unverified: 'This Google account has no verified email. Try another account.',
  needCode: 'Itinera is invite-only for now. Enter your invite code.',
  invalid: "That code isn't valid. Check it and try again.",
  used: 'That code has already been used.',
  revoked: 'That code is no longer active.',
  disabled: "This account can't sign in.",
  tooMany: 'Too many tries. Try again in 15 minutes.',
} as const;

/**
 * POST /api/login/google { credential, code?, next }, without Next. A refusal that needs a code says `need_code`, so
 * the page shows the code field; the page keeps the credential (valid for an hour) and sends it again with the code.
 */
export async function handleGoogleLogin(
  body: any, ip: string, store: Counters, invites: InviteStore, verify: VerifyToken, env: Env = process.env, now = Date.now(),
): Promise<{ status: number; body: any; cookie?: string }> {
  const cfg = authConfig(env);
  if (cfg.mode !== 'on' || !cfg.google) return { status: 404, body: { message: 'Not found.' } };
  if (await loginBlocked(store, ip, now)) return { status: 429, body: { message: GOOGLE_TEXT.tooMany } };
  const fail = async (status: number, message: string, extra: Record<string, unknown> = {}) => {
    await recordFailure(store, ip, now);
    return { status, body: { message, ...extra } };
  };
  const claims = typeof body?.credential === 'string' ? await verify(body.credential, cfg.google) : null;
  const uid = claims ? `g.${claims.sub}` : '';
  if (!claims || !GOOGLE_USER_RE.test(uid)) return fail(401, GOOGLE_TEXT.failed);
  if (!claims.email_verified) return fail(403, GOOGLE_TEXT.unverified);
  const ok = () => ({ status: 200, body: { ok: true, next: safeNext(body?.next) }, cookie: sessionCookie(signSession(uid, cfg.key, now)) });

  const have = await invites.getAccount(uid);
  if (have) return have.disabled ? fail(403, GOOGLE_TEXT.disabled) : ok();
  const raw = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!raw) return { status: 403, body: { need_code: true, message: GOOGLE_TEXT.needCode } };
  const code = normalizeCode(raw);
  if (!code) return fail(403, GOOGLE_TEXT.invalid, { need_code: true });
  const r = await invites.admit(uid, claims.email, code, now);
  if (r.ok) return ok();
  return fail(403, GOOGLE_TEXT[r.reason], { need_code: true });
}
