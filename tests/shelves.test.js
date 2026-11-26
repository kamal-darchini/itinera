// Decision #75 (Kamal round 10): hotel category shelves. "Show more, but organized and categorized
// so the user is not overwhelmed." Fixtures and synthetic offers only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  hotelShelves, shelfTest, shelfLabel, shelfMembers, readingSignals, shelfOrder, SHELF_TABLE, SHELF_MAX, SHELF_MIN_CARDS,
  SHELF_MAX_CARDS, SHELF_MAX_PER_HOTEL, CATEGORY_STEP,
} from '../src/curation/shelves.js';
import { walkLimit } from '../src/curation/checks.js';
import { hotelPicks, onePerHotel } from '../src/curation/rank.js';
import { fmtMoney } from '../src/curation/time.js';
import { mixTestHtml } from '../src/ui/app.js';
import { cleanPlace } from '../src/ui/place.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSample, searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { runCuration } from '../src/curation/engine.js';
import { config, places, airports, offers, NOW, TODAY, makeBrief, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const shelvesSrc = fs.readFileSync(path.join(ROOT, 'src/curation/shelves.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');

/** A judged stay, as the shelves read it. */
function st(id, total, { score = 8.5, count = 300, walk = 12, stars = 4, free = true, type = 'Hotel', room = {}, failures = [] } = {}) {
  return { id, name: `Hotel ${id}`, total, nights: 4, failures, stars, type, room, walk_min: walk, minutes_to_anchor: walk, review: { score10: score, count }, cancellation: { free } };
}

/** 24 hotels with every kind of shelf in them. */
function bigPool() {
  const out = [];
  for (let i = 0; i < 24; i++) {
    out.push(st(`h${i}`, 600 + i * 70, {
      stars: i % 3 === 0 ? 5 : i % 3 === 1 ? 4 : 3,
      score: 7.6 + (i % 7) * 0.3,
      count: i % 5 === 0 ? 40 : 250,
      walk: 3 + ((i * 7) % 30),
      free: i % 2 === 0,
      type: i % 4 === 3 ? 'Apartment' : 'Hotel',
    }));
  }
  return out;
}
const toggles = (over = {}) => ({ ...makeBrief().toggles, ...over });
const READINGS = {
  plain: makeBrief(),
  luxuryWalk: makeBrief({ toggles: toggles({ walkable: { on: true, mark: 'read' }, hotel_class: { on: true, mark: 'read', min_stars: 5, budget: false } }) }),
  budget: makeBrief({ budget: { amount: 4000, mark: 'read' }, toggles: toggles({ hotel_class: { on: false, mark: 'read', min_stars: 4, budget: true } }) }),
  family: makeBrief({ travelers: { adults: 2, children: [{ age: 8 }, { age: 11 }], mark: 'read', ages_missing: false } }),
};
const shelvesFor = (brief, pool = bigPool(), extra = {}) => {
  const hp = hotelPicks(pool, brief, { walkMax: 15 });
  return { hp, shelves: hotelShelves(pool, brief, { walkMax: 15, anchor: 'Chiado', score: hp.score, picks: hp.picks.map((p) => p.offer), ...extra }) };
};




/** The Lisbon sample with 16 more synthetic stays (copies of the fixture's, other prices and classes). */
function richLisbon(edits = []) {
  const route = offers.routes['seattle>lisbon'];
  const more = [];
  for (let i = 0; i < 16; i++) {
    const base = route.stays[i % route.stays.length];
    more.push({
      ...base, id: `syn-${i}`, hotel_id: `syn-${i}`, name: `Sample Stay ${i}`,
      stars: [5, 4, 5, 3][i % 4], type: 'Hotel',
      review: { score: 8 + (i % 5) * 0.4, scale: 10, count: 120 + i * 10 },
      price: { ...base.price, nightly: 90 + i * 17 },
      to_anchor: { walk_min: 2 + i, transit_min: 8 + i },
      cancellation: i % 3 ? { free: true, free_until_days_before: 2 } : { free: false },
    });
  }
  const rich = { ...offers, routes: { ...offers.routes, 'seattle>lisbon': { ...route, stays: [...route.stays, ...more] } } };
  let brief = parseTrip(LISBON_TEXT, places, TODAY);
  brief = setBriefField(brief, 'dates', LISBON_DATES, places);
  for (const [f, v] of edits) brief = setBriefField(brief, f, v, places);
  const found = searchSample(brief, rich, airports, NOW);
  const result = runCuration({ brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config, airports, now: NOW });
  return { brief, result, data: { config, places, airports, offers: rich } };
}

// ---- Decision #80 (Kamal): "select each category and then see the hotels" -------------------------

/** The options the page's Recommended score and categories read (rankOpts in app.js). */
const appOpts = (brief) => ({ walkMax: walkLimit(brief, config), minReview: config.stay_checks.S2_min_score_out_of_10, walkStressed: false, emphasis: [] });
const walkMax = (brief) => appOpts(brief).walkMax;
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The chips of one hotel step: [{ key, label, count, selected, tabindex }]. */
const chipsOf = (h, name = 'mixh') => [...h.matchAll(new RegExp(`<button type="button" role="tab" class="mcat" id="${name}_cat_([a-z]+)" data-cat="${name}\\|[a-z]+" aria-selected="(true|false)" aria-controls="${name}_catp" tabindex="(0|-1)">([^<]+) <span class="mcatn num">· (\\d+)</span></button>`, 'g'))]
  .map((m) => ({ key: m[1], selected: m[2] === 'true', tabindex: m[3], label: m[4], count: Number(m[5]) }));
const panelOf = (h, name = 'mixh') => h.slice(h.indexOf(`id="${name}_catp"`), h.indexOf(`id="${name}_catp"`) >= 0 ? h.indexOf('class="mall"', h.indexOf(`id="${name}_catp"`)) : 0);
const cardIds = (html, name = 'mixh') => [...html.matchAll(new RegExp(`name="${name}" value="([^"]+)"`, 'g'))].map((m) => m[1]);

test('#80 the hotel step: one chip row (a tablist, Recommended first, then the categories in reading order with counts) and one grid', () => {
  const { brief, result, data } = richLisbon();
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  assert.match(h, /<div class="mcats" role="tablist" aria-label="Hotel categories" data-cats="mixh">/);
  const chips = chipsOf(h);
  assert.ok(chips.length >= 3 && chips.length <= 1 + SHELF_MAX, `${chips.length} chips`);
  // GRID-1: a category with no hotel isn't drawn ("Historic & unique · 0").
  assert.ok(chips.every((c) => c.count > 0), chips.map((c) => `${c.key} ${c.count}`).join(', '));
  assert.equal(chips[0].key, 'rec');
  assert.equal(chips[0].label, 'Recommended');
  // Exactly one chip selected, and it alone is in the tab order (roving tabindex; arrows move between them).
  assert.deepEqual(chips.filter((c) => c.selected).map((c) => c.key), ['rec']);
  assert.ok(chips.every((c) => (c.selected ? c.tabindex === '0' : c.tabindex === '-1')));
  assert.match(app, /k === 'ArrowRight' \? \(i \+ 1\) % tabs\.length : k === 'ArrowLeft'/);
  assert.match(app, /k === 'Home' \? 0 : k === 'End' \? tabs\.length - 1/);
  // The tab panel is labelled by the selected chip; the grid is one radiogroup.
  assert.match(h, /<div class="mcatp" id="mixh_catp" role="tabpanel" aria-labelledby="mixh_cat_rec">/);
  assert.match(panelOf(h), /<div class="mgrid mhotels" role="radiogroup" aria-labelledby="mixh_cat_rec">/);
  assert.equal((h.match(/class="mgrid mhotels"/g) || []).length, 1, 'one grid, not a stack of shelves');
  // The categories and their order are the shelves', from the reading (#57); each count is its shelf's count.
  const { shelves } = (() => {
    const all = onePerHotel(result.staysFor(result.plans[0].flight));
    const hp = hotelPicks(all, brief, appOpts(brief));
    return { shelves: hotelShelves(all, brief, { ...appOpts(brief), brief, anchor: 'Chiado', score: hp.score, picks: hp.picks.map((p) => p.offer) }) };
  })();
  assert.deepEqual(chips.slice(1).map((c) => c.key), shelves.filter((x) => x.count > 0).map((x) => x.key));
  // Gone: the sideways shelves and their previous/next buttons.
  assert.doesNotMatch(h, /class="mshelf"|class="mshtrack"|data-shnav|class="mshbtn"/);
  assert.doesNotMatch(app, /function shelfRowHtml|SHELF_TILES_SEEN|st\.sx/);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
});

test('#80 switching category: its hotels in the grid, 6 at a time, Show 6 more up to its full count, See all in this category', () => {
  const { brief, result, data } = richLisbon();
  result.layout = { stories: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`Sample Stay ${i}`, 'restored old house'])) };
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  const big = chipsOf(h0).filter((c) => c.key !== 'rec').sort((a, b) => b.count - a.count)[0];
  assert.ok(big.count > CATEGORY_STEP, `the biggest category holds ${big.count}`);
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.cats = { mixh: { key: big.key, shown: CATEGORY_STEP } }; });
  const chips = chipsOf(h);
  assert.deepEqual(chips.filter((c) => c.selected).map((c) => c.key), [big.key]);
  assert.match(h, new RegExp(`role="tabpanel" aria-labelledby="mixh_cat_${big.key}"`));
  const panel = panelOf(h);
  const ids = cardIds(panel);
  assert.equal(ids.length, CATEGORY_STEP, 'the first 6');
  // Every card in the grid is a member of the category (its test), in the category's own order.
  const all = onePerHotel(result.staysFor(result.plans[0].flight));
  const hp = hotelPicks(all, brief, appOpts(brief));
  const members = shelfMembers(big.key, all, brief, { ...appOpts(brief), brief, anchor: 'Chiado', score: hp.score, stories: result.layout.stories });
  assert.equal(members.length, big.count, 'the chip count is the category\'s full count');
  assert.deepEqual(ids, members.slice(0, CATEGORY_STEP).map((s) => s.id));
  const left = big.count - CATEGORY_STEP;
  assert.match(panel, new RegExp(`data-catmore="mixh">Show ${Math.min(CATEGORY_STEP, left)} more</button>`));
  assert.match(panel, new RegExp(`data-shelfall="mixh\\|${big.key}">See all ${big.count} in this category</button>`));
  // Show 6 more, until every hotel of the category shows; then the button goes.
  const h2 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.cats = { mixh: { key: big.key, shown: 2 * CATEGORY_STEP } }; });
  assert.equal(cardIds(panelOf(h2)).length, Math.min(big.count, 2 * CATEGORY_STEP));
  const h3 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.cats = { mixh: { key: big.key, shown: 500 } }; });
  assert.equal(cardIds(panelOf(h3)).length, big.count);
  assert.doesNotMatch(panelOf(h3), /data-catmore=/);
  // A category the reading doesn't show falls back to Recommended.
  const h4 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.cats = { mixh: { key: 'nope', shown: 6 } }; });
  assert.deepEqual(chipsOf(h4).filter((c) => c.selected).map((c) => c.key), ['rec']);
  // The switch keeps the page still (the chip row stays where it was) and fades the grid (≤ 200 ms, none with reduced motion).
  const fn = app.slice(app.indexOf('function wireCategories('), app.indexOf('/** "Review plan →"'));
  assert.match(fn, /const top = row \? row\.getBoundingClientRect\(\)\.top : null;/);
  assert.match(fn, /window\.scrollBy\(0, d\)/);
  assert.match(fn, /fadeIn\(document\.getElementById\(`\$\{name\}_catp`\)\)/);
  assert.doesNotMatch(fn, /fetch\(|BACKEND/);
});

test('#80 one hotel chosen: its radio is checked wherever it shows; Compare works in a category', () => {
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  const key = chipsOf(h0).filter((c) => c.key !== 'rec')[0].key;
  const hk = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.cats = { mixh: { key, shown: 6 } }; });
  const id = cardIds(panelOf(hk))[1];
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.s = id; s.cats = { mixh: { key, shown: 6 } }; s.lists = { mixh: { open: true, sort: 'rec', filters: [], shown: 50 } }; });
  const checked = [...h.matchAll(/name="(mixh(?:_all)?)" value="([^"]+)" checked/g)];
  assert.ok(checked.length >= 2, 'in the grid and in the list');
  assert.ok(checked.every((m) => m[2] === id), 'only the chosen hotel is checked');
  assert.equal(new Set(checked.map((m) => m[1])).size, checked.length, 'one checked radio per group');
  // Chosen in a category, it doesn't jump into Recommended.
  const hr = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.s = id; });
  if (!cardIds(panelOf(h0)).includes(id)) assert.ok(!cardIds(panelOf(hr)).includes(id));
  assert.match(panelOf(hk), /data-cmp="mixh\|card\|/);
  assert.match(h, /id="mixReview">Review plan →/);
});

test('#80 keep my place: the category and rows shown are kept, cleaned and restored', () => {
  const p = cleanPlace({ cats: { mixh: { key: 'five', shown: 13 }, mixf: { key: 'five' }, mixh2: { key: 'BAD!', shown: 6 }, mixh1: { key: 'x', shown: 9999 } }, sx: { mixh_sh_five: 5 } });
  assert.deepEqual(p.cats, { mixh: { key: 'five', shown: 13 }, mixh1: { key: 'x', shown: 500 } });
  assert.equal(p.sx, undefined, 'the old sideways-scroll field is dropped');
  assert.equal(cleanPlace({}).cats, undefined);
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  const big = chipsOf(h0).filter((c) => c.key !== 'rec').sort((a, b) => b.count - a.count)[0];
  let cats = null;
  const h = mixTestHtml(data, brief, result, (s, t) => { t.applyView(cleanPlace({ step: 'hotel', cats: { mixh: { key: big.key, shown: 7 } } })); cats = s.cats; });
  assert.deepEqual(cats.mixh, { key: big.key, shown: 2 * CATEGORY_STEP }, 'rows shown round up to Show 6 more');
  assert.deepEqual(chipsOf(h).filter((c) => c.selected).map((c) => c.key), [big.key]);
  assert.equal(cardIds(panelOf(h)).length, Math.min(big.count, 2 * CATEGORY_STEP));
  const h2 = mixTestHtml(data, brief, result, (s, t) => { t.applyView({ step: 'hotel', cats: { mixh: { key: 'teleport', shown: 6 } } }); });
  assert.deepEqual(chipsOf(h2).filter((c) => c.selected).map((c) => c.key), ['rec']);
  assert.match(app, /cmp: st\.cmp \|\| \{\}, cats: st\.cats \|\| \{\}, y \};/);
});

test('#75 a category\'s See all opens the list filtered to it, with a chip that clears it', () => {
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  // The category holding the fewest hotels, so the filter visibly narrows the list.
  const small = chipsOf(h0).filter((c) => c.key !== 'rec').sort((a, b) => a.count - b.count)[0];
  const { key, count: n, label } = small;
  assert.ok(n < Number((h0.match(/See all (\d+) hotels<\/button>/) || [])[1]), 'the category is a part of the list');
  const row = SHELF_TABLE.find((r) => r.key === key);
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.lists = { mixh: { open: true, shelf: key, sort: row.sort, filters: [], shown: 50 } }; });
  const list = h.slice(h.indexOf('id="mixh_list"'));
  assert.match(list, new RegExp(`data-shelfoff="mixh" aria-pressed="true" aria-label="${reEsc(label)}: remove this filter">`));
  const main = list.split('<p class="mlgh">')[0];
  assert.equal((main.match(/class="mrow hrow/g) || []).length, n, 'the list shows the category\'s count');
  assert.match(list, new RegExp(`<p class="small ash mlcount" aria-live="polite">${n} of \\d+ hotels match`));
  const h2 = mixTestHtml(data, brief, result, (s, t) => { s.step = 'hotel'; t.applyView({ lists: { mixh: { open: true, sort: 'rec', filters: [], shown: 10, shelf: 'nope' } } }); });
  assert.doesNotMatch(h2, /data-shelfoff=/);
  const h3 = mixTestHtml(data, brief, result, (s, t) => { s.step = 'hotel'; t.applyView(cleanPlace({ lists: { mixh: { open: true, sort: row.sort, filters: [], shown: 10, shelf: key } } })); });
  assert.match(h3, /data-shelfoff="mixh"/);
});

test('#75 2 cities: each city gets its own categories when its hotels allow, with no errors', () => {
  // The sample's 2-city pools are small: whatever shows must keep the rules; nothing may break.
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  const h = mixTestHtml({ config, places, airports, offers }, b, result, (s) => { s.step = 'hotel'; });
  assert.equal((h.match(/class="mgrid mhotels"/g) || []).length, 2, 'each city keeps its grid');
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  for (const m of h.matchAll(/data-cats="(mixh\d?)"/g)) assert.match(m[1], /^mixh\d$/, 'a city\'s chips use its own step name');
  // With a pool large enough, a 2-city stay gets its categories and the budget line names the flights and the other hotel.
  const pool = onePerHotel(bigPool());
  assert.equal(pool.length, 24);
  const { shelves } = shelvesFor({ ...b, budget: { amount: 6000, mark: 'read' } }, pool, { multi: true, budget: 6000, budgetLeft: 2000 });
  assert.ok(shelves.length >= 3);
  const ub = shelves.find((x) => x.key === 'underbudget');
  if (ub) assert.equal(ub.sub, `Fits your ${fmtMoney(6000)} with your flights and other hotel`);
});

test('#80 styles: one block, tokens only; only the chip row scrolls sideways on phones, with a fade; 3 / 2 / 1 columns', () => {
  const at = css.indexOf('/* ===== Decision #75 + #80');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('/* ===== Designer audit (Plans)'));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'existing tokens only');
  assert.match(block, /\.mcat\{flex:none;min-height:44px/);
  assert.match(block, /\.mcat\[aria-selected="true"\]\{background:var\(--ink\);color:var\(--sheet\)\}/);
  assert.match(block, /@media \(max-width:640px\)\{[\s\S]*\.mcats\{flex-wrap:nowrap;overflow-x:auto;[^}]*mask-image:linear-gradient/);
  assert.match(block, /@container \(min-width:40rem\)\{\.mcatp \.mhotels\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\}/);
  assert.match(block, /@container \(min-width:26\.25rem\)\{\.mcatp \.mhotels\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  assert.match(block, /\.mshall\{display:inline-flex;align-items:center;min-height:44px/);
  assert.match(block, /@media \(prefers-reduced-motion:reduce\)\{\.mcat\{transition:none\}\}/);
  assert.doesNotMatch(css, /\.mshtrack|\.mshnav|\.mshbtn/);
});

test('#75 the prototype build inlines the categories', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itinera-build-'));
  const out = path.join(dir, 'proto.html');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { env: { ...process.env, ITINERA_BUILD_OUT: out }, encoding: 'utf8' });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}${r.stdout}`);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /---- src\/curation\/shelves\.js/);
  assert.match(html, /function hotelShelves\(/);
  assert.match(html, /function shelfMembers\(/);
  assert.match(html, /function wireCategories\(/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- "Stays with a story" (Kamal: "hotels that have something interesting") ----------------------
// Members are the hotels the AI layout gave a story (stubbed here); the reading's structured
// fields and the layout's 'story' emphasis place it (#57). No calls.
const STORIES = { 'Hotel h1': 'former royal palace', 'Hotel h4': 'in a UNESCO-listed old town', 'Hotel h7': 'a converted convent', 'Hotel h10': 'landmark Art Deco building', 'Hotel h13': 'former merchant\'s mansion' };


test('Story: the chip, and on each card in that category a small "Story: …" line labelled AI', () => {
  const { brief, result, data } = richLisbon();
  const stories = { 'Sample Stay 0': 'former convent', 'Sample Stay 1': 'in a UNESCO-listed old town', 'Sample Stay 2': 'landmark palace', 'Sample Stay 3': 'old merchant house' };
  result.layout = { stories };
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  const chip = chipsOf(h0).find((c) => c.key === 'story');
  assert.ok(chip, 'the chip shows');
  assert.equal(chip.label, 'Historic &amp; unique');
  assert.doesNotMatch(panelOf(h0), /class="hline hstory"/, 'Recommended cards carry no story line');
  const h = mixTestHtml(data, brief, result, (s, t) => { t.applyView(cleanPlace({ step: 'hotel', cats: { mixh: { key: 'story', shown: 6 } } })); });
  const panel = panelOf(h);
  assert.equal(cardIds(panel).length, chip.count);
  // HOTEL-2 (decision 116): in its own tab the story is the line each card leads with, in bold, labelled AI.
  assert.equal((panel.match(/<span class="hline hlead"><span class="strong">[^<]+<\/span> <span class="ash">· AI<\/span><\/span>/g) || []).length, chip.count);
  assert.match(panel, /<span class="strong">Former convent<\/span> <span class="ash">· AI<\/span>/);
  assert.doesNotMatch(panel, /class="hline hstory"/, "said once");
  assert.match(h, /Historic buildings, restored old places, former palaces and convents, UNESCO sites, one-of-a-kind stays \(as the AI reads them\)/);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  // A late layout adds the stories in place (the chips row redraws, the reading position kept).
  assert.match(app, /if \(hasStories\) S\.result\.layout = \{ \.\.\.\(S\.result\.layout \|\| \{\}\), stories \};/);
  assert.match(css, /\.hstory\{font-size:var\(--fs-micro\)/);
});


test('Kamal round 12 (#87) + GRID-1: the categories are fixed: Recommended, Best value, Top rated, Historic & unique, in that order; one with no hotel is not drawn', () => {
  const { brief, result, data } = richLisbon();
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  // GRID-1 (decision 105): a category with no hotel isn't drawn ("Historic & unique · 0" was a tab that showed nothing).
  assert.deepEqual(chipsOf(h).map((c) => c.key), ['rec', 'value', 'toprated', 'closest', 'five']); // HOTEL-2: Closest and the stars are tabs of their own
  const none = mixTestHtml(data, brief, result, (s, t) => { t.applyView(cleanPlace({ step: 'hotel', cats: { mixh: { key: 'story', shown: 6 } } })); });
  assert.deepEqual(chipsOf(none).filter((c) => c.selected).map((c) => c.key), ['rec'], 'a kept place on an empty category opens Recommended');
  assert.doesNotMatch(h, /5★ luxury ·|Within your budget/);
});

// ---- HOTEL-2 (decision 116): every tab leads with its own measure; photos in a strip; the facts the traveler picks ----

const leadsOf = (panel) => [...panel.matchAll(/<span class="hline hlead"><span class="strong">([^<]+)<\/span>/g)].map((m) => m[1]);

test('HOTEL-2: each tab\'s cards lead with that tab\'s measure in bold (Top rated: score · reviews; Best value: a night · score; Closest: the walk; 5★: class · score)', () => {
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  const chips = chipsOf(h0);
  const want = { toprated: /^\d\.\d · [\d,]+ reviews$/, value: /^\$[\d,]+\/night · \d\.\d$/, closest: /^\d+ min (walk|by transit) to Chiado$/, five: /^5★ · (\d\.\d|No score)$/ };
  for (const [key, re] of Object.entries(want)) {
    const chip = chips.find((c) => c.key === key);
    assert.ok(chip, key);
    const panel = panelOf(mixTestHtml(data, brief, result, (s, t) => { t.applyView(cleanPlace({ step: 'hotel', cats: { mixh: { key, shown: 24 } } })); }));
    const leads = leadsOf(panel);
    assert.equal(leads.length, cardIds(panel).length, `${key}: every card leads`);
    assert.equal(cardIds(panel).length, chip.count, `${key}: the count is the cards it holds`);
    for (const l of leads) assert.match(l, re, key);
  }
  // Recommended leads with its one-line reason, never its price (the trade-off line says that).
  const rec = leadsOf(panelOf(h0));
  assert.ok(rec.length >= 1);
  for (const l of rec) assert.doesNotMatch(l, /\$/);
});

test('HOTEL-2: the facts on every card follow "Show on cards" (the trip\'s suggestion first); a card shows a strip of the hotel\'s photos with arrows and a count', () => {
  const { brief, result, data } = richLisbon();
  const walk = (v, d = 0) => { if (!v || typeof v !== "object" || d > 8 || typeof v === "function") return; if (v.id === "syn-0" && v.kind === "stay") v.photo = { ...(v.photo || {}), sample: false, main: 'https://img.example/0.jpg', more: [{ url: 'https://img.example/1.jpg' }, { url: 'https://img.example/2.jpg', caption: "Pool" }] }; for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x, d + 1); };
  walk(result);
  // Sample stays carry no photo: give one hotel the photos its details would bring.
  const h = mixTestHtml(data, brief, result, (s) => { s.step = "hotel"; const own = s.m.staysFor; s.m.staysFor = (f) => { const l = own(f); walk(l); return l; }; walk(s.m.hotels); });
  assert.match(h, /<button type="button" class="ul hcfbtn" data-cfopen="mixh" aria-expanded="false" aria-controls="mixh_cf">Show on cards<\/button>/);
  // A city trip starts from the walk to where they stay, then the cancellation, then meals: said once each.
  const panel = panelOf(h);
  assert.ok(panel.includes('data-hcf'), 'the chosen facts line');
  assert.match(panel, /<span class="ash">To Chiado<\/span> <span class="num">about \d+ min walk<\/span>/);
  assert.match(panel, /<span class="ash">Cancellation<\/span> <span class="num">(free|free until [A-Z][a-z]{2} \d+|non-refundable)<\/span>/);
  assert.doesNotMatch(panel, /min walk to Chiado · our estimate/, 'the walk said once');
  assert.match(h, /<span class="hctrk" data-hctrk><img class="pimg" src="https:\/\/img\.example\/0\.jpg" alt="Sample Stay 0, photo 1 of 3"/);
  assert.match(h, /alt="Sample Stay 0, photo 3 of 3: Pool"/);
  assert.match(h, /aria-label="Next photo of Sample Stay 0"/);
  assert.match(h, /<span class="hccount num" aria-hidden="true">1 \/ 3<\/span>/);
  assert.match(css, /\.hctrk > \.pimg\{flex:0 0 100%;min-width:100%;scroll-snap-align:start/);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
});
