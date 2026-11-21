// Share link: a finished search keeps its result; GET /api/runs/:id/trip
// (lib/trip.ts readTrip) reopens it from the memory store with no new search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { readTrip, saveSnapshot, snapshotResult, MAX_SNAPSHOT_BYTES } from '../../lib/trip.ts';
import { randomBytes } from 'node:crypto';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, NOW, budgetFor, fakeFetch, lisbonBrief, never } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';

async function sampleSearch(store = new MemoryStore()) {
  const settings = readSettings({}); // no keys: sample data, zero network calls
  const { budget } = budgetFor(settings, store);
  const f = fakeFetch([never]);
  const events: any[] = [];
  let n = 0;
  await runSearch(await lisbonBrief(), { relaxations: [] }, {
    settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => ID,
  }, (e) => events.push(e));
  return { store, events, calls: f.calls };
}

test('Share: a finished search reopens from the store with the same plans, its checked time and no call', async () => {
  const { store, events, calls } = await sampleSearch();
  const shown = events.find((e) => e.type === 'result');
  assert.equal(shown.run_id, ID);
  const before = await store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`);
  const r = await readTrip(store, ID);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.result.plans.map((p: any) => [p.key, p.total]), shown.result.plans.map((p: any) => [p.key, p.total]));
  assert.deepEqual(Object.keys(r.body.result.stays_by_window), Object.keys(shown.result.stays_by_window));
  assert.equal(r.body.brief.destination.value, 'lisbon');
  assert.equal(r.body.sample, true);
  assert.deepEqual(r.body.relaxations, []);
  assert.ok(Date.parse(r.body.checked_at) >= NOW && Date.parse(r.body.checked_at) < NOW + 1000);
  // Reading is free: no network, and the daily search counter doesn't move.
  assert.equal(calls.length, 0);
  assert.equal(await store.getCounter(`searches_${new Date(NOW).toISOString().slice(0, 10)}`), before);
});

test('Share: missing, unfinished, failed and unkept runs answer with a reason, not a result', async () => {
  const store = new MemoryStore();
  assert.deepEqual((await readTrip(store, 'nope')).status, 404);
  assert.deepEqual((await readTrip(store, ID)).body.reason, 'missing');
  const base = { created_at: new Date(NOW).toISOString(), sample: true, steps: [], usd: 0 };
  await store.createRun({ ...base, id: ID, status: 'running' });
  assert.deepEqual([(await readTrip(store, ID)).status, (await readTrip(store, ID)).body.reason], [409, 'unfinished']);
  await store.finishRun(ID, { status: 'failed' });
  assert.equal((await readTrip(store, ID)).body.reason, 'failed');
  await store.finishRun(ID, { status: 'done' });
  assert.equal((await readTrip(store, ID)).body.reason, 'not_kept');
});

test('Share: a result too big for one Firestore document is not kept, and the run still works', async () => {
  const store = new MemoryStore();
  // Random text barely compresses, so it stays over the limit once gzipped.
  const big = { plans: [], pad: randomBytes(MAX_SNAPSHOT_BYTES).toString('base64') };
  assert.equal(await saveSnapshot(store, ID, big, { checkedAt: NOW, sample: false }), false);
  assert.equal(await store.getResult(ID), null);
  assert.equal(await saveSnapshot(store, ID, { plans: [] }, { checkedAt: NOW, sample: false, relaxations: ['nonstop_off'] }), true);
  assert.deepEqual((await store.getResult(ID))!.relaxations, ['nonstop_off']);
});

test('Share: a 1 MB result of the 200-hotel kind (repetitive JSON) is kept gzipped and reads back the same (live bug, rev 00052+)', async () => {
  const store = new MemoryStore();
  const stays = Array.from({ length: 1800 }, (_, i) => ({ id: `liteapi:${i}`, name: `Hotel ${i % 200}`, total: 500 + i, review: { score10: 8.5, count: 1200 }, cancellation: { free: i % 2 === 0 }, description: 'A calm hotel near the river with views over the old town. '.repeat(10) }));
  const result = { plans: [], stays };
  assert.ok(JSON.stringify(result).length > 1_000_000);
  assert.equal(await saveSnapshot(store, ID, result, { checkedAt: NOW, sample: false }), true);
  const snap = (await store.getResult(ID))!;
  assert.ok(snap.json.startsWith('gz:') && snap.json.length < MAX_SNAPSHOT_BYTES);
  assert.deepEqual(snapshotResult(snap), result);
  assert.deepEqual(snapshotResult({ ...snap, json: JSON.stringify({ old: true }) }), { old: true }, 'old plain-JSON snapshots still read');
});
