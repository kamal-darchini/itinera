// COUNT-1 (Kamal on `next`: "Recommended shows 6 hotels, but shows 4 (including the one I starred)"), the page side,
// drawn in tests/fake-dom.js with the local backend (sample data, no call). The number on a hotel tab is the cards a
// traveler can see in it, or open with one visible "Show N more" there; in every tab, 1-city and resort trips alike:
//   - the AI's Recommended (4 open + 2 folded) showed "· 6" over 4 cards: a tab of no more than 6 shows them all;
//   - the chosen hotel leads every tab ("Your pick"), and the tab's count now holds it (Top rated · 2 drew 3 cards);
//   - past 6, a fold is kept and its row says "Show N more".
// And (Kamal: "add … 5 dots at the bottom of images") a card with more than one photo shows one dot per photo (≤ 5),
// always, the one on screen filled; a tap goes to that photo. (The server side of "some hotels still have only 1 image"
// is in tests/phase1/count-1.test.ts.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { onePageTestStart, hotelGroupsReachable, CARD_DETAILS_MAX } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
const tabs = () => [...document.querySelectorAll('#mixWrap [data-cats="mixh"] [role="tab"]')];
const tab = (key) => tabs().find((t) => t.dataset.cat === `mixh|${key}`);
const panel = () => document.getElementById('mixh_catp');
const seen = () => [...panel().querySelectorAll('.mgrid .hcard')].filter((c) => !c.closest('[hidden]') && !c.closest('.mgfolded'));
const countOf = (t) => Number((t.textContent.match(/· (\d+)/) || [])[1] || 0);
const showMore = () => [...panel().querySelectorAll('[data-catmore], .mgfold[aria-expanded="false"]')].filter((b) => /Show \d+ more/.test(b.textContent));
function tapCard(c) { const r = c.querySelector('.mradio'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }

/** A 4-open + 2-folded AI arrangement of Recommended: Kamal's shape. */
const kamalArr = (pool) => {
  const ids = [...new Set(pool.map((s) => s.id))];
  return { steps: { 'hotels-lisbon': { group_by: 'none', groups: [
    { title: 'Near Chiado', basis: 'any', ids: ids.slice(0, 4), fold: false, size: 'regular' },
    { title: 'Also good', basis: 'any', ids: ids.slice(4, 6), fold: true, size: 'regular' },
  ], featured: [], rest: 'fold', by: 'ai' } } };
};
/** RESORT-1's resort trip: the first 2 hotels are beachfront resorts in the Cascais area. */
function resortTrip(made) {
  const area = { value: 'ai', name: 'Cascais Bay', lat: 38.697, lng: -9.421, radius_km: 20, avoid_core_km: 0, said: 'resorts', source: 'claude', ai: true, spread: true };
  made.brief = { ...made.brief, prefs: { ...(made.brief.prefs || {}), area }, anchor: { value: 'Cascais Bay', mark: 'inferred', said: null }, toggles: { ...made.brief.toggles, stay_style: { on: true, kind: 'resort', strength: 'soft', mark: 'inferred', said: '', lean: true } } };
  const names = [...new Set(made.result.staysFor(made.result.plans[0].flight).map((s) => s.name))];
  const done = new Set();
  const mark = (s) => { if (!s || done.has(s)) return; done.add(s); s.stay_kinds = names.indexOf(s.name) < 2 ? ['resort', 'beachfront'] : []; s.near_area = { name: names.indexOf(s.name) === 0 ? 'Cascais' : '' }; };
  for (const f of made.result.flights) made.result.staysFor(f).forEach(mark);
  made.result.stays.forEach(mark);
  made.result.plans.forEach((p) => mark(p.stay));
}

/** The page on the hotel step; o: { arrange, resort, star (index on Recommended), tap: { tab, i } }. */
async function hotelStep(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  if (o.resort) resortTrip(made);
  if (o.arrange) made.result.arrange = o.arrange(made.result.staysFor(made.result.plans[0].flight));
  if (o.photos) {
    const first = made.result.staysFor(made.result.plans[0].flight)[0].name;
    const done = new Set();
    const give = (v) => { if (!v || done.has(v)) return; done.add(v); if (v.name === first) v.photo = { ...(v.photo || {}), sample: false, main: 'https://img.example/0.jpg', more: o.photos.map((u) => ({ url: u })) }; };
    for (const f of made.result.flights) made.result.staysFor(f).forEach(give);
    made.result.stays.forEach(give);
    made.result.plans.forEach((p) => give(p.stay));
  }
  onePageTestStart({ data: DATA, backend: localBackend(DATA, { multiCity: true }), onePage: true }, `#/trip/${RUN}`, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  await tick(10);
  document.getElementById('mixReview').click();
  await tick(10);
  let starred = null;
  if (o.star !== undefined) { tab('rec').click(); const b = seen()[o.star].querySelector('[data-star]'); starred = b.dataset.star; b.click(); await tick(10); }
  let tapped = null;
  if (o.tap) { tab(o.tap.tab).click(); const c = seen()[o.tap.i]; tapped = c.dataset.ref; tapCard(c); await tick(10); }
  return { dom, starred, tapped };
}

/** Every tab: count = cards on screen, or reachable with visible "Show N more" controls (each opened in turn). */
function everyTabHolds(what) {
  const keys = tabs().map((t) => t.dataset.cat.split('|')[1]);
  assert.ok(keys.length >= 3, `${what}: the tabs`);
  for (const key of keys) {
    tab(key).click();
    const n = countOf(tab(key));
    const label = `${what} / ${tab(key).textContent.trim()}`;
    if (seen().length < n) assert.ok(showMore().length, `${label}: ${seen().length} cards and no "Show N more"`);
    for (let i = 0; i < 20 && showMore().length; i++) showMore()[0].click();
    const ids = seen().map((c) => c.dataset.ref);
    assert.equal(new Set(ids).size, ids.length, `${label}: no card twice`);
    assert.equal(ids.length, n, `${label}: the count is the cards it holds`);
  }
}

test('COUNT-1: Kamal\'s shape (AI Recommended 4 open + 2 folded, one starred, a chosen hotel): "Recommended · 6" shows 6 cards', async () => {
  const x = await hotelStep({ arrange: kamalArr, star: 0, tap: { tab: 'rec', i: 2 } });
  try {
    tab('rec').click();
    assert.equal(countOf(tab('rec')), 6);
    const refs = seen().map((c) => c.dataset.ref);
    assert.equal(refs.length, 6, 'every hotel the tab counts is a card on screen');
    assert.equal(panel().querySelectorAll('.mgfolded').length, 0, 'nothing folded under 6');
    assert.ok(refs.includes(x.tapped), 'the chosen hotel is among them');
    assert.ok(seen().some((c) => c.querySelector(`[data-star="${x.starred}"]`)), 'the starred one is among them');
  } finally { x.dom.restore(); }
});

test('COUNT-1: the chosen hotel leads a tab it isn\'t in, and that tab\'s count holds it', async () => {
  const x = await hotelStep({ star: 0, tap: { tab: 'closest', i: 5 } });
  try {
    const other = tabs().map((t) => t.dataset.cat.split('|')[1]).find((k) => k !== 'closest' && k !== 'rec' && (tab(k).click(), seen()[0] && seen()[0].dataset.ref === x.tapped && /Your pick/.test(seen()[0].textContent)));
    assert.ok(other, 'a tab where the pick leads as "Your pick"');
    assert.equal(countOf(tab(other)), seen().length);
  } finally { x.dom.restore(); }
});

for (const [what, o] of [
  ['1 city', {}],
  ['1 city, starred + chosen outside the tabs', { star: 0, tap: { tab: 'closest', i: 5 } }],
  ['1 city, AI Recommended', { arrange: kamalArr, star: 1, tap: { tab: 'rec', i: 3 } }],
  ['resort trip', { resort: true }],
  ['resort trip, AI Recommended, chosen', { resort: true, arrange: kamalArr, tap: { tab: 'rec', i: 1 } }],
]) {
  test(`COUNT-1 guard: every hotel tab's count is the cards it holds (${what})`, async () => {
    const x = await hotelStep(o);
    try { everyTabHolds(what); } finally { x.dom.restore(); }
  });
}

test('COUNT-1: the AI\'s folds open when the tab holds 6 or fewer; past 6 a fold stays (its row says "Show N more"); the traveler\'s own fold stays', () => {
  const card = (i) => ({ id: `h${i}`, offer: { id: `h${i}` }, labels: [] });
  const groups = (open, folded) => [{ key: 'g0', cards: open.map(card), fold: false }, { key: 'g1', cards: folded.map(card), fold: true }];
  const six = hotelGroupsReachable({ source: 'ai', groups: groups([1, 2, 3, 4], [5, 6]) });
  assert.deepEqual(six.groups.map((g) => [g.count, g.fold]), [[4, false], [2, false]]);
  const nine = hotelGroupsReachable({ source: 'ai', groups: groups([1, 2, 3, 4], [5, 6, 7, 8, 9]) });
  assert.deepEqual(nine.groups.map((g) => [g.count, g.fold]), [[4, false], [5, true]]);
  const mine = hotelGroupsReachable({ source: 'chat', groups: groups([1, 2, 3, 4], [5, 6]) });
  assert.equal(mine.groups[1].fold, true);
});

test('COUNT-1 dots: a card with several photos shows one dot per photo (≤ 5), the one on screen filled; a tap goes to it; one photo, no dots', async () => {
  const x = await hotelStep({ photos: Array.from({ length: 7 }, (_, i) => `https://img.example/m${i}.jpg`) });
  try {
    tab('rec').click();
    const cards = seen();
    const many = cards.find((c) => c.querySelector('.hcdots'));
    assert.ok(many, 'the card with photos has dots');
    const dots = [...many.querySelectorAll('.hcdot')];
    assert.equal(dots.length, 5, 'at most 5');
    assert.deepEqual(dots.map((d) => d.getAttribute('aria-label')), [1, 2, 3, 4, 5].map((i) => `Photo ${i} of 5`), 'a screen reader hears "Photo 2 of 5"');
    assert.equal(dots[0].getAttribute('aria-current'), 'true');
    assert.ok(dots.every((d) => d.tagName === 'BUTTON' && !d.closest('label')), 'buttons outside the card\'s label: a tap never chooses the hotel');
    assert.match(many.querySelector('.hctrk img').getAttribute('alt'), /photo 1 of 5$/);
    const trk = many.querySelector('[data-hctrk]');
    let went = null;
    trk.scrollTo = (o) => { went = o; };
    dots[2].click();
    assert.equal(dots[2].getAttribute('aria-current'), 'true', 'the dot tapped is filled');
    assert.equal(dots[0].getAttribute('aria-current'), null);
    assert.ok(went && 'left' in went, 'the strip goes to that photo');
    for (const c of cards.filter((c) => c !== many)) assert.equal(c.querySelector('.hcdots'), null, 'one photo: no dots');
  } finally { x.dom.restore(); }
  const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.hcdots\{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;[^}]*background:linear-gradient\(to top,var\(--chip-shade\),transparent\)/, 'bottom centre on a soft dark scrim');
  assert.doesNotMatch(css, /:hover[^{]*\.hcdot|\.hcdots\{[^}]*(display:none|clip-path)/, 'always shown, not only on hover');
  assert.match(css, /\.hcdot\[aria-current="true"\]::before\{background:var\(--chip\)/);
});

test('COUNT-1: cards ask for their photos up to 40 hotels a search (was 24)', () => {
  assert.equal(CARD_DETAILS_MAX, 40);
});
