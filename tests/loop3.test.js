// Loop 3: intake fixes (PM-4 lower-case second place, PM-3 "for two") and
// plan-screen polish (Designer loop-2 D-3, D-4, D-5). The Claude intake side
// of PM-4 is in tests/phase1/loop3.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip, setBriefField, findUnknownPlaces, forParty, checkedBagsSwitch, tripNeedsCheck } from '../src/intake/parse.js';
import { comparisonTable, stayTable, classText, classCell } from '../src/curation/present.js';
import { computeBags } from '../src/curation/normalize.js';
import { canScrollMore } from '../src/ui/app.js';
import { config, places, airports, NOW, TODAY, makeBrief, rawStay, nonstop, curate } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The loop's test trips (test trips: .claude/skills/swe/SKILL.md).
const T1 = 'From Seattle, a week in Lisbon in late february with my wife. Around $4k all in. Hotel should be luxury and very walkable.';
const T2 = 'Seattle to Lisbon, Feb 24 to Feb 27 2027, 1 adult, premium economy flight';
const T3 = 'Boston to Osaka in April, 2 adults and a 9 year old, 10 nights, nonstop if possible';

// ---- PM-4 (R1, R4, AC4): a second place in any case is flagged, never dropped ----

test('PM-4: lower-case "lisbon and rome" (any second place, any case) → not supported yet, and the brief names both', () => {
  const cases = {
    'from seattle, a week in lisbon and rome in early october for two, around $4k': 'Rome',
    'lisbon and rome from seattle, mar 12–16, 2 adults': 'Rome',
    'lisbon then madrid from seattle, mar 12–16, 2 adults': 'Madrid',
    'lisbon & rome from seattle, mar 12–16, 2 adults': 'Rome',
    'seattle to lisbon and then on to rome, mar 12–16, 2 adults': 'Rome',
    'from seattle, a week in rome and lisbon in march, 2 adults': 'Rome',
    'seattle to lisbon and san sebastian in may, 2 adults': 'San Sebastian',
    'lisbon and Rome from seattle, mar 12–16, 2 adults': 'Rome',
  };
  for (const [text, other] of Object.entries(cases)) {
    const b = parseTrip(text, places, TODAY);
    assert.equal(b.destination.value, 'lisbon', text);
    assert.equal(b.unsupported, 'destinations', text);
    assert.deepEqual(b.notes, [`We read 2 destinations: Lisbon and ${other}.`], text);
    assert.equal(tripNeedsCheck(b), true, text); // shown on Check your trip, with the v0 limits
  }
});

test('PM-4: a lower-case place we don\'t have, as the sole destination or the origin, is named and asked about', () => {
  const to = parseTrip('seattle to rome, mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual([to.origin.value, to.destination.value, to.unsupported], ['seattle', null, null]);
  assert.deepEqual(to.questions.map((q) => q.id), ['destination']);
  assert.deepEqual(to.notes, ["We couldn't find Rome on our map yet. Check the spelling, or name the nearest city with an airport."]);
  const from = parseTrip('from rome to lisbon, mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual([from.origin.value, from.destination.value], [null, 'lisbon']);
  assert.deepEqual(from.notes, ["We couldn't find Rome as a starting point yet. Name the nearest city with an airport."]);
  // Picking one destination answers the note, as for capitalized names (PM-1).
  const picked = setBriefField(parseTrip('lisbon and rome from seattle, mar 12–16, 2 adults', places, TODAY), 'destination', 'lisbon', places);
  assert.deepEqual([picked.unsupported, picked.notes], [null, []]);
});

test('PM-4: ordinary lower-case words next to a city are not read as places', () => {
  for (const text of [
    'seattle to lisbon and back, mar 12–16, 2 adults',
    'seattle to lisbon, me and my wife, mar 12–16',
    'lisbon from seattle with my wife, then relax, mar 12–16',
    'from seattle to lisbon in march and maybe a day trip, 2 adults',
    'lisbon and the old town from seattle, mar 12–16, 2 adults',
    'lisbon, portugal and nearby beaches from seattle, mar 12–16, 2 adults',
    'denver to mexico city, 5 nights in march, just me, near roma norte',
    'boston to osaka, apr 3 – 10, 2 adults and 2 kids (8 and 11), nonstop only',
    'from seattle, a week in lisbon in early october with my wife. around $4k all in. no red-eyes, please.',
    T1, T2, T3,
  ]) {
    assert.deepEqual(findUnknownPlaces(text, places), [], text);
    const b = parseTrip(text, places, TODAY);
    assert.equal(b.unsupported, null, text);
    assert.deepEqual(b.extra_destinations, [], text);
  }
});

// ---- PM-3 (R2): "for two" is read as 2 adults instead of asking ----

test('PM-3: "for 2" / "for two" … "for six" → that many adults, read; no travelers question', () => {
  const words = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' };
  for (const [n, w] of Object.entries(words)) {
    for (const said of [n, w, w[0].toUpperCase() + w.slice(1)]) {
      const b = parseTrip(`Lisbon from Seattle, Mar 12–16, for ${said}`, places, TODAY);
      assert.deepEqual([b.travelers.adults, b.travelers.mark], [Number(n), 'read'], said);
      assert.deepEqual(b.questions, [], said);
    }
  }
  // Kamal's live-test sentence: a window question only, no "How many travelers?".
  const b = parseTrip('from seattle, a week in lisbon in early october for two, around $4k', places, TODAY);
  assert.deepEqual(b.questions.map((q) => q.id), ['dates']);
  assert.equal(b.travelers.adults, 2);
});

test('PM-3: "for 2 nights", "for 2,500", "for 2 to 3", "for 4-star" and named children are not read as the party', () => {
  for (const text of ['for 2 nights', 'for two weeks', 'for 2,500', 'for $2,000', 'for 2k', 'for 2 to 3 nights', 'for 3 or 4 nights', 'for 4-star', 'for 5 stars', 'for 2 days', 'for one', 'for 7', 'for 2 bags']) {
    assert.equal(forParty(' ' + text.toLowerCase() + ' '), null, text);
  }
  const kids = parseTrip('Lisbon from Seattle, Mar 12–16, for four with 2 kids (5 and 8)', places, TODAY);
  assert.deepEqual([kids.travelers.adults, kids.travelers.children], [2, [5, 8]]); // unchanged rule: kids → 2 adults guessed
  assert.equal(kids.travelers.mark, 'inferred');
  // An explicit count still wins.
  assert.equal(parseTrip('Lisbon from Seattle, Mar 12–16, 3 adults, a table for two', places, TODAY).travelers.adults, 3);
});

// ---- D-3: hotel class cell is "4★" with the source as a subline ----

const stayAt = (id, stars, total) => rawStay(id, { stars, total });

test('D-3: the class cell reads "4★" with "as listed on <source>" as a subline, in the comparison and the Stay table; unlisted stays one line', () => {
  const r = curate(makeBrief(), [nonstop('f')], [stayAt('four', 4, 100), stayAt('none', 0, 150)]);
  const ctx = { brief: makeBrief(), config, airports, now: NOW, sample: false, staysFor: r.staysFor };
  const plan = r.plans[0];
  assert.equal(plan.stay.id, 'four');
  assert.deepEqual(classCell(plan.stay), { main: '4★', sub: 'as listed on StaySite' });
  const cmp = comparisonTable([plan], ctx).rows.find((x) => x.id === 'class').cells[0];
  assert.deepEqual([cmp.main, cmp.sub, cmp.muted], ['4★', 'as listed on StaySite', false]);
  assert.deepEqual(stayTable(plan, r.plans, ctx).current.class_cell, { main: '4★', sub: 'as listed on StaySite' });
  // The honesty label is unchanged; it is only split for the cell.
  assert.equal(classText(plan.stay), '4★ (as listed on StaySite)');
  const none = r.stays.find((s) => s.id === 'none');
  assert.deepEqual(classCell(none), { main: 'Class not listed', sub: '' });
  // The Plan page reads "Hotel class 4★" with "As listed on <source>" as its title (Designer audit).
  assert.match(read('src/ui/app.js'), /title="\$\{esc\(classTitle\(row\.class_cell\.sub\)\)\}"` : ''\}>\$\{row\.class_cell\.sub \? `Hotel class \$\{esc\(row\.class_cell\.main\)\}`/);
});

// ---- D-4: swipe hint above the comparison, right-edge fade while it can scroll ----

test('D-4: the swipe hint sits directly above the plan comparison, and the table fades at the right edge while it can scroll', () => {
  const app = read('src/ui/app.js');
  const hint = app.indexOf('id="cmpHint"');
  const table = app.indexOf('id="cmpScroll"');
  assert.ok(hint > -1 && table > -1 && hint < table, 'hint before the table');
  assert.ok(!/Details[\s\S]{0,400}id="cmpHint"/.test(app.slice(table)), 'not under Details any more');
  const css = read('src/ui/styles.css');
  assert.match(css, /\.hint\.above\{text-align:right;margin:var\(--s-4\) 0 calc\(-1 \* var\(--s-2\)\)\}/); // roadmap #14: 16px 0 -8px as tokens // Polish 2 (P1-12: 4/8 grid)
  assert.match(css, /\.scroller\.lpin\.more\{[^}]*mask-image:linear-gradient\(to right,#000 calc\(100% - 24px\),transparent\)/);
  // The fade is on while there is more to the right, off at the end or with no overflow.
  assert.equal(canScrollMore({ scrollLeft: 0, clientWidth: 364, scrollWidth: 600 }), true);
  assert.equal(canScrollMore({ scrollLeft: 236, clientWidth: 364, scrollWidth: 600 }), false);
  assert.equal(canScrollMore({ scrollLeft: 235.5, clientWidth: 364, scrollWidth: 600 }), false); // sub-pixel end
  assert.equal(canScrollMore({ scrollLeft: 0, clientWidth: 900, scrollWidth: 900 }), false);
});

// ---- D-5: the Checked bags switch shows the real state ----

test('D-5: a week-long trip shows the checked-bag switch On, "assumed"; turning it off drops the bag from the brief and the price', () => {
  const week = setBriefField(parseTrip('Lisbon from Seattle, 2 adults', places, TODAY), 'dates', { start: '2027-03-12', end: '2027-03-19' }, places);
  assert.equal(week.bags.value, 'Carry-on + checked bag each'); // what the Assumed chip says
  assert.deepEqual(checkedBagsSwitch(week), { on: true, assumed: true, state: 'On · assumed for a week or more' });

  const off = setBriefField(week, 'toggle:checked_bags', { on: !checkedBagsSwitch(week).on }, places);
  assert.deepEqual(off.toggles.checked_bags, { on: false, mark: 'set' });
  assert.deepEqual(checkedBagsSwitch(off), { on: false, assumed: false, state: 'Off' });
  assert.equal(off.bags.value, 'Carry-on each'); // the Assumed chip drops "checked bag"

  const on = setBriefField(off, 'toggle:checked_bags', { on: !checkedBagsSwitch(off).on }, places);
  assert.deepEqual(checkedBagsSwitch(on), { on: true, assumed: false, state: 'On' });

  // Short trip: Off, nothing assumed. Asked in the text: On.
  const short = parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults', places, TODAY);
  assert.deepEqual(checkedBagsSwitch(short), { on: false, assumed: false, state: 'Off' });
  assert.equal(checkedBagsSwitch(parseTrip('Lisbon from Seattle, Mar 12–16, 2 adults, checked bags', places, TODAY)).state, 'On');

  // The bag price follows the switch (spec F5 plus the traveler's own choice).
  const dirs = [{ carrier: 'XX', journey_min: 600 }, { carrier: 'XX', journey_min: 600 }];
  const priced = (b) => computeBags({ bags: {} }, dirs, b, config).total;
  const wk = makeBrief({ dates: { start: '2027-03-12', end: '2027-03-19', nights: 7, mark: 'read' } });
  const wkOff = makeBrief({ dates: wk.dates, toggles: { checked_bags: { on: false, mark: 'set' } } });
  assert.ok(priced(wk) > priced(wkOff), 'the assumed checked bag is priced until the traveler turns it off');
  assert.equal(priced(wkOff), priced(makeBrief({ dates: { start: '2027-03-12', end: '2027-03-15', nights: 3, mark: 'read' } })));

  // The page shows the switch's real state and label.
  const app = read('src/ui/app.js');
  assert.match(app, /\['checked_bags', 'Checked bag for each traveler'\]/);
  assert.match(app, /if \(k === 'checked_bags'\) return checkedBagsSwitch\(b\);/);
});
