// PLAN-1: Your plan never goes blank. Kamal on rev 00243 (Lisbon from Seattle, Feb 20 – 27, 2 adults): "The Plan page is
// blank now, nothing is shown." Cause: the picks (Recommended flight + Recommended hotel) were no plan's pair, so the plan
// shown was More comfort with its flight swapped (swapPart keeps the key, not the named plan's facts); the trip strip's
// why line read plan.comfort.stars, threw, and the whole page went with it, with nothing in the server log.
// Here: a real-size stubbed search (MEM-1's LiteAPI + Ignav stub, the AI layout stubbed to keep More comfort), drawn in
// tests/fake-dom.js; a part forced to throw (1 and 2 cities); the client-error endpoint. No network, no model call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { cleanClientError, clientErrorLimiter, clientErrorLine } from '../../lib/client-error.ts';
import { POST as clientErrorPOST } from '../../app/api/client-error/route.ts';
import { whyText } from '../../src/curation/present.js';
import { onePageTestStart, PLAN_PART_NOTE } from '../../src/ui/app.js';
import { askReset } from '../../src/ui/chat.js';
import { localBackend } from '../../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../../src/search/sample-adapter.js';
import { installFakeDom } from '../fake-dom.js';
import { config, places, airports, offers } from '../helpers.js';
import { data, NOW, TODAY, liveSettings, budgetFor, lisbonBrief } from './helpers.ts';
import { heavyFetch } from './stubs/heavy-search.ts';

const RUN = '11111111-2222-4333-8444-555555555555';
const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><footer class="foot opfoot"></footer><div id="announce"></div>';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
// The AI layout as it came on the live run: the two alternatives are Best located and More comfort.
const LAYOUT = {
  plans_page: ['lead', 'compare_table', 'notes', 'how_we_picked'], compare_rows: ['stay', 'class', 'reviews', 'total', 'flight', 'prices'],
  plan_page: ['why', 'stays', 'journey', 'flight_timeline', 'breakdown', 'book'], emphasis: ['walk'], alternatives: ['best_located', 'more_comfort'],
  why_lines: [{ plan: 'cheapest', line: 'The lowest total', caveat: '' }], area_notes: [], closest_note: '',
};
if (!(globalThis as any).CSS) (globalThis as any).CSS = { escape: (s: any) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout; // the fake DOM unrefs the page's timers
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));

/** A Lisbon search at real shape (stubbed LiteAPI rates hotel by hotel, Ignav itineraries), with its AI layout. */
async function liveLikeLisbon() {
  const settings = liveSettings({ ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}', ITINERA_RESULT_CACHE_MIN: '0', ITINERA_AI_LAYOUT: 'true' });
  const brief = await lisbonBrief();
  const { budget, store } = budgetFor(settings);
  const f = heavyFetch({ perHotel: 3, hotels: 30 });
  const fn = async (u: string, init: any) => (u === ANTHROPIC && String(init?.body || '').includes('compare_rows')
    ? { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(LAYOUT) }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'end_turn' }), text: async () => '' }
    : f.fn(u, init));
  let result: any = null;
  await runSearch(brief, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' }), fetch: fn as any, data, now: () => NOW, newId: () => RUN }, (e: any) => {
    if (e.type === 'layout' || (e.type === 'result' && !result)) result = e.result;
  });
  result = JSON.parse(JSON.stringify(result));
  if (result.stays_by_window) result.staysFor = (fl: any) => result.stays_by_window[fl.stay_window.key] || [];
  return { brief, result };
}

function open(brief: any, result: any, o: { text?: string } = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  (globalThis as any).localStorage.setItem('itinera.theme', 'classic');
  const be: any = localBackend(DATA, {});
  const reports: any[] = [];
  be.clientError = async (r: any) => { reports.push(r); };
  const { S } = onePageTestStart({ data: DATA, backend: be, onePage: true }, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: o.text || 'Lisbon from Seattle, Oct 4 – 11, 2 adults', sample: false, checkedAt: new Date(NOW).toISOString() });
  return { dom, S, reports };
}
const $ = (s: string) => document.querySelector(s) as any;
const secs = () => [...document.querySelectorAll('#opSecs > section')].map((el: any) => el.dataset.sec);
const notes = () => document.querySelectorAll('.planerr').length;

test('PLAN-1 · the live case: Recommended flight + hotel are More comfort with its flight swapped; Your plan draws whole (was blank)', async () => {
  const { brief, result } = await liveLikeLisbon();
  assert.deepEqual(result.plans.map((p: any) => p.key), ['cheapest', 'best_located', 'more_comfort'], 'the layout kept More comfort');
  const x = open(brief, result);
  try {
    await tick(20);
    $('.opprog [data-opstep="plan"]').click(); // the steps bar: Your plan with the picks made for them
    assert.equal(document.getElementById('op')!.dataset.state, 'plan');
    const shown = Object.values(x.S.swaps || {}) as any[];
    assert.ok(shown.some((p) => p.key === 'more_comfort' && p.swapped && !p.comfort), 'the case: a swapped More comfort, no comfort facts');
    assert.ok(secs().includes('flight') && secs().includes('stay') && secs().includes('costs') && secs().includes('journey'), `every part drawn: ${secs().join(', ')}`);
    assert.match(document.getElementById('opSecs')!.textContent!, /Price breakdown/);
    assert.ok($('#bookBtn'), 'Book is there');
    assert.equal(notes(), 0, 'nothing broke');
    assert.equal(x.reports.length, 0, 'nothing to report');
  } finally { x.dom.restore(); }
});

test('PLAN-1 · whyText of a swapped plan is "your own pairing", never the named plan\'s missing facts', () => {
  const plans = [
    { key: 'more_comfort', label: 'More comfort', delta: 120, swapped: 'flight' },
    { key: 'fastest', label: 'Fastest', delta: -40, swapped: 'stay' },
    { key: 'best_located', label: 'Best located', delta: 0, swapped: 'stay' },
  ];
  assert.deepEqual(plans.map((p) => whyText(p, { anchor: { value: 'Chiado' } }, [])), ['+$120: your own pairing', '−$40: your own pairing', 'Your own pairing']);
});

test('PLAN-1 · a part that throws shows one short note, the rest still draws, and the error is reported with no personal data', async () => {
  const { brief, result } = await liveLikeLisbon();
  // Break the cheapest plan's stay (its room missing): the stay table throws.
  const cheapest = result.plans[0];
  delete cheapest.stay.room;
  const x = open(brief, result);
  try {
    location.hash = `#/trip/${RUN}/plan/cheapest`;
    for (const fn of (window as any).listeners.hashchange || []) fn();
    await tick(5);
    assert.equal(document.getElementById('op')!.dataset.state, 'plan');
    assert.ok(notes() >= 1, 'a note where the stay was');
    assert.equal($('.planerr').textContent, PLAN_PART_NOTE);
    assert.ok(secs().includes('flight') && secs().includes('costs'), `the rest drawn: ${secs().join(', ')}`);
    assert.ok($('#bookBtn'), 'Book is there');
    assert.ok(x.reports.length >= 1, 'reported');
    const r = x.reports[0];
    assert.match(r.where, /^plan:(stay|book)/, 'the part that read the broken stay');
    assert.match(r.message, /room|undefined/);
    assert.doesNotMatch(JSON.stringify(x.reports), /Lisbon|Seattle|\$\d|adults|11111111/, 'no trip, no price, no run id');
  } finally { x.dom.restore(); }
});

test('PLAN-1 · 2 cities: a broken stay leaves a note; the flights, the other parts and Book still draw', async () => {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result: any = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city: any, w: any) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  const x = open(b, result, { text: 'From Seattle, 4 nights in Lisbon then 3 in Porto' });
  try {
    location.hash = `#/trip/${RUN}/plan/${result.plans[0].key}`;
    for (const fn of (window as any).listeners.hashchange || []) fn();
    await tick(5);
    assert.equal(notes(), 0, 'whole when nothing is broken');
    assert.ok(secs().includes('flight') && secs().some((s) => /^stay-/.test(s)), `drawn: ${secs().join(', ')}`);
    for (const s of result.plans[0].stays) delete s.room;
    location.hash = `#/trip/${RUN}`;
    for (const fn of (window as any).listeners.hashchange || []) fn();
    location.hash = `#/trip/${RUN}/plan/${result.plans[0].key}`;
    for (const fn of (window as any).listeners.hashchange || []) fn();
    await tick(5);
    assert.equal(document.getElementById('op')!.dataset.state, 'plan');
    assert.ok(notes() >= 1, 'a note');
    assert.ok(secs().includes('flight'), `the flights still drawn: ${secs().join(', ')}`);
    assert.ok($('#bookBtn'), 'Book is there');
    assert.ok(x.reports.some((r) => /^plan:multi:/.test(r.where)));
  } finally { x.dom.restore(); }
});

test('PLAN-1 · POST /api/client-error: one cleaned line in the log (no emails, long numbers or URLs), bad reports refused, capped', async () => {
  const c = cleanClientError({ where: 'plan:strip', message: "Cannot read properties of undefined (reading 'stars') kamal@example.com 4111111111111111", stack: 'TypeError: x\n    at whyText (https://next---itinera.run.app/_next/static/chunks/app.js:12:3)\n    at comparisonTable (https://h/x/present.js:9:1)', trip: 'Lisbon' });
  assert.deepEqual(c, { where: 'plan:strip', message: "Cannot read properties of undefined (reading 'stars') <email> <n>", at: 'whyText (app.js:12:3) < comparisonTable (present.js:9:1)' });
  assert.match(clientErrorLine(c!), /^\[client-error\] where=plan:strip message="Cannot read/);
  assert.equal(cleanClientError({ where: 'plan:page', message: 'x', stack: 'whyText@https://h/_next/app.js:12:3\nrenderPlan@https://h/_next/app.js:9:1' })!.at, 'whyText@app.js:12:3 < renderPlan@app.js:9:1', 'Safari frames kept');
  assert.equal(cleanClientError({ where: 'Plan page!', message: 'x' }), null);
  assert.equal(cleanClientError(null), null);
  let t = 0;
  const allow = clientErrorLimiter(2, () => t);
  assert.deepEqual([allow(), allow(), allow()], [true, true, false]);
  t = 60_000;
  assert.equal(allow(), true, 'a new minute');
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (s: string) => { logged.push(s); };
  try {
    const ok = await clientErrorPOST(new Request('http://x/api/client-error', { method: 'POST', body: JSON.stringify({ where: 'plan:page', message: 'boom', stack: '' }) }));
    assert.equal(ok.status, 200);
    const bad = await clientErrorPOST(new Request('http://x/api/client-error', { method: 'POST', body: '{"where":"<script>"}' }));
    assert.equal(bad.status, 400);
    const big = await clientErrorPOST(new Request('http://x/api/client-error', { method: 'POST', body: 'x'.repeat(5000) }));
    assert.equal(big.status, 413);
  } finally { console.warn = warn; }
  assert.deepEqual(logged, ['[client-error] where=plan:page message="boom"']);
});
