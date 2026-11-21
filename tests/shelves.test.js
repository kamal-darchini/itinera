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
  hotelShelves, shelfTest, shelfLabel, readingSignals, shelfOrder, SHELF_TABLE, SHELF_MAX, SHELF_MIN_CARDS,
  SHELF_MAX_CARDS, SHELF_MAX_PER_HOTEL,
} from '../src/curation/shelves.js';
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

test('#75 which shelves, and their order, follow the reading (#57), not raw words', () => {
  const keys = (b, extra) => shelvesFor(b, bigPool(), extra).shelves.map((x) => x.key);
  assert.deepEqual(keys(READINGS.plain), ['closest', 'value', 'toprated', 'five', 'freecancel']);
  assert.deepEqual(keys(READINGS.luxuryWalk), ['closest', 'five', 'toprated', 'value', 'freecancel']);
  assert.deepEqual(keys(READINGS.budget, { budget: 4000, budgetLeft: 1500 }).slice(0, 3), ['value', 'underbudget', 'closest']);
  assert.deepEqual(keys(READINGS.family).slice(0, 3), ['family', 'value', 'freecancel']);
  // The layout's emphasis moves the order too: 'reviews' lifts Top rated to the front of the plain reading.
  assert.equal(shelvesFor(READINGS.plain, bigPool(), { emphasis: ['reviews', 'cancel'] }).shelves[0].key, 'toprated');
  // Signals come from structured fields only: the raw text is never read.
  const withText = { ...READINGS.plain, text: 'luxury 5-star walkable family budget', wishes: ['luxury'] };
  assert.deepEqual(readingSignals(withText), readingSignals(READINGS.plain));
  assert.doesNotMatch(shelvesSrc, /brief\.text|\.wishes|\.said\b/);
  // One commented table holds the weights; every shelf key is in it.
  assert.deepEqual(shelfOrder(readingSignals(READINGS.plain)).map((x) => x.key).sort(), SHELF_TABLE.map((r) => r.key).sort());
  assert.match(shelvesSrc, /export const SHELF_TABLE = \[/);
});

test('#75 a shelf needs 3 hotels; 3–5 shelves of up to 6 cards; a hotel sits on 2 shelves at most', () => {
  for (const b of Object.values(READINGS)) {
    const { shelves, hp } = shelvesFor(b, bigPool(), { budget: 4000, budgetLeft: 1500 });
    assert.ok(shelves.length >= 3 && shelves.length <= SHELF_MAX, `${shelves.length} shelves`);
    const uses = new Map();
    shelves.forEach((x, i) => {
      assert.ok(x.cards.length >= SHELF_MIN_CARDS && x.cards.length <= SHELF_MAX_CARDS);
      for (const s of x.cards) uses.set(s.id, (uses.get(s.id) || 0) + 1);
      // After the first shelf, the Recommended row's hotels step aside while others are there.
      if (i > 0) assert.ok(x.cards.every((s) => !hp.picks.some((p) => p.offer.id === s.id)), `${x.key} repeats a pick`);
    });
    assert.ok([...uses.values()].every((n) => n <= SHELF_MAX_PER_HOTEL));
  }
  // Only two 5★ hotels: no 5★ shelf. Two hotels in all: no shelves.
  const few = bigPool().map((s, i) => ({ ...s, stars: i < 2 ? 5 : 4 }));
  assert.ok(!shelvesFor(READINGS.luxuryWalk, few).shelves.some((x) => x.key === 'five'));
  assert.deepEqual(shelvesFor(READINGS.plain, bigPool().slice(0, 2)).shelves, []);
  // A hotel missing a check or without a price is never on a shelf.
  const pool = [...bigPool(), st('miss', 100, { stars: 5, score: 9.9, walk: 1, failures: ['S1'] }), st('noprice', NaN, { stars: 5, walk: 1 })];
  assert.ok(shelvesFor(READINGS.plain, pool).shelves.every((x) => x.cards.every((s) => !['miss', 'noprice'].includes(s.id))));
});

test('#75 counts and every number on a shelf come from the offers (or the brief\'s budget)', () => {
  const pool = bigPool();
  const { shelves } = shelvesFor(READINGS.budget, pool, { budget: 4000, budgetLeft: 1500 });
  for (const x of shelves) {
    const test = shelfTest(x.key, pool, { walkMax: 15, budgetLeft: 1500 });
    assert.equal(x.count, pool.filter(test).length, `${x.key} count`);
    assert.ok(x.cards.every(test), `${x.key} cards belong`);
    assert.equal(x.label, shelfLabel(x.key, { anchor: 'Chiado' }));
  }
  const by = Object.fromEntries(shelves.map((x) => [x.key, x]));
  assert.equal(by.closest.label, 'Closest to Chiado');
  assert.equal(by.closest.sub, 'Within 15 min, nearest first');
  assert.deepEqual(by.closest.cards.map((s) => s.walk_min), [...by.closest.cards.map((s) => s.walk_min)].sort((a, b) => a - b));
  assert.equal(by.underbudget.sub, `Fits your ${fmtMoney(4000)} with this flight`);
  assert.ok(by.underbudget.cards.every((s) => s.total <= 1500));
  // Best value: rated at or above the middle rating, priced at or below the middle price; both named.
  const prices = pool.map((s) => s.total).sort((a, b) => a - b);
  const ratings = pool.map((s) => s.review.score10).sort((a, b) => a - b);
  const mid = (a) => a[Math.floor((a.length - 1) / 2)];
  assert.equal(by.value.sub, `Rated ${mid(ratings).toFixed(1)}/10 or more, at ${fmtMoney(mid(prices))} or less: the middle of these hotels`);
  // Top rated: 9.0/10 from 100+ reviews.
  const top = shelvesFor(READINGS.plain, pool).shelves.find((x) => x.key === 'toprated');
  assert.ok(top.cards.every((s) => s.review.score10 >= 9 && s.review.count >= 100));
  assert.equal(top.sub, '9.0/10 or more from 100+ reviews');
  // No shelf without a budget figure for "Within your budget"; no family shelf unless the reading names one.
  assert.ok(!shelvesFor(READINGS.plain, pool).shelves.some((x) => ['underbudget', 'family'].includes(x.key)));
  assert.doesNotMatch(shelvesSrc, /fetch\(|BACKEND|import\(/, 'plain code over the offers: no calls');
});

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

test('#75 the hotel step: Recommended for you, then shelves as regions with a count, See all and previous/next', () => {
  const { brief, result, data } = richLisbon();
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  assert.match(h, /<h4 class="mshh mrech" id="mhH_rec">Recommended for you<\/h4><div class="mgrid mhotels" role="radiogroup" aria-labelledby="mhH_rec">/);
  const regions = [...h.matchAll(/<section class="mshelf" role="region" aria-label="([^"]+), (\d+) hotels">/g)];
  assert.ok(regions.length >= 3 && regions.length <= 5, `${regions.length} shelves`);
  assert.ok(h.indexOf('Recommended for you') < h.indexOf('class="mshelf"'), 'the picks come first');
  for (const [, label, n] of regions) {
    assert.match(h, new RegExp(`${label.replace(/[★]/g, '.')} <span class="ash mshn num">· ${n} hotels</span>`));
    assert.match(h, new RegExp(`aria-label="See all ${n} hotels: ${label.replace(/[★]/g, '.')}">See all</button>`));
    assert.match(h, new RegExp(`aria-label="Previous hotels: ${label.replace(/[★]/g, '.')}"`));
    assert.match(h, new RegExp(`aria-label="Next hotels: ${label.replace(/[★]/g, '.')}"`));
  }
  assert.match(h, /<div class="mshtrack" id="mixh_sh_[a-z]+" data-radio="mixh_s0" role="radiogroup" aria-labelledby="mixh_sh_[a-z]+H">/);
  assert.match(h, /name="mixh_s1"/);
  // Shelf cards keep the whole card (photo, map, area line, price, Compare), their tiles waiting for view.
  assert.match(h, /data-cmp="mixh\|s0\|/);
  assert.match(h, /<img class="mtile" data-src="https:\/\/tile\.openstreetmap\.org\//);
  assert.match(h, /<img class="pimg" src="[^"]+" alt="[^"]+" loading="lazy"|class="pimg pholder"/);
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  // Every card on a shelf is a priced hotel that passes every check.
  const ids = new Set(result.stays.filter((s) => Number.isFinite(s.total) && !(s.failures || []).length).map((s) => s.id));
  for (const m of h.matchAll(/name="mixh_s\d" value="([^"]+)"/g)) assert.ok(ids.has(m[1]), `${m[1]} on a shelf`);
});

test('#75 one hotel chosen: its radio is checked on every shelf it sits on, and only one hotel is', () => {
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  // A hotel on two shelves (if any), else any shelf hotel.
  const counts = new Map();
  for (const m of h0.matchAll(/name="mixh_s\d" value="([^"]+)"/g)) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  const id = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.s = id; });
  const checked = [...h.matchAll(/name="(mixh(?:_s\d)?)" value="([^"]+)" checked/g)];
  assert.ok(checked.length >= counts.get(id));
  assert.ok(checked.every((m) => m[2] === id), 'only the chosen hotel is checked');
  assert.equal(new Set(checked.map((m) => m[1])).size, checked.length, 'one checked radio per group');
  // On a shelf already, it isn't pushed into the Recommended row (no jump when a shelf card is chosen).
  const rec = h.slice(h.indexOf('mgrid mhotels'), h.indexOf('class="mshelf"'));
  if (!rec.includes(`value="${id}"`)) assert.ok(!/name="mixh" value="[^"]+" checked/.test(rec));
  assert.match(h, /id="mixReview">Review plan →/);
});

test('#75 a shelf\'s See all opens the list filtered to that shelf, with a chip that clears it', () => {
  const { brief, result, data } = richLisbon();
  const h0 = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; });
  // The shelf holding the fewest hotels, so the filter visibly narrows the list.
  const heads = [...h0.matchAll(/data-shelfall="mixh\|([a-z]+)" aria-label="See all (\d+) hotels: ([^"]+)"/g)].sort((a, b) => a[2] - b[2]);
  const [, key, n, label] = heads[0];
  assert.ok(Number(n) < (h0.match(/See all (\d+) hotels<\/button>/) || [])[1], 'the shelf is a part of the list');
  const row = SHELF_TABLE.find((r) => r.key === key);
  const h = mixTestHtml(data, brief, result, (s) => { s.step = 'hotel'; s.lists = { mixh: { open: true, shelf: key, sort: row.sort, filters: [], shown: 50 } }; });
  const list = h.slice(h.indexOf('id="mixh_list"'));
  assert.match(list, new RegExp(`data-shelfoff="mixh" aria-pressed="true" aria-label="${label.replace(/[★]/g, '.')}: remove this filter">`));
  const main = list.split('<p class="mlgh">')[0];
  assert.equal((main.match(/class="mrow hrow/g) || []).length, Number(n), 'the list shows the shelf\'s count');
  assert.match(list, new RegExp(`<p class="small ash mlcount" aria-live="polite">${n} of \\d+ hotels match`));
  // The kept place keeps the shelf; an unknown shelf key is dropped (the full list shows).
  const h2 = mixTestHtml(data, brief, result, (s, t) => { s.step = 'hotel'; t.applyView({ lists: { mixh: { open: true, sort: 'rec', filters: [], shown: 10, shelf: 'nope' } } }); });
  assert.doesNotMatch(h2, /data-shelfoff=/);
  const h3 = mixTestHtml(data, brief, result, (s, t) => { s.step = 'hotel'; t.applyView(cleanPlace({ lists: { mixh: { open: true, sort: row.sort, filters: [], shown: 10, shelf: key } } })); });
  assert.match(h3, /data-shelfoff="mixh"/);
});

test('#75 keep my place: each shelf\'s sideways scroll is kept and cleaned', () => {
  const p = cleanPlace({ sx: { mixh_sh_five: 560.4, mixh1_sh_closest: 20, mixf_sh_x: 3, 'bad key': 9, mixh_sh_top: -4 }, lists: { mixh: { open: true, sort: 'rec', filters: [], shown: 10, shelf: 'five' }, mixf: { shelf: 'NO!' } } });
  assert.deepEqual(p.sx, { mixh_sh_five: 560, mixh1_sh_closest: 20 });
  assert.equal(p.lists.mixh.shelf, 'five');
  assert.equal(p.lists.mixf.shelf, undefined);
  assert.equal(cleanPlace({}).sx, undefined);
});

test('#75 2 cities: each city gets its own shelves when its hotels allow, with no errors', () => {
  // The sample's 2-city pools are small: whatever shows must keep the rules; nothing may break.
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  const h = mixTestHtml({ config, places, airports, offers }, b, result, (s) => { s.step = 'hotel'; });
  assert.equal((h.match(/class="mgrid mhotels"/g) || []).length, 2, 'each city keeps its picks');
  assert.doesNotMatch(h, /undefined|NaN|\[object/);
  for (const m of h.matchAll(/class="mshtrack" id="(mixh\d)_sh_[a-z]+" data-radio="(mixh\d)_s\d"/g)) assert.equal(m[1], m[2], 'a city\'s shelves use its own radio names');
  // With a pool large enough, a 2-city stay gets its shelves and the budget line names the flights and the other hotel.
  const pool = onePerHotel(bigPool());
  assert.equal(pool.length, 24);
  const { shelves } = shelvesFor({ ...b, budget: { amount: 6000, mark: 'read' } }, pool, { multi: true, budget: 6000, budgetLeft: 2000 });
  assert.ok(shelves.length >= 3);
  const ub = shelves.find((x) => x.key === 'underbudget');
  if (ub) assert.equal(ub.sub, `Fits your ${fmtMoney(6000)} with your flights and other hotel`);
});

test('#75 styles: one block at the end, tokens only, no page sideways scroll, nav hidden on touch, reduced motion', () => {
  const at = css.indexOf('/* ===== Decision #75');
  assert.ok(at > 0);
  const block = css.slice(at);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'existing tokens only');
  assert.match(block, /\.mshtrack\{[^}]*overflow-x:auto[^}]*scroll-snap-type:x mandatory/);
  assert.match(block, /\.mshtrack\{[^}]*grid-auto-columns:260px/);
  assert.match(block, /\.mshtrack > \.mcard\{scroll-snap-align:start/);
  assert.match(block, /\.mshelf\{min-width:0;max-width:100%/);
  assert.match(block, /@media \(hover:none\),\(pointer:coarse\)\{\.mshnav\{display:none\}\}/);
  assert.match(block, /@media \(prefers-reduced-motion:reduce\)\{\.mshtrack\{scroll-behavior:auto\}/);
  assert.match(block, /\.mshall\{display:inline-flex;align-items:center;min-height:44px/);
});

test('#75 the prototype build inlines the shelves', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itinera-build-'));
  const out = path.join(dir, 'proto.html');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { env: { ...process.env, ITINERA_BUILD_OUT: out }, encoding: 'utf8' });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}${r.stdout}`);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /---- src\/curation\/shelves\.js/);
  assert.match(html, /function hotelShelves\(/);
  assert.match(html, /function wireShelves\(/);
  fs.rmSync(dir, { recursive: true, force: true });
});
