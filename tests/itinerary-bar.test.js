// Roadmap #26 + the living itinerary bar: the Plans bar is a two-slot capsule (flight, stay), the total
// rolls, and the phone layout keeps it in thumb reach. Fixtures only: no calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mixTestHtml, barMotion, rollAt, ROLL_MS } from '../src/ui/app.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { scanCss } from '../scripts/css-scale.mjs';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
const barOf = (h) => h.slice(h.indexOf('<div class="mixbar"'));
const slotOf = (bar, kind) => (new RegExp(`<button class="ibslot[^"]*" type="button" data-slot="${kind}"[\\s\\S]*?</button>`).exec(bar) || [''])[0];

test('itinerary bar, 1 city: two slot buttons with labels (airline + outbound times, photo + hotel + nights), a live total, then Review plan', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const bar = barOf(mixTestHtml(DATA, brief, result));
  assert.match(bar, /^<div class="mixbar" role="region" aria-label="Your selection">/);
  assert.match(bar, /<div class="mixsel ibcap" role="group" aria-label="Your itinerary">/);
  const fl = slotOf(bar, 'flight');
  // Roadmap 13: named by its own words (label in name), with the kind before and what it does after, for screen readers.
  assert.match(fl, /data-slotkey="[^"]+"><span class="ibic" aria-hidden="true">[\s\S]*<span class="ibw"><span class="sr">Flight: <\/span><span class="ibm">[^<]+<\/span><span class="sr">, <\/span>/);
  assert.match(fl, /<span class="ibs num">\d{1,2}:\d\d [ap]m → \d{1,2}:\d\d [ap]m[\s\S]*<span class="sr">\. Change the flight<\/span><\/span><\/button>$/, 'the outbound times, small');
  assert.doesNotMatch(fl, /aria-label=/);
  assert.match(fl, /<span class="ibic" aria-hidden="true"><svg/);
  const ho = slotOf(bar, 'hotel');
  assert.doesNotMatch(ho, /ibempty/);
  assert.match(ho, /<span class="sr">Hotel: <\/span><span class="ibm" title="[^"]+">[^<]+<\/span><span class="sr">, <\/span><span class="ibs num">\d+ nights?<\/span><span class="sr">\. Change the hotel<\/span>/);
  assert.match(ho, /<span class="ibth" aria-hidden="true">(<img class="pimg"|<span class="pimg pholder")/, 'a tiny photo (or the sample placeholder)');
  // The total: the visible number rolls (hidden from screen readers); the live region reads the final value once.
  assert.match(bar, /<p class="mixtot num" aria-live="polite" aria-atomic="true"><span class="strong ibtot" aria-hidden="true" data-total="\d+">\$[\d,]+<\/span><span class="sr">Total \$[\d,]+<\/span><span class="mixsub"><small>for 2 · \$[\d,]+ each · sample data<\/small><small class="mixcov" title="Round-trip flights for 2 with [^"]+">Round-trip flights \+ 6 hotel nights[^<]*<\/small><\/span><\/p>/);
  assert.match(bar, /id="mixReview">Review plan →<\/button>/);
  assert.ok(bar.indexOf('ibcap') < bar.indexOf('mixtot') && bar.indexOf('mixtot') < bar.indexOf('mixReview'));
  assert.doesNotMatch(bar, /Your pick|undefined|NaN|\[object/);
});

test('itinerary bar: an empty stay slot reads "Choose a hotel"; the compare tray still sits above the capsule', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const none = barOf(mixTestHtml(DATA, brief, result, (s) => { s.s = 'no-such-stay'; }));
  const ho = slotOf(none, 'hotel');
  assert.match(ho, /class="ibslot ibempty" type="button" data-slot="hotel" data-slotkey="">/);
  assert.match(ho, /<span class="ibm">Choose a hotel<\/span>/);
  assert.match(none, /id="mixReview" disabled>/);
  const cmp = barOf(mixTestHtml(DATA, brief, result, (s) => { s.cmp = { mixf: s.m.flights.slice(0, 2).map((f) => f.id) }; }));
  assert.ok(cmp.indexOf('class="mcmptrays"') > 0 && cmp.indexOf('class="mcmptrays"') < cmp.indexOf('ibcap'), 'tray above the capsule');
  assert.match(cmp, /2 selected<\/span>/);
});

test('itinerary bar, 2 cities: the legs and cities fold into "3 flights" and "2 hotels"', () => {
  const { brief, result } = twoCity();
  const bar = barOf(mixTestHtml(DATA, brief, result));
  const fl = slotOf(bar, 'flight');
  assert.match(fl, /<span class="ibm">3 flights<\/span><span class="sr">, <\/span><span class="ibs num">[^<]+<\/span><span class="sr">\. Change the flights<\/span>/);
  assert.match(fl, /data-slotkey="[^"|]+\|[^"|]+\|[^"|]+"/, 'every leg in the key: a changed leg fills the slot');
  const ho = slotOf(bar, 'hotel');
  assert.match(ho, /<span class="ibm">2 hotels<\/span><span class="sr">, <\/span><span class="ibs num">Lisbon \+ Porto · \d+ nights<\/span><span class="sr">: [^<]+ and [^<]+\. Change the hotels<\/span>/);
  const part = barOf(mixTestHtml(DATA, brief, result, (s) => { s.s[1] = 'no-such-stay'; }));
  assert.match(slotOf(part, 'hotel'), /class="ibslot ibempty"[\s\S]*<span class="ibm">1 of 2 hotels<\/span><span class="sr">, <\/span><span class="ibs num">Choose a hotel in Porto<\/span>/);
  assert.doesNotMatch(bar, /undefined|NaN|\[object/);
});

test('itinerary bar motion: changed slots fill and the total rolls, never on the first draw or with reduced motion', () => {
  const a = { flight: 'f1', hotel: 's1', total: 2000 };
  assert.deepEqual(barMotion(null, a, false), { fill: [], roll: null }, 'first draw: still');
  assert.deepEqual(barMotion(a, { ...a }, false), { fill: [], roll: null }, 'a redraw with the same pick: still');
  assert.deepEqual(barMotion(a, { flight: 'f1', hotel: 's2', total: 2450 }, false), { fill: ['hotel'], roll: { from: 2000, to: 2450 } });
  assert.deepEqual(barMotion(a, { flight: 'f2', hotel: '', total: null }, false), { fill: ['flight'], roll: null }, 'an emptied slot does not fill; no total, no roll');
  assert.deepEqual(barMotion(a, { flight: 'f2', hotel: 's2', total: 2450 }, true), { fill: [], roll: null }, 'reduced motion: nothing moves');
  assert.equal(ROLL_MS, 240);
  assert.equal(rollAt(2000, 2450, 0), 2000);
  assert.equal(rollAt(2000, 2450, 1), 2450);
  assert.equal(rollAt(2000, 2450, 1.4), 2450);
  const mid = rollAt(2000, 2450, 0.5);
  assert.ok(mid > 2225 && mid < 2450 && Number.isInteger(mid), 'eased out, whole dollars');
  assert.ok(rollAt(2450, 2000, 0.5) < 2225, 'rolls down too');
  // The page: slots open their step; the bar animates after every redraw; reduced motion gates it.
  assert.match(app, /querySelectorAll\('\[data-slot\]'\)\.forEach\(\(b\) => b\.addEventListener\('click', \(\) => openStep\(st, b\.dataset\.slot\)\)\);\s*animateBar\(st, box\);/);
  assert.match(app, /const mo = barMotion\(st\.bar, next, reducedMotion\(\)\);/);
});

/** The new block at the end of styles.css (roadmap #26). */
const block = css.slice(css.indexOf('/* ===== Roadmap #26'));

test('#26 CSS: the capsule fills ≤ 240 ms with existing tokens; reduced motion stills it; tabular total', () => {
  assert.ok(block.length > 100, 'one block at the end');
  assert.match(block, /\.ibslot\.ibfill\{animation:ibfill var\(--dur-hover\) var\(--ease-out\)/, '200 ms, the drawer curve');
  assert.match(block, /@media \(prefers-reduced-motion:reduce\)\{\.ibslot\{transition:none\}\.ibslot\.ibfill\{animation:none\}\}/);
  assert.match(block, /\.ibtot\{[^}]*font-variant-numeric:tabular-nums/);
  assert.match(block, /\.ibslot\{[^}]*min-height:44px/);
  assert.deepEqual(scanCss(css).offenders, [], 'on the scale');
});

test('#26 phones (≤ 640 px): the bar is fixed in thumb reach above the safe area, the page padded for it, 44 px targets, 16 px inputs (no zoom jump)', () => {
  const phone = block.slice(block.indexOf('@media (max-width:640px)'));
  assert.match(phone, /\.mixbar\{position:fixed;left:0;right:0;bottom:0;/);
  assert.match(phone, /env\(safe-area-inset-bottom,0px\)/);
  assert.match(phone, /\.page:has\(\.mixbar\)\{padding-bottom:var\(--ibar-h/);
  assert.match(block, /html:has\(\.mixbar\)\{scroll-padding-bottom:var\(--ibar-h/);
  assert.match(phone, /\.pbar\{[^}]*padding-bottom:calc\(var\(--s-4\) \+ env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(phone, /font-size:var\(--fs-body\)/, 'inputs at 16 px: iOS does not zoom when the keyboard opens');
  assert.match(app, /--ibar-h/);
  // viewport-fit=cover makes env(safe-area-inset-*) real on iPhones.
  assert.match(fs.readFileSync(path.join(ROOT, 'src/ui/template.html'), 'utf8'), /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.match(fs.readFileSync(path.join(ROOT, 'app/layout.tsx'), 'utf8'), /viewportFit: 'cover'/);
});
