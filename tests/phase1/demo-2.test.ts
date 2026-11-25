// DEMO-2 (decision #112): the sample file holds made-up data only; a guest's chat and cabin caps through their routes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { signSession } from '../../lib/auth.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { FirestoreStore } from '../../lib/store/firestore.ts';
import { SAMPLE_IDS, SAMPLE_TRIP, sampleHome, ensureSamples } from '../../lib/samples.ts';
import { serverDeps } from '../../lib/server.ts';
import { POST as askPost } from '../../app/api/ask/route.ts';
import { POST as cabinPost } from '../../app/api/cabin/route.ts';
import { GUEST_LIMITS } from '../../lib/guest.ts';

const RAW = fs.readFileSync(new URL('../../fixtures/demo/samples.json', import.meta.url), 'utf8');
const S = JSON.parse(RAW);

test('samples: no person, no email, no id but the new samples, nothing of the retired ones (packed results included)', () => {
  assert.ok(S.results.every((r: any) => r.json.startsWith('gz:')));
  const unpacked = S.results.map((r: any) => gunzipSync(Buffer.from(r.json.slice(3), 'base64')).toString('utf8'));
  assert.ok(unpacked.every((t: string) => t.length > 100_000), 'the packed results are read');
  // Each packed result is base64: read what it holds, and everything around it as it is.
  const all = [RAW.replace(/gz:[A-Za-z0-9+/=]+/g, ''), ...unpacked].join('\n');
  assert.doesNotMatch(all, /kamal|darchini|niymor/i);
  assert.doesNotMatch(all, /[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i, 'no email address');
  assert.doesNotMatch(all, /5a3b1e00/, 'no id of the retired samples');
  // Any other run's id fails too: only the new samples' ids are allowed.
  const ok = new Set([...SAMPLE_IDS, S.ideas.id]);
  for (const id of all.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || []) assert.ok(ok.has(id), `another run's id: ${id}`);
  // The traveler's words are the made-up text of the capture script, in every run and brief.
  const build = fs.readFileSync(new URL('../../scripts/build-samples.mjs', import.meta.url), 'utf8');
  const capture = fs.readFileSync(new URL('../../scripts/capture-samples.mjs', import.meta.url), 'utf8');
  for (const r of S.runs) {
    assert.ok(build.includes(`'${r.text}'`));
    assert.equal(r.brief.dates.lead, 1);
    assert.equal(r.brief.text, r.text);
    assert.equal(r.owner, undefined);
  }
  assert.ok(capture.includes(`'${S.ideas.words}'`));
  assert.match(S.trip, /^7c1d2e00-/);
});

test('samples: the text says the nights shown, no heading claims a wish it never asked, an edited sample is stored again', async () => {
  for (const x of S.results) {
    const r = JSON.parse(gunzipSync(Buffer.from(x.json.slice(3), 'base64')).toString('utf8'));
    const text = S.runs.find((run: any) => run.id === x.run_id).text;
    const [lisbon, porto] = r.plans[0].stays.map((s: any) => s.nights);
    assert.ok(text.includes(`Lisbon ${lisbon} nights then Porto ${porto} nights`));
    assert.doesNotMatch(JSON.stringify(r.arrange || ''), /as you'd like/i);
  }
  const { ensureSamples: again } = await import(`../../lib/samples.ts?again=${Date.now()}`);
  const store = new MemoryStore();
  const old = S.runs[0];
  await store.createRun({ ...old, text: 'the first text', sample_rev: undefined });
  await again(store);
  assert.equal((await store.getRun(old.id))!.text, old.text);
});

test('samples: the scripts never touch a database or a cloud login', () => {
  for (const f of ['build-samples.mjs', 'capture-samples.mjs']) {
    const src = fs.readFileSync(new URL(`../../scripts/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /FirestoreStore|@google-cloud|googleapis|gcloud|access-token|child_process|getStore/, f);
  }
});

test('retired samples: never read from Firestore (not even asked for); the new ones are', async () => {
  const asked: string[] = [];
  const db: any = {
    doc: (p: string) => { asked.push(p); return { get: async () => ({ exists: true, data: () => ({ id: p }) }) }; },
    collection: () => ({ orderBy: () => ({ get: async () => ({ docs: [] }) }) }),
    runTransaction: async () => { throw new Error('not used'); },
  };
  const store = new FirestoreStore(db);
  for (let n = 1; n <= 4; n++) {
    assert.equal(await store.getRun(`5a3b1e00-0000-4000-8000-00000000000${n}`), null);
    assert.equal(await store.getResult(`5a3b1e00-0000-4000-8000-00000000000${n}`), null);
  }
  assert.deepEqual(asked, []);
  assert.ok(await store.getRun(SAMPLE_TRIP));
  assert.equal(asked.length, 1);
});

// ---- The routes, as a signed-in guest -----------------------------------------------------------------------

const KEY = 'k'.repeat(40);
// A random hash: no password exists for this line (nobody can sign in with it). The keys are fake.
const ENV: Record<string, string> = {
  ITINERA_LOGINS: `visitor:scrypt$16384$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')} guest`,
  ITINERA_SESSION_KEY: KEY,
  ITINERA_SEARCH_ENABLED: 'true', ITINERA_STORE: 'memory', ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ONE_PAGE: 'true', ITINERA_ASK_PER_DAY: '1000',
  ANTHROPIC_API_KEY: 'test-anthropic', IGNAV_API_KEY: 'test-ignav', LITEAPI_KEY: 'test-liteapi',
};
type Route = (r: Request) => Promise<Response>;
type Ctx = { store: MemoryStore; calls: string[]; post: (route: Route, body: any) => Promise<{ status: number; body: any }> };

/** Run as the server would: its env, a fresh memory store, and a fetch that only the test answers. */
async function asGuest(respond: (url: string, init: any) => any, fn: (c: Ctx) => Promise<void>) {
  const was: Record<string, string | undefined> = {};
  const off = ['ITINERA_AUTH', 'ITINERA_LOCAL_ROLE', 'K_SERVICE', 'FIRESTORE_EMULATOR_HOST'];
  for (const k of [...Object.keys(ENV), ...off]) was[k] = process.env[k];
  for (const k of off) delete process.env[k];
  Object.assign(process.env, ENV);
  const g = globalThis as any;
  const wasStore = g.__itineraStore;
  const wasFetch = globalThis.fetch;
  const calls: string[] = [];
  const store = new MemoryStore();
  g.__itineraStore = store;
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push(String(url));
    const body = respond(String(url), init);
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  }) as any;
  const cookie = `itinera_session=${signSession('visitor', KEY, Date.now())}`;
  const post = async (route: Route, body: any) => {
    const r = await route(new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  try { await fn({ store, calls, post }); } finally {
    globalThis.fetch = wasFetch;
    g.__itineraStore = wasStore;
    for (const [k, v] of Object.entries(was)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
const dayOf = () => new Date().toISOString().slice(0, 10);

test('POST /api/ask: a guest gets 60 messages a day; the 61st is refused with no model call and gives the shared count back', async () => {
  const reply = { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: 'Tell me where and when.', source: 'general' }], cites: [], change_said: '' }) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } };
  await asGuest((url) => { assert.equal(url, 'https://api.anthropic.com/v1/messages'); return reply; }, async ({ store, calls, post }) => {
    const day = dayOf();
    assert.equal(GUEST_LIMITS.ask, 60);
    for (let i = 1; i <= 60; i++) {
      const r = await post(askPost, { screen: 'home', message: `hello ${i}` });
      assert.equal(r.status, 200, `message ${i}: ${JSON.stringify(r.body).slice(0, 200)}`);
    }
    assert.equal(await store.getCounter(`guest_ask_visitor_${day}`), 60);
    const before = calls.length;
    assert.ok(before >= 60);
    const over = await post(askPost, { screen: 'home', message: 'one more' });
    assert.deepEqual([over.status, over.body.reason], [429, 'ask_limit']);
    assert.equal(calls.length, before, 'no call');
    assert.equal(await store.getCounter(`ask_${day}`), 60, 'the shared message count is given back');
  });
});

test('POST /api/cabin: a guest gets 4 cabin checks a day; the 5th is refused with no call; the sample\'s recorded fares stay free', async () => {
  const none = (url: string, init: any) => {
    assert.equal(url, 'https://ignav.com/api/fares/one-way');
    const b = JSON.parse(init.body);
    return { origin: b.origin, destination: b.destination, departure_date: b.departure_date, itineraries: [] };
  };
  await asGuest(none, async ({ store, calls, post }) => {
    const day = dayOf();
    // The app stores the samples once per process: this test's own store gets them directly.
    for (const run of S.runs) { await store.createRun({ ...run }); await store.saveResult(S.results.find((x: any) => x.run_id === run.id)); }
    const rec = await post(cabinPost, { run_id: SAMPLE_TRIP, cabin: 'premium_economy', leg: 'out' });
    assert.equal(rec.status, 200);
    assert.ok(rec.body.flights.length > 0 && rec.body.flights.every((f: any) => f.cabin === 'premium_economy'));
    assert.equal(rec.body.cached.checked_at, rec.body.checked_at);
    assert.deepEqual(calls, [], 'recorded: no call');
    assert.equal(await store.getCounter(`guest_cabin_visitor_${day}`), 0, 'and nothing counted');
    assert.equal(GUEST_LIMITS.cabin, 4);
    for (const [cabin, leg] of [['business', 'out'], ['business', 'between'], ['business', 'home'], ['premium_economy', 'between']]) {
      const r = await post(cabinPost, { run_id: SAMPLE_TRIP, cabin, leg });
      assert.equal(r.status, 200, `${cabin} ${leg}: ${JSON.stringify(r.body).slice(0, 200)}`);
    }
    assert.equal(calls.length, 4);
    const over = await post(cabinPost, { run_id: SAMPLE_TRIP, cabin: 'premium_economy', leg: 'home' });
    assert.deepEqual([over.status, over.body.reason], [429, 'guest_cap']);
    assert.match(over.body.message, /used today's cabin fare checks/);
    assert.equal((await post(cabinPost, { run_id: SAMPLE_TRIP, cabin: 'business', leg: 'out' })).status, 200, 'a kept answer stays free');
    assert.equal((await post(cabinPost, { run_id: SAMPLE_TRIP, cabin: 'premium_economy', leg: 'out' })).status, 200, 'so do the recorded fares');
    assert.equal(calls.length, 4, 'no more calls');
  });
});

test('samples: a new instance knows San Francisco (learned for the trip) and stores the two new runs only', async () => {
  const g = globalThis as any;
  const wasStore = g.__itineraStore;
  g.__itineraStore = new MemoryStore();
  try {
    const deps = await serverDeps();
    assert.equal(deps.data.places.cities.san_francisco.airport, 'SFO');
  } finally { g.__itineraStore = wasStore; }
  assert.match(sampleHome().trip.title, /late April/);
  const store = new MemoryStore();
  await ensureSamples(store);
  assert.ok([...store.runs.keys()].every((id) => SAMPLE_IDS.has(id)));
  assert.equal(SAMPLE_IDS.size, 2);
});

test('page: a cabin version reopened with a fare copy that is gone leaves no broken entry (the board showed dashes)', () => {
  const app = fs.readFileSync(new URL('../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /else if \(was === undefined\) delete map\[k\];/);
});
