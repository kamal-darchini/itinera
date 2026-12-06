// Loop 6 (spec §2.8 R40–R43, AC84–AC90; Designer L4-D3, L4-D8, L4-D12; PM-9):
// the Book panel says what happens, why on the Plan page, a phone flight
// summary, and a refundable rate at the same hotel is stated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bookPanel, flightSummaryLines, whyText, BOOK_LEAD, BOOK_PANEL_NOTE, comparisonTable, stayTable, refundableAtSameHotel,
  fewerLine,
} from '../src/curation/present.js';
import { normalizeStay } from '../src/curation/normalize.js';
import { bannedWords } from '../src/curation/labels.js';
import { config, airports, NOW, makeBrief, rawStay, nonstop, curate, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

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
  // G1 (review 5): a stay with no booking link still goes to the hotel (a web search for it), never a dead end.
  assert.equal(p.rows[1].link.text, 'Book with the hotel');
  assert.match(p.rows[1].hint, /^Opens a web search for Casa Graça; book .+ on the hotel's own site$/);
  assert.equal(p.rows[1].no_link, '');
  // Roadmap #15: the page renders one hand-off block per part (it replaced the 4-column table), the "Book →" label unchanged.
  assert.match(app, /<section class="hoff">/);
  assert.match(app, /esc\(HANDOFF_NO_LINK_TEXT\)/); // Designer audit: the page says "Booking link not available yet"
  assert.match(app, /aria-controls="book">Book →<\/button>/); // Designer audit: Close is the drawer's × now
});

// ---- L4-D8: why this plan, on the Plan page ----------------------------------------------

test('L4-D8: the Plan page repeats why this plan exists under the R13 pill, and hides it after a swap', () => {
  assert.match(app, /\$\{headerLabel === plan\.label \? `<p class="pwhy">\$\{nwText\(whyText\(plan, b, DATA\.airports\)\)\}<\/p>` : ''\}/);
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
  // Polish 1 (P1-7): the page no longer renders these lines; the timeline is the phone summary.
  assert.doesNotMatch(app, /class="fsum"/);
  // #65: the other plans' flights are short rows now, so there is no swipe hint.
  assert.doesNotMatch(app, /Swipe the table to compare flights/);
});

// ---- AC84–AC86: the Book panel, against the PM's cases (R40) -----------------------------

const T2 = 'Seattle to Lisbon, Feb 24 to Feb 27 2027, 1 adult, premium economy flight';

test('AC84: T2 sample, Fastest: the lead, "1 · Flight" / "2 · Stay", What / We saw / Link, "look for Miradouro Suites", the note', () => {
  const { result, ctx } = runSample(T2, null);
  const fastest = result.plans.find((p) => p.key === 'fastest');
  const p = bookPanel(fastest, live(ctx));
  assert.equal(p.lead, BOOK_LEAD);
  assert.deepEqual(p.rows.map((r) => r.step), ['1 · Flight', '2 · Stay']);
  assert.match(p.rows[0].what.main, /^Air Canada · AC \d+/);
  assert.equal(p.rows[0].what.subs[0], 'Out Wed Feb 24 · back Sat Feb 27');
  assert.match(p.rows[0].saw.main, /^\$[\d,]+ for 1$/);
  assert.match(p.rows[0].saw.subs[0], /^Checked live \d+ (min|h) ago/);
  assert.equal(p.rows[1].what.main, 'Miradouro Suites');
  assert.match(p.rows[1].what.subs[0], /^Feb 2\d – 27 · /);
  assert.match(p.rows[1].saw.subs[0], /^Seen \d+ (min|h) ago · may have changed$/);
  assert.deepEqual([p.rows[1].link.text, p.rows[1].hint], ['Search on StaySite', 'Opens a search for your dates; look for Miradouro Suites']);
  assert.equal(p.note, BOOK_PANEL_NOTE);
  assert.match(app, /These are sample links to placeholder sites\./); // sample suffix kept
});

test('AC85: (a)–(i) live item page, cached search, estimate, bags $140, test mode, one way, pets, child fare, 2 rooms; "Book on" only on (a)', () => {
  const { result, ctx } = lisbon();
  const base = result.plans[0];
  const panel = (plan) => bookPanel(plan, live(ctx));
  const fl = (over) => ({ ...base, flight: { ...base.flight, ...over } });
  const st = (over) => ({ ...base, stay: { ...base.stay, ...over } });
  const a = panel(result.plans[1]).rows[0];
  assert.deepEqual([a.link.text, a.hint], ['Book on FareSite', 'Opens this flight']);
  const b = panel(base).rows[0];
  assert.deepEqual([b.link.text, b.hint], ['Search on FareSite', 'Opens a search for your dates; look for UA 1288 at 7:05 am']);
  assert.equal(panel(st({ price_type: 'estimate' })).rows[1].saw.subs[0], 'Our estimate, not a live price');
  assert.equal(panel(fl({ bags: { ...base.flight.bags, status: 'estimated', total: 140 } })).rows[0].saw.subs[1], 'Includes about $140 for bags, paid to the airline');
  assert.equal(panel(fl({ bags: { ...base.flight.bags, status: 'known', total: 140 } })).rows[0].saw.subs.length, 1);
  const e = panel(st({ item_url: 'missing', search_url: 'missing' })).rows[1];
  assert.deepEqual([e.link.text, e.link.hotel, e.no_link], ['Book with the hotel', 'search', '']); // G1
  assert.deepEqual(panel(fl({ directions: [base.flight.directions[0]] })).rows[0].what.subs, ['Out Mon Oct 4']);
  assert.ok(panel(st({ unconfirmed: ['pets'] })).rows[1].what.subs.includes('Ask Casa Graça about pets before you book.'));
  assert.ok(panel(fl({ children_as_adults: true })).rows[0].saw.subs.includes("We priced your child at the adult fare. The airline's child fare may be lower; check on the site.")); // R53 (L7-D7)
  // L7-D3: its own sub line under the link.
  assert.equal(panel(st({ room: { ...base.stay.room, rooms: 2 } })).rows[1].hint2, "Choose 2 rooms on the site; the link doesn't set the room count.");
  assert.equal(panel(st({ room: { ...base.stay.room, rooms: 3 } })).rows[1].hint2, "Choose 3 rooms on the site; the link doesn't set the room count.");
  assert.equal(panel(base).rows[1].hint2, '');
  // Roadmap #15: the hand-off block shows the link's hint under it; the room count sits on the Room line (tests/handoff-timeline.test.js).
  assert.match(app, /\$\{hoButton\(x\.button\)\}\$\{x\.hint \? `<small>\$\{esc\(x\.hint\)\}<\/small>` : ''\}/);
  const all = [result.plans[1], base, st({ price_type: 'estimate' }), st({ unconfirmed: ['pets'] })].map((x) => JSON.stringify(panel(x)));
  for (const [i, j] of all.entries()) {
    assert.equal(/Book on/.test(j), i === 0, `"Book on" only in (a): ${i}`);
    assert.doesNotMatch(j, /package|bundle/i);
  }
});

test('AC86: the Book panel stacks on phones (roadmap #15: labelled hand-off rows, one column ≤ 640 px) and is never cut off', () => {
  assert.match(app, /<dl class="hol">/);
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
  assert.match(css, /\.book\.open\{max-height:640px;overflow:auto\}/);
  assert.match(css, /\.book\.open\{max-height:900px\}/); // ≤ 640 px: the stacked table (about 700 px) shows whole
});

test('AC87: the Plan page line is exactly the plan\'s comparison "Why this one" text', () => {
  const { result, ctx } = lisbon();
  const why = comparisonTable(result.plans, ctx).rows.find((r) => r.id === 'why').cells.map((c) => c.main);
  assert.deepEqual(result.plans.map((p) => whyText(p, ctx.brief, airports)), why);
});

// ---- AC89–AC90: a refundable rate at the same hotel (R43, PM-9) -----------------------------

const H = (id, total, free, over = {}) => rawStay(id, {
  hotel_id: 'H', price: { nightly: total / 4, taxes_total: 0, fees_per_night: 0 },
  cancellation: free ? { free: true, deadline: '2027-02-18' } : { free: false, deadline: null }, ...over,
});
function run(stays, brief = makeBrief()) {
  const r = curate(brief, [nonstop('f')], stays);
  const ctx = { brief, config, airports, now: NOW, sample: false, staysFor: r.staysFor };
  return { r, ctx, plan: r.plans[0] };
}
const cancel = ({ r, ctx }) => comparisonTable(r.plans, ctx).rows.find((x) => x.id === 'cancel').cells[0];

test('AC89 (L7-D1): hotel H non-refundable $500 and refundable $550 → "No", sub "+$50 for a refundable rate here, free to cancel until Feb 18"; nothing else changes', () => {
  const both = run([H('h-low', 500, false), H('h-rfn', 550, true)]);
  assert.equal(both.plan.stay.id, 'h-low');
  assert.deepEqual(cancel(both), { main: 'No', sub: '+$50 for a refundable rate here, free to cancel until Feb 18' });
  const row = stayTable(both.plan, both.r.plans, both.ctx).current;
  assert.deepEqual([row.cancellation, row.cancellation_sub], ['Non-refundable', '+$50 for a refundable rate here, free to cancel until Feb 18']);
  // Without a known deadline.
  const nodl = run([H('h-low', 500, false), H('h-rfn', 550, true, { cancellation: { free: true, deadline: null } })]);
  assert.equal(cancel(nodl).sub, '+$50 for a refundable rate here');
  const alone = run([H('h-low', 500, false)]);
  assert.equal(cancel(alone).main, 'No');
  // Same Lowest price as without the $550 offer; decision #65 adds it as a Free cancellation alternative.
  const shape = (x) => x.r.plans.map((p) => [p.key, p.flight.id, p.stay.id, p.total]);
  assert.deepEqual(shape(both), [...shape(alone), ['free_cancel', 'f', 'h-rfn', 1150]]);
});

test('AC90: (a) the refundable offer fails a check still on; (b) only another hotel; (c)/(d) the plan stay is refundable; (e) another window; no hotel_id → plain', () => {
  // (a) Separate beds on: the twin non-refundable room passes, the double refundable one doesn't.
  const sep = makeBrief({ toggles: { separate_beds: { on: true, mark: 'set' } } });
  const twin = { room: { type: 'Twin room', rooms: 1, sleeps: 2, beds: '2 single beds', separate_beds: true, bathroom: 'private' } };
  const a = run([H('h-low', 500, false, twin), H('h-rfn', 550, true)], sep);
  assert.equal(a.plan.stay.id, 'h-low');
  assert.equal(cancel(a).main, 'No');
  // (b) only a different hotel is refundable (+$10).
  const b = run([H('h-low', 500, false), rawStay('other', { hotel_id: 'K', price: { nightly: 510 / 4, taxes_total: 0, fees_per_night: 0 } })]);
  assert.equal(cancel(b).main, 'No');
  // (c) the plan's stay is refundable.
  assert.equal(cancel(run([H('h-rfn', 550, true), H('h-low', 600, false)])).main, 'Yes, until Feb 18');
  // (d) Free cancellation only on.
  assert.equal(cancel(run([H('h-low', 500, false), H('h-rfn', 550, true)], makeBrief({ toggles: { free_cancellation_only: { on: true, mark: 'set' } } }))).main, 'Yes, until Feb 18');
  // (e) the refundable offer isn't among the stays for this plan's window.
  const e = run([H('h-low', 500, false), H('h-rfn', 550, true)]);
  assert.equal(refundableAtSameHotel(e.plan, () => [e.plan.stay]), null);
  // Different number of rooms never counts.
  const rooms2 = { room: { type: 'Double room', rooms: 2, sleeps: 4, beds: '2 double beds', separate_beds: false, bathroom: 'private' } };
  assert.equal(cancel(run([H('h-low', 500, false), H('h-rfn', 550, true, rooms2)])).main, 'No');
  // Without a hotel_id nothing is matched.
  const noId = run([rawStay('x', { cancellation: { free: false, deadline: null } }), rawStay('y', { price: { nightly: 130, taxes_total: 0, fees_per_night: 0 } })]);
  assert.equal(refundableAtSameHotel(noId.plan, noId.ctx.staysFor), null);
  assert.equal(normalizeStay({ ...rawStay('z'), hotel_id: 'lp1' }, makeBrief()).hotel_id, 'lp1');
  // (f) the real LiteAPI recording: tests/phase1/loop6.test.ts.
});
