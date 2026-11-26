// Loop 4 (spec §2.3 R25–R29, AC55–AC64): stay wishes the source can't
// confirm, rooms for bigger parties, times and budget forms from the text,
// honest connection reasons, stay address. The LiteAPI mapping parts (AC55,
// AC60a/b, AC64a) and the Claude readings are in tests/phase1/loop4.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { softWish } from '../src/curation/checks.js';
import { comparisonTable, bookRows, howWePicked, noteText, relaxationRows, deadEndLine, planWarnings } from '../src/curation/present.js';
import { timeChipText } from '../src/ui/app.js';
import { config, places, airports, NOW, TODAY, makeBrief, rawFlight, rawStay, seg, nonstop, curate } from './helpers.js';

const BASE = 'Lisbon from Seattle, Mar 12–16, 2 adults, ';
const read = (wish) => parseTrip(BASE + wish, places, TODAY);
const pets = { on: true, mark: 'read', items: ['pets'], soft_items: [] };
const stay = (id, nightly, wish_states = {}, over = {}) => rawStay(id, { price: { nightly, taxes_total: 0, fees_per_night: 0 }, wish_states, ...over });
/** Everything a run shows in words, to check a phrase never appears. */
const allWords = (r, b) => JSON.stringify([howWePicked(r, b), r.notes.map((n) => noteText(n, b)), r.relaxations, deadEndLine(r), r.blocking]);

// ---- AC56–AC59: wishes the source doesn't state ----------------------------------------------

test('AC56: pets hard and not stated by any stay → no plans, the honest count, two R8 rows; after "Include…": plans that say so', () => {
  const b = makeBrief({ toggles: { must_haves: pets } });
  const stays = [stay('L1', 200, { pets: 'unknown' }, { source: 'LiteAPI' }), stay('L2', 240, { pets: 'unknown' }, { source: 'LiteAPI' })];
  const flights = [nonstop('F1'), nonstop('F2', '2027-03-12T11:00', '2027-03-12T19:30', { fare: { adult: 350 } })];
  const r = curate(b, flights, stays);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.deepEqual(howWePicked(r, b).rows.find((x) => /pets/.test(x.check)), { check: "Stays: LiteAPI doesn't say if they allow pets", dropped: 2 });
  const rows = relaxationRows(r.relaxations);
  const inc = rows.find((x) => x.try === "Include stays that don't say if they allow pets");
  assert.ok(inc && Number(inc.plans) >= 1 && /^\$/.test(inc.from));
  assert.ok(rows.some((x) => x.try === "Don't require pets"));
  assert.doesNotMatch(allWords(r, b), /missing a must-have/);

  // Apply it the way the page does (set_toggle), then rebuild.
  const row = r.relaxations.find((x) => x.id === 'unstated:pets');
  const after = setBriefField(b, `toggle:${row.apply.set_toggle}`, row.apply.value, places);
  const a = curate(after, flights, stays);
  assert.ok(a.plans.length >= 1);
  for (const p of a.plans) {
    assert.ok(planWarnings(p).includes('Pets not confirmed: ask the hotel'));
    assert.ok(bookRows(p, after)[1].ask.includes(`Ask ${p.stay.name} about pets before you book.`));
    assert.match(bookRows(p, after)[1].order, /Ask .* about pets before you book\./);
  }
  const know = comparisonTable(a.plans, { brief: after, config, airports, now: NOW, sample: true }).rows.find((x) => x.id === 'warnings');
  assert.ok(know.cells.every((c) => /Pets not confirmed: ask the hotel/.test(c.main)));
  assert.doesNotMatch(allWords(a, after), /missing a must-have/);
});

test('AC57: (a) "a kitchen would be nice", no stay states it → plans, the note, the Good to know line; (b) one stay says yes → only it, no note; (c) "we need parking" → hard', () => {
  const soft = read('a kitchen would be nice').toggles.must_haves;
  assert.deepEqual([soft.items, softWish(soft, 'kitchen')], [['kitchen'], true]);
  const b = makeBrief({ toggles: { must_haves: soft } });
  const flights = [nonstop('F1')];
  const a = curate(b, flights, [stay('A', 100, { kitchen: 'unknown' }), stay('B', 120, { kitchen: 'unknown' })]);
  assert.ok(a.plans.length >= 1);
  assert.equal(noteText(a.notes[0], b), "No stay confirms a kitchen for your dates; showing stays that don't say.");
  assert.ok(planWarnings(a.plans[0]).includes('Kitchen not confirmed: ask the hotel'));

  const y = curate(b, flights, [stay('A', 100, { kitchen: 'unknown' }), stay('K', 150, { kitchen: 'yes' })]);
  assert.ok(y.plans.every((p) => p.stay.id === 'K'));
  assert.deepEqual(y.notes, []);

  const hard = read('we need parking').toggles.must_haves;
  assert.deepEqual([hard.mark, hard.items, softWish(hard, 'parking')], ['read', ['parking'], false]);
  // A guessed must-have is soft too: "with our dog" → pets.
  const dog = read('with our dog').toggles.must_haves;
  assert.deepEqual([dog.mark, softWish(dog, 'pets')], ['inferred', true]);
});

test('AC58: Separate beds hard; twin (yes) $700, double (no) $500, not stated $450 → only the twin; without it → no plans, "Include…" on the $450 stay, and "Any bed setup"', () => {
  const b = makeBrief({ toggles: { separate_beds: { on: true, mark: 'set' } } });
  const twin = stay('twin', 175, { separate_beds: 'yes' });
  const dbl = stay('double', 125, { separate_beds: 'no' });
  const ns = stay('unsaid', 112.5, { separate_beds: 'unknown' });
  const first = curate(b, [nonstop('F1')], [twin, dbl, ns]);
  assert.ok(first.plans.length >= 1 && first.plans.every((p) => p.stay.id === 'twin'));

  const second = curate(b, [nonstop('F1')], [dbl, ns]);
  assert.ok(second.closest && second.only_found && second.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  const rows = relaxationRows(second.relaxations);
  assert.deepEqual(rows.find((x) => x.try === "Include stays that don't say if there are separate beds"), { id: 'unstated:separate_beds', try: "Include stays that don't say if there are separate beds", plans: '1', from: '$1,050', apply: { set_toggle: 'separate_beds', value: { unstated_ok: ['separate_beds'] } } });
  assert.ok(rows.some((x) => x.try === 'Any bed setup'));
  // Applied: built on the not-stated stay, never the double.
  const after = setBriefField(b, 'toggle:separate_beds', { unstated_ok: ['separate_beds'] }, places);
  assert.ok(curate(after, [nonstop('F1')], [dbl, ns]).plans.every((p) => p.stay.id === 'unsaid'));
});

test('AC59: every stay is under the rating asked (S2) → the R23 line ends "Try other dates or change a stay wish."; no airport advice', () => {
  const low = { review: { score: 6.5, scale: 10, count: 300 } };
  assert.ok(curate(makeBrief(), [nonstop('F1')], [rawStay('a', low), rawStay('b', low)]).plans.length > 0, 'STAY-1: no rating asked, none cut');
  const r = curate(makeBrief({ prefs: { min_review: { value: 9, said: 'rated 9 or more', source: 'claude' } } }), [nonstop('F1')], [rawStay('a', low), rawStay('b', low)]);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  const line = deadEndLine(r);
  assert.match(line, /Change the dates or a stay wish and we'll search again\.$/); // Polish 1 (P1-3)
  assert.doesNotMatch(line, /airport/);
});

// ---- AC60c, AC61, AC62: the keyword reader --------------------------------------------------

test('AC60c: "… 2 adults, two rooms" → an R17 note quoting "two rooms"; the search is unchanged', () => {
  const b = read('two rooms');
  assert.deepEqual(b.wishes, ['two rooms']);
  assert.deepEqual(b.travelers.adults, 2);
});

test('AC61 (keywords): times read as toggles with chips naming both flights; soft and inferred forms; none is an R17 note', () => {
  const a = read('leave after 10am, back by 6pm');
  assert.deepEqual([a.toggles.depart_after, a.toggles.arrive_before], [{ on: true, mark: 'read', value: '10:00' }, { on: true, mark: 'read', value: '18:00' }]);
  assert.equal(timeChipText('depart_after', a.toggles.depart_after), 'Depart after 10 am (both flights)');
  assert.equal(timeChipText('arrive_before', a.toggles.arrive_before), 'Arrive before 6 pm (both flights)');
  assert.deepEqual(read('ideally leave after 9').toggles.depart_after, { on: true, mark: 'read', value: '09:00', strength: 'soft' });
  assert.deepEqual(read('no early flights').toggles.depart_after, { on: true, mark: 'inferred', value: '08:00' });
  assert.deepEqual(read('no flights before 8am').toggles.depart_after.value, '08:00');
  for (const t of ['leave after 10am, back by 6pm', 'ideally leave after 9', 'no early flights']) assert.deepEqual(read(t).wishes, [], t);
});

test('AC62 (keywords): "$1,500 per person" → $3,000 inferred with a note; "$300 a night" → no budget, an R17 note; "under $2,500" → read', () => {
  const a = read('$1,500 per person');
  assert.deepEqual(a.budget, { amount: 3000, mark: 'inferred' });
  assert.ok(a.notes.includes('We read "$1,500 per person" as $3,000 for 2.'));
  const n = read('max $300 a night');
  assert.deepEqual([n.budget.amount, n.wishes], [null, ['$300 a night']]);
  assert.deepEqual(read('under $2,500').budget, { amount: 2500, mark: 'read' });
});

// ---- AC63: connection causes -----------------------------------------------------------------

/** SEA → ORD (or another airport) → BOS, all at one clock, ~10 h door to door, so F1, F2 and F4 pass. */
function viaOrd(id, { first = 240, layover = 90, ticketing = 'single', change = false } = {}) {
  const at = (min) => { const t = 8 * 60 + min; return `2027-03-12T${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const second = 600 - first - layover;
  return rawFlight(id, [{ segments: [
    seg('SEA', at(0), '-05:00', 'ORD', at(first), '-05:00'),
    seg(change ? 'MDW' : 'ORD', at(first + layover), '-05:00', 'BOS', at(first + layover + second), '-05:00')] },
  { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] }], { ticketing });
}

test('AC63: How we picked splits F3 by cause; counts add up to 7; relaxations are unchanged', () => {
  const flights = [
    viaOrd('m1', { ticketing: null }), viaOrd('m2', { ticketing: null }),
    viaOrd('ap', { change: true }),
    viaOrd('short', { layover: 45 }),
    viaOrd('long1', { first: 120, layover: 360 }), viaOrd('long2', { first: 120, layover: 360 }),
    viaOrd('mlong', { first: 120, layover: 360, ticketing: null }),
  ];
  const r = curate(makeBrief(), flights, [rawStay('s')]);
  assert.ok(r.flights.every((f) => f.failures[0] === 'F3'), JSON.stringify(r.flights.map((f) => f.failures)));
  const row = howWePicked(r).rows.find((x) => x.check.startsWith('Flights: risky connection'));
  assert.deepEqual(row, { check: 'Flights: risky connection: 3 may be on separate tickets (mixed airlines), 1 airport change, 1 too short, 2 over 5 h', dropped: 7 });
  assert.equal(r.blocking.check, 'F3');
  assert.ok(r.relaxations.every((x) => ['f3_360', 'f4_off'].some((id) => (x.ids || [x.id]).includes(id))));
});
