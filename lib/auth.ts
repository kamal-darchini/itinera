// Sign-in (decision #90): a username and password per person, instead of IAP.
//
// ITINERA_LOGINS (Secret Manager `itinera-logins`): one person per line,
//   username:scrypt$<N>$<saltB64>$<hashB64>
// made by scripts/add-login.mjs. Plain passwords never reach the server's env,
// a log or the repo. ITINERA_SESSION_KEY (`itinera-session-key`) signs the
// session cookie with HMAC-SHA256: "<payload b64url>.<mac b64url>", payload
// {u, exp}. Rotating the key signs everyone out; removing a line signs that
// person out at their next request (the proxy checks the name is still listed).
//
// Fail closed: without logins or a session key every route but /api/health is
// refused. ITINERA_AUTH=off turns the check off only off Cloud Run (local, tests).
//
// Plain node:crypto, no Next imports, so tests and the proxy share it.

import { scrypt as scryptCb, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';

export const SESSION_COOKIE = 'itinera_session';
export const SESSION_DAYS = 30;
export const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 32;
const MAX_N = 1 << 20; // a bad line can't make one check take seconds and gigabytes
export const MIN_SESSION_KEY = 32;
/** Failed sign-ins: per IP per 15 minutes, and all IPs together per UTC day. */
export const LOGIN_LIMITS = { perIpWindow: 10, windowMin: 15, perDay: 50 };

type Env = Record<string, string | undefined>;
export type PasswordHash = { n: number; salt: Buffer; hash: Buffer };

function scrypt(password: string, salt: Buffer, n: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize('NFC'), salt, KEYLEN, { N: n, r: SCRYPT_R, p: SCRYPT_P, maxmem: 256 * n * SCRYPT_R }, (e, k) => (e ? reject(e) : resolve(k)));
  });
}

/** "scrypt$N$salt$hash" for one password (scripts/add-login.mjs). */
export async function hashPassword(password: string, n = SCRYPT_N, salt = randomBytes(16)): Promise<string> {
  const hash = await scrypt(password, salt, n);
  return `scrypt$${n}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function parseHash(s: string): PasswordHash | null {
  const m = /^scrypt\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isInteger(n) || n < 1024 || n > MAX_N || (n & (n - 1)) !== 0) return null;
  const salt = Buffer.from(m[2], 'base64');
  const hash = Buffer.from(m[3], 'base64');
  if (salt.length < 8 || hash.length !== KEYLEN) return null;
  return { n, salt, hash };
}

/** A username: what people type; kept simple so a line can't be misread. */
export const USERNAME_RE = /^[a-z0-9._-]{1,40}$/;
export const normalizeUser = (u: unknown) => (typeof u === 'string' ? u.trim().toLowerCase() : '');

/** ITINERA_LOGINS → name → hash. Blank lines and # comments are skipped; a malformed line is dropped. */
export function parseLogins(text: string | undefined | null): Map<string, PasswordHash> {
  const out = new Map<string, PasswordHash>();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const user = normalizeUser(line.slice(0, i));
    // DEMO-1 (#111): words after the hash are flags (`guest`, lib/guest.ts); the hash is the first word.
    const h = parseHash(line.slice(i + 1).trim().split(/\s+/)[0] || '');
    if (USERNAME_RE.test(user) && h) out.set(user, h);
  }
  return out;
}

/**
 * The usernames whose sign-in line carries `flag` after the hash: `guest` (DEMO-1, #111; lib/user-caps.ts) or
 * `owner` (B2: no per-person daily caps, only the global ones).
 */
export function flaggedUsers(text: string | undefined | null, flag: string): Set<string> {
  const out = new Set<string>();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const user = normalizeUser(line.slice(0, i));
    if (USERNAME_RE.test(user) && line.slice(i + 1).trim().split(/\s+/).slice(1).includes(flag)) out.add(user);
  }
  return out;
}

/** DEMO-1 (#111): the guest usernames in the sign-in lines (a line whose hash is followed by the word `guest`). */
export const guestsOf = (text: string | undefined | null) => flaggedUsers(text, 'guest');

// A stand-in, so an unknown name costs the same scrypt time as a known one.
let dummy: PasswordHash | null = null;
function dummyHash(): PasswordHash {
  if (!dummy) dummy = { n: SCRYPT_N, salt: randomBytes(16), hash: randomBytes(KEYLEN) };
  return dummy;
}

/** True only if the name is listed and the password matches. Timing-safe; one scrypt either way. */
export async function verifyLogin(logins: Map<string, PasswordHash>, username: unknown, password: unknown): Promise<boolean> {
  const user = normalizeUser(username);
  const pw = typeof password === 'string' ? password : '';
  const known = logins.get(user);
  const h = known || dummyHash();
  let k: Buffer;
  try { k = await scrypt(pw.slice(0, 256), h.salt, h.n); } catch { return false; }
  const same = k.length === h.hash.length && timingSafeEqual(k, h.hash);
  return Boolean(known) && pw.length > 0 && same;
}

const b64u = (b: Buffer) => b.toString('base64url');
const mac = (payload: string, key: string) => createHmac('sha256', key).update(payload).digest();

/** The cookie value for `user`, valid for SESSION_DAYS from `now`. */
export function signSession(user: string, key: string, now = Date.now(), days = SESSION_DAYS): string {
  const payload = b64u(Buffer.from(JSON.stringify({ u: user, exp: now + days * 86400000 })));
  return `${payload}.${b64u(mac(payload, key))}`;
}

/** The session's user if the signature holds and it hasn't expired; null otherwise. */
export function verifySession(token: string | undefined | null, key: string, now = Date.now()): { u: string; exp: number } | null {
  if (!token || !key || typeof token !== 'string' || token.length > 512) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), 'base64url');
  const want = mac(payload, key);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof p?.u !== 'string' || typeof p?.exp !== 'number' || !(p.exp > now)) return null;
    return { u: p.u, exp: p.exp };
  } catch {
    return null;
  }
}

/** The Set-Cookie value for a new session, or one that clears it (value ''). */
export function sessionCookie(value: string, maxAgeSec = SESSION_DAYS * 86400): string {
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${value ? maxAgeSec : 0}; HttpOnly; Secure; SameSite=Lax`;
}

export function readCookie(header: string | null | undefined, name = SESSION_COOKIE): string | null {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export type AuthConfig = { mode: 'off' } | { mode: 'closed' } | { mode: 'on'; logins: Map<string, PasswordHash>; key: string; guests: Set<string>; owners: Set<string> };

let cached: { src: string; cfg: AuthConfig } | null = null;
/** What the env says: off (local only), closed (not set up) or on. Parsed once per env value. */
export function authConfig(env: Env = process.env): AuthConfig {
  if (env.ITINERA_AUTH === 'off' && !env.K_SERVICE) return { mode: 'off' };
  const src = `${env.ITINERA_LOGINS || ''}\u0000${env.ITINERA_SESSION_KEY || ''}`;
  if (cached && cached.src === src) return cached.cfg;
  const logins = parseLogins(env.ITINERA_LOGINS);
  const key = (env.ITINERA_SESSION_KEY || '').trim();
  const cfg: AuthConfig = logins.size && key.length >= MIN_SESSION_KEY ? { mode: 'on', logins, key, guests: guestsOf(env.ITINERA_LOGINS), owners: flaggedUsers(env.ITINERA_LOGINS, 'owner') } : { mode: 'closed' };
  cached = { src, cfg };
  return cfg;
}

/** Routes anyone may open: the sign-in page and its API, health, and static files. */
export function isPublicPath(pathname: string): boolean {
  if (pathname === '/login' || pathname === '/api/login' || pathname === '/api/logout' || pathname === '/api/health') return true;
  if (pathname.startsWith('/_next/static/') || pathname.startsWith('/_next/image')) return true;
  return /^\/(favicon\.ico|icon\.svg|apple-icon\.png|robots\.txt)$/.test(pathname);
}

/** A same-site path to return to after signing in; anything else becomes "/". */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  if (/[\u0000-\u001f]/.test(next) || next.startsWith('/login') || next.startsWith('/api/')) return '/';
  return next.slice(0, 1000);
}

export type Decision =
  | { action: 'next'; user?: string }
  | { action: 'redirect'; location: string }
  | { action: 'deny'; status: 401 | 503; api: boolean };

/** The proxy's whole rule, as a pure function (tests/phase1/auth.test.ts). */
export function decide(pathname: string, search: string, cookieHeader: string | null, env: Env = process.env, now = Date.now()): Decision {
  const api = pathname.startsWith('/api/');
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return { action: 'next' };
  if (pathname === '/api/health') return { action: 'next' };
  if (cfg.mode === 'closed') return { action: 'deny', status: 503, api };
  const s = verifySession(readCookie(cookieHeader), cfg.key, now);
  const user = s && cfg.logins.has(s.u) ? s.u : null;
  if (pathname === '/login' && user) return { action: 'redirect', location: safeNext(new URLSearchParams(search).get('next')) };
  if (isPublicPath(pathname) || user) return { action: 'next', ...(user ? { user } : {}) };
  if (api) return { action: 'deny', status: 401, api };
  const next = safeNext(pathname + (search || ''));
  return { action: 'redirect', location: next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}` };
}

/** The client's IP for the rate limit: Cloud Run's front end appends it last to X-Forwarded-For. */
export function clientIp(xff: string | null | undefined): string {
  const parts = String(xff || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ip = (parts[parts.length - 1] || '').toLowerCase();
  if (ip.length > 45 || !/^[0-9a-f.:]+$/.test(ip) || !/[0-9]/.test(ip) || !/^[0-9a-f]/.test(ip)) return 'unknown';
  return ip.replace(/:/g, '_');
}

type Counters = { getCounter(key: string): Promise<number>; increment(key: string, by: number): Promise<number> };

function limitKeys(ip: string, now: number) {
  const d = new Date(now);
  const win = Math.floor(now / (LOGIN_LIMITS.windowMin * 60000));
  return { ipKey: `login_fail_${ip}_${win}`, dayKey: `login_fail_${d.toISOString().slice(0, 10)}` };
}

/** True when this IP (or everyone, today) has used up its failed tries. */
export async function loginBlocked(store: Counters, ip: string, now = Date.now()): Promise<boolean> {
  const { ipKey, dayKey } = limitKeys(ip, now);
  const [a, b] = await Promise.all([store.getCounter(ipKey), store.getCounter(dayKey)]);
  return a >= LOGIN_LIMITS.perIpWindow || b >= LOGIN_LIMITS.perDay;
}

export async function recordFailure(store: Counters, ip: string, now = Date.now()): Promise<void> {
  const { ipKey, dayKey } = limitKeys(ip, now);
  await Promise.all([store.increment(ipKey, 1), store.increment(dayKey, 1)]);
}

/** POST /api/login, without Next: the status, body and cookie to send. */
export async function handleLogin(
  body: any, ip: string, store: Counters, env: Env = process.env, now = Date.now(),
): Promise<{ status: number; body: any; cookie?: string }> {
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return { status: 200, body: { ok: true, next: safeNext(body?.next) } };
  if (cfg.mode === 'closed') return { status: 503, body: { message: "Sign-in isn't set up yet." } };
  if (await loginBlocked(store, ip, now)) return { status: 429, body: { message: 'Too many tries. Try again in 15 minutes.' } };
  const ok = await verifyLogin(cfg.logins, body?.username, body?.password);
  if (!ok) {
    await recordFailure(store, ip, now);
    return { status: 401, body: { message: "That didn't match." } };
  }
  return { status: 200, body: { ok: true, next: safeNext(body?.next) }, cookie: sessionCookie(signSession(normalizeUser(body.username), cfg.key, now)) };
}
