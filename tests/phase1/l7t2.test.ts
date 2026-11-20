// L7-T2 (decision #54): the run log. Every run records its team configuration
// and propensity, its cost by source, empty critic score and rating, the
// thresholds it used and a §6 summary; a private API sets the rating later.
// Recorded provider responses only; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readSettings } from '../../lib/settings.ts';
import { pickTeamConfig, rateRun, recordIntake, metricsFromRuns, thresholdsUsed } from '../../lib/run-log.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief } from './helpers.ts';

const ID = '11111111-2222-4333-8444-555555555555';
async function search(routes = providerRoutes(), opts: any = {}, id = ID) {
  const settings = liveSettings();
  const { budget, store } = opts.store ? { budget: budgetFor(settings, opts.store).budget, store: opts.store } : budgetFor(settings);
  const f = fakeFetch(routes);
  let n = 0;
  const events: any[] = [];
  await runSearch(opts.brief || await lisbonBrief(), { relaxations: opts.relaxations, intakeId: opts.intakeId }, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data,
    now: () => NOW + 10 * (n++), newId: () => id,
  }, (e) => events.push(e));
  return { store, run: (await store.getRun(id))!, events };
}

test('L7-T2: one fixed arm → propensity 1; a weighted pick reports the probability it had', () => {
  assert.deepEqual(pickTeamConfig(), { team_config: 'v0-code-pipeline', propensity: 1, policy: 'fixed' });
  const arms = [{ id: 'a', weight: 3 }, { id: 'b', weight: 1 }];
  assert.deepEqual(pickTeamConfig(() => 0.1, arms), { team_config: 'a', propensity: 0.75, policy: 'weighted_random' });
  assert.deepEqual(pickTeamConfig(() => 0.9, arms), { team_config: 'b', propensity: 0.25, policy: 'weighted_random' });
});

test('L7-T2: a live-shaped run records rl, cost by source, empty critic and rating, the thresholds used and a §6 summary', async () => {
  const { run } = await search();
  assert.deepEqual(run.rl, { team_config: 'v0-code-pipeline', propensity: 1, policy: 'fixed' });
  assert.deepEqual(run.cost!.calls, { travelpayouts: 1, ignav: 1, liteapi: 3, anthropic: 0 });
  assert.equal(run.cost!.llm_usd, 0);
  assert.equal(run.cost!.intake_usd, null);
  assert.ok(run.cost!.ms > 0);
  // Roadmap #8: the critic score is set when the run finishes; rating and intake stay empty here.
  assert.deepEqual([typeof run.critic_score, run.rating, run.intake], ['number', null, null]);
  assert.equal(run.critic!.score, run.critic_score);
  const th: any = run.thresholds;
  assert.equal(th.config_version, data.config.version);
  assert.equal(th.flight_checks.F2_max_journey_ratio, 1.5);
  assert.deepEqual(th.relaxations, []);
  const s: any = run.summary;
  assert.equal(s.plans_shown, 3); // decision #65
  assert.deepEqual(s.plan_keys, ['cheapest', 'fastest', 'free_cancel']);
  assert.ok(s.dropped.some((d: any) => d.check === 'F3_unknown' && d.count === 1));
  assert.ok(s.dropped.some((d: any) => d.check === 'S4' && d.count === 4));
  assert.equal(s.estimated_bags.flights >= 1, true);
  assert.ok(s.wish_states.breakfast, 'per-wish yes / no / not stated counts');
  assert.deepEqual(s.travelers, { adults: 2, children: 0, rooms: 1 });
  assert.ok(s.listed_class.good >= 1 && s.listed_class.listed <= s.listed_class.good);
});

test('L7-T2: the thresholds follow the tapped relaxation and the trip\'s own walk limit', async () => {
  const brief = await lisbonBrief();
  brief.toggles.walkable = { on: true, mark: 'read', max_walk_min: 10 };
  const { run } = await search(providerRoutes(), { brief, relaxations: ['f3_360'] });
  const th: any = run.thresholds;
  assert.deepEqual([th.relaxations, th.flight_checks.F3_max_layover_min, th.trip.walk_max_min], [['f3_360'], 360, 10]);
  assert.equal(thresholdsUsed(data.config, { toggles: {} }).trip.walk_max_min, undefined);
});

test('L7-T2: a failed run keeps its arm and propensity (never dropped)', async () => {
  const down = providerRoutes().map((r) => (r.match('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?x', {}) ? { ...r, respond: () => ({ status: 500, body: {} }) } : r));
  const { run } = await search(down);
  assert.equal(run.status, 'failed');
  assert.equal(run.rl!.propensity, 1);
  assert.ok(run.cost, 'cost is written on failure too');
  assert.equal(metricsFromRuns([run]).missing_propensity, 0);
});

test('L7-T2: the intake reading links to the run (who read it, its $), and run.usd adds it', async () => {
  const settings = liveSettings();
  const { store } = budgetFor(settings);
  const intakeId = await recordIntake(store, { source: 'claude', usd: 0.0007, ms: 900 }, new Date(NOW), () => '99999999-2222-4333-8444-555555555555');
  const { run } = await search(providerRoutes(), { store, intakeId });
  assert.deepEqual([run.intake!.source, run.intake!.usd, run.cost!.intake_usd, run.usd], ['claude', 0.0007, 0.0007, 0.0007]);
  // An id that doesn't exist, or isn't one, links nothing.
  const none = await search(providerRoutes(), { intakeId: 'not-an-id' }, '22222222-2222-4333-8444-555555555555');
  assert.equal(none.run.intake, null);
});

test('L7-T2: POST /api/runs/:id/rating is private (token), checks 1–5 and the plan key, and keeps rl and cost', async () => {
  const { store, run } = await search();
  const TOKEN = 'test-admin-token';
  const auth = `Bearer ${TOKEN}`;
  assert.equal((await rateRun(store, null, ID, auth, { rating: 5 })).status, 403);
  assert.equal((await rateRun(store, TOKEN, ID, 'Bearer nope', { rating: 5 })).status, 401);
  assert.equal((await rateRun(store, TOKEN, ID, null, { rating: 5 })).status, 401);
  assert.equal((await rateRun(store, TOKEN, '33333333-2222-4333-8444-555555555555', auth, { rating: 5 })).status, 404);
  for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: '5' }, { rating: 4, plan_key: 'nope' }]) {
    assert.equal((await rateRun(store, TOKEN, ID, auth, bad)).status, 400, JSON.stringify(bad));
  }
  const ok = await rateRun(store, TOKEN, ID, auth, { rating: 4, plan_key: 'fastest' }, new Date(NOW));
  assert.equal(ok.status, 200);
  const after = (await store.getRun(ID))!;
  assert.deepEqual(after.rating, { value: 4, plan_key: 'fastest', at: new Date(NOW).toISOString() });
  assert.deepEqual([after.rl, after.cost], [run.rl, run.cost]);
  // The token comes from the environment (a secret); unset means off.
  assert.equal(readSettings({}).adminToken, null);
  assert.equal(readSettings({ ITINERA_ADMIN_TOKEN: 'x' }).adminToken, 'x');
});

test('L7-T2: the §6 metrics the log supports come out of run records alone', async () => {
  const a = (await search()).run;
  const rated = { ...a, rating: { value: 5, plan_key: null, at: 'x' } };
  const m = metricsFromRuns([rated, a]);
  assert.equal(m.finished, 2);
  assert.deepEqual(m.calls_per_search, { travelpayouts: 1, ignav: 1, liteapi: 3, anthropic: 0 });
  assert.equal(m.share_with_a_plan, 1);
  assert.equal(m.share_with_2_plans, 1);
  assert.equal(m.drops_per_check['flight:F3_unknown'], 2);
  assert.deepEqual([m.rating_avg, m.rated_runs], [5, 1]);
  assert.equal(m.critic_score_avg, a.critic_score); // roadmap #8: both runs carry the same critic score
  assert.deepEqual(m.intake_source, { not_linked: 2 });
  assert.equal(m.missing_propensity, 0);
});
