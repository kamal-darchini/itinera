// Loop 6 (UI), from the Designer's specs in docs/design/loops-4-5.md:
// L4-D3 the Book panel says what happens, L4-D8 why this plan on the Plan page,
// L4-D12 a one-line flight summary per direction on phones.
// The PM's ACs will follow; these tests follow the design's own "Accept" lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bookPanel, flightSummaryLines, whyText, BOOK_LEAD, BOOK_PANEL_NOTE } from '../src/curation/present.js';
import { bannedWords } from '../src/curation/labels.js';
import { config, airports, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const lisbon = () => runSample(LISBON_TEXT, LISBON_DATES);
const live = (ctx) => ({ brief: ctx.brief, config, now: NOW, sample: false });

// ---- L4-D3: the Book panel ---------------------------------------------------------------

test('L4-D3: Step · What · We saw · Link, flight first; prices with their age; each link says what it opens', () => {
  const { result, ctx } = lisbon();
  const fastest = bookPanel(result.plans[1], live(ctx)); // live-quote flight with an item page, cached stay
  assert.equal(fastest.lead, "You book two parts on two sites: the flight first, then the stay. Itinera doesn't take payment or hold a price.");
  assert.equal(fastest.note, 'Prices on each site can differ from what we saw. Check the flight first; if its price changed a lot, search again here before you book the stay.');
  const [f, s] = fastest.rows;
  assert.deepEqual([f.step, s.step], ['1 · Flight', '2 · Stay']);
  assert.equal(f.what.main, 'Air Canada · AC 542, AC 1252');
  assert.deepEqual(f.what.subs, ['Out Mon Oct 4 · back Mon Oct 11']);
  assert.equal(f.saw.main, `$${result.plans[1].flight.total.toLocaleString('en-US')} for 2`);
  assert.equal(f.saw.subs[0], 'Checked live 12 min ago');
  assert.deepEqual([f.link.text, f.hint], ['Book on FareSite', 'Opens this flight']);
  assert.equal(s.what.main, 'Casa Graça');
  assert.match(s.what.subs[0], /^Oct 5 – 11 · /);
  assert.equal(s.saw.main, `$${result.plans[1].stay.total.toLocaleString('en-US')} · 6 nights`);
  assert.equal(s.saw.subs[0], 'Seen 2 h ago · may have changed');
  assert.deepEqual([s.link.text, s.hint], ['Search on StaySite', 'Opens a search for your dates; look for Casa Graça']);

  // Lowest price: a cached flight → a search, with the flight number and time to look for; estimated bags said.
  const low = bookPanel(result.plans[0], live(ctx));
  assert.deepEqual([low.rows[0].link.text, low.rows[0].hint], ['Search on FareSite', 'Opens a search for your dates; look for UA 1288 at 7:05 am']);
  assert.deepEqual(low.rows[0].saw.subs, ['Seen 3 h ago · may have changed', 'Includes about $280 for bags, paid to the airline']);
  // Sample mode says so instead of an age.
  assert.equal(bookPanel(result.plans[0], ctx).rows[0].saw.subs[0], 'Sample data');
  // §4: no live-price words on cached prices; never "package"/"bundle".
  assert.deepEqual(bannedWords(JSON.stringify(low), 'cached'), []);
  assert.deepEqual(bannedWords(`${BOOK_LEAD} ${BOOK_PANEL_NOTE}`, 'cached'), []);
});

test('L4-D3: an estimated price reads "Our estimate, not a live price"; a test-mode stay keeps "No booking link (test mode)"; Loop 4 "Ask … before you book" stays with the stay', () => {
  const r0 = lisbon();
  const estPlan = { ...r0.result.plans[0], flight: { ...r0.result.plans[0].flight, price_type: 'estimate' } };
  assert.equal(bookPanel(estPlan, live(r0.ctx)).rows[0].saw.subs[0], 'Our estimate, not a live price');
  const { result, ctx } = lisbon();
  const plan = { ...result.plans[0], stay: { ...result.plans[0].stay, unconfirmed: ['pets'], item_url: 'missing', search_url: 'missing' } };
  const p = bookPanel(plan, live(ctx));
  assert.match(p.rows[1].what.subs.at(-1), /^Ask Casa Graça about pets before you book\.$/);
  assert.equal(p.rows[1].link, null);
  assert.equal(p.rows[1].no_link, 'No booking link (test mode)');
  // The page renders the panel as a 4-column stacked table, the "Book →" label unchanged.
  assert.match(app, /<th scope="col">Step<\/th><th scope="col">What<\/th><th scope="col">We saw<\/th><th scope="col" class="r">Link<\/th>/);
  assert.match(app, /data-l="What"/);
  assert.match(app, /'Close' : 'Book →'/);
});

// ---- L4-D8: why this plan, on the Plan page ----------------------------------------------

test('L4-D8: the Plan page repeats why this plan exists under the R13 pill, and hides it after a swap', () => {
  assert.match(app, /\$\{headerLabel === plan\.label \? `<p class="pwhy">\$\{esc\(whyText\(plan, b, DATA\.airports\)\)\}<\/p>` : ''\}/);
  const { result, ctx } = lisbon();
  assert.equal(whyText(result.plans[0], ctx.brief, airports), 'Lowest total. Trade-off: 1 stop, 4 h 15 m in Newark; about 14 min walk to Chiado.');
});

// ---- L4-D12: phone flight summary ---------------------------------------------------------

test('L4-D12: one line per direction: "Out · day · dep → arr (+1) · stops, city layover · journey"', () => {
  const { result } = lisbon();
  const f = result.plans[0].flight;
  const [out, back] = flightSummaryLines(f, airports);
  assert.equal(out, 'Out · Mon Oct 4 · 7:05 am → 8:15 am (+1) · 1 stop, Newark 4 h 15 m · 17 h 10 m');
  assert.match(back, /^Back · Mon Oct 11 · 10:40 am → 7:50 pm · 1 stop, \S.* · 17 h 10 m$/);
  // Nonstop, one way.
  const d = f.directions[0];
  const one = { ...f, directions: [{ ...d, stops: 0, layovers: [] }] };
  assert.deepEqual(flightSummaryLines(one, airports), ['Out · Mon Oct 4 · 7:05 am → 8:15 am (+1) · Nonstop · 17 h 10 m']);
  // Phones only; the table stays (decision #15) and its hint is for comparing alternatives.
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
  assert.match(css, /\.fsum\{display:none\}\n@media \(max-width:640px\)\{\n  \.fsum\{display:block/);
  assert.match(css, /#fHint\{display:none\}\n  #fHint\.alts\{display:block\}/);
  assert.match(app, /'Swipe the table to compare flights →'/);
});
