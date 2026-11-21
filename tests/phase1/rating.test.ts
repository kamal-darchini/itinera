// Roadmap #7, rating from the page (lib/run-log.ts rateRun, ITINERA_RATING_OPEN):
// the page may rate without the admin token only while the flag is on; rating and
// chosen_plan are logged on the run; npm run rl:report reads both. Stubs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { rateRun, metricsFromRuns } from '../../lib/run-log.ts';
import { readSettings, publicStatus } from '../../lib/settings.ts';
import { criticVsRating } from '../../src/curation/critic.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = '00000000-0000-4000-8000-0000000000a1';
const AT = new Date(NOW);

async function finishedRun(id = ID, settings = liveSettings()) {
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  await runSearch(await lisbonBrief(), {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW, newId: () => id }, () => {});
  return { store, run: (await store.getRun(id))! };
}

test('ITINERA_RATING_OPEN: off unless exactly "true"; shown in health', () => {
  assert.equal(readSettings({}).ratingOpen, false);
  assert.equal(readSettings({ ITINERA_RATING_OPEN: '1' }).ratingOpen, false);
  assert.equal(readSettings({ ITINERA_RATING_OPEN: 'true' }).ratingOpen, true);
  assert.equal(publicStatus(readSettings({ ITINERA_RATING_OPEN: 'true' })).rating_open, true);
});

test('Without the flag the token is still required; with it the page may rate, but not cross-site', async () => {
  const { store } = await finishedRun();
  // Off: as before (no token set → 403, a wrong or missing token → 401).
  assert.equal((await rateRun(store, null, ID, null, { rating: 4 }, AT)).status, 403);
  assert.equal((await rateRun(store, 'tok', ID, null, { rating: 4 }, AT)).status, 401);
  assert.equal((await rateRun(store, 'tok', ID, null, { rating: 4 }, AT, { open: false, fetchSite: 'same-origin' })).status, 401);
  assert.equal((await store.getRun(ID))!.rating, null);
  // On: the page (same-origin, no token) may rate.
  const ok = await rateRun(store, null, ID, null, { rating: 4 }, AT, { open: true, fetchSite: 'same-origin' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.rating, { value: 4, plan_key: null, at: AT.toISOString() });
  // On, but a browser says the request came from another site: refused.
  assert.equal((await rateRun(store, null, ID, null, { rating: 1 }, AT, { open: true, fetchSite: 'cross-site' })).status, 403);
  assert.equal((await store.getRun(ID))!.rating!.value, 4);
  // The token still works when the flag is on.
  assert.equal((await rateRun(store, 'tok', ID, 'Bearer tok', { rating: 5 }, AT, { open: true, fetchSite: 'cross-site' })).status, 200);
});

test('Rating and chosen plan: each tap on its own, the other kept; "none" is a choice; bad input is refused', async () => {
  const { store, run } = await finishedRun();
  const open = { open: true, fetchSite: 'same-origin' };
  const keys = (run.plans as any[]).map((p) => p.key);
  assert.ok(keys.includes('fastest'));
  await rateRun(store, null, ID, null, { rating: 3 }, AT, open);
  let r = (await store.getRun(ID))!;
  assert.deepEqual([r.rating!.value, r.chosen_plan], [3, null]);
  const c = await rateRun(store, null, ID, null, { chosen_plan: 'fastest' }, AT, open);
  assert.equal(c.status, 200);
  r = (await store.getRun(ID))!;
  assert.deepEqual([r.rating!.value, r.rating!.plan_key, r.chosen_plan], [3, 'fastest', 'fastest']);
  await rateRun(store, null, ID, null, { chosen_plan: 'none' }, AT, open);
  r = (await store.getRun(ID))!;
  assert.deepEqual([r.rating!.value, r.chosen_plan], [3, 'none']);
  await rateRun(store, null, ID, null, { rating: 5 }, AT, open);
  assert.deepEqual([(await store.getRun(ID))!.rating!.value, (await store.getRun(ID))!.chosen_plan], [5, 'none']);
  for (const bad of [{}, { rating: 6 }, { chosen_plan: 'nope' }, { chosen_plan: 3 }, { plan_key: 'none' }]) {
    assert.equal((await rateRun(store, null, ID, null, bad, AT, open)).status, 400, JSON.stringify(bad));
  }
  // A choice before any rating: logged, rating stays empty.
  const other = await finishedRun('00000000-0000-4000-8000-0000000000a2');
  await rateRun(other.store, null, '00000000-0000-4000-8000-0000000000a2', null, { chosen_plan: 'cheapest' }, AT, open);
  const o = (await other.store.getRun('00000000-0000-4000-8000-0000000000a2'))!;
  assert.deepEqual([o.rating, o.chosen_plan], [null, 'cheapest']);
  // rl and cost are never touched.
  assert.deepEqual([r.rl, r.cost], [run.rl, run.cost]);
});

test('Sample runs can be rated and stay marked sample; the report leaves them out of the pairs', async () => {
  const s = readSettings({ ITINERA_RATING_OPEN: 'true' });
  const { store } = await finishedRun('00000000-0000-4000-8000-0000000000a3', s);
  const ok = await rateRun(store, null, '00000000-0000-4000-8000-0000000000a3', null, { rating: 2, chosen_plan: 'none' }, AT, { open: true });
  assert.equal(ok.status, 200);
  const r = (await store.getRun('00000000-0000-4000-8000-0000000000a3'))!;
  assert.deepEqual([r.sample, r.rating!.value, r.chosen_plan], [true, 2, 'none']);
  const rep = criticVsRating([r]);
  assert.deepEqual([rep.rated, rep.sample_rated, rep.pairs.length, rep.chosen], [1, 1, 0, {}]);
});

test('npm run rl:report reads rating and chosen_plan (per run and in total); metrics count the choices', async () => {
  const { store } = await finishedRun();
  const open = { open: true, fetchSite: 'same-origin' };
  await rateRun(store, null, ID, null, { rating: 4 }, AT, open);
  await rateRun(store, null, ID, null, { chosen_plan: 'fastest' }, AT, open);
  const a = (await store.getRun(ID))!;
  const b = { ...a, id: '00000000-0000-4000-8000-0000000000b2', created_at: '2026-11-17T00:00:00.000Z', rating: { value: 2, plan_key: null, at: 'x' }, chosen_plan: 'none' };
  const c = { ...a, id: '00000000-0000-4000-8000-0000000000b3', created_at: '2026-11-18T00:00:00.000Z', rating: null, chosen_plan: 'fastest' };
  const rep = criticVsRating([a, b, c]);
  assert.deepEqual(rep.pairs.map((p: any) => [p.rating, p.chosen_plan]), [[4, 'fastest'], [2, 'none']]);
  assert.deepEqual(rep.chosen, { fastest: 2, none: 1 });
  assert.deepEqual(metricsFromRuns([a, b, c] as any).chosen_plan, { fastest: 2, none: 1 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rating-'));
  const file = path.join(dir, 'runs.json');
  fs.writeFileSync(file, JSON.stringify([a, b, c]));
  const out = spawnSync(process.execPath, ['scripts/rl-report.mjs', '--file', file], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ITINERA_STORE: 'memory' } });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /Which would you book: fastest 2 · none of these 1/);
  assert.match(out.stdout, /would book/);
  assert.match(out.stdout, new RegExp(`${ID}\\s+\\S+\\s+4\\s+fastest`));
});
