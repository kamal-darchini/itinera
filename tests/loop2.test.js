// Loop 2 (spec R20 Loop 2 wording, §2.2 R22–R24, AC44d, AC47–AC54): soft
// wishes that fall back, no silent R8 dead end, flight-threshold and
// two-change relaxations, and the R20 cap phrase only when a cap blocked a plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField, saidSoftly } from '../src/intake/parse.js';
import { pickPlans } from '../src/curation/pick.js';
import { isSoft } from '../src/curation/checks.js';
import { configWithRelaxations } from '../src/curation/engine.js';
import { comparisonTable, fewerLine, noteText, howWePicked, relaxationRows, relaxedNote, deadEndLine, searchNote, uncheckedNotes } from '../src/curation/present.js';
import { config, places, airports, NOW, TODAY, makeBrief, rawFlight, rawStay, seg, nonstop, curate, readJson } from './helpers.js';

const BASE = 'Lisbon from Seattle, Mar 12–16, 2 adults, ';
const read = (wish) => parseTrip(BASE + wish, places, TODAY);
const soft = (over = {}) => ({ on: true, mark: 'read', strength: 'soft', ...over });

// ---- Offers -------------------------------------------------------------------

const back = () => ({ segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] });
/** SEA → ORD → BOS with a given connection, then a nonstop home. Passes every default check unless told otherwise. */
function oneStop(id, { dep = '2027-03-12T08:00', arrOrd = '2027-03-12T14:00', depOrd = '2027-03-12T15:15', arr = '2027-03-12T18:30', fare = 450 } = {}) {
  return rawFlight(id, [{ segments: [seg('SEA', dep, '-08:00', 'ORD', arrOrd, '-06:00'), seg('ORD', depOrd, '-06:00', 'BOS', arr, '-05:00')] }, back()], { fare: { adult: fare } });
}
const overnightOneStop = (id, fare = 430) => oneStop(id, { dep: '2027-03-12T20:00', arrOrd: '2027-03-13T02:00', depOrd: '2027-03-13T06:30', arr: '2027-03-13T09:45', fare });

/** The T3 recording (rev 00014) back into raw offers: the engine normalizes them again. */
const T3 = readJson('tests/recorded/live-t3-bos-kix.json');
const T3_RESULT = T3.events.at(-1).result;
const val = (v) => (v === 'missing' ? null : v);
function rawFromFlight(f) {
  return {
    id: f.id, kind: 'flight', source: f.source, price_type: f.price_type, retrieved_at: f.retrieved_at, expires_at: val(f.expires_at),
    currency: f.currency, item_url: val(f.item_url), search_url: val(f.search_url), carrier_type: f.carrier_type, ticketing: f.ticketing,
    fare: { adult: f.fare_per_traveler.adult, child: f.fare_per_traveler.child }, bags: {},
    directions: f.directions.map((d) => ({ segments: d.segments.map((s) => ({ ...s, dep_terminal: val(s.dep_terminal), arr_terminal: val(s.arr_terminal) })) })),
  };
}
function rawFromStay(s) {
  return {
    id: s.id, kind: 'stay', source: s.source, price_type: s.price_type, retrieved_at: s.retrieved_at, expires_at: val(s.expires_at), currency: s.currency,
    item_url: val(s.item_url), search_url: val(s.search_url), unlinked_test_mode: s.unlinked_test_mode,
    name: s.name, type: s.type, stars: val(s.stars), area: s.area, lat: s.lat, lng: s.lng,
    to_anchor: { walk_min: val(s.walk_min), transit_min: val(s.transit_min) }, terrain_note: val(s.terrain_note), airport_transfer_min: null,
    review: { score: s.review.score, scale: s.review.scale, count: s.review.count },
    room: { ...s.room, beds: val(s.room.beds), bathroom: s.room.bathroom },
    price: { nightly: s.nightly, taxes_total: val(s.taxes_total) ?? 0, fees_per_stay: val(s.fees_total) ?? undefined },
    cancellation: { free: s.cancellation.free, deadline: val(s.cancellation.deadline) },
    amenities: s.amenities, check_in: val(s.check_in), check_out: val(s.check_out),
  };
}
const T3_TEXT = 'Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old, nonstop if possible';
const t3Brief = () => parseTrip(T3_TEXT, places, TODAY);
const t3Flight = () => rawFromFlight(T3_RESULT.flights[0]);
const t3Stays = () => T3_RESULT.stays.map(rawFromStay);

// ---- AC44d: R20 cap phrase only when a cap blocked a plan ------------------------------

const F = (id, total, hours) => ({ id, total, journey_total_min: hours * 60 });
const L = (id, total, min, stars, score) => ({ id, total, minutes_to_anchor: min, stars, review: { score10: score } });

test('AC44d: the place is named; "within your budget" / "for under $X" only when the cap blocked a plan; never "for up to 30% more"', () => {
  const line = (stays, budget) => {
    const b = makeBrief(budget ? { budget: { amount: budget, mark: 'read' } } : {});
    return fewerLine(pickPlans([F('F1', 1900, 12)], stays, b, config), config, b);
  };
  // (a) T1-shaped: closest good stay 4 min, Lowest price stay 9 min: nothing is 10 min closer at any price.
  const a = line([L('L1', 727, 9, 4, 8.1), L('L5', 1219, 9, 5, 9.8), L('L6', 800, 4, 4, 8.0)], 4000);
  assert.equal(a, 'Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer to Chiado.');
  // (b) no budget: a stay 12 min closer exists, but its plan costs more than 1.3 × $2,627.
  const b = line([L('L1', 727, 15, 4, 8.1), L('L7', 1600, 3, 4, 8.0)]);
  assert.match(b, /no stay is 10 min closer to Chiado for under \$3,415[,.]/);
  // (c) a budget that blocks that stay, tighter than 1.3×.
  const c = line([L('L1', 727, 15, 4, 8.1), L('L7', 1600, 3, 4, 8.0)], 3000);
  assert.match(c, /no stay is 10 min closer to Chiado within your budget/);
  for (const x of [a, b, c]) assert.doesNotMatch(x, /30% more/);
});

// ---- AC47: soft wording read into the brief ---------------------------------------------

test('AC47 (keywords): "if possible", "ideally", "would be nice" → read + soft; "only" → hard; "prefer a window seat" → an R17 note', () => {
  assert.deepEqual(read('nonstop if possible').toggles.nonstop_only, soft());
  const cls = read('ideally a 4-star hotel').toggles.hotel_class;
  assert.deepEqual([cls.on, cls.mark, cls.min_stars, cls.strength], [true, 'read', 4, 'soft']);
  assert.deepEqual(read('would be nice to have free cancellation').toggles.free_cancellation_only, soft());
  const hard = read('nonstop only').toggles.nonstop_only;
  assert.deepEqual([hard, isSoft(hard)], [{ on: true, mark: 'read' }, false]);
  const seat = read('we prefer a window seat');
  assert.ok(Object.values(seat.toggles).every((t) => !t.on));
  assert.deepEqual(uncheckedNotes(seat), ['We can\'t check "window seat" yet, so the plans don\'t take it into account.']);
  // Soft wording counts only in the same phrase as the wish.
  assert.equal(saidSoftly('nonstop only. a quiet room if possible', /\bnon-?stops?\b/), false);
  // Guessed toggles are soft too (existing rule); a hard pick in the chip menu wins.
  assert.equal(isSoft({ on: true, mark: 'inferred' }), true);
  assert.equal(isSoft({ on: true, mark: 'set', strength: 'hard' }), false);
});

// ---- AC48–AC50: set aside when nothing passes -------------------------------------------

test('AC48a: no nonstop; a 1-stop $900 passes the rest; Nonstop soft → plans with it, the note, and How we picked says so', () => {
  const b = makeBrief({ toggles: { nonstop_only: soft() } });
  const r = curate(b, [oneStop('F1')], [rawStay('s')]);
  assert.equal(r.plans[0].flight.id, 'F1');
  assert.equal(r.plans[0].flight.total, 900);
  assert.deepEqual(r.set_aside, ['nonstop_only']);
  assert.equal(noteText(r.notes[0], b), 'No nonstop flights on this route for your dates; showing flights with 1 stop.');
  assert.match(howWePicked(r, b).rules, /Nonstop if possible was relaxed/);
  assert.equal(searchNote(r, 'flight'), 'No nonstop flights; looking at 1 stop.');
});

test('AC48b/c: Nonstop hard, or soft then "Nonstop only" picked in the chip menu → no plans; R8 offers "Allow 1 stop" with count and price', () => {
  const hard = makeBrief({ toggles: { nonstop_only: { on: true, mark: 'read' } } });
  const picked = setBriefField(makeBrief({ toggles: { nonstop_only: soft() } }), 'toggle:nonstop_only', { on: true, strength: 'hard' }, places);
  assert.equal(isSoft(picked.toggles.nonstop_only), false);
  for (const b of [hard, picked]) {
    const r = curate(b, [oneStop('F1')], [rawStay('s')]);
    assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
    assert.deepEqual(r.set_aside, []);
    assert.deepEqual(relaxationRows(r.relaxations).map((x) => [x.try, x.plans, x.from]), [['Allow 1 stop', '1', '$1,300']]);
  }
});

test('AC49: Nonstop soft, one nonstop passes and a cheaper 1-stop passes too → only the nonstop is used; no note', () => {
  const b = makeBrief({ toggles: { nonstop_only: soft() } });
  const r = curate(b, [nonstop('N', undefined, undefined, { fare: { adult: 500 } }), oneStop('C', { fare: 300 })], [rawStay('s')]);
  assert.ok(r.plans.every((p) => p.flight.id === 'N'));
  assert.deepEqual([r.set_aside, r.notes.filter((n) => n.code === 'soft_aside')], [[], []]);
});

test('AC50a: "nonstop if possible, ideally no overnight flights" → only Nonstop is set aside; plans use the daytime 1-stop; one note', () => {
  const b = read('nonstop if possible, ideally no overnight flights');
  assert.deepEqual([b.toggles.nonstop_only.strength, b.toggles.no_overnight.strength], ['soft', 'soft']);
  const brief = makeBrief({ toggles: { nonstop_only: b.toggles.nonstop_only, no_overnight: b.toggles.no_overnight } });
  const r = curate(brief, [oneStop('day'), overnightOneStop('night')], [rawStay('s')]);
  assert.deepEqual(r.set_aside, ['nonstop_only']);
  assert.ok(r.plans.length >= 1 && r.plans.every((p) => p.flight.id === 'day'));
  assert.equal(r.notes.filter((n) => ['soft_aside', 'overnight_fallback'].includes(n.code)).length, 1);
});

test('AC50b: "ideally free cancellation", every good stay non-refundable → plans with them and the note', () => {
  const b = makeBrief({ toggles: { free_cancellation_only: soft() } });
  const nr = { cancellation: { free: false } };
  const r = curate(b, [nonstop('f')], [rawStay('a', nr), rawStay('b', { ...nr, price: { nightly: 120, taxes_total: 0, fees_per_night: 0 } })]);
  assert.ok(r.plans.length >= 1 && r.plans.every((p) => !p.stay.cancellation.free));
  assert.equal(noteText(r.notes[0], b), 'No free-cancellation stays for your dates; showing non-refundable stays too.');
});

// ---- AC51–AC53: R23 blocker and dead end, R24 relaxations ---------------------------------

test('AC51: T3-shaped (1 flight: 1 stop, 325 min return connection, leaves 02:15), Nonstop soft → set aside; the blocker is F3, not Nonstop; F3 and F4 counted', () => {
  const b = t3Brief();
  assert.deepEqual([b.toggles.nonstop_only.strength, b.travelers.children], ['soft', [9]]);
  const r = curate(b, [t3Flight()], t3Stays().slice(0, 5));
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.deepEqual(r.set_aside, ['nonstop_only']);
  assert.equal(noteText(r.notes[0], b), 'No nonstop flights on this route for your dates; showing flights with 1 stop.');
  assert.ok(['F3', 'F4'].includes(r.blocking.check), r.blocking.check);
  assert.deepEqual(r.flights[0].failures, ['F3', 'F4']);
  assert.deepEqual(r.dropped.filter((d) => d.kind === 'flight').map((d) => d.check), ['F3']); // first failure; the dead-end count lists both
});

test('AC52: one flight with 2 stops → no relaxation table; the plain R23 line; no extra search', () => {
  const twoStops = rawFlight('X', [{ segments: [
    seg('SEA', '2027-03-12T07:00', '-08:00', 'DEN', '2027-03-12T10:30', '-07:00'),
    seg('DEN', '2027-03-12T11:45', '-07:00', 'ORD', '2027-03-12T15:15', '-06:00'),
    seg('ORD', '2027-03-12T16:30', '-06:00', 'BOS', '2027-03-12T19:45', '-05:00')] }, back()]);
  const r = curate(makeBrief(), [twoStops], [rawStay('s')]);
  assert.deepEqual([r.plans.length, r.relaxations.length, r.only_found], [1, 0, true]); // NOPLAN-1: the only flight, shown
  assert.equal(deadEndLine(r), "Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again."); // Polish 1 (P1-3)
});

test('AC53a: T3-shaped → no single relaxation works; one pair row; applying it shows the plan, the facts in Good to know and the applied note', () => {
  const b = t3Brief();
  const stays = t3Stays().slice(0, 1); // one stay, so the pair gives exactly 1 plan as in the AC
  const r = curate(b, [t3Flight()], stays);
  const rows = relaxationRows(r.relaxations);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].try, rows[0].plans], ['Allow connections up to 6 h and flights at any hour', '1']);
  assert.deepEqual(r.relaxations[0].ids, ['f3_360', 'f4_off']);
  // Apply it the way the server does: relaxation ids → config (the soft Nonstop stays aside).
  const relaxed = configWithRelaxations(config, r.relaxations[0].ids);
  const after = curate(b, [t3Flight()], stays, { config: relaxed });
  assert.equal(after.plans.length, 1);
  assert.equal(`$${after.plans[0].total.toLocaleString('en-US', { maximumFractionDigits: 0 })}`, rows[0].from);
  const ctx = { brief: b, config: relaxed, baseConfig: config, airports, now: NOW, sample: false };
  const know = comparisonTable(after.plans, ctx).rows.find((x) => x.id === 'warnings').cells[0].main;
  assert.match(know, /5 h 25 min connection in Seoul/);
  assert.match(know, /Leaves Osaka at 02:15/);
  assert.equal(relaxedNote(r.relaxations[0].ids, b), 'Showing plans with connections up to 6 h and flights at any hour');
});

test('AC53b: a flight that fails only F3 (330 min) → "Allow connections up to 6 h" alone, no pair rows', () => {
  const f = oneStop('L', { arrOrd: '2027-03-12T12:00', depOrd: '2027-03-12T17:30', arr: '2027-03-12T20:45' }); // 330 min in Chicago
  const r = curate(makeBrief(), [f], [rawStay('s')]);
  assert.deepEqual(r.flights[0].failures, ['F3']);
  assert.deepEqual(r.relaxations.map((x) => [x.label, x.ids]), [['Allow connections up to 6 h', undefined]]);
});

test('Defaults unchanged: a 5 h 30 m connection still fails F3 and a 05:30 departure still fails F4 (R24)', () => {
  assert.equal(config.flight_checks.F3_max_layover_min, 300);
  assert.equal(config.flight_checks.F4_earliest_departure, '06:00');
});

// ---- AC54: T3 replay ----------------------------------------------------------------------

test('AC54: T3 replay (rev 00014 Ignav flight + 59 LiteAPI stays), Nonstop soft → R8 first row applied → ≥ 1 plan passing every check still on, with the notes and warnings', () => {
  assert.equal(T3_RESULT.stays.length, 59);
  const b = t3Brief();
  const before = curate(b, [t3Flight()], t3Stays());
  assert.ok(before.closest && before.only_found && before.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.ok(before.relaxations.length >= 1);
  const first = before.relaxations[0];
  const cfg = configWithRelaxations(config, first.ids || [first.id]);
  const r = curate(b, [t3Flight()], t3Stays(), { config: cfg });
  assert.ok(r.plans.length >= 1);
  for (const p of r.plans) assert.deepEqual([p.flight.failures, p.stay.failures], [[], []]);
  assert.equal(noteText(r.notes[0], b), 'No nonstop flights on this route for your dates; showing flights with 1 stop.');
  const know = comparisonTable(r.plans, { brief: b, config: cfg, baseConfig: config, airports, now: NOW, sample: false }).rows.find((x) => x.id === 'warnings');
  assert.ok(know.cells.every((c) => /5 h 25 min connection in Seoul/.test(c.main) && /Leaves Osaka at 02:15/.test(c.main)));
});
