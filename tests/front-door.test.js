// Roadmap 8 (#127): the signed-out front door. `/` is the landing page for a visitor and the app for a signed-in
// person; /sample opens the two stored samples with no network call at all; /api/waitlist stores, rate-limits and
// drops the honeypot; and no route that can search or call the AI opens without a session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, isVisitor, hashPassword, signSession, SESSION_COOKIE, FRONT_DOOR_PATHS } from '../lib/auth.ts';
import { MemoryStore } from '../lib/store/memory.ts';
import { MemoryWaitlist, handleWaitlist, WAITLIST_LIMITS, WAITLIST_COPY, waitlistId } from '../lib/waitlist.ts';
import { visitorSamples } from '../lib/visitor.ts';
import { sampleHome, SAMPLE_IDS, SAMPLE_TRIP } from '../lib/samples.ts';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset, askSendWords } from '../src/ui/chat.js';
import { visitorBackend, VISITOR_COPY } from '../src/ui/backend-visitor.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const KEY = 'k'.repeat(48);
const NOW = Date.parse('2026-12-11T12:00:00Z');
const env = async () => ({ ITINERA_LOGINS: `kamal:${await hashPassword('pw-pw-pw-pw', 1024)}`, ITINERA_SESSION_KEY: KEY });
const signedIn = () => `${SESSION_COOKIE}=${signSession('kamal', KEY, NOW)}`;

test('front door: signed-out / is the landing, signed-in / is the app as before', async () => {
  const e = await env();
  assert.deepEqual(decide('/', '', null, e, NOW), { action: 'next' });
  assert.deepEqual(decide('/', '', signedIn(), e, NOW), { action: 'next', user: 'kamal' });
  assert.equal(isVisitor(null, '', e, NOW), true);
  assert.equal(isVisitor(`${SESSION_COOKIE}=forged.value`, '', e, NOW), true);
  assert.equal(isVisitor(signedIn(), '', e, NOW), false);
  // Local keyless dev: the app, unless the address asks for the landing.
  assert.equal(isVisitor(null, '', { ITINERA_AUTH: 'off' }, NOW), false);
  assert.equal(isVisitor(null, '?visitor=1', { ITINERA_AUTH: 'off' }, NOW), true);
  // Sign-in not set up: still closed (fail closed).
  assert.deepEqual(decide('/', '', null, {}, NOW), { action: 'deny', status: 503, api: false });
  // The page: a visitor gets <Landing/> before the store or anything else is touched.
  const page = read('app/page.tsx');
  assert.ok(page.indexOf('return <Landing') > 0 && page.indexOf('return <Landing') < page.indexOf('await serverDeps()'));
  const landing = read('app/landing.tsx');
  for (const want of ['Request an invite', 'Sign in', '/privacy', '/terms', `/sample#/trip/`, '/sample#/ideas', 'id="invite"']) assert.ok(landing.includes(want), want);
  assert.doesNotMatch(landing, /serverDeps|fetch\(|getStore/);
});

test('front door: only the landing, /sample and /api/waitlist open; nothing that searches or calls the AI', async () => {
  const e = await env();
  assert.deepEqual([...FRONT_DOOR_PATHS].sort(), ['/', '/api/waitlist', '/sample']);
  for (const p of ['/sample', '/api/waitlist']) assert.deepEqual(decide(p, '', null, e, NOW), { action: 'next' }, p);
  // Every API route in the app, signed out: only sign-in, health and the waitlist answer; the rest get 401.
  const open = new Set(['/api/login', '/api/login/google', '/api/logout', '/api/health', '/api/waitlist']);
  const routes = [];
  const walk = (dir) => { for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { if (f.isDirectory()) walk(`${dir}/${f.name}`); else if (f.name === 'route.ts') routes.push(dir.slice(3)); } };
  walk('app/api');
  assert.ok(routes.length >= 20, 'found the API routes');
  for (const r of routes) {
    const p = r.replace(/\[[^\]]+\]/g, SAMPLE_TRIP);
    const d = decide(p, '', null, e, NOW);
    if (open.has(r)) assert.equal(d.action, 'next', r);
    else assert.deepEqual(d, { action: 'deny', status: 401, api: true }, `${r} must need a session`);
  }
  // The paid ones by name, so a rename can't slip past.
  for (const p of ['/api/trips', '/api/search', '/api/ask', '/api/cabin', '/api/split', `/api/runs/${SAMPLE_TRIP}/layout`, `/api/runs/${SAMPLE_TRIP}/trip`, `/api/hotel/${SAMPLE_TRIP}/x`, `/api/guide/${SAMPLE_TRIP}/lisbon`, '/api/home-picks', '/api/entry/PT']) {
    assert.deepEqual(decide(p, '', null, e, NOW), { action: 'deny', status: 401, api: true }, p);
  }
  // Pages other than the front door still go to sign in.
  for (const p of ['/data', '/samples', '/sample/x', '/welcome']) assert.equal(decide(p, '', null, e, NOW).action, 'redirect', p);
  // The open server code imports nothing that searches or asks the AI.
  for (const f of ['app/api/waitlist/route.ts', 'lib/waitlist.ts', 'app/sample/page.tsx', 'lib/visitor.ts', 'app/landing.tsx']) {
    assert.doesNotMatch(read(f), /orchestrator|providers\/|\/ask\/|intake|anthropic|trip-search|discover|cabin\.ts|fetch\(/i, f);
  }
});

const PAGE = '<header class="site"><a class="mark" href="/" aria-label="Itinera, front page">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/how">How we pick</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}

test('front door: both samples open signed out with 0 network calls; the chat is off', async () => {
  const samples = JSON.parse(JSON.stringify(await visitorSamples(places))); // as the page carries them
  assert.deepEqual(Object.keys(samples.runs).sort(), [...SAMPLE_IDS].sort());
  const DATA = { config, places, airports, demo: { guest: true, visitor: true, ...sampleHome() } };
  assert.doesNotMatch(read('src/ui/backend-visitor.js'), /fetch|XMLHttpRequest|sendBeacon|\/api\//);
  const calls = [];
  const was = globalThis.fetch;
  globalThis.fetch = async (u) => { calls.push(String(u)); throw new Error('no network for a visitor'); };
  try {
    for (const id of SAMPLE_IDS) {
      const dom = installFakeDom(PAGE);
      askReset();
      localStorage.setItem('itinera.theme', 'classic');
      try {
        const { S } = onePageTestStart({ data: DATA, backend: visitorBackend(samples), onePage: true }, `#/trip/${id}`);
        await until(() => S.result && document.querySelector('#mixWrap'), `sample ${id}`);
        await tick(20);
        const text = document.getElementById('app').textContent;
        assert.match(text, /Lisbon/);
        assert.match(text, /Porto/);
        assert.doesNotMatch(text, /undefined|NaN|\[object Object\]/);
        // The chat: one fixed line, nothing sent.
        askSendWords('Is there a cheaper hotel in Porto?');
        await until(() => document.body.textContent.includes(VISITOR_COPY.chat.slice(0, 40)), 'the chat-off line');
      } finally { dom.restore(); }
    }
    const dom = installFakeDom(PAGE);
    askReset();
    try {
      onePageTestStart({ data: DATA, backend: visitorBackend(samples), onePage: true }, '#/ideas');
      const names = DATA.demo.ideas.cards.map((c) => c.name);
      await until(() => names.every((n) => document.getElementById('app').textContent.includes(n)), 'the sample ideas');
    } finally { dom.restore(); }
  } finally { globalThis.fetch = was; }
  assert.deepEqual(calls, [], 'a visitor page makes no network call');
  // Searching or reading a trip is refused at once.
  const b = visitorBackend(samples);
  assert.equal(b.canSearch({}).ok, false);
  assert.equal((await b.search({})).blocked, true);
  await assert.rejects(() => b.read('Paris in May'));
});

test('waitlist: stores one entry per address, drops the honeypot, rejects a bad email, rate-limits per IP', async () => {
  const store = new MemoryStore();
  const list = new MemoryWaitlist();
  let r = await handleWaitlist({ email: '  Ana@Example.com ', where: 'Japan in spring\nwith kids' }, '1.2.3.4', store, list, NOW);
  assert.equal(r.status, 200);
  assert.equal(r.body.message, WAITLIST_COPY.done);
  assert.deepEqual(await list.list(), [{ email: 'ana@example.com', where: 'Japan in spring with kids', at: new Date(NOW).toISOString() }]);
  // Same address again: the same answer, still one entry.
  r = await handleWaitlist({ email: 'ana@example.com' }, '1.2.3.5', store, list, NOW);
  assert.equal(r.status, 200);
  assert.equal((await list.list()).length, 1);
  // Honeypot: answered like a success, nothing kept.
  r = await handleWaitlist({ email: 'bot@spam.example', company: 'ACME' }, '1.2.3.6', store, list, NOW);
  assert.equal(r.status, 200);
  assert.equal(list.entries.has(waitlistId('bot@spam.example')), false);
  // Bad emails.
  for (const [i, bad] of ['', 'nope', 'a@b', 'a b@c.com', 'x'.repeat(300) + '@a.com', 42, null].entries()) {
    assert.equal((await handleWaitlist({ email: bad }, `1.2.4.${i}`, store, list, NOW + 3_600_000)).status, 400, String(bad));
  }
  // Rate limit: WAITLIST_LIMITS.perIpWindow per 15 minutes per IP; another IP still gets in; the next window is open.
  const ip = '9.9.9.9';
  for (let i = 0; i < WAITLIST_LIMITS.perIpWindow; i++) assert.equal((await handleWaitlist({ email: `p${i}@example.com` }, ip, store, list, NOW)).status, 200);
  r = await handleWaitlist({ email: 'late@example.com' }, ip, store, list, NOW);
  assert.equal(r.status, 429);
  assert.equal(list.entries.has(waitlistId('late@example.com')), false);
  assert.equal((await handleWaitlist({ email: 'other@example.com' }, '8.8.8.8', store, list, NOW)).status, 200);
  assert.equal((await handleWaitlist({ email: 'late@example.com' }, ip, store, list, NOW + 16 * 60000)).status, 200);
  // The counter keeps a keyed hash of the IP, never the address.
  assert.ok(![...store.counters.keys()].some((k) => k.includes('9.9.9.9') || k.includes('9_9_9_9')));
  // The privacy page says what the waitlist keeps and when it goes.
  const privacy = read('app/privacy/page.tsx');
  assert.match(privacy, /ask for an invite/);
  assert.match(privacy, /until we send your invite, then deleted/);
});
