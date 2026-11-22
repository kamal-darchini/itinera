// Roadmap #10 "Your trips": the list kept in this browser, and two trips compared from their
// stored snapshots. Fixtures, fake storage and source checks only: no calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoute } from '../src/ui/share.js';
import {
  readTrips, writeTrips, recordTrip, updateTrip, removeTrip, clearTrips, cleanTrip, tripsStore,
  tripTitle, tripEntry, tripMeta, tripSummary, compareTrips, tripNames, resolvePick, cheapestTotal, TRIPS_KEY, TRIPS_MAX,
} from '../src/ui/trips.js';
import { tripsPageHtml, tripCompareHtml } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { places, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const app = read('src/ui/app.js');
const css = read('src/ui/styles.css');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k), _m: m };
}
const brokenStore = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); }, removeItem() { throw new Error('x'); } };
const row = (n, over = {}) => ({ run_id: id(n), title: `Trip ${n}`, checked_at: '2026-11-18T18:00:00Z', cheapest: 1000 + n, ...over });

/** A stored run as GET /api/runs/<id>/trip gives it: the result as JSON, stays per window. */
function storedRun(runId, brief, result, checkedAt) {
  const byWin = {};
  for (const f of [...result.flights, ...(result.upgrade_flights || [])]) {
    const k = f.stay_window.key;
    if (!(k in byWin)) byWin[k] = result.staysFor(f);
  }
  const { staysFor, ...rest } = result;
  return { id: runId, status: 'done', checked_at: checkedAt, brief, result: JSON.parse(JSON.stringify({ ...rest, stays_by_window: byWin })) };
}

test('#10 #/trips is Your trips; the share-link routes are unchanged', () => {
  assert.deepEqual(parseRoute('#/trips'), { name: 'trips', runId: null, key: null });
  assert.equal(parseRoute('#/trip').name, 'trip');
  assert.equal(parseRoute(`#/trip/${id(1)}`).name, 'plans');
  assert.equal(parseRoute('#/tripsx').name, 'home');
});

test('#10 storage: newest first, one row per run, at most 10', () => {
  const st = memStore();
  for (let n = 1; n <= 12; n++) recordTrip(st, row(n));
  let list = readTrips(st);
  assert.equal(list.length, TRIPS_MAX);
  assert.deepEqual(list.map((t) => t.run_id), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(id));
  // Reopening a kept trip moves it to the top, once, and keeps its chosen pair.
  updateTrip(st, id(5), { chosen: { f: 'f1', s: 's1', flight: 'United', stay: 'Casa', total: 2000 } });
  recordTrip(st, row(5, { title: 'Trip 5 again' }));
  list = readTrips(st);
  assert.equal(list.length, TRIPS_MAX);
  assert.equal(list[0].run_id, id(5));
  assert.equal(list[0].title, 'Trip 5 again');
  assert.equal(list.filter((t) => t.run_id === id(5)).length, 1);
  assert.deepEqual(list[0].chosen, { f: 'f1', s: 's1', flight: 'United', stay: 'Casa', total: 2000 });
  updateTrip(st, id(5), { chosen: null });
  assert.equal(readTrips(st)[0].chosen, undefined);
  removeTrip(st, id(12));
  assert.ok(!readTrips(st).some((t) => t.run_id === id(12)));
  assert.equal(readTrips(st).length, 9);
  assert.deepEqual(clearTrips(st), []);
  assert.deepEqual(readTrips(st), []);
  assert.equal(st._m.has(TRIPS_KEY), false);
});

test('#10 storage: corrupt, foreign or refused storage is harmless', () => {
  const st = memStore();
  for (const bad of ['{not json', '42', '"x"', 'null', '{"trips":"no"}', JSON.stringify([{ run_id: 'nope' }, null, 7])]) {
    st.setItem(TRIPS_KEY, bad);
    assert.deepEqual(readTrips(st), [], bad);
    recordTrip(st, row(1));
    assert.equal(readTrips(st).length, 1, `recording over ${bad} works`);
  }
  // Hand-edited rows: bad fields dropped, duplicates kept once, the rest read.
  st.setItem(TRIPS_KEY, JSON.stringify({ v: 1, trips: [row(1, { cheapest: 'x', checked_at: 'never', chosen: { f: 'a b', s: 's' } }), row(1), row(2, { title: 'x'.repeat(400) })] }));
  const list = readTrips(st);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], { run_id: id(1), title: 'Trip 1' });
  assert.equal(list[1].title.length, 160);
  assert.equal(cleanTrip({ run_id: '3F2A9C1E-7B4D-4E8A-9F10-2B6C8D0E1A57' }), null);
  // A browser that refuses storage: every call answers calmly.
  assert.deepEqual(readTrips(brokenStore), []);
  assert.equal(writeTrips(brokenStore, [row(1)]), false);
  assert.doesNotThrow(() => recordTrip(brokenStore, row(1)));
  assert.doesNotThrow(() => removeTrip(brokenStore, id(1)));
  assert.doesNotThrow(() => clearTrips(brokenStore));
  assert.deepEqual(readTrips(null), []);
  assert.equal(typeof tripsStore, 'function');
  assert.doesNotThrow(() => tripsStore(true));
});

test('#10 the row: title, lowest total and the pair kept, from the search on the page', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.equal(tripTitle(brief, places), 'Seattle → Lisbon · Oct 4 – 11 · 2 adults');
  const e = tripEntry({ runId: id(1), brief, result, checkedAt: '2026-11-15T17:00:00Z', places, now: NOW });
  assert.equal(e.cheapest, Math.min(...result.plans.map((p) => p.total)));
  assert.equal(e.cheapest, cheapestTotal(result));
  assert.equal(e.chosen, undefined);
  const alt = result.plans.find((p) => p.key === 'best_located');
  const withPick = tripEntry({ runId: id(1), brief, result, checkedAt: '2026-11-15T17:00:00Z', chosen: { f: alt.flight.id, s: alt.stay.id }, places, now: NOW });
  assert.deepEqual(withPick.chosen, { f: alt.flight.id, s: alt.stay.id, flight: alt.flight.airline, stay: alt.stay.name, total: alt.total });
  // A pick the snapshot doesn't have (another cabin's flight, a gone hotel) isn't kept.
  assert.equal(tripEntry({ runId: id(1), brief, result, checkedAt: '', chosen: { f: 'tp-other-cabin', s: alt.stay.id }, places }).chosen, undefined);
  const st = memStore();
  recordTrip(st, withPick);
  const meta = tripMeta(readTrips(st)[0], Date.parse('2026-11-17T17:00:00Z'));
  assert.equal(meta, `From $${e.cheapest.toLocaleString('en-US')} · Your pick: ${alt.flight.airline}, ${alt.stay.name} · Prices checked 2 days ago`);
});

test('#10 compare: every number comes from each trip\'s stored snapshot; the total difference comes first', () => {
  const oct = runSample(LISBON_TEXT, LISBON_DATES);
  const sep = runSample(LISBON_TEXT, { start: '2027-09-06', end: '2027-09-11' });
  assert.ok(oct.result.plans.length && sep.result.plans.length);
  const runA = storedRun(id(1), oct.brief, oct.result, '2026-11-13T18:00:00Z');
  const runB = storedRun(id(2), sep.brief, sep.result, '2026-11-15T17:00:00Z');
  const alt = oct.result.plans.find((p) => p.key === 'best_located');
  // The stored JSON form (stays by window) resolves the pick like the live result.
  assert.equal(resolvePick(runA.result, { f: alt.flight.id, s: alt.stay.id }).total, alt.total);
  const a = tripSummary(runA, { f: alt.flight.id, s: alt.stay.id }, places);
  const b = tripSummary(runB, null, places);
  assert.equal(a.total, alt.total);
  assert.equal(a.total_kind, 'pick');
  assert.equal(a.hotel, alt.stay.name);
  assert.equal(a.nights, alt.stay.nights);
  assert.equal(b.total, sep.result.plans[0].total);
  assert.equal(b.total_kind, 'suggested');
  assert.equal(b.hotel, sep.result.plans[0].stay.name);
  const cheapest = Math.min(...[...sep.result.flights, ...(sep.result.upgrade_flights || [])].map((f) => f.total).filter(Number.isFinite));
  assert.equal(b.cheapest_flight.total, cheapest);
  const now = Date.parse('2026-11-15T18:00:00Z');
  const m = compareTrips(a, b, now);
  const [lo, hi] = a.total <= b.total ? [a, b] : [b, a];
  const names = { [id(1)]: 'October', [id(2)]: 'September' };
  assert.deepEqual(m.cols.map((c) => c.run_id), [lo.run_id, hi.run_id], 'the cheaper trip first');
  assert.deepEqual(m.cols.map((c) => c.name), [names[lo.run_id], names[hi.run_id]]);
  assert.equal(m.total_delta, hi.total - lo.total);
  assert.ok(m.diff.startsWith(`${names[lo.run_id]} is $${(hi.total - lo.total).toLocaleString('en-US')} less than ${names[hi.run_id]}`), m.diff);
  assert.equal(m.rows[0].label, 'Total');
  assert.deepEqual(m.rows.map((r) => r.label), ['Total', 'Route', 'Dates', 'Nights', 'Travelers', 'Cheapest flight', 'Hotel', 'Prices checked']);
  const by = Object.fromEntries(m.rows.map((r) => [r.label, r]));
  assert.equal(by.Route.differs, false);
  assert.equal(by.Travelers.differs, false);
  assert.equal(by.Dates.differs, true);
  assert.match(by['Prices checked'].values.join(' | '), /\(2 days ago\)/);
  assert.match(by['Prices checked'].values.join(' | '), /\(1 h ago\)/);
  assert.match(by.Total.values.join(' | '), /your pick/);
  assert.match(by.Total.values.join(' | '), /lowest-price plan/);
});

test('#10 compare: names tell the trips apart; equal totals and an unpriced trip read calmly', () => {
  assert.deepEqual(tripNames({ start: '2027-03-01', dest: 'Lisbon' }, { start: '2027-04-01', dest: 'Lisbon' }), ['March', 'April']);
  assert.deepEqual(tripNames({ start: '2027-03-01', dest: 'Lisbon' }, { start: '2028-03-01', dest: 'Lisbon' }), ['March 2027', 'March 2028']);
  assert.deepEqual(tripNames({ start: '2027-03-01', dest: 'Lisbon' }, { start: '2027-03-01', dest: 'Osaka' }), ['Lisbon', 'Osaka']);
  assert.deepEqual(tripNames({}, {}), ['Trip 1', 'Trip 2']);
  const s = (over) => ({ run_id: id(1), route: 'A → B', start: '2027-03-01', dates: 'Mar 1 – 5', nights: 4, travelers: '2 adults', cheapest_flight: null, hotel: null, total: 1000, total_kind: 'suggested', checked_at: null, ...over });
  assert.equal(compareTrips(s({}), s({ run_id: id(2), start: '2027-04-01' }), NOW).diff, 'March and April cost the same');
  assert.equal(compareTrips(s({ total: null }), s({ run_id: id(2), start: '2027-04-01' }), NOW).diff, 'One of these trips has no priced plan to compare');
  assert.equal(compareTrips(s({ total: 1400, nights: 6 }), s({ run_id: id(2), start: '2027-04-01' }), NOW).diff, 'April is $400 less than March, with 2 nights fewer');
});

test('#10 markup: the list, the empty state and the compare table are accessible', () => {
  const empty = tripsPageHtml({ list: [] });
  assert.match(empty, /<h2 tabindex="-1">Your trips<\/h2>/);
  assert.match(empty, /<a class="btn" href="#\/">Plan a trip →<\/a>/);
  assert.doesNotMatch(empty, /tlist/);
  const list = [row(1), row(2), row(3)];
  const none = tripsPageHtml({ list, now: NOW });
  assert.equal((none.match(/type="checkbox"/g) || []).length, 3);
  assert.match(none, new RegExp(`href="#/trip/${id(1)}"`));
  assert.match(none, /aria-label="Remove Trip 1"/);
  assert.match(none, /Tick two trips to compare them\./);
  assert.match(none, /data-tclear/);
  const two = tripsPageHtml({ list, sel: [id(1), id(2)], now: NOW });
  assert.equal((two.match(/<input [^>]* checked[ >]/g) || []).length, 2);
  assert.equal((two.match(/<input [^>]* disabled[ >]/g) || []).length, 1, 'a third tick waits until one is cleared');
  assert.match(two, /aria-describedby="tr_00000000"/);
  assert.match(tripsPageHtml({ list, inTab: true, confirmClear: true }), /in this tab[\s\S]*Clear all 3\? Tap again/);
  const s = (n, start, total) => ({ run_id: id(n), route: 'A → B', start, dates: 'd', nights: 4, travelers: '2 adults', cheapest_flight: { name: 'United', total: 900 }, hotel: 'Casa <b>', hotel_kind: 'suggested', total, total_kind: 'suggested', checked_at: '2026-11-15T17:00:00Z' });
  const html = tripCompareHtml(compareTrips(s(1, '2027-03-01', 2000), s(2, '2027-04-01', 1588), NOW));
  assert.match(html, /<caption class="sr">Two trips side by side\. Rows that differ are marked\.<\/caption>/);
  assert.match(html, /<th scope="row" role="rowheader"><span class="dotnote" aria-hidden="true"><\/span>Total<span class="sr">, differs<\/span><\/th>/);
  assert.match(html, /April is \$412 less than March\./);
  assert.match(html, /Casa &lt;b&gt;/, 'names are escaped');
  assert.match(html, new RegExp(`<a href="#/trip/${id(2)}">April</a>`));
});

test('#10 wiring: recorded when a search finishes or a link opens; reads only through loadRun; no data in URLs', () => {
  assert.match(app, /S\.searchState = 'idle';\n\s+noteTrip\(\);/);
  assert.match(app, /useStoredRun\(res\.run\);\n\s+noteTrip\(\);/);
  assert.match(app, /else if \(r\.name === 'trips'\) renderTrips\(\);/);
  const block = app.slice(app.indexOf('// ---- Roadmap #10: Your trips'), app.indexOf('// ---- Static pages'));
  assert.ok(block.length > 1000);
  assert.doesNotMatch(block, /fetch\(|XMLHttpRequest|sendBeacon|BACKEND\.search|searchCabin/);
  assert.match(block, /BACKEND\.loadRun\(id\)/);
  assert.doesNotMatch(block, /location\.hash = |history\.(push|replace)State/);
  // The header nav, in both page shells.
  for (const f of ['src/ui/template.html', 'app/page.tsx']) assert.match(read(f), /<nav aria-label="Site"><a href="#\/trips">Your trips<\/a><a href="#\/how">How we pick<\/a><a href="#\/about">About<\/a><\/nav>/, f);
  // One CSS block at the end, tokens only (css-scale stays at 0, checked in css-scale.test.js).
  const at = css.indexOf('/* Roadmap #10: Your trips');
  assert.ok(at > 0, 'the Your trips block is in styles.css'); // order-free: later blocks may follow it
  assert.match(css.slice(at), /@media \(max-width:640px\)\{[\s\S]*grid-template-areas/);
  assert.doesNotMatch(css.slice(at), /#[0-9a-fA-F]{3,6}\b/, 'no raw colors: dark mode follows the tokens');
});

test('#10 prototype: its runs live in the tab, so its list does too, and compare reopens them with no search', async () => {
  const be = localBackend({ config: {}, places, airports: {}, offers: {} });
  assert.equal(be.runsInTab, true);
  assert.deepEqual(await be.loadRun(id(9)), { ok: false, reason: 'missing' }, 'a trip from another tab reads as missing, calmly');
  assert.match(app, /tripsStore\(Boolean\(BACKEND && BACKEND\.runsInTab\)\)/);
});

test('Your trips + roadmap #23: Check prices again keeps one row per trip, with its move since the earlier check', () => {
  const s = memStore();
  recordTrip(s, row(1));
  recordTrip(s, row(2));
  // The re-check (run 3) compared with run 1: run 1's row goes, run 3 carries the move.
  const next = recordTrip(s, { ...row(3, { checked_at: '2026-11-20T18:00:00Z' }), change: { delta: -86 }, replaces: id(1) });
  assert.deepEqual(next.map((t) => t.run_id), [id(3), id(2)]);
  assert.deepEqual(readTrips(s)[0].change, { delta: -86 });
  assert.equal(tripMeta(readTrips(s)[0], Date.parse('2026-11-20T18:00:30Z')), 'From $1,003 · Prices checked just now, down $86 since the earlier check');
  assert.equal(tripMeta(cleanTrip(row(4, { change: { delta: 0 } })), Date.parse('2026-11-18T20:00:00Z')), 'From $1,004 · Prices checked 2 h ago, no change since the earlier check');
  // A part gone (no move) or a foreign value: no words, never a guess.
  assert.equal(cleanTrip(row(5, { change: { delta: null } })).change, undefined);
  assert.equal(cleanTrip(row(5, { change: 'x' })).change, undefined);
  // tripEntry takes the change from the page (delta, of_run); a row never replaces itself.
  const e = tripEntry({ runId: id(6), brief: null, result: { plans: [] }, checkedAt: '2026-11-20T18:00:00Z', places, change: { delta: 40, of_run: id(2) } });
  assert.deepEqual([e.change, e.replaces], [{ delta: 40 }, id(2)]);
  assert.deepEqual(recordTrip(s, { ...row(3), replaces: id(3) }).map((t) => t.run_id), [id(3), id(2)]);
  // AI-6c: the row also keeps the summary line as drawn (the one page), so a reopened trip draws it whole at once.
  assert.match(app, /tripEntry\(\{ runId: S\.runId, brief: S\.brief, result: S\.result, checkedAt: S\.checkedAt, places: DATA\.places, now: Date\.now\(\), change, summary: ONE \? opSummaryItems\(\) : null \}\)/);
});
