// FirestoreStore against a small in-memory fake of the Firestore client calls
// it uses (the emulator can't be downloaded in this sandbox; see build notes
// for running the same code against the real emulator).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FirestoreStore } from '../../lib/store/firestore.ts';
import { MemoryStore } from '../../lib/store/memory.ts';

function fakeFirestore() {
  const docs = new Map<string, any>();
  let lock = Promise.resolve();
  const snap = (path: string) => ({ exists: docs.has(path), data: () => structuredClone(docs.get(path)) });
  const docRef = (path: string) => ({
    path,
    get: async () => snap(path),
    set: async (v: any, opt?: any) => { docs.set(path, opt?.merge ? { ...(docs.get(path) || {}), ...v } : structuredClone(v)); },
  });
  let auto = 0;
  return {
    docs,
    doc: docRef,
    collection: (path: string) => ({
      add: async (v: any) => { docs.set(`${path}/${String(++auto).padStart(4, '0')}`, structuredClone(v)); },
      orderBy: () => ({ get: async () => ({ docs: [...docs.keys()].filter((k) => k.startsWith(path + '/')).sort().map((k) => ({ data: () => docs.get(k) })) }) }),
    }),
    // Transactions run one at a time, like Firestore's serializable transactions.
    runTransaction: (fn: any) => {
      const run = lock.then(() => fn({ get: (ref: any) => ref.get(), set: (ref: any, v: any) => docs.set(ref.path, structuredClone(v)) }));
      lock = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}

for (const [name, make] of [['FirestoreStore (fake client)', () => new FirestoreStore(fakeFirestore() as any)], ['MemoryStore', () => new MemoryStore()]] as const) {
  test(`${name}: incrementIfBelow is a hard cap under concurrency`, async () => {
    const s = make();
    const r = await Promise.all(Array.from({ length: 8 }, () => s.incrementIfBelow('searches_2026-11-16', 1, 5)));
    assert.equal(r.filter((x) => x.ok).length, 5);
    assert.equal(await s.getCounter('searches_2026-11-16'), 5);
    assert.equal(await s.increment('searches_2026-11-16', -2), 3);
  });

  test(`${name}: runs and steps round-trip (the trace)`, async () => {
    const s = make();
    await s.createRun({ id: 'r1', created_at: '2026-11-16T00:00:00Z', status: 'running', sample: true, steps: [], usd: 0 });
    await s.addStep('r1', { step: 'flights', status: 'done', ms: 5, at: '2026-11-16T00:00:01Z' });
    await s.addStep('r1', { step: 'plans', status: 'done', ms: 1, at: '2026-11-16T00:00:02Z', note: undefined });
    await s.finishRun('r1', { status: 'done', ms: 10 });
    const run = await s.getRun('r1');
    assert.deepEqual([run!.status, run!.ms, run!.steps.map((x) => x.step)], ['done', 10, ['flights', 'plans']]);
    assert.equal(await s.getRun('nope'), null);
  });
}
