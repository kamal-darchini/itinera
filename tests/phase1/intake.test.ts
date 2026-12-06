// Intake agent: Claude Haiku behind the cost guard, keyword parser as fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip, applyReading } from '../../lib/intake/index.ts';
import { buildRequest, ANTHROPIC_VERSION } from '../../lib/intake/haiku.ts';
import { readSettings } from '../../lib/settings.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, recorded, never, noStyle } from './helpers.ts';

const TEXT = 'from seattle, a week in lisbon and rome in early october for two, around $4k, walkable to the old town, hate red-eyes';

test('Intake with a key: one Haiku call with a strict JSON schema; the reading becomes the brief; real cost recorded', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  const r = await readTrip(TEXT, TODAY, { settings, budget, fetch: f.fn as any, places: data.places });
  const own = noStyle(f.calls); // RESORT-1: the kind-of-stay call beside it (one small call, charged the same way)
  assert.deepEqual([own.length, f.calls.length], [1, 2]);
  const req = JSON.parse(own[0].init.body);
  assert.equal(own[0].init.headers['anthropic-version'], ANTHROPIC_VERSION);
  assert.equal(req.model, 'claude-haiku-5-5');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  assert.equal(r.source, 'claude');
  const b = r.brief;
  assert.deepEqual([b.origin.value, b.destination.value, b.travelers.adults, b.budget.amount], ['seattle', 'lisbon', 2, 4000]);
  assert.equal(b.unsupported, 'destinations'); // "and rome", even in lower case (PM-1)
  assert.match(b.notes.join(' '), /We read 2 destinations: Lisbon and Rome\./);
  assert.equal(b.questions[0].text, 'Which week in early October?');
  assert.deepEqual(b.toggles.no_overnight, { on: true, mark: 'inferred' });
  assert.equal(b.anchor.mark, 'read'); // "old town" is a Chiado alias
  assert.ok(Math.abs(r.usd - 2 * 0.000455) < 1e-9);
  assert.ok(Math.abs((await budget.usage()).llm_usd_month - 2 * 0.000455) < 1e-9);
});

test('Intake falls back to the keyword parser: kill switch off, no key, cap reached, rate limit, bad JSON, invalid reading', async () => {
  const kw = parseTrip(TEXT, data.places, TODAY);
  const cases: Array<[string, any, any]> = [
    ['kill switch', readSettings({ ANTHROPIC_API_KEY: 'k' }), never],
    ['no key', readSettings({ ITINERA_SEARCH_ENABLED: 'true' }), never],
    ['cap', liveSettings({ ITINERA_LLM_USD_PER_DAY: '0' }), never],
    ['429', liveSettings(), { match: () => true, respond: () => ({ status: 429, body: {} }) }],
    ['bad json', liveSettings(), { match: () => true, respond: () => ({ body: { ...recorded('anthropic-intake.json'), content: [{ type: 'text', text: '{not json' }] } }) }],
    ['invalid city', liveSettings(), { match: () => true, respond: () => {
      const b = recorded('anthropic-intake.json');
      const reading = JSON.parse(b.content[1].text);
      reading.travelers = { adults: 99, children_ages: [], mark: 'read' }; // P0: an unknown city is now an other place, not an invalid reading
      return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
    } }],
  ];
  for (const [name, settings, route] of cases) {
    const { budget } = budgetFor(settings);
    const f = fakeFetch([route]);
    const r = await readTrip(TEXT, TODAY, { settings, budget, fetch: f.fn as any, places: data.places });
    assert.equal(r.source, 'keywords', name);
    assert.ok(r.note, name);
    assert.deepEqual(r.brief.destination, kw.destination, name);
    if (['kill switch', 'no key', 'cap'].includes(name)) assert.equal(f.calls.length, 0, `${name}: no call`);
    if (name === '429') assert.equal(noStyle(f.calls).length, 1, 'never retried on a rate limit');
  }
});

test('Intake retries once on a 5xx, then gives up; a failed call releases its cost reservation', async () => {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  const f = fakeFetch([{ match: () => true, respond: () => ({ status: 503, body: {} }) }]);
  const r = await readTrip(TEXT, TODAY, { settings, budget, fetch: f.fn as any, places: data.places });
  assert.equal(noStyle(f.calls).length, 2);
  assert.equal(r.source, 'keywords');
  assert.equal((await budget.usage()).llm_usd_today, 0);
});

test('applyReading rejects past dates and out-of-range travelers', () => {
  const base = parseTrip('Lisbon from Seattle', data.places, TODAY);
  const ok = JSON.parse(recorded('anthropic-intake.json').content[1].text);
  assert.throws(() => applyReading(base, { ...ok, dates: { ...ok.dates, start: '2020-01-01', end: '2020-01-05' } }, data.places, TODAY));
  assert.throws(() => applyReading(base, { ...ok, travelers: { adults: 99, children_ages: [], mark: 'read' } }, data.places, TODAY));
});

test('The intake request sends at most 1,000 characters of the traveler\'s text', () => {
  const req = buildRequest('x'.repeat(5000), TODAY, data.places, liveSettings());
  assert.equal(req.messages[0].content.length, 1000);
});

test('AC34 (Claude intake): the schema asks for cabin; a premium-economy reading becomes the brief\'s cabin; an invalid cabin falls back to keywords', async () => {
  const schemaReq = buildRequest('x', TODAY, data.places, liveSettings());
  assert.deepEqual(schemaReq.output_config.format.schema.properties.cabin.enum, ['economy', 'premium_economy', 'business', 'first', 'none']); // P0: "none", not a null union
  assert.match(schemaReq.system[0].text, /premium_economy/);
  const withCabin = (cabin: any) => ({ match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const reading = JSON.parse(b.content[1].text);
    reading.cabin = cabin;
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
  } });
  for (const [cabin, source, want] of [['premium_economy', 'claude', 'premium_economy'], ['spaceship', 'keywords', 'economy']] as const) {
    const settings = liveSettings();
    const { budget } = budgetFor(settings);
    const r = await readTrip('seattle to lisbon in early october', TODAY, { settings, budget, fetch: fakeFetch([withCabin(cabin)]).fn as any, places: data.places });
    assert.deepEqual([r.source, r.brief.cabin.value], [source, want], cabin);
  }
});
