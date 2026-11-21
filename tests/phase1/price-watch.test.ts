// Roadmap #23, "Prices changed since you looked" (lib/price-watch.ts, src/curation/price-watch.js):
// each finished run keeps a small price record on its snapshot; "Check prices again"
// compares the new result with the run on screen, matched by the same flight and hotel.
// No network: recorded responses (tests/recorded) and the Ignav stub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { readTrip } from '../../lib/trip.ts';
import { cleanPick, cleanRunId } from '../../lib/price-watch.ts';
import { readSettings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { pwCompare, pwRecord, pwEntryForPick, pwHeadline, pwAgesLine, pwHistoryRows, pwWhen, pwFlightSig, pwStaySig, PW_HISTORY_MAX, pwPartLabels, pwTrackedLine, pwHistoryCols, pwNextStep, pwIsPlanOf, pwTripWords } from '../../src/curation/price-watch.js';
import { data, NOW, liveSettings, budgetFor, fakeFetch, providerRoutes, lisbonBrief, never } from './helpers.ts';

const H = 3600_000;
const TZ = { timeZone: 'America/Los_Angeles' };

function harness() {
  const settings = liveSettings({});
  const { budget, store } = budgetFor(settings);
  const f = fakeFetch(providerRoutes());
  let t = NOW;
  let n = 0;
  const run = async (brief: any, opts: any = {}) => {
    const events: any[] = [];
    const before = f.calls.length;
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    await runSearch(brief, opts, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: f.fn as any, data, now: () => t, newId: () => id }, (e) => events.push(e));
    return { id, events, result: events.find((e) => e.type === 'result'), calls: f.calls.slice(before) };
  };
  return { run, store: store as MemoryStore, advance: (ms: number) => { t += ms; } };
}

// ---- Fixtures for the pure compare ------------------------------------------------
const dir = (dep: string, arr: string) => ({ dep, arr, airline: 'TAP', segments: [] });
const flight = (id: string, total: number, o: any = {}) => ({ kind: 'flight', id, airline: 'TAP', total, directions: [dir('2027-10-04T07:05', '2027-10-05T08:15'), dir('2027-10-11T10:40', '2027-10-11T20:10')], ...o });
const stay = (id: string, total: number, o: any = {}) => ({ kind: 'stay', id, name: 'Casa', hotel_id: 'lp123', check_in_date: '2027-10-05', check_out_date: '2027-10-11', total, ...o });
const result = (flights: any[], stays: any[]) => ({ plans: [{ key: 'cheapest', flight: flights[0], stay: stays[0], total: flights[0].total + stays[0].total }], flights, stays_by_window: { w: stays } });
const T0 = '2026-11-17T23:40:00.000Z'; // Tue 3:40 pm in Seattle
const T1 = '2026-11-19T17:12:00.000Z'; // Thu 9:12 am
const prevOf = (r: any, o: any = {}) => ({ record: { ...pwRecord(r, { runId: 'run-0', checkedAt: T0, sample: false, briefSig: 'b1' }), ...o }, pick: null });
const meta = { checkedAt: T1, sample: false, briefSig: 'b1' };

test('Price watch: the same flight (id, or airline + cabin + times) and the same hotel (hotel_id + dates) are matched', () => {
  const before = result([flight('f-old', 1200)], [stay('s-old', 940)]);
  // New ids, same airline and times; another rate id of the same hotel and dates (the cheaper one is taken).
  const after = result([flight('f-new', 1140)], [stay('s-new-a', 930), stay('s-new-b', 914)]);
  const r: any = pwCompare(prevOf(before), after, meta);
  assert.equal(r.refused, undefined);
  assert.deepEqual(r.change.parts.map((p: any) => [p.part, p.then, p.now, p.delta, p.gone]), [['flight', 1200, 1140, -60, false], ['hotel', 940, 914, -26, false]]);
  assert.equal(r.change.then_total, 2140);
  assert.equal(r.change.now_total, 2054);
  assert.equal(r.change.delta, -86);
  assert.deepEqual(r.change.now_ids, { f: 'f-new', s: 's-new-b' });
  // Another time, another cabin or other dates are not the same offer.
  assert.notEqual(pwFlightSig(flight('x', 1, { directions: [dir('2027-10-04T09:00', '2027-10-05T08:15'), dir('2027-10-11T10:40', '2027-10-11T20:10')] })), pwFlightSig(flight('y', 1)));
  assert.notEqual(pwFlightSig(flight('x', 1, { cabin: 'business' })), pwFlightSig(flight('x', 1)));
  assert.notEqual(pwStaySig(stay('s', 1, { check_out_date: '2027-10-12' })), pwStaySig(stay('s', 1)));
  // A stay without a hotel_id is matched by its own id and dates.
  assert.equal(pwStaySig(stay('s9', 1, { hotel_id: 'missing' })), 'id:s9|2027-10-05|2027-10-11');
  const later = flight('f-late', 1100, { directions: [dir('2027-10-04T12:00', '2027-10-05T13:00'), dir('2027-10-11T10:40', '2027-10-11T20:10')] });
  const gone: any = pwCompare(prevOf(before), result([later], [stay('s-old', 990, { check_in_date: '2027-10-06' })]), meta);
  assert.deepEqual(gone.change.parts.map((p: any) => p.gone), [true, true]);
  assert.equal(gone.change.now_total, null);
  assert.equal(gone.change.delta, null);
  assert.equal(gone.pick, null);
});

test('Price watch: the wording: down / up / no change in words, each part signed, "no longer offered", both times', () => {
  const nowMs = Date.parse(T1);
  const before = result([flight('f', 1200)], [stay('s', 940)]);
  const down: any = pwCompare(prevOf(before), result([flight('f', 1140)], [stay('s', 914)]), meta);
  assert.equal(pwHeadline(down.change, { nowMs, ...TZ }), 'Total $2,054, down $86 since Tue 3:40 pm · flight −$60, hotel −$26');
  const up: any = pwCompare(prevOf(before), result([flight('f', 1240)], [stay('s', 940)]), meta);
  assert.equal(pwHeadline(up.change, { nowMs, ...TZ }), 'Total $2,180, up $40 since Tue 3:40 pm · flight +$40, hotel unchanged');
  const same: any = pwCompare(prevOf(before), before, meta);
  assert.equal(pwHeadline(same.change, { nowMs, ...TZ }), 'No change since Tue 3:40 pm · Total $2,140');
  const flightGone: any = pwCompare(prevOf(before), result([flight('g', 1000, { airline: 'UA' })], [stay('s', 900)]), meta);
  assert.equal(pwHeadline(flightGone.change, { nowMs, ...TZ }), 'Since Tue 3:40 pm: that flight is no longer offered · hotel −$40');
  const bothGone: any = pwCompare(prevOf(before), result([flight('g', 1000, { airline: 'UA' })], [stay('t', 900, { hotel_id: 'other' })]), meta);
  assert.equal(pwHeadline(bothGone.change, { nowMs, ...TZ }), 'Since Tue 3:40 pm: that flight and that hotel are no longer offered');
  assert.equal(pwAgesLine(down.change, nowMs + 4 * 60_000, TZ), 'Prices checked Thu 9:12 am (4 min ago), compared with Tue 3:40 pm (2 days ago).');
  // Older than 6 days: the date instead of the weekday.
  assert.equal(pwWhen(T0, Date.parse(T0) + 9 * 24 * H, TZ), 'Nov 17, 3:40 pm');
  assert.equal(pwHeadline(null), '');
});

test('Price watch: sample prices are never compared (with live or with sample), nor another trip, nor a run without a record', () => {
  const r = result([flight('f', 1200)], [stay('s', 940)]);
  assert.equal((pwCompare(prevOf(r, { sample: true }), r, meta) as any).refused, 'sample');
  assert.equal((pwCompare(prevOf(r), r, { ...meta, sample: true }) as any).refused, 'sample');
  assert.equal((pwCompare(prevOf(r, { sample: true }), r, { ...meta, sample: true }) as any).refused, 'sample');
  assert.equal((pwCompare(prevOf(r), r, { ...meta, briefSig: 'b2' }) as any).refused, 'other_trip');
  assert.equal((pwCompare(null as any, r, meta) as any).refused, 'no_record');
  assert.equal((pwCompare(prevOf(r, { plans: [] }), r, meta) as any).refused, 'nothing_to_compare');
});

test('Price watch: the kept pick (#18 ids) is what is compared; without one, the first suggested plan', () => {
  const f2 = flight('f2', 1500, { directions: [dir('2027-10-04T15:00', '2027-10-05T16:00'), dir('2027-10-11T10:40', '2027-10-11T20:10')] });
  const before = result([flight('f1', 1200), f2], [stay('s1', 940), stay('s2', 1300, { hotel_id: 'lp9' })]);
  const pick = pwEntryForPick(before, { f: 'f2', s: 's2' });
  assert.equal(pick!.total, 2800);
  const after = result([flight('f1', 1200), flight('f2b', 1450, { directions: f2.directions })], [stay('s1', 940), stay('s2', 1300, { hotel_id: 'lp9' })]);
  const r: any = pwCompare({ ...prevOf(before), pick }, after, meta);
  assert.equal(r.change.tracked, 'pick');
  assert.equal(r.change.delta, -50);
  assert.deepEqual(r.change.now_ids, { f: 'f2b', s: 's2' });
  assert.equal(pwEntryForPick(before, { f: 'nope', s: 's2' }), null);
  const plan: any = pwCompare(prevOf(before), after, meta);
  assert.equal(plan.change.tracked, 'plan');
  assert.equal(plan.change.plan_key, 'cheapest');
});

test('Price watch: the history list shows from the 3rd check, newest first, each row with its time and age', () => {
  const nowMs = Date.parse('2026-11-20T18:00:00.000Z');
  const r0 = result([flight('f', 1200)], [stay('s', 940)]);
  const one: any = pwCompare(prevOf(r0), result([flight('f', 1140)], [stay('s', 914)]), meta);
  assert.deepEqual(pwHistoryRows(one.change, nowMs, TZ), [], 'two checks: no list yet');
  const rec1 = { ...pwRecord(result([flight('f', 1140)], [stay('s', 914)]), { runId: 'run-1', checkedAt: T1, sample: false, briefSig: 'b1' }), pick: one.pick, history: one.history, history_sig: one.history_sig };
  const two: any = pwCompare({ record: rec1, pick: null }, result([flight('f', 1140)], [stay('s', 950)]), { ...meta, checkedAt: '2026-11-20T17:00:00.000Z' });
  assert.equal(two.change.history.length, 3);
  const rows = pwHistoryRows(two.change, nowMs, TZ);
  assert.deepEqual(rows.map((x: any) => [x.total, x.flight, x.hotel, x.change]), [['$2,090', '$1,140', '$950', 'Up $36'], ['$2,054', '$1,140', '$914', 'Down $86'], ['$2,140', '$1,200', '$940', 'First check']]);
  assert.equal(rows[0].when, 'Fri 9:00 am (1 h ago)');
  // A different pair starts its own history; the list is capped.
  const withZ = result([flight('f', 1140)], [stay('s', 914), stay('z', 700, { hotel_id: 'lp2' })]);
  const other: any = pwCompare({ record: rec1, pick: pwEntryForPick(withZ, { f: 'f', s: 'z' }) }, result([flight('f', 1140)], [stay('z', 700, { hotel_id: 'lp2' })]), meta);
  assert.equal(other.change.history.length, 2);
  let rec: any = rec1;
  for (let i = 0; i < PW_HISTORY_MAX + 3; i++) {
    const c: any = pwCompare({ record: rec, pick: null }, result([flight('f', 1140 + i)], [stay('s', 914)]), meta);
    rec = { ...rec, pick: c.pick, history: c.history, history_sig: c.history_sig };
  }
  assert.equal(rec.history.length, PW_HISTORY_MAX);
});

test('Price watch: a live run keeps its price record on the snapshot; Check prices again compares with 0 extra calls', async () => {
  const brief = await lisbonBrief();
  const h = harness();
  const first = await h.run(brief);
  const snap = await h.store.getResult(first.id);
  assert.ok(snap!.prices, 'the record is a field of the snapshot document');
  assert.equal(snap!.prices!.sample, false);
  assert.ok(snap!.prices!.plans.length > 0);
  assert.ok(JSON.stringify(snap!.prices).length < 8000, 'a small record');
  assert.equal(first.result.price_change, undefined);

  h.advance(2 * H);
  const plain = await h.run(brief, { fresh: true });
  h.advance(H);
  const p0 = first.result.result.plans[0];
  const compared = await h.run(brief, { fresh: true, compareTo: first.id, pick: { f: p0.flight.id, s: p0.stay.id } });
  assert.equal(compared.calls.length, plain.calls.length, 'the compare adds no provider or Anthropic call');
  assert.deepEqual(compared.calls.map((c: any) => c.url.split('?')[0]), plain.calls.map((c: any) => c.url.split('?')[0]));
  const c = compared.result.price_change;
  assert.equal(c.of_run, first.id);
  assert.equal(c.tracked, 'plan', 'the kept pair is the suggested plan\'s own: told as the suggested one, not "you chose"');
  assert.equal(c.delta, 0);
  assert.ok(pwHeadline(c, { nowMs: NOW + 3 * H }).startsWith('No change since '));
  assert.deepEqual(c.now_ids, { f: p0.flight.id, s: p0.stay.id });
  // Reopening the re-checked trip reads the same compare back (stored numbers, no call).
  const back = await readTrip(h.store, compared.id);
  assert.deepEqual(back.body.price_change, c);

  // The earlier record said the flight was $60 dearer and the hotel $26: the deltas follow the stored numbers.
  const rec = h.store.results.get(first.id)!.prices!;
  rec.plans[0].f[0].total! += 60;
  rec.plans[0].s[0].total! += 26;
  rec.plans[0].total! += 86;
  const again = await h.run(brief, { fresh: true, compareTo: first.id });
  assert.equal(again.result.price_change.tracked, 'plan');
  assert.equal(again.result.price_change.delta, -86);
  assert.deepEqual(again.result.price_change.parts.map((p: any) => p.delta), [-60, -26]);
  // Without fresh (a plain search), nothing is compared.
  const notFresh = await h.run({ ...brief, travelers: { ...brief.travelers } }, { compareTo: first.id });
  assert.equal(notFresh.result.price_change, undefined);
});

test('Price watch: a sample run keeps a sample record and is never compared; the request fields are cleaned', async () => {
  const settings = readSettings({});
  const store = new MemoryStore();
  const { budget } = budgetFor(settings, store);
  const f = fakeFetch([never]);
  const brief = await lisbonBrief();
  const ids = ['11111111-2222-4333-8444-555555555551', '11111111-2222-4333-8444-555555555552'];
  const events: any[] = [];
  for (const [i, id] of ids.entries()) {
    await runSearch(brief, { relaxations: [], fresh: true, ...(i ? { compareTo: ids[0] } : {}) }, { settings, budget, store, sources: chooseSources(settings, {}), fetch: f.fn as any, data, now: () => NOW + i * H, newId: () => id }, (e) => events.push(e));
  }
  assert.equal((await store.getResult(ids[0]))!.prices!.sample, true);
  const second = events.filter((e) => e.type === 'result')[1];
  assert.equal(second.price_change, undefined);
  assert.equal(f.calls.length, 0);
  assert.equal(cleanRunId('../x'), null);
  assert.equal(cleanRunId(ids[0]), ids[0]);
  assert.deepEqual(cleanPick({ f: 'lis-ua', s: 'lis-miradouro', name: 'x' }), { f: 'lis-ua', s: 'lis-miradouro' });
  assert.deepEqual(cleanPick({ f: ['a', 'b'], s: ['c', 'd'] }), { f: ['a', 'b'], s: ['c', 'd'] });
  assert.equal(cleanPick({ f: 'a b', s: 'c' }), null);
  assert.equal(cleanPick({ f: 'a' }), null);
  assert.equal(cleanPick('x'), null);
});

// ---- #23 follow-ups -----------------------------------------------------------------
const multiResult = (flights: any[], stays: any[], o: any = {}) => ({
  multi: true,
  plans: [{ key: 'cheapest', multi: true, flights, stays, total: [...flights, ...stays].reduce((n, x) => n + x.total, 0) }],
  parts: [
    { type: 'leg', key: 'out', toName: 'Lisbon' }, { type: 'leg', key: 'between', toName: 'Porto' }, { type: 'leg', key: 'home', toName: 'Seattle' },
    { type: 'city', city: 'LIS', cityName: 'Lisbon' }, { type: 'city', city: 'OPO', cityName: 'Porto' },
  ].filter((p) => !(o.ground && p.key === 'between')),
  legs: [], cities: [],
});
const oneWay = (id: string, total: number, dep: string, arr: string) => ({ kind: 'flight', id, airline: 'TAP', total, directions: [dir(dep, arr)] });
const mFlights = (a: number, b: number, c: number) => [oneWay('m-out', a, '2027-10-04T07:05', '2027-10-05T08:15'), oneWay('m-btw', b, '2027-10-08T09:00', '2027-10-08T10:00'), oneWay('m-home', c, '2027-10-11T10:40', '2027-10-11T20:10')];
const mStays = (a: number, b: number) => [stay('m-lis', a, { hotel_id: 'lp-lis', check_out_date: '2027-10-08' }), stay('m-opo', b, { hotel_id: 'lp-opo', check_in_date: '2027-10-08' })];

test('Price watch follow-ups: a 2-city trip has one delta per flight leg and per city stay, named and in trip order', () => {
  const nowMs = Date.parse(T1);
  const before = multiResult(mFlights(600, 90, 640), mStays(700, 520));
  const after = multiResult(mFlights(560, 90, 640), mStays(674, 520));
  const r: any = pwCompare(prevOf(before), after, meta);
  assert.deepEqual(r.change.parts.map((p: any) => [p.label, p.delta]), [['flight to Lisbon', -40], ['Lisbon hotel', -26], ['flight to Porto', 0], ['Porto hotel', 0], ['flight home', 0]]);
  assert.equal(r.change.delta, -66);
  assert.deepEqual(r.change.now_ids, { f: ['m-out', 'm-btw', 'm-home'], s: ['m-lis', 'm-opo'] });
  assert.equal(pwHeadline(r.change, { nowMs, ...TZ }), 'Total $2,484, down $66 since Tue 3:40 pm · flight to Lisbon −$40, Lisbon hotel −$26, the rest unchanged');
  assert.equal(pwTrackedLine(r.change), 'For the suggested flights and hotels.');
  assert.deepEqual(pwHistoryCols(r.change), ['Flights', 'Hotels']);
  // Nothing moved: one short line.
  const same: any = pwCompare(prevOf(before), before, meta);
  assert.equal(pwHeadline(same.change, { nowMs, ...TZ }), 'No change since Tue 3:40 pm · Total $2,550');
  // A city stay gone: named, with the next step.
  const gone: any = pwCompare(prevOf(before), multiResult(mFlights(600, 90, 650), [mStays(700, 520)[0], stay('other', 400, { hotel_id: 'lp-x', check_in_date: '2027-10-08' })]), meta);
  assert.equal(pwHeadline(gone.change, { nowMs, ...TZ }), 'Since Tue 3:40 pm: that Porto hotel is no longer offered · flight home +$10, the rest unchanged');
  assert.equal(pwNextStep(gone.change), 'Choose another hotel below.');
  assert.equal(gone.change.now_ids, null);
  // Ground between the cities: 2 flights, 2 stays; home still last.
  const g0 = multiResult([mFlights(600, 0, 640)[0], mFlights(600, 0, 640)[2]], mStays(700, 520), { ground: true });
  const g: any = pwCompare(prevOf(g0), g0, meta);
  assert.deepEqual(g.change.parts.map((p: any) => p.label), ['flight to Lisbon', 'Lisbon hotel', 'Porto hotel', 'flight home']);
  // Labels missing (counts don't line up, or one city): no names rather than wrong ones.
  assert.equal(pwPartLabels({ multi: true, parts: [] }, 3, 2), null);
  assert.equal(pwPartLabels(result([flight('f', 1)], [stay('s', 1)]), 1, 1), null);
});

test('Price watch follow-ups: a swapped pair is compared as chosen; the suggested pair is never called "you chose"', () => {
  const f2 = flight('f2', 1500, { directions: [dir('2027-10-04T15:00', '2027-10-05T16:00'), dir('2027-10-11T10:40', '2027-10-11T20:10')] });
  const before = result([flight('f1', 1200), f2], [stay('s1', 940), stay('s2', 1300, { hotel_id: 'lp9' })]);
  const after = result([flight('f1', 1210), f2], [stay('s1', 940), stay('s2', 1280, { hotel_id: 'lp9' })]);
  // Swapped hotel only: that pair, its own numbers.
  const swapped: any = pwCompare({ ...prevOf(before), pick: pwEntryForPick(before, { f: 'f1', s: 's2' }) }, after, meta);
  assert.equal(swapped.change.tracked, 'pick');
  assert.deepEqual(swapped.change.parts.map((p: any) => p.delta), [10, -20]);
  assert.equal(pwTrackedLine(swapped.change), 'For the flight and hotel you chose.');
  // The same pair as the suggested plan, sent as the page's pick: told as the suggested one.
  const same: any = pwCompare({ ...prevOf(before), pick: pwEntryForPick(before, { f: 'f1', s: 's1' }) }, after, meta);
  assert.equal(same.change.tracked, 'plan');
  assert.equal(same.change.plan_key, 'cheapest');
  assert.equal(pwTrackedLine(same.change), 'For the suggested flight and hotel.');
  // A swapped pair starts its own history; the same pair continues the earlier one.
  assert.notEqual(swapped.history_sig, same.history_sig);
});

test('Price watch follow-ups: words follow whole dollars; "unchanged" total; a gone part names the next step; Plan page and Your trips words', () => {
  const nowMs = Date.parse(T1);
  const before = result([flight('f', 1200.4)], [stay('s', 940.4)]);
  // −$0.40 and −$0.40: each part shows no change, so the line says no change (not "down $1").
  const tiny: any = pwCompare(prevOf(before), result([flight('f', 1200)], [stay('s', 940)]), meta);
  assert.equal(pwHeadline(tiny.change, { nowMs, ...TZ }), 'No change since Tue 3:40 pm · Total $2,140');
  // Parts move, the total doesn't.
  const swap: any = pwCompare(prevOf(result([flight('f', 1200)], [stay('s', 940)])), result([flight('f', 1220)], [stay('s', 920)]), meta);
  const line = pwHeadline(swap.change, { nowMs, ...TZ });
  assert.equal(line, 'Total $2,140, unchanged since Tue 3:40 pm · flight +$20, hotel −$20');
  assert.ok(!line.includes('!'));
  // Gone: the next step.
  const gone: any = pwCompare(prevOf(before), result([flight('g', 1000, { airline: 'UA' })], [stay('t', 900, { hotel_id: 'other' })]), meta);
  assert.equal(pwNextStep(gone.change), 'Choose another flight and hotel below.');
  assert.equal(pwNextStep(swap.change), '');
  // The Plan page shows the line only on the compared pair.
  assert.equal(pwIsPlanOf(swap.change, { flight: { id: 'f' }, stay: { id: 's' } }), true);
  assert.equal(pwIsPlanOf(swap.change, { flight: { id: 'f' }, stay: { id: 'x' } }), false);
  assert.equal(pwIsPlanOf(gone.change, { flight: { id: 'g' }, stay: { id: 't' } }), false);
  assert.equal(pwIsPlanOf({ now_ids: { f: ['a', 'b'], s: ['c'] } }, { flights: [{ id: 'a' }, { id: 'b' }], stays: [{ id: 'c' }] }), true);
  // Your trips.
  assert.equal(pwTripWords(-86), 'down $86 since the earlier check');
  assert.equal(pwTripWords(40.2), 'up $40 since the earlier check');
  assert.equal(pwTripWords(0.3), 'no change since the earlier check');
  assert.equal(pwTripWords(null as any), '');
  // A history row with a gone part says so in words.
  const h = { history: [{ at: T0, total: 2140, flight: 1200, hotel: 940 }, { at: T1, total: 2054, flight: 1140, hotel: 914 }, { at: T1, total: null, flight: null, hotel: 914 }] };
  assert.deepEqual(pwHistoryRows(h, nowMs, TZ)[0], { when: 'Thu 9:12 am (just now)', total: 'No longer offered', flight: 'No longer offered', hotel: '$914', change: 'Not compared' });
});
