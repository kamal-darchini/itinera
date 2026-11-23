// Approved item 6 (the AI owns the page), phase 1 (docs/design/ai-owned-page.md): one arrangement model for every
// card grid (a step's flights, each leg's, each city's hotels) and for Your plan (src/curation/arrange.js). The AI
// writes it, the chat changes it, code checks it every time it is drawn: only real cards, each group's basis on
// every card, numbers only from the facts or the traveler's words, every labelled pick reachable (at most folded,
// with its count), the chosen card and the ones asked for never folded, a late arrangement never moving the reader.
// The page is drawn in tests/fake-dom.js on sample data: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { normStep, drawStep, arrFlightFacts, flightTest, hotelTester, normPlan, planOrder, planMove, flightsFirst, movedParts, stepSchema, planSchema, arrangeWords, ARR_LIMITS } from '../src/curation/arrange.js';
import { stepFromResult, resultScopes, resultPlanParts } from '../src/curation/arrange-steps.js';


import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';
import { checkContrast, readTokens, contrastRatio } from '../scripts/contrast.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };

// ---- The checks, on cards made here -------------------------------------------------------------

/** A flight offer: stops per direction, the out departure, the total. */
function offer(id, total, stops, dep = '2027-10-04T10:15', o = {}) {
  const dir = (d) => ({ dep: d, journey_min: 600 + stops * 120, layovers: Array.from({ length: stops }, () => ({ minutes: 90 })), overnight: Boolean(o.overnight) });
  return { id, total, stops_max: stops, failures: [], directions: [dir(dep), dir('2027-10-11T11:05')] };
}
/** A flight grid: cards (code order), the labelled picks, the chosen one. */
function fstep(list, picks, o = {}) {
  const labels = o.labels || {};
  const cards = list.map((f) => ({ id: f.id, offer: f, labels: labels[f.id] || [], ...arrFlightFacts(f, o.airline ? o.airline(f) : 'TAP Air Portugal') }));
  return { kind: 'flight', scope: 'flights', cards, picks, sel: o.sel || null, asked: o.asked || [], test: (b) => flightTest(b), words: o.words || '' };
}
const FL = [offer('a', 1840, 1, '2027-10-04T07:05'), offer('b', 1960, 0, '2027-10-04T13:05'), offer('c', 2100, 0, '2027-10-04T18:40'), offer('d', 1720, 2, '2027-10-04T21:30', { overnight: true })];
const LABELS = { a: ['Recommended'], d: ['Cheapest'], b: ['Fastest'] };
const PICKS = ['a', 'd', 'b'];
const NONSTOP = { groups: [{ title: 'Nonstop, as you asked', basis: 'nonstop', cards: [], fold: false, size: 'big' }], featured: [{ card: 'b', reason: 'Nonstop both ways, departs 1:05 pm' }], rest: 'fold' };

test('The checks: only real cards; a basis is checked on every card (a 1-stop flight never sits in "Nonstop"); nothing left draws the default', () => {
  const st = fstep(FL, PICKS, { labels: LABELS });
  const d = drawStep(normStep({ groups: [{ title: 'Nonstop', basis: 'nonstop', cards: ['flight:b', 'a', 'zzz', 'c'], fold: false, size: 'regular' }], rest: 'show' }, 'flight'), st);
  assert.deepEqual(d.groups[0].cards.map((c) => c.id), ['b', 'c'], 'the 1-stop "a" and the unknown "zzz" are dropped');
  assert.ok(d.dropped.includes('card:zzz') && d.dropped.some((x) => x.startsWith('basis:nonstop:a')), d.dropped.join());
  // Every card bad, or no card fits the basis: the default (the picks, as before).
  for (const raw of [{ groups: [{ basis: 'any', cards: ['x', 'y'] }] }, { groups: [{ basis: 'depart_afternoon', cards: ['a', 'd'] }] }, { groups: [{ basis: 'nonstop', cards: [] }] }]) {
    const only = fstep(FL.filter((f) => f.stops_max > 0), ['a', 'd'], { labels: LABELS });
    const z = drawStep(normStep(raw, 'flight'), raw.groups[0].basis === 'nonstop' ? only : st);
    assert.equal(z.source, 'default', JSON.stringify(raw));
    assert.deepEqual(z.groups.map((g) => g.cards.map((c) => c.id)), [raw.groups[0].basis === 'nonstop' ? ['a', 'd'] : PICKS]);
  }
  assert.equal(normStep({ groups: [] }, 'flight'), null, 'nothing to arrange');
  assert.equal(normStep('nonstop first', 'flight'), null);
});

test('The checks: the cheapest and every labelled pick stay reachable: the picks no group took fold under one row with their count and labels', () => {
  const st = fstep(FL, PICKS, { labels: LABELS });
  const d = drawStep(normStep(NONSTOP, 'flight'), st);
  assert.deepEqual(d.groups.map((g) => [g.title, g.cards.map((c) => c.id), g.fold]), [['Nonstop, as you asked', ['b', 'c'], false], ['More flights', ['a', 'd'], true]]);
  const rest = d.groups[1];
  assert.equal(rest.count, 2);
  assert.deepEqual(rest.labels, ['Recommended', 'Cheapest'], 'the fold names what it holds');
  // Every pick is on the page (a group or the fold), whatever the arrangement says.
  for (const raw of [NONSTOP, { groups: [{ basis: 'any', cards: ['c'], fold: false }], rest: 'fold' }, { group_by: 'stops' }, { groups: [{ basis: 'depart_evening', cards: [] }] }]) {
    const z = drawStep(normStep(raw, 'flight'), st);
    const all = z.groups.flatMap((g) => g.cards.map((c) => c.id));
    for (const p of PICKS) assert.ok(all.includes(p), `${p} reachable: ${JSON.stringify(raw)}`);
  }
});

test('The checks: a number in a title or a reason only from the cards\' facts or the traveler\'s words; otherwise the title falls back and the reason drops', () => {
  const st = fstep(FL, PICKS, { labels: LABELS, words: 'nonstop only, under $2,500 please' });
  const d = drawStep(normStep({ groups: [{ title: 'Nonstops under $1,000', basis: 'nonstop', cards: [] }], featured: [{ card: 'b', reason: 'Saves 3 hours' }, { card: 'c', reason: 'Departs 6:40 pm, nonstop' }] }, 'flight'), st);
  assert.equal(d.groups[0].title, 'Nonstop', 'an invented $1,000 falls back to the basis title');
  assert.ok(d.dropped.includes('title:nonstop'));
  const feat = Object.fromEntries(d.groups[0].cards.map((c) => [c.id, [c.size, c.reason]]));
  assert.deepEqual(feat.b, ['featured', ''], 'an invented "3 hours" reason is dropped (the card still stands out)');
  assert.deepEqual(feat.c, ['featured', 'Departs 6:40 pm, nonstop'], 'its own facts');
  const own = drawStep(normStep({ groups: [{ title: 'Nonstop, under $2,500', basis: 'nonstop', cards: [] }] }, 'flight'), st);
  assert.equal(own.groups[0].title, 'Nonstop, under $2,500', "the traveler's own number");
  const long = drawStep(normStep({ groups: [{ title: 'x'.repeat(ARR_LIMITS.title + 5), basis: 'nonstop', cards: [] }] }, 'flight'), st);
  assert.equal(long.groups[0].title, 'Nonstop', 'too long: the basis title');
});

test('The checks: a title or reason claiming a pick\'s distinction (cheapest, fastest, nonstop; closest, top rated) stands only when the data says so', () => {
  const st = fstep(FL, PICKS, { labels: LABELS });
  const d = drawStep(normStep({ groups: [{ title: 'Fastest nonstops', basis: 'nonstop', cards: [] }, { title: 'Cheapest overall', basis: 'any', cards: ['d'] }], featured: [{ card: 'c', reason: 'Fastest of the set' }, { card: 'd', reason: 'The cheapest, with two stops' }] }, 'flight'), st);
  assert.equal(d.groups[0].title, 'Fastest nonstops', 'b (in it) is the labelled Fastest');
  assert.equal(d.groups[1].title, 'Cheapest overall');
  const cards = Object.fromEntries(d.groups.flatMap((g) => g.cards).map((c) => [c.id, c.reason]));
  assert.equal(cards.c, '', '"Fastest of the set" on a card that is not the Fastest: dropped');
  assert.equal(cards.d, 'The cheapest, with two stops');
  assert.ok(d.dropped.includes('claim:c'));
  const z = drawStep(normStep({ groups: [{ title: 'Nonstop and cheap', basis: 'any', cards: ['a', 'b'] }] }, 'flight'), st);
  assert.equal(z.groups[0].title, '', 'a 1-stop card in a "Nonstop" title: the title goes (basis any has no title of its own)');
  // Hotels (the Lisbon sample): "Closest to Chiado" over a group the closest hotel isn't in falls back; the basis closest earns it.
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const hs = stepFromResult(result, brief, config, 'hotels-lisbon');
  const notClosest = hs.cards.filter((c) => !c.labels.includes('Closest')).map((c) => c.id);
  const h = drawStep(normStep({ groups: [{ title: 'Closest to Chiado', basis: 'any', cards: notClosest }] }, 'hotel'), hs);
  assert.equal(h.groups[0].title, '');
  const h2 = drawStep(normStep({ groups: [{ title: 'Closest to Chiado', basis: 'closest', cards: [] }] }, 'hotel'), hs);
  assert.equal(h2.groups[0].title, 'Closest to Chiado');
});

test('The checks: the chosen card, a card the traveler asked to see and the first group never fold', () => {
  const raw = { groups: [{ title: 'Morning', basis: 'depart_morning', cards: [], fold: true }, { title: 'Nonstop', basis: 'nonstop', cards: [], fold: true }], rest: 'fold' };
  const d = drawStep(normStep(raw, 'flight'), fstep(FL, PICKS, { labels: LABELS, sel: 'a' }));
  assert.equal(d.groups[0].fold, false, 'the first group');
  assert.equal(d.groups[1].fold, true);
  assert.equal(d.groups[2].fold, true, 'the rest');
  const chosen = drawStep(normStep(raw, 'flight'), fstep(FL, PICKS, { labels: LABELS, sel: 'c' }));
  assert.equal(chosen.groups.find((g) => g.cards.some((c) => c.id === 'c')).fold, false, 'the chosen card stays open');
  const asked = drawStep(normStep(raw, 'flight'), fstep(FL, PICKS, { labels: LABELS, sel: 'a', asked: ['d'] }));
  assert.equal(asked.groups.find((g) => g.cards.some((c) => c.id === 'd')).fold, false, 'asked to see: open');
});

test('group_by: the groups and their titles come from the data, in a natural order (stops, departure time; neighbourhood, class)', () => {
  const st = fstep(FL, PICKS, { labels: LABELS });
  const stops = drawStep(normStep({ group_by: 'stops' }, 'flight'), st);
  assert.deepEqual(stops.groups.map((g) => [g.title, g.cards.map((c) => c.id)]), [['Nonstop', ['b', 'c']], ['1 stop', ['a']], ['2+ stops', ['d']]]);
  const dep = drawStep(normStep({ group_by: 'depart' }, 'flight'), st);
  assert.deepEqual(dep.groups.map((g) => g.title), ['Morning departures', 'Afternoon departures', 'Evening departures']);
  assert.match(arrangeWords(stops), /^Nonstop, 1 stop, 2\+ stops first$/);
  // Hotels (the Lisbon sample): by class, best first; the folds after the first when the rest folds.
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const hs = stepFromResult(result, brief, config, 'hotels-lisbon');
  const stars = drawStep(normStep({ group_by: 'stars', rest: 'fold' }, 'hotel'), hs);
  assert.deepEqual(stars.groups.map((g) => [g.title, g.fold]), [['4★', false], ['2★', true], ['Other hotels', true]]);
  // No code grouping by "area": the source's area is mostly a street address, so neighbourhoods are the model's own groups.
  assert.equal(normStep({ group_by: 'area' }, 'hotel'), null);
  assert.equal(normStep({ group_by: 'area' }, 'flight'), null);
  // Its own groups win over group_by (live: "only the 5★ big" came as group_by stars plus a 5★ group).
  const both = drawStep(normStep({ group_by: 'stars', groups: [{ title: 'Free to cancel', basis: 'freecancel', cards: [] }], rest: 'fold' }, 'hotel'), hs);
  assert.equal(both.groups[0].title, 'Free to cancel');
});

test('Hotels: a basis is the categories\' own test (top rated, free cancellation, 5★ …); another window\'s offer of the same hotel is this grid\'s card', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const hs = stepFromResult(result, brief, config, 'hotels-lisbon');
  const d = drawStep(normStep({ groups: [{ title: 'Free cancellation', basis: 'freecancel', cards: [], size: 'big' }], rest: 'fold' }, 'hotel'), hs);
  assert.ok(d.groups[0].cards.length >= 2 && d.groups[0].cards.every((c) => c.offer.cancellation && c.offer.cancellation.free), 'only free cancellation');
  assert.equal(drawStep(normStep({ groups: [{ basis: 'five', cards: [] }] }, 'hotel'), hs).source, 'default', 'no 5★ here: the default');
  const top = hs.cards.find((c) => c.labels.includes('Top rated'));
  const other = { ...top.offer, id: 'same-hotel-other-dates' };
  const resolve = (id) => (id === other.id ? top.id : null);
  const z = drawStep(normStep({ groups: [{ basis: 'any', cards: [`hotel:${other.id}`] }] }, 'hotel'), { ...hs, resolve });
  assert.deepEqual(z.groups[0].cards.map((c) => c.id), [top.id]);
});

test('Your plan: an order and folds of its own parts (never the head, at most 3 folded, never hidden); a move marks only what moved', () => {
  const present = ['plans', 'journey', 'guides', 'flight', 'stay-lisbon', 'stay-porto', 'costs', 'before-you-go'];
  assert.deepEqual(planOrder(normPlan({ order: ['stay', 'flight'], folded: ['guides', 'before-you-go', 'costs', 'journey'] }), present), {
    order: ['plans', 'flight', 'stay-lisbon', 'stay-porto', 'journey', 'guides', 'costs', 'before-you-go'], collapsed: ['guides', 'before-you-go', 'costs'],
  }, 'SMALL-1: the flights stay at the top; the AI orders the other parts');
  assert.deepEqual(planOrder(normPlan({ order: ['plans', 'nowhere', 'costs'], folded: [] }), present).order[0], 'plans', 'the head stays first');
  assert.equal(normPlan({ order: ['<script>'], folded: [] }), null);
  const moved = planMove(present, 'stay-porto', 'flight');
  assert.deepEqual(moved, ['plans', 'journey', 'guides', 'stay-porto', 'flight', 'stay-lisbon', 'costs', 'before-you-go']);
  assert.deepEqual(movedParts(present, moved), ['stay-porto'], 'only the Porto stay moved; the flights kept their order');
  assert.equal(planMove(present, 'plans', 'flight'), null, 'the head never moves');
  assert.equal(planMove(present, 'stay-rome', 'flight'), null);
});

test('The template: one grid\'s arrangement and the plan\'s, no unions, every object closed, every field required, small', () => {
  const walk = (n, f) => { if (!n || typeof n !== 'object') return; f(n); for (const v of Object.values(n)) walk(v, f); };
  for (const s of [stepSchema('flight', ['flights'], ['f1', 'f2']), stepSchema('hotel', ['hotels-lisbon'], ['h1']), planSchema(['journey', 'flight', 'stay', 'costs'])]) {
    walk(s, (n) => {
      assert.ok(!n.anyOf && !n.oneOf && !Array.isArray(n.type), 'no unions');
      if (n.properties) { assert.equal(n.additionalProperties, false); assert.deepEqual([...n.required].sort(), Object.keys(n.properties).sort()); }
    });
    assert.ok(JSON.stringify(s).length < 3200, `${JSON.stringify(s).length} chars`);
  }
  assert.deepEqual(stepSchema('flight', ['flights'], ['f1']).properties.groups.items.properties.basis.enum.slice(0, 3), ['any', 'pick', 'nonstop']);
});

// ---- The page --------------------------------------------------------------------------------------

const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
const TRIP = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife. Nonstop only.';
const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

/** The local backend: a search the test ends (ctl()), and a scripted chat. */
function backend(script = () => ({ text: 'Noted.' })) {
  const b = localBackend(DATA, {});
  const searches = [];
  const asks = [];
  b.search = (brief, opts, onProgress) => new Promise((resolve, reject) => { searches.push({ brief, opts, onProgress, resolve, reject }); });
  b.ask = async (body) => {
    if (body.screen === 'home' && !body.brief && !body.run_id) return { ok: true, body: PLAN };
    asks.push(body);
    const s = script(body) || { text: 'Noted.' };
    return { ok: true, body: { parts: [{ text: s.text || 'Noted.', source: 'our_data' }], cites: [], actions: s.actions || [], proposal: null, tools: [] } };
  };
  return { b, searches, asks, ctl: () => searches[searches.length - 1] };
}
function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  if (o.reduce) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const be = backend(o.script);
  const { S, OP } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, o.state || {});
  return { dom, S, OP, ...be };
}
/** The Lisbon sample with one flight made nonstop both ways (the sample has none), and a 5★ hotel. */
function lisbon(arrange) {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const nonstop = (f) => { f.stops_max = 0; for (const d of f.directions) { d.layovers = []; d.segments = (d.segments || []).slice(0, 1); } };
  const fid = result.plans[0].flight.id;
  const other = (result.flights || []).find((f) => f.id !== fid && !(f.failures || []).length);
  for (const f of [...result.flights, ...result.plans.map((p) => p.flight)]) if (other && f.id === other.id) nonstop(f);
  if (arrange) result.arrange = arrange(result, other);
  return { brief, result, nonstopId: other && other.id };
}
function onTrip(made, o = {}) {
  return start(`#/trip/${RUN}`, { ...o, state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
}
function twoCity(arrange) {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  if (arrange) result.arrange = arrange(result);
  return { brief: b, result };
}
const click = (el) => { assert.ok(el, 'the control'); el.click(); };
const groups = () => [...document.querySelectorAll('#mixWrap .mgroup')].map((g) => ({ title: (g.querySelector('.mgh, .mgft') || { textContent: '' }).textContent, folded: g.classList.contains('mgfolded'), cards: [...g.querySelectorAll('.mcard')].map((c) => c.dataset.ref) }));
const nowStep = () => { const li = document.querySelector('.opprog .oppi.now .oppn'); return li ? li.textContent : ''; };
const secOrder = () => [...document.getElementById('opSecs').children].filter((e) => !e.hidden).map((e) => e.dataset.sec);
const proto = () => Object.getPrototypeOf(document.createElement('div'));
function spyAnimations() {
  const p = proto();
  const was = p.animate;
  const log = [];
  p.animate = function (frames, opts) { log.push({ el: this, frames, opts }); return { finished: Promise.resolve(), cancel() {} }; };
  return { log, restore: () => { p.animate = was; } };
}
/** Cards get places (a grid: 2 a row, 200 px tall), so a rearrangement has somewhere to glide from and to. */
function withGrid() {
  const p = proto();
  const was = p.getBoundingClientRect;
  p.getBoundingClientRect = function () {
    if (this.matches && this.matches('.mcard')) {
      const all = [...document.querySelectorAll('#mixWrap .mcard')].filter((c) => !c.closest('[hidden]'));
      const i = Math.max(0, all.indexOf(this));
      const top = 300 + Math.floor(i / 2) * 220;
      const left = (i % 2) * 380;
      return { top, left, bottom: top + 200, right: left + 360, width: 360, height: 200, x: left, y: top };
    }
    return was.call(this);
  };
  return { restore: () => { p.getBoundingClientRect = was; } };
}
const say = (text, actions) => () => ({ text, actions });
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}

test('The Flights step draws the AI\'s arrangement: a nonstop traveler sees the nonstops first, the rest folded under one row (count and labels); every card the standard card (#99)', () => {
  const made = lisbon((r, f) => ({ steps: { flights: { ...NONSTOP, featured: [{ card: f.id, reason: 'Nonstop both ways, as you asked' }] } } }));
  const x = onTrip(made);
  try {
    const g = groups();
    assert.equal(g[0].title, 'Nonstop, as you asked');
    assert.deepEqual(g[0].cards, [`flight:${made.nonstopId}`]);
    assert.ok(!document.querySelector('#mixWrap [class*="mg-"], #mixWrap .mcompact'), 'no big or slim cards: the AI asked for big, the card stays standard (#99)');
    const feat = document.querySelector(`#mixWrap .mcard.mfeat[data-ref="flight:${made.nonstopId}"]`);
    assert.ok(feat, 'featured');
    assert.match(feat.querySelector('.mwhy').textContent, /Nonstop both ways, as you asked · AI/);
    assert.equal(g[1].folded, true);
    const fold = document.querySelector('#mixWrap .mgfold');
    assert.match(fold.textContent, /More flights/);
    assert.match(fold.textContent, /Cheapest/, 'the fold says the cheapest is in it');
    assert.equal(fold.getAttribute('aria-expanded'), 'false');
    // Folded, never hidden: the cards are in the page and a tap opens them in place.
    assert.ok(g[1].cards.length >= 1);
    click(fold);
    const open = document.querySelector('#mixWrap .mgfold');
    assert.equal(open.getAttribute('aria-expanded'), 'true');
    assert.equal(groups()[1].folded, false);
    // Every card has its ref, every group its own.
    for (const el of document.querySelectorAll('#mixWrap .mgroup')) assert.match(el.dataset.ref, /^group:flights:(g\d|rest)$/);
    // The selection bar, the total and Continue are where they were.
    assert.ok(document.getElementById('mixReview') && document.querySelector('#mixWrap .mixbar'));
  } finally { x.dom.restore(); }
});

test('With no arrangement (or one that does not draw), the steps are exactly as before', () => {
  const plain = onTrip(lisbon(null));
  let html;
  try { html = document.getElementById('mixWrap').innerHTML; assert.ok(!document.querySelector('.mgroups')); } finally { plain.dom.restore(); }
  const bad = onTrip(lisbon(() => ({ steps: { flights: { groups: [{ basis: 'any', cards: ['nope'] }] }, 'hotels-rome': { group_by: 'area' } } })));
  try { assert.equal(document.getElementById('mixWrap').innerHTML, html, 'a bad arrangement falls back to the same page'); } finally { bad.dom.restore(); }
});

test('A hotel step grouped by the AI: free cancellation first, the rest folded; Recommended counts every card; the categories stay', () => {
  const made = lisbon(() => ({ steps: { 'hotels-lisbon': { groups: [{ title: 'Free to cancel', basis: 'freecancel', cards: [], fold: false, size: 'big' }], featured: [], rest: 'fold' } } }));
  const x = onTrip(made);
  try {
    click(document.querySelector('#mixWrap .fcard .opchoose'));
    assert.equal(nowStep(), 'Lisbon hotel');
    const g = groups();
    assert.equal(g[0].title, 'Free to cancel');
    assert.ok(g[0].cards.length >= 2);
    const all = g.flatMap((x) => x.cards);
    const rec = document.querySelector('#mixWrap [data-cat="mixh|rec"], #mixWrap [role="tab"][aria-selected="true"]');
    assert.ok(rec, 'the categories row');
    assert.match(rec.textContent, new RegExp(`${all.length}`), 'Recommended counts every card drawn');
    assert.ok(document.querySelector('#mixWrap [role="tab"]:not([aria-selected="true"])'), 'the other categories are a tap away');
  } finally { x.dom.restore(); }
});

test('A featured card\'s reason shows with its own facts\' numbers; one that contradicts the card\'s trade-off line is dropped (code wins)', () => {
  const made = lisbon(null);
  const hs = stepFromResult(made.result, made.brief, config, 'hotels-lisbon');
  const top = hs.cards.find((c) => c.labels.includes('Top rated'));
  const cheap = hs.cards.find((c) => c.labels.includes('Best value'));
  made.result.arrange = { steps: { 'hotels-lisbon': { groups: [{ title: 'Top rated', basis: 'toprated', cards: [], size: 'regular' }], featured: [{ card: top.id, reason: `Rated ${top.offer.review.score10}/10, ${top.offer.minutes_to_anchor ?? top.offer.walk_min} min away` }, { card: cheap.id, reason: 'Cheaper than the rest and close' }], rest: 'show' } } };
  const x = onTrip(made);
  try {
    click(document.querySelector('#mixWrap .fcard .opchoose'));
    const why = (id) => { const el = document.querySelector(`#mixWrap .mcard[data-ref="hotel:${id}"] .mwhy`); return el ? el.textContent : null; };
    assert.match(why(top.id), /^Rated .* min away · AI$/, 'numbers from its own facts, though not in its trade-off line');
    if (document.querySelector(`#mixWrap .mcard[data-ref="hotel:${cheap.id}"] .mtrade[title]`)) assert.equal(why(cheap.id), null, '"cheaper" on a card that costs more than the cheapest: dropped');
  } finally { x.dom.restore(); }
});

test('CALM-3: a late AI arrangement never moves the grid the traveler is on; it shows the next time the grid is drawn', async () => {
  const x = start('#/');
  try {
    send(TRIP);
    await until(() => x.searches.length === 1, 'the search');
    const c = x.ctl();
    const made = lisbon(null);
    c.resolve({ result: made.result, sample: true, now: NOW, runId: RUN });
    await until(() => document.querySelector('#mixWrap .fcard'), 'the plans');
    const before = document.getElementById('mixWrap').innerHTML;
    const anim = spyAnimations();
    try {
      c.opts.onLayout({ layout: {}, result: { ...made.result, arrange: { steps: { flights: NONSTOP, 'hotels-lisbon': { group_by: 'stars' } } } } });
      await tick(20);
      assert.equal(document.getElementById('mixWrap').innerHTML, before, 'nothing on screen changed');
      assert.deepEqual(anim.log, []);
      // A pick redraws the same step: still the arrangement it was drawn with.
      const radio = [...document.querySelectorAll('#mixWrap .fcard .mradio')].find((r) => !r.checked);
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      assert.ok(!document.querySelector('#mixWrap .mgroups'), 'kept as drawn while the traveler stays');
    } finally { anim.restore(); }
    // The hotel step is drawn now, so it takes the AI's arrangement (by class).
    click(document.querySelector('#mixWrap [data-step]'));
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.ok(groups().length >= 2, 'grouped by class');
    assert.ok(x.S.result.arrange.steps['hotels-lisbon']);
  } finally { x.dom.restore(); }
});

test('Chat: "put the nonstops first" arranges the flights at once (the cards glide, 220 ms); "undo" puts them back', async () => {
  const script = (body) => (/undo/.test(body.message)
    ? { text: 'Put back.', actions: [{ type: 'undo', what: 'Undid' }] }
    : { text: 'The nonstop flight is first now; the others are folded below it.', actions: [{ type: 'arrange', what: 'Arranged the flights: Nonstop first', scope: 'flights', arrange: { groups: [{ title: 'Nonstop', basis: 'nonstop', ids: null, fold: false, size: 'regular' }], featured: [], rest: 'fold', group_by: 'none' } }] });
  const made = lisbon(null);
  const x = onTrip(made, { script });
  const lay = withGrid();
  try {
    const before = document.getElementById('mixWrap').innerHTML;
    const anim = spyAnimations();
    try {
      send('put the nonstops first');
      await until(() => document.querySelector('#mixWrap .mgroups'), 'the arrangement');
      assert.equal(groups()[0].title, 'Nonstop');
      assert.deepEqual(groups()[0].cards, [`flight:${made.nonstopId}`]);
      assert.equal(groups()[1].folded, true);
      const glides = anim.log.filter((a) => a.el.classList.contains('mcard'));
      assert.ok(glides.length >= 1, 'the cards glide to their new places');
      for (const a of glides) { assert.ok(a.opts.duration <= 250); assert.ok(a.frames.every((f) => Object.keys(f).every((k) => k === 'transform' || k === 'opacity'))); }
    } finally { anim.restore(); }
    assert.ok(x.OP.stepChatMap.flights, 'kept in the tab for this trip');
    send('undo');
    await until(() => !document.querySelector('#mixWrap .mgroups'), 'the undo');
    assert.equal(document.getElementById('mixWrap').innerHTML, before, 'exactly as before');
  } finally { lay.restore(); x.dom.restore(); }
});

test('Chat: reduced motion: the same end state at once, nothing animates', async () => {
  const script = () => ({ text: 'Done.', actions: [{ type: 'arrange', what: 'Arranged', scope: 'flights', arrange: { group_by: 'depart', groups: [], featured: [], rest: 'show' } }] });
  const x = onTrip(lisbon(null), { script, reduce: true });
  const lay = withGrid();
  const anim = spyAnimations();
  try {
    send('group them by departure time');
    await until(() => document.querySelector('#mixWrap .mgroups'), 'the arrangement');
    assert.ok(groups().every((g) => /departures/.test(g.title)), JSON.stringify(groups()));
    assert.deepEqual(anim.log, [], 'no animation');
  } finally { anim.restore(); lay.restore(); x.dom.restore(); }
});

test('Chat: "show me only the 5★ hotels big" on the hotel step: the 5★ hotels first in standard cards (cards are one size, #99), the rest folded; the traveler\'s arrangement wins over the AI\'s', async () => {
  const made = lisbon(() => ({ steps: { 'hotels-lisbon': { group_by: 'stars' } } }));
  // The sample's 4★ hotel is made 5★ (the sample has none).
  const top = Object.values(made.result.stays_by_window || {}).flat().concat(made.result.stays || []);
  const chiado = top.filter((s) => s.stars === 4);
  for (const s of chiado) s.stars = 5;
  const script = () => ({ text: 'The 5★ hotel is big at the top; the rest are folded below.', actions: [{ type: 'arrange', what: 'Arranged the Lisbon hotels', scope: 'hotels-lisbon', arrange: { groups: [{ title: '5★ hotels', basis: 'five', ids: null, fold: false, size: 'big' }], featured: [], rest: 'fold', group_by: 'none' } }] });
  const x = onTrip(made, { script });
  try {
    click(document.querySelector('#mixWrap .fcard .opchoose'));
    assert.ok(groups().length >= 3, 'the AI grouped them by class');
    send('show me only the 5★ hotels big');
    await until(() => groups()[0] && groups()[0].title === '5★ hotels', 'the arrangement');
    assert.ok(!document.querySelector('#mixWrap [class*="mg-"], #mixWrap .mcompact'), 'standard cards');
    assert.ok(groups()[0].cards.length >= 1);
    assert.equal(groups()[1].folded, true, 'the rest folded, still on the page');
    assert.equal(x.OP.stepUsed['hotels-lisbon'].by, 'chat');
  } finally { x.dom.restore(); }
});

test('Chat: "group the hotels by neighbourhood" (from the flights step: the page goes to the hotels, grouped under the neighbourhoods the model named)', async () => {
  const made = lisbon(null);
  const hs = stepFromResult(made.result, made.brief, config, 'hotels-lisbon');
  const by = (area) => hs.cards.filter((c) => c.area === area).map((c) => `hotel:${c.id}`);
  const groupsAsked = ['Chiado', 'Baixa', 'Graça'].map((a) => ({ title: a, basis: 'any', cards: by(a), fold: false, size: 'regular' }));
  const script = () => ({ text: 'Here are the Lisbon hotels by neighbourhood.', actions: [{ type: 'arrange', what: 'Arranged the Lisbon hotels', scope: 'hotels-lisbon', arrange: { group_by: 'none', groups: groupsAsked, featured: [], rest: 'show' } }] });
  const x = onTrip(made, { script });
  try {
    assert.equal(nowStep(), 'Flights');
    send('group the hotels by neighbourhood');
    await until(() => nowStep() === 'Lisbon hotel' && document.querySelector('#mixWrap .mgroups'), 'the hotels, grouped');
    const g = groups();
    assert.deepEqual(g.slice(0, 3).map((x) => x.title), ['Chiado', 'Baixa', 'Graça']);
    assert.ok(g.every((x) => !x.folded));
  } finally { x.dom.restore(); }
});

test('Chat: "move the Porto hotel above the flights on my plan" (2 cities): each stay is its own part; the move is undoable', async () => {
  const script = (body) => (/undo/.test(body.message)
    ? { text: 'Put back.', actions: [{ type: 'undo', what: 'Undid' }] }
    : { text: 'The Porto hotel is above the flights now.', actions: [{ type: 'arrange', what: 'Moved Stay in Porto above Flight', scope: 'plan', plan: { move: 'stay-porto', before: 'flight', fold: [], unfold: [] } }] });
  const made = twoCity(null);
  const x = start(`#/trip/${RUN}/plan/cheapest`, { script, state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    await until(() => document.getElementById('sec-stay-porto'), 'the plan');
    const was = secOrder();
    assert.ok(was.includes('stay-lisbon') && was.indexOf('flight') < was.indexOf('stay-porto'), was.join());
    assert.match(document.querySelector('#sec-stay-porto h4').textContent, /Stay in Porto/);
    send('move the Porto hotel above the flights on my plan');
    await until(() => secOrder().indexOf('stay-porto') < secOrder().indexOf('flight'), 'the move');
    const now = secOrder();
    assert.equal(now.indexOf('stay-porto') + 1, now.indexOf('flight'), 'just above the flights');
    assert.match(document.querySelector('#sec-stay-porto .opfrom').textContent, /Moved up · from the chat/);
    assert.ok(!(document.querySelector('#sec-flight .opfrom') && !document.querySelector('#sec-flight .opfrom').hidden), 'the flights did not move: no line');
    assert.ok(document.getElementById('bookBtn'), 'Book and the total stay pinned');
    send('undo');
    await until(() => secOrder().join() === was.join(), 'the undo');
  } finally { x.dom.restore(); }
});

test('Your plan opens in the AI\'s order and folds: a folded part is one row that says what it is and opens on a tap', async () => {
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  made.result.arrange = { steps: {}, plan: { order: ['stay', 'flight'], folded: ['before-you-go'] } };
  const x = start(`#/trip/${RUN}/plan/cheapest`, { state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    await until(() => document.getElementById('sec-stay'), 'the plan');
    const order = secOrder();
    assert.deepEqual(order.slice(0, 3), ['plans', 'flight', 'stay'], 'SMALL-1: the AI put the stay first; the flights stay at the top');
    const byg = document.getElementById('sec-before-you-go');
    assert.ok(byg && byg.classList.contains('opcollapsed'));
    const row = byg.querySelector('.opsecfold');
    assert.ok(row && !row.hidden, 'the folded part is a visible row');
    assert.match(row.textContent, /Before you go/);
    click(row);
    assert.ok(!byg.classList.contains('opcollapsed'));
    assert.ok(row.hidden);
  } finally { x.dom.restore(); }
});

test('Book opens after the plan is drawn again (live: a second draw wired Book to the old button, and Book did nothing)', async () => {
  const made = twoCity(null);
  const script = () => ({ text: 'Any seat is fine, noted.', actions: [{ type: 'brief', what: 'Seats: any seat', ops: [{ field: 'pref:seats', value: 'any' }] }] });
  const x = start(`#/trip/${RUN}/plan/cheapest`, { script, state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    await until(() => document.getElementById('bookBtn'), 'the plan');
    send('any seat is fine'); // a change that draws the plan again
    await until(() => x.asks.length === 1, 'the reply');
    await tick(30);
    assert.equal(document.querySelectorAll('#bookBtn').length, 1);
    click(document.getElementById('bookBtn'));
    assert.ok(document.getElementById('book').classList.contains('open'), 'the drawer opens');
    assert.equal(document.getElementById('bookBtn').getAttribute('aria-expanded'), 'true');
  } finally { x.dom.restore(); }
});

test('The chat sees the grids: each one\'s id, whether it is on screen, who arranged it and its groups', async () => {
  const x = onTrip(lisbon(() => ({ steps: { flights: NONSTOP } })), { script: () => ({ text: 'Noted.' }) });
  try {
    send('what is on the page?');
    await until(() => x.asks.length === 1, 'the message');
    const grids = x.asks[0].page.arrangement.grids;
    assert.deepEqual(grids.map((g) => g.id), ['flights', 'hotels-lisbon']);
    assert.equal(grids[0].shown, true);
    assert.equal(grids[0].arranged, 'ai');
    assert.equal(grids[0].groups[0].title, 'Nonstop, as you asked');
    assert.equal(grids[0].groups[1].folded, true);
    assert.equal(grids[1].arranged, 'default');
  } finally { x.dom.restore(); }
});

test('The look: groups, folds, featured and compact cards use the tokens; text on them keeps 4.5:1 (light and dark)', () => {
  for (const sel of ['.mgh{', '.mgfold{', '.mgfn{', '.op .mcard.mfeat:not(.sel){box-shadow:var(--ring-op)}', '.mwhy{', '.opsecfold{', '.mgroup.mgfolded > .mgrid{display:none}']) assert.ok(css.includes(sel), sel);
  assert.match(css, /\.opsec\.opcollapsed > :not\(h2\):not\(h3\):not\(\.opfrom\):not\(\.opsecfold\)\{display:none\}/);
  // The colours the new text uses are the cards' own: ink and ash on the sheet, in both themes.
  const t = readTokens(css);
  for (const theme of ['light', 'dark']) for (const fg of ['ink', 'ash']) assert.ok(contrastRatio(t[theme][fg], t[theme].sheet) >= 4.5, `${theme} ${fg}`);
  assert.deepEqual(checkContrast(css).filter((x) => !x.ok), []);
  // No new colour: the new rules only use tokens.
  const added = css.slice(css.indexOf('/* Approved item 6 (the AI owns the page)'));
  assert.doesNotMatch(added, /#[0-9a-fA-F]{3,6}\b|rgb\(/);
});

test('The server builds the same grids: scopes, cards by the page\'s own picks, and the plan\'s parts (1 and 2 cities)', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  assert.deepEqual(resultScopes(result, brief), ['flights', 'hotels-lisbon']);
  const fs1 = stepFromResult(result, brief, config, 'flights');
  assert.ok(fs1.cards.length >= 3 && fs1.picks.length >= 1);
  assert.deepEqual(fs1.cards.slice(0, fs1.picks.length).map((c) => c.id).sort(), [...fs1.picks].sort(), 'the picks lead');
  assert.match(fs1.cards[0].text, /\$\d/);
  const two = twoCity(null);
  assert.deepEqual(resultScopes(two.result, two.brief), ['flights-1', 'flights-2', 'flights-3', 'hotels-lisbon', 'hotels-porto']);
  assert.deepEqual(resultPlanParts(two.result, two.brief), ['journey', 'guides', 'flight', 'stay-lisbon', 'stay-porto', 'costs', 'before-you-go']);
  assert.equal(stepFromResult(two.result, two.brief, config, 'hotels-rome'), null);
});

// ---- SMALL-1 (Kamal, live 2026-11-23) ------------------------------------------------------------

test('SMALL-1 Your plan: the flights stay at the top; the AI orders only the other parts (code enforces)', async () => {
  assert.deepEqual(flightsFirst(['plans', 'stay', 'journey', 'flight', 'costs']), ['plans', 'flight', 'stay', 'journey', 'costs']);
  assert.deepEqual(flightsFirst(['plans', 'flight-2', 'costs', 'flight-1', 'flights-all']), ['plans', 'flight-2', 'flight-1', 'costs', 'flights-all'], 'each leg; "All flights" is another part');
  const present = ['plans', 'journey', 'guides', 'flight', 'stay-lisbon', 'stay-porto', 'costs', 'before-you-go'];
  assert.deepEqual(planOrder(normPlan({ order: ['stay', 'journey', 'guides', 'costs', 'before-you-go', 'flight'], folded: [] }), present).order,
    ['plans', 'flight', 'stay-lisbon', 'stay-porto', 'journey', 'guides', 'costs', 'before-you-go'], 'the AI listed the flights last: they stay at the top');
  assert.equal(planOrder(null, present).order[1], 'flight');
  // On the page: the AI's order put the flights at the bottom; Your plan opens with them under the head.
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  made.result.arrange = { steps: {}, plan: { order: ['stay', 'costs', 'before-you-go', 'journey', 'guides', 'flight'], folded: [] } };
  const x = start(`#/trip/${RUN}/plan/cheapest`, { state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    await until(() => document.getElementById('sec-flight'), 'the plan');
    assert.deepEqual(secOrder().slice(0, 3), ['plans', 'flight', 'stay']);
  } finally { x.dom.restore(); }
});

test('SMALL-1 the chosen flight leads its leg: a tapped card stays put; the step opened again starts with it (first group, "Your pick"), once', async () => {
  const made = lisbon(() => ({ steps: { flights: { groups: [{ title: 'Nonstop, as you asked', basis: 'nonstop', cards: [], fold: false, size: 'regular' }], featured: [], rest: 'show' } } }));
  const x = onTrip(made);
  try {
    const g0 = groups();
    assert.ok(g0.length >= 2, 'two groups');
    const pick = g0[1].cards[g0[1].cards.length - 1];
    assert.notEqual(g0[0].cards[0], pick);
    const card = document.querySelector(`#mixWrap .mcard[data-ref="${pick}"]`);
    const r = card.querySelector('.mradio');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(5);
    assert.deepEqual(groups().map((g) => g.cards), g0.map((g) => g.cards), 'the step on screen keeps its order (no card jumps under the finger)');
    click(document.getElementById('mixReview'));
    await tick(5);
    click(document.querySelector('.opprog [data-opstep="flights"]'));
    await tick(5);
    const g1 = groups();
    assert.equal(g1[0].cards[0], pick, 'back on Flights, the pick is the first card of the first group');
    assert.equal(g1.flatMap((g) => g.cards).filter((c) => c === pick).length, 1, 'once');
    const lead = document.querySelector(`#mixWrap .mgroup .mcard[data-ref="${pick}"]`);
    assert.ok(lead.classList.contains('sel'));
    assert.match(lead.textContent, /Your pick/, 'not a nonstop: it says "Your pick"');
  } finally { x.dom.restore(); }
});

test('SMALL-1 on 2 cities the chat chooses a flight on a leg: that leg\'s grid leads with it at once', async () => {
  const made = twoCity(null);
  let want = null;
  const x = start(`#/trip/${RUN}`, { script: () => ({ text: 'Chose it.', actions: [{ type: 'choose', kind: 'flight', id: want }] }), state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: TRIP, sample: true, checkedAt: new Date(NOW).toISOString() } });
  try {
    const leg = () => [...document.querySelectorAll('#mixWrap .mcard')].filter((c) => !c.closest('[hidden]') && c.querySelector('.mradio[name="mixf1"]')).map((c) => c.querySelector('.mradio').value);
    const ids = leg();
    assert.ok(ids.length >= 2, `leg 2: ${ids.length} cards`);
    want = ids[ids.length - 1];
    send('the last flight to Porto');
    await until(() => leg()[0] === want, 'the chat\'s flight first on leg 2');
    assert.equal(leg().filter((id) => id === want).length, 1);
  } finally { x.dom.restore(); }
});
