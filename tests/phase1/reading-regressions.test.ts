// PL follow-up to AI-6 (2026-11-22): three things that went wrong in the live Lisbon + Porto checks.
//   (a) "nonstop wherever there is one" was read as a hard rule (the toggle "read", and prefs stops 0 from the same
//       words): the search found no plans. A nonstop wish said softly stays soft, and never becomes stops 0.
//   (b) the trip "lost" Porto: the reading kept 2 cities (40 of 40 tries, thinking off and on); the chat restated the
//       destination ("To Lisbon → Lisbon") and that made it a Lisbon-only trip. Restating is no change now.
//   (c) in the trip check the chat said it set "fly between the cities" / "no total budget" but nothing was recorded,
//       so the question came back and the search never started. Both are recorded now.
// The readings in tests/fixtures/reading-regressions.json are Claude Haiku 5.5's own (thinking off, this prompt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromWire, applyReading, softNonstopStaysSoft } from '../../lib/intake/index.ts';
import { systemPrompt } from '../../lib/intake/schema.ts';
import { briefOps } from '../../lib/ask/tools.ts';
import { askTools } from '../../lib/ask/schema.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { isSoft } from '../../src/curation/checks.js';
import { runCuration } from '../../src/curation/engine.js';
import { searchSample } from '../../src/search/sample-adapter.js';
import { data } from './helpers.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/reading-regressions.json'), 'utf8'));
const TODAY = FIX.today;
const read = (k: string) => {
  const c = FIX.cases[k];
  return applyReading(parseTrip(c.text, data.places, TODAY, { multiCity: true }), fromWire(JSON.parse(JSON.stringify(c.reading))), data.places, TODAY, { multiCity: true, text: c.text });
};

test('(a)(b) the live sentences, as the model read them: 2 cities kept, a soft nonstop stays soft, never stops 0', () => {
  for (const [k, c] of Object.entries<any>(FIX.cases)) {
    const b = read(k);
    assert.deepEqual((b.cities || []).map((x: any) => x.value), c.expect.cities, `${k} cities`);
    const t = b.toggles.nonstop_only;
    if (c.expect.nonstop === 'soft') assert.ok(t.on && isSoft(t), `${k}: nonstop soft (${JSON.stringify(t)})`);
    else assert.equal(t.on, false, k);
    assert.ok(!(b.prefs && b.prefs.max_stops && b.prefs.max_stops.value === 0), `${k}: no stops 0 (a hard rule from soft words)`);
    if (c.expect.between) assert.equal(b.between[0].mode, c.expect.between, k);
  }
  // The recordings themselves hold the trap: the model wrote stops 0 beside a soft toggle (S1, S3, N1); code drops it.
  assert.ok(['S1', 'S3', 'N1'].every((k) => FIX.cases[k].reading.prefs.some((p: any) => p.name === 'stops' && p.value === '0')));
});

test('(a) code keeps a soft nonstop soft: stops 0 goes only beside a soft or inferred toggle; a hard "nonstop only" keeps it', () => {
  const b = (t: any) => ({ toggles: { nonstop_only: t }, prefs: { max_stops: { value: 0, source: 'claude' } } });
  for (const t of [{ on: true, mark: 'read', strength: 'soft' }, { on: true, mark: 'inferred' }]) { const x = b(t); softNonstopStaysSoft(x); assert.equal(x.prefs.max_stops, undefined, JSON.stringify(t)); }
  for (const t of [{ on: true, mark: 'read' }, { on: false, mark: 'default' }]) { const x = b(t); softNonstopStaysSoft(x); assert.equal(x.prefs.max_stops.value, 0, JSON.stringify(t)); }
  // The prompt says which is which (#57: the model reads it; these are its examples, not rules).
  const p = systemPrompt(data.places, TODAY);
  assert.match(p, /"nonstop wherever there is one"/);
  assert.match(p, /a nonstop wish is the nonstop_only toggle, never stops 0/);
});

test('(a) a soft nonstop never leaves the traveler with no plans: on a route with no nonstop it is set aside, with a note', () => {
  const b = read('N1'); // Seattle → Lisbon, "nonstop if we can"; the sample's Lisbon flights all have a stop
  const found = searchSample(b, data.offers, data.airports, Date.parse('2026-11-22T18:00:00Z'));
  assert.ok(found.flights.length > 0 && found.flights.every((f: any) => f.directions.some((d: any) => (d.segments || []).length > 1)), 'no nonstop on the route');
  const r = runCuration({ brief: b, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config: data.config, airports: data.airports, now: Date.parse('2026-11-22T18:00:00Z') });
  assert.ok(r.plans.length > 0, 'plans, not a dead end');
  assert.ok((r.set_aside || []).some((x: any) => /nonstop/i.test(JSON.stringify(x))), JSON.stringify(r.set_aside));
});

test('(b) the chat restating a 2-city trip\'s first city changes nothing; keeping only it is said with its nights; the second or another city is the one destination', () => {
  const b = read('S2');
  const same = briefOps(b, { destination_city: 'Lisbon', city_nights: [] }, data.places, data.config) as any;
  assert.ok(!same.error);
  assert.deepEqual(same.ops, [], 'no change: "To Lisbon → Lisbon" made Lisbon + Porto a Lisbon trip live');
  assert.deepEqual(same.brief.cities.map((c: any) => c.value), ['lisbon', 'porto']);
  const porto = briefOps(b, { destination_city: 'Porto', city_nights: [] }, data.places, data.config) as any;
  assert.equal(porto.brief.destination.value, 'porto', 'the second city named: Porto only (as before)');
  assert.equal(porto.brief.cities, undefined);
  const only = briefOps(b, { destination_city: 'Lisbon', city_nights: [7] }, data.places, data.config) as any;
  assert.deepEqual(only.ops.map((o: any) => o.field), ['destination']);
  assert.equal(only.brief.cities, undefined, 'Lisbon only, as asked');
  assert.match(only.chips[0], /^To Lisbon \+ Porto → Lisbon$/);
  const paris = briefOps(b, { destination_city: 'Paris', city_nights: [] }, data.places, data.config) as any;
  assert.equal(paris.brief.destination.value, 'paris');
  assert.equal(paris.brief.cities, undefined);
  assert.match(String(askTools({ onePage: true }).find((t: any) => t.name === 'propose_brief_change')!.input_schema.properties.destination_city.description), /never restate the trip/);
});

test('(c) "fly between the cities" and "no total budget", said in the trip check, are recorded and their questions close', () => {
  const b = read('S1'); // between not said; the reading asks it (and the budget, in some readings)
  assert.ok(b.questions.some((q: any) => q.id === 'between'));
  const r = briefOps(b, { between_mode: 'flight', budget_usd: 0 }, data.places, data.config) as any;
  assert.deepEqual(r.ops.map((o: any) => o.field), ['between', 'budget']);
  assert.deepEqual(r.chips, ['Between the cities: not said → by plane', 'No budget → No budget']);
  assert.equal(r.brief.between[0].mode, 'flight');
  assert.equal(r.brief.budget.mark, 'set');
  assert.ok(!r.brief.questions.some((q: any) => q.id === 'between' || q.ai === 'budget'), JSON.stringify(r.brief.questions));
  // Said again: nothing new (no op, no chip). Unchanged: nothing.
  const again = briefOps(r.brief, { between_mode: 'flight', budget_usd: 0 }, data.places, data.config) as any;
  assert.deepEqual(again.ops, []);
  assert.deepEqual((briefOps(b, { between_mode: 'unchanged', budget_usd: -1 }, data.places, data.config) as any).ops, []);
  // A 1-city trip has no "between".
  assert.deepEqual((briefOps(read('N1'), { between_mode: 'flight' }, data.places, data.config) as any).ops, []);
  const tool: any = askTools({ onePage: true }).find((t: any) => t.name === 'propose_brief_change');
  assert.deepEqual(tool.input_schema.properties.between_mode.enum, ['unchanged', 'flight', 'ground', 'self']);
  assert.ok(tool.input_schema.required.includes('between_mode'));
});
