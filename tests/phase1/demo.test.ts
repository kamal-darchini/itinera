// DEMO-1 (decision #111): the guest role and its caps, the sample trips, the stored home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { authConfig, parseLogins, guestsOf, decide, signSession } from '../../lib/auth.ts';
import { isGuest, guestTake, guestLeft, GUEST_LIMITS } from '../../lib/guest.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { readTrip } from '../../lib/trip.ts';
import { readVersions } from '../../lib/versions.ts';
import { readPicks } from '../../lib/picks.ts';
import { readStars, changeStars } from '../../lib/stars.ts';
import { readPrefs, writePrefs, cleanPrefs } from '../../lib/prefs.ts';
import { ensureSamples, sampleHome, SAMPLE_TRIP, SAMPLE_IDS } from '../../lib/samples.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { pageNow, cleanView } from '../../lib/ask/snapshot.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { cleanIdeas } from '../../src/ui/discover.js';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never, liveSettings } from './helpers.ts';

// A well-formed line with a random hash: no password exists for it (nobody can sign in with it).
const fakeHash = () => `scrypt$16384$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`;
const KEY = 'k'.repeat(40);
const ENV = { ITINERA_LOGINS: `kamal:${fakeHash()}\nvisitor:${fakeHash()} guest\n# a comment`, ITINERA_SESSION_KEY: KEY };
const DAY = new Date(NOW).toISOString().slice(0, 10);

test('guest role: a sign-in line ending in "guest" is a guest; the hash still parses; other users are not', () => {
  assert.deepEqual([...parseLogins(ENV.ITINERA_LOGINS).keys()], ['kamal', 'visitor']);
  assert.deepEqual([...guestsOf(ENV.ITINERA_LOGINS)], ['visitor']);
  const cfg = authConfig(ENV);
  assert.equal(cfg.mode, 'on');
  assert.equal(isGuest('visitor', ENV), true);
  assert.equal(isGuest('kamal', ENV), false);
  assert.equal(isGuest(null, ENV), false);
  // A guest signs in like anyone (the proxy's rule is unchanged).
  const cookie = `itinera_session=${signSession('visitor', KEY, NOW)}`;
  assert.equal(decide('/', '', cookie, ENV, NOW).action, 'next');
  // Local only: ITINERA_LOCAL_ROLE=guest with sign-in off; never on Cloud Run.
  assert.equal(isGuest('local', { ITINERA_AUTH: 'off', ITINERA_LOCAL_ROLE: 'guest' }), true);
  assert.equal(isGuest('local', { ITINERA_AUTH: 'off', ITINERA_LOCAL_ROLE: 'guest', K_SERVICE: 'itinera' }), false);
});

test('guest caps: 60 messages, 5 searches, 2 versions, 10 discoveries, 4 cabin checks a day; Kamal is never counted', async () => {
  assert.deepEqual({ ...GUEST_LIMITS }, { ask: 60, searches: 5, versions: 2, discover: 10, cabin: 4 });
  const store = new MemoryStore();
  for (const [kind, n] of Object.entries(GUEST_LIMITS) as [keyof typeof GUEST_LIMITS, number][]) {
    for (let i = 0; i < n; i++) assert.equal((await guestTake(store, 'visitor', kind, NOW, ENV)).ok, true, `${kind} ${i + 1}`);
    assert.equal((await guestTake(store, 'visitor', kind, NOW, ENV)).ok, false, `${kind} over the cap`);
    assert.equal(await guestLeft(store, 'visitor', kind, NOW, ENV), 0);
    // The next UTC day starts again.
    assert.equal((await guestTake(store, 'visitor', kind, NOW + 86_400_000, ENV)).ok, true);
  }
  for (let i = 0; i < 100; i++) assert.equal((await guestTake(store, 'kamal', 'searches', NOW, ENV)).ok, true);
  assert.equal(await store.getCounter(`guest_searches_kamal_${DAY}`), 0);
  assert.equal(await guestLeft(store, 'kamal', 'searches', NOW, ENV), Infinity);
});

test('guest caps: the 6th search of a guest is blocked before any call; a saved answer stays free; a refused one is given back', async () => {
  const was = { ...process.env };
  Object.assign(process.env, ENV);
  try {
    const store = new MemoryStore();
    const settings = readSettings({});
    const { budget } = budgetFor(settings, store);
    const brief = await lisbonBrief();
    const run = async (user: string) => {
      const ev: any[] = [];
      await runSearch(brief, { relaxations: [], user }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW }, (e) => ev.push(e));
      return ev.find((e) => e.type === 'result' || e.type === 'blocked');
    };
    for (let i = 0; i < 5; i++) assert.equal((await run('visitor')).type, 'result', `search ${i + 1}`);
    const sixth = await run('visitor');
    assert.deepEqual([sixth.type, sixth.reason], ['blocked', 'guest_cap']);
    assert.match(sixth.message, /guest login has used today's searches/);
    assert.equal(await store.getCounter(`searches_${DAY}`), 5, 'the blocked one never reached the daily search count');
    assert.equal((await run('kamal')).type, 'result', 'Kamal keeps his limits');
    // The global cap refusing gives the guest's count back.
    const s2 = new MemoryStore();
    await s2.increment(`searches_${DAY}`, settings.limits.searchesPerDay);
    const ev: any[] = [];
    await runSearch(brief, { relaxations: [], user: 'visitor' }, { settings, budget: budgetFor(settings, s2).budget, store: s2, sources: chooseSources(settings, {}), fetch: fakeFetch([never]).fn as any, data, now: () => NOW }, (e) => ev.push(e));
    assert.equal(ev.find((e) => e.type === 'blocked').reason, 'daily_search_cap');
    assert.equal(await s2.getCounter(`guest_searches_visitor_${DAY}`), 0);
  } finally {
    for (const k of Object.keys(ENV)) if (!(k in was)) delete process.env[k];
  }
});

test('guest caps: the discover tool refuses a guest at 10 a day with no model call', async () => {
  const store = new MemoryStore();
  await store.increment(`guest_discover_visitor_${DAY}`, 10);
  const settings = liveSettings({});
  const calls: string[] = [];
  const c: any = { screen: 'home', runId: null, result: null, brief: null, picked: {}, sample: false, data, settings, budget: budgetFor(settings, store).budget, store, fetch: (u: string) => { calls.push(u); throw new Error('no call'); }, sources: {}, now: () => NOW,
    searchesLeft: 5, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], user: 'visitor', env: ENV, onePage: true, view: { state: 'empty', trips: [], categories: [] } };
  const out: any = await runTool('discover', { words: 'somewhere warm', from_city: 'Seattle', from_said: true, home_city: '', month: '2027-02', start: '', end: '', nights: 7, adults: 2, children_ages: [], drive_limit_h: -1, drive_said: '', more: false, drop: [], from_only: false }, c);
  assert.equal(out.is_error, true);
  assert.match(JSON.stringify(out), /used today's discoveries/);
  assert.deepEqual(calls, []);
});

test('sample trips: stored once like normal runs, owned by the demo user; open with 0 calls, their check date, 4 versions, a filled plan', async () => {
  const store = new MemoryStore();
  await ensureSamples(store);
  assert.equal(SAMPLE_IDS.size, 4);
  for (const id of SAMPLE_IDS) assert.equal((await store.getRun(id) as any).owner, 'itinera-demo');
  const t = await readTrip(store, SAMPLE_TRIP);
  assert.equal(t.status, 200);
  assert.equal(t.body.result.multi, true);
  assert.equal(t.body.result.cities.map((c: any) => c.city).join('+'), 'lisbon+porto');
  assert.match(t.body.checked_at, /^2026-11-2\dT/);
  assert.doesNotMatch(JSON.stringify(t.body), /wife/i, 'no personal words from the recorded run');
  const home = sampleHome();
  assert.equal(home.trip.id, SAMPLE_TRIP);
  assert.match(home.trip.checked, /^Prices checked Nov \d+$/);
  // Versions and picks: the demo's, for anyone with none of their own.
  const v = await readVersions(store, 'visitor', SAMPLE_TRIP);
  assert.equal(v.status, 200);
  assert.deepEqual(v.body.versions.map((x: any) => x.label), ['Feb 20 – 27', 'Feb 13 – 20', 'Feb 27 – Mar 6', 'Premium economy']);
  assert.ok(v.body.versions.every((x: any) => x.state === 'landed' && SAMPLE_IDS.has(x.run)));
  const cabin = await readTrip(store, v.body.versions[3].run);
  assert.equal(cabin.body.brief.cabin.value, 'premium_economy');
  for (const x of v.body.versions.slice(1)) assert.equal((await readTrip(store, x.run)).body.version_of, SAMPLE_TRIP);
  const p = await readPicks(store, 'visitor', SAMPLE_TRIP);
  assert.equal(p.body.picks.f.length, 2);
  assert.equal(p.body.picks.s.length, 2);
  // A guest's own picks then win (theirs only).
  assert.equal((await readPicks(store, 'someone', '11111111-2222-4333-8444-555555555555')).body.picks, null);
  // Seeding twice leaves the stored runs as they are.
  await ensureSamples(store);
  assert.equal(store.runs.size, 4);
});

test('sample trips: a guest starts with the sample starred hotels (theirs once changed); Kamal does not', async () => {
  const was = { ...process.env };
  Object.assign(process.env, ENV);
  try {
    const store = new MemoryStore();
    const g = await readStars(store, 'visitor');
    assert.deepEqual([...new Set(g.map((s) => s.city))], ['lisbon', 'porto']);
    assert.ok(g.length >= 2);
    assert.deepEqual(await readStars(store, 'kamal'), []);
    const after = await changeStars(store, 'visitor', { unstar: { city: g[0].city, hotel_id: g[0].hotel_id } });
    assert.equal(after!.length, g.length - 1, 'the rest of the sample stars stay');
    assert.equal((await readStars(store, 'visitor')).length, g.length - 1);
  } finally {
    for (const k of Object.keys(ENV)) if (!(k in was)) delete process.env[k];
  }
});

test('sample board: the recorded discovery opens on the page as ideas from Seattle, said', () => {
  const ideas = cleanIdeas(sampleHome().ideas);
  assert.ok(ideas && ideas.cards.length >= 2);
  assert.deepEqual(ideas.from, { key: 'seattle', name: 'Seattle', said: true });
  assert.equal(ideas.month, '2027-02');
});

test('the live page has no test-time words: the sample fixture, the no-link line, the About page', () => {
  const app = fs.readFileSync('src/ui/app.js', 'utf8');
  const about = app.slice(app.indexOf('export const ABOUT_BLOCKS'), app.indexOf('function renderAbout'));
  for (const w of ['agent loop', 'Guardrails', 'Real data', 'Cost per trip', 'Built by Kamal with a team of AI agents', 'Claude today', 'model-agnostic', 'waits for your yes']) assert.ok(about.includes(w), w);
  assert.doesNotMatch(fs.readFileSync('src/curation/present.js', 'utf8'), /'No booking link \(test mode\)'/);
});

test('home: kept per user with the theme (a theme pick never forgets it); the chat is told it is theirs and never asks', async () => {
  const store = new MemoryStore();
  assert.deepEqual(cleanPrefs({ home: { city: 'seattle', name: 'Seattle' } }), { home: { city: 'seattle', name: 'Seattle' } });
  assert.equal(cleanPrefs({ home: { city: 'Not a key!' } }), null);
  await writePrefs(store, 'kamal', { theme: 'desert' });
  await writePrefs(store, 'kamal', { home: { city: 'seattle', name: 'Seattle' } });
  await writePrefs(store, 'kamal', { theme: 'alpine' });
  assert.deepEqual(await readPrefs(store, 'kamal'), { theme: 'alpine', home: { city: 'seattle', name: 'Seattle' } });
  assert.equal(await readPrefs(store, 'ana'), null);
  const view = cleanView({ state: 'empty', home: { city: 'seattle', name: 'Seattle', saved: true }, trips: [], categories: [] });
  assert.deepEqual(view!.home, { city: 'seattle', name: 'Seattle', saved: true });
  const now = (home: any) => JSON.stringify(pageNow({ screen: 'home', view: cleanView({ state: 'empty', trips: [], categories: [], ...(home ? { home } : {}) }), brief: null, result: null, picked: {}, arrangement: null, tripCheck: null, searching: false, pendingProposal: '', changes: [], places: data.places, controls: false } as any));
  assert.match(now({ city: 'seattle', name: 'Seattle', saved: true }), /home: Seattle \(theirs, stored: use it, don't ask/);
  assert.match(now({ city: 'seattle', name: 'Seattle' }), /home_from_last_trip: Seattle \(assumed: confirm it/);
  assert.match(now(null), /home unknown: ask where they fly from/);
});

test('home: a login with no stored home forgets the one another login left in this browser', () => {
  const app = fs.readFileSync('src/ui/app.js', 'utf8');
  assert.match(app, /else if \(saved\) opForgetHome\(\);/);
  assert.match(app, /function opForgetHome\(\) \{ OP\.home = null; try \{ localStorage\.removeItem\(OP_HOME_KEY\)/);
});

test('home: the model\'s home_city ("I moved to Boston") is kept for that user and the page told; "" keeps nothing', async () => {
  const store = new MemoryStore();
  const settings = liveSettings({});
  const ctx = (): any => ({ screen: 'home', runId: null, result: null, brief: null, picked: {}, sample: false, data, settings, budget: budgetFor(settings, store).budget, store, fetch: fakeFetch([never]).fn, sources: {}, now: () => NOW,
    searchesLeft: 5, lastProposalId: '', changes: [], actions: [], proposal: null, log: [], user: 'kamal', env: {}, onePage: true, view: { state: 'empty', trips: [], categories: [], home: { city: 'seattle', name: 'Seattle', saved: true } } });
  const c1 = ctx();
  await runTool('plan_trip', { agreed: '', ready_to_search: false, places: ['Lisbon'], new_trip: false, home_city: '' }, c1);
  assert.equal(await readPrefs(store, 'kamal'), null, 'an origin for this trip only is not a home');
  assert.equal(c1.actions.some((a: any) => a.type === 'home'), false);
  const c2 = ctx();
  await runTool('plan_trip', { agreed: '', ready_to_search: false, places: ['Lisbon'], new_trip: false, home_city: 'Boston' }, c2);
  assert.deepEqual((await readPrefs(store, 'kamal'))!.home, { city: 'boston', name: 'Boston' });
  assert.deepEqual(c2.actions.find((a: any) => a.type === 'home'), { type: 'home', what: 'Home: Boston', city: 'boston', name: 'Boston' });
});
