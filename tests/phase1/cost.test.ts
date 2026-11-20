// Cost controls: kill switch, daily search cap, provider caps, Anthropic spend caps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings, publicStatus } from '../../lib/settings.ts';
import { llmUsd, llmWorstCaseUsd } from '../../lib/cost.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { liveSettings, budgetFor } from './helpers.ts';

test('Kill switch: paid calls are OFF by default and with any value but exactly "true"', () => {
  for (const v of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
    const s = readSettings({ ITINERA_SEARCH_ENABLED: v, ANTHROPIC_API_KEY: 'k', TRAVELPAYOUTS_TOKEN: 'k', IGNAV_API_KEY: 'k', LITEAPI_KEY: 'k' });
    assert.equal(s.searchEnabled, false, String(v));
    const src = chooseSources(s);
    assert.equal(src.sample, true);
    assert.equal(src.liveCheck, null);
    assert.equal(publicStatus(s).intake, 'keyword parser');
  }
});

test('Kill switch off: every provider call and every LLM reservation is refused, even with keys', async () => {
  const s = readSettings({ ITINERA_SEARCH_ENABLED: 'false', IGNAV_API_KEY: 'k' });
  const { budget } = budgetFor(s);
  for (const p of ['travelpayouts', 'ignav', 'liteapi'] as const) assert.deepEqual(await budget.allowCall(p), { ok: false, reason: 'kill_switch' });
  assert.deepEqual(await budget.reserveLlm(0.001), { ok: false, reason: 'kill_switch' });
});

test('Keys: missing or PLACEHOLDER keys count as absent; any absent price source means sample data for the whole search', () => {
  assert.equal(chooseSources(liveSettings({ LITEAPI_KEY: '' })).sample, true);
  assert.equal(chooseSources(liveSettings({ TRAVELPAYOUTS_TOKEN: 'PLACEHOLDER_set_me' })).sample, true);
  const live = chooseSources(liveSettings());
  assert.deepEqual([live.sample, live.flights.name, live.liveCheck?.name, live.stays.name], [false, 'Aviasales', 'Ignav', 'LiteAPI']);
  const ig = chooseSources(liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav' }));
  assert.deepEqual([ig.flights.name, ig.liveCheck], ['Ignav', null]);
});

test('Limits: bad or negative values fall back to the safe defaults instead of lifting a cap', () => {
  const s = readSettings({ ITINERA_SEARCHES_PER_DAY: 'lots', ITINERA_LLM_USD_PER_MONTH: '-5', ITINERA_IGNAV_CALLS_PER_DAY: '' });
  assert.deepEqual([s.limits.searchesPerDay, s.limits.llmUsdPerMonth, s.limits.callsPerDay.ignav], [100, 50, 200]);
});

test('Daily search cap: the search over the cap is refused (counts sample searches too)', async () => {
  const { budget } = budgetFor(readSettings({ ITINERA_SEARCHES_PER_DAY: '2' }));
  assert.deepEqual([(await budget.startSearch()).ok, (await budget.startSearch()).ok], [true, true]);
  assert.deepEqual(await budget.startSearch(), { ok: false, reason: 'daily_search_cap' });
});

test('Provider cap: calls stop at the daily cap; caps are per provider', async () => {
  const { budget } = budgetFor(liveSettings({ ITINERA_IGNAV_CALLS_PER_DAY: '1' }));
  assert.equal((await budget.allowCall('ignav')).ok, true);
  assert.deepEqual(await budget.allowCall('ignav'), { ok: false, reason: 'provider_cap' });
  assert.equal((await budget.allowCall('liteapi')).ok, true);
});

test('Anthropic cost: Haiku 5.5 prices ($0.10 in / $0.50 out per MTok); worst case uses max_tokens', () => {
  const s = liveSettings();
  assert.equal(s.llm.model, 'claude-haiku-5-5');
  assert.equal(llmUsd({ input_tokens: 1_000_000, output_tokens: 1_000_000 }, s), 0.6);
  assert.ok(Math.abs(llmUsd({ input_tokens: 1450, output_tokens: 620 }, s) - 0.000455) < 1e-12);
  assert.ok(Math.abs(llmWorstCaseUsd(2000, s) - (2000 * 0.1 + 4000 * 0.5) / 1e6) < 1e-12);
});

test('Anthropic caps: reservation is refused past the daily or monthly cap; settling replaces the reservation with the real cost', async () => {
  const { budget, store } = budgetFor(liveSettings({ ITINERA_LLM_USD_PER_DAY: '0.002', ITINERA_LLM_USD_PER_MONTH: '1' }));
  const a = await budget.reserveLlm(0.0012);
  assert.equal(a.ok, true);
  assert.deepEqual(await budget.reserveLlm(0.0012), { ok: false, reason: 'llm_day_cap' });
  await budget.settleLlm(a.reserved!, 0.0005);
  assert.equal((await budget.usage()).llm_usd_today, 0.0005);
  assert.equal((await budget.usage()).llm_usd_month, 0.0005);
  assert.equal((await budget.reserveLlm(0.0012)).ok, true, 'room again after settling');

  const m = budgetFor(liveSettings({ ITINERA_LLM_USD_PER_DAY: '10', ITINERA_LLM_USD_PER_MONTH: '0.001' }));
  assert.deepEqual(await m.budget.reserveLlm(0.0012), { ok: false, reason: 'llm_month_cap' });
  assert.equal((await m.budget.usage()).llm_usd_today, 0, 'the day reservation is given back');
  assert.ok(store);
});

test('Caps are hard under concurrency: 10 parallel calls against a cap of 3 → exactly 3 allowed', async () => {
  const { budget } = budgetFor(liveSettings({ ITINERA_TRAVELPAYOUTS_CALLS_PER_DAY: '3' }));
  const results = await Promise.all(Array.from({ length: 10 }, () => budget.allowCall('travelpayouts')));
  assert.equal(results.filter((r) => r.ok).length, 3);
});
