// STAR-1 (Kamal: "add a feature to star a hotel in a city and later searches show a category for starred hotels in
// that city"), on the page, drawn in tests/fake-dom.js with the local backend (sample data, this browser's stars):
//   a Star on each hotel card and in its details (a button with a stable ref, so the chat's act reaches it); a tap stars
//   and the same tap unstars (free, instant, kept); the chat's "star this hotel" is act on it and its "undo" takes it back;
//   Your trips lists them with Unstar;
//   a later search of that city opens its hotel step on "Your starred hotels" (before Recommended), priced for these
//   dates; one that didn't come back says "Not available for these dates." (no extra call); 2 cities: each city's own;
//   the AI's arrangement of Recommended never folds or hides the category; every card the standard card (#99).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/curation/multi.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { askSystemPrompt } from '../lib/ask/schema.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW, TODAY } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const kept = () => JSON.parse(localStorage.getItem('itinera-stars') || '[]');
const star = (city, id) => document.querySelector(`#app [data-star="${city}|${id}"]`);
const chips = (name = 'mixh') => [...document.querySelectorAll(`#mixWrap [data-cats="${name}"] [role="tab"]`)].map((t) => ({ key: t.dataset.cat.split('|')[1], label: t.textContent.replace(/\s+/g, ' ').trim(), on: t.getAttribute('aria-selected') === 'true' }));
const panelCards = (name = 'mixh') => [...document.querySelectorAll(`#${name}_catp .mcard`)];
const cardNames = (name = 'mixh') => panelCards(name).map((c) => (c.querySelector('.mname, h3, h4, .strong') || c).textContent.trim());
const nowStep = () => { const li = document.querySelector('.opprog .oppi.now .oppn'); return li ? li.textContent : ''; };
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').trim());
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const refOf = (body, re) => { const c = (body.page.controls || []).find((x) => re.test(x.label)); assert.ok(c, `a control like ${re} in ${JSON.stringify((body.page.controls || []).map((x) => x.label).slice(0, 60))}`); return c.ref; };
const act = (what, steps) => ({ type: 'act', what, steps: steps.map((s) => ({ op: 'click', value: '', label: what, ...s })) });

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}
/** The page on a trip's results, with the stars this browser kept before (a later search) and a scripted chat. */
function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  if (o.stars) localStorage.setItem('itinera-stars', JSON.stringify(o.stars));
  const b = localBackend(DATA, { multiCity: true });
  const searches = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, p) => { searches.push(brief); return search(brief, opts, p); };
  const saves = [];
  const save = b.saveStar.bind(b);
  b.saveStar = (change) => { saves.push(change); return save(change); };
  const asks = [];
  if (o.script) b.ask = async (body) => { asks.push(body); const s = o.script(body, asks.length - 1); return { ok: true, body: { parts: [{ text: s.text, source: 'trip' }], cites: [], actions: s.actions || [], proposal: null, tools: [], heard: 'change' } }; };
  const made = o.made || (o.two ? twoCity() : runSample(LISBON_TEXT, LISBON_DATES));
  if (o.arrange) made.result.arrange = o.arrange(made.result);
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, o.hash || `#/trip/${RUN}`, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  return { dom, S, OP, b, searches, saves, asks, made };
}
/** To the first city's hotel step (the steps bar's Continue). */
function toHotels() {
  const bar = document.getElementById('mixReview');
  assert.match(bar.textContent, /Continue to the .* hotel/);
  bar.click();
  assert.match(nowStep(), /hotel$/);
}
const LIS = (id, name, extra = {}) => ({ city: 'lisbon', hotel_id: id, name, at: 1, ...extra });

test('STAR-1: a Star on every hotel card and in its details; a tap stars it (kept, said, the same on every copy) and the same tap unstars it; no search', async () => {
  const x = start();
  try {
    await tick();
    toHotels();
    const cards = panelCards();
    assert.ok(cards.length >= 2, 'the hotel cards');
    // UX-3 (M16): on the one page the Star is a small icon in the card's corner; (M15) its tooltip says what it does.
    assert.ok(cards.every((c) => c.querySelector('.hstarc[data-star^="lisbon|"]')), 'every card has its Star');
    assert.ok(cards.every((c) => !c.querySelector('.hlinks [data-star]')), 'not in the links row too');
    assert.match(cards[0].querySelector('[data-star]').getAttribute('title'), /^Star it to see it first when you search Lisbon again\.$/);
    const b = star('lisbon', 'lis-casa-graca') || cards[0].querySelector('[data-star]');
    const id = b.dataset.star.split('|')[1];
    assert.equal(b.getAttribute('aria-pressed'), 'false');
    assert.match(b.getAttribute('aria-label'), /^Star: /);
    assert.equal(b.tagName, 'BUTTON', 'a button: keyboard reachable (Tab, Enter or Space)');
    b.click();
    const on = star('lisbon', id);
    assert.equal(on.getAttribute('aria-pressed'), 'true', 'starred at once');
    assert.match(on.textContent, /Starred/);
    assert.match(on.getAttribute('title'), /^Starred: it comes first when you search Lisbon again/);
    assert.match(document.getElementById('askLog').textContent, /Starred\. Next time you search Lisbon, it comes first; your starred hotels are in Your trips\./, 'the first star says once what it does');
    await until(() => /starred\./.test(document.getElementById('announce').textContent), 'said to a screen reader');
    await until(() => kept().length === 1, 'kept in this browser');
    assert.deepEqual([kept()[0].city, kept()[0].hotel_id], ['lisbon', id]);
    assert.ok(kept()[0].name, 'kept with its name (Your trips can list it)');
    assert.equal(chips()[0].label.startsWith('Your starred hotels'), true, 'the category comes for this city');
    assert.equal(chips().find((c) => c.on).key, 'rec', 'a star given on this step never moves the traveler off the grid');
    // In its details: the same star, pressed.
    const det = panelCards().find((c) => c.querySelector(`[data-star="lisbon|${id}"]`)).querySelector('[data-photo]');
    det.click();
    await until(() => document.querySelector('#photoDlg [data-star]'), 'the details dialog');
    const inDlg = document.querySelector(`#photoDlg [data-star="lisbon|${id}"]`);
    assert.equal(inDlg.getAttribute('aria-pressed'), 'true');
    inDlg.click();
    await until(() => kept().length === 0, 'unstarred, kept');
    assert.equal(document.querySelector(`#photoDlg [data-star="lisbon|${id}"]`).getAttribute('aria-pressed'), 'false');
    assert.ok(!chips().some((c) => c.key === 'starred'), 'no starred hotels: no category');
    assert.deepEqual(x.saves.map((s) => Object.keys(s)[0]), ['star', 'unstar']);
    assert.equal(x.searches.length, 0, 'a star is free: no search');
  } finally { x.dom.restore(); }
});

test('STAR-1: by chat: "star this hotel" is act on its Star (a stable ref); "undo" takes it back; "unstar it" the same button again', async () => {
  const x = start({ script: (body) => {
    if (/^star/.test(body.message)) return { text: 'Starred Casa Graça.', actions: [act('Star: Casa Graça', [{ ref: refOf(body, /^Star: Casa Graça/) }])] };
    if (/^undo/.test(body.message)) return { text: 'Put back.', actions: [{ type: 'undo', what: 'Undid' }] };
    if (/^save/.test(body.message)) return { text: 'Saved.', actions: [act('Star: Casa Graça', [{ ref: refOf(body, /^Star: Casa Graça/) }])] };
    if (/^unstar/.test(body.message)) return { text: 'Unstarred.', actions: [act('Starred: Casa Graça', [{ ref: refOf(body, /^Starred: Casa Graça/) }])] };
    return { text: 'Noted.' };
  } });
  try {
    await tick();
    toHotels();
    send('star this hotel');
    await until(() => kept().some((s) => s.hotel_id === 'lis-casa-graca'), 'starred by the chat');
    const ref1 = x.asks[0].page.controls.find((c) => /^Star: Casa Graça/.test(c.label)).ref;
    send('undo');
    await until(() => !kept().length, 'the undo took it back');
    assert.equal(star('lisbon', 'lis-casa-graca').getAttribute('aria-pressed'), 'false');
    send('save Casa Graça in Lisbon');
    await until(() => kept().length === 1, 'starred again');
    const ref2 = x.asks[2].page.controls.find((c) => /^Star: Casa Graça/.test(c.label)).ref;
    assert.equal(ref1, ref2, 'the same hotel\'s Star has the same ref each time (its data-star names it)');
    send('unstar it');
    await until(() => !kept().length, 'unstarred by the chat');
    assert.equal(x.searches.length, 0);
    assert.ok(x.asks.every((a) => a.page && a.page.controls), 'the controls go with every message');
  } finally { x.dom.restore(); }
});

test('STAR-1: a later search of that city opens its hotel step on "Your starred hotels", before Recommended, priced for these dates; one not in the results says so (no extra call)', async () => {
  const x = start({ stars: [LIS('lis-pensao-rossio', 'Pensão Rossio', { stars: 2 }), LIS('lp-gone-123', 'Be Poet Baixa Hotel', { stars: 4 }), { city: 'paris', hotel_id: 'par-1', name: 'Hôtel du Marais', at: 1 }] });
  try {
    await tick();
    toHotels();
    const c = chips();
    assert.deepEqual(c.slice(0, 2).map((t) => t.key), ['starred', 'rec'], 'first, then Recommended');
    assert.equal(c[0].label, 'Your starred hotels · 1', 'the count is the ones priced here');
    assert.equal(c[0].on, true, 'shown first');
    assert.deepEqual(cardNames().map((n) => /Pensão Rossio/.test(n)), [true], 'the starred hotel that came back, as a card');
    const card = panelCards()[0];
    assert.match(card.textContent, /\$\s?[\d,]+/, 'priced for these dates (the search\'s own figure)');
    assert.equal(card.querySelector('[data-star]').getAttribute('aria-pressed'), 'true');
    const out = document.querySelector('#mixh_catp .mstarout');
    assert.ok(out, 'the starred hotel that didn\'t come back is listed');
    assert.match(out.textContent, /Be Poet Baixa Hotel · Not available for these dates\./);
    assert.ok(!/\$/.test(out.textContent), 'never a price it doesn\'t have');
    assert.ok(!/Marais/.test(document.getElementById('mixWrap').textContent), 'another city\'s star stays with that city');
    assert.equal(x.searches.length, 0, 'no extra call for it');
    // The traveler moves to Recommended; a redraw keeps their choice.
    document.querySelector('#mixWrap [data-cat="mixh|rec"]').click();
    assert.equal(chips().find((t) => t.on).key, 'rec');
    star('lisbon', 'lis-pensao-rossio').click(); // unstar from a Recommended card
    assert.equal(chips().find((t) => t.on).key, 'rec', 'still where they were');
    assert.deepEqual(chips()[0], { key: 'starred', label: 'Your starred hotels · 0', on: false }, 'the other star keeps the category');
  } finally { x.dom.restore(); }
});

test('STAR-1: none of the starred came back: the category says so plainly, with each one "Not available for these dates."', async () => {
  const x = start({ stars: [LIS('lp-gone-123', 'Be Poet Baixa Hotel')] });
  try {
    await tick();
    toHotels();
    assert.deepEqual(chips()[0], { key: 'starred', label: 'Your starred hotels · 0', on: true });
    assert.match(document.getElementById('mixh_catp').textContent, /None of your starred hotels in Lisbon came back for these dates\./);
    assert.equal(panelCards().length, 0, 'no card without a price');
    const un = document.querySelector('#mixh_catp .mstarout [data-star="lisbon|lp-gone-123"]');
    assert.ok(un, 'Unstar from there too');
    un.click();
    await until(() => !kept().length, 'unstarred');
    assert.ok(!chips().some((t) => t.key === 'starred'), 'the category goes with the last star');
  } finally { x.dom.restore(); }
});

test('STAR-1, 2 cities: each city\'s hotel step has its own starred hotels; a city with none has no category', async () => {
  const made = twoCity();
  const porto = 'opo-bolhao-flat';
  assert.match(JSON.stringify(made.result), /"id":"opo-bolhao-flat"/, 'a Porto hotel in the sample');
  const x = start({ made, stars: [{ city: 'porto', hotel_id: porto, name: 'A Porto hotel', at: 1 }] });
  try {
    await tick();
    toHotels(); // Lisbon
    assert.equal(nowStep(), 'Lisbon hotel');
    assert.ok(!chips('mixh0').some((t) => t.key === 'starred'), 'Lisbon: none starred, no category');
    document.getElementById('mixReview').click(); // to the Porto hotel
    assert.equal(nowStep(), 'Porto hotel');
    const c = chips('mixh1');
    assert.equal(c[0].key, 'starred');
    assert.equal(c[0].on, true);
    assert.ok(document.querySelector(`#mixh1_catp [data-star="porto|${porto}"]`), 'the Porto star on its card or its line');
  } finally { x.dom.restore(); }
});

test('STAR-1: the AI\'s arrangement (Recommended folded and grouped) never folds or hides the starred category or its cards; standard cards (#99)', async () => {
  const x = start({
    stars: [LIS('lis-pensao-rossio', 'Pensão Rossio')],
    arrange: () => ({ steps: { 'hotels-lisbon': { groups: [{ title: 'Free to cancel', basis: 'freecancel', cards: [], fold: false, size: 'big' }], featured: [], rest: 'fold' } } }),
  });
  try {
    await tick();
    toHotels();
    assert.equal(chips()[0].key, 'starred');
    assert.equal(chips()[0].on, true);
    const cards = panelCards();
    assert.equal(cards.length, 1);
    assert.ok(!cards[0].closest('[hidden], .mgfolded'), 'never folded');
    assert.ok(!document.querySelector('#mixh_catp .mgroup'), 'the arrangement is Recommended\'s only');
    assert.ok(!document.querySelector('#mixWrap [class*="mg-"], #mixWrap .mcompact'), 'one card size (#99)');
    document.querySelector('#mixWrap [data-cat="mixh|rec"]').click();
    assert.ok(document.querySelector('#mixh_catp .mgroup'), 'Recommended as the AI arranged it');
    assert.equal(chips()[0].key, 'starred', 'the category is still first');
  } finally { x.dom.restore(); }
});

test('STAR-1: Your trips lists the starred hotels by city with Unstar; the chat\'s "show my starred hotels" is go_to your_trips', async () => {
  const x = start({ stars: [LIS('lis-pensao-rossio', 'Pensão Rossio', { stars: 2, area: 'Baixa' }), { city: 'porto', hotel_id: 'opo-bolhao-flat', name: 'Bolhão Flat', at: 1 }], hash: '#/trips' });
  try {
    await until(() => document.querySelector('#app .tstars'), 'the starred section');
    const sec = document.querySelector('#app .tstars');
    assert.match(sec.textContent, /Starred hotels/);
    assert.match(sec.textContent, /Lisbon/);
    assert.match(sec.textContent, /Pensão Rossio · ★★ · Baixa/);
    assert.match(sec.textContent, /Porto/);
    const un = sec.querySelector('[data-star="lisbon|lis-pensao-rossio"]');
    assert.equal(un.getAttribute('aria-pressed'), 'true');
    un.click();
    await until(() => kept().length === 1 && !/Pensão Rossio/.test(document.querySelector('#app .tstars').textContent), 'unstarred, the list follows');
    assert.match(askSystemPrompt({ onePage: true }), /"my starred hotels" = go_to your_trips/, 'the model is told where they are (no new tool)');
  } finally { x.dom.restore(); }
});

test('STAR-1: the chat is told which starred hotels came back for these dates (the page\'s price), with results only', async () => {
  const x = start({ stars: [LIS('lis-pensao-rossio', 'Pensão Rossio'), LIS('lp-gone-123', 'Be Poet Baixa Hotel')], script: () => ({ text: 'Pensão Rossio is in your results.' }) });
  try {
    await tick();
    send('is my starred hotel available?');
    await until(() => x.asks.length === 1, 'the message');
    const v = x.asks[0].view.starred;
    assert.equal(v.length, 2);
    const ross = v.find((s) => s.name === 'Pensão Rossio');
    assert.equal(ross.in_results, true);
    assert.ok(Number.isFinite(ross.price) && ross.price > 0, 'its price on the page');
    assert.deepEqual(v.find((s) => s.name === 'Be Poet Baixa Hotel'), { name: 'Be Poet Baixa Hotel', city: 'Lisbon', in_results: false });
  } finally { x.dom.restore(); }
});
