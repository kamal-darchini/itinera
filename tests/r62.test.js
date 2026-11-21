// R62 (decision #56, AC127–AC129): the Plan page flight table reads as a
// timeline: Depart · Arrive at the connection · Layover · Depart · Arrive.
// Plus two bugs seen live: the return direction named with the outbound's
// airline, and the plan subline naming a street instead of the hotel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flightTimeline, flightTable, stayTable, stayFacts, directionAirline, offerAirline, staySubline, bookPanel } from '../src/curation/present.js';
import { normalizeFlight } from '../src/curation/normalize.js';
import { swapPart, swapOptions } from '../src/curation/pick.js';
import { config, airports, NOW, makeBrief, seg, rawFlight, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

const brief = makeBrief({ dates: { start: '2027-02-24', end: '2027-03-03', nights: 7, mark: 'read' } });
const ctx = { brief, config, baseConfig: config, airports, now: NOW, sample: false };
const ua = (no, extra = {}) => ({ carrier: 'UA', airline: 'United', flight_no: `UA ${no}`, ...extra });

/** AC127's plan: SEA 7:05 am Wed Feb 24 → EWR 3:15 pm (UA 1288), 4 h 15 m, EWR 7:30 pm → LIS 8:15 am Thu (UA 64); back nonstop. */
function ac127Raw(over = {}) {
  return rawFlight('ac127', [
    { segments: [
      seg('SEA', '2027-02-24T07:05', '-08:00', 'EWR', '2027-02-24T15:15', '-05:00', ua(1288)),
      seg('EWR', '2027-02-24T19:30', '-05:00', 'LIS', '2027-02-25T08:15', '+00:00', ua(64)),
    ] },
    { segments: [seg('LIS', '2027-03-03T11:00', '+00:00', 'EWR', '2027-03-03T14:10', '-05:00', ua(65))] },
  ], over);
}
const norm = (raw) => normalizeFlight(raw, brief, config, airports);

test('AC127: the Out table has 5 rows in order, each Depart/Arrive with its day; the Back nonstop has 2', () => {
  const tl = flightTimeline(norm(ac127Raw()), ctx);
  const [out, back] = tl.directions;
  assert.equal(out.caption, 'Out · Seattle → Lisbon · 17 h 10 m, 1 stop');
  const rows = out.rows.map((r) => [r.step, r.when, r.airport, r.details]);
  assert.deepEqual(rows, [
    ['Depart', 'Wed Feb 24 · 7:05 am', 'Seattle (SEA)', 'United UA 1288 · 5 h 10 m flight'],
    ['Arrive', 'Wed Feb 24 · 3:15 pm', 'Newark (EWR)', ''],
    ['Layover', '4 h 15 m', 'Newark (EWR)', ''],
    ['Depart', 'Wed Feb 24 · 7:30 pm', 'Newark (EWR)', 'United UA 64 · 7 h 45 m flight'],
    ['Arrive', 'Thu Feb 25 · 8:15 am', 'Lisbon (LIS)', ''],
  ]);
  assert.equal(back.rows.length, 2);
  assert.match(back.caption, /^Back · Lisbon → Newark · \S.*, nonstop$/);
  for (const r of [...out.rows, ...back.rows].filter((x) => x.kind !== 'layover')) assert.match(r.when, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2} · \d{1,2}:\d{2} (am|pm)$/);
});

test('AC128: layover notes for a terminal change, an airport change, an overnight wait and a relaxed F3', () => {
  const twoLegs = (a, b, layover) => norm(rawFlight('x', [{ segments: [a, b], ...(layover ? { layovers: [layover] } : {}) }]));
  const lay = (f) => f.directions[0].rows.find((r) => r.step === 'Layover');
  // (a) terminal change, from the terminals the source gives.
  const a = flightTimeline(twoLegs(
    seg('SEA', '2027-02-24T07:05', '-08:00', 'EWR', '2027-02-24T15:15', '-05:00', ua(1288, { arr_terminal: 'A' })),
    seg('EWR', '2027-02-24T17:30', '-05:00', 'LIS', '2027-02-25T06:15', '+00:00', ua(64, { dep_terminal: 'C' }))), ctx);
  assert.equal(lay(a).details, 'change terminals');
  assert.equal(a.directions[0].rows[1].terminal, 'Terminal A');
  // (b) airport change JFK → EWR.
  const b = flightTimeline(twoLegs(
    seg('SEA', '2027-02-24T07:05', '-08:00', 'JFK', '2027-02-24T15:15', '-05:00', ua(1288)),
    seg('EWR', '2027-02-24T19:30', '-05:00', 'LIS', '2027-02-25T08:15', '+00:00', ua(64))), ctx);
  assert.equal(lay(b).details, 'change airports: JFK → EWR');
  // (c) a layover past midnight: "overnight", and the next Depart shows the new day.
  const c2 = flightTimeline(twoLegs(
    seg('SEA', '2027-02-24T13:00', '-08:00', 'EWR', '2027-02-24T21:10', '-05:00', ua(1288)),
    seg('EWR', '2027-02-25T01:30', '-05:00', 'LIS', '2027-02-25T13:15', '+00:00', ua(64))), ctx);
  assert.equal(lay(c2).details, 'overnight');
  assert.equal(c2.directions[0].rows[3].when, 'Thu Feb 25 · 1:30 am');
  // (d) 5 h 25 m after "Allow connections up to 6 h": measured against the default 5 h.
  const relaxed = JSON.parse(JSON.stringify(config));
  relaxed.flight_checks.F3_max_layover_min = 360;
  const d = flightTimeline(twoLegs(
    seg('SEA', '2027-02-24T07:05', '-08:00', 'EWR', '2027-02-24T15:15', '-05:00', ua(1288)),
    seg('EWR', '2027-02-24T20:40', '-05:00', 'LIS', '2027-02-25T09:25', '+00:00', ua(64))), { ...ctx, config: relaxed });
  assert.equal(lay(d).when, '5 h 25 m');
  assert.equal(lay(d).details, 'longer than our usual 5 h');
  // A connection within the default limit carries no note.
  assert.equal(lay(flightTimeline(norm(ac127Raw()), ctx)).details, '');
});

test('R62: a cached fare that lists only the stop count says so instead of inventing a connection', () => {
  const f = norm(rawFlight('tp', [{ stops: 1, connections_known: false, segments: [seg('SEA', '2027-02-24T07:05', '-08:00', 'LIS', '2027-02-25T08:15', '+00:00', { carrier: 'TP', airline: 'TP', flight_no: 'TP 1' })] }]));
  const rows = flightTimeline(f, ctx).directions[0].rows;
  assert.deepEqual(rows.map((r) => r.step), ['Depart', 'Stop', 'Arrive']);
  assert.equal(rows[0].details, 'TP 1');
  assert.match(rows[1].details, /^1 stop; FareSite doesn't list the connection$/);
});

test('Bug fix (R62): each direction names its own airline, and "mixed airlines" when mixed', () => {
  const af = (no) => ({ carrier: 'AF', airline: 'Air France', flight_no: `AF ${no}` });
  const dl = (no) => ({ carrier: 'DL', airline: 'Delta', flight_no: `DL ${no}` });
  const raw = rawFlight('afdl', [
    { segments: [seg('SEA', '2027-02-24T13:00', '-08:00', 'CDG', '2027-02-25T08:30', '+01:00', af(339)), seg('CDG', '2027-02-25T10:30', '+01:00', 'LIS', '2027-02-25T12:10', '+00:00', af(1024))] },
    { segments: [seg('LIS', '2027-03-03T10:00', '+00:00', 'JFK', '2027-03-03T13:00', '-05:00', dl(273)), seg('JFK', '2027-03-03T16:00', '-05:00', 'SEA', '2027-03-03T19:30', '-08:00', dl(740))] },
  ]);
  const f = norm(raw);
  const plan = { flight: f };
  assert.deepEqual(flightTable(plan, [plan], ctx).current.directions.map((d) => d.airline), ['Air France', 'Delta']);
  assert.deepEqual(flightTimeline(f, ctx).directions.map((d) => d.airline), ['Air France', 'Delta']);
  assert.equal(offerAirline(f), 'mixed airlines');
  const mixed = norm(rawFlight('mx', [{ segments: [seg('SEA', '2027-02-24T13:00', '-08:00', 'JFK', '2027-02-24T21:00', '-05:00', dl(1)), seg('JFK', '2027-02-24T23:00', '-05:00', 'LIS', '2027-02-25T10:30', '+00:00', af(2))] }]));
  assert.equal(directionAirline(mixed.directions[0]), 'mixed airlines');
  // The Depart rows still name each flight's airline.
  assert.deepEqual(flightTimeline(mixed, ctx).directions[0].rows.filter((r) => r.kind === 'depart').map((r) => r.details.split(' · ')[0]), ['Delta DL 1', 'Air France AF 2']);
});

test('Bug fix (R62): the plan subline names the hotel, not its street', () => {
  const stay = { name: 'My Story Hotel Tejo', area: 'Rua dos Condes de Monsanto 2', nights: 6, check_in_date: '2027-02-21', check_out_date: '2027-02-27' };
  assert.equal(staySubline(stay), '6 nights at My Story Hotel Tejo, Feb 21 – 27');
  assert.equal(staySubline({ ...stay, nights: 1, check_out_date: '2027-02-22' }), '1 night at My Story Hotel Tejo, Feb 21 – 22');
  // Polish 4 (P4-2): the header is now the trip strip; its Stay cell names the hotel, never its area.
  assert.match(app, /\{ dt: 'Stay', dd: plan\.stay\.name, small: st\.sub \|\| '' \}/);
  assert.doesNotMatch(app, /stay\.area/);
  assert.doesNotMatch(app, /nights in \$\{esc\(plan\.stay\.area\)\}/);
});

test('AC129: fare, bags, price checked and "View on" sit under the timeline; other plans\' flights keep Choose and a swap redraws the timeline', () => {
  const { result, ctx: c } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const ft = flightTable(plan, result.plans, c);
  assert.ok(ft.timeline.directions.length >= 1);
  assert.ok(ft.current.fare.main && ft.current.bags.main && ft.current.source.main);
  // Page order: timeline → facts → "Flights from your other plans" with Choose.
  const flightSect = app.slice(app.indexOf('<h4>Flight</h4>'), app.indexOf('<h4>Stay</h4>'));
  // Polish 1 (P1-7): no separate phone summary; the timeline is the summary.
  assert.doesNotMatch(flightSect, /class="fsum"/);
  const order = ['timelineHtml(ft.timeline)', 'flightFactsHtml(ft.current, n)', 'Flights from your other plans', 'flightAltHtml(o, n)'];
  const at = order.map((x) => flightSect.indexOf(x));
  assert.ok(at.every((i) => i >= 0), `missing: ${order.filter((x, i) => at[i] < 0)}`);
  assert.deepEqual([...at].sort((x, y) => x - y), at);
  assert.match(app, /<dt>Fare for \$\{esc\(String\(n\)\)\}<\/dt>/);
  assert.match(app, /<dt>Bags<\/dt>/);
  assert.match(app, /<dt>Price checked<\/dt><dd>\$\{sourceCell\(body\.source\)\}<\/dd>/);
  // Decision #65: one horizontal line per direction (an ordered list of nodes, arrows and gaps), not a table.
  assert.match(app, /\$\{lineHtml\(d\.line, d\.caption\)\}/);
  assert.doesNotMatch(app, /<table class="tbl tl">/);
  // Choose: the other plans' flights still offer it, and choosing one redraws the timeline with the new flight.
  const opts = swapOptions(plan, result.plans, 'flight', result.staysFor);
  assert.ok(opts.length > 0 && ft.others.length === opts.length);
  assert.ok(ft.others.every((o) => o.fare.choosable));
  // #65: short rows (airline and stops · times · journey · fare · Choose); Details opens the flight's own line. No swipe table.
  assert.ok(ft.others.every((o) => o.timeline.directions.length === o.directions.length && o.directions.every((d) => /^(nonstop|\d stops? via .+)$/.test(d.via))));
  assert.match(app, /<details class="sdet"><summary class="ul">Details<\/summary>\$\{timelineHtml\(body\.timeline\)\}\$\{flightFactsHtml\(body, n\)\}<\/details>/);
  assert.doesNotMatch(app, /aria-label="Flights from your other plans, scrollable"/);
  const next = swapPart(plan, 'flight', opts[0].offer, c.brief, result.plans[0].total, result.staysFor);
  assert.notDeepEqual(flightTable(next, result.plans, c).timeline, ft.timeline);
  assert.notEqual(next.total, plan.total);
  // Phones: the line becomes a vertical list (no sideways swipe) and the "View on" link is a 44 px tap.
  assert.match(css, /@media \(max-width:640px\)\{\n  \.tline\{display:block\}/);
  assert.match(css, /\.ffacts \.ext,\.sg \.ext\{display:inline-flex;align-items:center;min-height:44px\}/);
  // The Book panel names the airline the same way (mixed when out and back differ).
  assert.match(bookPanel(plan, c).rows[0].what.main, /^\S.* · UA 1288, UA 64$/);
});

// ---- Decision #65 (Kamal round 5): horizontal flight line, stay fact sheet ----------------

test('#65: AC127 as one horizontal line: SEA → UA 1288 → EWR (layover, departs 7:30 pm) → UA 64 → LIS, each node with its day', () => {
  const [out, back] = flightTimeline(norm(ac127Raw()), ctx).directions;
  const shape = out.line.map((x) => (x.kind === 'node' ? `${x.code} ${x.time} ${x.day}` : x.kind === 'seg' ? `${x.flight}, ${x.dur}` : `layover ${x.dur}`));
  assert.deepEqual(shape, [
    'SEA 7:05 am Wed Feb 24', 'United UA 1288, 5 h 10 m', 'EWR 3:15 pm Wed Feb 24', 'layover 4 h 15 m', 'United UA 64, 7 h 45 m', 'LIS 8:15 am Thu Feb 25',
  ]);
  assert.deepEqual(out.line[2].dep, { time: '7:30 pm', plus: 0, day: 'Wed Feb 24', terminal: '' });
  assert.equal(out.line[5].plus, 1); // Kamal round 10: LIS 8:15 am lands the next day (+1)
  assert.equal(out.line[2].city, 'Newark');
  assert.deepEqual(back.line.map((x) => x.kind), ['node', 'seg', 'node']);
});

test('#65: the line keeps the warnings: an airport change gets its own node; the cached fare says what it doesn\'t list', () => {
  const f = norm(rawFlight('x', [{ segments: [
    seg('SEA', '2027-02-24T07:05', '-08:00', 'JFK', '2027-02-24T15:15', '-05:00', ua(1288)),
    seg('EWR', '2027-02-24T19:30', '-05:00', 'LIS', '2027-02-25T08:15', '+00:00', ua(64))] }]));
  const line = flightTimeline(f, ctx).directions[0].line;
  assert.deepEqual(line.map((x) => x.code || x.kind), ['SEA', 'seg', 'JFK', 'gap', 'EWR', 'seg', 'LIS']);
  assert.deepEqual(line[3].notes, ['change airports: JFK → EWR']);
  const cached = norm(rawFlight('tp', [{ stops: 1, connections_known: false, segments: [seg('SEA', '2027-02-24T07:05', '-08:00', 'LIS', '2027-02-25T08:15', '+00:00', { carrier: 'TP', airline: 'TP', flight_no: 'TP 1' })] }]));
  const s1 = flightTimeline(cached, ctx).directions[0].line[1];
  assert.deepEqual([s1.flight, s1.dur], ['TP 1', '']);
  assert.match(s1.note, /^1 stop; FareSite doesn't list the connection$/);
});

test('#65: the stay is a grouped fact sheet with every fact and honesty label of the old 9-column row', () => {
  const { result, ctx: c } = runSample(LISBON_TEXT, LISBON_DATES);
  const st = stayTable(result.plans[0], result.plans, c);
  const groups = stayFacts(st.current, st.headers[3], st.headers[st.headers.length - 1]);
  // Decision #71: five groups side by side; the name heads the stay (with its photo), check-in and check-out join Room.
  assert.deepEqual(groups.map((g) => g.group), ['Ratings', 'Location', 'Room', 'Cancellation', 'Price']);
  const labels = groups.flatMap((g) => g.items.map((x) => x.label)).filter((l) => l !== 'Check-in' && l !== 'Check-out');
  // Same facts as the old column heads (Cancellation -> Free cancellation; the name is the stay's header).
  const RENAMED = { 'Free cancellation': 'Cancellation' };
  assert.deepEqual([...labels.map((l) => RENAMED[l] || l), 'Stay'].sort(), [...st.headers].sort());
  assert.match(app, /\$\{stayHeadHtml\(st\.current, cityName\(b\.destination\.value\)\)\}/); // decision #72: + the city for the Maps link
  const flat = JSON.stringify(groups);
  for (const v of [st.current.to_anchor.sub, st.current.class_cell.sub, st.current.source.main, st.current.source.sub, st.current.total.sub].filter(Boolean)) assert.ok(flat.includes(JSON.stringify(v).slice(1, -1)), v);
  assert.match(st.current.to_anchor.sub, /our estimate/);
  // The page: fact sheet for the plan's stay, short rows with Choose and Details for the others; no stay table.
  assert.match(app, /\$\{stayFactsHtml\(stayFacts\(st\.current, st\.headers\[3\], st\.headers\[st\.headers\.length - 1\]\)\)\}/);
  assert.match(app, /data-choose="stay:\$\{esc\(row\.id\)\}">Choose<\/button>/);
  assert.match(app, /<details class="sdet"><summary class="ul">Details<\/summary>/);
  assert.doesNotMatch(app, /aria-label="Stays, scrollable"/);
  assert.match(css, /\.sg dl > div\{display:grid;grid-template-columns:120px minmax\(0,1fr\)/);
  assert.match(css, /\.sdet summary\{min-height:44px/);
});

// ---- R62 follow-up (PL review of rev 00023) ---------------------------------------

test('Follow-up 1: the Plans comparison Flight cell names the offer\'s own airline(s), "mixed airlines" when mixed', async () => {
  const { comparisonTable } = await import('../src/curation/present.js');
  const { curate, rawStay, nonstop } = await import('./helpers.js');
  const af = { carrier: 'AF', airline: 'Air France', flight_no: 'AF 1' };
  const dl = { carrier: 'DL', airline: 'Delta', flight_no: 'DL 2' };
  const b = makeBrief();
  const mixed = rawFlight('mx', [
    { segments: [seg('SEA', '2027-03-12T10:00', '-08:00', 'BOS', '2027-03-12T18:30', '-05:00', af)] },
    { segments: [seg('BOS', '2027-03-16T10:00', '-04:00', 'SEA', '2027-03-16T13:30', '-07:00', dl)] },
  ]);
  const r = curate(b, [mixed], [rawStay('s1')]);
  const cell = comparisonTable(r.plans, { ...ctx, brief: b }).rows.find((x) => x.id === 'flight').cells[0];
  assert.equal(cell.main, 'Mixed airlines, nonstop'); // Polish 5: capitalized at the start of the cell
  const one = curate(b, [nonstop('one')], [rawStay('s1')]);
  assert.equal(comparisonTable(one.plans, { ...ctx, brief: b }).rows.find((x) => x.id === 'flight').cells[0].main, 'Test Air, nonstop');
});

test('Follow-up 2: with Walkable on, the comparison Stay cell leads with the walk ("9 min walk to Chiado")', async () => {
  const { comparisonTable } = await import('../src/curation/present.js');
  const { curate, rawStay, nonstop } = await import('./helpers.js');
  const stay = rawStay('eden', { name: 'VIP Executive Eden Aparthotel', to_anchor: { walk_min: 9, transit_min: 7 } });
  const walk = makeBrief({ toggles: { walkable: { on: true, mark: 'read' } } });
  const r = curate(walk, [nonstop('f1')], [stay]);
  const cell = comparisonTable(r.plans, { ...ctx, brief: walk }).rows.find((x) => x.id === 'stay').cells[0];
  assert.deepEqual([cell.main, cell.sub], ['VIP Executive Eden Aparthotel', 'about 9 min walk to Chiado']);
  // Walkable off: the quicker of walk and transit, as before.
  const off = makeBrief();
  const r2 = curate(off, [nonstop('f1')], [stay]);
  assert.equal(comparisonTable(r2.plans, { ...ctx, brief: off }).rows.find((x) => x.id === 'stay').cells[0].sub, 'about 7 min by transit to Chiado');
});

test('Follow-up 3: the landing row uses our transfer estimate, or says the time isn\'t known without assuming a taxi', async () => {
  const { journeyRows } = await import('../src/curation/journey.js');
  const { curate, rawStay, nonstop } = await import('./helpers.js');
  const b = makeBrief();
  const land = (over) => journeyRows(curate(b, [nonstop('f1')], [rawStay('s1', { name: 'Casa X', ...over })]).plans[0], b, config, airports).find((x) => x.text.startsWith('Land in')).text;
  assert.match(land({ airport_transfer_min: 25 }), /^Land in Boston\. Taxi to Casa X, about 25 min \(estimate\)\./);
  assert.match(land({ airport_transfer_min: null }), /^Land in Boston\. Taxi or train to Casa X \(time not known\)\./);
});
