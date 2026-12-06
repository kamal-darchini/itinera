// R61 (Kamal round 4, P0): "I said walkable hotel, but the hotel is 17 min
// ride to city center." Walkable is measured on foot only; the limit is a
// per-trip value (config default 15) and the soft fallback widens only to a
// walk of 2 × that limit (≤ 45), never to "30 min by any means" (AC124–AC126b).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { walkCeiling } from '../src/curation/checks.js';
import { journeyRows } from '../src/curation/journey.js';
import { comparisonTable, stayTable, planWarnings, noteText, relaxationRows, relaxedNote, stayDistanceText, walkChipText, walkMenuItems, anchorAbout } from '../src/curation/present.js';
import { config, places, airports, NOW, TODAY, makeBrief, rawStay, nonstop, curate } from './helpers.js';

const at = (id, walk, transit, nightly) => rawStay(id, { to_anchor: { walk_min: walk, transit_min: transit }, price: { nightly, taxes_total: 0, fees_per_night: 0 } });
// AC125: A 22 min walk (10 by transit), B 40 min walk (17 by transit, cheaper): none within a 15 min walk.
const A = () => at('A', 22, 10, 100);
const B = () => at('B', 40, 17, 75);
const walkBrief = (w) => makeBrief({ toggles: { walkable: { on: true, mark: 'read', ...w } } });
const ctxFor = (brief, cfg = config) => ({ brief, config: cfg, baseConfig: config, airports, now: NOW, sample: false });
const flights = () => [nonstop('f1')];

test('Root cause (T1-shaped): a stay 17 min by transit but 40 min on foot is never a "walkable" plan, and a "near" phrase no longer drops the wish', () => {
  // Before R61 a soft/guessed Walkable fell back to "30 min away by any means" and let B in.
  const guessed = curate(walkBrief({ mark: 'inferred' }), flights(), [B()]);
  assert.ok(guessed.closest && guessed.only_found && guessed.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.ok(guessed.stays.find((s) => s.id === 'B').failures.includes('T_walkable'));
  // The keyword reader kept "near the city center" but dropped "walkable" in the same sentence.
  const b = parseTrip('From Seattle, a week in Lisbon in late february with my wife. I want a walkable hotel near the city center.', places, TODAY);
  assert.equal(b.toggles.walkable.on, true);
  assert.deepEqual([b.anchor.value, b.anchor.said], ['Chiado', 'city center']);
});

test('AC125: soft Walkable, none within 15 min on foot → plans use A (22 min walk), never B; the note and every cell speak in walking minutes', () => {
  const brief = walkBrief({ strength: 'soft' });
  const r = curate(brief, flights(), [A(), B()]);
  assert.ok(r.plans.length >= 1);
  assert.ok(r.plans.every((p) => p.stay.id === 'A'));
  const note = r.notes.find((n) => n.code === 'soft_aside' && n.toggle === 'walkable');
  assert.equal(noteText(note, brief), 'No stays within a 15 min walk of Chiado for your dates; showing stays up to a 30 min walk.');
  assert.equal(stayDistanceText(r.plans[0].stay, 'Chiado'), 'about 22 min walk to Chiado');
  const cmp = JSON.stringify(comparisonTable(r.plans, ctxFor(brief)).rows);
  assert.match(cmp, /about 22 min walk to Chiado/);
  assert.doesNotMatch(cmp, /by transit/);
  // The Stay table leads with the walk; the Journey says walk too.
  const st = stayTable(r.plans[0], r.plans, { ...ctxFor(brief), staysFor: r.staysFor });
  assert.equal(st.current.stay.sub, 'Hotel · 22 min walk to Chiado');
  assert.equal(st.current.to_anchor.main, '22 min walk');
  const j = journeyRows(r.plans[0], brief, config, airports).map((x) => x.text).join(' ');
  assert.match(j, /about 22 min walk/);
  assert.doesNotMatch(j, /by transit/);
});

test('AC126: hard Walkable → no plans; rows "Allow up to a 30 min walk" then "… 30 min by transit"; the transit row shows the walk and says "Not walkable"', () => {
  const brief = walkBrief({});
  const r = curate(brief, flights(), [A(), B()]);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  const rows = relaxationRows(r.relaxations);
  assert.deepEqual(rows.map((x) => x.try), ['Allow up to a 30 min walk from Chiado', 'Allow stays up to 30 min by transit from Chiado']);
  assert.ok(Number(rows[0].plans) >= 1);

  // First row applied the way the page does (set_toggle merges into the toggle): built on A only.
  const longer = walkBrief(r.relaxations[0].apply.value);
  const r1 = curate(longer, flights(), [A(), B()]);
  assert.ok(r1.plans.length >= 1 && r1.plans.every((p) => p.stay.id === 'A'));
  assert.equal(relaxedNote([r.relaxations[0].id], longer), 'Showing plans with stays up to a 30 min walk from Chiado');

  // Second row: Walkable stays on, transit allowed; B may appear and says how far the walk is.
  assert.deepEqual(r.relaxations[1].apply, { set_toggle: 'walkable', value: { transit_ok: true } });
  const transit = walkBrief({ transit_ok: true });
  const r2 = curate(transit, flights(), [A(), B()]);
  const pb = r2.plans.find((p) => p.stay.id === 'B');
  assert.ok(pb, 'B appears');
  assert.equal(stayDistanceText(pb.stay, 'Chiado'), 'about 40 min walk, about 17 min by transit to Chiado');
  assert.ok(planWarnings(pb, { config, airports, anchor: 'Chiado' }).includes('Not walkable: about 40 min walk to Chiado'));
  assert.equal(relaxedNote(['walkable_off'], transit), 'Showing plans with stays up to 30 min by transit from Chiado');
  assert.notEqual(config.version, '2026-11-20.2'); // bumped for R61
  assert.equal(config.toggles.walkable_max_walk_min, 15); // a default, not a rule
});

test('AC126b: the trip\'s own limit ("very walkable" read as 10) → only the 8 min stay; soft → the fallback stops at a 20 min walk, never the 25 min one', () => {
  const v = { max_walk_min: 10, said: 'very walkable' };
  const hard = walkBrief(v);
  const r = curate(hard, flights(), [at('w8', 8, 10, 120), at('w14', 14, 11, 90), at('w25', 25, 12, 60)]);
  assert.deepEqual([...new Set(r.plans.map((p) => p.stay.id))], ['w8']);
  assert.equal(walkChipText(hard, config), 'Walk to Chiado · up to 10 min (you said "very walkable")');
  assert.equal(walkChipText(walkBrief({}), config), 'Walk to Chiado · up to 15 min');

  const soft = walkBrief({ ...v, strength: 'soft' });
  const r2 = curate(soft, flights(), [at('w14', 14, 11, 90), at('w25', 25, 12, 60)]);
  assert.ok(r2.plans.length >= 1 && r2.plans.every((p) => p.stay.id === 'w14'));
  const note = r2.notes.find((n) => n.code === 'soft_aside' && n.toggle === 'walkable');
  assert.equal(noteText(note, soft), 'No stays within a 10 min walk of Chiado for your dates; showing stays up to a 20 min walk.');
  // Hard at 10: the longer-walk row goes to 20, never 30.
  const r3 = curate(hard, flights(), [at('w14', 14, 11, 90), at('w25', 25, 12, 60)]);
  assert.equal(relaxationRows(r3.relaxations)[0].try, 'Allow up to a 20 min walk from Chiado');
});

test('R61: when the traveler named the place another way, the Stay row says what Chiado is', () => {
  const brief = makeBrief({ anchor: { value: 'Chiado', mark: 'inferred', said: 'touristy areas' }, toggles: { walkable: { on: true, mark: 'read' } } });
  assert.equal(anchorAbout(brief), 'Chiado = the centre / main sights; you said "touristy areas"');
  assert.equal(anchorAbout(makeBrief()), '');
  const r = curate(brief, flights(), [at('w9', 9, 10, 100)]);
  const st = stayTable(r.plans[0], r.plans, { ...ctxFor(brief), staysFor: r.staysFor });
  assert.equal(st.current.stay.sub, 'Hotel · 9 min walk to Chiado');
  assert.match(st.current.to_anchor.sub, /Chiado = the centre \/ main sights; you said "touristy areas"/);
});

test('AC126c: the walk chip menu offers presets (5 / 10 / 15 our usual / 20 / 30), transit and no check; a pick reads "(you set it)" and the run uses it', () => {
  const b = walkBrief({ max_walk_min: 10, said: 'very walkable' });
  const rows = walkMenuItems(b, config);
  assert.deepEqual(rows.map((r) => r.label), [
    'Up to 5 min walk', 'Up to 10 min walk (you said "very walkable")', 'Up to 15 min walk (our usual)', 'Up to 20 min walk', 'Up to 30 min walk',
    'Up to 30 min by transit', 'Any distance (no walk check)']);
  assert.deepEqual(rows.filter((r) => r.current).map((r) => r.label), ['Up to 10 min walk (you said "very walkable")']);
  // A value that isn't a preset gets its own row, in order.
  assert.ok(walkMenuItems(walkBrief({ max_walk_min: 12, said: 'a short walk' }), config).some((r) => r.current && r.label === 'Up to 12 min walk (you said "a short walk")'));

  const picked = setBriefField(b, 'toggle:walkable', rows.find((r) => r.label === 'Up to 20 min walk').value, places);
  assert.equal(walkChipText(picked, config), 'Walk to Chiado · up to 20 min (you set it)');
  assert.equal(picked.toggles.walkable.mark, 'set');
  const r = curate(picked, flights(), [at('w14', 14, 11, 90), at('w25', 25, 12, 60), at('w45', 45, 15, 50)]);
  assert.deepEqual([...new Set(r.plans.map((p) => p.stay.id))], ['w14']);
  assert.equal(walkCeiling(20, config), 40);
  const none = curate(picked, flights(), [at('w25', 25, 12, 60)]);
  assert.equal(relaxationRows(none.relaxations)[0].try, 'Allow up to a 40 min walk from Chiado');
  // Transit and no check.
  const transit = setBriefField(b, 'toggle:walkable', rows.at(-2).value, places);
  assert.equal(walkChipText(transit, config), 'Within 30 min of Chiado by transit (you set it)');
  assert.equal(setBriefField(b, 'toggle:walkable', rows.at(-1).value, places).toggles.walkable.on, false);
});
