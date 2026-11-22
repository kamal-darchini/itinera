// Approved backlog 5: one quiet, code-built trade-off line on each option (flight cards, hotel cards,
// the three plans) against the cheapest option of its group. Fixtures and sample data only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  groupTrades, flightTrade, stayTrade, planTrade, multiPlanTrade, flightTradeFacts, stayTradeFacts, tradeOf, aiFits, tradeNumbers,
  TRADE_MAX, TRADE_HOURS,
} from '../src/curation/tradeoff.js';
import { RANK_DEFAULTS } from '../src/curation/rank.js';
import { mixTestHtml, routeTestHtml, askHooks } from '../src/ui/app.js';
import { askPageDigest, startAsk, askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { askSnapshot, cleanPage, planFacts } from '../lib/ask/snapshot.ts';
import { askSystemPrompt } from '../lib/ask/schema.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';

// ---- Fixtures: normalized offers, only the fields the line reads ----------------------------------
const dir = (dep, arr, stops, journey) => ({ dep, arr, stops, journey_min: journey });
/** A round trip: out and back directions; journey_total_min is their sum. */
const rt = (id, total, out, back, over = {}) => ({ id, total, directions: [out, back], journey_total_min: out.journey_min + back.journey_min, stops_max: Math.max(out.stops, back.stops), failures: [], ...over });
/** One leg of a 2-city trip (one way). */
const ow = (id, total, d, over = {}) => ({ id, total, directions: [d], journey_total_min: d.journey_min, stops_max: d.stops, failures: [], ...over });
const stay = (id, total, over = {}) => ({ id, total, stars: 3, review: { score10: 8.6, count: 400 }, walk_shown: true, walk_min: 12, cancellation: { free: true }, failures: [], ...over });

// SEA ⇄ LIS, 1 city: the cheapest has one stop each way and leaves early.
const CHEAP = rt('f-cheap', 1840, dir('2027-10-04T07:05', '2027-10-05T08:15', 1, 1030), dir('2027-10-11T10:40', '2027-10-11T19:50', 1, 1030));
const NONSTOP = rt('f-nonstop', 1960, dir('2027-10-04T07:20', '2027-10-05T08:10', 0, 830), dir('2027-10-11T11:00', '2027-10-11T16:45', 0, 875));
const LATE = rt('f-late', 1760, dir('2027-10-04T07:30', '2027-10-04T21:40', 2, 1150), dir('2027-10-11T10:00', '2027-10-11T19:00', 1, 1020), { failures: ['F3'] });
const SAME = rt('f-same', 1870, dir('2027-10-04T07:10', '2027-10-05T08:20', 1, 1030), dir('2027-10-11T10:45', '2027-10-11T19:55', 1, 1031));
const items = (...fs) => fs.map((f) => ({ offer: f, total: f.total, ok: !f.failures.length }));

test('flights, 1 city: each card against the cheapest that passes; the cheapest says nothing; only what differs, most relevant first', () => {
  const t = groupTrades(items(NONSTOP, CHEAP, LATE, SAME), 'flight');
  assert.equal(t.get('f-cheap'), null, 'the cheapest is silent');
  // Nonstop both ways, 5 h 55 m shorter in all; the hours keep their part of the day (an early start, a day arrival).
  assert.equal(t.get('f-nonstop').line, '+$120 · nonstop, 5 h 55 m less travel');
  assert.deepEqual(t.get('f-nonstop').facts.map((f) => [f.k, f.dir]), [['stops', 'fewer'], ['travel', 'less']]);
  // Cheaper but misses a check: a minus sign, one more stop, longer, and the night arrival.
  assert.equal(t.get('f-late').line, '−$80 · 1 more stop, 1 h 50 m more travel, arrives 9:40 pm');
  // Same stops, a minute apart, same parts of the day: nothing else differs, so the departures tell them apart.
  assert.equal(t.get('f-same').line, '+$30 · departs 7:10 am, back departs 10:45 am');
  // A tie on price: the card the page labels Cheapest stays the silent one (live: three TAP nonstops at $253).
  const twin = { ...NONSTOP, id: 'f-twin', total: 1840, directions: [{ ...NONSTOP.directions[0], dep: '2027-10-04T15:10' }, NONSTOP.directions[1]] };
  const byLabel = groupTrades(items(twin, CHEAP), 'flight', { baseId: 'f-twin' });
  assert.equal(byLabel.get('f-twin'), null);
  assert.equal(byLabel.get('f-cheap').line, 'Same price · 1 stop each way, 5 h 55 m more travel, departs 7:05 am');
  // With no label, a tie goes to the shorter journey, never to the order the source sent.
  assert.equal(groupTrades(items(CHEAP, twin), 'flight').get('f-twin'), null);
  assert.equal(groupTrades(items(twin, CHEAP), 'flight').get('f-twin'), null);
  // Deterministic: the same group gives the same lines in any order.
  const again = groupTrades(items(SAME, LATE, CHEAP, NONSTOP), 'flight');
  for (const [id, x] of t) assert.deepEqual(again.get(id), x, id);
});

test('flights: at most 3 facts, cabin first; every number comes from the two offers', () => {
  const up = rt('f-up', 3900, dir('2027-10-04T22:30', '2027-10-05T17:00', 0, 830), dir('2027-10-11T06:15', '2027-10-11T11:00', 0, 875), { cabin: 'business' });
  const x = flightTrade(up, CHEAP, { brief: { cabin: { value: 'economy' } } });
  assert.equal(x.line, '+$2,060 · business, nonstop, 5 h 55 m less travel');
  assert.equal(x.facts.length, TRADE_MAX);
  const all = flightTradeFacts(up, CHEAP, { brief: { cabin: { value: 'economy' } } }).map((f) => f.text);
  assert.deepEqual(all.slice(3), ['departs 10:30 pm', 'back departs 6:15 am'], 'the hours that change their part of the day, past the cap');
  assert.deepEqual(tradeNumbers(x.line), [2060, 5, 55]);
  // The hours follow the ranking's own defaults (red-eye and good times).
  assert.deepEqual(TRADE_HOURS, { night_from: RANK_DEFAULTS.red_eye_from, night_to: RANK_DEFAULTS.red_eye_to, early_to: RANK_DEFAULTS.good_times_from });
});

test('flights, per leg (2 cities): each leg is its own group', () => {
  const a = ow('l1-a', 700, dir('2027-03-03T07:00', '2027-03-04T09:00', 1, 960));
  const b = ow('l1-b', 810, dir('2027-03-03T13:00', '2027-03-04T08:30', 0, 690));
  const c = ow('l2-a', 90, dir('2027-03-07T09:00', '2027-03-07T10:00', 0, 60));
  const d = ow('l2-b', 140, dir('2027-03-07T18:30', '2027-03-07T19:30', 0, 60));
  const leg1 = groupTrades(items(a, b), 'flight');
  const leg2 = groupTrades(items(c, d), 'flight');
  assert.equal(leg1.get('l1-a'), null);
  assert.equal(leg1.get('l1-b').line, '+$110 · nonstop, 4 h 30 m less travel, departs 1:00 pm');
  assert.equal(leg2.get('l2-a'), null);
  assert.equal(leg2.get('l2-b').line, '+$50 · departs 6:30 pm', 'both leave in the day: the departure is all that differs');
});

test('hotels, per city: against the cheapest card shown; class, rating, the walk, free cancellation; at most 3', () => {
  const base = stay('h-base', 900);
  const lux = stay('h-lux', 1396, { stars: 5, review: { score10: 9.8, count: 900 } });
  const near = stay('h-near', 940, { walk_min: 6, cancellation: { free: false } });
  const all4 = stay('h-all', 1500, { stars: 4, review: { score10: 9.1, count: 300 }, walk_min: 4, cancellation: { free: false } });
  const t = groupTrades([lux, base, near, all4].map((s) => ({ offer: s, total: s.total, ok: true })), 'stay');
  assert.equal(t.get('h-base'), null);
  assert.equal(t.get('h-lux').line, '+$496 · 5★, rated 9.8');
  assert.equal(t.get('h-near').line, '+$40 · 6 min closer, no free cancellation');
  assert.equal(t.get('h-all').line, '+$600 · 4★, rated 9.1, 8 min closer', 'the 4th difference (cancellation) waits');
  // The price shown for these dates wins over the offer's own total; an unpriced card has no line.
  const u = groupTrades([{ offer: base, total: 800, ok: true }, { offer: lux, total: 1000, ok: true }, { offer: near, total: null, ok: false }], 'stay');
  assert.equal(u.get('h-lux').line, '+$200 · 5★, rated 9.8');
  assert.equal(u.get('h-near'), null);
  // Different measures (a walk and a transit time) are never compared.
  assert.equal(stayTrade(stay('h-tr', 950, { walk_shown: false, minutes_to_anchor: 5, anchor_mode: 'transit' }), base).line, '+$50');
  assert.deepEqual(stayTradeFacts(base, base), []);
});

test('the three plans (1 city): the same line against Lowest price, "same flight" or "same stay" when shared, R30 kept', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const [base, ...alts] = result.plans;
  assert.equal(base.tradeoff, undefined, 'Lowest price says nothing');
  assert.deepEqual(alts.map((p) => p.tradeoff.line), [
    '+$106 · 4 h 15 m less travel, both ways combined, departs 10:15 am · same stay',
    '+$408 · 4★, rated 9.2, 10 min closer to Chiado · same flight',
  ]);
  for (const p of alts) {
    assert.deepEqual(planTrade(p, base, brief), p.tradeoff, 'deterministic');
    assert.ok(p.tradeoff.facts.length <= TRADE_MAX);
  }
});

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

test('the three plans (2 cities): per leg and per city, at most 3 facts taken in turn, "same flights" / "same stays"', () => {
  const { result } = twoCity();
  assert.deepEqual(result.plans.map((p) => p.tradeoff ? p.tradeoff.line : ''), [
    '',
    '+$378 · Lisbon: 4★, rated 9.2 · Porto: 4★ · same flights',
    '+$210 · flight to Lisbon: 1 h 35 m less travel, departs 8:00 am · flight home: 1 h 40 m less travel · same stays',
  ]);
  // Taken in turn: each part that changed is named before any part gets a second fact.
  const s = (id, stars, score) => stay(id, 500, { stars, review: { score10: score, count: 100 } });
  const plan = { flights: [], stays: [s('a2', 5, 9.5), s('b2', 4, 9.0)], total: 1400 };
  const base = { flights: [], stays: [s('a1', 3, 8.0), s('b1', 3, 8.0)], total: 1000 };
  assert.equal(multiPlanTrade(plan, base, { legs: [], cities: ['Lisbon', 'Porto'] }).line, '+$400 · Lisbon: 5★, rated 9.5 · Porto: 4★ · same flights');
  assert.equal(tradeOf(0, [{ name: '', facts: [{ k: 'stops', dir: 'fewer', text: 'nonstop' }] }]).line, 'Same price · nonstop');
});

test('the cards: one line each, the cheapest empty but reserved; 1 city flights and hotels; 2 cities per leg and per city', () => {
  const linesOf = (h) => [...h.matchAll(/data-ref="(?:flight|hotel):([^"]+)"[\s\S]*?<small class="mtrade"([^>]*)>([\s\S]*?)<\/small>/g)].map((m) => [m[1], m[3].replace(/<[^>]+>/g, '')]);
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const f1 = linesOf(mixTestHtml(DATA, brief, result));
  assert.deepEqual(f1, [
    ['lis-ac', '+$106 · 4 h 15 m less travel, departs 10:15 am'],
    ['lis-ua', ''],
    ['lis-dl', '+$312 · 3 h 25 m less travel, departs 1:40 pm'],
  ]);
  const h1 = linesOf(mixTestHtml(DATA, brief, result, (s) => { s.step = 'hotel'; }));
  assert.deepEqual(h1, [
    ['lis-pensao-rossio', '+$48 · 2★, rated 8.4, 5 min closer'],
    ['lis-casa-graca', ''],
    ['lis-rua-nova', '+$408 · 4★, rated 9.2, 10 min closer'],
  ]);
  // The cheapest card's line is there, empty and hidden from screen readers; the delta sits in the theme ink.
  const html = mixTestHtml(DATA, brief, result);
  assert.match(html, /<small class="mtrade" aria-hidden="true"><\/small>/);
  assert.match(html, /<small class="mtrade" title="\+\$106 · 4 h 15 m less travel, departs 10:15 am"><span class="mtrp num">\+\$106<\/span><span class="mtrf"> · 4 h 15 m less travel<\/span><span class="mtrf">, departs 10:15 am<\/span><\/small>/);
  assert.doesNotMatch(html, /class="mwhy"/, 'the line takes the old reason line\'s place');
  // 2 cities: each leg's flights and each city's hotels are their own group (one silent card each).
  const { brief: b2, result: r2 } = twoCity();
  const f2 = linesOf(mixTestHtml(DATA, b2, r2));
  assert.equal(f2.length, 6);
  assert.equal(f2.filter(([, l]) => !l).length, 3, 'one cheapest per leg');
  assert.deepEqual(f2.find(([id]) => id === 'ow-sea-lis-dl'), ['ow-sea-lis-dl', '+$110 · 1 h 35 m less travel, departs 8:00 am, arrives 7:35 am']);
  const h2 = linesOf(mixTestHtml(DATA, b2, r2, (s) => { s.step = 'hotel'; }));
  assert.deepEqual(h2, [
    ['lis-casa-graca', '+$54 · rated 8.8'], ['lis-miradouro', ''], ['lis-rua-nova', '+$258 · 4★, rated 9.2'],
    ['opo-bolhao-flat', '+$45 · rated 8.6, 12 min closer'], ['opo-boavista', ''], ['opo-ribeira-inn', '+$120 · 4★, rated 9.0'],
  ]);
  // Calm: one line tall always (reserved), ash, tokens only; whole facts give way on a narrow card, never half a word.
  assert.match(css, /\.mtrade\{display:flex;flex-wrap:wrap;align-items:baseline;height:calc\(1em \* var\(--lh-ui\)\);line-height:var\(--lh-ui\);overflow:hidden;color:var\(--ash\);font-size:var\(--fs-micro\);font-variant-numeric:tabular-nums\}/);
  assert.match(css, /\.mtrade > span\{white-space:pre\}/);
  // The pieces are the line: price first, then each fact with its own separator.
  const { result: rs } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.deepEqual(rs.plans[2].tradeoff.pieces, ['+$408', ' · 4★', ', rated 9.2', ', 10 min closer to Chiado', ' · same flight']);
  assert.match(css, /\.mtrp\{color:var\(--terra\);font-weight:500\}/);
});

test('contradiction rule: an AI line that says otherwise is dropped; on a conflict the code line wins', () => {
  const near = groupTrades([stay('h-base', 900), stay('h-near', 940, { walk_min: 6 })].map((s) => ({ offer: s, total: s.total, ok: true })), 'stay').get('h-near');
  assert.equal(near.line, '+$40 · 6 min closer');
  assert.equal(aiFits('Quiet streets above the river.', near), true);
  assert.equal(aiFits('Farther from the sights, but quieter.', near), false, 'the line says closer');
  assert.equal(aiFits('A cheaper stay near the centre.', near), false, 'the line says it costs more');
  assert.equal(aiFits('A 4-star near the river.', near), false, 'a number the line does not have');
  const nonstop = groupTrades(items(NONSTOP, CHEAP), 'flight').get('f-nonstop');
  assert.equal(aiFits('The nonstop: much less time in airports.', nonstop), true);
  assert.equal(aiFits('Slower, but nonstop.', nonstop), false, 'the line says less travel');
  assert.equal(aiFits('More stops, lower fare.', nonstop), false);
  const late = groupTrades(items(LATE, CHEAP), 'flight').get('f-late');
  assert.equal(aiFits('Nonstop and cheaper.', late), false, 'it has more stops');
  assert.equal(aiFits('Cheaper, with a late arrival.', late), true);
  // On the hotel card: the area note stays only when it fits the card's line (checked in code).
  assert.match(app, /const fits = \(l\) => Boolean\(l\) && \(!trade \|\| aiFits\(l, trade\)\);/);
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const r = { ...result, layout: { area_notes: { 'Hotel Rua Nova': 'Farther out, on a quiet street.', 'Pensão Rossio': 'Lively square, steps from the trams.' } } };
  const h = mixTestHtml(DATA, brief, r, (s) => { s.step = 'hotel'; });
  assert.doesNotMatch(h, /Farther out, on a quiet street\./, 'Rua Nova is 10 min closer: the AI note goes');
  assert.match(h, /Lively square, steps from the trams\./, 'a note that agrees stays');
  // The plans: the Plan page and the compare table use the same check (layout.js aiAgrees = aiFits).
  assert.match(app, /plan\.tradeoff && !plan\.closest \? \(aiLine && aiAgrees\(aiLine, plan\.tradeoff\)/);
});

test('the chat reads it: the card\'s line and each plan\'s trade-off are in the snapshot, and the prompt says what they are', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const dom = installFakeDom('<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><div id="announce" aria-live="polite"></div>');
  askReset();
  try {
    const env = { data: DATA, backend: localBackend(DATA) };
    routeTestHtml(env, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true });
    startAsk({ backend: env.backend, hooks: askHooks() });
    const d = askPageDigest(document.getElementById('app'), 800);
    const cards = d.sections.flatMap((s) => s.items);
    assert.equal(cards.find((i) => i.id === 'lis-ac').trade, '+$106 · 4 h 15 m less travel, departs 10:15 am');
    assert.equal(cards.find((i) => i.id === 'lis-ua').trade, undefined, 'the cheapest has no line');
    const page = cleanPage(d);
    assert.equal(page.sections.flatMap((s) => s.items).find((i) => i.id === 'lis-ac').trade, '+$106 · 4 h 15 m less travel, departs 10:15 am');
    const snap = askSnapshot({ screen: 'plans', today: TODAY, searchesLeft: 99, brief, result, places, picked: {}, subject: null, changes: [], turns: [], runId: RUN, page });
    assert.match(JSON.stringify(snap.page), /"trade":"\+\$106 · 4 h 15 m less travel, departs 10:15 am"/);
  } finally { dom.restore(); }
  assert.deepEqual(planFacts(result).map((p) => p.tradeoff || ''), ['', ...result.plans.slice(1).map((p) => p.tradeoff.line)]);
  assert.match(askSystemPrompt(), /A page item's trade is the line on that card: its price against the cheapest option drawn beside it/);
});
