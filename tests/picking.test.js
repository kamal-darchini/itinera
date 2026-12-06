// Picking plans (spec §4), live check, no-good-plan relaxations, overnight fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickPlans } from '../src/curation/pick.js';
import { noteText, blockingSentence, relaxationRows, relaxedNote, fewerLine } from '../src/curation/present.js';
import { config, makeBrief, rawFlight, rawStay, seg, nonstop, curate, runSample, LISBON_TEXT, LISBON_DATES, OSAKA_TEXT } from './helpers.js';

// AC15–AC17 name only totals, journey times and minutes, so the picker is
// given good offers with just those fields.
const F = (id, total, hours) => ({ id, total, journey_total_min: hours * 60 });
const L = (id, total, min) => ({ id, total, minutes_to_anchor: min });
const summary = (plans) => plans.map((p) => `${p.label}: ${p.flight.id}+${p.stay.id} $${p.total}`);

test('AC15: Cheapest good F1+L1 $1,400; Fastest F3+L1 $1,700; Best located F1+L2 $1,550', () => {
  const flights = [F('F1', 600, 14), F('F2', 700, 9), F('F3', 900, 8)];
  const stays = [L('L1', 800, 25), L('L2', 950, 8)];
  const { plans } = pickPlans(flights, stays, makeBrief(), config);
  assert.deepEqual(summary(plans), [
    'Lowest price: F1+L1 $1400',
    'Fastest: F3+L1 $1700',
    'Best located: F1+L2 $1550',
  ]);
});

test('AC16: with a $1,600 budget, Fastest becomes F2+L1 $1,500 (F3 breaks the cap); Best located stays F1+L2', () => {
  const flights = [F('F1', 600, 14), F('F2', 700, 9), F('F3', 900, 8)];
  const stays = [L('L1', 800, 25), L('L2', 950, 8)];
  const brief = makeBrief({ budget: { amount: 1600, mark: 'read' } });
  const { plans } = pickPlans(flights, stays, brief, config);
  assert.deepEqual(summary(plans), [
    'Lowest price: F1+L1 $1400',
    'Fastest: F2+L1 $1500',
    'Best located: F1+L2 $1550',
  ]);
});

test('AC17: the fastest flight saves only 1 h and no stay is 10 min closer → only Cheapest good', () => {
  const flights = [F('A', 600, 10), F('B', 650, 9)];
  const stays = [L('X', 800, 12), L('Y', 900, 5)];
  const { plans, fewer } = pickPlans(flights, stays, makeBrief(), config);
  assert.deepEqual(summary(plans), ['Lowest price: A+X $1400']);
  // Loop 1: More comfort is a third type; these stubs list no class (R20 reasons).
  assert.deepEqual(fewer.map((f) => f.code), ['no_faster', 'no_closer', 'comfort_no_class']);
});

test('Budget is not a filter: an over-budget Cheapest good is kept and marked; alternatives must fit', () => {
  const flights = [F('A', 900, 14), F('B', 1000, 8)];
  const stays = [L('X', 800, 25), L('Y', 850, 5)];
  const brief = makeBrief({ budget: { amount: 1500, mark: 'read' } });
  const { plans, over_budget } = pickPlans(flights, stays, brief, config);
  assert.deepEqual(summary(plans), ['Lowest price: A+X $1700']);
  assert.equal(over_budget, 200);
});

test('AC20: a live check raises the Cheapest good flight by $150, another plan becomes cheaper → selection re-runs and old → new is shown', () => {
  const back = { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] };
  // A: cheap and fast (5 h 30 out). B: $100 dearer, one stop, 8 h 15 out
  // (exactly 1.5 × the fastest, so it still passes F2).
  const A = rawFlight('A', [{ segments: [seg('SEA', '2027-03-12T09:00', '-08:00', 'BOS', '2027-03-12T17:30', '-05:00')] }, back], { fare: { adult: 500 } });
  const B = rawFlight('B', [{ segments: [
    seg('SEA', '2027-03-12T07:00', '-08:00', 'ORD', '2027-03-12T13:00', '-06:00'),
    seg('ORD', '2027-03-12T14:15', '-06:00', 'BOS', '2027-03-12T18:15', '-05:00')] }, back], { fare: { adult: 550 } });
  const stay = rawStay('S');
  const before = curate(makeBrief(), [A, B], [stay]);
  assert.equal(before.plans[0].flight.id, 'A');

  const liveCheck = { status: 'ok', source: 'FareSite', quotes: { A: { fare: { adult: 575 }, retrieved_at: new Date().toISOString() } } };
  const after = curate(makeBrief(), [A, B], [stay], { liveCheck });
  assert.equal(after.plans[0].flight.id, 'B', 'B is now Cheapest good');
  assert.deepEqual(after.price_changes, [{ id: 'A', before: 1000, after: 1150 }]);
  assert.ok(after.notes.some((n) => n.code === 'repicked'));
  assert.equal(noteText({ code: 'repicked' }), 'A live check changed a price, so we re-picked the plans.');
  const fastest = after.plans.find((p) => p.key === 'fastest');
  assert.equal(fastest.flight.id, 'A');
  assert.equal(fastest.flight.price_type, 'live_quote');
});

test('AC22: every flight fails Nonstop only → the blocking check is named and ≤ 3 relaxations show plan count and starting price', () => {
  const { result } = runSample(OSAKA_TEXT);
  assert.ok(result.closest && result.only_found && result.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.equal(result.blocking.check, 'T_nonstop');
  assert.equal(blockingSentence(result.blocking), 'Nonstop only ruled out every flight.');
  assert.ok(result.relaxations.length >= 1 && result.relaxations.length <= 3);
  assert.deepEqual(relaxationRows(result.relaxations).map((r) => [r.try, r.plans, r.from]), [['Allow 1 stop', '3', '$4,610']]);
});

test('AC24: the live-check source fails → it is named and plans are built from cached fares', () => {
  const r = curate(makeBrief(), [nonstop('a'), nonstop('b', '2027-03-12T11:00', '2027-03-12T19:30', { fare: { adult: 350 } })], [rawStay('s')],
    { liveCheck: { status: 'failed', source: 'Ignav' } });
  assert.equal(r.plans.length, 2); // decision #65: the other flight as the next lowest price
  assert.ok(r.plans.every((p) => p.flight.price_type === 'cached'));
  const note = r.notes.find((n) => n.code === 'live_failed');
  assert.equal(noteText(note), "Built from saved prices; Ignav didn't respond.");
});

test('AC28a: no flight passes an inferred No overnight flights → plans with overnight flights and the fallback note', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.equal(brief.toggles.no_overnight.mark, 'inferred');
  assert.equal(result.overnight_fallback, true);
  assert.equal(result.plans.length, 3);
  assert.ok(result.plans.every((p) => p.flight.directions[0].overnight));
  assert.equal(noteText(result.notes[0], brief), 'No daytime flights on this route; showing overnight options.');
});

test('AC28b: the same with the toggle set by the traveler → no plans; the R8 relaxations are shown', () => {
  const { result } = runSample(LISBON_TEXT, LISBON_DATES, [['toggle:no_overnight', { on: true }]]);
  assert.ok(result.closest && result.only_found && result.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.equal(result.overnight_fallback, false);
  assert.equal(result.blocking.check, 'T_no_overnight');
  assert.equal(blockingSentence(result.blocking), 'No overnight flights ruled out every flight.');
  const rows = relaxationRows(result.relaxations);
  assert.deepEqual(rows[0], { id: 'overnight_off', try: 'Allow overnight flights', plans: '3', from: '$2,492', apply: { turn_off_toggle: 'no_overnight' } });
});

test('D-09: after "Try this" the plans say which change is in force ("Showing plans with 1 stop allowed")', () => {
  const { brief, result } = runSample(OSAKA_TEXT);
  assert.equal(relaxedNote([result.relaxations[0].id], brief), 'Showing plans with 1 stop allowed');
  assert.equal(relaxedNote(['s1_45'], makeBrief()), 'Showing plans with stays up to 45 min from Chiado');
  assert.equal(relaxedNote([], brief), '');
});
