// R53 (Loop 7 copy fixes, AC101–AC104; docs/design/copy-loop-6-7.md §D–E):
// three forms per stay wish, "on separate tickets", the child-fare short and
// full forms, and the Searching zero line. Strings only; no rule changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip } from '../src/intake/parse.js';
import { WISH_FORMS, wishNoun, wishConfirm, wishIf, STAY_WISHES } from '../src/curation/checks.js';
import {
  howWePicked, noteText, relaxationRows, deadEndLine, blockingSentence, comparisonTable, bookPanel, planWarnings,
  SEPARATE_TICKETS_TEXT, ZERO_PASSED_TEXT,
} from '../src/curation/present.js';
import { config, places, airports, NOW, TODAY, makeBrief, rawFlight, rawStay, seg, nonstop, curate } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const pets = { on: true, mark: 'read', items: ['pets'], soft_items: [] };
const stay = (id, nightly, wish_states = {}, over = {}) => rawStay(id, { price: { nightly, taxes_total: 0, fees_per_night: 0 }, wish_states, ...over });
const flights = () => [nonstop('F1'), nonstop('F2', '2027-03-12T11:00', '2027-03-12T19:30', { fare: { adult: 350 } })];
/** Everything a run shows in words. */
const allWords = (r, b) => JSON.stringify([howWePicked(r, b), r.notes.map((n) => noteText(n, b)), relaxationRows(r.relaxations), deadEndLine(r), blockingSentence(r.blocking), r.blocking]);
const BANNED = /Requiring pets|if they have pets|confirms kitchen|ruled out every stay/;

test('L7-D5: every stay wish has a noun, confirm and if form (the §E1 table)', () => {
  assert.deepEqual(Object.keys(WISH_FORMS).sort(), [...STAY_WISHES].sort());
  assert.deepEqual([wishNoun('pets'), wishConfirm('pets'), wishIf('pets')], ['pets', 'pets are allowed', 'they allow pets']);
  assert.deepEqual([wishNoun('kitchen'), wishConfirm('kitchen'), wishIf('kitchen')], ['a kitchen', 'a kitchen', 'they have a kitchen']);
  assert.deepEqual([wishNoun('separate_beds'), wishConfirm('separate_beds'), wishIf('separate_beds')], ['separate beds', 'separate beds', 'there are separate beds']);
  assert.equal(wishIf('breakfast'), 'breakfast is included');
  assert.equal(wishNoun('accessibility'), 'step-free access');
});

test('AC101 (a): pets not stated → "No stay we found confirms pets are allowed."; R8 "…if they allow pets"; How we picked "…if they allow pets (2)"', () => {
  const b = makeBrief({ toggles: { must_haves: pets } });
  const r = curate(b, flights(), [stay('L1', 200, { pets: 'unknown' }, { source: 'LiteAPI' }), stay('L2', 240, { pets: 'unknown' }, { source: 'LiteAPI' })]);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.equal(blockingSentence(r.blocking), 'No stay we found confirms pets are allowed.');
  const rows = relaxationRows(r.relaxations).map((x) => x.try);
  assert.ok(rows.includes("Include stays that don't say if they allow pets"), JSON.stringify(rows));
  assert.ok(rows.includes("Don't require pets"));
  assert.deepEqual(howWePicked(r, b).rows.find((x) => /pets/.test(x.check)), { check: "Stays: LiteAPI doesn't say if they allow pets", dropped: 2 });
  assert.doesNotMatch(allWords(r, b), BANNED);
});

test('AC101 (b): every stay says no to pets → "Every stay we found says no to pets."; no "Include…" row', () => {
  const b = makeBrief({ toggles: { must_haves: pets } });
  const r = curate(b, flights(), [stay('L1', 200, { pets: 'no' }), stay('L2', 240, { pets: 'no' })]);
  assert.equal(blockingSentence(r.blocking), 'Every stay we found says no to pets.');
  assert.ok(!relaxationRows(r.relaxations).some((x) => x.try.startsWith('Include stays')));
  assert.doesNotMatch(allWords(r, b), BANNED);
});

test('AC101 (c): separate beds, the not-stated stay → "Include stays that don\'t say if there are separate beds"', () => {
  const b = makeBrief({ toggles: { separate_beds: { on: true, mark: 'set' } } });
  const r = curate(b, [nonstop('F1')], [stay('double', 125, { separate_beds: 'no' }), stay('unsaid', 112.5, { separate_beds: 'unknown' })]);
  assert.ok(relaxationRows(r.relaxations).some((x) => x.try === "Include stays that don't say if there are separate beds"));
});

test('AC101 (d): "a kitchen would be nice", none states it → How we picked "No stay confirms a kitchen, so we included stays that don\'t say."', () => {
  const b = makeBrief({ toggles: { must_haves: parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, a kitchen would be nice', places, TODAY).toggles.must_haves } });
  const r = curate(b, [nonstop('F1')], [stay('A', 100, { kitchen: 'unknown' }), stay('B', 120, { kitchen: 'unknown' })]);
  assert.ok(r.plans.length >= 1);
  assert.match(howWePicked(r, b).rules, /No stay confirms a kitchen, so we included stays that don't say\./);
  assert.equal(noteText(r.notes.find((n) => n.code === 'unstated_ok'), b), "No stay confirms a kitchen for your dates; showing stays that don't say.");
  assert.doesNotMatch(allWords(r, b), BANNED);
});

test('AC101: 2-city blocking line names the city ("No stay we found in Porto confirms pets are allowed.")', () => {
  assert.equal(blockingSentence({ kind: 'stay', check: 'T_unstated:pets', name: '', part: { city: 'Porto' } }), 'No stay we found in Porto confirms pets are allowed.');
  assert.equal(blockingSentence({ kind: 'stay', check: 'T_no:kitchen', name: '', part: { city: 'Porto' } }), 'Every stay we found in Porto says no to a kitchen.');
  // Other blocking names are unchanged.
  assert.equal(blockingSentence({ kind: 'flight', check: 'T_nonstop', name: 'Nonstop only' }), 'Nonstop only ruled out every flight.');
});

test('AC102: F3 causes read "may be on separate tickets (mixed airlines)" and "on separate tickets"; How we pick has the sentence', () => {
  const at = (min) => { const t = 8 * 60 + min; return `2027-03-12T${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const via = (id, { first = 240, layover = 90, ticketing = 'single', change = false } = {}) => rawFlight(id, [{ segments: [
    seg('SEA', at(0), '-05:00', 'ORD', at(first), '-05:00'),
    seg(change ? 'MDW' : 'ORD', at(first + layover), '-05:00', 'BOS', at(600), '-05:00')] },
  { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] }], { ticketing });
  const fl = [
    via('m1', { ticketing: null }), via('m2', { ticketing: null }), via('mlong', { first: 120, layover: 360, ticketing: null }),
    via('s1', { ticketing: 'separate' }), via('s2', { ticketing: 'separate' }),
    via('ap', { change: true }), via('short', { layover: 45 }),
    via('long1', { first: 120, layover: 360 }), via('long2', { first: 120, layover: 360 }),
  ];
  const r = curate(makeBrief(), fl, [rawStay('s')]);
  const row = howWePicked(r).rows.find((x) => x.check.startsWith('Flights: risky connection'));
  assert.equal(row.check, 'Flights: risky connection: 3 may be on separate tickets (mixed airlines), 2 on separate tickets, 1 airport change, 1 too short, 2 over 5 h');
  assert.equal(SEPARATE_TICKETS_TEXT, "Separate tickets: if the first flight is late, the second airline doesn't have to rebook you, so we leave these out.");
  assert.match(read('src/ui/app.js'), /\['Safe connections', `[^`]*one ticket\. \$\{SEPARATE_TICKETS_TEXT\}`\]/);
});

test('AC103: child fare: short form in Good to know, full sentence in the Book panel, with plurals', () => {
  const r = curate(makeBrief(), [nonstop('F1', undefined, undefined, { children_priced_as_adults: true })], [rawStay('s')]);
  const plan = r.plans[0];
  assert.ok(plan.flight.children_as_adults);
  const forKids = (n) => makeBrief({ travelers: { adults: 2, children: Array.from({ length: n }, () => ({ age: 8 })), mark: 'read', ages_missing: false } });
  const ctx = (b) => ({ brief: b, config, baseConfig: config, airports, now: NOW, sample: false });
  const know = (b) => comparisonTable([plan], ctx(b)).rows.find((x) => x.id === 'warnings').cells[0].main;
  assert.match(know(forKids(1)), /Child priced as an adult \(may cost less\)/);
  assert.match(know(forKids(2)), /Children priced as adults \(may cost less\)/);
  const book = (b) => bookPanel(plan, ctx(b)).rows[0].saw.subs;
  assert.ok(book(forKids(1)).includes("We priced your child at the adult fare. The airline's child fare may be lower; check on the site."));
  assert.ok(book(forKids(2)).includes("We priced your 2 children at the adult fare. The airline's child fares may be lower; check on the site."));
  // The comparison carries only the short form.
  const words = JSON.stringify(comparisonTable([plan], ctx(forKids(2))));
  assert.doesNotMatch(words, /We priced your|adult fare/);
  assert.ok(planWarnings(plan, { children: 2 }).includes('Children priced as adults (may cost less)'));
});

test('AC104: Searching zero line', () => {
  assert.equal(ZERO_PASSED_TEXT, "None passed. Next we'll show why, and any change that would work.");
  const src = ['src/curation/present.js', 'src/ui/app.js'].map(read).join('\n');
  assert.doesNotMatch(src.replace(/any change that would work/g, ''), /changes that would work/);
});
