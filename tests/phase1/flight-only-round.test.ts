// Roadmap #7: a flight-only round trip (their own place, no hotel) is one round-trip search priced as one fare, and the
// page draws it as one round-trip block (no hotel step); hotels-only trips stay as they were. Stubs only, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBrief } from '../../lib/validate.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { planBlocks } from '../../src/trip/blocks.js';
import { multiBookPanel, multiBreakdown, multiPlanHeader, multiFlightGroups, multiFlightSummary, multiParts, multiComparisonTable } from '../../src/trip/present.js';
import { tripBar } from '../../src/curation/trip-bar.js';
import { multiTripDays, multiHandoffBlocks, planTransfers, beforeYouGo } from '../../src/curation/handoff.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, recorded } from './helpers.ts';

const ONE = 'Seattle to Lisbon, Mar 3 – 10, 2 adults';
const one = (extra: any) => validateBrief({ ...parseTrip(ONE, data.places, TODAY), ...extra }, data.places, TODAY, { multiCity: true });

const routes = () => [
  { match: (u: string) => u === 'https://ignav.com/api/fares/round-trip', respond: () => ({ body: recorded('ignav-sea-lis.json') }) },
  { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: () => ({ body: { itineraries: [] } }) },
  { match: (u: string) => u === 'https://ignav.com/api/fares/booking-links', respond: () => ({ body: recorded('ignav-booking-links.json') }) },
  { match: (u: string) => u.includes('/data/hotels?'), respond: () => ({ body: recorded('real-liteapi-hotels.json') }) },
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
  { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
];

async function search(b: any) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_RESULT_CACHE_MIN: '0', ITINERA_FARE_CHECKS: '3' });
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(routes());
  const events: any[] = [];
  await runSearch(b, {}, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW, newId: () => 'r7' }, (e) => events.push(e));
  const urls = f.calls.map((c) => c.url);
  return {
    events, result: events.find((e) => e.type === 'result')?.result, error: events.find((e) => e.type === 'error'),
    round: urls.filter((u) => u.endsWith('/fares/round-trip')).length, oneWay: urls.filter((u) => u.endsWith('/fares/one-way')).length,
    links: urls.filter((u) => u.endsWith('/booking-links')).length, rates: urls.filter((u) => u.endsWith('/hotels/rates')).length,
  };
}

test('flight-only round trip: one round-trip search, one fare per plan, no hotel searched', async () => {
  const b = one({ own_stays: ['lisbon'] });
  const r = await search(b);
  assert.equal(r.error, undefined);
  assert.deepEqual([r.round, r.oneWay, r.rates], [1, 0, 0]);
  assert.ok(r.links >= 1, 'the leading fares are checked by id (B5)');
  assert.equal(r.result.multi, true);
  assert.deepEqual(r.result.legs.map((l: any) => [l.key, l.round]), [['round', true]]);
  const p = r.result.plans[0];
  assert.deepEqual([p.flights.length, p.stays.length], [1, 0]);
  assert.equal(p.flights[0].directions.length, 2, 'the one fare flies out and home');
  assert.equal(p.total, p.flights[0].total, 'priced as one round-trip fare');
  assert.ok(!r.result.notes.some((n: any) => n.code === 'multi_one_way'), 'no one-way pricing note');
  // The page: one round-trip block, their own place, no hotel step.
  const blocks = planBlocks(p, b, data.places)!;
  assert.deepEqual(blocks.map((x: any) => [x.kind, x.fare || '']), [['flight', 'round'], ['own', '']]);
  const ctx = { airports: data.airports, now: NOW, config: data.config };
  const groups = multiFlightGroups(p, b, data.places, ctx);
  assert.deepEqual(groups.map((g: any) => g.key), ['round', 'round']);
  assert.match(groups[1].caption, /^Home/);
  assert.equal(multiFlightSummary(p, b, data.places, data.airports).length, 2);
  const book = multiBookPanel(p, b, data.places, ctx);
  assert.equal(book.rows.length, 1);
  assert.match(book.lead, /^You book the round-trip flights on their own site\./);
  assert.match(book.not_booked, /your own place in Lisbon/);
  const brk = multiBreakdown(p, b, data.places);
  assert.equal(brk.filter((x: any) => /^Round-trip flights/.test(x.item)).length, 1);
  assert.ok(!brk.some((x: any) => x.item === 'Flight home'));
  assert.match(multiPlanHeader(p, b, data.places, '2 adults').title, /^Seattle to Lisbon/);
  assert.deepEqual(multiParts(null, b, data.places).legs.map((l: any) => l.key), ['round']);
  const cp = { ...ctx, brief: b, places: data.places };
  const bar = tripBar(p, cp);
  assert.deepEqual(bar.segs.map((x: any) => [x.kind, x.target]), [['fly', 'leg:round'], ['stay', ''], ['fly', 'leg:round']]);
  const days = multiTripDays(p, cp).filter((d: any) => d.kind === 'day');
  assert.ok(days.some((d: any) => d.events.some((e: any) => /Arrive home/.test(e.text))), 'the way home is on the last day');
  assert.deepEqual(multiHandoffBlocks(p, cp).length, 1);
  assert.deepEqual(planTransfers(p, cp), []);
  assert.ok(Array.isArray(beforeYouGo(p, cp)));
  const cmp = multiComparisonTable(r.result.plans, { ...ctx, brief: b, places: data.places, result: r.result });
  assert.ok(cmp.rows.some((x: any) => x.id === 'flight:0'));
});

test('hotels-only trip (no flight there or back) is unchanged: 0 flight searches, one stay search', async () => {
  const r = await search(one({ trip_start: 'none' }));
  assert.equal(r.error, undefined);
  assert.deepEqual([r.round, r.oneWay, r.rates], [0, 0, 1]);
  assert.deepEqual([r.result.plans[0].flights.length, r.result.plans[0].stays.length], [0, 1]);
});
