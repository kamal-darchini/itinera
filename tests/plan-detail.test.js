// Plan detail tables (docs/design/plan-table-fix.md §5): "Price checked"
// instead of "Source", the direction first on the flight-number line, and the
// column order kept so the price stays pinned on the right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightTable, stayTable } from '../src/curation/present.js';
import { runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

test('Plan detail: "Price checked" heads both tables, in the same column order; the price column is still last', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const ft = flightTable(result.plans[0], result.plans, ctx);
  const st = stayTable(result.plans[0], result.plans, ctx);
  assert.deepEqual(ft.headers, ['Flight', 'Depart', 'Arrive', 'Stops', 'Journey', 'Bags', 'Price checked', 'Fare for 2']);
  assert.deepEqual(st.headers, ['Stay', 'Hotel class', 'Area', 'To Chiado', 'Reviews', 'Room and beds', 'Cancellation', 'Price checked', '6 nights, incl. taxes']);
  for (const h of [...ft.headers, ...st.headers]) assert.notEqual(h, 'Source');
});

test('Plan detail: the flight-number line leads with the direction ("Out · UA 1288 · UA 64", "Back · …")', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const dirs = flightTable(result.plans[0], result.plans, ctx).current.directions;
  assert.deepEqual(dirs.map((d) => d.numbers), ['Out · UA 1288 · UA 64', 'Back · UA 65 · UA 2131']);
});
