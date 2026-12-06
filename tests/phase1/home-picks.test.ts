// Roadmap "Now" #2: Home's "where to" chips from the AI. One Haiku call per month for everyone, cached; never one per
// page load. Stubbed Haiku only: no paid calls, no real key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homePicks, resetHomePicks, picksSchema, checkPicks, picksCacheId, PICKS_MAX } from '../../lib/home-picks.ts';
import { liveSettings, budgetFor, fakeFetch, NOW } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const PLACES = { places: [
  { name: 'Cape Town', country_code: 'ZA', why: 'Long summer days and warm beaches' },
  { name: 'Lisbon', country_code: 'pt', why: 'Mild and calm before the holidays' },
  { name: 'Visit www.example.com', country_code: 'US', why: '' },
  { name: 'Kyoto', country_code: 'JPN', why: 'Wrong code' },
  { name: 'Buenos Aires', country_code: 'AR', why: 'From $99 a night' },
] };
const reply = (p: any = PLACES) => ({ body: { content: [{ type: 'text', text: JSON.stringify(p) }], stop_reason: 'end_turn', usage: { input_tokens: 300, output_tokens: 200 } } });

function setup(o: { env?: Record<string, string>; respond?: () => any; sample?: boolean } = {}) {
  resetHomePicks();
  const settings = liveSettings(o.env || {});
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: o.respond || (() => reply()) }]);
  return { deps: { settings, budget, store, sources: { sample: Boolean(o.sample) }, fetch: f.fn as any, now: () => NOW }, calls: f.calls, store };
}

test('home picks · the template has no unions, every field required, each with its meaning (#58)', () => {
  const s: any = picksSchema();
  assert.deepEqual(s.required, ['places']);
  const item = s.properties.places.items;
  assert.deepEqual(item.required, Object.keys(item.properties));
  for (const v of Object.values<any>(item.properties)) assert.ok(v.description);
  assert.doesNotMatch(JSON.stringify(s), /anyOf|oneOf/);
});

test('home picks · the reply is checked: names and country codes only, no links or prices', () => {
  const out = checkPicks(PLACES);
  assert.deepEqual(out.map((p) => p.name), ['Cape Town', 'Lisbon', 'Buenos Aires']);
  assert.equal(out[1].country, 'PT');
  assert.equal(out[2].why, '', 'a price in the why is dropped');
  assert.deepEqual(checkPicks(null), []);
  assert.ok(checkPicks({ places: Array.from({ length: 10 }, (_, i) => ({ name: `Place ${'abcdefghij'[i]}`, country_code: 'FR', why: '' })) }).length <= PICKS_MAX);
});

test('home picks · one call per month for everyone: the second ask (and a new instance) reads the cache', async () => {
  const { deps, calls, store } = setup();
  const a = await homePicks(deps as any);
  assert.equal(a.status, 200);
  assert.equal(a.body.month, '2026-11');
  assert.deepEqual(a.body.places.map((p: any) => p.name), ['Cape Town', 'Lisbon', 'Buenos Aires']);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0].init.body);
  assert.deepEqual(JSON.parse(sent.messages[0].content), { month: 'November', year: 2026 }, 'nothing personal goes in');
  assert.equal((await homePicks(deps as any)).body.cached, true);
  resetHomePicks(); // a fresh instance: the store has it
  const c = await homePicks(deps as any);
  assert.equal(c.body.cached, true);
  assert.equal(calls.length, 1, 'still one call');
  assert.ok(await store.getResult(picksCacheId('2026-11')));
});

test('home picks · two at once share one call', async () => {
  const { deps, calls } = setup();
  const [a, b] = await Promise.all([homePicks(deps as any), homePicks(deps as any)]);
  assert.equal(calls.length, 1);
  assert.deepEqual(a.body.places, b.body.places);
});

test('home picks · kill switch, sample mode or a failed call: no places (the page falls back), no call when off', async () => {
  const off = setup({ env: { ITINERA_SEARCH_ENABLED: 'false' } });
  assert.deepEqual((await homePicks(off.deps as any)).body.places, []);
  assert.equal(off.calls.length, 0);
  const sample = setup({ sample: true });
  assert.deepEqual((await homePicks(sample.deps as any)).body.places, []);
  assert.equal(sample.calls.length, 0);
  const bad = setup({ respond: () => ({ status: 500, body: { error: 'x' } }) });
  const r = await homePicks(bad.deps as any);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.places, []);
  const n = bad.calls.length;
  await homePicks(bad.deps as any);
  assert.equal(bad.calls.length, n, 'after a failure, not asked again on the next page load');
});
