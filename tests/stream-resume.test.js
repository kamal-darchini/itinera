// North-star #6 (reliability): when the search stream drops or goes quiet after the server
// named the run, the page reads the run from the store until it is done and loads its saved
// result: one POST /api/search only, no second (paid) search. Fake streams, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remoteBackend, STREAM_TIMING } from '../src/ui/backend-remote.js';
import { readSettings } from '../lib/settings.ts';

const FAST = { stallMs: 30, pollMs: 1, resumeMs: 300 };
const line = (e) => new TextEncoder().encode(JSON.stringify(e) + '\n');
const trip = { id: 'r1', status: 'done', checked_at: '2026-11-21T10:00:00.000Z', sample: false, brief: {}, result: { plans: [{ key: 'p1' }] }, price_change: { kind: 'same' }, rating_open: false };

/** A stream that sends `events`, then ends as `end` says: 'drop' (rejects), 'done', or 'hang'. */
function streamOf(events, end) {
  let i = 0;
  const state = { cancelled: false };
  return {
    state,
    body: { getReader: () => ({
      read: () => {
        if (i < events.length) return Promise.resolve({ value: line(events[i++]), done: false });
        if (end === 'drop') return Promise.reject(new TypeError('network error'));
        if (end === 'hang') return new Promise(() => {});
        return Promise.resolve({ done: true });
      },
      cancel: async () => { state.cancelled = true; },
    }) },
  };
}

function withFetch(handler, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), method: (init && init.method) || 'GET' }); return handler(String(url), init, calls); };
  return fn(calls).finally(() => { globalThis.fetch = real; });
}
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });

function serve(stream, runs) {
  let polls = 0;
  return (url) => {
    if (url === '/api/search') return { ok: true, status: 200, body: stream.body };
    if (url === '/api/runs/r1') return json(runs[Math.min(polls++, runs.length - 1)]);
    if (url === '/api/runs/r1/trip') return json(trip);
    throw new Error(`unexpected ${url}`);
  };
}

test('NS6: the page waits 30 s on a quiet stream (the server pings every 10 s) and reads a resumed run every 2 s for up to 300 s (round 5)', () => {
  assert.deepEqual(STREAM_TIMING, { stallMs: 30_000, pollMs: 2_000, resumeMs: 300_000 });
  // Kamal, round 5: the page gives up comfortably after the run's own limit (240 s) and the layout that follows.
  assert.ok(STREAM_TIMING.resumeMs >= readSettings({}).timeouts.runMs + 30_000);
  assert.ok(STREAM_TIMING.resumeMs / STREAM_TIMING.pollMs <= 150, 'at most 150 store reads per resume (no provider call)');
});

test('NS6: a dropped stream resumes by run id: polls the run until done, then loads the saved result; one search only', async () => {
  const s = streamOf([{ type: 'run', run_id: 'r1' }, { type: 'ping' }, { type: 'step', step: 'flights', status: 'running' }], 'drop');
  await withFetch(serve(s, [{ status: 'running' }, { status: 'running' }, { status: 'done' }]), async (calls) => {
    const steps = [];
    const res = await remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, { relaxations: [] }, (e) => steps.push(e));
    assert.equal(calls.filter((c) => c.url === '/api/search').length, 1, 'no second search');
    assert.equal(calls.filter((c) => c.url === '/api/runs/r1').length, 3);
    assert.equal(calls.at(-1).url, '/api/runs/r1/trip');
    assert.equal(res.runId, 'r1');
    assert.equal(res.resumed, true);
    assert.deepEqual(res.result.plans, [{ key: 'p1' }]);
    assert.equal(res.now, Date.parse(trip.checked_at));
    assert.deepEqual(res.priceChange, { kind: 'same' }, 'a re-check keeps its price compare');
    assert.deepEqual(steps.map((e) => e.step), ['flights'], 'pings and the run line are not progress');
  });
});

test('NS6: a stream that ends with no result, after naming the run, resumes too', async () => {
  const s = streamOf([{ type: 'run', run_id: 'r1' }], 'done');
  await withFetch(serve(s, [{ status: 'done' }]), async (calls) => {
    const res = await remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, {}, () => {});
    assert.equal(res.runId, 'r1');
    assert.equal(calls.filter((c) => c.url === '/api/search').length, 1);
  });
});

test('NS6: a stream that goes quiet past the stall time is cancelled and the run resumed', async () => {
  const s = streamOf([{ type: 'run', run_id: 'r1' }], 'hang');
  await withFetch(serve(s, [{ status: 'running' }, { status: 'done' }]), async () => {
    const res = await remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, {}, () => {});
    assert.equal(res.runId, 'r1');
    assert.equal(s.state.cancelled, true);
  });
});

test('NS6: a run that failed on the server says so; a drop before the run is named is an error as before (no polling)', async () => {
  const failed = streamOf([{ type: 'run', run_id: 'r1' }], 'drop');
  await withFetch(serve(failed, [{ status: 'failed', error: 'The search took too long.' }]), async () => {
    await assert.rejects(remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, {}, () => {}), /took too long/);
  });
  const early = streamOf([{ type: 'step', step: 'flights', status: 'running' }], 'done');
  await withFetch(serve(early, []), async (calls) => {
    await assert.rejects(remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, {}, () => {}), /ended without a result/);
    assert.deepEqual(calls.map((c) => c.url), ['/api/search']);
  });
});

test('NS6: a resumed run that never finishes gives up after the resume time with a calm line', async () => {
  const s = streamOf([{ type: 'run', run_id: 'r1' }], 'drop');
  await withFetch(serve(s, [{ status: 'running' }]), async (calls) => {
    await assert.rejects(remoteBackend({ sample: false, data: {}, timing: { stallMs: 30, pollMs: 5, resumeMs: 40 } }).search({}, {}, () => {}), /open it from Your trips/);
    assert.equal(calls.filter((c) => c.url === '/api/search').length, 1);
  });
});

test('NS6: a normal stream with pings still returns the streamed result (no store reads)', async () => {
  const s = streamOf([{ type: 'run', run_id: 'r1' }, { type: 'ping' }, { type: 'result', run_id: 'r1', sample: false, now: 5, result: { plans: [] } }], 'done');
  await withFetch(serve(s, []), async (calls) => {
    const res = await remoteBackend({ sample: false, data: {}, timing: FAST }).search({}, {}, () => {});
    assert.equal(res.now, 5);
    assert.equal(res.resumed, undefined);
    assert.deepEqual(calls.map((c) => c.url), ['/api/search']);
  });
});
