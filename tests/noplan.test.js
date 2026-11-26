// NOPLAN-1 (Kamal, after a Funchal search showed "no plans" with 2 flights found, both failing the flight checks):
// "avoid 'no plan' unless there is really no flight. Otherwise show whatever is available, with a note that these
// are not good options, but these are the only available. Do not put this as a hard rule; put it in the AI prompt."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBrief, rawFlight, rawStay, seg, curate } from './helpers.js';
import { flightDropsLine } from '../src/curation/engine.js';
import { titleFor } from '../src/curation/present.js';
import { flightPicks } from '../src/curation/rank.js';
import { checkLayout } from '../src/curation/layout.js';
import { closestNoteHtml, ONLY_FOUND_TEXT } from '../src/ui/app.js';
import { layoutSchema, layoutSystemPrompt, layoutInput } from '../lib/layout.ts';
import { askSystemPrompt } from '../lib/ask/schema.ts';
import { planFacts } from '../lib/ask/snapshot.ts';

const back = { segments: [
  seg('LIS', '2027-03-16T10:00', '+00:00', 'JFK', '2027-03-16T13:00', '-04:00'),
  seg('JFK', '2027-03-16T15:00', '-04:00', 'SEA', '2027-03-16T18:30', '-07:00')] };
// SEA → FNC shape: two stops out (F1); the second also has a 30-min connection (F3, too short).
const twoStop = (id, lay2) => rawFlight(id, [
  { segments: [
    seg('SEA', '2027-03-12T07:00', '-07:00', 'JFK', '2027-03-12T15:20', '-04:00'),
    seg('JFK', '2027-03-12T17:00', '-04:00', 'LIS', '2027-03-13T05:30', '+00:00'),
    seg('LIS', lay2, '+00:00', 'FNC', '2027-03-13T09:45', '+00:00')] },
  back], { fare: { adult: id === 'a' ? 600 : 700, child: 0 } });
const funchal = () => [twoStop('a', '2027-03-13T08:00'), twoStop('b', '2027-03-13T06:00')];
const manyStays = () => Array.from({ length: 30 }, (_, i) => rawStay(`s${i}`, { price: { nightly: 100 + i, taxes_total: 0, fees_per_night: 0 } }));

test('NOPLAN-1: 2 flights, both failing flight checks, many stays → closest plans with plain reasons, never "no plans"', () => {
  const r = curate(makeBrief(), funchal(), manyStays());
  assert.equal(r.counts.flights.passed, 0);
  assert.ok(r.plans.length >= 2, `${r.plans.length} plans`);
  assert.equal(r.closest, true);
  assert.equal(r.only_found, true);
  assert.deepEqual(new Set(r.plans.slice(0, 2).map((p) => p.flight.id)), new Set(['a', 'b']), 'each flight found leads a plan');
  for (const p of r.plans) {
    assert.ok(p.caveats.length, `${p.key} says what it misses`);
    for (const c of p.caveats) assert.doesNotMatch(c, /^(F\d|T_|S\d)|Misses one of our checks/, c);
  }
  assert.ok(r.plans.some((p) => p.caveats.some((c) => /stop/.test(c))));
  assert.ok(r.plans.some((p) => p.caveats.some((c) => /Short connection/.test(c))), 'a real risky connection, not "mixed airlines"');
  assert.notEqual(titleFor(r.plans.length, true), titleFor(0));
  // The Flights step shows them too, and the code line (until the AI's note lands) says they are the only ones.
  const fp = flightPicks(r.flights, makeBrief());
  assert.ok(fp.picks.length >= 1 && fp.closest, `${fp.picks.length} picks`);
  const none = flightPicks(r.flights.map((f) => ({ ...f, failures: [...f.failures, "F3"] })), makeBrief());
  assert.ok(none.picks.length >= 1 && none.only, "no near miss: the only flights found, never an empty step");
  assert.match(closestNoteHtml('mixf', fp, r), new RegExp(ONLY_FOUND_TEXT.slice(0, 30)));
  // The run's log line: counts per flight check only.
  assert.equal(flightDropsLine(r.flights), 'flight checks: looked=2 passed=0 F1=2 F3=1(too_short:1)');
});

test('NOPLAN-1: no flight at all still says so (no closest plans out of nothing)', () => {
  const r = curate(makeBrief(), [], manyStays());
  assert.equal(r.plans.length, 0);
  assert.equal(r.closest, false);
  assert.equal(titleFor(0), 'No plan passes every check.');
  // A flight with no price is not an option either (facts stay hard).
  const unpriced = twoStop('x', '2027-03-13T08:00');
  unpriced.fare = { adult: null, child: null };
  assert.equal(curate(makeBrief(), [unpriced], manyStays()).plans.length, 0);
});

test('NOPLAN-1: the AI decides the words: layout prompt, schema field and the chat rule; the code only checks them', () => {
  assert.match(layoutSystemPrompt(), /never say there are no plans while options exist/);
  assert.match(layoutSchema().properties.closest_note.description, /Never say there are no plans/);
  assert.match(askSystemPrompt({ onePage: true }), /all we found: say what they miss, never that there are none/);
  assert.match(askSystemPrompt({ onePage: true }), /misses_checks/);
  const r = curate(makeBrief(), funchal(), manyStays());
  const input = layoutInput(r, makeBrief());
  assert.equal(input.none_pass.only_found, true);
  assert.equal(input.none_pass.flights_found, 2);
  assert.equal(input.plans.length, r.plans.length, 'the model sees every closest plan');
  const note = 'Both flights found have 2 stops, more than usual; they are the only ones for these dates. Other dates may do better.';
  assert.equal(checkLayout({ closest_note: note }, input).layout.closest_note, note);
  assert.equal(checkLayout({ closest_note: 'Only 7 flights, from $99.' }, input).layout.closest_note, undefined, 'a number not in the summary is dropped');
  assert.equal(checkLayout({ closest_note: note }, { ...input, none_pass: undefined }).layout.closest_note, undefined, 'only when nothing passes');
  assert.equal(closestNoteHtml('mixf', { closest: true, only: true }, { ...r, layout: { closest_note: note } }).includes(note.slice(0, 20)), true);
  // The chat sees what each closest plan misses.
  assert.ok(planFacts(r).every((p) => p.misses_checks && p.misses_checks.length));
});
