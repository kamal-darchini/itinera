// Loop 7c (spec R45, AC92; backlog L7-2): "Allow journeys up to 2× the
// fastest" as a one-tap row, alone and in R24 pairs, on T3-shaped data.
// The live T3 after the child fix (rev 00018) had 24 itineraries: 15 failed F2
// and 9 failed F3. Only one flight was recorded (rev 00014), so the 24 are
// rebuilt here in the recorded shape (BOS → ICN → KIX on Korean Air) and
// priced against the recorded T3 stays. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip } from '../src/intake/parse.js';
import { configWithRelaxations } from '../src/curation/engine.js';
import { comparisonTable, relaxationRows, relaxedNote } from '../src/curation/present.js';
import { config, places, airports, NOW, TODAY, rawFlight, curate, readJson } from './helpers.js';

const T3_TEXT = 'Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old, nonstop if possible';
const t3Brief = () => parseTrip(T3_TEXT, places, TODAY);

// ---- The recorded T3 stays, back into raw offers (as in loop2.test.js) ------------

const T3_RESULT = readJson('tests/recorded/live-t3-bos-kix.json').events.at(-1).result;
const val = (v) => (v === 'missing' ? null : v);
const t3Stays = () => T3_RESULT.stays.map((s) => ({
  id: s.id, kind: 'stay', source: s.source, price_type: s.price_type, retrieved_at: s.retrieved_at, expires_at: val(s.expires_at), currency: s.currency,
  item_url: val(s.item_url), search_url: val(s.search_url), unlinked_test_mode: s.unlinked_test_mode,
  name: s.name, type: s.type, stars: val(s.stars), area: s.area, lat: s.lat, lng: s.lng,
  to_anchor: { walk_min: val(s.walk_min), transit_min: val(s.transit_min) }, terrain_note: val(s.terrain_note), airport_transfer_min: null,
  review: { score: s.review.score, scale: s.review.scale, count: s.review.count },
  room: { ...s.room, beds: val(s.room.beds), bathroom: s.room.bathroom },
  price: { nightly: s.nightly, taxes_total: val(s.taxes_total) ?? 0, fees_per_stay: val(s.fees_total) ?? undefined },
  cancellation: { free: s.cancellation.free, deadline: val(s.cancellation.deadline) },
  amenities: s.amenities, check_in: val(s.check_in), check_out: val(s.check_out),
}));

// ---- T3-shaped flights ----------------------------------------------------------------

/** Local "YYYY-MM-DDTHH:MM" for a UTC time in ms and a fixed offset in hours. */
const local = (ms, offH) => new Date(ms + offH * 3600000).toISOString().slice(0, 16);
const tz = (offH) => `${offH < 0 ? '-' : '+'}${String(Math.abs(offH)).padStart(2, '0')}:00`;
const H = 60;
/** One direction via ICN: total journey `j` minutes with a `lay`-minute connection; the short hop takes 2 h. */
function via(from, fromOff, to, toOff, depUtc, j, lay, shortFirst) {
  const legs = shortFirst ? [2 * H, j - 2 * H - lay] : [j - 2 * H - lay, 2 * H];
  const t1 = depUtc + legs[0] * 60000;
  const t2 = t1 + lay * 60000;
  const t3 = t2 + legs[1] * 60000;
  const seg = (a, aOff, ta, b, bOff, tb, no) => ({ carrier: 'KE', airline: 'Korean Air', flight_no: `KE ${no}`, from: a, to: b, dep: local(ta, aOff), dep_tz: tz(aOff), arr: local(tb, bOff), arr_tz: tz(bOff) });
  return { segments: [seg(from, fromOff, depUtc, 'ICN', 9, t1, shortFirst ? 738 : 92), seg('ICN', 9, t2, to, toOff, t3, shortFirst ? 91 : 721)] };
}
// Out: leaves Boston 06:30 on Apr 10 (UTC-4). Back: leaves Osaka 07:00 on Apr 20 (UTC+9).
// Every journey below lands between 06:00 and 24:00 local, so F4 always passes.
const OUT_DEP = Date.parse('2027-04-10T10:30:00Z');
const BACK_DEP = Date.parse('2027-04-19T22:00:00Z');
function t3Flight(id, { out, back, lay = 180, fare }) {
  return rawFlight(id, [via('BOS', -4, 'KIX', 9, OUT_DEP, out, lay, false), via('KIX', 9, 'BOS', -4, BACK_DEP, back, lay, true)],
    { source: 'Ignav', price_type: 'live_quote', fare: { adult: fare, child: fare } });
}

/**
 * 24 itineraries as in the live T3: 9 fail F3 (a 45 min connection, too short
 * for an international change), including the fastest (14 h each way); 15 fail
 * only F2 at 1.5× (21 h): 14 take 22–26 h, and one comes back in 28 h 40 m,
 * over 2× (28 h). `pairShape`: the 15 also have a 5 h 30 min connection, so
 * they fail F2 and F3 together.
 */
function t3Flights({ pairShape = false } = {}) {
  const out = [];
  out.push(t3Flight('fast', { out: 14 * H, back: 14 * H, lay: 45, fare: 1500 }));
  for (let i = 0; i < 8; i++) out.push(t3Flight(`short-${i}`, { out: 16 * H + i * 10, back: 16 * H, lay: 45, fare: 1400 + i * 10 }));
  const lay = pairShape ? 330 : 180;
  for (let i = 0; i < 14; i++) out.push(t3Flight(`long-${i}`, { out: 22 * H + i * 17, back: 22 * H + (i % 3) * 60, lay, fare: 1200 + i * 15 }));
  out.push(t3Flight('too-long', { out: 22 * H, back: 28 * H + 40, lay, fare: 900 })); // the cheapest: must never be used
  return out;
}

test('L7-2 fixture is T3-shaped: 24 itineraries, 0 pass, 15 fail F2 and 9 F3 (first failing check)', () => {
  const r = curate(t3Brief(), t3Flights(), t3Stays());
  assert.equal(r.flights.length, 24);
  assert.equal(r.counts.flights.passed, 0);
  const first = (id) => r.flights.filter((f) => f.failures[0] === id).length;
  assert.deepEqual([first('F2'), first('F3')], [15, 9]);
  assert.ok(r.flights.every((f) => !f.failures.includes('F4') && !f.failures.includes('F1')));
  assert.equal(r.blocking.check, 'F2');
  assert.equal(config.flight_checks.F2_max_journey_ratio, 1.5); // the default is unchanged (R45, §9 Q14)
});

test('AC92: T3-like data → one working row "Allow journeys up to 2× the fastest"; applied, plans never use the over-2× flight', () => {
  const b = t3Brief();
  const r = curate(b, t3Flights(), t3Stays());
  // Decision #65 (rev 00044): the closest plans show, never the over-2× flight; the "Try this" row stays.
  assert.equal(r.closest, true);
  assert.equal(r.plans.length, 3);
  assert.ok(r.plans.every((p) => p.flight.id.startsWith('long-') && p.caveats.length > 0));
  const rows = relaxationRows(r.relaxations);
  assert.deepEqual(rows.map((x) => x.try), ['Allow journeys up to 2× the fastest']);
  assert.equal(r.relaxations[0].id, 'f2_200');
  assert.deepEqual(r.relaxations[0].apply, { set: { 'flight_checks.F2_max_journey_ratio': 2 } });

  // One tap: the server applies the relaxation id to the config (route.ts → configWithRelaxations).
  const relaxed = configWithRelaxations(config, ['f2_200']);
  assert.equal(relaxed.flight_checks.F2_max_journey_ratio, 2);
  assert.equal(config.flight_checks.F2_max_journey_ratio, 1.5);
  const after = curate(b, t3Flights(), t3Stays(), { config: relaxed });
  assert.ok(after.plans.length >= 1);
  assert.equal(String(after.plans.length), rows[0].plans);
  assert.equal(`$${after.plans[0].total.toLocaleString('en-US', { maximumFractionDigits: 0 })}`, rows[0].from);
  assert.ok(after.plans.every((p) => p.flight.id.startsWith('long-')), 'only the 22–26 h flights');
  assert.ok(after.flights.find((f) => f.id === 'too-long').failures.includes('F2'), '28 h 40 m is over 2× (28 h)');

  // Good to know names the journey and the usual limit, measured against the default rules.
  const ctx = { brief: b, config: relaxed, baseConfig: config, airports, now: NOW, sample: false };
  const know = comparisonTable(after.plans, ctx).rows.find((x) => x.id === 'warnings').cells;
  const p0 = after.plans[0].flight.directions[0];
  const hm = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`;
  assert.match(know[0].main, new RegExp(`Journey ${hm(p0.journey_min)}, longer than our usual limit \\(1\\.5 × the fastest, 21 h 00 m\\)`));
  assert.equal(relaxedNote(['f2_200'], b), 'Showing plans with journeys up to 2× the fastest');

  // A plan on the default rules never carries that line.
  const plain = curate(b, [t3Flight('ok', { out: 14 * H, back: 14 * H, fare: 1000 })], t3Stays());
  const plainKnow = comparisonTable(plain.plans, { ...ctx, config }).rows.find((x) => x.id === 'warnings').cells[0].main;
  assert.doesNotMatch(plainKnow, /longer than our usual limit/);
});

test('AC92 pair: F2 and F3 both failing on every slow flight → one pair row "Allow journeys up to 2× the fastest and connections up to 6 h"', () => {
  const b = t3Brief();
  const r = curate(b, t3Flights({ pairShape: true }), t3Stays());
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  const rows = relaxationRows(r.relaxations);
  assert.deepEqual(rows.map((x) => x.try), ['Allow journeys up to 2× the fastest and connections up to 6 h']);
  assert.deepEqual(r.relaxations[0].ids, ['f2_200', 'f3_360']);
  const relaxed = configWithRelaxations(config, r.relaxations[0].ids);
  const after = curate(b, t3Flights({ pairShape: true }), t3Stays(), { config: relaxed });
  assert.equal(String(after.plans.length), rows[0].plans);
  assert.ok(after.plans.every((p) => p.flight.id.startsWith('long-')));
  const know = comparisonTable(after.plans, { brief: b, config: relaxed, baseConfig: config, airports, now: NOW, sample: false }).rows.find((x) => x.id === 'warnings').cells[0].main;
  assert.match(know, /5 h 30 min connection in Seoul/);
  assert.match(know, /longer than our usual limit/);
  assert.equal(relaxedNote(r.relaxations[0].ids, b), 'Showing plans with journeys up to 2× the fastest and connections up to 6 h');
});
