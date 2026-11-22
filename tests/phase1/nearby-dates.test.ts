// Roadmap #3: nearby dates (±2 days) from Aviasales' cached month fares.
// Fixtures and stubs only: never a live call, never a real token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import type { SearchEvent } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { travelpayoutsMonthUrl, travelpayoutsMonthFares } from '../../lib/providers/travelpayouts.ts';
import { datesFlexible, nearbySkip, nearbyQueries, pickNearby, baselineFare, findNearbyDates, NEARBY_MIN_SAVING_USD } from '../../lib/nearby-dates.ts';
import { snapshotResult } from '../../lib/trip.ts';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, providerRoutes, recorded, never } from './helpers.ts';

const MONTH = recorded('travelpayouts-month-sea-lis.json');
const isMonthCall = (u: string) => u.startsWith('https://api.travelpayouts.com/aviasales/v3/prices_for_dates') && (new URL(u).searchParams.get('departure_at') || '').length === 7;
const monthRoute = { match: (u: string) => isMonthCall(u), respond: () => ({ body: MONTH }) };

/** "early October": a window from the reading, then the week picked in the date panel (mark: set). */
async function flexibleBrief(text = 'From Seattle, a week in Lisbon in early October, 2 adults.') {
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  const b = parseTrip(text, data.places, TODAY);
  assert.ok(b.dates.window, 'the reading has a window');
  return setBriefField(b, 'dates', { start: '2027-10-04', end: '2027-10-11' }, data.places);
}
async function exactBrief() {
  const { parseTrip } = await import('../../src/intake/parse.js');
  return parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', data.places, TODAY);
}

function ctxFor(settings = liveSettings(), routes: any[] = [monthRoute]) {
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes);
  return { budget, store, f, ctx: { budget, fetch: f.fn as any, timeoutMs: 1000, now: NOW, data } as any };
}

const result = (fares: number[]) => ({ flights: fares.map((fare_total, i) => ({ id: `f${i}`, fare_total })) });

test('#3 the month URL: departure and return months, USD, US market, the largest page; the token only in the header', async () => {
  const u = new URL(travelpayoutsMonthUrl('SEA', 'LIS', '2027-10', '2027-10'));
  assert.equal(u.origin + u.pathname, 'https://api.travelpayouts.com/aviasales/v3/prices_for_dates');
  assert.deepEqual(['origin', 'destination', 'departure_at', 'return_at', 'currency', 'market', 'sorting', 'limit', 'one_way'].map((k) => u.searchParams.get(k)),
    ['SEA', 'LIS', '2027-10', '2027-10', 'usd', 'us', 'price', '1000', 'false']);
  const { ctx, f } = ctxFor();
  const items = await travelpayoutsMonthFares('test-tp').monthFares({ origin: 'SEA', destination: 'LIS', departMonth: '2027-10', returnMonth: '2027-10' }, ctx);
  assert.equal(items.length, MONTH.data.length);
  assert.equal(f.calls[0].init.headers['X-Access-Token'], 'test-tp');
  assert.ok(!f.calls[0].url.includes('test-tp'), 'never in the URL (logs)');
});

test('#3 the fixture has the live response shape: success, currency usd, data[] with departure_at, return_at, price, airline, transfers', () => {
  assert.equal(MONTH.success, true);
  assert.equal(MONTH.currency, 'usd');
  for (const it of MONTH.data) {
    for (const k of ['departure_at', 'return_at', 'airline']) assert.equal(typeof it[k], 'string', k);
    for (const k of ['price', 'transfers', 'return_transfers']) assert.equal(typeof it[k], 'number', k);
  }
});

test('#3 when: dates the traveler left open (a window, or picked/assumed); never exact typed dates, other cabins, 2 cities, no token, sample', async () => {
  const flex = await flexibleBrief();
  const exact = await exactBrief();
  assert.equal(exact.dates.mark, 'read');
  assert.equal(datesFlexible(flex), true);
  assert.equal(datesFlexible(exact), false);
  assert.equal(datesFlexible({ dates: { start: '2027-10-04', end: '2027-10-11', mark: 'set' } }), true, 'picked in the calendar');
  const src = travelpayoutsMonthFares('t');
  assert.equal(nearbySkip(flex, { sample: false, source: src }), null);
  assert.equal(nearbySkip(exact, { sample: false, source: src }), 'exact_dates');
  assert.equal(nearbySkip({ ...flex, cabin: { value: 'business', mark: 'read' } }, { sample: false, source: src }), 'cabin');
  assert.equal(nearbySkip({ ...flex, cabin: { value: 'premium_economy', mark: 'read' } }, { sample: false, source: src }), 'cabin');
  assert.equal(nearbySkip(flex, { sample: false, source: null }), 'no_token');
  assert.equal(nearbySkip(flex, { sample: true, source: src }), 'sample');
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  let two = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, TODAY, { multiCity: true });
  two = setBriefField(setBriefField(two, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  assert.equal(nearbySkip({ ...two, dates: { ...two.dates, mark: 'set' } }, { sample: false, source: src }), 'multi_city');
  // No token in settings → no nearby source at all.
  assert.equal(chooseSources(liveSettings({ TRAVELPAYOUTS_TOKEN: '', ITINERA_FLIGHT_SOURCE: 'ignav' })).nearby ?? null, null);
  assert.ok(chooseSources(liveSettings()).nearby);
  assert.equal(chooseSources(liveSettings({ ITINERA_SEARCH_ENABLED: 'false' })).nearby ?? null, null, 'kill switch: sample, no source');
});

test('#3 calls: one month pair inside a month; two when ±2 days cross a month; never more than 2', () => {
  assert.deepEqual(nearbyQueries('2027-10-04', '2027-10-11').map((q) => [q.departMonth, q.returnMonth]), [['2027-10', '2027-10']]);
  assert.deepEqual(nearbyQueries('2027-03-02', '2027-03-09').map((q) => [q.departMonth, q.returnMonth]), [['2027-03', '2027-03'], ['2027-02', '2027-03']]);
  assert.deepEqual(nearbyQueries('2027-02-25', '2027-03-04').map((q) => [q.departMonth, q.returnMonth]), [['2027-02', '2027-03']]);
  // Both ends cross: Jan 31 → Feb 28 (28 nights is out of range for a search, but the rule holds): at most 2.
  for (const [s, e] of [['2027-01-31', '2027-02-27'], ['2027-02-28', '2027-03-31'], ['2027-12-31', '2028-01-07']]) assert.ok(nearbyQueries(s, e).length <= 2, `${s}`);
});

test('#3 filtering: same stay length, 1–2 days either side, within the stop limit, cheapest per date, at least $50 less for the party', () => {
  const opts = pickNearby(MONTH.data, { start: '2027-10-04', end: '2027-10-11', travelers: 2, baseline: 1530, maxStops: 1 });
  // Oct 2: $560 × 2 = $1,120 (the $610 duplicate dropped); Oct 3: $690 × 2 = $1,380 (the 3-stop $470 dropped).
  // Dropped: Oct 4 (the searched date), Oct 5 ($30 less), Oct 6 → 12 (6 nights), Oct 7 (+3 days), Oct 21.
  assert.deepEqual(opts.map((o) => [o.start, o.end, o.shift_days, o.fare_pp, o.fare_party, o.saving]), [
    ['2027-10-02', '2027-10-09', -2, 560, 1120, 410],
    ['2027-10-03', '2027-10-10', -1, 690, 1380, 150],
  ]);
  assert.ok(opts.length <= 2);
});

test('#3 the $50 threshold: $50 less shows, $49 less does not', () => {
  const item = (price: number) => ({ departure_at: '2027-10-05T07:00:00-07:00', return_at: '2027-10-12T10:00:00+01:00', price, airline: 'DL', transfers: 0, return_transfers: 0 });
  assert.equal(NEARBY_MIN_SAVING_USD, 50);
  assert.equal(pickNearby([item(725)], { start: '2027-10-04', end: '2027-10-11', travelers: 2, baseline: 1500 }).length, 1); // 1450: $50 less
  assert.equal(pickNearby([item(725.5)], { start: '2027-10-04', end: '2027-10-11', travelers: 2, baseline: 1500 }).length, 0); // $49 less
});

test('#3 party: the per-adult cached fare × adults + children (a child at the adult fare)', () => {
  const it = [{ departure_at: '2027-10-05T07:00:00-07:00', return_at: '2027-10-12T10:00:00+01:00', price: 500, airline: 'DL', transfers: 1, return_transfers: 1 }];
  const four = pickNearby(it, { start: '2027-10-04', end: '2027-10-11', travelers: 4, baseline: 2400 });
  assert.deepEqual([four[0].fare_party, four[0].saving], [2000, 400]);
  // Per person it looks $100 cheaper than a $600 fare, but for 1 traveler × $600 baseline vs 4 × $500 there is none.
  assert.equal(pickNearby(it, { start: '2027-10-04', end: '2027-10-11', travelers: 4, baseline: 600 }).length, 0);
  assert.equal(baselineFare(result([1530, 1490, NaN as any, 0])), 1490);
  assert.equal(baselineFare({ flights: [] }), null);
});

test('#3 findNearbyDates: 1 call for a month, 2 across a month, the party size, and the cached label data', async () => {
  const flex = await flexibleBrief();
  const a = ctxFor();
  const r = await findNearbyDates(flex, result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: a.ctx, config: data.config, places: data.places, now: NOW });
  assert.equal(a.f.calls.length, 1);
  assert.equal(r.calls, 1);
  assert.deepEqual(r.nearby!.options.map((o) => o.start), ['2027-10-02', '2027-10-03']);
  assert.deepEqual([r.nearby!.travelers, r.nearby!.children, r.nearby!.age_max_h, r.nearby!.source], [2, 0, 48, 'Aviasales']);
  assert.deepEqual((await a.budget.usage()).calls_today.travelpayouts, 1);
  // Across a month: Mar 2 → 9 asks Mar|Mar and Feb|Mar.
  const { setBriefField } = await import('../../src/intake/parse.js');
  const march = setBriefField(flex, 'dates', { start: '2027-03-02', end: '2027-03-09' }, data.places);
  const b = ctxFor(liveSettings(), [{ match: isMonthCall, respond: () => ({ body: { success: true, currency: 'usd', data: [] } }) }]);
  const r2 = await findNearbyDates(march, result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: b.ctx, config: data.config, places: data.places, now: NOW });
  assert.equal(b.f.calls.length, 2);
  assert.deepEqual(b.f.calls.map((c) => new URL(c.url).searchParams.get('departure_at')), ['2027-03', '2027-02']);
  assert.deepEqual([r2.nearby, r2.reason], [null, 'no_saving']);
});

test('#3 the cap: a refusal makes 0 calls and shows nothing; a failure shows nothing', async () => {
  const flex = await flexibleBrief();
  const capped = ctxFor(liveSettings({ ITINERA_TRAVELPAYOUTS_CALLS_PER_DAY: '0' }), [never]);
  const r = await findNearbyDates(flex, result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: capped.ctx, config: data.config, places: data.places, now: NOW });
  assert.equal(capped.f.calls.length, 0);
  assert.deepEqual([r.nearby, r.calls, r.reason], [null, 0, 'paused: provider_cap']);
  const down = ctxFor(liveSettings(), [{ match: isMonthCall, respond: () => ({ status: 500, body: {} }) }]);
  const r2 = await findNearbyDates(flex, result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: down.ctx, config: data.config, places: data.places, now: NOW });
  assert.deepEqual([r2.nearby, r2.reason], [null, 'error']);
  const odd = ctxFor(liveSettings(), [{ match: isMonthCall, respond: () => ({ body: { success: false } }) }]);
  const r3 = await findNearbyDates(flex, result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: odd.ctx, config: data.config, places: data.places, now: NOW });
  assert.equal(r3.nearby, null);
  // Hidden cases make no call at all.
  const exact = ctxFor(liveSettings(), [never]);
  const r4 = await findNearbyDates(await exactBrief(), result([1530]), { source: travelpayoutsMonthFares('test-tp'), sample: false, ctx: exact.ctx, config: data.config, places: data.places, now: NOW });
  assert.deepEqual([exact.f.calls.length, r4.reason], [0, 'exact_dates']);
});

async function liveSearch(brief: any, settings = liveSettings()) {
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch([monthRoute, ...providerRoutes()]);
  const events: SearchEvent[] = [];
  let n = 0;
  await runSearch(brief, {}, {
    settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data,
    now: () => NOW + (n++), newId: () => 'run-1',
  }, (e) => events.push(e));
  return { events, calls: f.calls, store, budget };
}

test('#3 the search: plans first, then one {type:"nearby"} event; 1 Travelpayouts month call, logged as a run step; never in the plans or the snapshot', async () => {
  const { events, calls, store, budget } = await liveSearch(await flexibleBrief());
  const types = events.filter((e) => e.type !== 'step').map((e) => e.type);
  assert.deepEqual(types, ['flights', 'result', 'nearby']); // north-star #6, part 2: the first flights come first
  assert.equal(calls.filter((c) => isMonthCall(c.url)).length, 1);
  const res = (events.find((e) => e.type === 'result') as any).result;
  const nb = (events.find((e) => e.type === 'nearby') as any).nearby;
  const base = Math.min(...res.flights.map((f: any) => f.fare_total).filter((x: any) => Number.isFinite(x)));
  assert.ok(nb.options.length >= 1 && nb.options.length <= 2);
  for (const o of nb.options) {
    assert.equal(o.saving, base - o.fare_party);
    assert.ok(o.saving >= 50);
    assert.equal(o.nights, 7);
  }
  assert.equal(res.nearby, undefined, 'never part of the plans');
  assert.ok(!res.plans.some((p: any) => nb.options.some((o: any) => p.total === o.fare_party)));
  const run = await store.getRun('run-1');
  const step = run!.steps.find((s) => s.step === 'nearby_dates')!;
  assert.deepEqual([step.status, step.calls, step.source], ['done', 1, 'Aviasales']);
  assert.equal(JSON.stringify(run).includes('test-tp'), false, 'no token in the run log');
  assert.equal((await budget.usage()).calls_today.travelpayouts, 2); // the flight search + 1 nearby call
  const snap = await store.getResult('run-1');
  assert.ok(snap, 'the share snapshot was saved');
  const saved = snapshotResult(snap!);
  assert.ok(saved.plans.length && saved.nearby === undefined, 'cached suggestions age: never kept in the share snapshot');
});

test('#3 the search: exact typed dates → no month call and no event; the Travelpayouts cap at its limit → no call, plans unchanged', async () => {
  const exact = await liveSearch(await exactBrief());
  assert.equal(exact.calls.filter((c) => isMonthCall(c.url)).length, 0);
  assert.ok(!exact.events.some((e) => e.type === 'nearby'));
  assert.ok(!(await exact.store.getRun('run-1'))!.steps.some((s) => s.step === 'nearby_dates'));
  // Cap 1: the flight search uses it, nearby is refused before calling.
  const capped = await liveSearch(await flexibleBrief(), liveSettings({ ITINERA_TRAVELPAYOUTS_CALLS_PER_DAY: '1' }));
  assert.equal(capped.calls.filter((c) => isMonthCall(c.url)).length, 0);
  assert.ok(!capped.events.some((e) => e.type === 'nearby'));
  assert.ok(capped.events.some((e) => e.type === 'result'));
  const step = (await capped.store.getRun('run-1'))!.steps.find((s) => s.step === 'nearby_dates')!;
  assert.deepEqual([step.calls, step.note], [0, 'paused: provider_cap']);
});
