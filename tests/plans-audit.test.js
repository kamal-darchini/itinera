// Designer audit of the Plans page: one naming system (1), steady "See all" rows with a Compare tick (3),
// a compare that marks only what matters with deltas (4), and journeys per direction (5).
// Fixtures and synthetic offers only: no calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixTestHtml } from '../src/ui/app.js';
import { compareFlights, compareHotels, LONG_LAYOVER_MIN } from '../src/curation/compare.js';
import { journeyPerDirection, flightPicks } from '../src/curation/rank.js';
import { inPlansText, sectionChecked } from '../src/curation/mix.js';
import { SAMPLE_LABEL } from '../src/curation/labels.js';
import { config, places, airports, offers, NOW, runSample, makeBrief, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const DATA = { config, places, airports, offers };
const PICK_LABELS = ['Recommended', 'Cheapest', 'Fastest', 'Nonstop', 'Best times', 'Best value', 'Top rated', 'Closest'];

function fl(id, total, outMin, backMin, { stops = [1, 1], lay = [[], []], airline = 'United' } = {}) {
  const dir = (i, dep, arr, min) => ({ dep, arr, stops: stops[i], journey_min: min, layovers: lay[i], segments: [{ carrier: 'ZZ', airline, from: 'SEA', to: 'LIS' }], from: 'SEA', to: 'LIS' });
  return {
    id, total, failures: [], stops_max: Math.max(...stops), journey_total_min: outMin + backMin, airline, source: 'FareSite', price_type: 'cached',
    directions: [dir(0, '2027-03-12T10:00', '2027-03-13T08:00', outMin), dir(1, '2027-03-16T10:00', '2027-03-16T22:00', backMin)],
  };
}
const sugsOf = (h) => h.slice(h.indexOf('class="sugs"'), h.indexOf('</div>', h.indexOf('class="sugs"')));
const withoutSugs = (h) => h.replace(sugsOf(h), '');

test('audit 1: plan names only on the Suggested chips; cards and rows carry their own pick label and a quiet "In N suggested plans"', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const names = [...new Set(result.plans.map((p) => p.label))];
  assert.ok(names.length >= 2);
  const open = { open: true, sort: 'rec', filters: [], shown: 50 };
  const pages = [
    mixTestHtml(DATA, brief, result, (s) => { s.lists = { mixf: open }; }),
    mixTestHtml(DATA, brief, result, (s) => { s.step = 'hotel'; s.lists = { mixh: open }; }),
  ];
  for (const h of pages) {
    for (const n of names) assert.match(sugsOf(h), new RegExp(`>${n} · `), `${n} is a Suggested chip`);
    const rest = withoutSugs(h);
    for (const n of names.filter((x) => !PICK_LABELS.includes(x))) assert.doesNotMatch(rest, new RegExp(`>${n}<`), `"${n}" never labels a card or row`);
    // The terra .rec style is the Recommended pick label only.
    for (const m of rest.matchAll(/<span class="plab rec">([^<]+)<\/span>/g)) assert.equal(m[1], 'Recommended');
    assert.doesNotMatch(rest, /<span class="rec">/);
    // A card or row in suggested plans says so once, in ash.
    assert.match(rest, /<small class="minp">In (a suggested plan|\d suggested plans)<\/small>/);
    for (const m of rest.matchAll(/<span class="plab[^"]*">([^<]+)<\/span>/g)) assert.ok(PICK_LABELS.includes(m[1]), m[1]);
  }
  // List rows show the pick label of a flight that is a pick.
  const rows = pages[0].slice(pages[0].indexOf('aria-label="All flights"'));
  assert.match(rows, /class="mra"><span class="strong">[^<]+<\/span><span class="plabs"><span class="plab rec">Recommended<\/span>/);
  assert.equal(inPlansText([]), '');
  assert.equal(inPlansText(['Lowest price']), 'In a suggested plan');
  assert.equal(inPlansText(['Lowest price', 'More comfort']), 'In 2 suggested plans');
  assert.match(css, /\.minp\{display:block;color:var\(--ash\);font-size:var\(--fs-micro\)/);
});

test('audit 3: See all rows sit on fixed grid tracks; Compare is a 20 px tick in its own column, so ticking changes nothing else', () => {
  assert.match(css, /\.mrow\.frow\{display:grid;grid-template-columns:40px minmax\(7\.5rem,1fr\) minmax\(0,2fr\) minmax\(96px,6rem\) minmax\(104px,6\.5rem\) 56px;/); // roadmap #21: rem-safe, and scoped so the Plan page's .srow.frow keeps its own grid
  assert.match(css, /\.hrow\{display:grid;grid-template-columns:40px 64px minmax\(0,1fr\) minmax\(104px,6\.5rem\) 56px;/);
  assert.match(css, /\.mrow\.frow \.mrc\{grid-column:6;grid-row:1\}/);
  assert.match(css, /\.hrow \.mrc\{grid-column:5;grid-row:1\}/);
  assert.match(css, /\.mcmpx\{width:20px;height:20px;margin:0;accent-color:var\(--ink\)/);
  assert.match(css, /@media \(max-width:640px\)\{[\s\S]*\.hrow\{grid-template-columns:32px 56px minmax\(0,1fr\) 44px/);
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const open = { open: true, sort: 'rec', filters: [], shown: 50 };
  for (const [step, name] of [['flight', 'mixf'], ['hotel', 'mixh']]) {
    let ids = [];
    const h0 = mixTestHtml(DATA, brief, result, (s) => { s.step = step; s.lists = { [name]: open }; });
    const rowsOf = (h) => h.slice(h.indexOf(`id="${name}_list"`), h.indexOf('class="mixbar"'));
    for (const m of rowsOf(h0).matchAll(new RegExp(`data-cmp="${name}\\|row\\|([^"]+)"`, 'g'))) ids.push(m[1]);
    ids = ids.slice(0, 2);
    assert.equal(ids.length, 2, `${name}: rows have the tick`);
    const h1 = mixTestHtml(DATA, brief, result, (s) => { s.step = step; s.lists = { [name]: open }; s.cmp = { [name]: ids }; });
    // Ticking two rows only checks their boxes (and holds back the others); no text or column changes.
    const norm = (h) => rowsOf(h).replace(/ checked>/g, '>').replace(/ aria-disabled="true">/g, '>');
    assert.equal(norm(h1), norm(h0));
    assert.equal((rowsOf(h1).match(/data-cmp="[^"]+" checked>/g) || []).length, 2);
    // Each row's tick has a visually hidden "Compare <name>" label.
    assert.match(rowsOf(h0), /<label class="mcmpc mcmpr"><input class="mcmpx" type="checkbox" data-cmp="[^"]+"><span class="sr">Compare [^<]+<\/span><\/label>/);
  }
  // The tray above the bottom bar, sticky with it.
  assert.match(app, /const bar = `<div class="mixbar" role="region" aria-label="Your selection">\$\{compareTrayHtml\(st, cmpNames\)\}/);
  assert.match(css, /\.mcmptrays\{flex:1 1 100%/);
});

test('audit 4: compare marks only the differences that matter and prints the delta in the second column', () => {
  const ctx = { brief: makeBrief(), config, airports, now: NOW, sample: true };
  const a = fl('a', 1720, 900, 860, { lay: [[{ airport: 'EWR', minutes: 135 }], [{ airport: 'EWR', minutes: 90 }]], airline: 'United' });
  const b = fl('b', 1907, 880, 831, { stops: [1, 0], lay: [[{ airport: 'JFK', minutes: 250 }], []], airline: 'Delta' });
  const m = compareFlights(b, a, ctx);
  const row = (l) => m.rows.find((r) => r.label === l);
  assert.equal(row('Price').marked, true);
  assert.equal(row('Price').delta, '+$187');
  assert.equal(row('Journey').values[0], '15 h 00 m · 14 h 20 m', 'audit 5: per direction');
  assert.equal(row('Journey').delta, '−49 m');
  assert.equal(row('Back stops').marked, true);
  assert.equal(row('Out stops').marked, true, 'the via airport differs');
  assert.equal(row('Out times').differs, false);
  assert.equal(row('Airline').differs, true);
  assert.equal(row('Airline').marked, false, 'the airline differs but is not marked');
  assert.equal(row('Longest layover').marked, true, `a layover over ${LONG_LAYOVER_MIN / 60} h is marked`);
  assert.equal(row('Longest layover').values[1], '4 h 10 m at JFK');
  const short = compareFlights(a, fl('c', 1800, 900, 860, { lay: [[{ airport: 'JFK', minutes: 100 }], []], stops: [1, 0] }), ctx);
  assert.equal(short.rows.find((r) => r.label === 'Longest layover').marked, false, 'short layovers are not marked');
  for (const r of m.rows) if (!r.differs) assert.equal(r.delta, '');
  // Hotels: price, class, rating, walk and cancellation are marked when they differ; the area is not.
  const st = (id, total, stars, score, walk, free, area) => ({ id, name: `Hotel ${id}`, total, nights: 4, stars, area, review: { score10: score, count: 300 }, minutes_to_anchor: walk, walk_min: walk, anchor_mode: 'walk', cancellation: { free }, failures: [], source: 'S' });
  const h1 = st('x', 800, 4, 8.6, 12, false, 'Baixa');
  const h2 = st('y', 950, 5, 9.1, 6, true, 'Chiado');
  const hm = compareHotels(h2, h1, { anchor: 'Chiado', place: 'Lisbon', priced: [{ total: 950, price: '$950', nights: 4 }, { total: 800, price: '$800', nights: 4 }] });
  const hr = (l) => hm.rows.find((r) => r.label === l);
  assert.deepEqual(['Price for the stay', 'Class', 'Rating', 'Walk or transit', 'Cancellation'].map((l) => hr(l).marked), [true, true, true, true, true]);
  assert.equal(hr('Area').marked, false);
  assert.equal(hr('Price for the stay').delta, '+$150');
  assert.equal(hr('Class').delta, '+1★');
  assert.equal(hr('Rating').delta, '+0.5');
  assert.equal(hr('Walk or transit').delta, '−6 min');
  // The panel marks rows by `marked` and prints the delta after the second value.
  const fn = app.slice(app.indexOf('function comparePanelHtml('), app.indexOf('function compareTrayHtml('));
  assert.match(fn, /r\.marked \? ' class="dif"' : ''/);
  assert.match(fn, /i === 1 && r\.delta \? ` <span class="mcmpdl num">/);
});

test('audit 5: journeys per direction on cards, rows and reasons; sorting may still use the sum', () => {
  const f = fl('a', 900, 980, 1039);
  assert.equal(journeyPerDirection(f), '16 h 20 m · 17 h 19 m');
  const brief = makeBrief();
  const p = flightPicks([fl('a', 900, 500, 500), fl('b', 1300, 700, 700, { stops: [0, 0] }), fl('c', 1100, 800, 800, { stops: [1, 0] })], brief).picks;
  assert.equal(p[0].reason, 'Lowest total and the shortest journey · 1 stop each way');
  assert.equal(p[1].reason, 'Nonstop both ways · $400 more than Cheapest');
  for (const x of p) assert.doesNotMatch(x.reason, /out and back/);
  const { brief: b2, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const h = mixTestHtml(DATA, b2, result, (s) => { s.lists = { mixf: { open: true, sort: 'duration', filters: [], shown: 50 } }; });
  assert.doesNotMatch(h, /out and back/);
  const rows = [...h.matchAll(/<span class="mrj num" aria-label="Journey ([^"]+)">((?:<span class="mrjl">[^<]+<\/span>)+)<\/span>/g)];
  assert.ok(rows.length >= 3);
  for (const [, label, spans] of rows) {
    const per = [...spans.matchAll(/<span class="mrjl">([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.equal(per.length, 2, 'out and back, each its own line');
    assert.equal(label, per.join(' · '));
  }
  assert.doesNotMatch(h, /<small>total<\/small><\/span>\s*<span class="mrp/, 'no summed journey column');
});

test('audit 7: one "Checked" line per section (providers in the tooltip), no per-card source badge on Plans', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const h = mixTestHtml(DATA, brief, result);
  assert.doesNotMatch(h, /class="pbadge"/);
  assert.match(h, new RegExp(`<p class="small ash mchk" title="Sample prices from [^"]+">${SAMPLE_LABEL}</p>`));
  const hh = mixTestHtml(DATA, brief, result, (s) => { s.step = 'hotel'; });
  assert.match(hh, /<p class="small ash mwin">[^<]+ <span class="mchk" title="Sample prices from [^"]+">· Sample data, not real prices<\/span><\/p>/);
  const live = (min, type = 'live_quote') => ({ total: 100, source: 'LiteAPI', price_type: type, kind: 'stay', retrieved_at: new Date(NOW - min * 60000).toISOString() });
  const c = { now: NOW, config, sample: false };
  assert.deepEqual(sectionChecked([live(30), live(120)], c), { text: 'Checked 2 h ago', title: 'Prices from LiteAPI (live)' });
  assert.equal(sectionChecked([live(5)], c).text, 'Checked 5 min ago');
  assert.equal(sectionChecked([], c).text, '');
  // The subtitle no longer repeats the trip (the chips say it) or "lowest price first".
  assert.match(app, /return `Each plan is one flight and one stay\.\$\{r\.closest \? ' Closest first\.' : ''\}`;/);
  assert.match(css, /\.studio\{width:100%;max-width:1120px;margin-inline:auto;padding-inline:var\(--gutter\)\}/);
  assert.match(css, /@media \(max-width:600px\)\{:root\{--gutter:16px\}\}/);
  assert.match(css, /\.rail \.edit,\.copylink\{align-items:center;min-height:44px\}/);
  // Radios: 22 px, a 1.5 px ring; selected an ink dot in a 2 px ink ring; on photos a 32 px scrim.
  assert.match(css, /\.mradio\{appearance:none;[^}]*width:22px;height:22px;[^}]*box-shadow:inset 0 0 0 1\.5px var\(--ash\)/); // roadmap #21: a 3:1 ring
  assert.match(css, /\.mradio:checked\{background:var\(--ink\);box-shadow:inset 0 0 0 2px var\(--ink\),inset 0 0 0 6px var\(--sheet\)/);
  assert.match(css, /\.hcard \.mrw\{[^}]*width:32px;height:32px;/);
});
