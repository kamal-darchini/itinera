// North-star #7 (approved backlog 4): the chat remembered per trip, the server side (lib/chat-thread.ts,
// GET/POST /api/runs/:id/chat). The store round-trip (memory store and the Firestore store on a fake
// client), the owner check, the caps, what is never kept, a failed save, and the model getting a short
// summary of the earlier thread. No network, no paid call; test values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryStore } from '../../lib/store/memory.ts';
import { FirestoreStore } from '../../lib/store/firestore.ts';
import { readChat, writeChat, cleanChatTurns, chatUser, CHAT_MAX } from '../../lib/chat-thread.ts';
import { hashPassword, signSession, decide, SESSION_COOKIE } from '../../lib/auth.ts';
import { askSnapshot, cleanEarlier, estTokens, SNAP_MAX } from '../../lib/ask/snapshot.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { data, NOW, budgetFor, fakeFetch, liveSettings } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUN = '11111111-2222-4333-8444-555555555555';
const OTHER = '99999999-2222-4333-8444-555555555555';
const T0 = Date.parse('2026-11-22T10:00:00Z');

/** A memory store that knows the trip RUN (the first save of a thread needs a trip that exists). */
async function storeWithRun(s = new MemoryStore()) {
  await s.createRun({ id: RUN, created_at: new Date(T0).toISOString(), status: 'done', sample: true, steps: [], usd: 0 });
  return s;
}

/** The thread as the page sends it: a trip, the reply, the search's progress, a question, a proposal and a confirmation. */
const THREAD = [
  { role: 'traveler', text: 'From Seattle, a week in Lisbon and Porto in late February, $5k.' },
  { role: 'itinera', parts: [{ text: 'Let me read your trip.', source: 'our_data' }], actions: [{ type: 'plan', what: 'Planning your trip' }], proposal: null },
  { role: 'itinera', parts: [{ text: 'Found 127 flights across 3 legs; 19 fit your trip.', source: 'note', stage: 'flights' }, { text: 'Pick your flights first.', source: 'note' }], actions: [], proposal: null, prog: 'done' },
  { role: 'traveler', text: 'is the Porto hotel walkable?' },
  { role: 'itinera', parts: [{ text: 'Yes, Ribeira is flat by the river.', source: 'general' }], actions: [], proposal: { id: '22222222-2222-4333-8444-555555555555', chips: ['Lisbon 5 nights', 'Porto 2 nights'] }, confirm: { id: '33333333-2222-4333-8444-555555555555', what: 'Remove Lisbon trip' }, widget: 'question', ref: 'hotel:abc' },
];

for (const [name, make] of [['MemoryStore', () => new MemoryStore()], ['FirestoreStore (fake client)', () => new FirestoreStore(fakeFirestore() as any)]] as const) {
  test(`#7 ${name}: a thread round-trips per run and owner; another owner's is never read`, async () => {
    const s = make();
    await s.createRun({ id: RUN, created_at: new Date(T0).toISOString(), status: 'done', sample: true, steps: [], usd: 0 });
    const w = await writeChat(s, 'kamal', RUN, { turns: THREAD, at: T0 }, T0 + 1000);
    assert.deepEqual(w, { status: 200, body: { kept: true, n: 5 } });
    const r = await readChat(s, 'kamal', RUN);
    assert.equal(r.status, 200);
    assert.equal(r.body.at, T0);
    assert.deepEqual(r.body.turns.map((t: any) => t.role), ['traveler', 'itinera', 'itinera', 'traveler', 'itinera']);
    assert.equal(r.body.turns[2].parts[0].stage, 'flights');
    assert.equal(r.body.turns[2].prog, 'done');
    assert.deepEqual(r.body.turns[4].proposal, { chips: ['Lisbon 5 nights', 'Porto 2 nights'] }, 'the proposal in words, no id');
    assert.deepEqual(r.body.turns[4].confirm, { what: 'Remove Lisbon trip' }, 'the question in words, no id');
    const kept = JSON.stringify(r.body.turns);
    for (const id of ['22222222-2222', '33333333-2222', 'hotel:abc', 'widget']) assert.doesNotMatch(kept, new RegExp(id), `${id} is not kept`);
    // Someone else (the person a link was shared with): their own, empty conversation; never Kamal's.
    const other = await readChat(s, 'sara', RUN);
    assert.deepEqual(other, { status: 200, body: { run_id: RUN, turns: [], at: 0 } });
  });
}

test('#7 owner check in code: no sign-in → 401 (read and write); a record that is not theirs → 403; a bad or unknown trip → 404', async () => {
  const s = await storeWithRun();
  assert.equal((await readChat(s, null, RUN)).status, 401);
  assert.equal((await writeChat(s, null, RUN, { turns: THREAD })).status, 401);
  assert.equal((await readChat(s, 'kamal', 'not-a-run')).status, 404);
  assert.equal((await writeChat(s, 'kamal', OTHER, { turns: THREAD })).status, 404, 'no thread for a trip that does not exist');
  assert.equal((await writeChat(s, 'kamal', RUN, { nope: 1 })).status, 400);
  await writeChat(s, 'kamal', RUN, { turns: THREAD, at: T0 }, T0);
  // A record under Kamal's key that says it is someone else's (a bug, a tampered copy): refused both ways.
  s.chats.get(`${RUN}_kamal`)!.owner = 'sara';
  assert.deepEqual(await readChat(s, 'kamal', RUN), { status: 403, body: { reason: 'not_yours' } });
  assert.equal((await writeChat(s, 'kamal', RUN, { turns: THREAD, at: T0 + 5 }, T0 + 5)).status, 403);
});

test('#7 the route asks who is signed in before anything else, and the proxy keeps /api/runs/:id/chat behind the sign-in', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/api/runs/[id]/chat/route.ts'), 'utf8');
  for (const fn of ['GET', 'POST']) {
    const body = src.slice(src.indexOf(`export async function ${fn}`));
    assert.ok(body.indexOf('chatUser(') < body.indexOf('serverDeps('), `${fn}: the user is checked before the store is touched`);
    assert.match(body, /if \(!user\) return Response\.json\(\{ reason: 'signed_out' \}, \{ status: 401/);
  }
  const KEY = 'k'.repeat(48);
  const env = { ITINERA_LOGINS: `kamal:${await hashPassword('test pass', 1024)}\n`, ITINERA_SESSION_KEY: KEY };
  assert.deepEqual(decide(`/api/runs/${RUN}/chat`, '', null, env, T0), { action: 'deny', status: 401, api: true });
});

test('#7 who is asking: a signed session of a known login; nobody without one, or for a removed login; "local" only with sign-in off', async () => {
  const KEY = 'k'.repeat(48);
  const env = { ITINERA_LOGINS: `kamal:${await hashPassword('test pass', 1024)}\n`, ITINERA_SESSION_KEY: KEY };
  const cookie = (u: string) => `${SESSION_COOKIE}=${signSession(u, KEY, T0)}`;
  assert.equal(chatUser(cookie('kamal'), env, T0 + 1000), 'kamal');
  assert.equal(chatUser(null, env, T0), null);
  assert.equal(chatUser(cookie('sara'), env, T0 + 1000), null, 'a session for a name no longer in the logins');
  assert.equal(chatUser(`${SESSION_COOKIE}=forged.value`, env, T0), null);
  assert.equal(chatUser(null, {}, T0), null, 'sign-in not set up: closed');
  assert.equal(chatUser(null, { ITINERA_AUTH: 'off' }, T0), 'local');
});

test('#7 the cap: the last 100 turns, 1,000 characters a text, under 160 KB; the newer copy wins', async () => {
  const s = await storeWithRun();
  const many = Array.from({ length: 150 }, (_, i) => (i % 2 ? { role: 'itinera', parts: [{ text: `Reply ${i}`, source: 'general' }] } : { role: 'traveler', text: `Message ${i} ${'x'.repeat(i === 148 ? 5000 : 0)}` }));
  await writeChat(s, 'kamal', RUN, { turns: many, at: T0 }, T0);
  const r = await readChat(s, 'kamal', RUN);
  assert.equal(r.body.turns.length, CHAT_MAX.turns);
  assert.equal(r.body.turns[0].text, 'Message 50', 'the oldest go first');
  assert.equal(r.body.turns.at(-2).text.length, CHAT_MAX.text);
  const big = Array.from({ length: 100 }, () => ({ role: 'itinera', parts: Array.from({ length: 8 }, () => ({ text: 'y'.repeat(1000), source: 'general' })) }));
  assert.ok(Buffer.byteLength(JSON.stringify(cleanChatTurns(big))) <= CHAT_MAX.bytes);
  // A save that arrives late (an older copy, e.g. a retry) never replaces a newer one.
  const late = await writeChat(s, 'kamal', RUN, { turns: THREAD, at: T0 - 60_000 }, T0 + 10);
  assert.deepEqual(late.body, { kept: false, reason: 'older' });
  assert.equal((await readChat(s, 'kamal', RUN)).body.turns.length, CHAT_MAX.turns);
  // Unknown roles, empty texts and unknown sources: dropped or marked missing.
  const odd = cleanChatTurns([{ role: 'system', text: 'x' }, { role: 'traveler', text: '  ' }, { role: 'itinera', parts: [{ text: 'ok', source: 'nonsense', href: 'javascript:alert(1)', stage: 'a b' }] }]);
  assert.deepEqual(odd, [{ role: 'itinera', parts: [{ text: 'ok', source: 'missing' }] }]);
});

test('#7 a failed save never throws: the store refusing answers 503 (logged), and the page carries on', async () => {
  const s = await storeWithRun();
  s.saveChat = async () => { throw new Error('quota'); };
  const warn = console.warn;
  const logged: string[] = [];
  console.warn = (m: string) => { logged.push(String(m)); };
  try {
    const r = await writeChat(s, 'kamal', RUN, { turns: THREAD, at: T0 }, T0);
    assert.deepEqual(r, { status: 503, body: { reason: 'store' } });
    s.getChat = async () => { throw new Error('down'); };
    assert.deepEqual(await readChat(s, 'kamal', RUN), { status: 503, body: { reason: 'store' } });
  } finally { console.warn = warn; }
  assert.ok(logged.some((m) => /\[chat 1111.*not kept: quota/.test(m)), logged.join('\n'));
  assert.ok(logged.every((m) => !/From Seattle/.test(m)), 'the words themselves are never logged');
});

test('#7 the model gets a short summary of the earlier thread with the last turns; it goes before any turn when the snapshot is full', async () => {
  const earlier = cleanEarlier(`12 earlier messages. They said: "From Seattle, a week in Lisbon" · "<b>is it walkable</b>". ${'z'.repeat(2000)}`);
  assert.equal(earlier.length, SNAP_MAX.earlier);
  assert.doesNotMatch(earlier, /[<>]/);
  const turns = [{ role: 'traveler' as const, text: 'and the Porto hotel?' }, { role: 'itinera' as const, text: 'Near Ribeira.' }];
  const base = { screen: 'home' as const, today: '2026-11-22', searchesLeft: 99, brief: null, result: null, places: data.places, picked: {}, subject: null, changes: [], turns, runId: null };
  const snap: any = askSnapshot({ ...base, earlier });
  assert.equal(snap.earlier_in_chat, earlier);
  assert.deepEqual(snap.recent_turns, turns);
  assert.equal((askSnapshot(base) as any).earlier_in_chat, undefined, 'none when there is no earlier thread');
  const tight: any = askSnapshot({ ...base, earlier, cap: estTokens(askSnapshot(base)) + 5 });
  assert.equal(tight.earlier_in_chat, undefined, 'over the cap: the summary goes first');
  assert.equal(tight.recent_turns.length, 2, 'the recent turns stay');

  // Through the loop: what the page sends as `earlier` reaches the model's snapshot.
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const reqs: any[] = [];
  const f = fakeFetch([{ match: (u) => u === 'https://api.anthropic.com/v1/messages', respond: (_u, init) => { reqs.push(JSON.parse(init.body)); return { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: 'Ribeira is by the river.', source: 'general' }], cites: [] }) }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } } }; } }]);
  const r = await askItinera({ screen: 'home', message: 'and the Porto hotel?', turns, earlier: '9 earlier messages. They said: "From Seattle, a week in Lisbon and Porto".', today: '2026-11-22' },
    { settings, budget, store, fetch: f.fn as any, sources: { sample: false }, data, env: {}, now: () => NOW });
  assert.equal(r.status, 200);
  const sent = JSON.parse(reqs[0].messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
  assert.match(sent.earlier_in_chat, /^9 earlier messages\. They said: "From Seattle/);
});

/** The small slice of the Firestore client the store uses (as in store.test.ts). */
function fakeFirestore() {
  const docs = new Map<string, any>();
  const snap = (path: string) => ({ exists: docs.has(path), data: () => structuredClone(docs.get(path)) });
  return {
    docs,
    doc: (path: string) => ({ path, get: async () => snap(path), set: async (v: any, opt?: any) => { docs.set(path, opt?.merge ? { ...(docs.get(path) || {}), ...v } : structuredClone(v)); } }),
    collection: (path: string) => ({
      add: async (v: any) => { docs.set(`${path}/${docs.size}`, structuredClone(v)); },
      orderBy: () => ({ get: async () => ({ docs: [...docs.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => ({ data: () => docs.get(k) })) }) }),
    }),
    runTransaction: async (fn: any) => fn({ get: (ref: any) => ref.get(), set: (ref: any, v: any) => docs.set(ref.path, structuredClone(v)) }),
  };
}
