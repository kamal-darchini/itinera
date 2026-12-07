// Loop 8 (spec §2.10 R54–R58, AC105–AC111; design docs/design/multi-city.md §B):
// the screens for a 2-city trip. The result is Engineer A's (src/curation/multi.js),
// built here from the sample fixtures exactly as the prototype's local backend does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip, setBriefField, isMultiCity, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { noteText } from '../src/curation/present.js';
import { cityChipWords } from '../src/curation/nights.js';
import {
  multiComparisonTable, multiPlansSub, multiNotesOrder, multiPlanHeader, multiFlightGroups, multiFlightSummary, multiStayRows,
  multiBreakdown, multiJourneyRows, multiBookPanel, multiSearchRows, multiSearchTitle,
} from '../src/trip/present.js';
import { localBackend } from '../src/ui/backend-local.js';
import { config, places, airports, offers, NOW } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const TODAY = '2026-11-19';
const TEXT = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.';

/** The 2-city brief as the readers give it once the split and the hop are known. */
function brief(mode = 'flight') {
  const b = parseTrip(TEXT, places, TODAY, { multiCity: true });
  return setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', mode, places);
}
function run(mode = 'flight', over = {}) {
  const b = brief(mode);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2, ...over });
  const ctx = { brief: b, places, airports, config, now: NOW, sample: false, result, overBudget: result.over_budget };
  return { b, dates, result, plan: result.plans[0], ctx };
}
const row = (t, id) => t.rows.find((r) => r.id === id);

// ---- AC105: Check your trip -----------------------------------------------------------------

test('AC105: chips in R54 order; the between question has exactly three answers, none pre-selected; an answer is needed before the search', () => {
  const b = setBriefField(parseTrip(TEXT, places, TODAY, { multiCity: true }), 'city_nights', [4, 3], places);
  assert.ok(isMultiCity(b));
  const q = b.questions.find((x) => x.id === 'between');
  assert.equal(q.text, 'How will you get from Lisbon to Porto?');
  assert.deepEqual(q.options.map((o) => o.label), ['Add a flight', 'Train or bus', "We'll arrange it"]);
  assert.equal(q.helper, "We can add a flight to the plan. We don't search trains or buses yet.");
  assert.equal(b.questions.at(-1).id, 'between'); // where → when → who → split → between
  // The page: chips per city and per anchor, outline when nights are unknown; tapped between answer = outline.
  // Trip model P5: the route is the trip's shape (home → stops → home on a round trip; the one page's golden shows it drawn).
  assert.match(app, /const back = b\.trip_start === 'none' \|\| b\.trip_end === 'none' \? '' : b\.trip_end \? ` → \$\{cityName\(b\.trip_end\)\}` : isMultiCity\(b\) \? ` → \$\{o \|\| 'home'\}` : '';/);
  // Decision #100: the city chip says hotel nights (the brief's split less the days the flight out takes), and UX-1 (M7)
  // never "?": "nights to choose" while unknown.
  assert.match(app, /cityChipWords\(cityName\(c\.value\), asked\[i\]/);
  assert.equal(cityChipWords('Lisbon', null), 'Lisbon · nights to choose');
  assert.equal(cityChipWords('Lisbon', 4, '2027-03-03', '2027-03-07'), 'Lisbon · 4 nights, Mar 3 – 7');
  assert.match(app, /text: `\$\{w\.on \? 'Walk to' : 'Near'\} \$\{a\} \(\$\{cityName\(c\.value\)\}\)`/);
  assert.match(app, /mark: hop\.mark === 'set' \? 'inferred' : hop\.mark/);
  assert.match(app, /q\.helper \? `<p class="small ash qhelp">/);
  assert.match(app, /else if \(q\.id === 'city_nights' \|\| q\.id === 'between'\) S\.brief = setBriefField\(b, q\.id, v, places\);/);
  assert.match(app, /id\.startsWith\('city:'\)[\s\S]{0,400}splitOptions\(total, names\)/);
  // After the answer: no question left.
  assert.equal(brief('flight').questions.length, 0);
});

// ---- AC106: Searching -----------------------------------------------------------------------

test('AC106: one row per part in trip order with route/date sub-lines; a hop with no flight is "Not searched: you arrange it"', () => {
  const { b, dates, result } = run('flight');
  assert.equal(multiSearchTitle(b, places), 'Finding plans for your Lisbon and Porto week.');
  const rows = multiSearchRows(b, places, dates, {}, null);
  assert.deepEqual(rows.map((r) => [r.name, r.sub]), [
    ['Flight to Lisbon', 'Seattle → Lisbon · Wed Mar 3'],
    ['Places to stay in Lisbon', 'Near Chiado · Mar 3 – 7'],
    ['Flight to Porto', 'Lisbon → Porto · Sun Mar 7'],
    ['Places to stay in Porto', 'Near Ribeira · Mar 7 – 10'],
    ['Flight home', 'Porto → Seattle · Wed Mar 10'],
  ]);
  // Part events update their own rows; several can run at once.
  const live = multiSearchRows(b, places, dates, { 'leg:out': { status: 'running' }, 'leg:home': { status: 'running' }, 'city:lisbon': { status: 'done', looked: 4, passed: 0 } }, null);
  assert.deepEqual(live.map((r) => r.state), ['now', 'done', 'todo', 'todo', 'now']);
  assert.equal(live[1].passed, 0);
  // Filled from the result when no event came; the city row shows its window from the flights.
  const after = multiSearchRows(b, places, dates, {}, result);
  assert.ok(after.every((r) => r.state === 'done'));
  assert.match(after[1].sub, /^Near Chiado · Mar 4 – 7$/);
  const self = run('self');
  const s = multiSearchRows(self.b, places, self.dates, {}, null);
  assert.deepEqual([s[2].name, s[2].looked, s[2].passed, s[2].state], ['Lisbon to Porto', '—', 'Not searched: you arrange it', 'skip']);
  assert.equal(multiSearchRows(run('ground').b, places, self.dates, {}, null)[2].passed, 'Not searched: train or bus');
  assert.match(app, /const pk = ev\.step === 'part' \? ev\.part : ev\.step;/);
});

// ---- AC107–AC108: the comparison ------------------------------------------------------------

test('AC107: (a) the 13 row ids, two-line city cells, the one-way note once; (b) self: "between" row, 2-flight note, no-transport note, "two flights"', () => {
  const a = run('flight');
  assert.ok(a.result.plans.length >= 1); // decision #65: alternatives too
  const t = multiComparisonTable(a.result.plans.slice(0, 1), a.ctx);
  assert.deepEqual(t.rows.map((r) => r.id), ['total', 'why', 'flight:0', 'flight:1', 'flight:2', 'bags', 'stay:0', 'stay:1', 'class', 'reviews', 'cancel', 'warnings', 'prices']);
  assert.deepEqual(t.rows.slice(2, 5).map((r) => r.label), ['Flight to Lisbon', 'Flight to Porto', 'Flight home']);
  assert.deepEqual(t.rows.slice(6, 8).map((r) => r.label), ['Stay in Lisbon', 'Stay in Porto']);
  for (const id of ['class', 'reviews', 'cancel']) assert.deepEqual(row(t, id).cells[0].lines.map((l) => l.lead), ['Lisbon', 'Porto'], id);
  assert.match(row(t, 'total').cells[0].sub, /^\$[\d,]+ each$/);
  assert.match(row(t, 'bags').cells[0].sub, /^(?:Our estimate: )?To Lisbon \$\d+.* · To Porto \$\d+.* · Home \$\d+/); // Polish 2: "Our estimate:" said once
  assert.equal(multiPlansSub(a.plan), 'Each plan is three flights and two stays. Lowest price first.');
  const notes = multiNotesOrder(a.result.notes).map((n) => noteText(n, a.b));
  assert.equal(notes.filter((n) => /^Priced as 3 one-way flights\./.test(n)).length, 1);
  assert.equal(notes[0], "Priced as 3 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.");
  // Buttons only in tfoot (the page): the same markup as one city.
  assert.match(app, /<tbody>\$\{table\.rows\.map\(rowHtml\)\.join\(''\)\}<\/tbody>\s*<tfoot>/);

  const b = run('self');
  const tb = multiComparisonTable(b.result.plans, b.ctx);
  assert.deepEqual(tb.rows.map((r) => r.id), ['total', 'why', 'flight:0', 'between', 'flight:2', 'bags', 'stay:0', 'stay:1', 'class', 'reviews', 'cancel', 'warnings', 'prices']);
  assert.deepEqual([row(tb, 'between').label, row(tb, 'between').cells[0].main, row(tb, 'between').cells[0].sub], ['Lisbon to Porto', 'Not in this plan', 'You arrange it']);
  assert.equal(multiPlansSub(b.plan), 'Each plan is two flights and two stays. Lowest price first.');
  const bn = multiNotesOrder(b.result.notes).map((n) => noteText(n, b.b));
  assert.equal(bn[0], "Priced as 2 one-way flights. One ticket for the whole trip can cost less; we didn't search for one.");
  assert.equal(bn[1], 'You get from Lisbon to Porto on Sun Mar 7 on your own. This plan has no transport that day.');
  assert.equal(row(multiComparisonTable(run('ground').result.plans, run('ground').ctx), 'between').cells[0].sub, 'Train or bus, not searched');
});

test('AC108: Prices checked: one "Flight prices" line with the oldest age; per flight when types differ; sample "As if: flights …, stays …"', () => {
  const a = run('flight');
  const ago = (h) => new Date(NOW - h * 3600000).toISOString();
  const plan = (types) => ({ ...a.plan, flights: a.plan.flights.map((f, i) => ({ ...f, price_type: types[i][0], retrieved_at: ago(types[i][1]) })), stays: a.plan.stays.map((s) => ({ ...s, price_type: 'cached', retrieved_at: ago(2) })) });
  const cell = (p, sample = false) => row(multiComparisonTable([p], { ...a.ctx, sample }), 'prices').cells[0];
  assert.deepEqual(cell(plan([['cached', 3], ['cached', 5], ['cached', 3]])).lines.map((l) => l.text), ['Flight prices: seen 5 h ago · FareSite', 'Stay prices: seen 2 h ago · StaySite']); // roadmap #4: + source
  const mixed = cell(plan([['cached', 3], ['live_quote', 0.2], ['estimate', 0]])).lines.map((l) => l.text);
  assert.deepEqual(mixed.slice(0, 3), ['Flight to Lisbon: seen 3 h ago · FareSite', 'Flight to Porto: checked live 12 min ago · FareSite', 'Flight home: our estimate · Itinera']);
  assert.deepEqual(cell(plan([['cached', 3], ['cached', 3], ['cached', 3]]), true), { main: 'Sample data', sub: 'As if: flights seen 3 h ago, stays seen 2 h ago' });
  // Good to know: each part-specific item led by its part.
  assert.ok(row(multiComparisonTable([a.plan], a.ctx), 'warnings').cells[0].main.split(' · ').every((x) => /^(All flights|Flight to Lisbon|Flight to Porto|Flight home|Lisbon stay|Porto stay): /.test(x))); // Polish 2
});

// ---- AC109: the plan page -------------------------------------------------------------------

test('AC109: (a) header, change day with the Porto flight, 3 flight groups, a stay row per city, breakdown per part; (b) self: "Get to Porto on your own", "Not included (you arrange it)"', () => {
  const a = run('flight');
  const head = multiPlanHeader(a.plan, a.b, places, '2 adults');
  assert.equal(head.title, 'Seattle to Lisbon and Porto, Mar 3 – 10');
  assert.match(head.meta[1], /^\d nights in Lisbon \(.+\), Mar \d – 7$/);
  const j = multiJourneyRows(a.plan, a.b, config, airports, places);
  const change = j.find((r) => r.day === 'Sun Mar 7');
  assert.match(change.text, /^Check out of .+\. Fly TP \d+ to Porto \(.+\)\. Check in at .+\.$/);
  const groups = multiFlightGroups(a.plan, a.b, places, a.ctx);
  assert.deepEqual(groups.map((g) => g.numbers.split(' · ')[0]), ['To Lisbon', 'To Porto', 'Home']);
  assert.deepEqual(multiFlightSummary(a.plan, a.b, places, airports).map((l) => l.split(' · ')[0]), ['To Lisbon', 'To Porto', 'Home']);
  const stays = multiStayRows(a.plan, a.b, places, a.ctx);
  assert.deepEqual(stays.map((s) => s.stay.main.split(' · ')[0]), ['Lisbon', 'Porto']);
  assert.match(stays[0].to_anchor.sub, /^to Chiado · our estimate/);
  assert.match(app, /stayFacts\(y, x\.anchor \? `To \$\{x\.anchor\}` : 'To your place', 'Total, incl\. taxes'\)/); // Polish 2
  // Decision #65: each leg is a horizontal line, led by its part, with the leg's airports as nodes.
  assert.deepEqual(groups.map((g) => g.caption.split(' · ')[0]), ['To Lisbon', 'To Porto', 'Home']);
  for (const g of groups) {
    const nodes = g.line.filter((x) => x.kind === 'node');
    assert.equal(nodes[0].code, g.depart.sub.split(' · ')[0]);
    assert.equal(nodes[nodes.length - 1].code, g.arrive.sub.split(' · ')[0]);
  }
  assert.match(app, /lineHtml\(g\.line, g\.caption\)/);
  assert.deepEqual(multiBreakdown(a.plan, a.b, places).map((r) => r.item).slice(0, 4), ['Flight to Lisbon', 'Flight to Porto', 'Flight home', 'Bags (all flights)']);

  const b = run('self');
  const jb = multiJourneyRows(b.plan, b.b, config, airports, places);
  assert.match(jb.find((r) => r.day === 'Sun Mar 7').text, /Get to Porto on your own \(not in this plan\)\./);
  assert.ok(multiBreakdown(b.plan, b.b, places).some((r) => r.item === 'Lisbon to Porto' && r.amount === 'Not included (you arrange it)'));
  assert.equal(multiFlightGroups(b.plan, b.b, places, b.ctx).length, 2);
  assert.match(app, /if \(renderTripPlan\(key\)\) return; \/\/ trip model \(decision 122\): one presenter for every trip/);
});

// ---- AC110: the Book panel ------------------------------------------------------------------

test('AC110: (a) 5 rows, flights 1–3 then the stays, the five-parts lead; (b) self: 4 rows, the four-parts lead and "Not booked here"', () => {
  const a = run('flight');
  const p = multiBookPanel(a.plan, a.b, places, a.ctx);
  assert.deepEqual(p.rows.map((r) => r.step), ['1 · Flight to Lisbon', '2 · Flight to Porto', '3 · Flight home', '4 · Stay in Lisbon', '5 · Stay in Porto']);
  assert.equal(p.lead, "You book five parts on their own sites: the three flights first, then the two stays. Itinera doesn't take payment or hold a price.");
  assert.equal(p.note, 'Prices on each site can differ from what we saw. Book the flights first; if a price changed a lot, search again here before you book the stays.');
  assert.equal(p.not_booked, '');
  assert.match(p.rows[0].what.subs[0], /^Wed Mar 3, Seattle → Lisbon$/);
  assert.doesNotMatch(JSON.stringify(p), /package|bundle/i);
  const b = run('self');
  const pb = multiBookPanel(b.plan, b.b, places, b.ctx);
  assert.equal(pb.rows.length, 4);
  assert.equal(pb.lead, "You book four parts on their own sites: the two flights first, then the two stays. Itinera doesn't take payment or hold a price.");
  assert.equal(pb.not_booked, 'Not booked here: Lisbon to Porto on Sun Mar 7 (you arrange it).');
  assert.equal(multiBookPanel(run('ground').plan, run('ground').b, places, b.ctx).not_booked, 'Not booked here: Lisbon to Porto on Sun Mar 7 (train or bus).');
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
  assert.match(css, /\.book\.multi\.open\{max-height:min\(1100px,85vh\);overflow:auto\}/);
});

// ---- AC111: the switch off ------------------------------------------------------------------

test('AC111: with the switch off, a 2-city text gets AC4\'s result and the local backend searches nothing new', async () => {
  const off = parseTrip(TEXT, places, TODAY);
  assert.equal(isMultiCity(off), false);
  assert.equal(off.unsupported, 'destinations');
  const backend = localBackend({ places, airports, offers, config });
  assert.equal(isMultiCity((await backend.read(TEXT, TODAY)).brief), false);
  const on = localBackend({ places, airports, offers, config }, { multiCity: true });
  assert.equal(isMultiCity((await on.read(TEXT, TODAY)).brief), true);
  assert.equal(on.canSearch(brief('flight')).ok, true);
});

test('Polish 4 (P4-5): 2-city column heads say what differs from Lowest price; identical bags read "Same"', () => {
  const a = run('flight');
  const plans = a.result.plans;
  const t = multiComparisonTable(plans, a.ctx);
  assert.equal(t.columns[0].sub, '');
  const ids = (xs) => xs.map((x) => x.id).join('|');
  assert.ok(plans.length > 1);
  plans.slice(1).forEach((p, i) => {
    const f = ids(p.flights) !== ids(plans[0].flights);
    const s = ids(p.stays) !== ids(plans[0].stays);
    assert.equal(t.columns[i + 1].sub, f && s ? 'Other flights and stays' : f ? 'Other flights, same stays' : s ? 'Same flights, other stays' : '');
  });
  const bags = row(t, 'bags').cells;
  bags.slice(1).forEach((c) => {
    if (c.same) assert.deepEqual([c.main, c.sub], ['Same', '']);
    else assert.notEqual(`${c.main}|${c.sub}`, `${bags[0].main}|${bags[0].sub}`);
  });
});
