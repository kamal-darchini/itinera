// The Ask eval runner (evals/, decision #123): in scripted mode ($0, no network) every case
// scores 100% on every dimension, and a grader really fails when the expectation is wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runEvals, loadGraders } from '../../evals/run.ts';
import { runCase, loadDataset } from '../../evals/harness/chat.ts';
import { scripted } from '../../evals/adapters/scripted.ts';

test('eval runner, scripted: every case passes every dimension, cost $0, prompt hashed', async () => {
  const r = await runEvals({ mode: 'scripted', runs: 1, write: false, print: false });
  const fails = r.results.flatMap((c: any) => Object.entries<any>(c.dimensions).flatMap(([d, v]) => v.runs.filter((g: any) => g.score < 1).map((g: any) => `case ${c.id} ${d}: ${g.reason}`)));
  assert.deepEqual(fails, []);
  assert.equal(r.cases, loadDataset().cases.length);
  for (const [d, v] of Object.entries(r.dimensions)) assert.equal(v.pass_rate, 1, d);
  assert.equal(r.overall, 1);
  assert.equal(r.usd, 0);
  assert.match(r.prompt_hash, /^[0-9a-f]{12}$/);
  assert.ok(r.model);
});

test('eval runner: a wrong expectation fails its dimension with a reason; live mode is not enabled yet', async () => {
  const fx = loadDataset();
  const c = fx.cases[0];
  const run = await runCase(c, scripted, fx.pages);
  const byDim = Object.fromEntries((await loadGraders()).map((g) => [g.dimension, g]));
  assert.equal(byDim.tools.grade({ c, expect: c.expect, run })!.score, 1);
  const bad = byDim.tools.grade({ c, expect: { ...c.expect, tools: ['get_hotel'] }, run })!;
  assert.equal(bad.score, 0);
  assert.match(bad.reason, /expected \["get_hotel"\]/);
  assert.equal(byDim.cites.grade({ c, expect: { ...c.expect, cites: ['lis-nope'] }, run })!.score, 0);
  await assert.rejects(runEvals({ mode: 'live', write: false, print: false }), /not enabled/);
});
