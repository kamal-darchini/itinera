// Decision #90: password sign-in (lib/auth.ts, proxy.ts, /api/login, scripts/add-login.mjs).
// Hashing and verify, the signed session cookie, the proxy's allow/deny rule, the rate limit
// and failing closed. No network, no real password: test values made here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  hashPassword, parseHash, parseLogins, verifyLogin, signSession, verifySession, sessionCookie, readCookie,
  authConfig, decide, isPublicPath, safeNext, clientIp, handleLogin, LOGIN_LIMITS, SESSION_COOKIE, SCRYPT_N,
} from '../../lib/auth.ts';
import { MemoryStore } from '../../lib/store/memory.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KEY = 'k'.repeat(48);
const N = 1024; // fast in tests; real lines use SCRYPT_N
const PW = 'correct horse battery';
const NOW = Date.parse('2026-11-21T12:00:00Z');

async function envWith(users: Record<string, string> = { kamal: PW }) {
  const lines: string[] = [];
  for (const [u, p] of Object.entries(users)) lines.push(`${u}:${await hashPassword(p, N)}`);
  return { ITINERA_LOGINS: `# family\n${lines.join('\n')}\n`, ITINERA_SESSION_KEY: KEY } as Record<string, string>;
}
const cookieFor = (user: string, key = KEY, now = NOW) => `${SESSION_COOKIE}=${signSession(user, key, now)}`;

test('hash: scrypt$N$salt$hash, a fresh salt each time; verify accepts only the right name and password', async () => {
  const a = await hashPassword(PW, N);
  const b = await hashPassword(PW, N);
  assert.match(a, /^scrypt\$1024\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]{44}$/);
  assert.notEqual(a, b);
  assert.ok(parseHash(a));
  assert.equal(parseHash('scrypt$1000$abc$def'), null, 'N must be a power of two');
  assert.equal(parseHash(`scrypt$${1 << 24}$AAAAAAAAAAA=$${'A'.repeat(43)}=`), null, 'N is capped');
  const logins = parseLogins(`kamal:${a}\nmom:${b}\nbroken line\n:${a}\nBad User:${a}`);
  assert.deepEqual([...logins.keys()], ['kamal', 'mom']);
  assert.equal(await verifyLogin(logins, 'kamal', PW), true);
  assert.equal(await verifyLogin(logins, ' Kamal ', PW), true, 'names are trimmed and lowercased');
  assert.equal(await verifyLogin(logins, 'kamal', PW + ' '), false);
  assert.equal(await verifyLogin(logins, 'kamal', ''), false);
  assert.equal(await verifyLogin(logins, 'nobody', PW), false);
  assert.equal(await verifyLogin(logins, undefined, undefined), false);
  assert.equal(SCRYPT_N, 32768);
});

test('session: signed with HMAC; expiry, tampering, another key and junk are refused', () => {
  const t = signSession('kamal', KEY, NOW);
  assert.deepEqual(verifySession(t, KEY, NOW + 1000)?.u, 'kamal');
  assert.equal(verifySession(t, KEY, NOW + 30 * 86400000 + 1), null, 'expires after 30 days');
  assert.ok(verifySession(t, KEY, NOW + 29 * 86400000));
  assert.equal(verifySession(t, 'x'.repeat(48), NOW), null, 'another key');
  const [p, m] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'admin', exp: NOW + 1e12 })).toString('base64url');
  assert.equal(verifySession(`${forged}.${m}`, KEY, NOW), null, 'payload swapped');
  assert.equal(verifySession(`${p}.${m.slice(0, -2)}AA`, KEY, NOW), null, 'mac changed');
  for (const junk of ['', '.', 'abc', `${p}.${m}.x`, 'a'.repeat(600)]) assert.equal(verifySession(junk, KEY, NOW), null);
  const c = sessionCookie(t);
  assert.match(c, /^itinera_session=[^;]+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
  assert.match(sessionCookie(''), /Max-Age=0/);
  assert.equal(readCookie(`a=1; ${SESSION_COOKIE}=${t}; b=2`), t);
});

test('proxy rule: public paths open; pages redirect to /login?next=…; APIs get 401; a valid session passes', async () => {
  const env = await envWith();
  for (const p of ['/login', '/api/login', '/api/logout', '/api/health', '/_next/static/x.js', '/favicon.ico', '/icon.svg']) {
    assert.equal(decide(p, '', null, env, NOW).action, 'next', p);
  }
  assert.equal(isPublicPath('/api/trips'), false);
  // Roadmap 8: signed out, `/` is the front door (app/page.tsx shows the landing); tests/front-door.test.js.
  assert.deepEqual(decide('/', '', null, env, NOW), { action: 'next' });
  assert.deepEqual(decide('/x', '?a=1', null, env, NOW), { action: 'redirect', location: '/login?next=%2Fx%3Fa%3D1' });
  for (const p of ['/api/trips', '/api/search', '/api/runs/abc/trip', '/api/cabin']) {
    assert.deepEqual(decide(p, '', null, env, NOW), { action: 'deny', status: 401, api: true }, p);
  }
  const ok = cookieFor('kamal');
  assert.deepEqual(decide('/', '', ok, env, NOW), { action: 'next', user: 'kamal' });
  assert.equal(decide('/api/trips', '', ok, env, NOW).action, 'next');
  assert.deepEqual(decide('/login', '?next=%2F%23%2Ftrips', ok, env, NOW), { action: 'redirect', location: '/#/trips' }, 'signed in: /login goes on');
  assert.equal(decide('/api/trips', '', cookieFor('kamal', KEY, NOW - 31 * 86400000), env, NOW).action, 'deny', 'expired');
  assert.equal(decide('/api/trips', '', cookieFor('kamal', 'z'.repeat(40)), env, NOW).action, 'deny', 'wrong key');
  // A person whose line was removed is out at the next request, even with a valid cookie.
  assert.equal(decide('/api/trips', '', cookieFor('mom'), env, NOW).action, 'deny');
});

test('fail closed: no logins or no (or a short) session key → 503 for everything but health; ITINERA_AUTH=off only off Cloud Run', async () => {
  const env = await envWith();
  for (const e of [{}, { ITINERA_SESSION_KEY: KEY }, { ITINERA_LOGINS: env.ITINERA_LOGINS }, { ...env, ITINERA_SESSION_KEY: 'short' }, { ITINERA_LOGINS: '\n# none\n', ITINERA_SESSION_KEY: KEY }]) {
    assert.equal(authConfig(e).mode, 'closed');
    assert.deepEqual(decide('/', '', null, e, NOW), { action: 'deny', status: 503, api: false });
    assert.deepEqual(decide('/login', '', null, e, NOW), { action: 'deny', status: 503, api: false });
    assert.deepEqual(decide('/api/trips', '', cookieFor('kamal'), e, NOW), { action: 'deny', status: 503, api: true });
    assert.equal(decide('/api/health', '', null, e, NOW).action, 'next');
  }
  assert.equal(authConfig({ ITINERA_AUTH: 'off' }).mode, 'off');
  assert.equal(decide('/api/trips', '', null, { ITINERA_AUTH: 'off' }, NOW).action, 'next');
  assert.equal(authConfig({ ITINERA_AUTH: 'off', K_SERVICE: 'itinera' }).mode, 'closed', 'never off on Cloud Run');
  assert.equal(authConfig({ ITINERA_AUTH: 'yes' }).mode, 'closed');
});

test('next: only same-site paths; never another host, /login or an API', () => {
  assert.equal(safeNext('/#/trip/abc'), '/#/trip/abc');
  for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '/login?next=/', '/api/trips', '/a\nb', 42, null]) assert.equal(safeNext(bad), '/', String(bad));
});

test('POST /api/login: right password sets the cookie; wrong one says "That didn\'t match." and never which field', async () => {
  const env = await envWith();
  const store = new MemoryStore();
  const ok = await handleLogin({ username: 'Kamal', password: PW, next: '/#/trips' }, '1.2.3.4', store, env, NOW);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { ok: true, next: '/#/trips' });
  const token = readCookie(ok.cookie!.split(';')[0]);
  assert.equal(verifySession(token, KEY, NOW)?.u, 'kamal');
  const wrongPw = await handleLogin({ username: 'kamal', password: 'nope' }, '1.2.3.4', store, env, NOW);
  const wrongUser = await handleLogin({ username: 'nobody', password: PW }, '1.2.3.4', store, env, NOW);
  assert.deepEqual([wrongPw.status, wrongPw.body, wrongPw.cookie], [401, { message: "That didn't match." }, undefined]);
  assert.deepEqual(wrongUser.body, wrongPw.body);
  assert.equal((await handleLogin({ next: '//evil.com', username: 'kamal', password: PW }, '1.2.3.4', store, env, NOW)).body.next, '/');
  assert.equal((await handleLogin({ username: 'kamal', password: PW }, '1.2.3.4', store, {}, NOW)).status, 503, 'fail closed');
});

test('rate limit: 10 failed tries per IP per 15 minutes, 50 a day in all (counted in the store)', async () => {
  const env = await envWith();
  const store = new MemoryStore();
  for (let i = 0; i < LOGIN_LIMITS.perIpWindow; i++) assert.equal((await handleLogin({ username: 'kamal', password: 'x' }, '9.9.9.9', store, env, NOW)).status, 401);
  const blocked = await handleLogin({ username: 'kamal', password: PW }, '9.9.9.9', store, env, NOW);
  assert.equal(blocked.status, 429, 'even the right password waits');
  assert.equal(blocked.cookie, undefined);
  assert.equal((await handleLogin({ username: 'kamal', password: PW }, '8.8.8.8', store, env, NOW)).status, 200, 'another IP is not blocked');
  assert.equal((await handleLogin({ username: 'kamal', password: PW }, '9.9.9.9', store, env, NOW + 15 * 60000)).status, 200, 'next window');
  // The daily cap across IPs.
  const day = new MemoryStore();
  for (let i = 0; i < LOGIN_LIMITS.perDay; i++) await handleLogin({ username: 'kamal', password: 'x' }, `10.0.0.${i}`, day, env, NOW);
  assert.equal((await handleLogin({ username: 'kamal', password: PW }, '10.0.1.1', day, env, NOW)).status, 429);
  assert.equal((await handleLogin({ username: 'kamal', password: PW }, '10.0.1.1', day, env, NOW + 86400000)).status, 200, 'next day');
  assert.ok([...day.counters.keys()].every((k) => /^login_fail_/.test(k)));
});

test('client IP: the last X-Forwarded-For entry (Cloud Run appends it), made safe for a counter key', () => {
  assert.equal(clientIp('6.6.6.6, 203.0.113.9'), '203.0.113.9');
  assert.equal(clientIp('2001:db8::1'), '2001_db8__1');
  assert.equal(clientIp('../../x'), 'unknown');
  assert.equal(clientIp(null), 'unknown');
});

test('proxy.ts uses the rule and skips only static files; routes and page exist; tsconfig checks proxy.ts', () => {
  const proxy = fs.readFileSync(path.join(ROOT, 'proxy.ts'), 'utf8');
  assert.match(proxy, /export function proxy\(/);
  assert.match(proxy, /decide\(pathname, search, req\.headers\.get\('cookie'\)\)/);
  assert.match(proxy, /matcher: \['\/\(\(\?!_next\/static\|_next\/image\|favicon\\\\\.ico\|icon\\\\\.svg\)\.\*\)'\]/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'middleware.ts')), 'Next 16 uses proxy.ts; both at once fail the build');
  for (const f of ['app/api/login/route.ts', 'app/api/logout/route.ts', 'app/login/page.tsx', 'app/login/login-form.tsx']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.match(fs.readFileSync(path.join(ROOT, 'tsconfig.json'), 'utf8'), /"proxy\.ts"/);
});

test('add-login.mjs: prints only the username:scrypt line (piped input), appends to existing lines and replaces the same name', async () => {
  const script = path.join(ROOT, 'scripts/add-login.mjs');
  const run = (input: string, args: string[] = []) => spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' });
  const r = run(`Mom\n${PW}\n${PW}\n`);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^mom:scrypt\$32768\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!r.stdout.includes(PW) && !r.stderr.includes(PW), 'the password is never printed');
  assert.equal(await verifyLogin(parseLogins(r.stdout), 'mom', PW), true);
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'itinera-login-'));
  const file = path.join(dir, 'lines.txt');
  fs.writeFileSync(file, `kamal:${await hashPassword(PW, N)}\nmom:${await hashPassword('old password 1', N)}\n`);
  const r2 = run(`mom\n${PW}\n${PW}\n`, [file]);
  const users = r2.stdout.trim().split('\n').map((l) => l.split(':')[0]);
  assert.deepEqual(users, ['kamal', 'mom']);
  assert.equal(await verifyLogin(parseLogins(r2.stdout), 'mom', PW), true, 'mom\'s line replaced');
  const bad = run(`dad\n${PW}\nsomething else 1\n`);
  assert.notEqual(bad.status, 0);
  assert.equal(bad.stdout, '', 'nothing printed when the two passwords differ');
  assert.equal(run(`dad\nshort\nshort\n`).stdout, '');
  fs.rmSync(dir, { recursive: true });
});
