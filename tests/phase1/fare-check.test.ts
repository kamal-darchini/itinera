// B5 fare truth (decision #127): after the flight search, the fares the page leads with are checked by Ignav id
// (booking-links, the call /api/go makes): verified and equal → confirmed; verified and different → the seller's
// price, re-ranked; unverified or no price → "Not confirmed by the airline", which the ranking AIs and the chat see.
// A failed, slow or refused check never fails the run. Stubs and recorded fixtures only: no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { fareCheckIds, checkFares, applyFareCheck, verdictOf, fareCheckLine } from '../../lib/fare-check.ts';
import { mapIgnavItinerary, pickBooking } from '../../lib/providers/ignav.ts';
import { BudgetRefused } from '../../lib/providers/types.ts';
import { normalizeFlight } from '../../src/curation/normalize.js';
import { priceLabel } from '../../src/curation/labels.js';
import { arrFlightFacts } from '../../src/curation/arrange.js';
import { flightFacts, planFacts } from '../../lib/ask/snapshot.ts';
import { askSystemPrompt } from '../../lib/ask/schema.ts';
import { layoutInput, layoutSystemPrompt, arrangeSystemPrompt } from '../../lib/layout.ts';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, recorded } from './helpers.ts';

const RT = 'https://ignav.com/api/fares/round-trip';
const BL = 'https://ignav.com/api/fares/booking-links';
const SEA_LIS = recorded('ignav-sea-lis.json');
const itOf = (id: string) => SEA_LIS.itineraries.find((i: any) => i.ignav_id === id);
const UNVERIFIED = recorded('ignav-booking-links-sea-sin-unverified.json');

/** A booking-links answer: the seller's price (whole party) and its status, on an exact-flight link. */
const answer = (amount: number | null, status = 'verified', cabin = 'economy') => ({
  itinerary: { cabin_class: cabin, ...(amount === null ? {} : { price: { amount, currency: 'USD', status } }) },
  booking_options: [{ provider_name: 'United Airlines', provider_type: 'airline', ...(amount === null ? {} : { price: { amount, currency: 'USD', status } }), links: [{ specificity: 'exact_flight', url: 'https://www.united.com/book/x' }] }],
});

const ctxOf = (allow = true): any => ({ budget: { allowCall: async () => (allow ? { ok: true } : { ok: false, reason: 'cap' }) }, fetch: null, timeoutMs: 1000, now: NOW, data });
const checker = (by: Record<string, () => any>) => ({ name: 'Ignav', check: async (id: string) => pickBooking(await by[id]()) });

// ---- The verdicts ------------------------------------------------------------------------------------------------

test('B5: verified and equal → confirmed (flag gone, checked now); verified and different → the seller\'s price and link; unverified → flagged', async () => {
  const brief = await lisbonBrief(); // 2 adults
  const raw = mapIgnavItinerary({ ...itOf('ua1288a'), price: { ...itOf('ua1288a').price, status: 'unverified' } }, brief, '2026-11-16T17:00:00Z');
  assert.equal(raw.price_unconfirmed, true, 'the search marked it unverified');
  const at = new Date(NOW).toISOString();
  const run = async (body: any) => applyFareCheck(raw, await checkFares(['ua1288a'], [raw], brief, { checker: checker({ ua1288a: () => body }), sample: false, ctx: ctxOf(), now: () => NOW }), brief, at);

  const same: any = await run(answer(1530));
  assert.deepEqual([same.price_unconfirmed, same.fare_check, same.retrieved_at, same.fare.adult], [undefined, 'verified', at, 765]);
  assert.match(priceLabel(normalizeFlight(same, brief, data.config, data.airports), NOW, data.config).badge, /^Live, Ignav/, 'shows as live');

  const more: any = await run(answer(16000));
  assert.deepEqual([more.price_unconfirmed, more.fare_check, more.fare_was, more.fare.adult, more.fare.child], [undefined, 'changed', 1530, 8000, 8000]);
  assert.equal(more.item_url, '/api/go/ignav/ua1288a?seen=16000&n=2', 'the Book link carries the price now shown');
  const n: any = normalizeFlight(more, brief, data.config, data.airports);
  assert.deepEqual([n.fare_total, n.fare_check, n.fare_was], [16000, 'changed', 1530]);

  const unv: any = await run(UNVERIFIED);
  assert.deepEqual([unv.price_unconfirmed, unv.fare_check, unv.fare.adult], [true, 'unverified', 765], 'Kamal\'s SEA→SIN answer (recorded): flagged, price kept');
  const none: any = await run(answer(null));
  assert.deepEqual([none.price_unconfirmed, none.fare_check], [true, 'unverified'], 'no seller price → not confirmed');
  const cabin: any = await run(answer(1530, 'verified', 'business'));
  assert.equal(cabin.fare_check, 'unverified', 'a seller price for another cabin confirms nothing');

  // A search-verified fare the check can't confirm is flagged too.
  const v = mapIgnavItinerary(itOf('ua1288a'), brief, at);
  assert.equal(verdictOf(v, pickBooking(UNVERIFIED), brief), 'unverified');
  assert.equal(verdictOf(v, undefined, brief), null, 'no check, no verdict');
});

test('B5: a failed, slow or refused check leaves the flight as searched and never throws; the log line counts', async () => {
  const brief = await lisbonBrief();
  const ua = mapIgnavItinerary(itOf('ua1288a'), brief, '2026-11-16T17:00:00Z');
  const ac = mapIgnavItinerary(itOf('ac542b'), brief, '2026-11-16T17:00:00Z');
  const fc = await checkFares(['ua1288a', 'ac542b'], [ua, ac], brief, { checker: checker({ ua1288a: () => UNVERIFIED, ac542b: () => { throw new Error('timeout'); } }), sample: false, ctx: ctxOf(), now: () => NOW, runId: 'r1' });
  assert.deepEqual([fc.checked, fc.verified, fc.changed, fc.unverified, fc.failed], [2, 0, 0, 1, 1]);
  assert.equal(applyFareCheck(ac, fc, brief, 'x'), ac, 'the failed one is untouched');
  assert.equal(fareCheckLine('r1', fc).replace(/ ms=\d+/, ''), '[run r1] fares checked=2 verified=0 changed=0 unverified=1 failed=1');
  // The cost guard says no: not a call, nothing changes.
  const capped = await checkFares(['ua1288a'], [ua], brief, { checker: { name: 'Ignav', check: async () => { throw new BudgetRefused('Ignav', 'cap'); } }, sample: false, ctx: ctxOf(false), now: () => NOW });
  assert.deepEqual([capped.checked, capped.failed, Object.keys(capped.picks)], [0, 1, []]);
  // Sample data, no checker, or nothing to check: 0 calls.
  let calls = 0;
  const count = { name: 'Ignav', check: async () => { calls += 1; return pickBooking(answer(1)); } };
  await checkFares(['ua1288a'], [ua], brief, { checker: count, sample: true, ctx: ctxOf(), now: () => NOW });
  await checkFares([], [ua], brief, { checker: count, sample: false, ctx: ctxOf(), now: () => NOW });
  await checkFares(['bad id!'], [ua], brief, { checker: count, sample: false, ctx: ctxOf(), now: () => NOW });
  assert.equal(calls, 0);
});

test('B5: which fares: the picks each part leads with, in turn across parts, no repeats, at most the setting', () => {
  const f = (id: string) => ({ id: `ig-${id}` });
  assert.deepEqual(fareCheckIds([[f('a'), f('b'), f('c'), f('d')]], 3), ['a', 'b', 'c']);
  assert.deepEqual(fareCheckIds([[f('a'), f('b')], [f('x'), f('a'), f('y')]], 4), ['a', 'x', 'b', 'y'], '2 legs: each leg\'s first, then the seconds');
  assert.deepEqual(fareCheckIds([[{ id: 'tp-1', item_url: '/api/go/ignav/live1?seen=900&n=2' }, { id: 'tp-2' }]], 3), ['live1'], 'a cached fare checked live keeps its Ignav id in its link; one without is skipped');
  assert.deepEqual(fareCheckIds([[f('a')]], 0), [], '0 = off');
  assert.equal(liveSettings({ ITINERA_FARE_CHECKS: '3' }).limits.fareChecks, 3);
});

// ---- Through a search --------------------------------------------------------------------------------------------

async function lisbon(bl: (id: string) => any, env: Record<string, string> = {}) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_RESULT_CACHE_MIN: '0', ITINERA_FARE_CHECKS: '3', ...env });
  const { budget, store } = budgetFor(settings);
  const brief = await lisbonBrief();
  const f = fakeFetch([
    { match: (u: string) => u === BL, respond: (_u: string, init: any) => { const x = bl(JSON.parse(init.body).ignav_id); return x && ('body' in x || 'status' in x) ? x : { body: x }; } },
    ...providerRoutes().filter((r) => !r.match(BL, {})),
  ]);
  const events: any[] = [];
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  const id = '00000000-0000-4000-8000-00000000b5b5';
  try {
    await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW, newId: () => id }, (e) => events.push(e));
  } finally { console.log = log; }
  const run: any = await store.getRun(id);
  return { result: events.find((e) => e.type === 'result')?.result, bl: f.calls.filter((c) => c.url === BL).map((c) => JSON.parse(c.init.body).ignav_id), run, line: lines.find((l) => /fares checked=/.test(l)) || '', step: run.steps.find((s: any) => s.step === 'fare_check') };
}

test('B5 search: United confirmed, Air Canada cheaper at the seller → the plans re-rank on the seller\'s price; 2 checks in the run cost', async () => {
  const base = await lisbon(() => answer(1530), { ITINERA_FARE_CHECKS: '0' });
  assert.deepEqual([base.bl.length, base.result.plans[0].flight.id], [0, 'ig-ua1288a'], 'off: no call; United is Lowest price');
  const r = await lisbon((id) => (id === 'ua1288a' ? answer(1530) : answer(1400)));
  assert.deepEqual([...r.bl].sort(), ['ac542b', 'ua1288a'], 'the two flights the Flights step leads with, one call each');
  const byId = (id: string) => r.result.flights.find((f: any) => f.id === id);
  assert.deepEqual([byId('ig-ua1288a').fare_check, byId('ig-ua1288a').price_unconfirmed], ['verified', undefined]);
  assert.deepEqual([byId('ig-ac542b').fare_check, byId('ig-ac542b').fare_total, byId('ig-ac542b').fare_was], ['changed', 1400, 1612]);
  assert.equal(r.result.plans[0].flight.id, 'ig-ac542b', 'now the lowest fare, so the Lowest price plan');
  assert.match(r.line, /fares checked=2 verified=1 changed=1 unverified=0 ms=\d+$/);
  assert.deepEqual([r.step.status, r.step.calls, r.step.source], ['done', 2, 'Ignav']);
  assert.equal(r.run.cost.calls.ignav - base.run.cost.calls.ignav, 2, 'each check counted by the cost guard');
});

test('B5 search: an unverified fare is flagged in the plans; a failing check leaves its flight and the run goes on', async () => {
  const r = await lisbon((id) => (id === 'ua1288a' ? { body: UNVERIFIED } : { status: 500, body: {} }));
  assert.ok(r.result && r.result.plans.length, 'the run finished with plans');
  const ua = r.result.flights.find((f: any) => f.id === 'ig-ua1288a');
  const ac = r.result.flights.find((f: any) => f.id === 'ig-ac542b');
  assert.deepEqual([ua.price_unconfirmed, ua.fare_check], [true, 'unverified']);
  assert.deepEqual([ac.price_unconfirmed, ac.fare_check], [undefined, undefined], 'its check failed: as searched');
  assert.ok(r.result.plans.some((p: any) => p.flight.id === 'ig-ua1288a' && p.flight.price_unconfirmed === true), 'the plan carries the flag');
  assert.match(r.line, /fares checked=2 verified=0 changed=0 unverified=1 failed=1/);
});

test('B5 search: at the Ignav cap the checks are refused (0 calls), and the plans are the search\'s', async () => {
  const r = await lisbon(() => answer(1), { ITINERA_IGNAV_CALLS_PER_DAY: '1' });
  assert.deepEqual(r.bl, [], 'refused before any call');
  assert.ok(r.result.plans.length);
  assert.ok(!r.result.flights.some((f: any) => f.fare_check));
});

// ---- What the AIs see ----------------------------------------------------------------------------------------------

test('B5: the chat, the layout and the arrangement see an unconfirmed fare, and are told never to state it as firm', async () => {
  const brief = await lisbonBrief();
  const at = new Date(NOW).toISOString();
  const f = (id: string, extra: any = {}) => ({ ...normalizeFlight({ ...mapIgnavItinerary(itOf(id), brief, at), ...extra }, brief, data.config, data.airports), failures: [] });
  const unc = f('ua1288a', { price_unconfirmed: true, fare_check: 'unverified' });
  const ok = f('ac542b', { fare_check: 'verified' });
  const chg = f('ac542b', { fare_check: 'changed', fare_was: 1612 });
  assert.equal(flightFacts(unc).fare, 'not confirmed by the airline');
  assert.equal(flightFacts(ok).fare, 'confirmed by the airline');
  assert.deepEqual([flightFacts(chg).fare, flightFacts(chg).fare_was], ["updated to the airline's price", 1612]);
  assert.equal(flightFacts(f('ac542b')).fare, undefined, 'unchecked and unflagged: nothing said');
  const plans = planFacts({ plans: [{ key: 'cheapest', label: 'Lowest price', total: 3000, flight: unc, stay: { id: 's1' } }, { key: 'fastest', label: 'Fastest', total: 3100, flight: ok, stay: { id: 's1' } }] });
  assert.deepEqual(plans.map((p: any) => p.fare_not_confirmed), [true, undefined]);
  assert.match(askSystemPrompt({ onePage: true }), /A fare not confirmed by the airline \(fare, fare_not_confirmed\) may cost more: say so whenever you give it or a total with it; never call it firm\./);
  // The arrangement's card facts and prompt; the layout's plan summary and prompt.
  assert.match(arrFlightFacts(unc, 'United').text, / · fare not confirmed by the airline$/);
  assert.doesNotMatch(arrFlightFacts(ok, 'Air Canada').text, /confirmed/);
  assert.match(arrangeSystemPrompt(), /confirmed one first/);
  const stay = { id: 's1', name: 'Hotel', nights: 7, total: 1000 };
  const li: any = layoutInput({ plans: [{ key: 'cheapest', label: 'Lowest price', total: 3000, flight: unc, stay }, { key: 'fastest', label: 'Fastest', total: 3100, flight: ok, stay }] }, brief);
  assert.deepEqual(li.plans.map((p: any) => p.flight.fare_not_confirmed), [true, undefined]);
  assert.match(layoutSystemPrompt(), /fare_not_confirmed.*prefer one whose fares are confirmed/);
});

// ---- A 2-city search: each leg's leading fares, in turn, one log line ------------------------------------------------

const TWO = 'Seattle to Lisbon and Porto, Mar 3 – 10, 2 adults, 4 nights in Lisbon and 3 in Porto, fly between';
const STUB = recorded('ignav-one-way-stub.json');
function nearAnchor(u: string) {
  const body = recorded('real-liteapi-hotels.json');
  const q = new URL(u).searchParams;
  const lat = Number(q.get('latitude')); const lng = Number(q.get('longitude'));
  const hs = body.data.filter((h: any) => Number.isFinite(h.latitude));
  const mLat = hs.reduce((n: number, h: any) => n + h.latitude, 0) / hs.length;
  const mLng = hs.reduce((n: number, h: any) => n + h.longitude, 0) / hs.length;
  return { ...body, data: body.data.map((h: any) => (Number.isFinite(h.latitude) ? { ...h, latitude: h.latitude - mLat + lat, longitude: h.longitude - mLng + lng } : h)) };
}

test('B5 2 cities: the legs\' leading fares are checked (≤ the setting in all); an unverified one is flagged in its leg and plans', async () => {
  const { parseTrip, setBriefField } = await import('../../src/intake/parse.js');
  const { validateBrief } = await import('../../lib/validate.ts');
  const { TODAY } = await import('./helpers.ts');
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_MULTI_CITY: 'true', ITINERA_ALLOW_UNLINKED_STAYS: 'true', ITINERA_RESULT_CACHE_MIN: '0', ITINERA_FARE_CHECKS: '3' });
  const { budget, store } = budgetFor(settings);
  const brief = validateBrief(setBriefField(setBriefField(parseTrip(TWO, data.places, TODAY, { multiCity: true }), 'city_nights', [4, 3], data.places), 'between', 'flight', data.places), data.places, TODAY, { multiCity: true });
  const f = fakeFetch([
    { match: (u: string) => u === 'https://ignav.com/api/fares/one-way', respond: (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      return { body: { origin: b.origin, destination: b.destination, departure_date: b.departure_date, ...(STUB[`${b.origin}>${b.destination}`] || { itineraries: [] }) } };
    } },
    { match: (u: string) => u === BL, respond: () => ({ body: UNVERIFIED }) },
    { match: (u: string) => u.includes('/data/hotels?'), respond: (u: string) => ({ body: nearAnchor(u) }) },
    { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u: string) => u.endsWith('/hotels/rates'), respond: () => ({ body: recorded('real-liteapi-rates.json') }) },
  ]);
  const events: any[] = [];
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => NOW, newId: () => '00000000-0000-4000-8000-0000000002b5' }, (e) => events.push(e));
  } finally { console.log = log; }
  const result = events.find((e) => e.type === 'result').result;
  const asked = f.calls.filter((c) => c.url === BL).map((c) => JSON.parse(c.init.body).ignav_id);
  assert.equal(asked.length, 3, 'at most the setting, across the legs');
  const legOf = (id: string) => result.legs.findIndex((l: any) => l.flights.some((x: any) => x.id === `ig-${id}`));
  assert.ok(new Set(asked.map(legOf)).size >= 2, 'in turn across the legs, not all from the first');
  const flagged = result.legs.flatMap((l: any) => l.flights).filter((x: any) => x.fare_check === 'unverified');
  assert.ok(flagged.length >= 3 && flagged.every((x: any) => x.price_unconfirmed === true));
  assert.equal(lines.filter((l) => /fares checked=/.test(l)).length, 1, 'one line per search');
  assert.match(lines.find((l) => /fares checked=/.test(l))!, /fares checked=3 verified=0 changed=0 unverified=3/);
  assert.ok(result.plans.length);
});
