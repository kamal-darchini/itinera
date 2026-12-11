// B4 (#127): "Delete my data" (lib/delete-data.ts) on the memory store and on a fake Firestore client, the confirm
// step, who may, and the public privacy and terms pages (lib/auth.ts). No network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, decide, SESSION_COOKIE } from '../../lib/auth.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { FirestoreStore } from '../../lib/store/firestore.ts';
import { MemoryInvites, FirestoreInvites, DELETED } from '../../lib/invites.ts';
import { deleteUserData, handleDeleteData, canDeleteData, cleanTripIds } from '../../lib/delete-data.ts';
import { writePrefs, readPrefs, profileConfirm } from '../../lib/prefs.ts';
import { changeStars, readStars } from '../../lib/stars.ts';
import { packJson } from '../../lib/trip.ts';
import { capTake } from '../../lib/user-caps.ts';
import type { Store } from '../../lib/store/types.ts';
import type { InviteStore } from '../../lib/invites.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const KEY = 'k'.repeat(48);
const CLIENT = '123456789012-abcdefghijklmnop.apps.googleusercontent.com';
const ANN = 'g.111111111111111111111';
const BOB = 'g.222222222222222222222';
const NOW = Date.parse('2026-12-11T12:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function env(): Promise<Record<string, string>> {
  const h = await hashPassword('pw', 1024);
  return { ITINERA_LOGINS: `kamal:${h} owner\nguest1:${h} guest\nfam:${h}\n`, ITINERA_SESSION_KEY: KEY, ITINERA_GOOGLE_SIGNIN: 'on', ITINERA_GOOGLE_CLIENT_ID: CLIENT };
}

/** A fake of the Firestore client calls the store and invites use: docs, subcollections, where/select, transactions. */
function fakeFirestore() {
  const docs = new Map<string, any>();
  let auto = 0;
  let lock = Promise.resolve();
  const name = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  const docRef = (p: string): any => ({
    path: p, id: name(p),
    get: async () => ({ exists: docs.has(p), id: name(p), data: () => structuredClone(docs.get(p)) }),
    set: async (v: any, opt?: any) => { docs.set(p, opt?.merge ? { ...(docs.get(p) || {}), ...structuredClone(v) } : structuredClone(v)); },
    create: async (v: any) => { if (docs.has(p)) throw Object.assign(new Error('exists'), { code: 6 }); docs.set(p, structuredClone(v)); },
    delete: async () => { docs.delete(p); },
  });
  const query = (col: string, filters: [string, string, any][]): any => ({
    where: (f: string, op: string, v: any) => query(col, [...filters, [f, op, v]]),
    select: () => query(col, filters),
    orderBy: () => query(col, filters),
    limit: () => query(col, filters),
    get: async () => {
      const keys = [...docs.keys()].filter((k) => k.startsWith(col + '/') && !k.slice(col.length + 1).includes('/')).sort();
      const hit = keys.filter((k) => filters.every(([f, op, v]) => {
        const x = f === '__name__' ? name(k) : docs.get(k)?.[f];
        return op === '==' ? x === v : op === '>=' ? x >= v : op === '<' ? x < v : false;
      }));
      return { docs: hit.map((k) => ({ id: name(k), ref: docRef(k), data: () => structuredClone(docs.get(k)) })) };
    },
  });
  return {
    docs,
    doc: docRef,
    collection: (col: string) => ({ ...query(col, []), add: async (v: any) => { docs.set(`${col}/${String(++auto).padStart(4, '0')}`, structuredClone(v)); } }),
    runTransaction: (fn: any) => {
      const run = lock.then(() => fn({ get: (ref: any) => ref.get(), set: (ref: any, v: any, opt?: any) => ref.set(v, opt) }));
      lock = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}

const snap = (runId: string, owner: string | null, body: any) => ({ run_id: runId, checked_at: new Date(NOW).toISOString(), sample: false, relaxations: [], ...(owner ? { owner } : {}), json: packJson(JSON.stringify(body)) });
const run = (n: number, owner: string | null, extra: any = {}) => ({ id: id(n), created_at: new Date(NOW + n).toISOString(), text: `trip ${n}`, status: 'done' as const, sample: false, steps: [{ step: 'flights', status: 'done' as const, ms: 1, at: new Date(NOW).toISOString() }], usd: 0, ...(owner ? { owner } : {}), ...extra });

/** Two members, each with a full set of records; Ann also chats on Bob's trip, and has one legacy run (no owner). */
async function seed(store: Store, invites: InviteStore, e: Record<string, string>) {
  const [c1, c2] = await invites.createCodes(2, 'beta1', NOW);
  await invites.admit(ANN, 'ann@example.com', c1.code, NOW);
  await invites.admit(BOB, 'bob@example.com', c2.code, NOW);
  for (const [u, base] of [[ANN, 1], [BOB, 10]] as const) {
    await store.createRun(run(base, u, { brief_key: 'a'.repeat(63) + String(base % 10) }));
    await store.saveResult(snap(id(base), null, { plans: [] }));
    await store.saveBriefCache({ key: 'a'.repeat(63) + String(base % 10), run_id: id(base), checked_at: new Date(NOW).toISOString() });
    await store.createRun(run(base + 1, u, { version_of: id(base) }));
    await writePrefs(store, u, { theme: 'coastal', home: { city: 'seattle', name: 'Seattle' } });
    await changeStars(store, u, { star: { city: 'lisbon', hotel_id: 'h1', name: 'Hotel One' } }, NOW);
    await store.saveChat({ run_id: id(base), owner: u, at: NOW, updated_at: new Date(NOW).toISOString(), n: 2, json: packJson('[]') });
    await store.saveResult(snap(`picks_${id(base)}_${u}`, u, { run: id(base), owner: u, picks: {} }));
    await store.saveResult(snap(`versions_${id(base)}_${u}`, u, { trip: id(base), owner: u, versions: [{ id: 'v1', run: id(base + 1) }] }));
    await store.saveResult(snap(`askprop_${u}-p`, u, { id: 'p', run_id: id(base) }));
    await profileConfirm(store, u, { key: 'home', value: [{ city: 'seattle', name: 'Seattle' }] }, NOW);
    assert.equal((await capTake(store, u, 'searches', NOW, e)).ok, true);
  }
  // Ann's chat and picks on Bob's trip (a shared link): hers to delete, the trip is Bob's.
  await store.saveChat({ run_id: id(10), owner: ANN, at: NOW, updated_at: new Date(NOW).toISOString(), n: 1, json: packJson('[]') });
  await store.saveResult(snap(`picks_${id(10)}_${ANN}`, null, { run: id(10), owner: ANN, picks: {} })); // legacy: no top-level owner
  // A run from before runs had an owner: found only through the browser's list, and then not deleted (not provably hers).
  await store.createRun(run(5, null));
  await store.saveChat({ run_id: id(5), owner: ANN, at: NOW, updated_at: new Date(NOW).toISOString(), n: 1, json: packJson('[]') });
}

async function bobIntact(store: Store, invites: InviteStore) {
  assert.ok(await store.getRun(id(10)), "Bob's trip stays");
  assert.ok(await store.getRun(id(11)), "Bob's version stays");
  assert.ok(await store.getResult(id(10)), "Bob's share link stays");
  assert.ok(await store.getBriefCache('a'.repeat(63) + '0'), "Bob's cache pointer stays");
  assert.ok(await store.getChat(id(10), BOB), "Bob's chat stays");
  assert.ok(await store.getResult(`picks_${id(10)}_${BOB}`));
  assert.ok(await store.getResult(`versions_${id(10)}_${BOB}`));
  assert.ok(await store.getResult(`askprop_${BOB}-p`));
  assert.equal((await readPrefs(store, BOB))?.theme, 'coastal');
  assert.equal((await readStars(store, BOB)).length, 1);
  assert.equal(await store.getCounter(`member_searches_${BOB}_2026-12-11`), 1);
  const acc = await invites.getAccount(BOB);
  assert.equal(acc?.email, 'bob@example.com');
  const inv = (await invites.listCodes()).find((i) => i.used_by === BOB);
  assert.equal(inv?.used_email, 'bob@example.com');
}

async function annGone(store: Store, invites: InviteStore) {
  assert.equal(await store.getRun(id(1)), null, 'her trip');
  assert.equal(await store.getRun(id(2)), null, 'her version run');
  assert.equal(await store.getResult(id(1)), null, 'her share link');
  assert.equal(await store.getBriefCache('a'.repeat(63) + '1'), null, 'the cache pointer to her trip');
  assert.equal(await store.getChat(id(1), ANN), null);
  assert.equal(await store.getChat(id(10), ANN), null, "her chat on Bob's trip");
  assert.equal(await store.getChat(id(5), ANN), null, 'her chat on a legacy trip');
  assert.equal(await store.getResult(`picks_${id(1)}_${ANN}`), null);
  assert.equal(await store.getResult(`picks_${id(10)}_${ANN}`), null, 'legacy picks found through the trips list');
  assert.equal(await store.getResult(`versions_${id(1)}_${ANN}`), null);
  assert.equal(await store.getResult(`askprop_${ANN}-p`), null);
  assert.equal(await store.getResult(`prefs_${ANN}`), null);
  assert.equal(await store.getResult(`stars_${ANN}`), null);
  assert.equal((await store.ownedIds(ANN)).results.length, 0, 'no record with her as owner (askconf too)');
  assert.equal(await store.getCounter(`member_searches_${ANN}_2026-12-11`), 0);
  assert.equal(await invites.getAccount(ANN), null);
  const inv = (await invites.listCodes()).find((i) => i.used_by === DELETED);
  assert.ok(inv, 'her invite stays spent');
  assert.equal(inv!.used_email, undefined, 'without her email');
  assert.ok(!(await invites.listCodes()).some((i) => i.used_by === ANN));
  assert.ok(await store.getRun(id(5)), 'a run with no owner is not deleted on the browser list alone');
}

for (const [label, make] of [
  ['memory', () => { const s = new MemoryStore(); return { store: s as Store, invites: new MemoryInvites() as InviteStore }; }],
  ['fake Firestore', () => { const db = fakeFirestore(); return { store: new FirestoreStore(db as any) as Store, invites: new FirestoreInvites(db as any) as InviteStore }; }],
] as const) {
  test(`${label}: delete removes every record of the member and nothing of another`, async () => {
    const e = await env();
    const { store, invites } = make();
    await seed(store, invites, e);
    const r = await deleteUserData(store, invites, ANN, [id(10), id(5), 'not-a-run']);
    assert.equal(r.runs, 2);
    assert.equal(r.account, true);
    assert.equal(r.invites, 1);
    assert.ok(r.counters >= 1);
    await annGone(store, invites);
    await bobIntact(store, invites);
    // Again: nothing left, nothing breaks.
    const again = await deleteUserData(store, invites, ANN, []);
    assert.deepEqual([again.runs, again.records, again.account], [0, 0, false]);
  });
}

test('the confirm step is required; guests and owners are not offered it; signed out is 401', async () => {
  const e = await env();
  const store = new MemoryStore();
  const invites = new MemoryInvites();
  await seed(store, invites, e);
  const before = JSON.stringify([...store.results.keys()].sort());
  for (const body of [{}, { confirm: 'yes' }, { confirm: true }, null]) {
    const r = await handleDeleteData(body, ANN, store, invites, e);
    assert.equal(r.status, 400);
    assert.equal(r.body.reason, 'confirm');
  }
  assert.equal(JSON.stringify([...store.results.keys()].sort()), before, 'nothing deleted without the confirm');
  assert.equal((await handleDeleteData({ confirm: 'delete' }, null, store, invites, e)).status, 401);
  assert.equal((await handleDeleteData({ confirm: 'delete' }, 'guest1', store, invites, e)).status, 403);
  assert.equal((await handleDeleteData({ confirm: 'delete' }, 'kamal', store, invites, e)).status, 403);
  assert.equal(canDeleteData('fam', e), true, 'a family username login (member) may');
  assert.equal(canDeleteData(ANN, e), true);
  assert.equal(canDeleteData('guest1', e), false);
  assert.equal(canDeleteData('kamal', e), false);
  const ok = await handleDeleteData({ confirm: 'delete', trips: [id(10)] }, ANN, store, invites, e);
  assert.equal(ok.status, 200);
  await annGone(store, invites);
  await bobIntact(store, invites);
});

test('trip ids from the browser: uuids only, deduped, at most 50', () => {
  assert.deepEqual(cleanTripIds([id(1), id(1), '../x', 7, null]), [id(1)]);
  assert.equal(cleanTripIds(Array.from({ length: 80 }, (_, i) => id(i))).length, 50);
  assert.deepEqual(cleanTripIds('x'), []);
});

test('privacy and terms open without a session, also before sign-in is set up; Your data needs one', async () => {
  const e = await env();
  for (const p of ['/privacy', '/terms']) {
    assert.equal(decide(p, '', null, e).action, 'next', p);
    assert.equal(decide(p, '', null, {}).action, 'next', `${p} with sign-in not set up`);
  }
  assert.equal(decide('/data', '', null, e).action, 'redirect');
  assert.equal(decide('/api/account/delete', '', null, e).action, 'deny');
});

test('the privacy page names what the code does: the cookie, every processor, the log retention, the contact constant', () => {
  const page = fs.readFileSync(path.join(ROOT, 'app/privacy/page.tsx'), 'utf8');
  assert.ok(page.includes(SESSION_COOKIE));
  for (const w of ['Anthropic', 'Ignav', 'LiteAPI', 'Travelpayouts', 'OpenStreetMap', 'Google', 'LOG_RETENTION_DAYS', 'CONTACT_EMAIL', '/data']) assert.ok(page.includes(w), w);
  const terms = fs.readFileSync(path.join(ROOT, 'app/terms/page.tsx'), 'utf8');
  for (const w of ['commission', 'Prices', 'warranty', 'limits', 'end']) assert.ok(terms.includes(w), w);
  const login = fs.readFileSync(path.join(ROOT, 'app/login/page.tsx'), 'utf8');
  assert.ok(login.includes('href="/privacy"') && login.includes('href="/terms"'), 'linked from the sign-in page');
  const shell = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
  assert.ok(shell.includes('href="/privacy"') && shell.includes('href="/data"'), 'linked from the app footer');
  const del = fs.readFileSync(path.join(ROOT, 'app/data/delete-data.tsx'), 'utf8');
  assert.ok(del.includes("can&apos;t be undone"), 'the confirm step says it plainly');
});
