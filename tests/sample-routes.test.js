// The sample routes behind the prototype: each one tells a known story.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparisonTable, noteText, titleFor } from '../src/curation/present.js';
import { offsetFor, searchSample } from '../src/search/sample-adapter.js';
import { parseTrip } from '../src/intake/parse.js';
import { runSample, places, offers, airports, NOW, TODAY, LISBON_TEXT, LISBON_DATES, MEXICO_TEXT, MEXICO_DATES, OSAKA_TEXT } from './helpers.js';

const plansOf = (result) => result.plans.map((p) => [p.label, p.flight.id, p.stay.id, p.total]);

test('Seattle → Lisbon: Cheapest good + Fastest + Best located (stays 6 nights, Oct 5 – 11)', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.deepEqual(plansOf(result), [
    ['Cheapest good', 'lis-ua', 'lis-casa-graca', 2492],
    ['Fastest', 'lis-ac', 'lis-casa-graca', 2598],
    ['Best located', 'lis-ua', 'lis-rua-nova', 2900],
  ]);
  assert.equal(result.over_budget, 0); // $4,000 budget
  assert.equal(titleFor(result.plans.length), 'Three good ways to go.');
  const flightRow = comparisonTable(result.plans, ctx).rows.find((r) => r.id === 'flight');
  assert.deepEqual(flightRow.cells.map((c) => [c.main, c.sub]), [
    ['United, 1 stop', '17 h 10 m out · 17 h 10 m back'],
    ['Air Canada, 1 stop', '14 h 05 m out · 16 h 00 m back'], // D-16
    ['United, 1 stop', '17 h 10 m out · 17 h 10 m back'],
  ]);
});

test('Seattle → Lisbon: the cheaper and faster flights are dropped for a stated reason', () => {
  const { result } = runSample(LISBON_TEXT, LISBON_DATES);
  const why = Object.fromEntries(result.flights.map((f) => [f.id, f.failures[0] || 'good']));
  assert.deepEqual(why, {
    'lis-ua': 'good', 'lis-ac': 'good', 'lis-dl': 'good',
    'lis-fi': 'F3', // 65-min international connection
    'lis-aa-2stop': 'F1', 'lis-self-transfer': 'F3', 'lis-aa-early': 'F4',
    'lis-nofare': 'F5_fare', 'lis-lh-expired': 'expired', 'lis-nolink': 'no_link',
  });
  const fi = result.flights.find((f) => f.id === 'lis-fi');
  assert.deepEqual([fi.directions[0].layovers[0].minutes, fi.directions[0].layovers[0].international], [65, true]);
});

test('Denver → Mexico City: only Cheapest good, with both "fewer plans" notes', () => {
  const { brief, result } = runSample(MEXICO_TEXT, MEXICO_DATES);
  assert.deepEqual(plansOf(result), [['Cheapest good', 'mex-y4', 'mex-casa-roma', 724]]);
  assert.equal(titleFor(1), 'One good way to go.');
  assert.deepEqual(result.notes.map((n) => noteText(n, brief)), [
    'No faster flight saves 2 hours or more.',
    'No stay is 10 minutes closer for up to 30% more.', // no budget given (D-08)
  ]);
  // Low-cost carrier with no bag data: carry-on estimated from the carrier table ($35 × 2 directions).
  const y4 = result.plans[0].flight;
  assert.deepEqual([y4.bags.total, y4.bags.status], [70, 'estimated']);
});

test('Boston → Osaka: "nonstop only" leaves no plan; allowing 1 stop gives three plans for a family of four', () => {
  const { brief, result } = runSample(OSAKA_TEXT);
  assert.deepEqual([brief.travelers.adults, brief.travelers.children], [2, [8, 11]]);
  assert.equal(brief.toggles.nonstop_only.mark, 'read');
  assert.equal(result.plans.length, 0);
  const relaxed = runSample(OSAKA_TEXT, null, [['toggle:nonstop_only', { on: false }]]).result;
  assert.deepEqual(plansOf(relaxed), [
    ['Cheapest good', 'kix-ke', 'kix-shinsaibashi', 4610],
    ['Fastest', 'kix-jl', 'kix-shinsaibashi', 5470],
    ['Best located', 'kix-ke', 'kix-dotonbori', 5138],
  ]);
});

test('Sample adapter: offsets follow daylight saving for the trip dates', () => {
  assert.equal(offsetFor('2027-10-04T07:05', 'America/Los_Angeles'), '-07:00');
  assert.equal(offsetFor('2027-12-04T07:05', 'America/Los_Angeles'), '-08:00');
  assert.equal(offsetFor('2027-10-05T08:15', 'Europe/Lisbon'), '+01:00');
  assert.equal(offsetFor('2027-04-04T19:35', 'Asia/Tokyo'), '+09:00');
});

test('Sample adapter: a route without sample data returns no offers (the page says so)', () => {
  const b = parseTrip('Paris from Chicago, Mar 12–16, 2 adults', places, TODAY);
  assert.equal(searchSample(b, offers, airports, NOW).route, null);
});
