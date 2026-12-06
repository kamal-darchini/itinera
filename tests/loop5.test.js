// Loop 5 (spec §2.4 R30–R34, AC65–AC74; Designer L4-D2, D4, D5, D7, D9, D10,
// D11; backlog L5-1): what differs between plans, the no-plan page shows what
// we found, plain price labels, estimates say so, and an edited trip is read
// once more by the same reader at search time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import {
  comparisonTable, comparisonKeyLine, nearFlightsTable, stayTable, flightTable, bagsText, planWarnings, breakdownRows,
  stayDistanceText, whyText, TIME_TO_PLACE_TEXT, differsText,
} from '../src/curation/present.js';
import { priceLabel, priceKeyLine, bannedWords } from '../src/curation/labels.js';
import { journeyRows } from '../src/curation/journey.js';
import { localBackend } from '../src/ui/backend-local.js';
import { readForSearch, reapplySet, focusSelector } from '../src/ui/app.js';
import {
  config, places, airports, offers, NOW, TODAY, makeBrief, rawStay, rawFlight, seg, nonstop, curate, runSample, readJson,
  LISBON_TEXT, LISBON_DATES, MEXICO_TEXT, MEXICO_DATES, OSAKA_TEXT,
} from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const row = (t, id) => t.rows.find((r) => r.id === id);
const FULL_ROWS = ['total', 'why', 'prices', 'warnings'];

// ---- AC65–AC66: show what differs (R30, L4-D2) -------------------------------------------

test('AC65: Fastest "Other flight, same stay" and Best located "Same flight, other stay"; shared parts read "Same…"; decision rows in full', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const t = comparisonTable(result.plans, ctx);
  assert.deepEqual(t.columns.map((c) => [c.label, c.sub]), [
    ['Lowest price', ''], ['Fastest', 'Other flight, same stay'], ['Best located', 'Same flight, other stay'],
  ]);
  // Fastest (column 1) shares the stay; Best located (column 2) shares the flight.
  assert.deepEqual(row(t, 'stay').cells[1], { main: 'Same stay', sub: 'Casa Graça', same: true });
  for (const id of ['class', 'reviews', 'cancel']) assert.deepEqual(row(t, id).cells[1], { main: 'Same', sub: '', same: true }, id);
  assert.deepEqual(row(t, 'flight').cells[2], { main: 'Same flight', sub: 'United, 1 stop', same: true });
  assert.deepEqual(row(t, 'bags').cells[2], { main: 'Same', sub: '', same: true });
  // Not shared → in full; Lowest price is never "Same".
  assert.equal(row(t, 'flight').cells[1].main, 'Air Canada, 1 stop');
  assert.equal(row(t, 'stay').cells[2].main, 'Hotel Rua Nova');
  for (const r of t.rows) assert.ok(!r.cells[0].same, r.id);
  for (const id of FULL_ROWS) for (const c of row(t, id).cells) assert.ok(!c.same && c.main && !/^Same/.test(c.main), id);
  // Screen readers hear "Same as Lowest price" (Polish 5: "as Closest" when the first plan is Closest).
  assert.match(read('src/ui/app.js'), /if \(c\.same\) return `<td class="ash same">\$\{esc\(c\.main\)\}<span class="sr"> as \$\{esc\(baseLabel\)\}<\/span>/);
  assert.match(read('src/ui/app.js'), /function cmpCell\(row, c, baseLabel = 'Lowest price'\)/);
  assert.equal(whyText(result.plans[1], ctx.brief, airports), '+$106 · 4 h 15 m less travel, both ways combined, departs 10:15 am · same stay'); // roadmap #2, approved backlog 5
});

test('AC66: T1-shaped (Lowest price and More comfort share the flight) → "Same flight, other stay"; Flight and Bags read "Same…"', () => {
  const { result, ctx } = runSample(MEXICO_TEXT, MEXICO_DATES);
  assert.deepEqual(result.plans.map((p) => p.key), ['cheapest', 'more_comfort', 'best_located']); // decision #65: a third plan, with its caveat
  const t = comparisonTable(result.plans, ctx);
  assert.equal(t.columns[1].sub, 'Same flight, other stay');
  assert.equal(row(t, 'flight').cells[1].main, 'Same flight');
  assert.equal(row(t, 'bags').cells[1].main, 'Same');
  assert.equal(row(t, 'stay').cells[1].same, undefined);
  // Both parts differ.
  const a = { flight: { id: 'f1' }, stay: { id: 's1' } };
  assert.equal(differsText({ flight: { id: 'f2' }, stay: { id: 's2' } }, a), 'Other flight and stay');
});

// ---- AC67–AC68: the no-plan page shows what we found (R31, L4-D4) -------------------------

test('AC67: 7 good flights, every stay fails → "Flights that passed", cheapest 3 with a price label and "View on", "Cheapest 3 of 7 shown.", no "Book"', () => {
  const flights = [5, 3, 7, 1, 6, 2, 4].map((k) => nonstop(`f${k}`, '2027-03-12T10:00', '2027-03-12T18:30', { fare: { adult: 200 + k * 10, child: 200 + k * 10 } }));
  const stays = [rawStay('far', { to_anchor: { walk_min: 90, transit_min: 70 } }), rawStay('shared', { room: { type: 'Double', rooms: 1, sleeps: 2, beds: '1 double', bathroom: 'shared' } })];
  const r = curate(makeBrief(), flights, stays);
  assert.ok(r.closest && r.only_found && r.plans.length > 0, "NOPLAN-1: the only offers found, never no plan");
  assert.equal(r.blocking.kind, 'stay');
  // NOPLAN-1: live runs now show the closest plans; the table still serves a stored no-plan result.
  const t = nearFlightsTable({ ...r, plans: [] }, { brief: makeBrief(), config, now: NOW, sample: false });
  assert.equal(t.variant, 'passed');
  assert.equal(t.head, 'Flights that passed');
  assert.equal(t.sub, "These flights passed every check. No place to stay did, so they aren't a plan yet.");
  assert.deepEqual(t.rows.map((x) => x.id), ['f1', 'f2', 'f3']);
  assert.equal(t.fare_head, 'Fare for 2');
  for (const x of t.rows) {
    assert.match(x.fare.sub, /^Seen on FareSite 1 h ago — not a quote, may have changed$/);
    assert.match(x.link.text, /^View (search )?on FareSite$/);
    assert.equal(x.misses, '');
  }
  assert.equal(t.more, 'Cheapest 3 of 7 shown.');
  assert.doesNotMatch(JSON.stringify(t), /\bbook/i);
  assert.match(t.rows[0].out.main, /^Fri Mar 12, 10:00 am$/);
  assert.match(t.rows[0].out.sub, /^lands 6:30 pm · /);
});

test('AC68: (a) Osaka "nonstop only" → "Closest flights", 3 rows each missing Nonstop only; (b) T3 replay → 1 row naming F3 and F4, no footer; (c) no flights → hidden', () => {
  const { result, brief } = runSample(OSAKA_TEXT, null);
  assert.ok(result.closest && result.only_found, 'NOPLAN-1: the 1-stop flights are shown as the only ones found');
  const a = nearFlightsTable({ ...result, plans: [] }, { brief, config, now: NOW, sample: true });
  assert.equal(a.head, 'Closest flights');
  assert.equal(a.sub, 'No flight passed every check. These came closest; each row says what it misses.');
  assert.equal(a.rows.length, 3);
  for (const x of a.rows) { assert.equal(x.misses, 'Nonstop only'); assert.equal(x.fare.sub, 'Sample data'); }
  const totals = a.rows.map((x) => Number(x.fare.main.replace(/[$,]/g, '')));
  assert.deepEqual(totals, [...totals].sort((p, q) => p - q));

  const t3 = readJson('tests/recorded/live-t3-bos-kix.json').events.at(-1).result;
  const t3Brief = parseTrip('Boston to Osaka, Apr 10 – 20, 2 adults and a 9 year old, nonstop if possible', places, TODAY);
  const b = nearFlightsTable(t3, { brief: t3Brief, config, now: NOW, sample: false });
  assert.equal(b.rows.length, 1);
  assert.match(b.rows[0].misses, /Risky connection/);
  assert.match(b.rows[0].misses, /Leaves or lands at night/);
  assert.equal(b.more, '');
  assert.match(b.rows[0].fare.sub, /^Checked live on Ignav/);

  const none = curate(makeBrief(), [], [rawStay('s')]);
  assert.equal(nearFlightsTable(none, { brief: makeBrief(), config, now: NOW }), null);
  // With plans there is no such section.
  assert.equal(nearFlightsTable(runSample(LISBON_TEXT, LISBON_DATES).result, { brief: makeBrief(), config, now: NOW }), null);
  // The page renders it after the R8 rows / R23 line and before How we picked.
  const app = read('src/ui/app.js');
  assert.ok(app.indexOf('${nearFlightsHtml(nearFlightsTable(r,') < app.indexOf('${howHtml(r)}'));
});

// ---- AC69: price labels in plain words (R32, L4-D5) ----------------------------------------

test('AC69: "Prices checked" reads seen / checked live / may have changed / our estimate; sample "As if: …"; the key line holds only the types shown', () => {
  const ago = (min) => new Date(NOW - min * 60000).toISOString();
  const f = (type, min) => ({ kind: 'flight', source: 'FareSite', price_type: type, retrieved_at: ago(min) });
  assert.equal(priceLabel(f('cached', 180), NOW, config).compact, 'Flight: seen 3 h ago');
  assert.equal(priceLabel(f('live_quote', 12), NOW, config).compact, 'Flight: checked live 12 min ago');
  assert.equal(priceLabel(f('live_quote', 90), NOW, config).compact, 'Flight: checked live 2 h ago · may have changed');
  assert.equal(priceLabel(f('estimate', 0), NOW, config).compact, 'Flight: our estimate');
  assert.equal(priceLabel({ ...f('cached', 120), kind: 'stay' }, NOW, config).compact, 'Stay: seen 2 h ago');
  assert.equal(priceLabel(f('live_quote', 12), NOW, config).main, 'Checked live on FareSite, 12 min ago');
  // §4: nothing says "available" or "live price" except on a live quote.
  for (const [type, min] of [['cached', 180], ['estimate', 0]]) {
    const l = priceLabel(f(type, min), NOW, config);
    assert.deepEqual(bannedWords(`${l.compact} ${l.short} ${l.full}`, type), []);
  }

  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const t = comparisonTable(result.plans, ctx);
  assert.equal(row(t, 'prices').label, 'Prices checked');
  assert.deepEqual(row(t, 'prices').cells[0], { main: 'Sample data', sub: 'As if: flight seen 3 h ago, stay seen 2 h ago' });
  const live = comparisonTable(result.plans, { ...ctx, sample: false });
  assert.deepEqual(row(live, 'prices').cells[1], { main: 'Flight price: checked live 12 min ago · FareSite', sub: 'Stay price: seen 2 h ago · StaySite' }); // roadmap #4: + source
  assert.equal(comparisonKeyLine(result.plans, ctx),
    'Seen: a price saved from the site, not a quote; it may have changed. Checked live: we asked the site during this search. Confirm the final price on the site.');
  assert.equal(priceKeyLine(['cached']), 'Seen: a price saved from the site, not a quote; it may have changed. Confirm the final price on the site.');
  assert.equal(priceKeyLine(['live_quote']), 'Checked live: we asked the site during this search. Confirm the final price on the site.');
  assert.equal(priceKeyLine(['estimate']), '');
  assert.deepEqual(bannedWords(priceKeyLine(['cached', 'live_quote']), 'cached'), []);
  assert.match(read('src/ui/app.js'), /<p class="fine pricekey">/);
});

// ---- AC70–AC71: estimates say so (R33, L4-D7, D9, D10, D11) ---------------------------------

test('AC70: times read "about N min walk / by transit to <anchor>"; the Stay table says "our estimate"; How we pick has "Time to your place"', () => {
  const walk = { minutes_to_anchor: 4, anchor_mode: 'walk' };
  assert.equal(stayDistanceText(walk, 'Chiado'), 'about 4 min walk to Chiado');
  assert.equal(stayDistanceText({ minutes_to_anchor: 18, anchor_mode: 'transit' }, 'Chiado'), 'about 18 min by transit to Chiado');
  const { result, ctx, brief } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  assert.equal(row(comparisonTable(result.plans, ctx), 'stay').cells[0].sub, 'about 14 min walk to Chiado');
  assert.equal(stayTable(plan, result.plans, ctx).current.to_anchor.sub, 'our estimate · Uphill on the way back');
  // A note that only says it is an estimate isn't repeated.
  const est = curate(makeBrief(), [nonstop('f')], [rawStay('s', { terrain_note: 'Itinera estimate from the map' })]);
  assert.equal(stayTable(est.plans[0], est.plans, { ...ctx, brief: makeBrief(), staysFor: est.staysFor }).current.to_anchor.sub, 'our estimate');
  const free = journeyRows(plan, brief, config, airports).find((j) => j.free);
  assert.equal(free.text, 'Free days near Chiado, about 14 min walk, uphill on the way back.');
  assert.match(TIME_TO_PLACE_TEXT, /^Our estimate from the map: straight-line distance × 1\.3 at walking pace \(4\.8 km\/h\)/);
  assert.match(read('src/ui/app.js'), /\['Time to your place', TIME_TO_PLACE_TEXT\]/);
  assert.match(read('lib/geo.ts'), /km \/ 4\.8\) \* 60/); // the text matches how minutes are computed
});

test('AC71: (a) $0 estimated bags → "Carry-on only, $0 (our estimate)", no "Fare excl. bags"; (b) 8 nights → $ estimate + warning; (c) no "Fare $X" equal to the total; (d) one free day', () => {
  const noBagData = (id, ret) => rawFlight(id, [
    { segments: [seg('SEA', '2027-03-12T10:00', '-08:00', 'BOS', '2027-03-12T18:30', '-05:00')] },
    { segments: [seg('BOS', `${ret}T10:00`, '-04:00', 'SEA', `${ret}T13:30`, '-07:00')] },
  ], { bags: {} });
  // (a) 3 nights, full-service, no bag fees from the source.
  const three = makeBrief({ dates: { start: '2027-03-12', end: '2027-03-15', nights: 3, mark: 'read' } });
  const a = curate(three, [noBagData('fa', '2027-03-15')], [rawStay('s')]);
  const pa = a.plans[0];
  assert.deepEqual([pa.flight.bags.status, pa.flight.bags.total], ['estimated', 0]);
  assert.deepEqual(bagsText(pa.flight), { main: 'Carry-on only, $0 (our estimate)', sub: '' });
  assert.ok(!planWarnings(pa).includes('Fare excl. bags'));
  const ctxA = { brief: three, config, airports, now: NOW, sample: false, staysFor: a.staysFor };
  assert.equal(row(comparisonTable(a.plans, ctxA), 'bags').cells[0].main, 'Carry-on only, $0 (our estimate)');
  assert.equal(breakdownRows(pa)[1].amount, 'Carry-on only, $0 (our estimate)');
  // (c) the fare cell has no "Fare $X" line repeating the amount.
  const fare = flightTable(pa, a.plans, ctxA).current.fare;
  assert.equal(fare.main, fmt(pa.flight.total));
  assert.equal(fare.sub, '');
  // (b) 8 nights: a checked bag is assumed and estimated in $.
  const eight = makeBrief({ dates: { start: '2027-03-12', end: '2027-03-20', nights: 8, mark: 'read' } });
  const b = curate(eight, [noBagData('fb', '2027-03-20')], [rawStay('s')]);
  const pb = b.plans[0];
  assert.ok(pb.flight.bags.total > 0);
  assert.match(bagsText(pb.flight).main, /^\$\d[\d,]* estimated$/);
  assert.ok(planWarnings(pb).includes('Fare excl. bags'));
  assert.match(flightTable(pb, b.plans, { ...ctxA, brief: eight, staysFor: b.staysFor }).current.fare.sub, /^Fare \$/);
  // (d) one free day.
  const two = makeBrief({ dates: { start: '2027-03-12', end: '2027-03-14', nights: 2, mark: 'read' } });
  const d = curate(two, [noBagData('fd', '2027-03-14')], [rawStay('s')]);
  const freeRow = journeyRows(d.plans[0], two, config, airports).find((j) => j.free);
  assert.match(freeRow.text, /^Free day near Chiado, about 10 min walk\.$/);
});
const fmt = (n) => `$${n.toLocaleString('en-US')}`;

// ---- AC72–AC73: the edited trip is read by the same reader (R34, L5-1) ---------------------

/** A stub backend: keywords plus the one thing only Claude catches here ("boutique"), counting reads. */
function stubBackend() {
  const s = {
    calls: 0,
    async read(text, today) {
      s.calls += 1;
      const brief = parseTrip(text, places, today);
      return { brief: { ...brief, wishes: [...brief.wishes.filter((w) => w !== 'boutique'), 'boutique'] }, note: '' };
    },
  };
  return s;
}

test('AC72: three edits, then Find plans → exactly 1 more read; the brief keeps the read-only wish, the latest edit and the hand-set budget; no edit → no read', async () => {
  const backend = stubBackend();
  const first = 'Lisbon from Seattle, Mar 12–16, 2 adults, a hotel with character';
  let text = first;
  let brief = (await backend.read(text, TODAY)).brief; // Home → "Plan it"
  const lastRead = text;
  assert.equal(backend.calls, 1);
  brief = setBriefField(brief, 'budget', 2500, places); // set by hand on Check your trip
  // Three edits: chips follow by keywords only (no call), and the hand-set budget stays.
  for (const edit of [(x) => `${x} Near the old town.`, (x) => x.replace('2 adults', '3 adults'), (x) => x.replace('3 adults', '4 adults')]) {
    text = edit(text);
    brief = reapplySet(parseTrip(text, places, TODAY), brief, places);
  }
  assert.equal(backend.calls, 1);
  assert.deepEqual(brief.wishes, []); // the keyword parser lost "boutique" (the bug R34 fixes)
  const r = await readForSearch({ text, lastRead, brief, backend, places, today: TODAY });
  assert.equal(backend.calls, 2); // exactly one more, at Find plans
  assert.equal(r.read, true);
  assert.ok(r.brief.wishes.includes('boutique'));
  assert.equal(r.brief.travelers.adults, 4); // the latest edit
  assert.deepEqual([r.brief.budget.amount, r.brief.budget.mark], [2500, 'set']);
  // No edit since the last read: no call.
  const again = await readForSearch({ text, lastRead: text, brief: r.brief, backend, places, today: TODAY });
  assert.deepEqual([again.read, backend.calls], [false, 2]);
  assert.equal(again.brief, r.brief);
});

test('AC72 (sample mode): the local backend\'s read makes no network call', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => { fetched += 1; throw new Error('no network in sample mode'); };
  try {
    const backend = localBackend({ places, airports, offers, config });
    const r = await readForSearch({ text: 'Lisbon from Seattle, Mar 12–16, 3 adults', lastRead: 'x', brief: makeBrief(), backend, places, today: TODAY });
    assert.equal(r.brief.travelers.adults, 3);
  } finally { globalThis.fetch = real; }
  assert.equal(fetched, 0);
  // The page reads once at search when the text changed since the last backend read.
  const app = read('src/ui/app.js');
  assert.match(app, /if \(S\.text !== S\.readText\) \{ readThenSearch\(\); return; \}/);
  assert.match(app, /S\.readText = S\.text; \/\/ R34/);
});

test('AC73: the keyword re-read keeps the text box itself (caret, selection, undo history) and gives focus back to a control the traveler moved to', () => {
  const app = read('src/ui/app.js');
  const trip = app.slice(app.indexOf('function renderTrip('), app.indexOf('/** A fresh search from the brief'));
  assert.match(trip, /const keptBox = document\.querySelector\('\.compose #t2'\);/);
  assert.match(trip, /if \(keptBox\) swapAroundTextBox\(html, keptBox\); else app\(\)\.innerHTML = html;/);
  assert.match(trip, /if \(!box\.dataset\.wired\) \{/); // listeners once, on the kept box
  const swap = app.slice(app.indexOf('function swapAroundTextBox('));
  assert.match(swap, /if \(el !== keptBox && el\.getAttribute\('for'\) !== 't2'\) el\.remove\(\);/);
  // The focus key for a control on Check your trip.
  const el = (attrs) => ({ id: attrs.id || '', getAttribute: (a) => attrs[a] ?? null, hasAttribute: (a) => a in attrs });
  assert.equal(focusSelector(el({ 'data-chip': 'budget' })), '[data-chip="budget"]');
  assert.equal(focusSelector(el({ 'data-q': '0', 'data-opt': '1' })), '[data-q="0"][data-opt="1"]');
  assert.equal(focusSelector(el({ id: 'find' })), '[id="find"]');
  assert.equal(focusSelector(el({ id: 't2' })), null); // the text box is never redrawn
  assert.equal(focusSelector(null), null);
});

// ---- AC74: layout (checked in headless Chrome, see docs/build-notes/loop-5.md) -------------

test('AC74: new links reuse the 44 px rules; new tables stack on phones', () => {
  const app = read('src/ui/app.js');
  const near = app.slice(app.indexOf('function nearFlightsHtml('), app.indexOf('/** The swipe hint shows only'));
  assert.match(near, /<table class="tbl stack">/);
  assert.match(near, /link\(x\.link\)/); // an .ext link: 44 px through the B2 rule
  assert.doesNotMatch(near, /Book/);
});

// ---- Plan table fix (Kamal's P0, decision #51, docs/design/plan-table-fix.md) -------------

test('Table fix: rows read cost → why → flight → stay → watch → prices checked; buttons only in tfoot; prices name whose price', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const live = comparisonTable(result.plans, { ...ctx, sample: false });
  assert.deepEqual(live.rows.map((r) => r.id), ['total', 'why', 'flight', 'bags', 'stay', 'class', 'reviews', 'cancel', 'warnings', 'prices']);
  assert.deepEqual(live.rows.map((r) => r.label), ['Total for 2', 'Why this one', 'Flight', 'Bags', 'Stay', 'Hotel class', 'Reviews', 'Free cancellation', 'Good to know', 'Prices checked']);
  assert.deepEqual(live.rows[0].cells.map((c) => c.sub), ['$1,246 each', '$1,299 each', '$1,450 each']);
  for (const r of live.rows) {
    for (const c of r.cells) {
      const text = `${c.main} ${c.sub || ''}`;
      if (r.id === 'prices') assert.match(c.main, /^Flight price: /);
      else assert.doesNotMatch(text, /Flight price|Stay price/, r.id);
    }
  }
  assert.equal(row(live, 'prices').cells[0].sub, 'Stay price: seen 2 h ago · StaySite');
  // "Same" cells only in the flight and stay rows (rows 3–8).
  const sameRows = live.rows.filter((r) => r.cells.some((c) => c.same)).map((r) => r.id);
  assert.deepEqual(sameRows, ['flight', 'bags', 'stay', 'class', 'reviews', 'cancel']);
  // One traveler: no "each" line.
  const solo = runSample(MEXICO_TEXT, MEXICO_DATES);
  assert.equal(comparisonTable(solo.result.plans, solo.ctx).rows[0].cells[0].sub, '');
  // The page: no split, no "Details" row, buttons in tfoot. (The Plan page part of the doc is Engineer A's.)
  const app = read('src/ui/app.js');
  const plans = app.slice(app.indexOf('function renderPlans()'), app.indexOf('function nearFlightsHtml('));
  assert.match(plans, /<tbody>\$\{table\.rows\.map\(rowHtml\)\.join\(''\)\}<\/tbody>\s*<tfoot><tr class="acts">/);
  assert.doesNotMatch(plans, /Details|subh|split/);
});
