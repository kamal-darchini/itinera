// AI-6c, two polish findings from the AI-6b live check (2026-11-22):
//   1. Reopening a live 2-city trip shifted the page by 0.132 at 1280: the summary line was drawn in the stand-in font
//      and wrapped again when the web font arrived, and it grew under its 2-line reserve when the trip landed (the
//      status line and everything below moved with it). Now a trip this browser drew before (Your trips) opens with its
//      summary and status lines whole before the store answers, and a saved trip lands only once the page's type is
//      loaded (capped), so the lines are never wrapped twice. The audit opens a saved trip by its link and again from
//      Your trips (scripts/polish-shots.mjs --reopen), each held to the 0.02 budget.
//   2. The AI's first flights group ("Nonstop, as you asked") had no card on a leg, so the next group's title,
//      "Other connecting options", read as the first. A check, not a phrase rule: an empty group is dropped, and the
//      group shown first after one gets a title from its cards' facts (or its verified basis), or none; code's own
//      catch-all ("Other …") is never first. A nonstop wished (the traveler's or the arrangement's) with none on a
//      leg is said once, from the flights: "No nonstop on this leg."
// The page is drawn in tests/fake-dom.js on sample data: no network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { normStep, drawStep, arrFlightFacts, arrHotelFacts, flightTest, neutralTitle, nonstopLine } from '../src/curation/arrange.js';
import { cleanTrip, cleanSummary, readTrips, tripEntry, TRIPS_KEY, TP_SUM_MAX } from '../src/ui/trips.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = fs.readFileSync(path.join(ROOT, 'scripts/polish-shots.mjs'), 'utf8');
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
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';

function start(hash, o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  b.ask = async () => ({ ok: true, body: { parts: [{ text: 'Noted.', source: 'our_data' }], cites: [], actions: [], proposal: null, tools: [] } });
  if (o.loadRun) b.loadRun = o.loadRun;
  if (o.before) o.before();
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, hash, o.state || {});
  return { dom, S, OP, b };
}
const groups = () => [...document.querySelectorAll('#mixWrap .mgroup')].map((g) => ({ scope: g.dataset.group.split('|')[0], title: (g.querySelector('.mgh, .mgft') || { textContent: '' }).textContent, cards: g.querySelectorAll('.mcard').length }));
const lines = () => [...document.querySelectorAll('#mixWrap .mnonstop')].map((p) => ({ text: p.textContent, step: p.closest('.mstep').querySelector('.mixh').textContent }));

// ---- The checks, on cards made here ---------------------------------------------------------------

/** A flight offer: stops per direction (a number for both, or [out, back]); one-way when back is null. */
function offer(id, total, stops, dep = '2027-10-04T10:15') {
  const [o, b] = Array.isArray(stops) ? stops : [stops, stops];
  const dir = (n, d) => ({ dep: d, journey_min: 600 + n * 120, layovers: Array.from({ length: n }, () => ({ minutes: 90 })), overnight: false });
  const directions = b === null ? [dir(o, dep)] : [dir(o, dep), dir(b, '2027-10-11T11:05')];
  return { id, total, stops_max: Math.max(o, b ?? 0), failures: [], directions };
}
function fstep(list, picks, labels = {}) {
  const cards = list.map((f) => ({ id: f.id, offer: f, labels: labels[f.id] || [], ...arrFlightFacts(f, 'TAP Air Portugal') }));
  return { kind: 'flight', scope: 'flights-1', cards, picks, sel: null, asked: [], test: (b) => flightTest(b), words: '' };
}
const ONE_STOP = [offer('a', 1840, 1), offer('b', 1960, 1, '2027-10-04T13:05'), offer('c', 2100, 1, '2027-10-04T18:40')];
const MIXED = [...ONE_STOP, offer('d', 1720, 2, '2027-10-04T21:30')];
const EMPTY_FIRST = (cards) => ({ groups: [{ title: 'Nonstop, as you asked', basis: 'nonstop', cards: [], fold: false, size: 'big' }, { title: 'Other connecting options', basis: 'any', cards, fold: true, size: 'compact' }], rest: 'fold' });

test('An empty first group is dropped and the group shown first gets a title from its cards (never "Other …"); the missed nonstop is reported once', () => {
  const d = drawStep(normStep(EMPTY_FIRST(['a', 'b', 'c']), 'flight'), fstep(ONE_STOP, ['a', 'c'], { a: ['Recommended'], c: ['Cheapest'] }));
  assert.equal(d.source, 'ai');
  assert.deepEqual(d.groups.map((g) => [g.title, g.cards.map((c) => c.id), g.fold]), [['1 stop', ['a', 'b', 'c'], false]], 'the first group shown never folds and says what its cards share');
  assert.ok(d.dropped.includes('group:nonstop') && d.dropped.includes('after-empty:any'), d.dropped.join());
  assert.deepEqual(d.missed, ['nonstop']);
  // Mixed connections: "Connecting flights"; a nonstop among them: no shared fact, no title.
  const m = drawStep(normStep(EMPTY_FIRST(['a', 'd', 'b']), 'flight'), fstep(MIXED, ['a', 'd']));
  assert.equal(m.groups[0].title, 'Connecting flights');
  const withNonstop = [...ONE_STOP, offer('n', 2500, 0)];
  const z = drawStep(normStep({ groups: [{ title: 'Morning only', basis: 'depart_morning', cards: ['b'] }, { title: 'Other options', basis: 'any', cards: ['n', 'a'] }] }, 'flight'), fstep(withNonstop, ['a']));
  assert.equal(z.groups[0].title, '', 'a nonstop and a 1-stop share no stops fact');
  assert.deepEqual(z.missed, [], 'the morning group failed its own cards, not the whole grid');
  // A verified time-of-day basis names itself.
  const t = drawStep(normStep({ groups: [{ title: 'Nonstop', basis: 'nonstop', cards: [] }, { title: 'Also leaving early', basis: 'depart_morning', cards: [] }] }, 'flight'), fstep(ONE_STOP, ['a']));
  assert.equal(t.groups[0].title, 'Morning departures');
});

test('The AI\'s own first group keeps its words; a later group keeps its "Other …" title (it follows one)', () => {
  const list = [...ONE_STOP, offer('n', 2500, 0, '2027-10-04T09:00')];
  const d = drawStep(normStep({ groups: [{ title: 'Nonstop, as you asked', basis: 'nonstop', cards: [], size: 'big' }, { title: 'Other connecting options', basis: 'any', cards: ['a', 'b'] }], rest: 'show' }, 'flight'), fstep(list, ['a']));
  assert.deepEqual(d.groups.map((g) => g.title).slice(0, 2), ['Nonstop, as you asked', 'Other connecting options']);
  assert.deepEqual(d.missed, []);
  assert.ok(!d.dropped.some((x) => x.startsWith('after-empty')));
});

test('Hotels: the 5★ group found no 5★, so the next group is titled from its basis or its stars, not "Other highly rated …"', () => {
  const stay = (id, stars, score) => ({ id, name: `Hotel ${id}`, stars, total: 900 + stars * 100, review: { score10: score, count: 500 }, minutes_to_anchor: 8 });
  const pool = [stay('h1', 4, 9.1), stay('h2', 4, 8.7), stay('h3', 4, 9.4)];
  const cards = pool.map((s) => ({ id: s.id, offer: s, labels: [], ...arrHotelFacts(s) }));
  const step = { kind: 'hotel', scope: 'hotels-lisbon', cards, picks: ['h1'], sel: null, asked: [], test: (b) => (c) => (b === 'five' ? c.stars === 5 : true), words: '' };
  const a = drawStep(normStep({ groups: [{ title: 'Luxury and walkable, as you asked', basis: 'five', cards: [] }, { title: 'Other highly rated walkable stays', basis: 'toprated', cards: ['h3', 'h1'] }] }, 'hotel'), step);
  assert.equal(a.groups[0].title, 'Top rated');
  const b = drawStep(normStep({ groups: [{ title: 'Luxury', basis: 'five', cards: [] }, { title: 'Other good stays', basis: 'any', cards: ['h1', 'h2'] }] }, 'hotel'), step);
  assert.equal(b.groups[0].title, '4★ hotels');
  assert.equal(neutralTitle({ basis: 'any', cards: [{ stars: 4 }, { stars: 3 }] }, 'hotel'), '', 'no shared class: no title');
  assert.deepEqual(b.missed, ['five']);
});

test('Code\'s own catch-all ("Other hotels", "Other times") is never the first title', () => {
  const stay = (id) => ({ id, name: `Hotel ${id}`, stars: null, total: 900 });
  const cards = ['h1', 'h2'].map((id) => ({ id, offer: stay(id), labels: [], ...arrHotelFacts(stay(id)) }));
  const d = drawStep(normStep({ group_by: 'stars', groups: [] }, 'hotel'), { kind: 'hotel', scope: 'hotels-lisbon', cards, picks: ['h1'], sel: null, asked: [], test: () => () => true, words: '' });
  assert.equal(d.groups.length, 1);
  assert.equal(d.groups[0].title, '', 'no class to name: no title');
  const f = [offer('a', 1840, 1, 'no-time'), offer('b', 1960, 1, 'no-time')];
  const t = drawStep(normStep({ group_by: 'depart', groups: [] }, 'flight'), fstep(f, ['a']));
  assert.equal(t.groups[0].title, '1 stop', 'their stops instead of "Other times"');
});

test('The nonstop line: from the flights, only when a nonstop was wished or asked for and none is there', () => {
  assert.equal(nonstopLine(ONE_STOP, { wished: true, leg: true }), 'No nonstop on this leg');
  assert.equal(nonstopLine(ONE_STOP, { missed: ['nonstop'] }), 'No nonstop on this route');
  assert.equal(nonstopLine([offer('x', 900, [0, 1])], { wished: true }), 'No nonstop both ways', 'nonstop out, not back');
  assert.equal(nonstopLine([...ONE_STOP, offer('n', 2500, 0)], { wished: true }), '', 'a nonstop is there');
  assert.equal(nonstopLine(ONE_STOP, {}), '', 'nobody asked');
  assert.equal(nonstopLine([], { wished: true }), '', 'no flights: nothing to say');
});

// ---- On the page: 1 city and 2 cities --------------------------------------------------------------

function lisbon(arrange, wish) {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  if (wish) brief.toggles.nonstop_only = { on: true, mark: 'read', strength: 'soft' };
  const ok = (result.flights || []).filter((f) => !(f.failures || []).length).map((f) => f.id);
  if (arrange) result.arrange = { steps: { flights: arrange(ok) } };
  return { brief, result };
}
function twoCity(arrange, wish) {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  if (wish) b.toggles.nonstop_only = { on: true, mark: 'read', strength: 'soft' };
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  if (arrange) result.arrange = { steps: arrange(result) };
  return { brief: b, result };
}
const onTrip = (made) => start(`#/trip/${RUN}`, { state: { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: 'trip', sample: true, checkedAt: new Date(NOW).toISOString() } });

test('1 city: the AI\'s nonstop group has no card on this route: one calm line, and the first group shown is titled from its flights', () => {
  const made = lisbon((ids) => EMPTY_FIRST(ids.slice(0, 3)));
  assert.ok(made.result.flights.every((f) => f.stops_max > 0), 'the sample\'s Lisbon flights all stop');
  const x = onTrip(made);
  try {
    const g = groups();
    assert.ok(g.length >= 1);
    assert.notEqual(g[0].title, 'Other connecting options');
    assert.ok(['1 stop', 'Connecting flights', ''].includes(g[0].title), g[0].title);
    assert.ok(!g.some((y) => /^Other /.test(y.title) && g.indexOf(y) === 0));
    assert.deepEqual(lines().map((l) => l.text), ['No nonstop on this route.'], 'said once');
  } finally { x.dom.restore(); }
  // No wish and no nonstop group: no line, the page as before.
  const y = onTrip(lisbon(null));
  try { assert.equal(lines().length, 0); } finally { y.dom.restore(); }
  // The traveler's own soft wish, no arrangement: the same line, once.
  const z = onTrip(lisbon(null, true));
  try { assert.deepEqual(lines().map((l) => l.text), ['No nonstop on this route.']); } finally { z.dom.restore(); }
});

test('2 cities: the leg with no nonstop says so once and its first group is titled from its flights; the leg with nonstops keeps the AI\'s words', () => {
  const made = twoCity((r) => {
    const ok = (i) => r.legs[i].flights.filter((f) => !(f.failures || []).length).map((f) => f.id);
    return {
      'flights-1': EMPTY_FIRST(ok(0)),
      'flights-2': { groups: [{ title: 'Nonstop, Lisbon to Porto', basis: 'nonstop', cards: [], fold: false, size: 'big' }], rest: 'fold' },
    };
  });
  const stops = made.result.legs.map((l) => l.flights.map((f) => f.stops_max));
  assert.ok(stops[0].every((n) => n > 0) && stops[1].some((n) => n === 0), JSON.stringify(stops));
  const x = onTrip(made);
  try {
    const g = groups();
    const leg1 = g.filter((y) => y.scope === 'flights-1');
    const leg2 = g.filter((y) => y.scope === 'flights-2');
    assert.ok(leg1.length >= 1 && leg2.length >= 1, JSON.stringify(g));
    assert.equal(leg1[0].title, '1 stop', 'not "Other connecting options"');
    assert.equal(leg2[0].title, 'Nonstop, Lisbon to Porto');
    const l = lines();
    assert.equal(l.length, 1, 'once, on the leg without one');
    assert.equal(l[0].text, 'No nonstop on this leg.');
    assert.match(l[0].step, /Lisbon/);
  } finally { x.dom.restore(); }
  // The traveler wished it (soft): every leg without a nonstop says so once (Seattle → Lisbon, Porto → Seattle).
  const y = onTrip(twoCity(null, true));
  try {
    const l = lines();
    assert.deepEqual(l.map((z) => z.text), ['No nonstop on this leg.', 'No nonstop on this leg.']);
    assert.match(l[0].step, /to Lisbon/);
    assert.match(l[1].step, /home/);
  } finally { y.dom.restore(); }
  assert.match(css, /\.mnonstop\{margin:var\(--s-4\) 0 0\}/, 'spaced with the tokens');
});

// ---- Reopening a saved trip ------------------------------------------------------------------------

test('Your trips keeps the summary line as drawn (checked: plain items, at most 24, short texts); a bad one is dropped, not the row', () => {
  const items = [{ text: 'Seattle → Lisbon', state: 'set' }, { text: 'Walk to Chiado', state: 'guess' }];
  const e = tripEntry({ runId: RUN, brief: runSample(LISBON_TEXT, LISBON_DATES).brief, result: { plans: [] }, checkedAt: new Date(NOW).toISOString(), places, now: NOW, summary: items });
  assert.deepEqual(e.sum, [{ t: 'Seattle → Lisbon', s: 'set' }, { t: 'Walk to Chiado', s: 'guess' }]);
  assert.deepEqual(cleanTrip(e).sum, e.sum);
  assert.equal(cleanSummary([{ t: 'x', s: 'open' }]), null, 'an open question is not a kept trip\'s line');
  assert.equal(cleanSummary([{ t: '<b>', s: 'set' }, { t: 5, s: 'set' }]), null);
  assert.equal(cleanSummary(Array.from({ length: 40 }, (_, i) => ({ t: `chip ${i}`, s: 'set' }))).length, TP_SUM_MAX);
  assert.equal(cleanSummary([{ t: 'y'.repeat(500), s: 'set' }])[0].t.length, 120);
  const row = cleanTrip({ run_id: RUN, title: 'A trip', sum: 'nope' });
  assert.ok(row && !('sum' in row), 'the row stays, without the line');
});

test('Reopening a trip from Your trips: the summary and status lines are whole before the store answers, and nothing is added under them when it lands', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const run = { id: RUN, status: 'done', checked_at: new Date(Date.now() - 2 * 3600000).toISOString(), sample: true, relaxations: [], text: LISBON_TEXT, brief, result };
  // First open: not in Your trips yet (a shared link): the quiet placeholder, then the trip; the row keeps its line.
  let answer;
  const a = start(`#/trip/${RUN}`, { loadRun: () => new Promise((r) => { answer = r; }) });
  let drawn;
  let kept;
  let store;
  try {
    assert.match(document.getElementById('opSumLine').textContent, /Opening your trip/);
    await until(() => typeof answer === 'function', 'the store is asked');
    answer({ ok: true, run });
    await until(() => document.getElementById('op').dataset.state === 'results', 'the steps');
    drawn = { sum: document.getElementById('opSumLine').innerHTML, status: document.getElementById('sec-status').textContent };
    // Your trips lives in this browser (the local backend keeps it in the tab, like its runs).
    store = a.b.runsInTab ? 'sessionStorage' : 'localStorage';
    const row = readTrips(globalThis[store]).find((t) => t.run_id === RUN);
    assert.ok(row && row.sum && row.sum.length >= 3, 'Your trips keeps the line');
    kept = globalThis[store].getItem(TRIPS_KEY);
  } finally { a.dom.restore(); }
  // Opened again in this browser (a new page): whole at once, the same when the store answers.
  let again;
  const b = start(`#/trip/${RUN}`, { before: () => globalThis[store].setItem(TRIPS_KEY, kept), loadRun: () => new Promise((r) => { again = r; }) });
  try {
    assert.equal(document.getElementById('op').dataset.state, 'searching', 'still opening');
    const first = { sum: document.getElementById('opSumLine').innerHTML, status: document.getElementById('sec-status').textContent };
    assert.equal(first.sum, drawn.sum, 'the summary line as it will be');
    assert.match(first.status, /Prices checked/);
    assert.match(first.status, /Opening your trip/, 'said to screen readers, out of sight');
    assert.ok(document.querySelector('#sec-status .sr'), 'the opening words are visually hidden');
    await until(() => typeof again === 'function', 'the store is asked');
    again({ ok: true, run });
    await until(() => document.getElementById('op').dataset.state === 'results', 'the steps');
    assert.equal(document.getElementById('opSumLine').innerHTML, first.sum, 'nothing added under it');
    assert.equal(document.getElementById('sec-status').textContent, first.status.replace('Opening your trip… ', ''), 'the same visible line');
  } finally { b.dom.restore(); }
});

test('A saved trip lands once the page\'s type is loaded (never drawn in the stand-in font and wrapped again); a font that never comes waits at most 1.2 s', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const run = { id: RUN, status: 'done', checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], text: LISBON_TEXT, brief, result };
  let release;
  const asked = [];
  const x = start(`#/trip/${RUN}`, {
    before: () => { document.fonts = { load: (spec) => { asked.push(spec); return new Promise((r) => { const was = release; release = () => { if (was) was(); r([]); }; }); } }; },
    loadRun: async () => ({ ok: true, run }),
  });
  try {
    assert.deepEqual(asked.map((s) => s.split(' ')[0]), ['300', '400', '500', '600'], 'every weight the page uses');
    await tick(30);
    assert.equal(document.getElementById('op').dataset.state, 'searching', 'the store answered; the trip waits for its type');
    release();
    await until(() => document.getElementById('op').dataset.state === 'results', 'the steps once the type is in');
  } finally { x.dom.restore(); }
  // A type that never loads (blocked, offline): the trip lands anyway, after the cap.
  const t0 = Date.now();
  const y = start(`#/trip/${RUN}`, { before: () => { document.fonts = { load: () => new Promise(() => {}) }; }, loadRun: async () => ({ ok: true, run }) });
  try {
    await until(() => document.getElementById('op').dataset.state === 'results', 'the steps after the cap', 4000);
    const waited = Date.now() - t0;
    assert.ok(waited >= 1000 && waited < 3000, `waited ${waited} ms`);
  } finally { y.dom.restore(); }
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
  assert.match(src, /const OP_FONT_WAIT_MS = 1200;/);
  assert.match(src, /Promise\.all\(\[load\.catch\(\(\) => \(\{ ok: false, reason: 'offline' \}\)\), chat, fonts\]\)/);
});

test('The audit opens saved trips by their link and again from Your trips, each held to the 0.02 layout-shift budget', () => {
  assert.match(shots, /CLS_BUDGET = 0\.02/);
  assert.match(shots, /--reopen/);
  assert.match(shots, /for \(const how of \['link', 'listed'\]\)/);
  assert.match(shots, /`reopen-\$\{trip\.name\}-\$\{how\}`/);
  assert.match(shots, /over the layout-shift budget/);
});
