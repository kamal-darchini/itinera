// Decision #74 (Kamal round 9): many options, easy choice. Three picks per step, "See all N"
// lists with sort and filters, and a 3-step Plans page. Fixtures and synthetic offers only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  rankWeights, flightPicks, hotelPicks, filterFlights, sortFlights, filterHotels, sortHotels, listView,
  sameHotel, hotelFilters, RANK_DEFAULTS, LIST_STEP,
} from '../src/curation/rank.js';
import { fmtMoney, fmtDuration, fmtTime } from '../src/curation/time.js';
import { mixTestHtml } from '../src/ui/app.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { config, places, airports, offers, NOW, TODAY, runSample, makeBrief, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const rank = fs.readFileSync(path.join(ROOT, 'src/curation/rank.js'), 'utf8');
const DATA = { config, places, airports, offers };

/** A judged round trip, as rank.js reads it: total, journey, stops, departure times, failures. */
function fl(id, total, outMin, backMin, stops = 1, { dep = ['2027-03-12T10:00', '2027-03-16T10:00'], failures = [] } = {}) {
  return {
    id, total, failures, stops_max: stops, journey_total_min: outMin + backMin,
    directions: [
      { dep: dep[0], arr: '2027-03-12T22:00', stops, journey_min: outMin, layovers: [] },
      { dep: dep[1], arr: '2027-03-16T22:00', stops, journey_min: backMin, layovers: [] },
    ],
  };
}
function st(id, total, { score = 8.5, count = 300, walk = 12, stars = 4, free = true, failures = [] } = {}) {
  return { id, name: `Hotel ${id}`, total, nights: 4, failures, stars, walk_min: walk, minutes_to_anchor: walk, review: { score10: score, count }, cancellation: { free } };
}

/** Every number in a reason line must come from the offers: a total, a difference of two, a time, a rating, a walk. */
function assertReasonFromOffers(reason, flights, stays = []) {
  const tokens = new Set();
  const all = [...flights, ...stays];
  for (const a of all) {
    tokens.add(fmtMoney(a.total));
    for (const b of all) tokens.add(fmtMoney(Math.abs(a.total - b.total)));
  }
  for (const a of flights) {
    tokens.add(fmtDuration(a.journey_total_min));
    for (const b of flights) tokens.add(fmtDuration(Math.abs(a.journey_total_min - b.journey_total_min)));
    for (const d of a.directions) tokens.add(fmtTime(d.dep));
    tokens.add(`${a.stops_max} stop`);
    const stops = (f) => f.directions.reduce((t, d) => t + d.stops, 0);
    for (const b of flights) for (const w of ['fewer', 'more']) tokens.add(`${Math.abs(stops(a) - stops(b))} ${w} stop`);
  }
  for (const s of stays) {
    tokens.add(`${s.review.score10.toFixed(1)}/10`);
    tokens.add(s.review.count.toLocaleString('en-US'));
    tokens.add(`${s.walk_min} min walk`);
    tokens.add(`${s.stars}★`);
  }
  let rest = reason;
  for (const t of [...tokens].sort((a, b) => b.length - a.length)) rest = rest.split(t).join('');
  assert.doesNotMatch(rest, /\d/, `"${reason}" has a number not found in the offers (left: "${rest}")`);
}

test('#74 flights: Recommended, Cheapest and Fastest are separate cards, each with a reason from the offers', () => {
  const brief = makeBrief();
  const flights = [fl('cheap', 1000, 900, 900, 2), fl('fast', 1600, 400, 420, 0), fl('mid', 1118, 600, 600, 1), fl('miss', 700, 300, 300, 0, { failures: ['F3'] })];
  const { picks, closest } = flightPicks(flights, brief);
  assert.equal(closest, false);
  assert.deepEqual(picks.map((p) => [p.offer.id, p.labels]), [['mid', ['Recommended']], ['cheap', ['Cheapest']], ['fast', ['Fastest']]]);
  assert.equal(picks[0].reason, '$118 more than Cheapest · 10 h 00 m faster');
  assert.ok(picks.every((p) => !p.offer.failures.length), 'a flight missing a check is never a pick while others pass');
  for (const p of picks) assertReasonFromOffers(p.reason, flights);
});

test('#74 flights: one flight holding two labels shows both; the third slot goes to Nonstop, else Best times', () => {
  const brief = makeBrief();
  const both = [fl('a', 900, 500, 500, 1), fl('b', 1300, 700, 700, 0), fl('c', 1100, 800, 800, 1)];
  const p1 = flightPicks(both, brief).picks;
  assert.deepEqual(p1.map((p) => [p.offer.id, p.labels]), [['a', ['Recommended', 'Cheapest', 'Fastest']], ['b', ['Nonstop']], ['c', ['Best times']]]);
  assert.equal(p1[0].reason, 'Lowest total and the shortest journey · 1 stop each way');
  // No nonstop: Best times (no red-eye, departs 8 am or later on every leg).
  const red = { dep: ['2027-03-12T23:30', '2027-03-16T06:00'] };
  const noNonstop = [fl('a', 900, 500, 500, 1), fl('r', 950, 600, 600, 1, red), fl('g', 1200, 640, 640, 1, { dep: ['2027-03-12T09:15', '2027-03-16T11:00'] })];
  const p2 = flightPicks(noNonstop, brief).picks;
  assert.deepEqual(p2.map((p) => p.labels), [['Recommended', 'Cheapest', 'Fastest'], ['Best times']]);
  assert.equal(p2[1].offer.id, 'g');
  assert.equal(p2[1].reason, 'Departs 9:15 am out and 11:00 am back · $300 more than Cheapest');
  for (const p of [...p1, ...p2]) assertReasonFromOffers(p.reason, [...both, ...noNonstop]);
  // None pass: the near misses (closest: true), never an empty page.
  const miss = flightPicks([fl('x', 900, 500, 500, 1, { failures: ['F4'] })], brief);
  assert.equal(miss.closest, true);
  assert.equal(miss.picks.length, 1);
});

test('#74 (#57): the Recommended weights are defaults the reading moves', () => {
  const base = rankWeights(makeBrief());
  assert.equal(base.flight.hour_usd, RANK_DEFAULTS.flight.hour_usd);
  assert.equal(base.party, 2);
  const up = rankWeights(makeBrief({ prefs: { upgrade_interest: { value: true, said: 'happy to pay for comfort' } } }));
  assert.equal(up.flight.hour_usd, 2 * RANK_DEFAULTS.flight.hour_usd, 'upgrade interest: time counts more');
  const thrifty = rankWeights(makeBrief({ toggles: { hotel_class: { on: true, min_stars: 2, budget: true } } }));
  assert.ok(thrifty.flight.hour_usd < RANK_DEFAULTS.flight.hour_usd, 'a budget trip: price counts more');
  const family = rankWeights(makeBrief({ travelers: { adults: 2, children: [6, 9], mark: 'read' } }));
  assert.equal(family.flight.stop_usd, 2 * RANK_DEFAULTS.flight.stop_usd, 'a family: stops count more');
  assert.equal(family.party, 4);
  // The same offers rank differently for a traveler whose time is worth more.
  const flights = [fl('slow', 1000, 1000, 1000, 1), fl('quick', 1600, 700, 700, 1)];
  assert.equal(flightPicks(flights, makeBrief()).picks[0].offer.id, 'slow');
  assert.equal(flightPicks(flights, makeBrief({ prefs: { upgrade_interest: { value: true, said: 'x' } } })).picks[0].offer.id, 'quick');
  assert.match(rank, /the weights below are DEFAULTS only\./, 'the defaults say the reading sets them');
});

test('#74 hotels: Recommended, Best value, Top rated; Closest when the walk was stressed; reasons from the offers', () => {
  const brief = makeBrief();
  const stays = [st('value', 600, { score: 8.2, walk: 14, stars: 3 }), st('rec', 760, { score: 9.1, walk: 6 }), st('top', 1300, { score: 9.8, count: 900, walk: 11, stars: 5 }), st('close', 1500, { score: 8.6, walk: 2 }), st('few', 900, { score: 9.9, count: 12 }), st('bad', 400, { failures: ['S2'] })];
  const o = { walkMax: 15, minReview: 8 };
  const h = hotelPicks(stays, brief, o).picks;
  assert.deepEqual(h.map((p) => [p.offer.id, p.labels]), [['rec', ['Recommended']], ['value', ['Best value']], ['top', ['Top rated']]]);
  assert.equal(h[0].reason, 'Better rated and closer · $160 more than Best value', 'audit 2: the card shows the rating and walk; the reason names the trade');
  assert.equal(h[2].reason, 'Highest rated · $700 more than Best value', 'Top rated needs 100+ reviews (not "few")');
  const walky = hotelPicks(stays, makeBrief({ toggles: { walkable: { on: true, mark: 'read' } } }), o).picks;
  assert.deepEqual(walky.map((p) => p.labels), [['Recommended'], ['Best value'], ['Closest']]);
  const viaLayout = hotelPicks(stays, brief, { ...o, walkStressed: true }).picks;
  assert.equal(viaLayout[2].offer.id, 'close', "the layout's walk emphasis counts as stressed");
  for (const p of [...h, ...walky]) assertReasonFromOffers(p.reason, [], stays);
  // Top rated and Closest the same hotel: one card, both labels.
  const same = hotelPicks([st('v', 500, { score: 8.1, walk: 14 }), st('s', 900, { score: 9.7, walk: 1 })], brief, o).picks;
  assert.ok(same[1].labels.includes('Top rated') && same[1].labels.includes('Closest'));
  assert.ok(sameHotel({ id: 'a', hotel_id: 'h1', source: 'X' }, { id: 'b', hotel_id: 'h1', source: 'X' }));
  assert.ok(!sameHotel({ id: 'a', hotel_id: 'missing', source: 'X' }, { id: 'b', hotel_id: 'missing', source: 'X' }));
});

test('#74 sample route: every pick reason uses only offer data (Lisbon)', () => {
  const { brief, result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const fp = flightPicks(result.flights, brief);
  assert.ok(fp.picks.length >= 2);
  const priced = result.flights.filter((f) => Number.isFinite(f.total));
  for (const p of fp.picks) assertReasonFromOffers(p.reason, priced);
  const pool = ctx.staysFor(result.plans[0].flight);
  const hp = hotelPicks(pool, brief, { walkMax: 15, minReview: 8 });
  assert.ok(hp.picks.length >= 2);
  for (const p of hp.picks) assertReasonFromOffers(p.reason, [], pool.filter((s) => s.review && Number.isFinite(s.review.score10)));
});

test('#74 See all: flight filters, sorts and the missed-check group last', () => {
  const flights = [fl('n', 1200, 400, 400, 0, { dep: ['2027-03-12T07:00', '2027-03-16T09:00'] }), fl('one', 900, 600, 600, 1, { dep: ['2027-03-12T14:00', '2027-03-16T09:00'] }), fl('two', 800, 900, 900, 2, { dep: ['2027-03-12T22:30', '2027-03-16T09:00'] }), fl('miss', 500, 500, 500, 1, { failures: ['F4'] })];
  assert.deepEqual(filterFlights(flights, ['nonstop']).map((f) => f.id), ['n']);
  assert.deepEqual(filterFlights(flights, ['max1']).map((f) => f.id), ['n', 'one', 'miss']);
  assert.deepEqual(filterFlights(flights, ['morning']).map((f) => f.id), ['n', 'miss']);
  assert.deepEqual(filterFlights(flights, ['noredeye']).map((f) => f.id), ['n', 'one', 'miss']);
  assert.deepEqual(sortFlights(flights, 'price').map((f) => f.id), ['miss', 'two', 'one', 'n']);
  assert.deepEqual(sortFlights(flights, 'duration').map((f) => f.id), ['n', 'miss', 'one', 'two']);
  assert.deepEqual(sortFlights(flights, 'depart').map((f) => f.id), ['n', 'miss', 'one', 'two']);
  const v = listView(flights, { sort: 'price', filters: [], shown: LIST_STEP }, 'flight');
  assert.deepEqual(v.main.map((f) => f.id), ['two', 'one', 'n']);
  assert.deepEqual(v.missed.map((f) => f.id), ['miss'], 'a flight missing a check sits at the bottom');
  assert.equal(v.count, 4);
  // Show 10, then 10 more.
  const many = Array.from({ length: 23 }, (_, i) => fl(`f${i}`, 1000 + i, 500, 500, 1));
  const v1 = listView(many, { sort: 'price', filters: [], shown: LIST_STEP }, 'flight');
  assert.equal(v1.main.length, 10);
  assert.equal(v1.more, 13);
  assert.equal(listView(many, { sort: 'price', filters: [], shown: 20 }, 'flight').more, 3);
});

test('#74 See all: hotel filters (the walk chip names the traveler\'s limit), sorts, unpriced and missed last', () => {
  const stays = [st('a', 500, { stars: 5, walk: 20, free: false }), st('b', 700, { stars: 4, walk: 8, score: 9.4 }), st('c', 300, { stars: 3, walk: 3, score: 7.9 }), st('x', 200, { failures: ['S1'] })];
  assert.deepEqual(filterHotels(stays, ['five']).map((s) => s.id), ['a']);
  assert.deepEqual(filterHotels(stays, ['four']).map((s) => s.id), ['a', 'b', 'x']);
  assert.deepEqual(filterHotels(stays, ['freecancel']).map((s) => s.id), ['b', 'c', 'x']);
  assert.deepEqual(filterHotels(stays, ['walk'], 10).map((s) => s.id), ['b', 'c']);
  assert.equal(hotelFilters(10)[3][1], 'Under 10 min walk');
  assert.deepEqual(sortHotels(stays, 'rating').map((s) => s.id).slice(0, 1), ['b']);
  assert.deepEqual(sortHotels(stays, 'walk').map((s) => s.id)[0], 'c');
  const unpriced = { id: 'u', name: 'Elsewhere', total: 'missing', failures: [] };
  const v = listView([...stays, unpriced], { sort: 'price', filters: [], shown: LIST_STEP }, 'hotel', { walkMax: 15 });
  assert.deepEqual(v.main.map((s) => s.id), ['c', 'a', 'b']);
  assert.deepEqual(v.missed.map((s) => s.id), ['x', 'u']);
});

test('#74 the page: 3 steps, a folded step is a button with aria-expanded and Change, picks then See all', () => {
  assert.match(app, /<ol class="msteps" aria-label="Steps">/);
  assert.match(app, /aria-current="step"/);
  assert.match(app, /const names = multi \? \['Flights', 'Hotels', 'Review'\] : \['Flight', 'Hotel', 'Review'\];/);
  assert.match(app, /<button type="button" class="mfold" data-step="\$\{step\}" aria-expanded="false">/);
  assert.match(app, /<span class="ul mfch">Change<\/span>/);
  assert.match(app, /data-step="hotel">Continue to hotel<\/button>/);
  assert.match(app, /data-all="\$\{esc\(name\)\}" aria-expanded="\$\{ls\.open\}" aria-controls="\$\{esc\(name\)\}_list">/);
  assert.match(app, /See all \$\{n\} \$\{noun\}/);
  assert.match(app, /'Also found \(misses a check\)'/);
  assert.match(app, /data-more="\$\{esc\(name\)\}">Show \$\{Math\.min\(LIST_STEP, view\.more\)\} more<\/button>/);
  assert.match(app, /data-filt="\$\{esc\(name\)\}:\$\{k\}" aria-pressed=/);
  assert.match(app, /A flight tapped with a pointer moves on to the hotel; arrow keys only move the choice/);
  assert.match(app, /behavior: reducedMotion\(\) \? 'auto' : 'smooth'/);
  // Kept: the cabin choice above the picks (#73), Suggested chips, the sticky bar, photos, in_plans badges.
  assert.match(app, /Choose your flight<\/h3>\n\s+\$\{cabinsHtml\(st\)\}\n\s+\$\{flightBlock\(/);
  assert.match(app, /aria-haspopup="dialog" aria-label="\$\{esc\(`Details: \$\{card\.name\}`\)\}">Details<\/button>/);
  // Calm: tokens only, 44 px taps, 52 px rows, tabular numbers, the fold ≤ 200 ms and none with reduced motion.
  const block = css.slice(css.indexOf('Decision #74 (Kamal round 9)'));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,6}\b/, 'no new colours');
  assert.match(block, /\.mchip\{min-height:44px/);
  assert.match(block, /\.mrow\{position:relative;min-height:52px/);
  assert.match(block, /\.mrow\.sel\{box-shadow:var\(--ring-sel-in\)/); // roadmap #14: the 2px inset ink ring as a token
  assert.match(css, /--ring-sel-in:inset 0 0 0 2px var\(--ink\)/);
  assert.match(block, /animation:mstepIn var\(--dur-hover\)/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none !important;animation:none !important\}\}/);
  assert.match(block, /@media \(max-width:640px\)\{[\s\S]*\.mrow\.frow\{grid-template-columns:32px minmax\(0,1fr\) minmax\(88px,5\.5rem\) 44px/);
  // No new calls: rank.js is plain code over the offers.
  assert.doesNotMatch(rank, /fetch\(|BACKEND|import\(/);
});

test('#74 the prototype path renders: 1 city, both steps, lists open, filters on; layover waits on every row; no calls', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const h1 = mixTestHtml(DATA, brief, result, (s) => { s.lists = { mixf: { open: true, sort: 'duration', filters: ['max1'], shown: LIST_STEP } }; });
  assert.match(h1, /<li aria-current="step"><span class="msn num">1<\/span>Flight<\/li>/);
  assert.match(h1, /<span class="plab rec">Recommended<\/span>/);
  assert.match(h1, /<span class="plab">Cheapest<\/span>/);
  assert.match(h1, /<small class="mtrade" title="[+−]\$\d/, 'backlog 5: a trade-off line against the cheapest card');
  assert.match(h1, /aria-label="All flights"/);
  assert.match(h1, /layover<\/small>/, 'the layover wait shows in the compact rows too');
  assert.match(h1, /data-step="hotel" aria-expanded="false"/, 'the hotel step is folded while the flight step is open');
  assert.doesNotMatch(h1, /undefined|NaN|\[object/);
  const h2 = mixTestHtml(DATA, brief, result, (s) => { s.step = 'hotel'; s.lists = { mixh: { open: true, sort: 'rating', filters: ['walk'], shown: LIST_STEP } }; });
  assert.match(h2, /data-step="flight" aria-expanded="false">.*Flight<\/span><span class="mfwhat">/s);
  assert.match(h2, /<h3 class="mixh" id="mhH" tabindex="-1">Choose your hotel<\/h3>/);
  assert.match(h2, /aria-label="All hotels"/);
  assert.match(h2, /Under 15 min walk<\/button>/);
  assert.match(h2, /id="mixReview">Review plan →/);
  assert.doesNotMatch(h2, /undefined|NaN|\[object/);
  const nFlights = result.flights.length;
  assert.match(mixTestHtml(DATA, brief, result), new RegExp(`See all ${nFlights} flights`), 'See all lists every returned flight');
});

test('#74 the prototype path renders: 2 cities (Flights · Hotels · Review), each leg and city with picks and See all', () => {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  const h1 = mixTestHtml(DATA, b, result, (s) => { s.lists = { mixf0: { open: true, sort: 'rec', filters: [], shown: LIST_STEP } }; });
  assert.match(h1, /Flights<\/li>/);
  assert.equal((h1.match(/class="mgrid mflights"/g) || []).length, 3, 'each leg has its picks');
  assert.match(h1, /Continue to hotels/);
  assert.doesNotMatch(h1, /undefined|NaN|\[object/);
  const h2 = mixTestHtml(DATA, b, result, (s) => { s.step = 'hotel'; s.lists = { mixh1: { open: true, sort: 'price', filters: [], shown: LIST_STEP } }; });
  assert.equal((h2.match(/class="mgrid mhotels"/g) || []).length, 2, 'each city has its picks');
  assert.match(h2, /Choose your hotel in Porto/);
  assert.match(h2, /aria-label="All hotels"/);
  assert.doesNotMatch(h2, /undefined|NaN|\[object/);
});
