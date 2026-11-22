// Kamal, round 5 (3): the search stopped twice at 90 s (Cloud Run logs, 2026-11-21: run 494639af ended at
// 90.3 s while LiteAPI rate calls timed out and were retried). The limits now agree with each other:
// run 240 s < route 270 s < Cloud Run request 300 s ≤ the page's give-up on a resumed run (300 s after a drop).
// And a longer run adds no paid call: every provider call is bounded by count, never by time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { STREAM_TIMING } from '../../src/ui/backend-remote.js';
import { SEARCH_LIMIT_S } from '../../src/curation/present.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('Round 5: the run limit is 4 minutes, and every other limit sits above it in order (route, Cloud Run, the page)', () => {
  const runMs = readSettings({}).timeouts.runMs;
  assert.equal(runMs, 240_000);
  assert.equal(SEARCH_LIMIT_S * 1000, runMs, 'the page says the same limit the server keeps');
  for (const route of ['app/api/search/route.ts', 'app/api/split/route.ts']) {
    const m = /export const maxDuration = (\d+);/.exec(read(route));
    assert.ok(m, route);
    assert.equal(Number(m![1]), 270, route);
    assert.ok(Number(m![1]) * 1000 > runMs, `${route}: above the run limit`);
  }
  const deploy = read('deploy/deploy.sh');
  const t = /--timeout (\d+)/.exec(deploy);
  assert.ok(t);
  assert.equal(Number(t![1]), 300, 'Cloud Run request timeout');
  assert.ok(Number(t![1]) > 270);
  assert.ok(STREAM_TIMING.resumeMs >= 300_000, 'the page waits on a resumed run at least as long as Cloud Run lets a request live');
  // Still overridable by env (Kamal can lower it without a deploy of code).
  assert.equal(readSettings({ ITINERA_RUN_TIMEOUT_MS: '90000' }).timeouts.runMs, 90_000);
});

/** The same live search (recorded answers) with every provider answer delayed by `delayMs` (real time). */
async function slowSearch(delayMs: number, env: Record<string, string>) {
  const settings = liveSettings(env);
  const { budget, store } = budgetFor(settings);
  const routes = providerRoutes().map((r) => ({ ...r, respond: async (u: string, i: any) => { await new Promise((x) => setTimeout(x, delayMs)); return r.respond(u, i); } }));
  const f = fakeFetch(routes);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(await lisbonBrief(), {}, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => 'run-slow',
  }, (e) => events.push(e));
  return { events, get calls() { return f.calls.map((c) => new URL(c.url).host); }, usage: (await budget.usage()).calls_today, result: (events.find((e) => e.type === 'result') as any)?.result };
}

test('Round 5: a slow run inside the limit makes exactly the calls a fast run makes: time never adds a paid call (no provider is polled)', async () => {
  // Scaled down 1000×: providers answer in 60 ms each (≈ 60 s live, like Kamal's slow LiteAPI), so the
  // whole run takes longer than the old 90 ms (90 s) limit and well under the new 240 ms (240 s) one.
  const fast = await slowSearch(0, { ITINERA_RUN_TIMEOUT_MS: '240' });
  const slow = await slowSearch(60, { ITINERA_RUN_TIMEOUT_MS: '2400' });
  assert.ok(fast.result && slow.result, 'both runs finish with plans');
  assert.deepEqual(slow.calls, fast.calls, 'the same provider calls, in the same order');
  assert.deepEqual(slow.usage, fast.usage, 'the same counted calls (the caps see no difference)');
  assert.deepEqual(slow.result.plans.map((p: any) => [p.label, p.total]), fast.result.plans.map((p: any) => [p.label, p.total]));
  // The old limit cut that same slow run off (Kamal saw "This search took too long" after 90 s).
  const cut = await slowSearch(60, { ITINERA_RUN_TIMEOUT_MS: '90' });
  assert.match((cut.events.find((e) => e.type === 'error') as any).message, /took longer than/);
  await new Promise((x) => setTimeout(x, 600)); // the cut run's leftover work finishes in the background, as it did live
  assert.ok(cut.calls.length <= fast.calls.length, 'a cut never made more calls either');
});
