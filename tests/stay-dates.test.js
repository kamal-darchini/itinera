// Stay dates (spec §4 "Stay dates", AC32): a stay runs from the local date the
// outbound flight lands to the local date the return flight leaves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stayTable, bookRows, breakdownRows } from '../src/curation/present.js';
import { journeyRows } from '../src/curation/journey.js';
import { swapOptions, swapPart } from '../src/curation/pick.js';
import { config, airports, makeBrief, rawFlight, rawStay, seg, curate, runSample, LISBON_TEXT, LISBON_DATES, MEXICO_TEXT, MEXICO_DATES } from './helpers.js';

test('AC32: departs Oct 4, lands Oct 5, returns Oct 11 → check-in Oct 5, check-out Oct 11, 6 nights; itinerary and stay table say 6 nights', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  assert.equal(plan.flight.directions[0].dep.slice(0, 10), '2027-10-04');
  assert.equal(plan.flight.directions[0].arr.slice(0, 10), '2027-10-05');
  assert.deepEqual([plan.stay.check_in_date, plan.stay.check_out_date, plan.stay.nights], ['2027-10-05', '2027-10-11', 6]);
  assert.equal(stayTable(plan, result.plans, ctx).nights, 6); // the "6 nights, incl. taxes" column head
  const land = journeyRows(plan, ctx.brief, config, airports).find((r) => r.text.startsWith('Land in'));
  assert.match(land.text, /Check-in from 2:00 pm · 6 nights\.$/);
  assert.equal(bookRows(plan, ctx.brief)[1].order, 'Second, for Oct 5 – 11');
  assert.equal(breakdownRows(plan)[2].item, 'Stay, 6 nights incl. taxes');
  // Priced for 6 nights: Casa Graça $113 + $8 fees a night.
  assert.equal(plan.stay.total, 6 * 121);
  // The link is pre-filled with the real stay dates, and cancellation counts from check-in.
  assert.match(plan.stay.item_url, /checkin=2027-10-05&checkout=2027-10-11/);
  assert.equal(plan.stay.cancellation.deadline, '2027-09-28');
});

test('AC32: a flight landing the same day keeps the trip dates (Denver → Mexico City, 5 nights)', () => {
  const { result } = runSample(MEXICO_TEXT, MEXICO_DATES);
  const s = result.plans[0].stay;
  assert.deepEqual([s.check_in_date, s.check_out_date, s.nights], ['2027-03-15', '2027-03-20', 5]);
});

test('AC32: flights landing on different days get the stay priced for their own nights', () => {
  const back = { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] };
  // Same day: lands Mar 12 → 4 nights. Red-eye: lands Mar 13 → 3 nights, and a cheaper fare.
  const sameDay = rawFlight('day', [{ segments: [seg('SEA', '2027-03-12T08:00', '-08:00', 'BOS', '2027-03-12T16:30', '-05:00')] }, back], { fare: { adult: 400 } });
  const nextDay = rawFlight('night', [{ segments: [seg('SEA', '2027-03-12T22:00', '-08:00', 'BOS', '2027-03-13T06:30', '-05:00')] }, back], { fare: { adult: 300 } });
  const stay = rawStay('S', { price: { nightly: 100, taxes_per_night: 10, fees_per_night: 0 } });
  const r = curate(makeBrief(), [sameDay, nextDay], [stay]);
  const byFlight = Object.fromEntries(r.flights.map((f) => [f.id, r.staysFor(f)[0]]));
  assert.deepEqual([byFlight.day.nights, byFlight.day.total], [4, 440]);
  assert.deepEqual([byFlight.night.nights, byFlight.night.total, byFlight.night.check_in_date], [3, 330, '2027-03-13']);
  // Cheapest good compares whole trips: night 600 + 330 = 930 vs day 800 + 440 = 1,240.
  assert.equal(r.plans[0].flight.id, 'night');
  assert.equal(r.plans[0].total, 930);

  // Swapping the flight re-prices the stay for the new nights; the delta is the plan-total change.
  const cheapest = r.plans[0];
  const plans = [cheapest, { ...cheapest, key: 'x', label: 'Other', flight: r.flights.find((f) => f.id === 'day') }];
  const opt = swapOptions(cheapest, plans, 'flight', r.staysFor)[0];
  assert.equal(opt.delta, 1240 - 930);
  const next = swapPart(cheapest, 'flight', opt.offer, makeBrief(), cheapest.total, r.staysFor);
  assert.deepEqual([next.stay.nights, next.total, next.delta], [4, 1240, 310]);
});
