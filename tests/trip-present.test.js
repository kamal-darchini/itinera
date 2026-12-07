// Trip model (decision 122, docs/specs/trip-model.md §4 step 5): one plan presenter for any trip (src/ui/app.js
// renderTripPlan), drawn from the plan's segment blocks (src/trip/blocks.js). Snapshot regression: every plan of the
// sample trips must be the markup the old renderPlan / renderMultiPlan drew (recorded once with the old code,
// tests/golden.js; whitespace runs aside), on the classic page and on the one page.
// Fixtures only: no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeTestHtml, onePageTestStart, tripPresentCount } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { swapPart } from '../src/curation/pick.js';
import { planBlocks, blockIds } from '../src/trip/blocks.js';
import { installFakeDom } from './fake-dom.js';
import { golden } from './golden.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES, OSAKA_TEXT } from './helpers.js';

const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const TWO_TEXT = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.';
const CLASSIC = '<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>';
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"></footer><div class="srlive" id="announce" aria-live="polite"></div>';

function twoCity(between = 'flight', shape = {}) {
  let b = parseTrip(TWO_TEXT, places, TODAY, { multiCity: true });
  b = { ...setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', between, places), ...shape };
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result, text: TWO_TEXT };
}
const oneCity = (text = LISBON_TEXT, dates = LISBON_DATES) => ({ ...runSample(text, dates), text });

/** The plan page's markup on the classic page, flag on or off. */
function classic(trip, key, on, extra = {}) {
  const dom = installFakeDom(CLASSIC);
  try {
    return routeTestHtml({ data: DATA, backend: localBackend(DATA) }, `#/trip/${RUN}/plan/${key}`, { brief: trip.brief, result: trip.result, runId: RUN, now: NOW, text: trip.text, sample: true, ...extra });
  } finally { dom.restore(); }
}
/** The plan as the one page shows it (its sections, harvested from the plan page), flag on or off. */
function onePage(trip, key, on) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  try {
    onePageTestStart({ data: DATA, backend: localBackend(DATA), onePage: true }, `#/trip/${RUN}/plan/${key}`, { brief: trip.brief, result: trip.result, runId: RUN, now: NOW, text: trip.text, sample: true, checkedAt: new Date(NOW).toISOString() });
    return document.getElementById('op').innerHTML;
  } finally { dom.restore(); }
}
const flat = (html) => html.replace(/\s+/g, ' ');

async function same(trip, name, extra = {}) {
  assert.ok(trip.result.plans.length >= 2, `${name}: more than one plan to compare`);
  for (const p of trip.result.plans) {
    const off = await golden(`present ${name} ${p.key}`, () => classic(trip, p.key, false, extra));
    const before = tripPresentCount();
    const on = classic(trip, p.key, true, extra);
    assert.equal(tripPresentCount(), before + 1, `${name} ${p.key}: flag on draws it`);
    assert.ok(off.includes('class="planview') && !/planerr|undefined|\[object/.test(off), `${name} ${p.key}: a whole plan page`);
    assert.equal(flat(on), flat(off), `${name} ${p.key}: the same page`);
  }
}

test('blocks: 1 city is one round-trip fare and one stay; 2 cities are the legs and stays in trip order, with today\'s ids', () => {
  const one = oneCity();
  const b1 = planBlocks(one.result.plans[0], one.brief, places);
  assert.deepEqual(b1.map((x) => [x.kind, x.unit, x.id, x.target]), [['flight', 'f1', 'pFlight', 'flight'], ['stay', 's1', 'pStay', 'stay']]);
  assert.deepEqual(blockIds(b1), { flight: 'pFlight', stay: 'pStay' });
  const two = twoCity();
  const b2 = planBlocks(two.result.plans[0], two.brief, places);
  assert.deepEqual(b2.map((x) => [x.kind, x.unit, x.id]), [['flight', 'f1', 'pLeg-out'], ['stay', 's1', 'pStay-0'], ['flight', 'f2', 'pLeg-between'], ['stay', 's2', 'pStay-1'], ['flight', 'f3', 'pLeg-home']]);
  assert.deepEqual(b2.filter((x) => x.kind !== 'ground').map((x) => x.offer.id), [two.result.plans[0].flights[0], two.result.plans[0].stays[0], two.result.plans[0].flights[1], two.result.plans[0].stays[1], two.result.plans[0].flights[2]].map((o) => o.id));
  const land = twoCity('ground');
  const b3 = planBlocks(land.result.plans[0], land.brief, places);
  assert.deepEqual(b3.map((x) => [x.kind, x.id || x.mode]), [['flight', 'pLeg-out'], ['stay', 'pStay-0'], ['ground', 'ground'], ['stay', 'pStay-1'], ['flight', 'pLeg-home']]);
  assert.equal('leg:between' in blockIds(b3), false, 'a hop by land is not a place on the page');
  assert.equal(planBlocks(null, one.brief, places), null);
});

test('one presenter, 1 city (N = 1): every plan looks exactly as today; a swapped stay too', async () => {
  const one = oneCity();
  await same(one, 'Lisbon');
  await same(oneCity(OSAKA_TEXT, { start: '2027-04-03', end: '2027-04-10' }), 'Osaka (2 adults, 2 children, nonstop only)');
  const p = one.result.plans[0];
  const other = one.result.stays.find((s) => s.id !== p.stay.id);
  const swapped = { cheapest: swapPart(p, 'stay', other, one.brief, p.total, one.result.staysFor) };
  const off = await golden('present Lisbon swapped', () => classic(one, 'cheapest', false, { swaps: swapped }));
  assert.match(off, /Your plan/);
  assert.equal(flat(classic(one, 'cheapest', true, { swaps: swapped })), flat(off), 'a swapped stay: "Your plan" and its change note');
  // The AI layout (decision #59): its checked why line and its order of the sections.
  const laid = { ...one, result: { ...one.result, layout: { why_lines: { cheapest: 'Close to the river and the lowest total.' }, plan_page: ['why', 'stays', 'flight_timeline', 'breakdown'] } } };
  const offL = await golden('present Lisbon laid out', () => classic(laid, 'cheapest', false));
  assert.match(offL, /Close to the river/);
  assert.ok(offL.indexOf('id="pStay"') < offL.indexOf('id="pFlight"'), 'the stay first, as laid out');
  await same(laid, 'Lisbon, laid out by the AI');
});

test('one presenter, 2 cities (N = 2): every plan looks exactly as today, by flight, by land and self-arranged between', async () => {
  for (const between of ['flight', 'ground', 'self']) await same(twoCity(between), `2 cities ${between}`);
});

test('one presenter on the one page: the plan\'s sections are the same, 1 and 2 cities', async () => {
  for (const [name, trip] of [['1 city', oneCity()], ['2 cities', twoCity()]]) {
    const off = await golden(`present one page ${name}`, () => onePage(trip, 'cheapest', false));
    assert.match(off, /id="bookBtn"/);
    const before = tripPresentCount();
    assert.equal(flat(onePage(trip, 'cheapest', true)), flat(off), `${name}: the same one page`);
    assert.ok(tripPresentCount() > before, `${name}: flag on, drawn by the one presenter`);
  }
});

test('trip model P5: the one presenter draws the new shapes (one way, their own place, hotels only), classic and one page', () => {
  const cases = [
    ['one way', twoCity('flight', { trip_end: 'none' }), [/id="pLeg-out"/, /id="pLeg-between"/], [/id="pLeg-home"/]],
    ['own place in Porto', twoCity('flight', { own_stays: ['porto'] }), [/id="pOwn-0"/, /Your own place\. No hotel searched\./, /Porto: your own place, 3 nights\. No hotel searched there\./, /Not booked here: your own place in Porto\./], [/id="pStay-1"/]],
    ['hotels only', twoCity('ground', { trip_start: 'none' }), [/id="pStay-0"/, /id="pStay-1"/, /Lisbon and Porto, /], [/id="pLeg-/, /<h4>Flights<\/h4>/]],
  ];
  for (const [name, trip, has, hasNot] of cases) {
    assert.ok(trip.result.plans.length, `${name}: a plan`);
    for (const html of [classic(trip, 'cheapest', true), onePage(trip, 'cheapest', true)]) {
      assert.ok(html.includes('id="bookBtn"') && !/planerr|undefined|NaN|\[object/.test(html), `${name}: a whole plan page`);
      for (const re of has) assert.match(html, re, `${name}`);
      for (const re of hasNot) assert.doesNotMatch(html, re, `${name}`);
    }
  }
});
