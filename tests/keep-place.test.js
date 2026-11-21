// Roadmap #13 (calm loading) and #18 (keep my place). Fixtures, fake storage and source checks
// only: no calls, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoute, plansHash, planHash, parsePick, pickQuery, samePick } from '../src/ui/share.js';
import { readPlace, writePlace, cleanPlace, placeNote, sessionStore } from '../src/ui/place.js';
import { mixTestHtml } from '../src/ui/app.js';
import { LIST_STEP } from '../src/curation/rank.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const placeSrc = fs.readFileSync(path.join(ROOT, 'src/ui/place.js'), 'utf8');
const DATA = { config, places, airports, offers };
const ID = '0b6f6f1e-3c1a-4d2b-9a55-1f0c2b7e9d10';

/** A Storage stand-in: a Map, or one whose every call throws (private mode, quota, blocked site data). */
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k), _m: m };
}
const brokenStore = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };

test('#18 the share link carries the pair: parse and serialize round-trip (1 city, 2 cities, ids with colons)', () => {
  const one = { f: 'ig-d2f7174d6b9d4789b27ece8cc8c1de54', s: 'la-lp1a8f5d-rfn', c: 'business' };
  const h = plansHash(ID, one);
  assert.equal(h, `#/trip/${ID}?f=ig-d2f7174d6b9d4789b27ece8cc8c1de54&s=la-lp1a8f5d-rfn&c=business`);
  assert.deepEqual(parseRoute(h), { name: 'plans', runId: ID, key: null, pick: one });
  const two = { f: ['ig-a', 'ig-b', 'ig-c'], s: ['la-x-low', 'la-y-low'], c: null };
  assert.deepEqual(parseRoute(plansHash(ID, two)).pick, two);
  const tp = { f: 'tp-TP1234-2027-03-12T10:00-2027-03-16', s: 'kix-umeda', c: null };
  assert.deepEqual(parseRoute(plansHash(ID, tp)).pick, tp, 'Travelpayouts ids keep their colons');
  // Economy (the search's own cabin) needs no c; no pick → the plain link, as before.
  assert.equal(plansHash(ID, { f: 'a', s: 'b', c: null }), `#/trip/${ID}?f=a&s=b`);
  assert.equal(plansHash(ID), `#/trip/${ID}`);
  assert.equal(plansHash(null, one), '#/plans', 'no run id: the in-page route, no pick');
  assert.deepEqual(parseRoute(`#/trip/${ID}`), { name: 'plans', runId: ID, key: null }, 'a plain link is unchanged');
  assert.ok(samePick(one, parseRoute(h).pick));
  assert.ok(!samePick(one, { ...one, c: null }));
  // A Plan link ignores any query; the hash after it still names the plan.
  assert.deepEqual(parseRoute(`${planHash(ID, 'cheapest')}?f=a`), { name: 'plan', runId: ID, key: 'cheapest' });
});

test('#18 a malformed pick is dropped part by part; the route still opens the trip; never throws', () => {
  assert.equal(parsePick(''), null);
  assert.equal(parsePick('x=1'), null);
  assert.deepEqual(parsePick('f=<script>&s=la-ok-low&c=jet'), { f: null, s: 'la-ok-low', c: null });
  assert.deepEqual(parsePick(`f=${'a'.repeat(121)}&c=business`), { f: null, s: null, c: 'business' });
  assert.deepEqual(parsePick('f=a,b,c,d,e'), null, 'more parts than any trip has');
  assert.deepEqual(parsePick('f=%E0%A4%A&s=b'), { f: null, s: 'b', c: null }, 'bad escapes are harmless');
  for (const q of ['f=a b', 'f=me@mail.com', 'f=a/b', 'f=a%20b']) assert.equal(parsePick(q), null, q);
  assert.equal(parseRoute(`#/trip/${ID}?f=<b>`).name, 'plans');
  assert.equal(parseRoute(`#/trip/${ID}?f=<b>`).pick, undefined);
  assert.equal(parseRoute(`#/trip/${ID}x?f=a`).name, 'trip_missing');
});

test('#18 no personal data in the link: only id-shaped values are written', () => {
  assert.equal(pickQuery({ f: 'Kamal Darchini', s: 'kamal@example.com' }), '');
  assert.equal(pickQuery({ f: 'a', s: 'Hotel Avenida, Lisbon' }), '?f=a');
  assert.equal(pickQuery({ f: 'a', c: 'jet' }), '?f=a');
  assert.equal(pickQuery(null), '');
  // The page builds the pick from ids and the cabin only.
  assert.match(app, /return \{ f: st\.f, s: st\.s, c: st\.cabin !== baseCabin\(S\.brief\) \? st\.cabin : null \};/);
});

test('#18 the place is kept per run in sessionStorage; storage that throws or is missing is harmless', () => {
  const st = memStore();
  const place = { step: 'hotel', f: 'ig-1', s: 'la-2-low', cabin: 'premium_economy', lists: { mixf: { open: true, sort: 'price', filters: ['max1'], shown: 20 } }, y: 812.4 };
  assert.equal(writePlace(st, ID, place), true);
  assert.deepEqual(readPlace(st, ID), { ...place, y: 812 });
  assert.equal(readPlace(st, 'another-run'), null, 'per run');
  assert.ok([...st._m.keys()].every((k) => k === `itinera-place-${ID}`));
  // Broken, missing or junk storage: no throw, nothing restored.
  assert.equal(writePlace(brokenStore, ID, place), false);
  assert.equal(readPlace(brokenStore, ID), null);
  assert.equal(writePlace(null, ID, place), false);
  assert.equal(readPlace(null, ID), null);
  assert.equal(readPlace(undefined, ID), null);
  st.setItem(`itinera-place-${ID}`, '{not json');
  assert.equal(readPlace(st, ID), null);
  st.setItem(`itinera-place-${ID}`, '[1,2]');
  assert.equal(readPlace(st, ID), null);
  assert.doesNotThrow(() => sessionStore());
  // Every storage touch in place.js sits in a try.
  assert.equal((placeSrc.match(/storage\.(getItem|setItem)/g) || []).length, 2);
  assert.match(placeSrc, /try \{\s*const raw = storage\.getItem/);
  assert.match(placeSrc, /try \{\s*storage\.setItem/);
  assert.match(placeSrc, /try \{ return typeof sessionStorage/);
});

test('#18 a kept place is checked field by field (a hand-edited entry cannot break the page)', () => {
  assert.equal(cleanPlace(null), null);
  assert.equal(cleanPlace('x'), null);
  assert.deepEqual(cleanPlace({}), {});
  const c = cleanPlace({ step: 'review', f: 'bad id!', s: ['la-1', 'la-2'], cabin: '<b>', y: -4, lists: { mixf: { open: 'yes', sort: 'Price!', filters: ['max1', 3, 'Nope Nope'], shown: 1e9 }, evil: { open: true }, mixh: null } });
  assert.deepEqual(c, { s: ['la-1', 'la-2'], lists: { mixf: { open: false, sort: 'rec', filters: ['max1'], shown: 500 } } });
  assert.match(placeNote('unknown'), /^That pick isn't part of this trip's results, so this shows our suggestion\.$/);
  assert.equal(placeNote('cabin', 'Business', 'Economy'), "Business prices aren't loaded in this tab, so this shows Economy. Tap Business to see its price.");
});

const checkedValue = (html, name) => { const m = new RegExp(`name="${name}" value="([^"]+)" checked`).exec(html); return m && m[1]; };

test('#18 a shared or kept pick opens on that pair; an unknown id falls back to the suggestion with one calm line', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  let def = null;
  mixTestHtml(DATA, brief, result, (st) => { def = { f: st.f, s: st.s, hotels: st.m.hotels.map((h) => h.id) }; });
  const other = result.flights.find((f) => f.id !== def.f && Number.isFinite(f.total) && !(f.failures || []).length);
  assert.ok(other, 'the fixture has a second passing flight');
  const stay = def.hotels.find((id) => id !== def.s);
  // A known pair: both radios checked, no note, the hotel step open as kept.
  const h = mixTestHtml(DATA, brief, result, (st, x) => { x.applyView({ step: 'hotel' }); x.applyPick({ f: other.id, s: stay }); });
  assert.equal(checkedValue(h, 'mixh'), stay);
  assert.doesNotMatch(h, /class="small info mnote"/);
  assert.match(h, /<li aria-current="step"><span class="msn num">2<\/span>Hotel<\/li>/);
  const hf = mixTestHtml(DATA, brief, result, (st, x) => x.applyPick({ f: other.id, s: stay }));
  assert.equal(checkedValue(hf, 'mixf'), other.id);
  // Unknown ids: the suggested pair, and the note says so once.
  const u = mixTestHtml(DATA, brief, result, (st, x) => x.applyPick({ f: 'ig-gone', s: 'la-gone-low' }));
  assert.equal(checkedValue(u, 'mixf'), def.f);
  assert.equal((u.match(/class="small info mnote" role="status"/g) || []).length, 1);
  assert.match(u, /That pick isn&#39;t part of this trip&#39;s results, so this shows our suggestion\./);
  assert.doesNotMatch(u, /undefined|NaN|\[object|ig-gone/);
  // A wrong-shaped pick (2-city ids on a 1-city trip) is unknown too.
  assert.match(mixTestHtml(DATA, brief, result, (st, x) => x.applyPick({ f: ['a', 'b'], s: stay })), /class="small info mnote"/);
});

test('#18 a kept cabin that needs loading is never loaded by itself: Economy stays selected, with a note', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  let def = null;
  const h = mixTestHtml(DATA, brief, result, (st, x) => { def = st.f; x.applyPick({ f: 'ig-some-business-fare', s: null, c: 'business' }); assert.equal(st.cabin, 'economy'); assert.equal(st.pending, null); });
  assert.equal(checkedValue(h, 'mixf'), def, 'the search\'s own Recommended flight');
  // Sample data has no cabin control, so the note doesn't point at a button; live, it says "Tap Business".
  assert.match(h, /Business prices aren&#39;t available here, so this shows Economy\./);
  assert.match(app, /placeNote\(showCabins\(st\) \? 'cabin' : 'cabin_off'/);
  assert.equal(placeNote('cabin_off', 'Business', 'Economy'), "Business prices aren't available here, so this shows Economy.");
  // The page's restore path makes no call: applyPick never reaches chooseCabin or searchCabin.
  const fn = app.slice(app.indexOf('function applyPick('), app.indexOf('function savePlace('));
  assert.doesNotMatch(fn, /chooseCabin|searchCabin|BACKEND|fetch\(/);
  assert.match(fn, /else \{ st\.cabin = base; cabinNote = want; \}/);
});

test('#18 kept list state is restored and cleaned (unknown sorts and filters dropped, rows rounded to Show 10 more)', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  let lists = null;
  const h = mixTestHtml(DATA, brief, result, (st, x) => { x.applyView({ lists: { mixf: { open: true, sort: 'duration', filters: ['max1', 'teleport'], shown: 13 }, mixh: { open: false, sort: 'nope', filters: [], shown: 0 } } }); lists = st.lists; });
  assert.deepEqual(lists.mixf, { open: true, sort: 'duration', filters: ['max1'], shown: 2 * LIST_STEP });
  assert.deepEqual(lists.mixh, { open: false, sort: 'rec', filters: [], shown: LIST_STEP });
  assert.match(h, /<option value="duration" selected>/);
  assert.match(h, /data-filt="mixf:max1" aria-pressed="true"/);
});

test('#18 2 cities: a kept pair per leg and city; a part that is unknown keeps its suggestion', () => {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  let def = null;
  mixTestHtml(DATA, b, result, (st) => { def = { f: [...st.f], s: [...st.s] }; });
  let got = null;
  const h = mixTestHtml(DATA, b, result, (st, x) => { x.applyPick({ f: [def.f[0], 'ig-gone', def.f[2]], s: def.s }); got = { f: [...st.f], s: [...st.s] }; });
  assert.deepEqual(got, def, 'the unknown leg keeps its suggestion');
  assert.match(h, /class="small info mnote"/);
  const ok = mixTestHtml(DATA, b, result, (st, x) => x.applyPick({ f: def.f, s: def.s }));
  assert.doesNotMatch(ok, /class="small info mnote"/);
});

test('#18 the page keeps its place on Back, refresh and leaving, and restores the scroll (source checks)', () => {
  assert.match(app, /restorePlace\(S\.mix\); \/\/ roadmap #18/);
  assert.match(app, /if \(S\.routeName === 'plans' && r\.name !== 'plans'\) savePlace\(\{ scroll: true, leaving: true \}\);/);
  assert.match(app, /const y = keptScroll\(\);\s*window\.scrollTo\(0, y\);/);
  assert.match(app, /window\.addEventListener\('pagehide'/);
  assert.match(app, /history\.scrollRestoration = 'manual'/);
  assert.match(app, /try \{ history\.replaceState\(history\.state, '', want\); \} catch/);
  assert.match(app, /if \(S\.runId\) writePlace\(sessionStore\(\), S\.runId, place\);/);
  // The copied link opens on the pair chosen when it's copied.
  assert.match(app, /plansHash\(S\.runId, pickOf\(S\.mix\)\)/);
  // No new calls in the place code.
  const sec = app.slice(app.indexOf('// ---- Roadmap #18: keep my place'), app.indexOf('/** The badge on a mix card'));
  assert.doesNotMatch(sec, /fetch\(|BACKEND|searchCabin|loadRun/);
  assert.doesNotMatch(placeSrc, /fetch\(|import /);
});

test('#13 calm loading: a share link opens on quiet shapes in the real layout, then fades in (≤ 200 ms, none with reduced motion)', () => {
  // Plans and Plan each get their own skeleton; a slow read never shows a blank page.
  assert.match(app, /app\(\)\.innerHTML = tripOpenSkeleton\(name\);/);
  assert.match(app, /<div class="studio tripopen skpage" aria-busy="true">/);
  assert.match(app, /<div class="planview tripopen skpage" aria-busy="true">/);
  assert.match(app, /<div class="mgrid mflights">\$\{skeletonCard\('flight'\)\.repeat\(3\)\}<\/div>/);
  assert.match(app, /openTrip\(r\.runId, h, r\.name\)/);
  assert.match(app, /fadeIn\(app\(\)\.querySelector\('\.stage, \.panel'\)\)/);
  // The fade: skipped with reduced motion, and the CSS keeps it under 200 ms and off with reduced motion.
  assert.match(app, /function fadeIn\(el\) \{\s*if \(!el \|\| reducedMotion\(\)\) return;/);
  assert.match(css, /\.appear\{transition:opacity 180ms var\(--ease\)\}/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\.skbar,\.skcard i,\.skstrip i\{animation:none\}\.appear,\.appear\.pre\{transition:none;opacity:1\}\}/);
  // The Searching skeleton's style (mist pills, the same pulse), and #app is never empty before the script runs.
  assert.match(css, /\.skbar,\.skcard i,\.skstrip i\{display:block;height:10px;border-radius:var\(--r-pill\);background:var\(--mist\);animation:skel 1\.6s/);
  assert.match(css, /#app:empty::before\{content:""/);
});

test('#13 the cabin load (#73) shows card shapes where its picks will be; the late area notes update in place', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const h = mixTestHtml(DATA, brief, result, (st) => { st.pending = 'business'; });
  assert.match(h, /<div class="mgrid mflights skcards" id="mfH_wait" aria-busy="true" aria-label="Loading business prices">/);
  assert.equal((h.match(/class="mcard skcard skflight"/g) || []).length, 3);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  assert.match(css, /\.skcard\{cursor:default;gap:var\(--s-3\);min-height:232px\}/, 'the shapes hold a card\'s height');
  assert.match(app, /const appear = \(\) => fadeIn\(document\.querySelector\('#mixWrap \.mflights'\)\);/);
  // Area notes after the traveler started reading: redraw in place, keeping the card at the top still.
  assert.match(app, /const a = readingAnchor\(\);[\s\S]{0,200}redrawMix\(sel\);\s*keepReadingAnchor\(a\);/);
  assert.match(app, /if \(Math\.abs\(d\) >= 1\) window\.scrollBy\(0, d\);/);
});
