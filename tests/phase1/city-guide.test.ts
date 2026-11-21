// Roadmap #25: "About Lisbon", a short AI city guide on tap. Stubbed Haiku only: no paid calls, no real key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityGuide, guideCacheId, guideSchema, guideInput, checkGuide, hasUnvouchedFact, briefCities, tripMonth, GUIDE_TTL_MS, GUIDE_MAX_TOKENS } from '../../lib/city-guide.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, liveSettings, budgetFor, fakeFetch, NOW, TODAY } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const WORDS = 'Lisbon from Seattle, Oct 4 – 11 2027, 2 adults. We love food, not museums.';

const GUIDE = {
  neighbourhoods: [
    { name: 'Alfama', why: 'Old lanes, small taverns and fado in the evening' },
    { name: 'Campo de Ourique', why: 'A neighbourhood market and good local food' },
    { name: 'Cais do Sodré', why: 'The Time Out market hall and riverside bars' },
  ],
  weather_in_month: 'October is usually mild and mostly sunny, around 20 °C by day, with the first rain. Pack a light jacket.',
  first_day_ideas: ['Walk the riverside to Belém for a custard tart', 'Graze at a neighbourhood market', 'Sunset at a miradouro'],
  getting_around: 'Lisbon is hilly: walk the flat Baixa, then take the trams, metro or a taxi up the hills.',
};
const reply = (g: any = GUIDE, extra: any = {}) => ({ body: { content: [{ type: 'text', text: JSON.stringify(g) }], stop_reason: 'end_turn', usage: { input_tokens: 600, output_tokens: 300 }, ...extra } });

async function brief(text = WORDS, multi = false) {
  const { parseTrip } = await import('../../src/intake/parse.js');
  return parseTrip(text, data.places, TODAY, multi ? { multiCity: true } : undefined);
}

/** A finished live run (run-1) in the store, and deps for /api/guide with a stubbed Haiku. */
async function setup(o: { env?: Record<string, string>; respond?: (u: string, init: any) => any; text?: string; multi?: boolean; status?: string } = {}) {
  const settings = liveSettings(o.env || {});
  const { budget, store } = budgetFor(settings);
  const b = await brief(o.text, o.multi);
  await store.createRun({ id: 'run-1', created_at: new Date(NOW).toISOString(), text: b.text, brief: b, status: (o.status || 'done') as any, sample: false, steps: [], usd: 0 });
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: o.respond || (() => reply()) }]);
  const deps = { settings, budget, store, sources: { sample: false }, fetch: f.fn as any, data, now: () => NOW, waitMs: 0 };
  return { deps, calls: f.calls, budget, store };
}

test('#25: the template is small and has no unions (≤12 properties, every field required)', () => {
  let props = 0; let unions = 0; let optional = 0;
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (Array.isArray(n.anyOf) || Array.isArray(n.oneOf) || Array.isArray(n.type)) unions += 1;
    if (n.properties) {
      props += Object.keys(n.properties).length;
      const req = new Set(n.required || []);
      optional += Object.keys(n.properties).filter((k) => !req.has(k)).length;
    }
    for (const v of Object.values(n)) walk(v);
  };
  walk(guideSchema());
  assert.ok(props <= 12, `${props} properties`);
  assert.equal(unions, 0);
  assert.equal(optional, 0);
  assert.deepEqual(Object.keys(guideSchema().properties), ['neighbourhoods', 'weather_in_month', 'first_day_ideas', 'getting_around']);
  for (const [k, v] of Object.entries<any>(guideSchema().properties)) assert.ok(v.description, `${k} carries its meaning in a description (#58)`);
});

test('#25: a miss makes exactly 1 Haiku call through the cost guard, tailored to the traveler\'s words; caches; records a step', async () => {
  const { deps, calls, budget, store } = await setup();
  const r = await cityGuide('run-1', 'lisbon', deps);
  assert.equal(r.status, 200);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.max_tokens, GUIDE_MAX_TOKENS);
  assert.deepEqual(sent.output_config.format.schema, guideSchema());
  const input = JSON.parse(sent.messages[0].content);
  assert.match(input.words, /food, not museums/, 'the traveler\'s own words steer the guide');
  assert.equal(input.city, 'Lisbon');
  assert.equal(input.month, 'October');
  assert.equal(calls[0].init.headers['x-api-key'], 'test-anthropic');
  assert.doesNotMatch(calls[0].url + sent.messages[0].content, /test-anthropic/);
  // Settled to the real usage: 600 in × $0.10/M + 300 out × $0.50/M.
  assert.equal((await budget.usage()).llm_usd_today, (600 * 0.10 + 300 * 0.50) / 1e6);
  assert.equal(r.body.city, 'lisbon');
  assert.equal(r.body.name, 'Lisbon');
  assert.equal(r.body.month, 'October');
  assert.equal(r.body.neighbourhoods.length, 3);
  assert.equal(r.body.first_day.length, 3);
  assert.ok(r.body.weather && r.body.getting_around);
  assert.ok(await store.getResult(guideCacheId('run-1', 'lisbon')), 'cached in run_results');
  const step: any = (await store.getRun('run-1'))!.steps.find((s: any) => s.step === 'city_guide');
  assert.deepEqual([step.status, step.calls, step.source], ['done', 1, 'Claude']);
});

test('#25: a hit (within 30 days) makes 0 calls; after 30 days it asks again', async () => {
  const { deps, calls, budget } = await setup();
  await cityGuide('run-1', 'lisbon', deps);
  const spent = (await budget.usage()).llm_usd_today;
  const again = await cityGuide('run-1', 'lisbon', deps);
  assert.equal(again.status, 200);
  assert.equal(again.body.cached, true);
  assert.equal(calls.length, 1, 'no call on a hit');
  assert.equal((await budget.usage()).llm_usd_today, spent);
  const later = await cityGuide('run-1', 'lisbon', { ...deps, now: () => NOW + GUIDE_TTL_MS + 60_000 });
  assert.equal(later.status, 200);
  assert.equal(calls.length, 2);
});

test('#25: two opens at once share one call', async () => {
  const { deps, calls } = await setup();
  const [a, b] = await Promise.all([cityGuide('run-1', 'lisbon', deps), cityGuide('run-1', 'lisbon', deps)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(calls.length, 1);
});

test('#25: refused at the daily Anthropic cap, with 0 calls', async () => {
  const { deps, calls } = await setup({ env: { ITINERA_LLM_USD_PER_DAY: '0.0001' } });
  const r = await cityGuide('run-1', 'lisbon', deps);
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, 'llm_cap');
  assert.equal(calls.length, 0);
});

test('#25: refused with the kill switch off, before any read or call', async () => {
  const settings = readSettings({ ITINERA_SEARCH_ENABLED: 'false', ANTHROPIC_API_KEY: 'test-anthropic' });
  const { budget } = budgetFor(settings);
  const store = new MemoryStore();
  let reads = 0;
  const real = store.getResult.bind(store);
  (store as any).getResult = async (id: string) => { reads++; return real(id); };
  (store as any).getRun = async () => { reads++; return null; };
  const f = fakeFetch([]);
  const r = await cityGuide('run-1', 'lisbon', { settings, budget, store, fetch: f.fn as any, data, sources: { sample: false } });
  assert.equal(r.status, 503);
  assert.equal(r.body.reason, 'kill_switch');
  assert.equal(f.calls.length, 0);
  assert.equal(reads, 0);
  const sample = await setup();
  assert.equal((await cityGuide('run-1', 'lisbon', { ...sample.deps, sources: { sample: true } })).status, 503, 'sample sources: no paid call');
  assert.equal(sample.calls.length, 0);
});

test('#25: only cities of that run; bad ids and unfinished runs are refused with 0 calls', async () => {
  const { deps, calls } = await setup();
  assert.equal((await cityGuide('../x', 'lisbon', deps)).status, 400);
  assert.equal((await cityGuide('run-1', 'Lisbon/../x', deps)).status, 400);
  assert.equal((await cityGuide('run-1', 'porto', deps)).status, 404, 'Porto is not in this run');
  assert.equal((await cityGuide('nope', 'lisbon', deps)).status, 404);
  assert.equal(calls.length, 0);
  const running = await setup({ status: 'running' });
  assert.equal((await cityGuide('run-1', 'lisbon', running.deps)).status, 404);
  assert.equal(running.calls.length, 0);
});

test('#25: a 2-city run gives one guide per city, each its own call', async () => {
  const { deps, calls } = await setup({ text: 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults, food not museums', multi: true });
  assert.deepEqual(briefCities((await deps.store.getRun('run-1'))!.brief), ['lisbon', 'porto']);
  const [a, b] = await Promise.all([cityGuide('run-1', 'lisbon', deps), cityGuide('run-1', 'porto', deps)]);
  assert.deepEqual([a.status, b.status, a.body.month], [200, 200, 'March']);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => JSON.parse(JSON.parse(c.init.body).messages[0].content).city).sort(), ['Lisbon', 'Porto']);
});

test('#25: the code check drops any field with a price, a time, a phone number, a rating or a URL', () => {
  for (const bad of ['Tickets cost €15', 'Dinner for $40', 'about 12 euros', 'Opens at 9:30', 'open 10am to 6pm', 'Call +351 21 123 4567', 'Rated 4.5/5', 'a 4 star view', 'See https://visitlisboa.com', 'visit www.example.org', 'book at visitlisboa.com']) {
    assert.ok(hasUnvouchedFact(bad), bad);
  }
  for (const ok of ['Around 20 °C by day, cooler at night', 'Walk the riverside to Belém', 'Take tram 28 up the hill']) assert.ok(!hasUnvouchedFact(ok), ok);
  const { guide, dropped } = checkGuide({
    ...GUIDE,
    neighbourhoods: [...GUIDE.neighbourhoods, { name: 'Bairro Alto', why: 'Bars open until 2am' }, { name: 'Chiado', why: 'Cafés, see www.chiado.pt' }],
    first_day_ideas: ['Lunch at the market for about €12', ...GUIDE.first_day_ideas],
    getting_around: 'A 24-hour pass is $7 at https://carris.pt',
  });
  assert.equal(guide.neighbourhoods.length, 3);
  assert.deepEqual(guide.first_day, GUIDE.first_day_ideas);
  assert.equal(guide.getting_around, '');
  assert.ok(dropped.includes('getting_around'));
  assert.doesNotMatch(JSON.stringify(guide), /€|\$|https?:|www\.|2am/);
  assert.equal(checkGuide({ neighbourhoods: [], weather_in_month: 'Call +351 21 123 4567', first_day_ideas: [], getting_around: '' }).guide, null, 'nothing left → no guide');
});

test('#25: a reply that is cut off, empty after the check, or an API failure is a quiet 502, not cached and settled', async () => {
  for (const respond of [() => reply(GUIDE, { stop_reason: 'max_tokens' }), () => reply({ neighbourhoods: [], weather_in_month: '€5', first_day_ideas: [], getting_around: '' }), () => ({ status: 500, body: { error: { type: 'api_error', message: 'boom' } } })]) {
    const { deps, store, budget } = await setup({ respond });
    const r = await cityGuide('run-1', 'lisbon', deps);
    assert.equal(r.status, 502);
    assert.equal(r.body.reason, 'llm');
    assert.equal(await store.getResult(guideCacheId('run-1', 'lisbon')), null);
    assert.ok((await budget.usage()).llm_usd_today < 0.001, 'the worst-case reservation was given back or settled');
  }
});

test('#25: input helpers: the month, the cities, no prices or provider data', async () => {
  assert.equal(tripMonth('2027-02-28'), 'February');
  assert.equal(tripMonth(undefined), '');
  const b = await brief();
  assert.deepEqual(briefCities(b), ['lisbon']);
  const input = guideInput(b, 'lisbon', data.places);
  assert.deepEqual(Object.keys(input).sort(), ['city', 'country', 'month', 'travelers', 'wishes', 'words']);
});
