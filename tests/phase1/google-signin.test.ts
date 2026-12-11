// B1 (#127): Google sign-in with invite codes (lib/google-signin.ts, lib/invites.ts, lib/auth.ts, /login).
// Token checks with a key pair made here and a fake key endpoint; the handler with a stubbed verifier. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { hashPassword, signSession, decide, handleLogin, authConfig, parseLogins, googleClientId, SESSION_COOKIE } from '../../lib/auth.ts';
import { handleGoogleLogin, verifyGoogleIdToken, resetGoogleKeys, GOOGLE_TEXT, type VerifyToken } from '../../lib/google-signin.ts';
import { MemoryInvites, FirestoreInvites, normalizeCode, showCode, CODE_ALPHABET } from '../../lib/invites.ts';
import { roleOf, capTake } from '../../lib/user-caps.ts';
import { chatUser } from '../../lib/chat-thread.ts';
import { MemoryStore } from '../../lib/store/memory.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KEY = 'k'.repeat(48);
const CLIENT = '123456789012-abcdefghijklmnop.apps.googleusercontent.com';
const NOW = Date.parse('2026-12-11T12:00:00Z');
const PW = 'correct horse battery';
const SUB = '109876543210987654321';
const UID = `g.${SUB}`;

async function env(google = true): Promise<Record<string, string>> {
  return {
    ITINERA_LOGINS: `kamal:${await hashPassword(PW, 1024)}\nann:${await hashPassword(PW, 1024)}\n`,
    ITINERA_SESSION_KEY: KEY,
    ITINERA_OWNERS: 'kamal',
    ...(google ? { ITINERA_GOOGLE_SIGNIN: 'on', ITINERA_GOOGLE_CLIENT_ID: CLIENT } : {}),
  };
}
const stub = (claims: Partial<{ sub: string; email: string; email_verified: boolean }> | null): VerifyToken =>
  async (t, id) => (t === 'tok' && id === CLIENT && claims ? { sub: SUB, email: 'ann@example.com', email_verified: true, ...claims } : null);
const cookieOf = (r: { cookie?: string }) => (r.cookie || '').split(';')[0];

test('flag: off without ITINERA_GOOGLE_SIGNIN=on and a real-looking client id; off → the route is 404 and the page has no Google button', async () => {
  assert.equal(googleClientId({}), null);
  assert.equal(googleClientId({ ITINERA_GOOGLE_SIGNIN: 'on' }), null);
  assert.equal(googleClientId({ ITINERA_GOOGLE_CLIENT_ID: CLIENT }), null);
  assert.equal(googleClientId({ ITINERA_GOOGLE_SIGNIN: 'on', ITINERA_GOOGLE_CLIENT_ID: CLIENT }), CLIENT);
  const e = await env(false);
  const cfg = authConfig(e);
  assert.equal(cfg.mode === 'on' && cfg.google, null);
  const r = await handleGoogleLogin({ credential: 'tok', code: 'ABCD-EFGH' }, '1.2.3.4', new MemoryStore(), new MemoryInvites(), stub({}), e, NOW);
  assert.equal(r.status, 404);
  // A Google-shaped session means nothing with the flag off (`/` would show it the signed-out front door, roadmap 8).
  assert.equal(decide('/data', '', `${SESSION_COOKIE}=${signSession(UID, KEY, NOW)}`, e, NOW).action, 'redirect');
  // The page passes the client id only from the config; the form renders the password form alone without it.
  const page = fs.readFileSync(path.join(ROOT, 'app/login/page.tsx'), 'utf8');
  assert.match(page, /cfg\.mode === 'on' \? cfg\.google : null/);
  const form = fs.readFileSync(path.join(ROOT, 'app/login/login-form.tsx'), 'utf8');
  assert.match(form, /if \(!google\) return passwordForm;/);
});

test('invite codes: 8 characters without look-alikes, typed in any case with a dash or spaces', async () => {
  const inv = new MemoryInvites();
  const made = await inv.createCodes(5, 'beta-1', NOW);
  assert.equal(made.length, 5);
  assert.equal(new Set(made.map((c) => c.code)).size, 5);
  for (const c of made) { assert.match(c.code, new RegExp(`^[${CODE_ALPHABET}]{8}$`)); assert.equal(c.label, 'beta-1'); }
  assert.equal(normalizeCode(showCode(made[0].code).toLowerCase()), made[0].code);
  assert.equal(normalizeCode(' abcd efgh '), 'ABCDEFGH');
  assert.equal(normalizeCode('ABCD-EFG0'), '', 'a 0 is never in a code');
  assert.equal(normalizeCode(''), '');
  await assert.rejects(inv.createCodes(1, 'bad/label'), /label/);
});

test('a valid code admits a new Google account as a member; it returns later without a code', async () => {
  const e = await env();
  const store = new MemoryStore();
  const inv = new MemoryInvites();
  const [c] = await inv.createCodes(1, 'beta-1', NOW);
  const first = await handleGoogleLogin({ credential: 'tok' }, '1.2.3.4', store, inv, stub({}), e, NOW);
  assert.equal(first.status, 403);
  assert.equal(first.body.need_code, true);
  assert.equal(first.body.message, GOOGLE_TEXT.needCode);
  assert.equal(first.cookie, undefined);

  const r = await handleGoogleLogin({ credential: 'tok', code: showCode(c.code).toLowerCase(), next: '/#/trips' }, '1.2.3.4', store, inv, stub({}), e, NOW);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, next: '/#/trips' });
  assert.match(r.cookie!, /HttpOnly; Secure; SameSite=Lax/);
  const acc = await inv.getAccount(UID);
  assert.equal(acc?.role, 'member');
  assert.equal(acc?.code, c.code);
  assert.equal((await inv.listCodes('beta-1'))[0].used_by, UID);

  // The session works everywhere a password session does, keyed by the stable Google id.
  const ck = cookieOf(r);
  assert.deepEqual(decide('/', '', ck, e, NOW), { action: 'next', user: UID });
  assert.equal(decide('/api/trips', '', ck, e, NOW).action, 'next');
  assert.equal(chatUser(ck, e, NOW), UID);

  // Back later: no code needed.
  const again = await handleGoogleLogin({ credential: 'tok' }, '1.2.3.4', store, inv, stub({}), e, NOW + 86_400_000);
  assert.equal(again.status, 200);
});

test('used, revoked, missing and malformed codes are refused; a code lets in only one account', async () => {
  const e = await env();
  const store = new MemoryStore();
  const inv = new MemoryInvites();
  const [a, b] = await inv.createCodes(2, 'beta-1', NOW);
  assert.equal((await handleGoogleLogin({ credential: 'tok', code: a.code }, '1.1.1.1', store, inv, stub({}), e, NOW)).status, 200);

  const other = stub({ sub: '200000000000000000001', email: 'bob@example.com' });
  const used = await handleGoogleLogin({ credential: 'tok', code: a.code }, '1.1.1.2', store, inv, other, e, NOW);
  assert.equal(used.status, 403);
  assert.equal(used.body.message, GOOGLE_TEXT.used);
  assert.equal(used.body.need_code, true);
  assert.equal(used.cookie, undefined);

  assert.deepEqual(await inv.revoke({ code: b.code }, NOW), [b.code]);
  const revoked = await handleGoogleLogin({ credential: 'tok', code: b.code }, '1.1.1.3', store, inv, other, e, NOW);
  assert.equal(revoked.body.message, GOOGLE_TEXT.revoked);

  const missing = await handleGoogleLogin({ credential: 'tok', code: 'ZZZZ-ZZZZ' }, '1.1.1.4', store, inv, other, e, NOW);
  assert.equal(missing.body.message, GOOGLE_TEXT.invalid);
  const junk = await handleGoogleLogin({ credential: 'tok', code: 'hello' }, '1.1.1.5', store, inv, other, e, NOW);
  assert.equal(junk.body.message, GOOGLE_TEXT.invalid);
  assert.equal(await inv.getAccount('g.200000000000000000001'), null);

  // A used code can't be revoked (the account is in); revoking by label takes only the unused ones.
  const [c, d] = await inv.createCodes(2, 'beta-2', NOW);
  await inv.admit('g.300', 'c@example.com', c.code, NOW);
  assert.deepEqual((await inv.revoke({ label: 'beta-2' }, NOW)).sort(), [d.code]);
});

test('a bad token, an unverified email or a disabled account gets no session; failed tries hit the same rate limit', async () => {
  const e = await env();
  const store = new MemoryStore();
  const inv = new MemoryInvites();
  const [c] = await inv.createCodes(1, 'beta-1', NOW);
  const bad = await handleGoogleLogin({ credential: 'forged', code: c.code }, '9.9.9.9', store, inv, stub({}), e, NOW);
  assert.equal(bad.status, 401);
  assert.equal(bad.body.message, GOOGLE_TEXT.failed);
  const unverified = await handleGoogleLogin({ credential: 'tok', code: c.code }, '9.9.9.9', store, inv, stub({ email_verified: false }), e, NOW);
  assert.equal(unverified.status, 403);
  assert.equal((await inv.listCodes())[0].used_by, undefined, 'the code is still unused');

  inv.accounts.set(UID, { uid: UID, email: 'x', code: 'X', label: 'x', role: 'member', admitted_at: '', disabled: true });
  assert.equal((await handleGoogleLogin({ credential: 'tok' }, '9.9.9.8', store, inv, stub({}), e, NOW)).body.message, GOOGLE_TEXT.disabled);

  for (let i = 0; i < 10; i++) await handleGoogleLogin({ credential: 'forged' }, '8.8.8.8', store, inv, stub({}), e, NOW);
  assert.equal((await handleGoogleLogin({ credential: 'tok', code: c.code }, '8.8.8.8', store, inv, stub({}), e, NOW)).status, 429);
});

test('member caps apply to a Google account; ITINERA_OWNERS can name one as an owner', async () => {
  const e = await env();
  assert.equal(roleOf(UID, e), 'member');
  assert.equal(roleOf(UID, { ...e, ITINERA_OWNERS: `kamal,${UID}` }), 'owner');
  assert.equal(roleOf(UID, await env(false)), null, 'flag off: not a user');
  const store = new MemoryStore();
  for (let i = 0; i < 3; i++) assert.equal((await capTake(store, UID, 'searches', NOW, e)).ok, true);
  const over = await capTake(store, UID, 'searches', NOW, e);
  assert.equal(over.ok, false);
  assert.equal(over.role, 'member');
  assert.ok(store.counters.has(`member_searches_${UID}_2026-12-11`));
});

test('password logins are unchanged with Google on; a password line can never take a Google id', async () => {
  const e = await env();
  const store = new MemoryStore();
  const ok = await handleLogin({ username: 'Kamal', password: PW, next: '/' }, '1.2.3.4', store, e, NOW);
  assert.equal(ok.status, 200);
  assert.deepEqual(decide('/', '', cookieOf(ok), e, NOW), { action: 'next', user: 'kamal' });
  assert.equal((await handleLogin({ username: 'kamal', password: 'nope' }, '1.2.3.4', store, e, NOW)).status, 401);
  assert.equal(roleOf('kamal', e), 'owner');
  assert.equal(roleOf('ann', e), 'member');
  // The public paths: the Google route is reachable signed out (it checks its own way in).
  assert.equal(decide('/api/login/google', '', null, e, NOW).action, 'next');
  assert.equal(decide('/api/trips', '', null, e, NOW).action, 'deny');
  // A line named like a Google id is dropped.
  const lines = parseLogins(`${UID}:${await hashPassword(PW, 1024)}\nann:${await hashPassword(PW, 1024)}`);
  assert.deepEqual([...lines.keys()], ['ann']);
});

test('verifyGoogleIdToken: RS256 with Google keys; checks issuer, audience, expiry; caches the keys', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk: any = publicKey.export({ format: 'jwk' });
  let fetches = 0;
  const fakeFetch = (async () => { fetches++; return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] }), { headers: { 'cache-control': 'public, max-age=20000' } }); }) as any;
  const b64 = (o: any) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const sign = (claims: any, kid = 'k1', key = privateKey) => {
    const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
    const body = b64(claims);
    const s = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key).toString('base64url');
    return `${head}.${body}.${s}`;
  };
  const sec = NOW / 1000;
  const good = { iss: 'https://accounts.google.com', aud: CLIENT, sub: SUB, email: 'ann@example.com', email_verified: true, iat: sec - 10, exp: sec + 3000 };
  resetGoogleKeys();
  assert.deepEqual(await verifyGoogleIdToken(sign(good), CLIENT, fakeFetch, NOW), { sub: SUB, email: 'ann@example.com', email_verified: true });
  assert.equal(await verifyGoogleIdToken(sign({ ...good, aud: 'other' }), CLIENT, fakeFetch, NOW), null);
  assert.equal(await verifyGoogleIdToken(sign({ ...good, iss: 'evil.example' }), CLIENT, fakeFetch, NOW), null);
  assert.equal(await verifyGoogleIdToken(sign({ ...good, exp: sec - 3600 }), CLIENT, fakeFetch, NOW), null);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.equal(await verifyGoogleIdToken(sign(good, 'k1', other), CLIENT, fakeFetch, NOW), null, 'signed by someone else');
  const t = sign(good);
  assert.equal(await verifyGoogleIdToken(t.slice(0, -4) + 'AAAA', CLIENT, fakeFetch, NOW), null, 'tampered signature');
  assert.equal(await verifyGoogleIdToken('not.a.jwt', CLIENT, fakeFetch, NOW), null);
  assert.equal(fetches, 1, 'keys fetched once and cached');
  assert.equal(await verifyGoogleIdToken(sign(good, 'unknown'), CLIENT, fakeFetch, NOW + 120_000), null);
  assert.equal(fetches, 2, 'an unknown key id refreshes once');
  resetGoogleKeys();
});

test('Firestore invites: one transaction admits; a used code refuses a second account', async () => {
  // A small fake of the Firestore slice the store uses.
  const docs = new Map<string, any>();
  const ref = (p: string) => ({
    p,
    get: async () => ({ exists: docs.has(p), data: () => structuredClone(docs.get(p)) }),
    create: async (v: any) => { if (docs.has(p)) throw Object.assign(new Error('exists'), { code: 6 }); docs.set(p, structuredClone(v)); },
  });
  const db: any = {
    doc: ref,
    collection: (c: string) => ({ get: async () => ({ docs: [...docs].filter(([k]) => k.startsWith(c + '/')).map(([, v]) => ({ data: () => v })) }), where() { return this; } }),
    runTransaction: async (fn: any) => fn({
      get: (r: any) => r.get(),
      set: (r: any, v: any, o?: any) => { docs.set(r.p, o?.merge ? { ...(docs.get(r.p) || {}), ...v } : structuredClone(v)); },
    }),
  };
  const inv = new FirestoreInvites(db);
  const [c] = await inv.createCodes(1, 'beta-1', NOW);
  assert.ok(docs.has(`invites/${c.code}`));
  const r = await inv.admit(UID, 'ann@example.com', showCode(c.code), NOW);
  assert.equal(r.ok, true);
  assert.equal(docs.get(`accounts/${UID}`).role, 'member');
  assert.equal(docs.get(`invites/${c.code}`).used_by, UID);
  assert.deepEqual(await inv.admit('g.2', 'b@example.com', c.code, NOW), { ok: false, reason: 'used' });
  assert.equal((await inv.admit(UID, '', '', NOW)).ok, true, 'an admitted account needs no code');
  assert.deepEqual(await inv.admit('g.3', '', 'ZZZZZZZZ', NOW), { ok: false, reason: 'invalid' });
});
