// Roadmap #8, the critic score in code (src/curation/critic.js, docs/build-notes/critic.md):
// a 0–1 score per plan set, logged on the run with every part; `npm run rl:report`
// prints it against the rating. No network: recorded responses and stubs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { recordIntake } from '../../lib/run-log.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { criticScore, criticVsRating, honestyItems, pearson, spearman, CRITIC_WEIGHTS } from '../../src/curation/critic.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, never } from './helpers.ts';
import { readSettings } from '../../lib/settings.ts';
import { snapshotResult } from '../../lib/trip.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOKING = { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' };

async function search(opts: { settings?: any; store?: MemoryStore; id?: string; intake?: 'claude' | 'keywords'; routes?: any[] } = {}) {
  const settings = opts.settings || liveSettings();
  const { budget, store } = budgetFor(settings, opts.store);
  const id = opts.id || '00000000-0000-4000-8000-000000000001';
  const intakeId = opts.intake ? await recordIntake(store, { source: opts.intake, usd: 0.001, ms: 900 }, new Date(NOW), () => `00000000-0000-4000-8000-1000000000${id.slice(-2)}`) : undefined;
  const f = fakeFetch(opts.routes || providerRoutes());
  let result: any = null;
  await runSearch(await lisbonBrief(), { intakeId: intakeId || undefined }, {
    settings, budget, store, sources: chooseSources(settings, BOOKING), fetch: f.fn as any, data, now: () => NOW, newId: () => id,
  }, (e: any) => { if (e.type === 'result') result = e.result; });
  return { store, run: (await store.getRun(id))!, result, calls: f.calls };
}

test('(a) Same input, same score: two identical runs, and the engine result vs its JSON snapshot', async () => {
  const a = await search({ intake: 'claude' });
  const b = await search({ intake: 'claude' });
  assert.equal(typeof a.run.critic_score, 'number');
  assert.ok(a.run.critic_score! >= 0 && a.run.critic_score! <= 1);
  assert.deepEqual(a.run.critic, b.run.critic);
  const snap = await a.store.getResult(a.run.id);
  const again = criticScore(snapshotResult(snap!), await lisbonBrief(), { intakeSource: 'claude' });
  assert.deepEqual(again, a.run.critic, 'the share-link snapshot scores the same, so old runs can be scored offline');
  for (let i = 0; i < 3; i++) assert.deepEqual(criticScore(a.result, await lisbonBrief(), { intakeSource: 'claude' }), again);
});

test('(b) Every part is logged on the run with its value and weight; the score is their weighted sum', async () => {
  const { run } = await search({ intake: 'claude' });
  const c = run.critic!;
  assert.equal(c.version, 'critic-v1');
  assert.deepEqual(Object.keys(c.parts).sort(), ['caveats', 'checks', 'honesty', 'intake', 'spread']);
  let sum = 0;
  for (const [k, p] of Object.entries(c.parts)) {
    assert.equal(p.weight, (CRITIC_WEIGHTS as any)[k]);
    assert.ok(p.value >= 0 && p.value <= 1, k);
    sum += p.weight * p.value;
  }
  assert.equal(c.score, Math.round(sum * 1000) / 1000);
  assert.equal(run.critic_score, c.score);
  // The recorded SEA–LIS search: 3 plans that pass every check, Claude read the trip.
  assert.deepEqual([c.parts.checks.value, c.parts.checks.plans, c.parts.intake.value, c.parts.intake.source], [1, 3, 1, 'claude']);
  assert.equal(c.parts.honesty.value, 1);
  assert.equal((c.parts.caveats as any).counts.length, 3);
});

test('Intake source counts: keywords or not linked scores 0.1 lower than Claude', async () => {
  const claude = (await search({ intake: 'claude' })).run.critic_score!;
  const keywords = (await search({ intake: 'keywords' })).run.critic!;
  const none = (await search()).run.critic!;
  assert.equal(keywords.parts.intake.value, 0);
  assert.equal(none.parts.intake.source, null);
  assert.equal(Math.round((claude - keywords.score) * 1000) / 1000, 0.1);
  assert.equal(keywords.score, none.score);
});

test('No plan: checks, caveats and spread are 0; the page must say why (blocking), so honesty is 1', async () => {
  const { run } = await search({ settings: liveSettings({ ITINERA_IGNAV_CALLS_PER_DAY: '0' }), routes: providerRoutes() });
  const c = run.critic!;
  assert.deepEqual([c.parts.checks.value, c.parts.caveats.value, c.parts.spread.value], [0, 0, 0]);
  assert.deepEqual((c.parts.honesty as any).required, ['no_plan_why']);
  assert.equal(c.parts.honesty.value, 1);
  assert.equal(c.score, 0.25);
});

test('Parts on hand-made results: spread is full at 25 %, a missing honesty item lowers the score, closest plans fail checks', () => {
  const plan = (total: number, extra: any = {}) => ({ key: 'x', total, flight: { failures: [], directions: [], bags: { status: 'included' }, price_type: 'live_quote' }, stay: { failures: [], fees_known: true, cancellation: { free: true }, price_type: 'live_quote' }, ...extra });
  const base = { plans: [plan(1000), plan(1250)], notes: [], fewer: [{ key: 'best_located' }] };
  const s = criticScore(base, {}, {});
  assert.equal(s.parts.spread.value, 1);
  assert.equal(criticScore({ ...base, plans: [plan(1000), plan(1100)] }, {}, {}).parts.spread.value, 0.4);
  assert.equal(s.parts.caveats.value, 1, 'no caveat lines');
  // The live check failed but the plans don't say so.
  const quiet = criticScore({ ...base, live: { status: 'failed', source: 'Ignav' } }, {}, {});
  assert.deepEqual((quiet.parts.honesty as any).missing, ['live_failed']);
  assert.ok(quiet.score < s.score);
  const said = criticScore({ ...base, live: { status: 'failed', source: 'Ignav' }, notes: [{ code: 'live_failed', source: 'Ignav' }] }, {}, {});
  assert.equal(said.parts.honesty.value, 1);
  // Fewer than 3 plans with no reason given.
  assert.deepEqual(honestyItems({ ...base, fewer: [] }), [{ id: 'fewer_why', present: false }]);
  // Closest plans (#65): each misses a check, named in its caveats.
  const near = { closest: true, notes: [], plans: [plan(900, { misses: ['F3'], caveats: ['3 h 10 min connection in Paris'] }), plan(950, { misses: ['S1'], caveats: [] })] };
  const n = criticScore(near, {}, {});
  assert.equal(n.parts.checks.value, 0);
  assert.deepEqual((n.parts.honesty as any).missing, ['misses_named']);
});

test('A cached answer (roadmap #1) and a 2-city-shaped result get a critic score too', async () => {
  const settings = liveSettings();
  const store = new MemoryStore();
  await search({ settings, store, id: '00000000-0000-4000-8000-000000000011', intake: 'claude' });
  const hit = await search({ settings, store, id: '00000000-0000-4000-8000-000000000012', intake: 'claude', routes: [never] });
  assert.equal(hit.run.cache, 'hit');
  assert.equal(hit.calls.length, 0);
  assert.equal(typeof hit.run.critic_score, 'number');
  const multi = { multi: true, notes: [{ code: 'multi_one_way', count: 3 }], plans: [
    { key: 'lowest', multi: true, total: 3000, flights: [{ failures: [] }], stays: [{ failures: [], unconfirmed: ['quiet'] }], caveats: [], misses: [] },
    { key: 'fastest', multi: true, total: 3400, flights: [{ failures: [] }], stays: [{ failures: [] }], caveats: ['Only 40 min faster in all'], misses: [] },
  ] };
  const c = criticScore(multi, {}, { intakeSource: 'claude' });
  assert.deepEqual([c.parts.checks.value, c.parts.honesty.value, (c.parts.caveats as any).counts], [1, 1, [1, 1]]);
});

test('Correlation helpers: Pearson and Spearman (ties share a rank); too few pairs give null', () => {
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
  assert.equal(pearson([1, 2, 3], [3, 2, 1]), -1);
  assert.equal(spearman([0.1, 0.5, 0.9], [1, 3, 2]), 0.5);
  assert.equal(spearman([0.2, 0.2, 0.9], [1, 2, 3]), 0.866);
  assert.equal(pearson([1], [1]), null);
  assert.equal(pearson([1, 1], [2, 3]), null, 'no variance');
});

test('Report pairs from the store: only finished, live, rated runs with a score; sample runs counted apart', async () => {
  const store = new MemoryStore();
  const settings = liveSettings();
  await search({ settings, store, id: '00000000-0000-4000-8000-000000000021', intake: 'claude' });
  const sampleSettings = readSettings({});
  await search({ settings: sampleSettings, store, id: '00000000-0000-4000-8000-000000000022', routes: [never] });
  await store.finishRun('00000000-0000-4000-8000-000000000021', { rating: { value: 4, plan_key: null, at: 'x' } });
  await store.finishRun('00000000-0000-4000-8000-000000000022', { rating: { value: 2, plan_key: null, at: 'x' } });
  const rep = criticVsRating(await store.listRuns(50));
  assert.deepEqual([rep.runs, rep.rated, rep.sample_rated, rep.pairs.length], [2, 2, 1, 1]);
  assert.equal(rep.by_rating[4].runs, 1);
  assert.equal(rep.pearson, null, 'one pair is not a correlation');
});

test('(c) npm run rl:report runs on the recorded runs offline (no store, no network)', () => {
  const run = (...a: string[]) => spawnSync(process.execPath, ['scripts/rl-report.mjs', ...a], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH || '' } as any });
  const r = run('--file', 'tests/recorded/runs-rated.json');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Runs 7 · finished 7 · with a critic score 7 · rated 6 \(1 on sample data, left out\)/);
  assert.match(r.stdout, /Pearson 0\.983 · Spearman 1 \(n = 5, too few to trust\)/);
  const j = JSON.parse(run('--file', 'tests/recorded/runs-rated.json', '--json').stdout);
  assert.deepEqual(j.pairs.map((p: any) => p.rating), [5, 4, 2, 3, 1]);
  // With no store configured (memory), it says there is nothing to compare yet.
  const empty = run();
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.stdout, /No live run has both a critic score and a rating yet\./);
});

test('rl:report scores an old run (no critic) from its inline result, without saving it', async () => {
  const { run, result } = await search({ intake: 'claude' });
  const old = { ...run, critic_score: null, critic: null, rating: { value: 5, plan_key: null, at: 'x' }, result: JSON.parse(JSON.stringify(result)) };
  const fs = await import('node:fs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'critic-'));
  const file = path.join(dir, 'runs.json');
  fs.writeFileSync(file, JSON.stringify([old]));
  const r = spawnSync(process.execPath, ['scripts/rl-report.mjs', '--file', file, '--json'], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH || '' } as any });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.pairs[0].critic, run.critic_score);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8'))[0].critic_score, null, 'the file is not changed');
});
