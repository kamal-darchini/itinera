// MEM-1: a search at real size stays far inside the heap, and a run whose process died is failed, not waited on.
// Rev 00232–00241 died "JavaScript heap out of memory" in JSON.parse of LiteAPI's rates answers (Lisbon, 2 windows
// × 200 hotels): each answer was read whole and every hotel's raw rates were kept until the window ended (about
// 4.5 KB of heap per rate; 40,000 rates ≈ 200 MB). Now each hotel is read, mapped to its stays and let go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JsonItems, readItems } from '../../lib/json-items.ts';
import { liteapiStays, RATES_LIMITS } from '../../lib/providers/liteapi.ts';
import { deadRun, settleRun, BOOT, DIED_TEXT, QUIET_MS, GRACE_MS } from '../../lib/run-alive.ts';
import { heapTight } from '../../lib/mem.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { heavyFetch } from './stubs/heavy-search.ts';
import { data, NOW, liveSettings, budgetFor, lisbonBrief } from './helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const enc = new TextEncoder();
const streamOf = (parts: string[]) => new ReadableStream<Uint8Array>({ pull(c) { const p = parts.shift(); if (p === undefined) c.close(); else c.enqueue(enc.encode(p)); } });

test('MEM-1 · 5 searches in a row at real size (2 windows × 200 hotels × 100 rates) finish under a 96 MB heap, peak < 150 MB, no growth', () => {
  // Today's code before MEM-1 dies here ("Reached heap limit"), as rev 00232–00241 did on Cloud Run's ~256 MB heap.
  const r = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=96', path.join(HERE, 'stubs', 'heavy-search.ts'), '5', '100'], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1048576 });
  assert.equal(r.status, 0, `the searches died: ${String(r.stderr).split('\n').filter((l) => /FATAL|heap|Error/.test(l)).slice(0, 3).join(' | ')}`);
  const out = JSON.parse(String(r.stdout).split('\n').filter((l) => l.startsWith('{"heap')).pop()!);
  assert.equal(out.runs.length, 5);
  for (const run of out.runs) {
    assert.equal(run.status, 'done');
    assert.equal(run.windows, 2);
    assert.equal(run.rate_entries, 40000, 'every rate read');
    assert.ok(run.stays > 500 && run.plans > 0 && run.hotels_shown > 0, 'travelers get the same hotels and plans');
    assert.ok(run.peak_mb < 150, `peak ${run.peak_mb} MB`);
  }
  assert.ok(out.runs.every((x: any) => x.stays === out.runs[0].stays), 'the same stays every time');
  const live = out.runs.map((x: any) => x.live_mb);
  assert.ok(live[4] - live[0] <= 4, `live heap after each search ${live.join(', ')} MB: no build-up`);
  // One memory line per search, counts only (no trip text).
  const lines = String(r.stdout).split('\n').filter((l) => / memory: peak_heap_mb=\d+ /.test(l));
  assert.equal(lines.length, 5);
  assert.match(lines[0], /windows=2 rate_hotels=400 rate_entries=40000 rates_mb=[\d.]+ stays=\d+ ms=\d+$/);
  assert.ok(!lines.some((l) => /Lisbon|Seattle|adults/i.test(l)));
});

test('MEM-1 · JsonItems: elements of the named array only, whatever the chunk borders; strings with brackets, quotes and escapes', () => {
  const body = JSON.stringify({ note: 'x [y] {z}', data: [{ a: 1, s: 'he said "}]" \\ ok', n: [1, [2, { b: '{' }]] }, { a: 2, s: 'é ☃' }, [3]], more: { data: [{ a: 99 }] }, tail: ']' });
  const want = JSON.parse(body).data;
  for (const size of [1, 2, 3, 7, 64, body.length]) {
    const got: any[] = [];
    const p = new JsonItems('data', (v) => got.push(v));
    for (let i = 0; i < body.length; i += size) p.push(body.slice(i, i + size));
    assert.deepEqual(got, want, `chunks of ${size}`);
    assert.equal(p.items, 3);
  }
  const skip: any[] = [];
  const p = new JsonItems('data', (v) => skip.push(v), 20);
  p.push(JSON.stringify({ data: [{ a: 1 }, { big: 'x'.repeat(50) }, { a: 3 }] }));
  assert.deepEqual(skip, [{ a: 1 }, { a: 3 }], 'a too-big element is skipped, never parsed');
  assert.equal(p.skipped, 1);
});

test('MEM-1 · readItems: cut by size or by the heap guard keeps what was read; a split UTF-8 character survives', async () => {
  const parts = ['{"data":[', '{"a":1},', '{"a":2},', '{"a":3}', ']}'];
  const seen: any[] = [];
  const bytes = await readItems(streamOf([...parts]), 'data', (v) => seen.push(v), { maxBytes: 20 });
  assert.equal(bytes.cut, 'bytes');
  assert.ok(seen.length >= 1 && seen.length < 3);
  let n = 0;
  const mem = await readItems(streamOf([...parts]), 'data', () => { n++; }, { stop: () => n >= 2 });
  assert.deepEqual([mem.cut, mem.items], ['memory', 2]);
  const snow = enc.encode('{"data":[{"s":"☃"}]}');
  const split = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(snow.slice(0, 15)); c.enqueue(snow.slice(15)); c.close(); } });
  const got: any[] = [];
  await readItems(split, 'data', (v) => got.push(v));
  assert.deepEqual(got, [{ s: '☃' }]);
  assert.equal(heapTight(0.8, 90, 100), true);
  assert.equal(heapTight(0.8, 70, 100), false);
});

const WIN = { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: '2027-10-05' };
async function stays(fetchFn: any, timeoutMs = 5000) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const stats: any[] = [];
  const list = await liteapiStays('k', 'https://stays.example/h/{hotelId}').search(await lisbonBrief(), WIN,
    { budget, fetch: fetchFn, timeoutMs, now: NOW, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 200 }, onStats: (s) => stats.push(s) } as any);
  return { list, st: stats[0] };
}

test('MEM-1 · the LiteAPI adapter: the same stays read item by item as read whole; counts kept', async () => {
  const streamed = await stays(heavyFetch({ perHotel: 12, hotels: 120 }).fn);
  const whole = heavyFetch({ perHotel: 12, hotels: 120 });
  const noBody = async (u: string, i: any) => { const r: any = await whole.fn(u, i); return { ok: r.ok, status: r.status, headers: r.headers, json: () => r.json(), text: () => r.text() }; };
  const parsed = await stays(noBody);
  assert.deepEqual(streamed.list, parsed.list);
  assert.ok(streamed.list.length >= 120 && streamed.list.length <= 240, 'the cheapest and the cheapest refundable per hotel, as before');
  assert.deepEqual([streamed.st.rate_calls, streamed.st.rate_hotels, streamed.st.rate_entries], [3, 120, 1440]);
  assert.ok(streamed.st.rates_mb > 0 && !streamed.st.rates_cut);
});

test('MEM-1 · a rates answer past its size guard, or a later one that times out twice, keeps the hotels priced: the search finishes', async () => {
  const keep = { ...RATES_LIMITS };
  try {
    RATES_LIMITS.maxBytes = 1.5 * 1048576; // the first answer (50 hotels × 12 rates ≈ 2 MB) is cut part way
    const cut = await stays(heavyFetch({ perHotel: 12, hotels: 120 }).fn);
    assert.equal(cut.st.rates_cut, 'bytes');
    assert.equal(cut.st.rate_calls, 1, 'no later batch asked once cut');
    assert.ok(cut.list.length > 0 && cut.st.rate_hotels < 50);
  } finally { Object.assign(RATES_LIMITS, keep); }
  const heavy = heavyFetch({ perHotel: 4, hotels: 120 });
  let rates = 0;
  const slow = async (u: string, init: any) => {
    if (u.endsWith('/hotels/rates') && ++rates >= 2) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    return heavy.fn(u, init);
  };
  const r = await stays(slow, 60);
  assert.equal(r.st.rates_cut, 'time');
  assert.equal(r.st.rate_hotels, 50, 'the first batch kept');
  assert.equal(new Set(r.list.map((x: any) => x.hotel_id)).size, 50);
});

test('MEM-1 · a run left running by a process that died is failed on read (once, no call); a live one is left alone', async () => {
  const runMs = 240_000;
  const t0 = Date.parse('2026-11-25T06:43:26Z');
  const run: any = { id: '00000000-0000-4000-8000-00000000d1ed', created_at: new Date(t0).toISOString(), status: 'running', sample: false, steps: [{ step: 'flights', status: 'done', ms: 1, at: new Date(t0 + 3000).toISOString() }], usd: 0, boot: 'gone-process', revision: 'itinera-00242' };
  const o = (now: number, boot = 'new-process', revision: string | null = 'itinera-00242') => ({ now, runMs, boot, revision });
  assert.equal(deadRun(run, o(t0 + 3000 + QUIET_MS - 1)), null, 'quiet for less than QUIET_MS: may still be working');
  assert.equal(deadRun(run, o(t0 + 3000 + QUIET_MS + 1)), 'process_gone');
  assert.equal(deadRun(run, o(t0 + 3000 + QUIET_MS + 1, 'gone-process')), null, 'its own process is alive');
  assert.equal(deadRun(run, o(t0 + 3000 + QUIET_MS + 1, 'new-process', 'itinera-00243')), null, 'another revision may still be finishing it');
  assert.equal(deadRun(run, o(t0 + runMs + GRACE_MS + 1, 'gone-process', 'x')), 'past_limit');
  assert.equal(deadRun({ ...run, status: 'done' }, o(t0 + 10 * runMs)), null);
  const store = new MemoryStore();
  await store.createRun({ ...run, boot: 'gone-process', revision: process.env.K_REVISION || null });
  const seen = await settleRun(store, await store.getRun(run.id), { now: t0 + runMs + GRACE_MS + 1, runMs });
  assert.equal(seen!.status, 'failed');
  assert.equal(seen!.error, DIED_TEXT);
  const kept = (await store.getRun(run.id))!;
  assert.deepEqual([kept.status, (kept as any).died], ['failed', 'past_limit'], 'marked in the store, so every reader sees it');
});

test('MEM-1 · a search records the process running it; its memory line has counts only', async () => {
  const settings = liveSettings({ ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' });
  const { budget, store } = budgetFor(settings);
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: heavyFetch({ perHotel: 3, hotels: 60 }).fn as any, data, now: () => NOW, newId: () => '00000000-0000-4000-8000-0000000000e1' }, () => {});
  } finally { console.log = log; }
  const run: any = await store.getRun('00000000-0000-4000-8000-0000000000e1');
  assert.equal(run.status, 'done');
  assert.equal(run.boot, BOOT);
  const mem = lines.filter((l) => l.includes(' memory: '));
  assert.equal(mem.length, 1);
  assert.match(mem[0], /^\[run 00000000-0000-4000-8000-0000000000e1\] memory: peak_heap_mb=\d+ heap_mb=\d+ heap_limit_mb=\d+ rss_mb=\d+ windows=2 rate_hotels=120 rate_entries=360 rates_mb=[\d.]+ stays=\d+ ms=\d+$/);
});
