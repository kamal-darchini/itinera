// Roadmap #27 "Shift a night, keep the flights": the split stepper on the 2-city Plans page,
// its link and kept place, the prototype backend, and the wiring. Sample data only: no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitTestHtml, mixTestHtml } from '../src/ui/app.js';
import { parseRoute, plansHash, parsePick, pickQuery, samePick, parseSplit } from '../src/ui/share.js';
import { cleanPlace } from '../src/ui/place.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { currentSplit, searchedSplit, stepSplit, validSplit, splitBrief, splitText, keptPick } from '../src/curation/split.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, TODAY } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };
const ID = '0b6f6f1e-3c1a-4d2b-9a55-1f0c2b7e9d10';

function twoCity(mode = 'flight', nights = [4, 3]) {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', nights, places), 'between', mode, places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { b, result };
}

test('#27 split basics: steps keep each city ≥ 1 night and the total; the words; the shifted brief keeps the searched split', () => {
  assert.deepEqual(stepSplit([4, 3], 1), [5, 2]);
  assert.deepEqual(stepSplit([4, 3], -1), [3, 4]);
  assert.equal(stepSplit([6, 1], 1), null);
  assert.equal(stepSplit([1, 6], -1), null);
  assert.ok(validSplit([5, 2], 7));
  for (const bad of [[7, 0], [4, 4], [2.5, 4.5], [5], null]) assert.equal(validSplit(bad, 7), false);
  assert.equal(splitText([4, 3], ['Lisbon', 'Porto']), 'Lisbon 4 nights · Porto 3');
  assert.equal(splitText([1, 6], ['Lisbon', 'Porto']), 'Lisbon 1 night · Porto 6');
  const { b } = twoCity();
  const s = splitBrief(b, [5, 2]);
  assert.deepEqual([currentSplit(s), searchedSplit(s)], [[5, 2], [4, 3]]);
  assert.deepEqual(multiCityDates(s), { start: '2027-03-03', change: '2027-03-08', end: '2027-03-10' });
  assert.deepEqual([s.dates.start, s.dates.end, s.dates.nights], [b.dates.start, b.dates.end, b.dates.nights], 'the trip dates never move');
  // A second shift keeps the first search's split, not the one in between.
  assert.deepEqual(searchedSplit(splitBrief(s, [2, 5])), [4, 3]);
});

test('#27 the stepper: "Lisbon 4 nights · Porto 3", − / + with names, the dates, and no Update until it moves', () => {
  const { b, result } = twoCity();
  const h = splitTestHtml(DATA, b, result);
  assert.match(h, /<section class="msplit" aria-labelledby="msplitH">/);
  assert.match(h, /<output class="msplitv num">Lisbon 4 nights · Porto 3<\/output>/);
  assert.match(h, /role="group" aria-labelledby="msplitH" data-splitgroup/);
  assert.match(h, /data-split="-1" aria-label="One night less in Lisbon, one more in Porto"/);
  assert.match(h, /data-split="1" aria-label="One night more in Lisbon, one less in Porto"/);
  assert.match(h, /Lisbon Mar 3 – 7 · Porto Mar 7 – 10\. Your flights out and home stay the same\./);
  assert.doesNotMatch(h, /data-splitgo/, 'nothing to update yet');
});

test('#27 the stepper sits in the 2-city Plans area only: a 1-city mix has none', async () => {
  const backend = localBackend({ places, airports, offers, config });
  const b = parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', places, TODAY);
  const one = await backend.search(b, { config }, () => {});
  assert.doesNotMatch(splitTestHtml(DATA, b, one.result), /msplit/);
  assert.doesNotMatch(mixTestHtml(DATA, twoCity().b, twoCity().result), /msplit/, 'no backend that can move a night: no stepper');
});

test('#27 a moved split is pending: the plans say they are for 4 · 3, Update names what it looks up, Keep undoes', () => {
  const { b, result } = twoCity();
  const h = splitTestHtml(DATA, b, result, (st) => { st.split.pend = [5, 2]; });
  assert.match(h, /Lisbon 5 nights · Porto 2/);
  assert.match(h, /Lisbon Mar 3 – 8 · Porto Mar 8 – 10/);
  assert.match(h, /The plans below are still for 4 · 3\. Updating looks up hotels in both cities for these nights and the Lisbon → Porto flight on Mar 8\./);
  assert.match(h, /<button class="btn sm" type="button" data-splitgo>Update hotels and the hop flight<\/button>/);
  assert.match(h, /data-splitundo>Keep 4 · 3<\/button>/);
  // At a bound the button is disabled (each city keeps ≥ 1 night).
  const edge = splitTestHtml(DATA, b, result, (st) => { st.split.pend = [6, 1]; });
  assert.match(edge, /data-split="1" aria-label="[^"]*" disabled/);
  // Loading: the button says so and the stepper waits.
  const busy = splitTestHtml(DATA, b, result, (st) => { st.split.pend = [5, 2]; st.split.status = 'loading'; });
  assert.match(busy, /data-splitgo disabled aria-busy="true">Updating…/);
  assert.match(busy, /data-split="-1" aria-label="[^"]*" disabled/);
  // Train or bus between: no flight is looked up, and the button says only hotels.
  const g = twoCity('ground');
  const gh = splitTestHtml(DATA, g.b, g.result, (st) => { st.split.pend = [3, 4]; });
  assert.match(gh, />Update hotels<\/button>/);
  assert.doesNotMatch(gh, /hop flight|→ Porto flight/);
  // No backend that can move a night (live prices off): no stepper at all.
  const off = splitTestHtml(DATA, b, result, null, { runsInTab: false });
  assert.doesNotMatch(off, /msplit/);
});

test('#27 after a shift: the chip says "(you set it)"; the searched split stays visible, one tap back', () => {
  const { b, result } = twoCity();
  const s = splitBrief(b, [5, 2]);
  const h = splitTestHtml(DATA, s, result);
  assert.match(h, /<span class="msplitmark">You set it<\/span> You searched Lisbon 4 · Porto 3\./);
  assert.match(h, /data-splitback>Back to 4 · 3<\/button>/);
  // Claude's reading is named as such.
  const read = { ...s, cities: s.cities.map((c) => ({ ...c, base_mark: 'read' })) };
  assert.match(splitTestHtml(DATA, read, result), /Claude read Lisbon 4 · Porto 3\./);
  // Going back to the searched split costs nothing, and says so.
  const back = splitTestHtml(DATA, s, result, (st) => { st.split.pend = [4, 3]; });
  assert.match(back, /These are the plans you searched, so nothing new is looked up\./);
  assert.match(back, /data-splitgo>Show the plans for 4 · 3<\/button>/);
  assert.match(app, /const own = c\.mark === 'set' && Number\.isInteger\(c\.base_nights\) && c\.base_nights !== c\.nights \? ' \(you set it\)' : '';/);
});

test('#27 the link carries the split (n=5-2) and round-trips; a malformed one is dropped; place keeps a pending split', () => {
  assert.deepEqual(parseSplit('5-2'), [5, 2]);
  for (const bad of ['0-7', '5', '5-2-1', 'a-b', '100-1', '']) assert.equal(parseSplit(bad), null);
  const pick = { f: ['o1', 'm1', 'h1'], s: ['s1', 's2'], n: [5, 2] };
  const h = plansHash(ID, pick);
  assert.equal(h, `#/trip/${ID}?f=o1,m1,h1&s=s1,s2&n=5-2`);
  const back = parseRoute(h).pick;
  assert.deepEqual(back, { f: ['o1', 'm1', 'h1'], s: ['s1', 's2'], c: null, n: [5, 2] });
  assert.ok(samePick(pick, back));
  assert.ok(!samePick(pick, { ...pick, n: [4, 3] }));
  assert.equal(pickQuery({ n: [0, 7] }), '');
  assert.deepEqual(parsePick('n=x-1&f=a'), { f: 'a', s: null, c: null });
  // A link with another split than the one on screen opens it as pending (no call), never as shown.
  const { b, result } = twoCity();
  const html = splitTestHtml(DATA, b, result, (st, x) => x.applyPick({ n: [3, 4] }));
  assert.match(html, /Lisbon 3 nights · Porto 4/);
  assert.match(html, /data-splitgo>Update hotels and the hop flight/);
  // Keep my place: a pending split survives Back and refresh; anything else is dropped.
  assert.deepEqual(cleanPlace({ pend: [5, 2] }).pend, [5, 2]);
  for (const bad of [[0, 7], [5], ['5', '2'], 'x']) assert.equal(cleanPlace({ pend: bad }).pend, undefined);
  const kept = splitTestHtml(DATA, b, result, (st, x) => x.applyView({ pend: [5, 2] }));
  assert.match(kept, /Lisbon 5 nights · Porto 2/);
});

test('#27 the prototype backend: a shift is a new run (0 calls), the flights out and home stay, Back to the searched split is the first run', async () => {
  const backend = localBackend({ places, airports, offers, config }, { multiCity: true });
  const { b } = twoCity();
  const first = await backend.search(b, { config }, () => {});
  const out = first.result.legs[0].flights.find((f) => !(f.failures || []).length) || first.result.legs[0].flights[0];
  const home = first.result.legs[2].flights[0];
  const r = await backend.shiftSplit(first.runId, [5, 2], { f: [out.id, home.id] });
  assert.equal(r.ok, true);
  assert.notEqual(r.run.id, first.runId);
  assert.deepEqual(currentSplit(r.run.brief), [5, 2]);
  assert.equal(r.run.of_run, first.runId);
  const ids = (res, k) => res.legs.find((l) => l.key === k).flights.map((f) => f.id).sort();
  assert.deepEqual(ids(r.run.result, 'out'), ids(first.result, 'out'));
  assert.deepEqual(ids(r.run.result, 'home'), ids(first.result, 'home'));
  assert.ok(r.run.result.legs[1].flights.every((f) => f.directions[0].dep.startsWith('2027-03-08')));
  for (const p of r.run.result.plans) assert.deepEqual([p.stays[0].check_out_date, p.stays[1].check_in_date], ['2027-03-08', '2027-03-08']);
  // Its share link reopens it.
  const again = await backend.loadRun(r.run.id);
  assert.equal(again.ok, true);
  assert.deepEqual(currentSplit(again.run.brief), [5, 2]);
  // The traveler's flights out and home stay chosen, and the same hotel when it has a price.
  const lis = r.run.result.cities[0].stays.find((s) => !(s.failures || []).length);
  const keep = keptPick({ f: [out.id, 'x', home.id], hotels: [{ id: lis.id, hotel_id: 'missing', source: lis.source }, { id: 'gone', hotel_id: 'missing', source: 'x' }] }, r.run.result);
  assert.deepEqual([keep.f[0], keep.f[1], keep.f[2]], [out.id, null, home.id]);
  assert.deepEqual(keep.s, [lis.id, null], 'the same hotel stays chosen; a "missing" source id never matches another hotel');
  // From the shifted run, back to 4 · 3 is the first run itself.
  const back = await backend.shiftSplit(r.run.id, [4, 3], {});
  assert.deepEqual([back.ok, back.run.id, back.run.same], [true, first.runId, true]);
  assert.equal((await backend.shiftSplit(first.runId, [7, 0], {})).ok, false);
});

test('#27 wiring: ticks never call; only Update calls the backend; Back returns to the run before; CSS in one block, 44 px', () => {
  const tick = app.slice(app.indexOf('function wireSplit('), app.indexOf('async function updateSplit('));
  assert.doesNotMatch(tick.slice(0, tick.indexOf("const go = box.querySelector('[data-splitgo]')")), /shiftSplit\(/, 'a tick never calls');
  assert.match(tick, /go\.addEventListener\('click', \(\) => updateSplit\(st\)\)/);
  assert.match(tick, /ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1/);
  const upd = app.slice(app.indexOf('async function updateSplit('), app.indexOf('export function splitTestHtml('));
  assert.equal((upd.match(/BACKEND\.shiftSplit\(/g) || []).length, 1, 'one backend call per press');
  assert.match(upd, /if \(!sp \|\| !sp\.pend \|\| sp\.status === 'loading' \|\| !canShiftSplit\(\)\) return;/);
  assert.match(upd, /history\.pushState\(history\.state, '', plansHash\(run\.id\)\)/);
  assert.match(upd, /keptPick\(prev, S\.result\)/);
  assert.match(app, /\$\{r\.multi \? splitHtml\(st\) : ''\}/);
  assert.match(app, /if \(S\.result\.multi\) wireSplit\(box, st\);/);
  // The remote backend posts to /api/split.
  const remote = fs.readFileSync(path.join(ROOT, 'src/ui/backend-remote.js'), 'utf8');
  assert.match(remote, /fetch\('\/api\/split', \{ method: 'POST'/);
  // CSS: one block at the end of styles.css, 44 px buttons.
  const at = css.indexOf('/* ---- Roadmap #27');
  assert.ok(at > 0 && css.indexOf('.msplit') >= at, 'every .msplit rule is in the #27 block');
  assert.match(css.slice(at), /\.msplitb\{width:44px;height:44px;/);
  // The server route goes through lib/split-shift.ts.
  const route = fs.readFileSync(path.join(ROOT, 'app/api/split/route.ts'), 'utf8');
  assert.match(route, /shiftSplit\(body, deps\)/);
});
