// Backlog "Next" (#82): the trip bar in the Plan hero: home → flight → each stay (sized by its
// nights) → the hop → flight home, a date under each point, from the chosen flights and stays only.
// The page code is loaded and drawn (Home and both Plan pages) in tests/fake-dom.js, so a lookup
// of a missing element fails here as it would in a browser. Fixtures only: no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tripBar, TB_FLY_WEIGHT } from '../src/curation/trip-bar.js';
import { swapPart } from '../src/curation/pick.js';
import { routeTestHtml } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { scanCss } from '../scripts/css-scale.mjs';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };

function twoCity(between = 'flight') {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', between, places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

test('trip bar, 1 city: flight out, the stay sized by its nights, flight home; a date under every point', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const bar = tripBar(plan, { brief, places, airports });
  assert.deepEqual(bar.segs.map((x) => x.kind), ['fly', 'stay', 'fly']);
  assert.deepEqual(bar.segs.map((x) => x.target), ['flight', 'stay', 'flight']);
  const [out, stay, back] = bar.segs;
  assert.equal(out.start.place, 'Seattle');
  assert.equal(out.start.date, plan.flight.directions[0].dep.slice(0, 10));
  assert.equal(stay.title, 'Lisbon');
  assert.equal(stay.weight, plan.stay.nights);
  assert.equal(stay.sub, `${plan.stay.nights} nights · ${plan.stay.name}`);
  assert.equal(stay.start.date, plan.stay.check_in_date);
  assert.equal(back.start.date, plan.flight.directions[1].dep.slice(0, 10));
  assert.equal(out.weight, TB_FLY_WEIGHT);
  assert.match(out.title, /^\d+ h \d\d m$/);
  assert.equal(bar.end.place, 'Seattle');
  assert.equal(bar.end.date, plan.flight.directions[1].arr.slice(0, 10));
  for (const p of [...bar.segs.map((x) => x.start), bar.end]) assert.match(p.day, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}$/);
  assert.match(bar.label, /^Your trip at a glance: \w{3} \w{3} \d+ to \w{3} \w{3} \d+, \d+ nights$/);
  assert.doesNotMatch(JSON.stringify(bar), /undefined|NaN|null/);
});

test('trip bar, 1 city: a swapped stay or flight changes the bar (it reads only the chosen parts)', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  const ctx = { brief, places, airports };
  const otherStay = result.stays.find((s) => s.id !== plan.stay.id);
  const swapped = swapPart(plan, 'stay', otherStay, brief, plan.total, result.staysFor);
  assert.match(tripBar(swapped, ctx).segs[1].sub, new RegExp(`· ${otherStay.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
  const otherFlight = result.flights.find((f) => f.directions[0].journey_min !== plan.flight.directions[0].journey_min);
  if (otherFlight) {
    const sf = swapPart(plan, 'flight', otherFlight, brief, plan.total, result.staysFor);
    assert.notEqual(tripBar(sf, ctx).segs[0].title, tripBar(plan, ctx).segs[0].title);
  }
});

test('trip bar, 2 cities: flight, Lisbon, the hop, Porto, flight home; city 2 a lighter tone', () => {
  const { brief, result } = twoCity();
  const plan = result.plans[0];
  const bar = tripBar(plan, { brief, places, airports });
  assert.deepEqual(bar.segs.map((x) => x.kind), ['fly', 'stay', 'fly', 'stay', 'fly']);
  assert.deepEqual(bar.segs.map((x) => x.target), ['leg:out', 'stay:0', 'leg:between', 'stay:1', 'leg:home']);
  assert.deepEqual(bar.segs.filter((x) => x.kind === 'stay').map((x) => [x.title, x.weight, x.tone]), [['Lisbon', plan.stays[0].nights, 0], ['Porto', plan.stays[1].nights, 1]]);
  assert.equal(bar.segs[0].start.place, 'Seattle');
  assert.equal(bar.end.place, 'Seattle');
  assert.doesNotMatch(JSON.stringify(bar), /undefined|NaN|null/);
});

test('trip bar, 2 cities by train or bus: the hop is a quiet part with no target, dated on the change day', () => {
  const { brief, result } = twoCity('ground');
  const plan = result.plans[0];
  const bar = tripBar(plan, { brief, places, airports });
  const hop = bar.segs[2];
  assert.equal(hop.kind, 'ground');
  assert.equal(hop.target, '');
  assert.equal(hop.title, 'Train or bus');
  assert.equal(hop.start.date, plan.stays[0].check_out_date);
});

// ---- The page itself, drawn through route() ------------------------------------------------

function draw(hash, state) {
  const dom = installFakeDom();
  try {
    const html = routeTestHtml({ data: DATA, backend: localBackend(DATA) }, hash, state);
    return { html, dom };
  } catch (e) { dom.restore(); throw e; }
}

test('page: Home draws without errors (every element it looks up exists)', () => {
  const { html, dom } = draw('#/', {});
  try {
    assert.match(html, /<textarea id="t1"/);
    assert.doesNotMatch(html, /undefined|\[object/);
  } finally { dom.restore(); }
});

test('page: the 1-city Plan page draws the trip bar under the title; its parts scroll to Flight and Stay', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const { html, dom } = draw('#/trip/11111111-2222-4333-8444-555555555555/plan/cheapest', { brief, result, runId: '11111111-2222-4333-8444-555555555555', now: NOW, text: LISBON_TEXT, sample: true });
  try {
    const at = html.indexOf('<div class="tbar"');
    assert.ok(at > html.indexOf('<h3') && at < html.indexOf('<dl class="tripstrip"'), 'under the title, above the strip');
    assert.match(html, /<div class="tbar" role="group" aria-label="Your trip at a glance: [^"]+"><ol class="tbol">/);
    const segs = html.slice(at).match(/<li class="tbseg tb-(fly|stay)[^"]*" style="--w:[\d.]+">/g);
    assert.equal(segs.length, 3);
    assert.match(html, /data-tbgo="pFlight"><span class="sr">Flight to Lisbon: leaves \w{3} \w{3} \d+, arrives/);
    assert.match(html, /data-tbgo="pStay"><span class="sr">\d+ nights in Lisbon at /);
    assert.match(html, /<li class="tbseg tbend">/);
    assert.match(html, /<div class="sect" id="pFlight">/);
    assert.match(html, /<div class="sect" id="pStay">/);
    // A tap moves focus to the section's heading.
    const doc = globalThis.document;
    doc.querySelector('[data-tbgo="pStay"]').click();
    assert.equal(doc.activeElement.textContent, 'Stay');
    assert.equal(doc.activeElement.getAttribute('tabindex'), '-1');
    // Choosing another stay redraws the bar with it.
    const choose = doc.querySelector('[data-choose^="stay:"]');
    assert.ok(choose, "the page offers another stay");
    {
      const name = result.stays.find((s) => s.id === choose.dataset.choose.split(':')[1]).name;
      choose.click();
      assert.ok(doc.querySelector('.tb-stay .tbs').textContent.endsWith(name), 'the bar shows the swapped stay');
    }
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  } finally { dom.restore(); }
});

test('page: the 2-city Plan page draws five parts, each flight and stay a button to its card', () => {
  const { brief, result } = twoCity();
  const { html, dom } = draw('#/trip/11111111-2222-4333-8444-666666666666/plan/cheapest', { brief, result, runId: '11111111-2222-4333-8444-666666666666', now: NOW, text: 'Lisbon then Porto', sample: true });
  try {
    const ids = [...html.matchAll(/data-tbgo="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids, ['pLeg-out', 'pStay-0', 'pLeg-between', 'pStay-1', 'pLeg-home']);
    for (const id of ids) assert.ok(globalThis.document.getElementById(id), `#${id} is on the page`);
    assert.match(html, /class="tbseg tb-stay tbtone1"/);
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  } finally { dom.restore(); }
});

test('trip bar CSS: on the scale, tokens only for colour, phones stack it, a 44 px row', () => {
  assert.deepEqual(scanCss(css).offenders.filter((x) => /\.tb/.test(x.selector || '')), []);
  const block = css.slice(css.indexOf('/* Backlog "Next" (#82) · The trip bar'), css.indexOf('/* P4-6 ·'));
  assert.ok(block.length > 0);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,6}\b|rgba?\(/, 'colours come from the tokens, so dark mode follows');
  assert.match(block, /@media \(max-width:640px\)\{[\s\S]*\.tbol\{flex-direction:column/);
  assert.match(block, /min-height:3\.25rem/);
  assert.match(block, /button\.tbb:hover\{background:var\(--tint\)\}/);
});
