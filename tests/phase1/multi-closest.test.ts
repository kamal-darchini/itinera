// Decision #65: closest mode for 2-city trips (Kamal's Lisbon → Porto shape). Fixtures only: no paid calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMultiCuration, multiLegs } from '../../src/curation/multi.js';
import { fewerLine, titleFor } from '../../src/curation/present.js';
import { multiComparisonTable, multiWhy, multiPlansSub } from '../../src/curation/present-multi.js';
import { parseTrip, setBriefField } from '../../src/intake/parse.js';
import { rawStay, rawFlight, seg, config, places, airports, NOW, TODAY } from '../helpers.js';

const DATES = { start: '2027-02-20', change: '2027-02-24', end: '2027-02-27' };
const HEADER = 'No plan passes every check. These come closest; each says what it misses.';
const walk = (min: number) => ({ to_anchor: { walk_min: min, transit_min: min + 2 } });
const stay = (id: string, nightly: number, stars: number, over: any = {}) => rawStay(id, { price: { nightly, taxes_total: 0, fees_per_night: 0 }, stars, ...over });
const leg = (id: string, fare: number, from: string, dep: string, depTz: string, to: string, arr: string, arrTz: string) =>
  rawFlight(id, [{ segments: [seg(from, dep, depTz, to, arr, arrTz)] }], { fare: { adult: fare, child: fare } });
/** OPO → LIS → SEA on two airlines; `ticketing: null` = mixed airlines with no stated ticketing; `layover` in min. */
const homeVia = (id: string, fare: number, { ticketing = null as string | null, layover = 120, dep = '08:00' } = {}) => {
  const d = Number(dep.slice(0, 2)) * 60 + Number(dep.slice(3));
  const t = (min: number) => `2027-02-27T${String(Math.floor((d + min) / 60)).padStart(2, '0')}:${String((d + min) % 60).padStart(2, '0')}`;
  return rawFlight(id, [{ segments: [
    seg('OPO', t(0), '+00:00', 'LIS', t(60), '+00:00', { carrier: 'TP', airline: 'TAP Air Portugal', flight_no: 'TP 1951' }),
    seg('LIS', t(60 + layover), '+00:00', 'SEA', t(60 + layover + 660 - 480), '-08:00', { carrier: 'AS', airline: 'Alaska', flight_no: 'AS 7' }),
  ] }], { ticketing, fare: { adult: fare, child: fare } });
};

function kamalBrief() {
  let b: any = parseTrip('Seattle to Lisbon and Porto, Feb 20 – 27, 2 adults', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  return b;
}
const OUT = [leg('O1', 700, 'SEA', '2027-02-20T12:00', '-08:00', 'LIS', '2027-02-21T08:00', '+00:00'), leg('O2', 760, 'SEA', '2027-02-20T14:00', '-08:00', 'LIS', '2027-02-21T10:00', '+00:00')];
const BETWEEN = [leg('M1', 80, 'LIS', '2027-02-24T10:00', '+00:00', 'OPO', '2027-02-24T11:00', '+00:00')];
function run(b: any, home: any[], over: any = {}) {
  const raws = [OUT, BETWEEN, home];
  const legs = multiLegs(b, DATES).map((l: any, i: number) => ({ ...l, raws: raws[i] }));
  const lisbon = () => [stay('L4', 220, 4, walk(8)), stay('L5', 300, 4, walk(6))];
  const porto = () => [stay('P4', 180, 4, walk(9))];
  return runMultiCuration({ brief: b, config, airports, places, now: NOW, dates: DATES, legs, cityStays: (c: string) => (c === 'lisbon' ? lisbon() : porto()), maxWindows: 2, ...over }) as any;
}

test('#65 2-city: the flight home fails F3 (mixed airlines) everywhere → 3 closest plans, each naming the part, no dead end', () => {
  const b = kamalBrief();
  const HOME = [homeVia('H1', 650), homeVia('H2', 690, { dep: '09:00' }), homeVia('H-short', 400, { ticketing: 'single', layover: 20 })];
  const r = run(b, HOME);
  assert.equal(r.legs[2].flights.every((f: any) => f.failures.includes('F3')), true, 'every flight home fails F3');
  assert.equal(r.closest, true);
  assert.deepEqual(r.plans.map((p: any) => [p.key, p.label]), [['cheapest', 'Closest'], ['close_2', 'Also close'], ['close_3', 'Also close']]);
  // Other flights before other stays; the too-short connection never shows (safety).
  assert.deepEqual(r.plans.map((p: any) => p.flights.map((f: any) => f.id).join(',')), ['O1,M1,H1', 'O1,M1,H2', 'O2,M1,H1']);
  assert.ok(!r.plans.some((p: any) => p.flights.some((f: any) => f.id === 'H-short')));
  // Stays must pass every check.
  assert.ok(r.plans.every((p: any) => p.stays.every((s: any) => s.failures.length === 0)));
  for (const p of r.plans) {
    assert.deepEqual(p.misses, ['F3']);
    assert.deepEqual(p.caveats, ['Flight home: mixed airlines, possibly on separate tickets. If one flight runs late, the next may not wait, so confirm with the airline before booking.']);
  }
  assert.deepEqual(r.plans.map((p: any) => p.delta), [0, 80, 120]); // 2 adults
  assert.equal(r.dead_end, null);
  assert.equal(r.blocking.part.to, 'Seattle');
  // The honest title, header, why lines and sub-line.
  assert.equal(titleFor(r.plans.length, r.plans.some((p: any) => p.closest)), 'The three closest options.');
  assert.equal(fewerLine(r, config, b), HEADER);
  assert.equal(multiWhy(r.plans[0], b, places, airports), 'Comes closest: it misses 1 check.');
  assert.equal(multiWhy(r.plans[1], b, places, airports), '+$80: also close, 1 caveat');
  assert.equal(multiPlansSub(r.plans[0]), 'Each plan is three flights and two stays. Closest first.');
  // The caveat leads "Good to know"; the columns read Closest, Also close, Also close.
  const t = multiComparisonTable(r.plans, { brief: b, places, airports, config, now: NOW, sample: true, result: r });
  assert.deepEqual(t.columns.map((c: any) => c.label), ['Closest', 'Also close', 'Also close']);
  // Polish 5: the caveat sits on its own line; a column with the same caveat says "Same" (R30).
  const warn = t.rows.find((x: any) => x.id === 'warnings')!.cells;
  assert.deepEqual([warn[0].cav, warn[0].cavSame, warn[1].cavSame, warn[1].base], [r.plans[0].caveats, false, true, 'Closest']);
  assert.match(t.rows.find((x: any) => x.id === 'warnings')!.cells[0].main, /^Flight home: mixed airlines, possibly on separate tickets/);
});

test('#65 2-city: a part with no usable offer keeps the dead end; relaxation trials never build closest plans', () => {
  const b = kamalBrief();
  const dead = run(b, [homeVia('H-short', 400, { ticketing: 'single', layover: 20 })]);
  assert.deepEqual([dead.plans.length, dead.closest], [0, false]);
  assert.equal(dead.blocking.check, 'F3');
  assert.ok(dead.relaxations.length || dead.dead_end, 'the R51 rows or the dead end show');
  const trial = run(b, [homeVia('H1', 650)], { skipRelaxations: true });
  assert.deepEqual([trial.plans.length, trial.closest], [0, false]);
});

test('#65 2-city: when a plan passes, closest mode stays off', () => {
  const b = kamalBrief();
  const r = run(b, [leg('H0', 650, 'OPO', '2027-02-27T09:00', '+00:00', 'SEA', '2027-02-27T15:00', '-08:00'), homeVia('H1', 500)]);
  assert.equal(r.closest, false);
  assert.equal(r.plans[0].label, 'Lowest price');
  assert.equal(r.plans[0].flights[2].id, 'H0');
});
