// Roadmap #17 (compare two picks) and #19 (honest wording and errors).
// Fixtures and synthetic offers only: no calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareFlights, compareHotels, COMPARE_MAX } from '../src/curation/compare.js';
import { mixTestHtml, compareTestHtml } from '../src/ui/app.js';
import { cleanPlace } from '../src/ui/place.js';
import { placeNote } from '../src/ui/place.js';
import { tripUnavailable } from '../src/ui/share.js';
import {
  comparisonTable, flightTable, stayTable, breakdownRows, bookPanel, howWePicked, countsLine, fewerLine,
  searchFailure, travelerMessage, briefProblem,
} from '../src/curation/present.js';
import { multiComparisonTable, multiBookPanel, multiStayRows, multiFlightGroups, multiBreakdown } from '../src/curation/present-multi.js';
import { handoffBlocks, multiHandoffBlocks, tripDays, multiTripDays } from '../src/curation/handoff.js';
import { hotelWindowLine, NO_HOTEL_PASSES_TEXT, UNPRICED_TEXT, hotelPrice } from '../src/curation/mix.js';
import { SAMPLE_LABEL } from '../src/curation/labels.js';
import { missCaveat } from '../src/curation/options.js';
import { fmtMoney, fmtDuration } from '../src/curation/time.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, TODAY, runSample, makeBrief, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };

function oneCity() {
  const { brief, result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  return { brief, result, ctx: { ...ctx, places } };
}
function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result, ctx: { brief: b, config, airports, places, now: NOW, sample: true } };
}

// ---- #17 Compare two picks -------------------------------------------------------------------

/** A judged round trip, as compare.js reads it (flightCard's fields). */
function fl(id, total, outMin, backMin, stops, airline, lay = []) {
  const seg = (from, to) => ({ carrier: 'ZZ', airline, from, to });
  const dir = (dep, arr, min) => ({ dep, arr, stops, journey_min: min, layovers: lay, segments: [seg('SEA', 'LIS')], from: 'SEA', to: 'LIS' });
  return {
    id, total, failures: [], stops_max: stops, journey_total_min: outMin + backMin, airline, source: 'FareSite', price_type: 'cached',
    directions: [dir('2027-03-12T10:00', '2027-03-13T08:00', outMin), dir('2027-03-16T10:00', '2027-03-16T22:00', backMin)],
  };
}

test('#17 flights: one row per fact, only differing rows marked, the difference at the top from offer numbers', () => {
  const brief = makeBrief();
  const ctx = { brief, config, airports, now: NOW, sample: true };
  const a = fl('a', 1720, 900, 860, 1, 'United', [{ airport: 'EWR', minutes: 135 }]);
  const b = fl('b', 1906, 880, 831, 1, 'Delta', [{ airport: 'JFK', minutes: 70 }]);
  const m = compareFlights(b, a, ctx); // chosen in either order: the cheaper is the first column
  assert.deepEqual(m.cols.map((c) => c.id), ['a', 'b']);
  assert.deepEqual(m.rows.map((r) => r.label), ['Price', 'Journey', 'Out times', 'Out stops', 'Back times', 'Back stops', 'Longest layover', 'Airline', 'Cabin']);
  // (a) the total difference is the row difference: the price row's two values, subtracted.
  assert.equal(m.price_delta, 186);
  assert.equal(m.rows[0].values.join(' | '), `${fmtMoney(1720)} | ${fmtMoney(1906)}`);
  assert.equal(m.diff, `Delta: $186 more, ${fmtDuration(1760 - 1711)} faster than United`);
  assert.equal(m.rows.find((r) => r.label === 'Cabin').differs, false, 'the same cabin is not marked');
  assert.equal(m.rows.find((r) => r.label === 'Price').differs, true);
  assert.match(m.rows.find((r) => r.label === 'Out stops').values[0], /EWR · 2 h 15 m layover/, 'the layover wait shows (layoverText)');
  // Same airline, same price: the columns still tell the two apart.
  const twin = compareFlights(fl('x', 900, 600, 600, 0, 'TAP'), fl('y', 900, 620, 600, 0, 'TAP'), ctx);
  assert.notEqual(twin.cols[0].name, twin.cols[1].name);
  assert.equal(COMPARE_MAX, 2);
});

test('#17 hotels: price for the stay, class, rating (count), walk, area, cancellation; the difference from offer numbers', () => {
  const { brief, result, ctx } = oneCity();
  const flight = result.plans[0].flight;
  const pool = result.staysFor(flight).filter((s) => !(s.failures || []).length);
  const [s1, s2] = pool;
  const priced = [hotelPrice(s1, pool, ctx), hotelPrice(s2, pool, ctx)];
  const m = compareHotels(s1, s2, { anchor: brief.anchor.value, place: 'Lisbon', priced });
  assert.deepEqual(m.rows.map((r) => r.label), ['Price for the stay', 'Class', 'Rating', 'Walk or transit', 'Area', 'Cancellation']);
  const lo = Math.min(s1.total, s2.total);
  const hi = Math.max(s1.total, s2.total);
  assert.equal(m.price_delta, hi - lo);
  assert.match(m.rows[0].values[0], new RegExp(`^\\${fmtMoney(lo)} for \\d+ nights?$`));
  if (hi > lo) assert.match(m.diff, new RegExp(`^.+: \\${fmtMoney(hi - lo)} more`));
  for (const r of m.rows) assert.equal(r.differs, r.values[0] !== r.values[1]);
  // A hotel with no price for these dates says so; it is never guessed.
  const un = compareHotels(s1, s2, { anchor: 'Chiado', place: 'Lisbon', priced: [priced[0], { unpriced: 'not_available' }] });
  assert.equal(un.rows[0].values[1], UNPRICED_TEXT.not_available);
  assert.equal(un.price_delta, null);
});

test('#17 + audit 3/4 the Plans page: Compare ticks, a tray above the bar, the side-by-side in a dialog with Choose and Clear', () => {
  const { brief, result } = oneCity();
  const h0 = mixTestHtml(DATA, brief, result);
  assert.match(h0, /<label class="mcmpc"><input class="mcmpx" type="checkbox" data-cmp="mixf\|card\|[^"]+"><span class="mcmpl">Compare<\/span><span class="sr"> [^<]+<\/span><\/label>/);
  assert.doesNotMatch(h0, /class="mcmptray"/, 'no tray until one is ticked');
  const h1 = mixTestHtml(DATA, brief, result, (s) => { s.lists = { mixf: { open: true, sort: 'rec', filters: [], shown: 10 } }; s.cmp = { mixf: s.m.flights.slice(0, 2).map((f) => f.id) }; });
  assert.match(h1, /<label class="mcmpc mcmpr"><input class="mcmpx" type="checkbox" data-cmp="mixf\|row\|[^"]+"( checked)?><span class="sr">Compare [^<]+<\/span><\/label>/, 'list rows have the tick, its label visually hidden');
  assert.ok((h1.match(/data-cmp="mixf\|(?:card|row)\|[^"]+" checked>/g) || []).length >= 2);
  assert.match(h1, /aria-disabled="true"><span/, 'a third is not added while two are compared');
  // The tray sits in the bar, above the total: "2 selected · Compare" opens the dialog.
  const bar = h1.slice(h1.indexOf('class="mixbar"'));
  assert.match(bar, /<p class="mcmptray" data-tray="mixf"><span class="num">2 selected<\/span><span class="ash" aria-hidden="true">·<\/span><button class="ul mcmpgo" type="button" data-cmpopen="mixf" aria-haspopup="dialog" aria-label="Compare the two flights">Compare<\/button>/);
  assert.ok(bar.indexOf('mcmptray') < bar.indexOf('class="mixsel"'), 'the tray is above the pick and total');
  assert.doesNotMatch(h1, /class="mcmpp"/, 'the panel is not inline any more');
  const one = mixTestHtml(DATA, brief, result, (s) => { s.cmp = { mixf: [s.m.flights[0].id] }; });
  assert.match(one, /1 selected<\/span><span class="ash" aria-hidden="true">·<\/span><span class="ash">Tick one more to compare<\/span>/);
  const d1 = compareTestHtml(DATA, brief, result, (s) => { s.cmp = { mixf: s.m.flights.slice(0, 2).map((f) => f.id) }; }, 'mixf');
  assert.match(d1, /<section class="mcmpp" id="mixf_cmp" aria-labelledby="mixf_cmpH">/);
  assert.match(d1, /<table class="mcmpt" role="table">\s*<caption class="sr">Two flights side by side\. Rows that matter and differ are marked\.<\/caption>/);
  assert.match(d1, /<th scope="col" role="columnheader">/);
  assert.match(d1, /<th scope="row" role="rowheader"><span class="dotnote" aria-hidden="true"><\/span>Price<span class="sr">, differs<\/span><\/th>/);
  assert.match(d1, /data-cmpuse="mixf\|[^"]+" aria-label="Choose [^"]+">Choose this one<\/button>/);
  assert.match(d1, /data-cmpclear="mixf">Clear<\/button><button class="ul mcmpclr" type="button" data-close>Close<\/button>/);
  assert.match(d1, /<span class="mcmpdl num">\+\$[\d,]+<\/span>/, 'the price delta in the second column');
  const d2 = compareTestHtml(DATA, brief, result, (s) => { s.step = 'hotel'; s.cmp = { mixh: s.m.hotels.slice(0, 2).map((x) => x.id) }; }, 'mixh');
  assert.match(d2, /<section class="mcmpp" id="mixh_cmp"/);
  assert.match(d2, />Price for the stay</);
  assert.match(d2, /Comparing two hotels/);
  // The dialog follows the photos dialog: a modal <dialog>, Esc and the backdrop close it, focus back to the opener.
  const fn = app.slice(app.indexOf('function openCompare('), app.indexOf('function clearCompare('));
  assert.match(fn, /dlg\.className = 'pdlg cmpdlg';/);
  assert.match(fn, /dlg\.showModal\(\);/);
  assert.match(fn, /if \(opener && opener\.isConnected\) opener\.focus\(\);/);
  // Kept with the place (roadmap #18): restored from a kept place, ids only, at most 2 per part.
  const d3 = compareTestHtml(DATA, brief, result, (s, t) => t.applyView({ cmp: { mixf: s.m.flights.slice(0, 2).map((f) => f.id) } }), 'mixf');
  assert.match(d3, /class="mcmpp" id="mixf_cmp"/);
  assert.deepEqual(cleanPlace({ cmp: { mixf: ['a', 'b', 'c', 'a'], mixh: ['bad id!'], evil: ['x'] } }).cmp, { mixf: ['a', 'b'], mixh: [] });
  // 2 cities: each leg compares on its own.
  const t = twoCity();
  const h4 = mixTestHtml(DATA, t.brief, t.result, (s) => { s.cmp = { mixf0: s.m.legs[0].flights.slice(0, 2).map((f) => f.id) }; });
  assert.match(h4, /data-cmpopen="mixf0"/);
  assert.match(compareTestHtml(DATA, t.brief, t.result, (s) => { s.cmp = { mixf0: s.m.legs[0].flights.slice(0, 2).map((f) => f.id) }; }, 'mixf0'), /id="mixf0_cmp"/);
  assert.doesNotMatch(h4, /undefined|NaN|\[object/);
});

test('#17 calm, keyboard and phone: tokens only, 44 px taps, stacked rows at 400 px, focus kept on the control', () => {
  const block = css.slice(css.indexOf('Roadmap #17: compare two picks'));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,6}\b|rgba?\(/, 'no new colours');
  assert.match(block, /\.mcmp,\.mcmpclr\{display:inline-flex;align-items:center;min-height:44px/);
  assert.match(css, /\.mcmpc\{display:inline-flex;align-items:center;gap:var\(--s-2\);min-height:44px/);
  assert.match(block, /\.mcmpact \.btn\{min-height:44px\}/);
  assert.match(block, /@media \(max-width:640px\)\{[\s\S]*\.mcmpt tr\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.match(block, /overflow-wrap:anywhere/);
  assert.match(app, /'data-cmp', 'data-cmpuse', 'data-cmpclear', (?:'data-[a-z]+', )*'id'\]/, 'a redraw keeps focus on the tick, Compare or Clear');
  assert.match(app, /You can compare two \$\{kind\} at a time\. Clear one first\./);
});

// ---- #19 Honest wording and errors ---------------------------------------------------------------

/** Every string leaf of a view model (not its keys; links and ids are skipped by key). */
function texts(x, key = '', out = []) {
  if (typeof x === 'string') { if (!/url|href|^id$|_id$|^key$|^code$|^kind$|^icon$|^tone$|^status$|^type$|^cls$|^state$/i.test(key)) out.push(x); return out; }
  if (Array.isArray(x)) { x.forEach((v) => texts(v, key, out)); return out; }
  if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (typeof v !== 'function') texts(v, k, out);
  return out;
}
/** The visible text of an HTML string: tags dropped, plus the aria-labels a screen reader reads. */
function visible(html) {
  const labels = [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
  return [html.replace(/<[^>]+>/g, ' '), ...labels].join('\n').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
}
const FORBIDDEN = /\bundefined\b|\bnull\b|\bNaN\b|\[object|http_|No results|\b[A-Z]{4,}\b/;
function assertCalm(where, list, ids = []) {
  for (const t of list) {
    assert.doesNotMatch(t, FORBIDDEN, `${where}: "${t.slice(0, 160)}"`);
    for (const id of ids) assert.ok(!new RegExp(`(^|[\\s(])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s,.)])`).test(t), `${where}: raw id ${id} in "${t.slice(0, 120)}"`);
  }
}

test('#19 the main pages, rendered from fixtures, show no undefined, null, NaN, http_, raw ids, ALL CAPS or "No results"', () => {
  const one = oneCity();
  const ids1 = [...one.result.plans.flatMap((p) => [p.flight.id, p.stay.id])];
  // Plans: both steps, lists open, filters on, a comparison open.
  const pages = [
    mixTestHtml(DATA, one.brief, one.result, (s) => { s.lists = { mixf: { open: true, sort: 'price', filters: ['max1'], shown: 10 } }; s.cmp = { mixf: s.m.flights.slice(0, 2).map((f) => f.id) }; }),
    mixTestHtml(DATA, one.brief, one.result, (s) => { s.step = 'hotel'; s.lists = { mixh: { open: true, sort: 'rating', filters: [], shown: 10 } }; s.cmp = { mixh: s.m.hotels.slice(0, 2).map((x) => x.id) }; }),
    mixTestHtml(DATA, one.brief, one.result, (s, t) => t.applyPick({ f: 'not-a-flight', s: 'not-a-hotel' })),
  ];
  pages.forEach((h, i) => assertCalm(`Plans page ${i + 1}`, [visible(h)], ids1));
  assert.match(visible(pages[2]), /That pick isn't part of this trip's results, so this shows our suggestion\./);
  // Plan page and its parts (the view models the page draws).
  const c = one.ctx;
  const plan = one.result.plans[0];
  assertCalm('Plan page', texts([comparisonTable(one.result.plans, c), flightTable(plan, one.result.plans, c), stayTable(plan, one.result.plans, c), breakdownRows(plan), bookPanel(plan, c), howWePicked(one.result, one.brief), handoffBlocks(plan, c), tripDays(plan, c), countsLine(one.result), fewerLine(one.result, config, one.brief)]), ids1);
  assert.match(countsLine(one.result), /^We checked \d+ flights and \d+ places to stay: /);
  // 2 cities.
  const two = twoCity();
  const p2 = two.result.plans[0];
  const ids2 = [...p2.flights.map((f) => f.id), ...p2.stays.map((s) => s.id)];
  assertCalm('2-city Plans', [visible(mixTestHtml(DATA, two.brief, two.result)), visible(mixTestHtml(DATA, two.brief, two.result, (s) => { s.step = 'hotel'; }))], ids2);
  assertCalm('2-city Plan', texts([multiComparisonTable(two.result.plans, { ...two.ctx, result: two.result }), multiFlightGroups(p2, two.brief, places, two.ctx), multiStayRows(p2, two.brief, places, two.ctx), multiBreakdown(p2, two.brief, places), multiBookPanel(p2, two.brief, places, two.ctx), multiHandoffBlocks(p2, two.ctx), multiTripDays(p2, two.ctx), countsLine(two.result)]), ids2);
  // A check id never reaches the page, even one we don't know yet.
  assert.equal(missCaveat('Z9', {}, makeBrief(), config), 'Misses one of our checks');
});

test('#19 each odd state has a named message and a next step', () => {
  const nextStep = /Edit|Try again|Choose|Check|Plan a new trip|Open|Pick|Shorten|Split|search again/;
  const states = {
    'dates in the past': searchFailure({ message: "This trip can't be searched: bad dates." }),
    'trip too long': searchFailure({ message: "This trip can't be searched: nights out of range." }),
    'party too big': searchFailure({ message: "This trip can't be searched: too many travelers." }),
    'city we do not cover': searchFailure({ message: "This trip can't be searched: unknown destination." }),
    'anything else in the brief': searchFailure({ message: "This trip can't be searched: bad toggle walkable." }),
    'search limit reached': searchFailure({ blocked: true, reason: 'daily_search_cap', message: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." }),
    'searches switched off': searchFailure({ blocked: true, reason: 'disabled', message: '' }),
    'connection dropped': searchFailure({ message: 'Failed to fetch' }),
    'a raw server error': searchFailure({ message: 'http_502 from upstream: {"error":"BAD_GATEWAY"}' }),
    'a bare status': searchFailure({ message: 'The server answered 500.' }),
  };
  for (const [name, f] of Object.entries(states)) {
    assert.ok(f.title && f.message && f.help, name);
    assertCalm(name, [f.title, f.message, f.help]);
    assert.match(`${f.message} ${f.help}`, nextStep, `${name} names a next step`);
  }
  assert.equal(states['dates in the past'].kind, 'dates');
  assert.equal(states['dates in the past'].retry, false, 'the same dates would be refused again');
  assert.equal(states['party too big'].kind, 'party');
  assert.match(states['party too big'].message, /up to 6 travelers/);
  assert.equal(states['connection dropped'].kind, 'offline');
  assert.equal(states['a raw server error'].message, 'The search stopped before it finished.');
  assert.equal(travelerMessage("Hotels in Porto didn't load from LiteAPI. Please try again in a minute."), "Hotels in Porto didn't load from LiteAPI. Please try again in a minute.");
  assert.equal(travelerMessage('TypeError: x is undefined'), '');
  assert.equal(briefProblem('').kind, 'trip');
  // No hotel priced for these dates, and none that passes.
  assert.match(hotelWindowLine('Mar 12 – 16, 4 nights', 0, false), /^We didn't search hotels for Mar 12 – 16, 4 nights, the dates this flight gives\. Choose another flight, or check prices again\.$/);
  assert.match(hotelWindowLine('Mar 12 – 16, 4 nights', 0, true), /Choose other flights, or check prices again\.$/);
  assert.equal(hotelWindowLine('Mar 12 – 16, 4 nights', 12, false), 'Priced for Mar 12 – 16, 4 nights, the dates this flight gives.');
  assert.match(NO_HOTEL_PASSES_TEXT, /"See all" lists each one/);
  // Sample data, a link with nothing to reopen, a kept pick that's gone.
  assert.equal(SAMPLE_LABEL, 'Sample data, not real prices');
  for (const r of ['missing', 'unfinished', 'failed', 'not_kept', 'offline']) {
    const u = tripUnavailable(r);
    assertCalm(`link ${r}`, [u.title, u.message]);
  }
  assertCalm('kept pick', [placeNote('unknown'), placeNote('cabin', 'Business', 'Economy'), placeNote('cabin_off', 'Business', 'Economy')]);
  // The voice guide Kamal reads exists and carries the 10 key strings.
  // (The image build runs the tests without docs/, so this part checks only where docs/ is.)
  const guidePath = path.join(ROOT, 'docs/copy.md');
  if (!fs.existsSync(path.join(ROOT, 'docs'))) return;
  const guide = fs.readFileSync(guidePath, 'utf8');
  assert.equal((guide.match(/^\d+\. \*\*/gm) || []).length, 10, 'docs/copy.md lists 10 key strings');
});
