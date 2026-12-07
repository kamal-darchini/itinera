// Loop 7, multi-city phase 1 (spec R46–R51, AC93–AC95, AC97–AC99; copy
// docs/design/multi-city.md §A). Keyword reader with ITINERA_MULTI_CITY on, and
// the 2-city curation on hand-made offers. Server side (Claude, switch, search,
// run record) is in tests/phase1/loop7.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField, isMultiCity, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs } from '../src/trip/compose.js';
import { noteText, blockingSentence, deadEndLine, fewerLine, countsLine, relaxationRows } from '../src/curation/present.js';
import { config, places, airports, NOW, TODAY, rawFlight, rawStay, seg } from './helpers.js';

const ON = { multiCity: true };
const read = (t, opts = ON) => parseTrip(t, places, TODAY, opts);
const AC93A = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';

// ---- AC93–AC95: reading two cities ---------------------------------------------------------

test('AC93 (keyword fallback, decision #58): two cities are read; nights and the way between are asked, never guessed', () => {
  // The Claude reader fills nights and the mode (tests/phase1/loop7.test.ts); this fallback asks.
  const b = read(AC93A);
  assert.ok(isMultiCity(b));
  assert.deepEqual(b.cities.map((c) => [c.value, c.nights, c.anchor.value]), [['lisbon', null, 'Chiado'], ['porto', null, 'Ribeira']]);
  assert.deepEqual([b.destination.value, b.between[0].mode, b.unsupported], ['lisbon', null, null]);
  const [nights, between] = b.questions;
  assert.equal(nights.text, 'How many nights in Lisbon and in Porto?');
  assert.ok(nights.options.length <= 4);
  assert.equal(nights.options[0].label, '4 in Lisbon, 3 in Porto');
  for (const o of nights.options) assert.ok(o.value[0] + o.value[1] === 7 && o.value.every((n) => n >= 1));
  assert.equal(between.text, 'How will you get from Lisbon to Porto?');
  assert.equal(between.helper, "We can add a flight to the plan. We don't search trains or buses yet.");
  assert.deepEqual(between.options.map((o) => [o.value, o.label]), [['flight', 'Add a flight'], ['ground', 'Train or bus'], ['self', "We'll arrange it"]]);
  assert.equal(read(AC93A.replace('2 adults', '1 adult')).questions.find((x) => x.id === 'between').options[2].label, "I'll arrange it");
  const c = setBriefField(b, 'city_nights', [4, 3], places);
  assert.deepEqual([c.cities.map((x) => x.nights), c.questions.map((q) => q.id)], [[4, 3], ['between']]);
  for (const m of ['flight', 'ground', 'self']) {
    const d = setBriefField(c, 'between', m, places);
    assert.deepEqual([d.between[0].mode, d.questions.length], [m, 0]);
  }
});

test('AC95a–e (trip model P5): 3 cities and one-way are trips now; 0 nights in a city (as answered) and 22 nights are not; Rome is named as not in the prototype', () => {
  const three = read('Seattle to Lisbon, Porto and Paris, Mar 3 – 10, 2 adults');
  assert.deepEqual([three.unsupported, three.cities.map((c) => c.value), three.between.length], [null, ['lisbon', 'porto', 'paris'], 2]);
  assert.match(three.questions.map((q) => q.text).join(' | '), /How many nights in Lisbon, Porto and Paris\?/);
  const zero = setBriefField(read('Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults'), 'city_nights', [7, 0], places);
  assert.equal(zero.unsupported, 'nights');
  assert.equal(read('Seattle to Lisbon and Porto, Mar 1 – 23, 2 adults').unsupported, 'nights');
  const oneWay = read('One way from Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults');
  assert.deepEqual([oneWay.unsupported, oneWay.trip_end], [null, 'none']);
  const rome = read('Lisbon and Rome from Seattle, Mar 12–16, 2 adults');
  assert.deepEqual([rome.unsupported, rome.notes], ['destinations', ['We read 2 destinations: Lisbon and Rome.']]);
});

test('AC95f: with the switch off, a 2-city text reads exactly as AC4 today', () => {
  const off = read('Lisbon and Porto from Seattle, Mar 12–16, 2 adults', {});
  assert.deepEqual([off.unsupported, isMultiCity(off), off.extra_destinations], ['destinations', false, ['porto']]);
});

// ---- AC97–AC99: the 2-city plan --------------------------------------------------------------

const DATES = { start: '2027-03-03', change: '2027-03-07', end: '2027-03-10' };
/** A one-direction flight: dep / arr as "YYYY-MM-DDTHH:MM" with zones. */
const leg = (id, fare, from, dep, depTz, to, arr, arrTz, extra = {}) => rawFlight(id, [{ segments: [seg(from, dep, depTz, to, arr, arrTz)] }], { fare: { adult: fare, child: fare }, ...extra });
const oneStop = (id, fare, from, dep, depTz, via, arr1, depVia, viaTz, to, arr, arrTz) =>
  rawFlight(id, [{ segments: [seg(from, dep, depTz, via, arr1, viaTz), seg(via, depVia, viaTz, to, arr, arrTz)] }], { fare: { adult: fare, child: fare } });
const stay = (id, nightly, over = {}) => rawStay(id, { price: { nightly, taxes_total: 0, fees_per_night: 0 }, ...over });

/** A complete 2-city brief: 4 nights in Lisbon, 3 in Porto, a flight between (as the Claude reader or the answers give it). */
function brief2(text = AC93A) {
  return setBriefField(setBriefField(read(text), 'city_nights', [4, 3], places), 'between', 'flight', places);
}
function run(b, legRaws, cityStays, extra = {}) {
  const legs = multiLegs(b, DATES).map((l, i) => ({ ...l, raws: legRaws[i] }));
  return runMultiCuration({ brief: b, config, airports, places, now: NOW, dates: DATES, legs, cityStays, maxWindows: 3, ...extra });
}
const OUT = [
  // All 9 h, so F2 passes for each; the cheapest (A) can't have L2's window, B can.
  leg('A', 500, 'SEA', '2027-03-03T22:00', '-08:00', 'LIS', '2027-03-04T15:00', '+00:00'), // lands Mar 4
  leg('B', 520, 'SEA', '2027-03-03T06:30', '-08:00', 'LIS', '2027-03-03T23:30', '+00:00'), // lands Mar 3
  leg('C', 700, 'SEA', '2027-03-03T23:00', '-08:00', 'LIS', '2027-03-04T16:00', '+00:00'),
  leg('D', 300, 'SEA', '2027-03-06T22:00', '-08:00', 'LIS', '2027-03-07T15:00', '+00:00'), // lands Mar 7: 0 nights in Lisbon
];
const BETWEEN = [60, 80, 120].map((f, i) => leg(`M${i}`, f, 'LIS', `2027-03-07T${String(9 + i).padStart(2, '0')}:00`, '+00:00', 'OPO', `2027-03-07T${String(10 + i).padStart(2, '0')}:00`, '+00:00'));
const HOME = [600, 650, 720].map((f, i) => leg(`H${i}`, f, 'OPO', `2027-03-10T${String(8 + i).padStart(2, '0')}:00`, '+00:00', 'SEA', `2027-03-10T${String(14 + i).padStart(2, '0')}:00`, '-08:00'));
/** Lisbon: L2 is cheaper but only offered for the Mar 3 window (flight B's), never flight A's. */
const lisbon = (w) => [stay('L1', 100), stay('L3', 140), ...(w.check_in === '2027-03-03' ? [stay('L2', 60)] : [])];
const porto = () => [stay('P1', 90), stay('P2', 110), stay('P3', 150)];
const cityStays = (city, w) => (city === 'lisbon' ? lisbon(w) : porto());

test('AC97: one plan, the lowest total over every valid combination (brute force); 3 one-way flights; the two-city lines', () => {
  const b = brief2();
  const r = run(b, [OUT, BETWEEN, HOME], cityStays);
  // Decision #65: no better hotel or flight here, so the next lowest totals fill the list.
  assert.deepEqual(r.plans.map((x) => x.key), ['cheapest', 'other_1', 'other_2']);
  assert.ok(r.plans.slice(1).every((x) => x.total > r.plans[0].total && x.misses.length === 0));
  const p = r.plans[0];
  // Brute force: every out flight × Lisbon stay offered for its window × between × Porto stay × home.
  const land = { A: '2027-03-04', B: '2027-03-03', C: '2027-03-04', D: '2027-03-07' };
  const fares = (list) => Object.fromEntries(list.map((f) => [f.id, f.fare.adult * 2]));
  const [fo, fb, fh] = [fares(OUT), fares(BETWEEN), fares(HOME)];
  let best = Infinity;
  for (const o of OUT) {
    const nights1 = (Date.parse(DATES.change) - Date.parse(land[o.id])) / 864e5;
    if (nights1 < 1) continue;
    for (const s1 of lisbon({ check_in: land[o.id] })) for (const m of BETWEEN) for (const s2 of porto()) for (const h of HOME) {
      best = Math.min(best, fo[o.id] + s1.price.nightly * nights1 + fb[m.id] + s2.price.nightly * 3 + fh[h.id]);
    }
  }
  assert.equal(p.total, best);
  assert.deepEqual([p.flights.map((f) => f.id), p.stays.map((s) => s.id)], [['B', 'M0', 'H0'], ['L2', 'P1']]); // L2 only with flight B
  assert.ok(p.flights.every((f) => f.failures.length === 0) && p.stays.every((s) => s.failures.length === 0));
  assert.ok(!p.flights.some((f) => f.id === 'D'), 'a first flight leaving Lisbon < 1 night is never used');
  assert.equal(fewerLine({ ...r, plans: [p] }, config, b), 'Only 1 plan: no other flight or stay set differs from Lowest price.'); // decision #65
  assert.equal(noteText(r.notes.find((n) => n.code === 'multi_one_way'), b), "Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.");
  assert.match(countsLine(r), /^Flights that passed: 4 of 4 to Lisbon, 3 of 3 to Porto, 3 of 3 home\. Stays: /);
  // Ground: 2 one-way flights and the "on your own" note, with the change day.
  const g = setBriefField(b, 'between', 'ground', places);
  const rg = run(g, [OUT, HOME], cityStays);
  assert.equal(noteText(rg.notes.find((n) => n.code === 'multi_one_way'), g), "Priced as 2 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.");
  assert.equal(noteText(rg.notes.find((n) => n.code === 'multi_between'), g), "You take a train or bus from Lisbon to Porto on Sun Mar 7. We don't search those yet, so this plan has no transport that day.");
  assert.deepEqual(rg.plans[0].stays.map((s) => [s.id, s.check_in_date, s.check_out_date]), [['L2', '2027-03-03', '2027-03-07'], ['P1', '2027-03-07', '2027-03-10']]);
  const self = run(setBriefField(b, 'between', 'self', places), [OUT, HOME], cityStays);
  assert.equal(noteText(self.notes.find((n) => n.code === 'multi_between'), b), 'You get from Lisbon to Porto on Sun Mar 7 on your own. This plan has no transport that day.');
});

test('AC98a: Nonstop soft; Lisbon → Porto has no nonstop → set aside for that flight only, with its note', () => {
  const b = brief2(`${AC93A}, nonstop if possible`);
  assert.equal(b.toggles.nonstop_only.strength, 'soft');
  const outWithStop = oneStop('S1', 450, 'SEA', '2027-03-03T08:00', '-08:00', 'JFK', '2027-03-03T16:00', '2027-03-03T18:00', '-05:00', 'LIS', '2027-03-04T06:30', '+00:00');
  const betweenStops = [oneStop('MB', 60, 'LIS', '2027-03-07T08:00', '+00:00', 'MAD', '2027-03-07T10:00', '2027-03-07T11:30', '+01:00', 'OPO', '2027-03-07T12:00', '+00:00')];
  const r = run(b, [[OUT[0], outWithStop], betweenStops, HOME], cityStays);
  assert.equal(r.plans.length, 3); // decision #65
  assert.deepEqual(r.plans[0].flights.map((f) => f.id), ['A', 'MB', 'H0']); // nonstop kept out and home
  assert.deepEqual(r.set_aside, ['nonstop_only']);
  assert.equal(noteText(r.notes.find((n) => n.code === 'soft_aside_leg'), b), 'No nonstop flights from Lisbon to Porto for your dates; showing flights with 1 stop.');
});

test('AC98b: walkable stays are measured to their own city\'s anchor (Chiado, Ribeira)', () => {
  const b = brief2(`${AC93A}, walkable to the old town`);
  const far = (id) => stay(id, 80, { to_anchor: { walk_min: 25, transit_min: 12 } });
  const r = run(b, [OUT, BETWEEN, HOME], (city) => (city === 'lisbon' ? [stay('L1', 100), far('LF')] : [stay('P1', 90), far('PF')]));
  const labels = r.dropped.map((d) => `${d.part}: ${d.label}`);
  assert.ok(labels.includes('Lisbon: Stays: more than 15 min walk from Chiado'), labels.join(' | '));
  assert.ok(labels.includes('Porto: Stays: more than 15 min walk from Ribeira'), labels.join(' | '));
});

test('AC99a: Nonstop hard and no nonstop Lisbon → Porto → no plans; the sentence names the flight; "Allow 1 stop" works for every flight', () => {
  const b = brief2(`${AC93A}, nonstop only`);
  const betweenStops = [oneStop('MB', 60, 'LIS', '2027-03-07T08:00', '+00:00', 'MAD', '2027-03-07T10:00', '2027-03-07T11:30', '+01:00', 'OPO', '2027-03-07T12:00', '+00:00')];
  const r = run(b, [OUT, betweenStops, HOME], cityStays);
  assert.equal(r.plans.length, 0);
  assert.equal(blockingSentence(r.blocking), 'Nonstop only ruled out every flight from Lisbon to Porto.');
  const rows = relaxationRows(r.relaxations);
  assert.equal(rows[0].try, 'Allow 1 stop');
  assert.ok(Number(rows[0].plans) >= 1 && /^\$/.test(rows[0].from));
  const applied = setBriefField(b, `toggle:${r.relaxations[0].apply.turn_off_toggle}`, { on: false }, places);
  assert.equal(run(applied, [OUT, betweenStops, HOME], cityStays).plans[0].key, 'cheapest');
});

test('STAY-1, 2 cities: lower rated, unscored and unstated stays are listed in each city; the plans use the well rated while one fits; the drops are counted', () => {
  const bath = (bathroom) => ({ room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom } });
  const r = run(brief2(), [OUT, BETWEEN, HOME], (city) => (city === 'lisbon'
    ? [stay('L76', 50, { review: { score: 7.6, scale: 10, count: 900 } }), stay('L90', 60, { review: { score: 9, scale: 10, count: 900 } }), stay('L0', 20, { review: { score: 0, scale: 10, count: 0 } }), stay('Lu', 10, { room: { type: 'Double', rooms: 1, beds: '1 double', bathroom: 'private' } })]
    : [stay('Phostel', 15, { type: 'Hostels', ...bath(undefined) }), stay('Pshared', 10, { type: 'Hotels', ...bath('shared') }), stay('P1', 90)]));
  assert.deepEqual(r.plans[0].stays.map((s) => s.id), ['L90', 'P1']);
  assert.ok(r.plans.every((p) => p.stays[0].id !== 'Lu'), 'capacity not stated: listed, never pre-picked while a stated one fits');
  for (const p of r.plans) assert.ok(p.stays.every((s) => s.rating_tier === 4) || p.caveats.some((c) => /^Lisbon stay: Rated 7\.6/.test(c)), JSON.stringify(p.caveats));
  assert.deepEqual(r.cities.map((c) => [...new Set(c.stays.filter((s) => !s.failures.length).map((s) => s.id))].sort()), [['L0', 'L76', 'L90', 'Lu'], ['P1', 'Phostel']]);
  assert.deepEqual([Object.keys(r.stay_drops.checks), Object.keys(r.stay_drops.types.S4)], [['S4'], ['Hotels']]);
});

test('AC99b: every Porto stay has a shared bathroom (S4) → "No stay in Porto passed our checks." and the R23 line names Porto', () => {
  const b = brief2();
  const low = { review: { score: 6, scale: 10, count: 300 } };
  const shared = { room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'shared' } };
  const lows = run(b, [OUT, BETWEEN, HOME], (city, w) => (city === 'lisbon' ? lisbon(w) : [stay('P1', 90, low), stay('P2', 110, low)]));
  assert.ok(lows.plans.length > 0, 'STAY-1: low ratings rank, never a dead end');
  const r = run(b, [OUT, BETWEEN, HOME], (city, w) => (city === 'lisbon' ? lisbon(w) : [stay('P1', 90, shared), stay('P2', 110, shared)]));
  assert.equal(r.plans.length, 0);
  assert.equal(blockingSentence(r.blocking), 'No stay in Porto passed our checks.');
  assert.equal(deadEndLine(r), "Nothing we found in Porto fits every check. Change the dates or a stay wish and we'll search again."); // Polish 1 (P1-3)
});

test('multiCityDates: out on the start date, the change date after city 1\'s nights, home on the end date', () => {
  assert.deepEqual(multiCityDates(brief2()), { ...DATES, changes: [DATES.change] });
});
