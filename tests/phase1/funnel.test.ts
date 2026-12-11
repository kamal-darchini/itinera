// Roadmap 12 and the small parts of 10: cookieless funnel counts, /stats for owners only, the provider status line's
// health check, and the attribution line. Memory store, no network, $0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { FUNNEL_STEPS, funnelHit, funnelDays, funnelKey, searchFunnelSteps, statsFor, CLIENT_STEPS } from '../../lib/funnel.ts';
import { capTake } from '../../lib/user-caps.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { recordFailure, recordSuccess, providersDown, resetFailures, watchSource, DOWN_FRESH_MS } from '../../lib/provider-health.ts';
import { handleWaitlist } from '../../lib/waitlist.ts';
import { providerDownState, limitStateHtml } from '../../src/curation/limits.js';
import { isBookClick, watchBookClicks } from '../../src/ui/funnel.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const NOW = Date.parse('2026-12-11T18:00:00Z');
const DAY = '2026-12-11';
const fakeHash = () => `scrypt$16384$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`;
const ENV = {
  ITINERA_LOGINS: [`boss:${fakeHash()} owner`, `ann:${fakeHash()}`, `visitor:${fakeHash()} guest`].join('\n'),
  ITINERA_SESSION_KEY: 'k'.repeat(40),
};

test('funnel: each step adds one to its own day counter, and the key holds nothing but the step and the day', async () => {
  const store = new MemoryStore();
  for (const s of FUNNEL_STEPS) await funnelHit(store, s, NOW);
  await funnelHit(store, 'search', NOW);
  assert.equal(await store.getCounter(funnelKey('search', DAY)), 2);
  assert.equal(await store.getCounter(funnelKey('landing', DAY)), 1);
  for (const k of store.counters.keys()) assert.match(k, /^funnel_(landing|sample|invite|signin|search|plan|book)_\d{4}-\d{2}-\d{2}$/, `no identifying data in ${k}`);
  assert.equal(store.runs.size, 0, 'nothing but counters is written');
});

test('funnel: a store that fails never fails the request', async () => {
  const broken = { increment: async () => { throw new Error('down'); }, getCounter: async () => 0 };
  await funnelHit(broken as any, 'landing', NOW);
  await funnelHit(null, 'landing', NOW);
});

test('funnel: a new search counts once, plans once when there are any; a version counts only its plans', () => {
  const seen = { newTrip: true, search: false, plan: false };
  assert.deepEqual(searchFunnelSteps({ type: 'step' }, seen), []);
  assert.deepEqual(searchFunnelSteps({ type: 'run', run_id: 'r1' }, seen), ['search']);
  assert.deepEqual(searchFunnelSteps({ type: 'result', result: { plans: [{}] } }, seen), ['plan']);
  assert.deepEqual(searchFunnelSteps({ type: 'result', result: { plans: [{}] } }, seen), []);
  const cached = { newTrip: true, search: false, plan: false };
  assert.deepEqual(searchFunnelSteps({ type: 'result', result: { plans: [{}] } }, cached), ['search', 'plan'], 'a saved answer has no run event');
  const empty = { newTrip: true, search: false, plan: false };
  searchFunnelSteps({ type: 'run' }, empty);
  assert.deepEqual(searchFunnelSteps({ type: 'result', result: { plans: [] } }, empty), [], 'no plan shown');
  const version = { newTrip: false, search: false, plan: false };
  assert.deepEqual(searchFunnelSteps({ type: 'run' }, version), []);
  assert.deepEqual(searchFunnelSteps({ type: 'result', result: { plans: [{}] } }, version), ['plan']);
});

test('funnel: an invite counts only when a request is kept (not the honeypot, not a bad email)', async () => {
  const store = new MemoryStore();
  const list = { add: async () => {} } as any;
  assert.equal((await handleWaitlist({ email: 'a@example.com' }, '1.2.3.4', store, list, NOW)).counted, true);
  assert.equal((await handleWaitlist({ email: 'b@example.com', company: 'x' }, '1.2.3.5', store, list, NOW)).counted, undefined);
  assert.equal((await handleWaitlist({ email: 'nope' }, '1.2.3.6', store, list, NOW)).counted, undefined);
});

test("funnel: a member's first counted action of the day is one active member, with no name in the count", async () => {
  const store = new MemoryStore();
  await capTake(store, 'ann', 'ask', NOW, ENV);
  await capTake(store, 'ann', 'ask', NOW, ENV);
  await capTake(store, 'ann', 'searches', NOW, ENV); // a first search, but not her first action today
  assert.equal(await store.getCounter(funnelKey('active', DAY)), 1);
  await capTake(store, 'visitor', 'ask', NOW, ENV); // a guest login is not a member
  await capTake(store, 'boss', 'ask', NOW, ENV); // an owner is never counted
  assert.equal(await store.getCounter(funnelKey('active', DAY)), 1);
  await capTake(store, 'ann', 'ask', NOW + 86_400_000, ENV); // the next day
  assert.equal(await store.getCounter(funnelKey('active', '2026-12-12')), 1);
  const funnelKeys = [...store.counters.keys()].filter((k) => k.startsWith('funnel_'));
  for (const k of funnelKeys) assert.doesNotMatch(k, /ann|visitor|boss/);
});

test('/stats: owners only; a member, a guest and a signed-out visitor get nothing (the page 404s)', async () => {
  const store = new MemoryStore();
  await funnelHit(store, 'landing', NOW);
  assert.equal(await statsFor(store, 'ann', ENV, NOW), null, 'member');
  assert.equal(await statsFor(store, 'visitor', ENV, NOW), null, 'guest');
  assert.equal(await statsFor(store, null, ENV, NOW), null, 'signed out');
  assert.equal(await statsFor(store, 'stranger', ENV, NOW), null, 'not a login');
  const rows = await statsFor(store, 'boss', ENV, NOW);
  assert.ok(rows);
  assert.equal(rows!.length, 14);
  assert.equal(rows![0].day, DAY, 'newest first');
  assert.equal(rows![0].steps.landing, 1);
  assert.ok(await statsFor(store, 'ann', { ...ENV, ITINERA_OWNERS: 'ann' }, NOW), 'ITINERA_OWNERS makes an owner');
  const page = read('app/stats/page.tsx');
  assert.match(page, /if \(!rows\) notFound\(\)/);
});

test('/stats: cost per active member is the day\'s Anthropic spend over the active members, from the cost guard', async () => {
  const store = new MemoryStore();
  await store.increment(`llm_microusd_${DAY}`, 1_500_000);
  await store.increment(`searches_${DAY}`, 4);
  await store.increment(funnelKey('active', DAY), 3);
  const [today, yesterday] = await funnelDays(store, 14, NOW);
  assert.equal(today.llm_usd, 1.5);
  assert.equal(today.searches, 4);
  assert.equal(today.usd_per_active, 0.5);
  assert.equal(yesterday.usd_per_active, null, 'no active members: no ratio');
});

test('/api/funnel takes only the steps the page alone can see', () => {
  assert.deepEqual([...CLIENT_STEPS], ['book']);
  const route = read('app/api/funnel/route.ts').split('\n').filter((l) => !l.startsWith('//')).join('\n');
  assert.doesNotMatch(route, /cookie|x-forwarded-for|clientIp/i, 'reads no cookie and no address');
});

test('book beacon: a hand-off or /api/go link counts once per trip on screen, and sends the step only', () => {
  const sent: string[] = [];
  const listeners: any[] = [];
  const doc = { addEventListener: (_t: string, fn: any) => listeners.push(fn) };
  let where = '#/trip/a';
  watchBookClicks(doc, { send: (b: string) => sent.push(b), where: () => where });
  const link = (cls: string, href: string) => ({ closest: () => ({ classList: { contains: (c: string) => cls.split(' ').includes(c) }, getAttribute: () => href }) });
  const click = (t: any) => listeners.forEach((fn) => fn({ target: t }));
  click(link('ul ext', 'https://maps.example'));
  assert.equal(sent.length, 0, 'a map link is not Book');
  click(link('btn hobtn', 'https://hotel.example/x'));
  click(link('ext', '/api/go/ignav/abc'));
  assert.deepEqual(sent, ['{"step":"book"}']);
  where = '#/trip/b';
  click(link('ext', '/api/go/ignav/abc'));
  assert.equal(sent.length, 2);
  assert.equal(isBookClick(null), false);
});

test('provider health: failing now = the last answer was a failure, recently; a good answer or time clears it', () => {
  resetFailures();
  recordFailure('LiteAPI', new Error('HTTP 500 from api.liteapi.travel'), NOW);
  assert.deepEqual(providersDown(['Ignav', 'LiteAPI'], NOW + 60_000), ['LiteAPI']);
  assert.deepEqual(providersDown(['LiteAPI'], NOW + DOWN_FRESH_MS + 1), [], 'an old failure fades');
  recordSuccess('LiteAPI', NOW + 120_000);
  assert.deepEqual(providersDown(['LiteAPI'], NOW + 180_000), [], 'answered since');
  resetFailures();
});

test('provider health: a watched source records a success when it answers, and nothing when it throws', async () => {
  resetFailures();
  let t = NOW;
  const ok = watchSource({ name: 'Ignav', search: async () => [] }, () => t);
  const bad = watchSource({ name: 'LiteAPI', search: async () => { throw new Error('x'); } }, () => t);
  recordFailure('Ignav', new Error('timeout'), NOW - 1000);
  recordFailure('LiteAPI', new Error('timeout'), NOW - 1000);
  await ok.search();
  await assert.rejects(bad.search());
  assert.deepEqual(providersDown(['Ignav', 'LiteAPI'], NOW), ['LiteAPI']);
  assert.equal(watchSource(ok), ok, 'wrapping twice is a no-op');
  resetFailures();
});

test('status line: the designed state names what is failing and what still works, with no action and role=status', () => {
  assert.equal(providerDownState([]), null);
  assert.equal(providerDownState(undefined), null);
  const h = providerDownState(['hotels'])!;
  assert.equal(h.title, "Hotel prices aren't coming through right now.");
  assert.match(h.still, /You can still describe your trip and search/);
  assert.equal(providerDownState(['flights', 'hotels'])!.title, "Flight and hotel prices aren't coming through right now.");
  const html = limitStateHtml(providerDownState(['flights']), { role: 'status' } as any);
  assert.match(html, /role="status"/);
  assert.match(html, /data-limit="provider_down"/);
  assert.doesNotMatch(html, /<button|<a /, 'nothing to press');
  const page = read('app/page.tsx');
  assert.match(page, /providersDown\(\[sources\.flights\.name, sources\.stays\.name\]\)/, 'Home is told at page load');
});

test('attribution: one quiet footer line on the main page (live data) and on /sample; the map keeps its own', () => {
  assert.match(read('app/attribution.tsx'), /Flights: Ignav · Hotels: LiteAPI · Map © OpenStreetMap contributors/);
  const main = read('app/page.tsx');
  assert.equal((main.match(/\{sources\.sample \? null : <Attribution \/>\}/g) || []).length, 2, 'both footers, not on sample data');
  assert.match(read('app/sample/page.tsx'), /<Attribution \/>/);
  assert.match(read('src/ui/app.js'), /<small class="mattr">© OpenStreetMap contributors<\/small>/);
  assert.match(read('src/ui/styles.css'), /\.foot \.footattr\{display:block/);
});

test('privacy page says the counts are anonymous step counts', () => {
  const p = read('app/privacy/page.tsx');
  assert.match(p, /Anonymous step counts/);
  assert.match(p, /No cookie, ID, network address, name or trip is attached/);
});
