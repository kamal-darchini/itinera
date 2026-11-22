// R61, server side: the Claude template carries the trip's walk limit and the
// words behind it (prefs.walk_max_min, prefs.walk_said; decisions #57, #58),
// plain-typed with -1 / "" for not said. Code checks types and bounds only.
// Recorded model reply with hand-set fields; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { buildRequest } from '../../lib/intake/haiku.ts';
import { validateBrief, BadBrief } from '../../lib/validate.ts';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

function reply(change: (r: any) => void) {
  return { match: () => true, respond: () => {
    const b = recorded('anthropic-intake.json');
    const reading = JSON.parse(b.content[1].text);
    reading.other_places = [];
    change(reading);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(reading) }] } };
  } };
}
async function read(text: string, change: (r: any) => void) {
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  return readTrip(text, TODAY, { settings, budget, fetch: fakeFetch([reply(change)]).fn as any, places: data.places });
}
const TEXT = 'From Seattle, a week in Lisbon in early October for two, hotel close to touristy areas, luxury, very walkable';

test('R61: the template asks for prefs.walk_max_min and prefs.walk_said (plain, required), with the "very walkable" ≈ 10 example', () => {
  const req = buildRequest('x', TODAY, data.places, liveSettings());
  // P0 (rev 00024): prefs is a list of {name, value, said}; "walk" is one of its names.
  const prefs: any = req.output_config.format.schema.properties.prefs;
  assert.ok(prefs.items.properties.name.enum.includes('walk'));
  assert.deepEqual([prefs.items.properties.value.type, prefs.items.properties.said.type], ['string', 'string']);
  assert.match(req.system[0].text, /walk: minutes on foot from the stay they would accept \("very walkable" ≈ 10/);
});

test('AC124/AC126b (Claude reading): "very walkable" read hard with walk_max_min 10 → the brief carries the limit and the quote', async () => {
  const r = await read(TEXT, (x) => { x.anchor = { said: 'touristy areas', walkable: 'read' }; x.prefs = { walk_max_min: 10, walk_said: 'very walkable' }; });
  assert.equal(r.source, 'claude');
  assert.deepEqual(r.brief.toggles.walkable, { on: true, mark: 'read', max_walk_min: 10, said: 'very walkable' });
  assert.equal(r.brief.anchor.said, 'touristy areas');
  // Soft wording → soft; not said (-1, "") → the config default applies downstream.
  const soft = await read(TEXT, (x) => { x.anchor = { said: '', walkable: 'soft' }; x.prefs = { walk_max_min: -1, walk_said: '' }; });
  assert.deepEqual(soft.brief.toggles.walkable, { on: true, mark: 'read', strength: 'soft' });
  const indirect = await read(TEXT, (x) => { x.anchor = { said: '', walkable: 'inferred' }; x.prefs = { walk_max_min: -1, walk_said: '' }; });
  assert.deepEqual(indirect.brief.toggles.walkable, { on: true, mark: 'inferred' });
  // A reading without prefs (older recordings) is unchanged.
  const old = await read(TEXT, (x) => { delete x.prefs; });
  assert.equal(old.brief.toggles.walkable.max_walk_min, undefined);
});

test('R61: out-of-bounds prefs (5–45) fall back to the keyword reader; the browser brief is checked for type and range', async () => {
  const bad = await read(TEXT, (x) => { x.prefs = { walk_max_min: 90, walk_said: 'far' }; });
  assert.equal(bad.source, 'keywords');
  const base = setBriefField(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, very walkable', data.places, TODAY), 'toggle:walkable', { max_walk_min: 10, said: 'very walkable' }, data.places);
  assert.equal(validateBrief(base, data.places, TODAY).toggles.walkable.max_walk_min, 10);
  const transit = setBriefField(base, 'toggle:walkable', { transit_ok: true }, data.places);
  assert.equal(validateBrief(transit, data.places, TODAY).toggles.walkable.transit_ok, true);
  for (const bad2 of [{ max_walk_min: 2 }, { max_walk_min: 99 }, { max_walk_min: '10' }, { transit_ok: 'yes' }, { said: 'x'.repeat(80) }]) {
    const b = structuredClone(base);
    Object.assign(b.toggles.walkable, bad2);
    assert.throws(() => validateBrief(b, data.places, TODAY), BadBrief, JSON.stringify(bad2));
  }
});

// ---- R61-F1: AC124 from one Claude reading per text --------------------------------

const WALK = recorded('anthropic-intake-walkable.json').readings;
async function readRecorded(c: string) {
  const r = WALK.find((x: any) => x.case === c);
  const settings = liveSettings();
  const { budget } = budgetFor(settings);
  return readTrip(r.text, TODAY, { settings, budget, fetch: fakeFetch([{ match: () => true, respond: () => ({ body: r.reply }) }]).fn as any, places: data.places });
}

test('AC124 (recorded Claude readings): walkable hotel, walking distance of the city center, very walkable → hard; ideally → soft; we love walking → inferred', async () => {
  const w = async (c: string) => { const r = await readRecorded(c); assert.equal(r.source, 'claude', c); return r.brief; };
  const a = await w('a');
  assert.deepEqual([a.toggles.walkable.on, a.toggles.walkable.mark, a.toggles.walkable.strength], [true, 'read', undefined]);
  const b = await w('b');
  assert.deepEqual([b.toggles.walkable.mark, b.anchor.value, b.anchor.mark, b.anchor.said], ['read', 'Chiado', 'read', 'city center']);
  const c = await w('c');
  assert.deepEqual([c.toggles.walkable.mark, c.toggles.walkable.max_walk_min, c.toggles.walkable.said], ['read', 10, 'very walkable']);
  const d = await w('d');
  assert.deepEqual([d.toggles.walkable.mark, d.toggles.walkable.strength, d.toggles.walkable.max_walk_min], ['read', 'soft', undefined]);
  const e = await w('e');
  assert.deepEqual([e.toggles.walkable.on, e.toggles.walkable.mark], [true, 'inferred']);
  // The prompt names these wordings, and the old contradicting line is gone.
  const sys = buildRequest('x', TODAY, data.places, liveSettings()).system[0].text;
  for (const words of ['walkable hotel', 'within walking distance', 'very walkable', 'ideally walkable', 'we love walking']) assert.ok(sys.includes(words), words);
  assert.doesNotMatch(sys, /walkable "read"\/"inferred" if they want to walk there/);
});
