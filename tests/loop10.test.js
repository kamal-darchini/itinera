// Loop 10, AI interpretation (spec R63–R68, AC130–AC140; decisions #57/#58):
// the trip's own limits from `prefs`, bounded, applied once per run, shown
// with their reason. Readings come in through checkPrefs here; the Claude
// path (schema, one call, tokens, run record) is in tests/phase1/loop10.test.ts.
// The walk limit is Engineer C's R61 (tests/r4.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setBriefField } from '../src/intake/parse.js';
import { checkPrefs, effectiveConfig, prefChips, prefMenu, prefLines, MIN_CONNECTION_NOTE, reasonText } from '../src/curation/prefs.js';
import { howWePicked, relaxationRows } from '../src/curation/present.js';
import { relaxStep } from '../src/curation/engine.js';
import { normalizeFlight } from '../src/curation/normalize.js';
import { config, places, airports, NOW, makeBrief, rawFlight, rawStay, seg, nonstop, curate } from './helpers.js';

/** A brief with prefs read from a reading (null = not said), as the Claude intake does. */
const withPrefs = (raw, over = {}) => {
  const b = makeBrief(over);
  const { prefs, notes } = checkPrefs(raw, { config, places, cityKey: 'lisbon', anchorName: 'Chiado' });
  return { brief: { ...b, prefs, reader: 'claude', ...(prefs.area ? { anchor: { value: prefs.area.name, mark: 'inferred', said: prefs.area.said } } : {}) }, notes };
};
const back = () => ({ segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00')] });
const viaOrd = (id, layover, fare = 300, extra = {}) => {
  const t = (m) => { const x = 8 * 60 + m; return `2027-03-12T${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  return rawFlight(id, [{ segments: [seg('SEA', t(0), '-05:00', 'ORD', t(120), '-05:00'), seg('ORD', t(120 + layover), '-05:00', 'BOS', t(240 + layover), '-05:00')] }, back()], { fare: { adult: fare }, ...extra });
};

test('AC130: no prefs said → the effective thresholds equal good-criteria.json, so every earlier rule is unchanged', () => {
  const { brief, notes } = withPrefs({ stay_max_min: null, stay_said: null, max_stops: null, journey_ratio: null, max_layover_min: null, any_hour: false, min_review: null, area: null, checked_bag: null });
  assert.deepEqual([brief.prefs, notes], [{}, []]);
  const eff = effectiveConfig(config, brief);
  for (const k of ['flight_checks', 'stay_checks', 'toggles', 'plans', 'bag_estimates', 'freshness', 'relaxations']) assert.deepEqual(eff[k], config[k], k);
});

test('R63/R64: a value counts only with its quote; out of bounds → our usual value and a note', () => {
  const { brief, notes } = withPrefs({ max_layover_min: 900, layover_said: 'any layover', min_review: 9, review_said: '', journey_ratio: 1.25, journey_said: 'fastest route possible' });
  assert.deepEqual(Object.keys(brief.prefs), ['journey_ratio']); // the 9 has no quote → not said
  assert.deepEqual(notes, ['We used our usual connections of up to 5 h.']);
});

test('AC132: an area from the city\'s list moves distances, the walk check and R20 to it; one not in the list keeps Chiado, with a note', () => {
  const a = withPrefs({ area: 'alfama', area_said: 'near Alfama' });
  assert.deepEqual([a.brief.prefs.area.name, a.brief.anchor.value, Number.isFinite(a.brief.prefs.area.lat)], ['Alfama', 'Alfama', true]);
  assert.equal(prefChips(a.brief).find((c) => c.key === 'area').text, 'Near Alfama (you said "near Alfama")');
  const b = withPrefs({ area: 'eiffel tower', area_said: 'by the eiffel tower' });
  assert.deepEqual([b.brief.prefs.area, b.notes], [undefined, ['We measure distances to Chiado, not "eiffel tower", for now.']]);
});

test('AC135a: "long layovers are fine if it\'s cheaper" → 8 h: a 7 h layover passes F3; How we picked says so; "up to 6 h" is never offered', () => {
  const { brief } = withPrefs({ max_layover_min: 480, layover_said: 'long layovers are fine if cheaper' });
  const r = curate(brief, [viaOrd('L7', 420)], [rawStay('s')]);
  assert.equal(r.plans.length, 1);
  assert.ok(howWePicked(r, brief).summary.includes('Connections up to 8 h (you said "long layovers are fine if cheaper")'));
  // Even with no plan (nonstop only on), the R8 rows never include the tighter 6 h.
  const hard = { ...brief, toggles: { ...brief.toggles, nonstop_only: { on: true, mark: 'read' } } };
  const r2 = curate(hard, [viaOrd('L7', 420)], [rawStay('s')]);
  assert.ok(!relaxationRows(r2.relaxations).some((x) => /6 h/.test(x.try)));
});

test('AC135b: "short connections please" → 3 h: a 4 h layover fails F3, counted as "over 3 h"', () => {
  const { brief } = withPrefs({ max_layover_min: 180, layover_said: 'short connections please' });
  const r = curate(brief, [viaOrd('L4', 240), viaOrd('OK', 90, 320)], [rawStay('s')]);
  assert.deepEqual(r.flights.find((f) => f.id === 'L4').failures, ['F3']);
  assert.ok(r.dropped.some((d) => d.label === 'Flights: risky connection: 1 over 3 h'), JSON.stringify(r.dropped));
});

test('AC135c–e: 2 stops OK → a 2-stop flight passes F1; "fastest possible" → 1.25×: a 1.4× flight fails F2 and "2× the fastest" is still offered; any hour → 05:30 passes F4', () => {
  const twoStops = rawFlight('X2', [{ segments: [
    seg('SEA', '2027-03-12T07:00', '-08:00', 'DEN', '2027-03-12T10:30', '-07:00'),
    seg('DEN', '2027-03-12T11:45', '-07:00', 'ORD', '2027-03-12T15:15', '-06:00'),
    seg('ORD', '2027-03-12T16:30', '-06:00', 'BOS', '2027-03-12T19:45', '-05:00')] }, back()]);
  assert.deepEqual(curate(withPrefs({ max_stops: 2, stops_said: '2 stops is fine' }).brief, [twoStops], [rawStay('s')]).flights[0].failures, []);

  const fast = nonstop('FAST', '2027-03-12T10:00', '2027-03-12T18:00'); // 5 h
  const slower = nonstop('S14', '2027-03-12T10:00', '2027-03-12T20:00', { fare: { adult: 200 } }); // 7 h = 1.4×
  const jb = withPrefs({ journey_ratio: 1.25, journey_said: 'fastest route possible' }).brief;
  const r = curate(jb, [fast, slower], [rawStay('s')]);
  assert.ok(r.flights.find((f) => f.id === 'S14').failures.includes('F2'));
  // "Allow journeys up to 2× the fastest" loosens 1.25, so it stays on offer; "up to 6 h" doesn't loosen 8 h.
  const eff = effectiveConfig(config, jb);
  assert.ok(relaxStep(config.relaxations.find((x) => x.id === 'f2_200'), jb, eff, new Set()));
  const long = withPrefs({ max_layover_min: 480, layover_said: 'long layovers ok' }).brief;
  assert.equal(relaxStep(config.relaxations.find((x) => x.id === 'f3_360'), long, effectiveConfig(config, long), new Set()), null);
  const early = nonstop('E', '2027-03-12T05:30', '2027-03-12T13:30');
  assert.ok(curate(makeBrief(), [early], [rawStay('s')]).flights[0].failures.includes('F4'));
  assert.deepEqual(curate(withPrefs({ any_hour: true, times_said: 'red-eyes and early flights are fine' }).brief, [early], [rawStay('s')]).flights[0].failures, []);
});

test('AC136: "great reviews only" → 9.0: an 8.6 stay fails S2, few reviews only rank (STAY-1); carry-on only on 10 nights → no checked bag; skis on 4 nights → a checked bag', () => {
  const { brief } = withPrefs({ min_review: 9, review_said: 'great reviews only' });
  const r = curate(brief, [nonstop('f')], [rawStay('a', { review: { score: 8.6, scale: 10, count: 500 } }), rawStay('b', { review: { score: 9.4, scale: 10, count: 30 } })]);
  assert.deepEqual(r.stays.map((s) => [s.failures, s.rating_tier]), [[['S2'], 3], [[], 2]]);
  const none = curate(brief, [nonstop('f')], [rawStay('c', { review: { score: 0, scale: 10, count: 12 } })]);
  assert.deepEqual(none.stays[0].failures, ['S2'], 'no score is not the rating they asked for');
  const ten = makeBrief({ dates: { start: '2027-03-06', end: '2027-03-16', nights: 10, mark: 'read' } });
  const carry = { ...ten, prefs: { checked_bag: { value: 'no', said: 'carry-on only', source: 'claude' } } };
  assert.equal(normalizeFlight(nonstop('f'), carry, config, airports).bags.checked_included, false);
  assert.equal(normalizeFlight(nonstop('f'), ten, config, airports).bags.checked_included, true);
  const skis = { ...makeBrief(), prefs: { checked_bag: { value: 'yes', said: "we're bringing skis", source: 'claude' } } };
  assert.equal(normalizeFlight(nonstop('f'), skis, config, airports).bags.checked_included, true);
});

test('AC137: the F3 minimum is a safety floor; prefs at their extremes never change prices, bag estimates, labels, freshness or caps', () => {
  assert.equal(MIN_CONNECTION_NOTE, 'We keep at least 60 min for connections (90 min if you change terminals or go through immigration).');
  const extreme = withPrefs({ stay_max_min: 60, stay_said: 'x', max_stops: 2, stops_said: 'x', journey_ratio: 2.5, journey_said: 'x', max_layover_min: 600, layover_said: 'x', any_hour: true, times_said: 'x', min_review: 6, review_said: 'x' }).brief;
  const eff = effectiveConfig(config, extreme);
  assert.deepEqual([eff.flight_checks.F3_min_layover_domestic_min, eff.flight_checks.F3_min_layover_international_or_terminal_change_min], [60, 90]);
  for (const k of ['bag_estimates', 'freshness', 'plans', 'journey']) assert.deepEqual(eff[k], config[k], k);
  const flights = [nonstop('f'), viaOrd('v', 90)];
  const a = curate(makeBrief(), flights, [rawStay('s')]);
  const b = curate(extreme, flights, [rawStay('s')]);
  const price = (r) => r.flights.map((f) => [f.id, f.total, f.bags.total, f.price_type]).concat(r.stays.map((s) => [s.id, s.total, s.price_type]));
  assert.deepEqual(price(b), price(a));
});

test('AC139 (view model): the walk/area/limit chips are outlined with the quote; a pick in the menu is solid "(you set it)"; "Our usual" clears it', () => {
  const { brief } = withPrefs({ max_layover_min: 480, layover_said: 'long layovers are fine' });
  const chip = prefChips(brief).find((c) => c.key === 'max_layover_min');
  assert.deepEqual([chip.text, chip.mark], ['Connections up to 8 h (you said "long layovers are fine")', 'inferred']);
  const menu = prefMenu('max_layover_min', brief, config);
  assert.deepEqual(menu.map((m) => m.label || m.value), [180, 480, 'Our usual (300)']);
  const set = setBriefField(brief, 'pref:max_layover_min', 180, places);
  const c2 = prefChips(set).find((c) => c.key === 'max_layover_min');
  assert.deepEqual([c2.text, c2.mark], ['Connections up to 3 h (you set it)', 'set']);
  assert.equal(setBriefField(set, 'pref:max_layover_min', null, places).prefs.max_layover_min, undefined);
  assert.equal(reasonText({ source: 'keywords' }), '(read by keywords)');
  assert.deepEqual(prefLines(brief, effectiveConfig(config, brief)), ['Connections up to 8 h (you said "long layovers are fine")']);
});

test('AC132 (distances): with Alfama named, sample stays are measured to Alfama\'s coordinates, not Chiado\'s', async () => {
  const { searchSample } = await import('../src/search/sample-adapter.js');
  const { offers } = await import('./helpers.js');
  const base = { ...makeBrief(), dates: { start: '2027-10-04', end: '2027-10-11', nights: 7, mark: 'read' } };
  const alfama = withPrefs({ area: 'alfama', area_said: 'near Alfama' }, { dates: base.dates }).brief;
  const chiadoMin = searchSample(base, offers, airports, NOW).stays.find((s) => s.id === 'lis-casa-graca').to_anchor;
  const alfamaMin = searchSample(alfama, offers, airports, NOW).stays.find((s) => s.id === 'lis-casa-graca').to_anchor;
  assert.notDeepEqual(alfamaMin, chiadoMin);
  assert.ok(alfamaMin.walk_min < 15, JSON.stringify(alfamaMin)); // Graça sits next to Alfama
});
