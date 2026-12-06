// Loop 1 (spec §2.1 R16–R21, AC35–AC46): More comfort plan, hotel class,
// nothing silently dropped, one "why fewer than 3" line. Plus the Designer's
// loop-1 flow rules that are plain logic (skip "Check your trip").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrip, setBriefField, tripNeedsCheck, findHotelClass } from '../src/intake/parse.js';
import { pickPlans } from '../src/curation/pick.js';
import { swapOptions } from '../src/curation/pick.js';
import {
  comparisonTable, flightTable, stayTable, bookRows, whyText, fewerLine, countsLine, uncheckedNotes, noteText, howWePicked,
  relaxationRows, relaxedNote, classText,
} from '../src/curation/present.js';
import { bannedWords } from '../src/curation/labels.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { runCuration } from '../src/curation/engine.js';
import {
  config, places, airports, offers, NOW, TODAY, makeBrief, rawStay, nonstop, curate, runSample,
  LISBON_TEXT, LISBON_DATES, MEXICO_TEXT, MEXICO_DATES,
} from './helpers.js';

const T1 = 'From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hatel should be luxury and very walkable.';
const T1_BASE = 'From Seattle, a week in Lisbon in late february with my wife. Around $4k all in.';
const T2 = 'Seattle to Lisbon, Feb 24 to Feb 27 2027, 1 adult, premium economy flight';

// Stubs for the picker, like AC15–AC17: only the fields the rules read.
const F = (id, total, hours) => ({ id, total, journey_total_min: hours * 60 });
const L = (id, total, min, stars, score) => ({ id, total, minutes_to_anchor: min, stars: stars ?? 'missing', review: { score10: score } });
const summary = (plans) => plans.map((p) => `${p.label}: ${p.flight.id}+${p.stay.id} $${p.total}`);
const hotelClass = (over) => ({ toggles: { hotel_class: { on: false, mark: 'default', min_stars: 4, budget: false, ...over } } });
const brief = (over = {}) => makeBrief({ ...over, toggles: { ...(over.toggles || {}) } });

// ---- AC35–AC36: intake (keyword parser; the Claude mapping is in tests/phase1/loop1.test.ts) ----

test('AC35a: T1 → Hotel class 4★ or more inferred; walkable read; 2 adults, $4,000; nothing about the hotel is lost', () => {
  const b = parseTrip(T1, places, TODAY);
  // Loop 2 (D-1): `said` keeps the traveler's word for the chip.
  assert.deepEqual(b.toggles.hotel_class, { on: true, mark: 'inferred', min_stars: 4, budget: false, said: 'luxury' });
  assert.deepEqual(b.toggles.walkable, { on: true, mark: 'read' });
  assert.deepEqual([b.travelers.adults, b.budget.amount], [2, 4000]);
  assert.deepEqual(b.wishes, []); // "luxury" and "walkable" are both captured, so no "not checked" note
});

test('AC35b/c: "a 5-star hotel" → 5★ or more, read; "a cheap hotel" → budget stay, read, no class check', () => {
  const five = parseTrip(`${T1_BASE} A 5-star hotel.`, places, TODAY).toggles.hotel_class;
  assert.deepEqual(five, { on: true, mark: 'read', min_stars: 5, budget: false, said: '5-star' });
  const cheap = parseTrip(`${T1_BASE} A cheap hotel.`, places, TODAY).toggles.hotel_class;
  assert.deepEqual(cheap, { on: false, mark: 'read', min_stars: 4, budget: true });
  // Nothing said → default, no check. A money "budget" is not a budget stay.
  assert.deepEqual(parseTrip(T1_BASE, places, TODAY).toggles.hotel_class, { on: false, mark: 'default', min_stars: 4, budget: false });
  assert.equal(findHotelClass('Lisbon, budget of $3,000'), null);
  assert.deepEqual(findHotelClass('3 star or better'), { on: true, mark: 'read', min_stars: 3, budget: false, said: '3 star' });
  assert.equal(findHotelClass('an upscale place').mark, 'inferred');
});

test('AC36: "boutique hotel, quiet room" → two notes quoting them; checks and search are the same as without them', () => {
  const text = 'Lisbon from Seattle, Mar 12–16, 2 adults, boutique hotel, quiet room';
  const b = parseTrip(text, places, TODAY);
  const plain = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual(b.wishes, ['boutique', 'quiet']);
  assert.deepEqual(uncheckedNotes(b), [
    'We can\'t check "boutique" yet, so the plans don\'t take it into account.',
    'We can\'t check "quiet" yet, so the plans don\'t take it into account.',
  ]);
  assert.deepEqual(b.toggles, plain.toggles);
  const run = (x) => {
    const found = searchSample(x, offers, airports, NOW);
    return runCuration({ brief: x, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config, airports, now: NOW });
  };
  const [with_, without] = [run(b), run(plain)];
  assert.deepEqual(with_.plans.map((p) => [p.key, p.flight.id, p.stay.id, p.total]), without.plans.map((p) => [p.key, p.flight.id, p.stay.id, p.total]));
  assert.deepEqual(with_.dropped, without.dropped);
});

test('R17: at most 3 notes, then "And N more"', () => {
  const notes = uncheckedNotes({ wishes: ['boutique', 'quiet', 'rooftop pool', 'sea view', 'spa'] });
  assert.equal(notes.length, 4);
  assert.equal(notes[3], 'And 2 more: "sea view", "spa".');
});

// ---- AC37–AC38: the class check and its fallback ------------------------------

const stayAt = (id, stars, nightly, over = {}) => rawStay(id, { stars, price: { nightly, taxes_total: 0, fees_per_night: 0 }, ...over });

test('AC37: 3★ $600, 4★ $700, class not listed $500, Hotel class 4★ set by the traveler → only the 4★ stay; the others are counted under the class check', () => {
  const b = brief(hotelClass({ on: true, mark: 'set', min_stars: 4 }));
  const r = curate(b, [nonstop('f')], [stayAt('three', 3, 150), stayAt('four', 4, 175), stayAt('none', null, 125)]);
  assert.deepEqual([...new Set(r.plans.map((p) => p.stay.id))], ['four']);
  assert.deepEqual(r.dropped.filter((d) => d.kind === 'stay').map((d) => [d.check, d.count]), [['T_hotel_class', 2]]);
  const row = howWePicked(r, b).rows.find((x) => x.check === 'Stays: hotel class not listed, or under 4★');
  assert.equal(row.dropped, 2);
});

test('AC38a: every good stay is 3★ and the 4★ class is inferred → plans from 3★ stays, the fallback note, and How we picked says it was relaxed', () => {
  const b = brief(hotelClass({ on: true, mark: 'inferred', min_stars: 4 }));
  const r = curate(b, [nonstop('f')], [stayAt('a', 3, 150), stayAt('b', 3, 160)]);
  assert.ok(r.plans.length >= 1);
  assert.ok(r.plans.every((p) => p.stay.stars === 3));
  assert.equal(r.class_fallback, true);
  assert.equal(noteText(r.notes[0], b), 'No 4★ or higher stay passed our checks near Chiado; showing all hotel classes.');
  assert.match(howWePicked(r, b).rules, /Hotel class 4★ or more was relaxed/);
});

test('AC38b: the same with the class set by the traveler → no plans; R8 offers "Allow 3★ and up" and "Any hotel class", each with plan count and price', () => {
  const b = brief(hotelClass({ on: true, mark: 'set', min_stars: 4 }));
  const r = curate(b, [nonstop('f')], [stayAt('a', 3, 150), stayAt('b', 3, 160)]);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.equal(r.class_fallback, false);
  assert.equal(r.blocking.check, 'T_hotel_class');
  const rows = relaxationRows(r.relaxations);
  const byLabel = Object.fromEntries(rows.map((x) => [x.try, [x.plans, x.from]]));
  assert.deepEqual(byLabel['Allow 3★ and up'], ['2', '$1,200']); // decision #65: the other stay is the next lowest price
  assert.deepEqual(byLabel['Any hotel class'], ['2', '$1,200']);
  const lower = r.relaxations.find((x) => x.id === 'hotel_class_lower');
  assert.deepEqual(lower.apply, { set_toggle: 'hotel_class', value: { min_stars: 3 } });
  // Applied the way the page does it: the toggle stays on, one step lower.
  const after = setBriefField(b, 'toggle:hotel_class', lower.apply.value, places);
  assert.deepEqual([after.toggles.hotel_class.on, after.toggles.hotel_class.min_stars], [true, 3]);
  assert.equal(relaxedNote(['hotel_class_lower'], after), 'Showing plans with stays of 3★ and up');
});

// ---- AC39–AC43: picking More comfort and the plan order ---------------------------

const AC39_STAYS = () => [L('L1', 700, 20, 4, 8.6), L('L2', 1600, 20, 5, 9.0), L('L3', 2300, 20, 5, 9.4), L('L4', 900, 20, 4, 9.3)];

test('AC39: budget $4,000 → Cheapest good F1+L1 $2,600; More comfort F1+L2 $3,500 (L3 would be over budget); why "+$900: 5★, 9.0/10 vs 4★, 8.6/10"', () => {
  const b = brief({ budget: { amount: 4000, mark: 'read' } });
  const { plans } = pickPlans([F('F1', 1900, 12)], AC39_STAYS(), b, config);
  assert.deepEqual(summary(plans), ['Lowest price: F1+L1 $2600', 'More comfort: F1+L2 $3500']);
  assert.equal(whyText(plans[1], b, airports), '+$900: 5★, 9.0/10 vs 4★, 8.6/10');
});

test('AC40: no budget → cap $3,380 (1.3×), so L2 and L3 don\'t fit; More comfort F1+L4 $2,800, why "+$200: 9.3/10 vs 8.6/10, both 4★"', () => {
  const b = brief();
  const { plans } = pickPlans([F('F1', 1900, 12)], AC39_STAYS(), b, config);
  assert.deepEqual(summary(plans), ['Lowest price: F1+L1 $2600', 'More comfort: F1+L4 $2800']);
  assert.equal(whyText(plans[1], b, airports), '+$200: 9.3/10 vs 8.6/10, both 4★');
});

test('AC40 (config): plans.comfort_cap = "ratio" gives More comfort the 1.3× cap even with a budget (decision #42 fallback)', () => {
  const ratio = { ...config, plans: { ...config.plans, comfort_cap: 'ratio' } };
  const { plans } = pickPlans([F('F1', 1900, 12)], AC39_STAYS(), brief({ budget: { amount: 4000, mark: 'read' } }), ratio);
  assert.deepEqual(summary(plans), ['Lowest price: F1+L1 $2600', 'More comfort: F1+L4 $2800']);
});

test('AC41: no More comfort plan in each case, and the R20 line says why', () => {
  const withBudget = (amount, over = {}) => brief({ budget: { amount, mark: 'read' }, ...over });
  const line = (b, stays) => {
    const picked = pickPlans([F('F1', 1900, 12)], stays, b, config);
    assert.ok(!picked.plans.some((p) => p.key === 'more_comfort'));
    return { line: fewerLine({ plans: picked.plans, fewer: picked.fewer }, config), picked };
  };
  // (a) a budget stay
  assert.match(line(withBudget(4000, hotelClass({ mark: 'read', budget: true })), AC39_STAYS()).line, /you asked for a budget stay\.$/);
  // (b) only L1 and a 4★ 8.9/10 stay (+0.3)
  assert.match(line(withBudget(4000), [L('L1', 700, 20, 4, 8.6), L('L5', 800, 20, 4, 8.9)]).line, /no higher-class or better-rated stay fits your budget\.$/);
  // (c) budget $2,400: Cheapest good is over budget, so no alternatives at all
  const c = line(withBudget(2400), AC39_STAYS());
  assert.deepEqual([c.picked.plans.length, c.picked.over_budget], [1, 200]);
  assert.match(c.line, /over your budget by \$200/);
  // The same end to end: the over-budget line is shown on the total, and no alternative.
  const over = curate(withBudget(800), [nonstop('f'), nonstop('g', '2027-03-12T09:00', '2027-03-12T17:00', { fare: { adult: 320 } })], [rawStay('a'), stayAt('b', 5, 150)]);
  // Decision #65: the alternatives are still shown, each saying it is over the budget too.
  assert.deepEqual([over.plans.length, over.over_budget], [3, 200]);
  assert.ok(over.plans.slice(1).every((p) => p.caveats.some((c) => /over your budget$/.test(c))));
  const total = comparisonTable(over.plans, { brief: withBudget(800), airports, config, now: NOW, sample: true, overBudget: over.over_budget }).rows.find((r) => r.id === 'total');
  assert.equal(total.cells[0].sub2, 'Over your budget by $200'); // plan table fix: its own sub line under "$X each"
  assert.equal(fewerLine({ plans: [over.plans[0]], fewer: [{ key: 'all', code: 'over_budget', amount: 200 }] }, config), 'Only 1 plan: it is over your budget by $200, so no other plan fits within it.');
  // (d) no stay lists a class, and none rates ≥ 0.5 higher
  assert.match(line(withBudget(4000), [L('L1', 700, 20, null, 8.6), L('L5', 800, 20, null, 8.8)]).line, /no stay lists its hotel class\.$/);
});

test('AC42: (a) no class wish → Fastest and Best located, More comfort qualifies but isn\'t shown, no R20 line; (b) "3-star or better" → More comfort goes first', () => {
  const flights = [F('F1', 600, 14), F('F2', 700, 9), F('F3', 900, 8)];
  const stays = [L('L1', 800, 25, 3, 8.5), L('L2', 950, 8, 3, 8.4), L('L3', 1000, 20, 4, 8.8)];
  const a = pickPlans(flights, stays, brief(), config);
  assert.deepEqual(summary(a.plans), ['Lowest price: F1+L1 $1400', 'Fastest: F3+L1 $1700', 'Best located: F1+L2 $1550']);
  assert.ok(a.qualified.includes('more_comfort'));
  assert.equal(fewerLine(a, config), '');

  const read = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, 3-star or better', places, TODAY).toggles.hotel_class;
  assert.deepEqual([read.on, read.mark, read.min_stars], [true, 'read', 3]);
  const b = pickPlans(flights, stays, brief({ toggles: { hotel_class: read } }), config);
  assert.deepEqual(summary(b.plans), ['Lowest price: F1+L1 $1400', 'More comfort: F1+L3 $1600', 'Fastest: F3+L1 $1700']);
});

test('AC43: Best located and More comfort would be the same flight + stay → shown once, as Best located; 2 plans; the R20 line names Fastest only', () => {
  const flights = [F('F1', 600, 10), F('F2', 650, 9)];
  const stays = [L('L1', 800, 25, 3, 8.5), L('L2', 900, 8, 4, 8.8)];
  const r = pickPlans(flights, stays, brief(), config);
  assert.deepEqual(summary(r.plans), ['Lowest price: F1+L1 $1400', 'Best located: F1+L2 $1500']);
  assert.equal(fewerLine(r, config), 'Only 2 plans: no flight is 2 h faster.');
});

// ---- AC44: the one "why fewer than 3" line --------------------------------------

/**
 * T1-shaped: $4,000, walkable, luxury (4★ inferred); two flights 30 min apart;
 * no stay 10 min closer; a 5★ within budget. Lowest price $3,200, so the
 * budget (not 1.3× = $4,160) is the cap that applies, as in the AC's wording.
 */
function t1Fixture() {
  const b = parseTrip(T1, places, TODAY);
  const dated = setBriefField(b, 'dates', { start: '2027-03-12', end: '2027-03-16' }, places);
  const flights = [nonstop('f1', '2027-03-12T10:00', '2027-03-12T18:30', { fare: { adult: 1100 } }), nonstop('f2', '2027-03-12T11:00', '2027-03-12T19:00', { fare: { adult: 1150 } })];
  const walk = (min) => ({ to_anchor: { walk_min: min, transit_min: min + 2 } });
  // l4top is 11 min closer but over the budget, so the budget blocked Best located (Loop 2: cap phrase only then).
  const stays = [stayAt('l4', 4, 250, walk(12)), stayAt('l5', 5, 400, { ...walk(9), review: { score: 9.4, scale: 10, count: 900 } }), stayAt('l4b', 4, 300, walk(5)),
    stayAt('l4top', 4, 500, { ...walk(1), review: { score: 8.5, scale: 10, count: 900 } })];
  return { brief: dated, result: curate(dated, flights, stays) };
}

test('AC44a: T1-shaped fixture → Lowest price, More comfort, and (decision #65) a Fastest that says it is only 30 min faster; no "why fewer" line', () => {
  const { brief: b, result } = t1Fixture();
  assert.deepEqual(result.plans.map((p) => [p.label, p.stay.id]), [['Lowest price', 'l4'], ['More comfort', 'l5'], ['Fastest', 'l4']]);
  assert.deepEqual(result.plans.map((p) => p.caveats || []), [[], [], ['Only 30 m faster, both ways combined']]);
  assert.equal(fewerLine(result, config, b), '');
  // The strict picker still names the two types that miss our usual rules (R20, used when fewer than 3 show).
  assert.deepEqual(result.fewer, []);
  // The old separate notes are gone: nothing else repeats a reason.
  const notes = result.notes.map((n) => noteText(n, b)).join(' ');
  assert.doesNotMatch(notes, /No faster flight|No stay is 10 minutes closer/);
  assert.equal(countsLine(result), 'We checked 2 flights and 4 places to stay: 2 flights and 4 stays passed every check.');
});

test('AC44b: any run with 3 plans → no "why fewer" line', () => {
  const { result } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.equal(result.plans.length, 3);
  assert.equal(fewerLine(result, config), '');
  assert.deepEqual(result.fewer, []);
});

test('AC44c: only Cheapest good with a budget stay → one line naming all three reasons; no separate per-type notes', () => {
  const b = brief(hotelClass({ mark: 'read', budget: true }));
  const r = curate(b, [nonstop('f')], [rawStay('a'), rawStay('b', { price: { nightly: 110, taxes_total: 0, fees_per_night: 0 } })]);
  // Decision #65: the other stay is shown as the next lowest price; the R20 line names the rest.
  assert.deepEqual(r.plans.map((p) => [p.key, p.label]), [['cheapest', 'Lowest price'], ['other_1', 'Next lowest price']]);
  assert.equal(fewerLine(r, config, b), 'Only 2 plans: no flight is 2 h faster, no stay is 10 min closer to Chiado, and you asked for a budget stay.'); // Loop 2 wording
  assert.ok(!r.notes.some((n) => ['no_faster', 'no_closer'].includes(n.code)));
});

test('R20: "within your budget" on Fastest only when the cap blocked it', () => {
  const flights = [F('F1', 600, 14), F('F3', 1500, 8)];
  const stays = [L('L1', 800, 25, 3, 8.5)];
  const r = pickPlans(flights, stays, brief({ budget: { amount: 1600, mark: 'read' } }), config);
  assert.match(fewerLine(r, config), /^Only 1 plan: no flight is 2 h faster within your budget, /);
  const noBudget = pickPlans(flights, stays, brief(), config);
  assert.match(fewerLine(noBudget, config), /^Only 1 plan: no flight is 2 h faster for under \$1,820, /); // Loop 2: 1.3 × $1,400, down to $5
});

// ---- AC45 (display part; the LiteAPI mapping is in tests/phase1/loop1.test.ts) ----

test('AC45b: a stay with stars 0 or absent → missing, shown "Class not listed"; a listed class shows "4★ (as listed on …)" in both tables', () => {
  const r = curate(brief(), [nonstop('f')], [stayAt('zero', 0, 100), stayAt('none', undefined, 120), stayAt('four', 4, 150)]);
  const s = Object.fromEntries(r.stays.map((x) => [x.id, x]));
  assert.deepEqual([s.zero.stars, s.none.stars, s.four.stars], ['missing', 'missing', 4]);
  assert.equal(classText(s.zero), 'Class not listed');
  assert.equal(classText(s.four), '4★ (as listed on StaySite)');
  const ctx = { brief: brief(), config, airports, now: NOW, sample: false, staysFor: r.staysFor };
  const plan = r.plans[0];
  assert.equal(comparisonTable([plan], ctx).rows.find((x) => x.id === 'class').cells[0].main, classText(plan.stay));
  assert.equal(stayTable(plan, r.plans, ctx).current.class, classText(plan.stay));
});

// ---- AC46: More comfort meets the rules every plan meets ----------------------------

test('AC46: a sample run with More comfort meets AC18, AC19, AC29, AC31; it is offered in swaps; "Sample data" stays; no price changed', () => {
  const { result, ctx } = runSample(MEXICO_TEXT, MEXICO_DATES);
  const comfort = result.plans.find((p) => p.key === 'more_comfort');
  assert.ok(comfort, 'Denver → Mexico City has a More comfort plan');
  const cmp = comparisonTable(result.plans, ctx);
  // AC18: a number in "why this one"; AC29: every minimum row filled.
  for (const c of cmp.rows.find((r) => r.id === 'why').cells) assert.match(c.main, /\d/);
  for (const r of cmp.rows) for (const c of r.cells) assert.ok(c.main, r.id);
  assert.ok(cmp.rows.find((r) => r.id === 'prices').cells.every((c) => c.main === 'Sample data'));
  // AC19: no banned words in anything the plan shows.
  const ft = flightTable(comfort, result.plans, ctx);
  const st = stayTable(comfort, result.plans, ctx);
  for (const text of [JSON.stringify(cmp), JSON.stringify(st), whyText(comfort, ctx.brief, airports)]) assert.deepEqual(bannedWords(text, 'cached'), [], text);
  // AC31: links go to the source that priced the item.
  for (const [offer, link] of [[comfort.flight, ft.current.source.link], [comfort.stay, st.current.source.link], ...bookRows(comfort, ctx.brief).map((r, i) => [i ? comfort.stay : comfort.flight, r.link])]) {
    assert.equal(new URL(link.url).hostname, offers.sources[offer.source].host);
  }
  // R11: its stay is offered as a swap from the Lowest price plan.
  const opts = swapOptions(result.plans[0], result.plans, 'stay', result.staysFor);
  assert.deepEqual(opts.map((o) => [o.offer.id, o.in_plans]), [['mex-condesa-park', ['More comfort']], ['mex-roma-loft', ['Best located']]]);
  // No price is changed or estimated by the new rules.
  assert.equal(comfort.total, comfort.flight.total + comfort.stay.total);
  assert.equal(comfort.stay.price_type, 'cached');
});

// ---- Designer loop-1 §3.2: skip "Check your trip" ---------------------------------------

test('Flow: T2 (nothing to ask, guess or flag) skips Check your trip; T1 asks which week, then the answer can start the search', () => {
  const t2 = parseTrip(T2, places, TODAY);
  assert.deepEqual([t2.questions.length, t2.cabin.value], [0, 'premium_economy']);
  assert.equal(tripNeedsCheck(t2), false);
  const t1 = parseTrip(T1, places, TODAY);
  assert.equal(tripNeedsCheck(t1), true);
  assert.deepEqual(t1.questions.map((q) => q.text), ['Which week in late February?']);
  const answered = setBriefField(t1, 'dates', t1.questions[0].options[0].value, places);
  assert.equal(answered.questions.length, 0); // nothing left to ask: the page starts the search on this tap
  // A wish we can't check is something to flag, so the screen is shown.
  assert.equal(tripNeedsCheck(parseTrip(`${T2}, boutique hotel`, places, TODAY)), true);
});
