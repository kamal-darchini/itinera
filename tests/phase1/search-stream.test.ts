// North-star #6 (reliability): the search stream keeps the line busy (a ping every 10 s),
// names the run as soon as it is stored, and never lets a browser that went away stop the run.
// Fake timers and stubbed providers only: no paid call.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { searchStream, PING_MS } from '../../lib/search-stream.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const decode = (chunks: Uint8Array[]) => new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c)))).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

async function drain(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) { const { value, done } = await reader.read(); if (value) chunks.push(value); if (done) return decode(chunks); }
}

test('NS6: a ping every 10 s while the run works, none after it ends', async () => {
  assert.equal(PING_MS, 10_000);
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    let finish!: () => void;
    const stream = searchStream(async (send) => {
      send({ type: 'step', step: 'flights', status: 'running' });
      await new Promise<void>((r) => { finish = r; });
      send({ type: 'result', run_id: 'r1' });
    });
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    chunks.push((await reader.read()).value!);
    mock.timers.tick(9_999);
    mock.timers.tick(1); // 10 s of quiet: one ping
    chunks.push((await reader.read()).value!);
    mock.timers.tick(10_000);
    chunks.push((await reader.read()).value!);
    finish();
    for (;;) { const { value, done } = await reader.read(); if (value) chunks.push(value); if (done) break; }
    mock.timers.tick(60_000); // the timer is gone: nothing more is sent, nothing throws
    assert.deepEqual(decode(chunks).map((e) => e.type), ['step', 'ping', 'ping', 'result']);
  } finally {
    mock.timers.reset();
  }
});

test('NS6: a browser that goes away does not stop the run; later sends are dropped quietly', async () => {
  let finish!: () => void;
  let finished = false;
  let threw = false;
  const done = new Promise<void>((r) => { finish = r; });
  const ran = { p: null as Promise<void> | null };
  const stream = searchStream(async (send) => {
    ran.p = (async () => {
      await done;
      try { send({ type: 'step', step: 'stays', status: 'running' }); send({ type: 'result', run_id: 'r1' }); } catch { threw = true; }
      finished = true;
    })();
    await ran.p;
  }, { pingMs: 0 });
  const reader = stream.getReader();
  await reader.cancel(); // the stream dropped on the way
  finish();
  await ran.p;
  assert.equal(finished, true, 'the run went on to the end');
  assert.equal(threw, false, 'sending after the drop never throws into the run');
});

test('NS6: a run that throws still ends the stream with one error line', async () => {
  const errors: unknown[] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => { errors.push(a); };
  try {
    const events = await drain(searchStream(async () => { throw new Error('boom'); }, { pingMs: 0 }));
    assert.deepEqual(events, [{ type: 'error', run_id: null, message: 'The search failed unexpectedly.' }]);
  } finally {
    console.error = real;
  }
});

test('NS6: the run is named on the stream as soon as it is stored, before any progress', async () => {
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  let n = 0;
  const seenAtOnRun: any[] = [];
  const brief = await lisbonBrief();
  const events = await drain(searchStream(async (send) => {
    await runSearch(brief, { onRun: (id) => { seenAtOnRun.push(store.getRun(id)); send({ type: 'run', run_id: id }); } }, {
      settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data,
      now: () => NOW + (n++), newId: () => '11111111-2222-3333-4444-555555555555',
    }, send);
  }, { pingMs: 0 }));
  const types = events.map((e) => e.type);
  assert.equal(types[0], 'run');
  assert.equal(events[0].run_id, '11111111-2222-3333-4444-555555555555');
  assert.ok(types.indexOf('run') < types.indexOf('step') && types.includes('result'));
  assert.equal(types.filter((t) => t === 'run').length, 1);
  const atOnRun = await seenAtOnRun[0];
  assert.equal(atOnRun.status, 'running', 'GET /api/runs/<id> finds the run from the moment the page learns its id');
  assert.equal((await store.getRun('11111111-2222-3333-4444-555555555555'))!.status, 'done');
});
