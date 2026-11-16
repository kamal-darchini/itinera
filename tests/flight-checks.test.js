// Flight checks F1–F5 and flight toggles (spec §3.1, §3.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBrief, rawFlight, rawStay, seg, nonstop, curate } from './helpers.js';

const fails = (result, id) => result.flights.find((f) => f.id === id).failures;
const passes = (result, id) => fails(result, id).length === 0;
const back = { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] };

test('AC6: a 2-stop flight is excluded; with Nonstop only on, a 1-stop flight is excluded too (F1)', () => {
  const twoStop = rawFlight('two', [
    { segments: [
      seg('SEA', '2027-03-12T08:00', '-08:00', 'DEN', '2027-03-12T11:00', '-07:00'),
      seg('DEN', '2027-03-12T12:30', '-07:00', 'ORD', '2027-03-12T16:00', '-06:00'),
      seg('ORD', '2027-03-12T17:30', '-06:00', 'BOS', '2027-03-12T20:45', '-05:00')] },
    back]);
  const oneStop = rawFlight('one', [
    { segments: [
      seg('SEA', '2027-03-12T08:00', '-08:00', 'ORD', '2027-03-12T14:10', '-06:00'),
      seg('ORD', '2027-03-12T15:30', '-06:00', 'BOS', '2027-03-12T18:45', '-05:00')] },
    back]);
  const direct = nonstop('direct', '2027-03-12T09:00', '2027-03-12T17:30');

  const r = curate(makeBrief(), [twoStop, oneStop, direct], [rawStay('s')]);
  assert.ok(fails(r, 'two').includes('F1'));
  assert.ok(passes(r, 'one'));

  const brief = makeBrief({ toggles: { nonstop_only: { on: true, mark: 'set' } } });
  const r2 = curate(brief, [twoStop, oneStop, direct], [rawStay('s')]);
  assert.ok(fails(r2, 'two').includes('F1'));
  assert.ok(fails(r2, 'one').includes('T_nonstop'));
  assert.ok(passes(r2, 'direct'));
});

test('AC7: fastest offer is 5 h; a 1-stop taking 7 h 45 min is excluded (F2)', () => {
  // Both on the same clock zone so durations are plain.
  const fast = rawFlight('fast', [
    { segments: [seg('SEA', '2027-03-12T08:00', '-08:00', 'BOS', '2027-03-12T13:00', '-08:00')] },
    { segments: [seg('BOS', '2027-03-16T08:00', '-08:00', 'SEA', '2027-03-16T13:00', '-08:00')] }]);
  const slow = rawFlight('slow', [
    { segments: [
      seg('SEA', '2027-03-12T08:00', '-08:00', 'ORD', '2027-03-12T11:30', '-08:00'),
      seg('ORD', '2027-03-12T13:00', '-08:00', 'BOS', '2027-03-12T15:45', '-08:00')] },
    { segments: [seg('BOS', '2027-03-16T08:00', '-08:00', 'SEA', '2027-03-16T13:00', '-08:00')] }]);
  const r = curate(makeBrief(), [fast, slow], [rawStay('s')]);
  assert.equal(r.flights.find((f) => f.id === 'slow').directions[0].journey_min, 7 * 60 + 45);
  assert.ok(fails(r, 'slow').includes('F2'));
  assert.ok(passes(r, 'fast'));
});

test('AC8: risky connections are excluded; only the 65-min domestic same-terminal layover passes (F3)', () => {
  // SEA → ORD (2027-03-12, arrives 14:00 local) then ORD → BOS after N minutes.
  const via = (id, layoverMin, over = {}, segOver = {}) => {
    const depMin = 14 * 60 + layoverMin;
    const hh = String(Math.floor(depMin / 60)).padStart(2, '0');
    const mm = String(depMin % 60).padStart(2, '0');
    const arrMin = depMin + 140 + 60; // 2 h 20 flight, +1 h zone change
    const ah = String(Math.floor(arrMin / 60)).padStart(2, '0');
    const am = String(arrMin % 60).padStart(2, '0');
    return rawFlight(id, [
      { segments: [
        seg('SEA', '2027-03-12T08:00', '-08:00', 'ORD', '2027-03-12T14:00', '-06:00', segOver.first || {}),
        seg(segOver.hub || 'ORD', `2027-03-12T${hh}:${mm}`, '-06:00', 'BOS', `2027-03-12T${ah}:${am}`, '-05:00', segOver.second || {})] },
      back], over);
  };
  const flights = [
    via('dom45', 45),
    via('intl75', 75, {}, {}),
    via('term75', 75, {}, { first: { arr_terminal: '1' }, second: { dep_terminal: '3' } }),
    via('long330', 330),
    via('airportChange', 120, {}, { hub: 'MDW' }),
    via('separate', 120, { ticketing: 'separate' }),
    via('ok65', 65, {}, { first: { arr_terminal: '1' }, second: { dep_terminal: '1' } }),
  ];
  // Mark the 75-min one as needing immigration, as a source would (spec §5).
  flights[1].directions[0].layovers = [{ international: true }];

  const r = curate(makeBrief(), flights, [rawStay('s')]);
  for (const id of ['dom45', 'intl75', 'term75', 'long330', 'airportChange', 'separate']) {
    assert.ok(fails(r, id).includes('F3'), `${id} should fail F3, got ${fails(r, id)}`);
  }
  assert.ok(passes(r, 'ok65'), `ok65 failed: ${fails(r, 'ok65')}`);
});

test('AC8 (derived): with no source flag, a connection on an international journey counts as international (90-min rule)', () => {
  // SEA → LHR → LIS with 75 min at Heathrow and no layover flags from the source.
  const f = rawFlight('lhr75', [
    { segments: [
      seg('SEA', '2027-03-12T13:00', '-07:00', 'LHR', '2027-03-13T06:45', '+00:00'),
      seg('LHR', '2027-03-13T08:00', '+00:00', 'LIS', '2027-03-13T10:40', '+00:00')] },
    { segments: [seg('LIS', '2027-03-16T10:00', '+00:00', 'SEA', '2027-03-16T13:00', '-07:00')] }]);
  const r = curate(makeBrief(), [f], [rawStay('s')]);
  assert.equal(r.flights[0].directions[0].layovers[0].international, true);
  assert.ok(fails(r, 'lhr75').includes('F3'));
});

test('AC9: departs 05:30, lands 00:20, and (with No overnight flights on) 22:30 → 06:10 are all excluded (F4)', () => {
  const early = nonstop('early', '2027-03-12T05:30', '2027-03-12T14:00');
  const late = rawFlight('late', [
    { segments: [seg('SEA', '2027-03-12T15:50', '-08:00', 'BOS', '2027-03-13T00:20', '-05:00')] }, back]);
  const redeye = rawFlight('redeye', [
    { segments: [seg('SEA', '2027-03-12T22:30', '-08:00', 'BOS', '2027-03-13T06:10', '-05:00')] }, back]);
  const day = nonstop('day', '2027-03-12T09:00', '2027-03-12T17:30');
  // Traveler-set, so the overnight fallback (AC28a) doesn't apply.
  const brief = makeBrief({ toggles: { no_overnight: { on: true, mark: 'set' } } });
  const r = curate(brief, [early, late, redeye, day], [rawStay('s')]);
  assert.ok(fails(r, 'early').includes('F4'));
  assert.ok(fails(r, 'late').includes('F4'));
  assert.deepEqual(fails(r, 'redeye'), ['T_no_overnight']);
  assert.ok(passes(r, 'day'));
});

test('AC10a: an offer whose base fare is unknown is excluded (F5)', () => {
  const f = nonstop('nofare', undefined, undefined, { fare: {} });
  const r = curate(makeBrief(), [f, nonstop('ok')], [rawStay('s')]);
  assert.ok(fails(r, 'nofare').includes('F5_fare'));
});

test('AC10b: $300 per traveler + carry-on $20 per traveler per direction, 2 travelers → $680', () => {
  const f = nonstop('b', undefined, undefined, { fare: { adult: 300 }, bags: { carry_on: 20 } });
  const r = curate(makeBrief(), [f], [rawStay('s')]); // 4 nights: no checked bag
  const n = r.flights[0];
  assert.equal(n.total, 680);
  assert.equal(n.bags.status, 'known');
});

test('AC10c: cached $300, no bag data, full-service carrier not in the table, 9 h flights, 8 nights → "Fare excl. bags", bags $280 estimated, ranked on $880', () => {
  const f = rawFlight('c', [
    { segments: [seg('SEA', '2027-03-12T09:00', '-08:00', 'BOS', '2027-03-12T21:00', '-05:00')] },
    { segments: [seg('BOS', '2027-03-20T09:00', '-04:00', 'SEA', '2027-03-20T15:00', '-07:00')] }],
  { fare: { adult: 300 }, bags: {}, price_type: 'cached' });
  const brief = makeBrief({ dates: { start: '2027-03-12', end: '2027-03-20', nights: 8, mark: 'read' } });
  const stay = rawStay('s', { price: { nightly: 100, taxes_total: 0, fees_per_night: 0 } });
  const r = curate(brief, [f], [stay]);
  const n = r.flights[0];
  assert.deepEqual(n.directions.map((d) => d.journey_min), [540, 540]);
  assert.deepEqual([n.bags.total, n.bags.status, n.total], [280, 'estimated', 880]);
  assert.equal(r.plans[0].flight.total, 880); // ranking uses fare + estimate
  assert.equal(r.plans[0].total, 880 + 800);
});
