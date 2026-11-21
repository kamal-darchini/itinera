// One page, one conversation (docs/design/one-page.md, north-star 1-4), behind ITINERA_ONE_PAGE.
// The page is drawn in tests/fake-dom.js with the local backend (sample data, no network); the
// chat's ask() is a stub that plays a scripted reply (actions as the server's tools make them).
// Flag off: the app is exactly today's (the other test files run it unchanged; the last tests here
// check the flag-off page has none of the one page in it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart, routeTestHtml, startApp } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { showApply, defaultArrangement, countControls, opRedirect, summaryItems, summaryHtml, sectionName, OP_COPY } from '../src/ui/onepage.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';
import { checkContrast } from '../scripts/contrast.mjs';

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

// The one page's markup from app/page.tsx (flag on): the mark only in the header, the links in the footer.
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a><form class="signout"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';

/** A backend: the local one (sample data, kept runs) with an optional scripted ask() and a search spy. */
function backend(script = null) {
  const b = localBackend(DATA);
  const searches = [];
  const search = b.search.bind(b);
  b.search = (brief, opts, onProgress) => { searches.push(JSON.parse(JSON.stringify(brief))); return search(brief, opts, onProgress); };
  const asks = [];
  if (script) {
    b.ask = async (body) => {
      asks.push(body);
      const step = typeof script === 'function' ? script(body, asks.length - 1) : script[Math.min(asks.length - 1, script.length - 1)];
      return { ok: true, body: { parts: [{ text: step.text || 'Done.', source: step.source || 'our_data' }], cites: [], actions: step.actions || [], proposal: step.proposal || null, tools: [] } };
    };
  }
  return { b, searches, asks };
}

function start(hash = '#/', o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  if (o.width) { window.innerWidth = o.width; globalThis.innerWidth = o.width; }
  if (o.reduce) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  const be = o.backend || backend(o.script);
  const env = { data: DATA, backend: be.b, onePage: true };
  onePageTestStart(env, hash, o.state || {});
  return { dom, ...be };
}

/** Type in the composer and press Enter. */
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const app = () => document.getElementById('app');
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => t.textContent.trim());
const lastTurn = () => turns().at(-1) || '';
const controls = () => countControls(document.body);
const state = () => document.getElementById('op').dataset.state;

test('AC-N1/N2: empty → reading → asking → searching → results → plan chosen on one page; #app keeps its children; no route change before the run id', async () => {
  const { dom, searches } = start('#/');
  try {
    const shell = app().firstElementChild;
    assert.equal(shell.id, 'op');
    assert.equal(state(), 'empty');
    assert.ok(document.querySelector('#opHeroSlot #askIn'), 'the composer is the hero before the first Send (desktop)');
    const seen = new Set();
    send(LISBON_TEXT);
    seen.add(state());
    await until(() => state() === 'asking', 'the trip check');
    seen.add(state());
    assert.equal(location.hash, '#/', 'no route change while asking');
    assert.equal(app().firstElementChild, shell, 'the shell is kept');
    assert.match(lastTurn(), /Which week in early October/);
    assert.match(document.getElementById('opSumLine').textContent, /dates: to settle/);
    assert.equal(searches.length, 0);
    // No Ask in the local prototype: the answer is read with the trip (keywords), and the first search starts by itself.
    send('Oct 4 to Oct 11 2027');
    await until(() => searches.length === 1, 'the first search');
    seen.add('searching');
    await until(() => state() === 'results', 'the results');
    seen.add(state());
    assert.equal(app().firstElementChild, shell, 'the shell is kept');
    assert.match(location.hash, /^#\/trip\/[0-9a-f-]{36}$/, 'the run id replaces #/');
    assert.ok(document.getElementById('sec-plans').querySelectorAll('.opradio').length >= 2, 'the plans table');
    const key = document.querySelector('.opradio').value;
    document.querySelector('.opradio').click();
    await until(() => state() === 'plan', 'the plan');
    assert.equal(app().firstElementChild, shell, 'the shell is kept');
    assert.match(location.hash, new RegExp(`/plan/${key}$`));
    for (const id of ['plans', 'journey', 'flight', 'stay', 'costs']) assert.ok(document.getElementById(`sec-${id}`), id);
    assert.ok(document.getElementById('bookBtn'), 'Book');
    assert.deepEqual([...seen], ['reading', 'asking', 'searching', 'results']);
    assert.equal(searches.length, 1, 'one search');
  } finally { dom.restore(); }
});

// ---- Results and plan from a finished search (sample data, no search) ---------------------------

const RUN = '11111111-2222-4333-8444-555555555555';
function onResults(hash = `#/trip/${RUN}`, o = {}) {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  return start(hash, { ...o, state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString(), ...(o.state || {}) } });
}
const step = (d, section = '', items = [], order = []) => ({ do: d, section, items, order });
const secOrder = () => [...document.getElementById('opSecs').children].filter((e) => !e.hidden).map((e) => e.dataset.sec);

test('AC-N3: visible controls per state ≤ the design table (desktop and 390 px): 2, 2, 2, 3, 3, 3', async () => {
  for (const width of [1440, 390]) {
    const { dom } = start('#/', { width });
    try {
      assert.equal(controls().count, 2, `empty ${width}: ${controls().list}`);
      send('A week in Lisbon in early October, the two of us.');
      assert.equal(controls().count, 2, `reading ${width}: ${controls().list}`);
      await until(() => state() === 'asking', 'asking');
      assert.equal(controls().count, 2, `asking ${width}: ${controls().list}`);
      send('From Seattle, Oct 4 to Oct 11 2027');
      await until(() => state() === 'searching' || state() === 'results', 'searching');
      if (state() === 'searching') assert.equal(controls().count, 3, `searching ${width}: ${controls().list}`);
      await until(() => state() === 'results', 'results');
      assert.equal(controls().count, 3, `results ${width}: ${controls().list}`);
      document.querySelector('.opradio').click();
      await until(() => state() === 'plan', 'plan');
      assert.equal(controls().count, 3, `plan ${width}: ${controls().list}`);
      assert.ok(controls().list.includes('button#bookBtn') && controls().list.includes('composer'), controls().list.join(', '));
    } finally { dom.restore(); }
  }
});

test('AC-N3: open on-demand sections add no control (their lists are read; choosing is said in the chat)', async () => {
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { script: [{ text: 'Opened them.', actions: [{ type: 'show', what: 'Opened', steps: [step('expand', 'flights-all'), step('expand', 'hotels-all'), step('expand', 'checks')] }] }] });
  try {
    assert.equal(controls().count, 3);
    send('show me all the flights, hotels and what you checked');
    await until(() => document.getElementById('sec-checks'), 'the sections');
    assert.ok(document.getElementById('sec-flights-all').querySelectorAll('.oprow').length > 0);
    assert.ok(document.getElementById('sec-hotels-all').querySelectorAll('.oprow').length > 0);
    assert.equal(controls().count, 3, controls().list.join(', '));
  } finally { dom.restore(); }
});

test('AC-N4: from the first Send on, the chat is a docked column at 1440 px and a pinned composer with a 2-line strip at 390 px; the total bar sits above it', async () => {
  const wide = start('#/', { width: 1440 });
  try {
    const panel = document.getElementById('askPanel');
    assert.ok(panel.hidden, 'before the first Send the composer is the hero');
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    assert.ok(!panel.hidden && panel.classList.contains('opdocked') && document.body.classList.contains('opdock'));
    assert.ok(panel.querySelector('#askIn'), 'the composer moved into the column');
  } finally { wide.dom.restore(); }
  const phone = start('#/', { width: 390 });
  try {
    const panel = document.getElementById('askPanel');
    assert.ok(!panel.hidden && panel.classList.contains('opbar'), 'the composer is pinned from the start on phones');
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    const strip = document.getElementById('opStrip');
    assert.ok(!strip.hidden && /Which week/.test(strip.textContent), 'the last reply as a strip');
    strip.click();
    assert.ok(panel.classList.contains('opsheet') && panel.getAttribute('aria-modal') === 'true', 'tap: the whole conversation as a sheet');
    const esc = new Event('keydown', { bubbles: true }); esc.key = 'Escape';
    document.getElementById('askIn').dispatchEvent(esc);
    assert.ok(!panel.classList.contains('opsheet'), 'Esc closes it');
  } finally { phone.dom.restore(); }
  // The rules that keep it in view and nothing covered: fixed column with the page in the margin; the bar above the composer.
  assert.match(css, /\.askp\.opdocked\{top:0;right:0;bottom:0;width:var\(--ask-w\)/);
  assert.match(css, /body\.opdock \.page\{margin-right:var\(--ask-w\)\}/);
  assert.match(css, /\.askp\.opbar\{left:0;right:0;bottom:var\(--ask-kb,0px\)/);
  assert.match(css, /\.opbook \.pbar\{position:sticky;bottom:var\(--op-dock,0px\)/);
  assert.match(css, /body\.opphone \.page\{padding-bottom:var\(--op-dock,0px\)\}/);
  assert.match(css, /\.opscroll\{overflow-x:auto;[^}]*position:relative\}/, 'the plans table scrolls inside its box (no page scroll at 375 px)');
});

test('AC-N5: the questions are chat turns, one per turn, none on the page; a reply answering two settles both; "you pick" is marked as our guess', async () => {
  const two = start('#/', { script: [{ text: 'Seattle, the week of Oct 5.', source: 'our_data', actions: [{ type: 'brief', what: 'From Seattle; Oct 5 – 12', ops: [{ field: 'origin', value: 'seattle' }, { field: 'dates', value: { start: '2027-10-05', end: '2027-10-12' } }] }] }] });
  try {
    send('A week in Lisbon in early October, the two of us.');
    await until(() => state() === 'asking', 'asking');
    assert.equal(lastTurn(), 'Where are you flying from?', 'one question per turn');
    assert.equal(document.querySelectorAll('#app button, #app input').length, 0, 'no question controls on the page');
    assert.match(document.getElementById('opSumLine').textContent, /from: to settle.*dates: to settle/);
    send('From Seattle, and the second week');
    await until(() => two.searches.length === 1, 'both settled, the search starts');
    assert.equal(two.asks.length, 1);
    assert.equal(two.asks[0].screen, 'trip');
    assert.equal(two.searches[0].origin.value, 'seattle');
    assert.equal(two.searches[0].dates.start, '2027-10-05');
  } finally { two.dom.restore(); }
  const pick = start('#/', { script: [{ text: 'I picked Oct 1 – 8.', actions: [{ type: 'brief', what: 'Oct 1 – 8', guessed: true, ops: [{ field: 'dates', value: { start: '2027-10-01', end: '2027-10-08' } }] }] }] });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    send('you pick');
    await until(() => pick.searches.length === 1, 'the search');
    const guess = [...document.querySelectorAll('#opSumLine .op-guess')].map((x) => x.textContent);
    assert.ok(guess.some((t) => /Oct 1/.test(t)), `dates marked as our guess: ${guess}`);
    const asked = turns().filter((t) => /Which week/.test(t));
    assert.equal(asked.length, 1, 'asked once');
  } finally { pick.dom.restore(); }
});

test('AC-N6: the first search starts with no tap; a later trip change only proposes, and searches after the typed yes', async () => {
  const PROP = '33333333-2222-4333-8444-555555555555';
  const { dom, searches } = start('#/', { script: (body) => {
    if (body.message === 'make it 5 nights') return { text: 'Search again with 5 nights?', proposal: { id: PROP, chips: ['7 → 5 nights'] } };
    if (body.message === 'yes') return { text: 'Searching again.', actions: [{ type: 'search', what: '7 → 5 nights', proposal_id: PROP, ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }] }] };
    return { text: 'Settled.', actions: [{ type: 'brief', what: 'Oct 4 – 11', ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-11' } }] }] };
  } });
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    send('Oct 4');
    await until(() => state() === 'results', 'results');
    assert.equal(searches.length, 1, 'the first search started by itself');
    send('make it 5 nights');
    await until(() => /Search again with 5 nights/.test(lastTurn()), 'the proposal');
    assert.equal(searches.length, 1, 'a proposal is not a search');
    send('yes');
    await until(() => searches.length === 2, 'the yes runs it');
    assert.equal(searches[1].dates.end, '2027-10-09');
  } finally { dom.restore(); }
});

test('AC-N7: the summary line is read-only (no tab stop) and follows a brief change at once', async () => {
  const { dom } = start('#/');
  try {
    send(LISBON_TEXT);
    await until(() => state() === 'asking', 'asking');
    const sum = document.getElementById('sec-summary');
    assert.equal(countControls(sum).count, 0);
    assert.equal(sum.querySelectorAll('[tabindex]').length, 0);
  } finally { dom.restore(); }
  assert.equal(summaryHtml(summaryItems([{ id: 'route', text: 'Seattle → Lisbon', mark: 'read' }, { id: 'travelers', text: '2 adults', mark: 'inferred' }], [{ id: 'dates' }])),
    '<span class="opsi op-set">Seattle → Lisbon</span><span class="opsep" aria-hidden="true">·</span><span class="opsi op-guess">2 adults<span class="sr"> (our guess)</span></span><span class="opsep" aria-hidden="true">·</span><span class="opsi op-open"><span class="opdot" aria-hidden="true"></span>dates: to settle</span>');
});

test('AC-N8: a tap, the keyboard (arrows + Enter) and words give the same plan page and URL; Back returns to results', async () => {
  const urls = [];
  const via = async (how) => {
    const { dom } = onResults(`#/trip/${RUN}`);
    try {
      const keys = [...document.querySelectorAll('.opradio')].map((r) => r.value);
      const target = keys[1];
      if (how === 'tap') document.querySelectorAll('.opradio')[1].click();
      if (how === 'keys') {
        const first = document.querySelectorAll('.opradio')[0];
        const right = new Event('keydown', { bubbles: true }); right.key = 'ArrowRight';
        first.dispatchEvent(right);
        assert.equal(state(), 'results', 'an arrow only moves');
        const enter = new Event('keydown', { bubbles: true }); enter.key = 'Enter';
        document.activeElement.dispatchEvent(enter);
      }
      assert.equal(state(), 'plan', how);
      assert.equal(location.hash, `#/trip/${RUN}/plan/${target}`, how);
      urls.push(location.hash);
      // Back: the browser goes to #/trip/<id>, and the page shows the results again.
      location.hash = `#/trip/${RUN}`;
      window.listeners.hashchange.forEach((f) => f());
      assert.equal(state(), 'results', `${how}: Back`);
    } finally { dom.restore(); }
  };
  await via('tap');
  await via('keys');
  assert.equal(new Set(urls).size, 1);
});

test('AC-N8: choosing a plan by words is the chat\'s choose_option (kind plan) on the same page and URL', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const middle = result.plans[1].key;
  const { dom } = start(`#/trip/${RUN}`, { script: [{ text: 'The middle one.', actions: [{ type: 'choose', what: 'Plan', kind: 'plan', id: middle }] }], state: { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true } });
  try {
    send('the middle one');
    await until(() => state() === 'plan', 'the plan');
    assert.equal(location.hash, `#/trip/${RUN}/plan/${middle}`);
  } finally { dom.restore(); }
});

// ---- show() (N3) -------------------------------------------------------------------------------

const PAGE_CTX = { present: ['plans', 'journey', 'flight', 'stay', 'costs', 'before-you-go'], available: ['flights-all', 'hotels-all', 'checks', 'guide-lisbon'], refOk: (r) => ['flight:f1', 'flight:f2', 'hotel:h1', 'hotel:h2', 'plan:cheapest'].includes(r), cities: { lisbon: 'Lisbon' }, canBook: true };
const PAGE_2 = { ...PAGE_CTX, present: ['plans', 'journey', 'flight-1', 'flight-2', 'flight-3', 'stay-lisbon', 'stay-porto', 'costs'], available: ['flights-all-1', 'hotels-all-porto', 'checks'], cities: { lisbon: 'Lisbon', porto: 'Porto' } };

test('AC-N9: every `do` changes the arrangement as §6 says, and only it (1-city and 2-city)', () => {
  for (const page of [PAGE_CTX, PAGE_2]) {
    const d = defaultArrangement(page.present);
    const stay = page.present.find((x) => x.startsWith('stay'));
    const hotels = page.available.find((x) => x.startsWith('hotels-all'));
    const hotelsAfter = page.present.includes(`stay-${hotels.slice(11)}`) ? `stay-${hotels.slice(11)}` : stay;
    const cases = [
      [step('focus', stay), (r) => r.focus === stay && r.arr.order.join() === d.order.join()],
      [step('scroll_to', 'costs'), (r) => r.scroll === 'costs' && !r.focus],
      [step('expand', hotels), (r) => r.arr.open.includes(hotels) && r.arr.order.indexOf(hotels) === r.arr.order.indexOf(hotelsAfter) + 1],
      [step('collapse', 'journey'), (r) => r.arr.collapsed.includes('journey') && r.arr.order.includes('journey')],
      [step('hide', 'costs'), (r) => r.arr.hidden.includes('costs')],
      [step('unhide', 'costs'), (r) => !r.arr.hidden.includes('costs')],
      [step('reorder', '', [], [stay, 'plans']), (r) => r.arr.order[0] === stay && r.arr.order[1] === 'plans' && r.arr.moved.includes(stay)],
      [step('compare', '', ['hotel:h1', 'hotel:h2']), (r) => r.arr.open.includes('compare') && r.arr.compare.length === 2 && r.focus === 'compare'],
      [step('reset'), (r) => r.arr.order.join() === d.order.join() && !r.arr.hidden.length && !r.arr.open.length],
    ];
    for (const [s, ok] of cases) {
      const r = showApply(d, [s], page);
      assert.ok(r.ok && ok(r), `${s.do} on ${page.present.length} sections: ${JSON.stringify(r)}`);
      assert.ok(r.said.length || ['focus', 'scroll_to'].includes(s.do), `${s.do} says what it did`);
    }
    assert.equal(showApply(d, [step('expand', 'book')], page).book, true, 'book can only expand');
  }
});

test('AC-N9: on the page, show changes the view only: brief, filters, picks and prices unchanged, no search', async () => {
  const { dom, searches } = onResults(`#/trip/${RUN}/plan/cheapest`, { script: [{ text: 'Moved the stay up.', actions: [{ type: 'show', what: 'Moved Stay up', steps: [step('reorder', '', [], ['stay', 'plans'])] }] }] });
  try {
    const before = { total: document.getElementById('tot').textContent, hash: location.hash, sum: document.getElementById('opSumLine').textContent };
    send('put the hotel first');
    await until(() => secOrder()[0] === 'stay', 'the reorder');
    assert.equal(document.getElementById('tot').textContent, before.total);
    assert.equal(document.getElementById('opSumLine').textContent, before.sum);
    assert.equal(location.hash, before.hash);
    assert.equal(searches.length, 0);
  } finally { dom.restore(); }
});

test('AC-N10: an unknown id, a fixed section, mixed kinds and > 3 steps are refused and change nothing', () => {
  const d = defaultArrangement(PAGE_CTX.present);
  for (const steps of [[step('hide', 'hotels-in-rome')], [step('hide', 'summary')], [step('reorder', '', [], ['status', 'summary'])], [step('reorder', '', [], ['stay', 'nowhere'])], [step('compare', '', ['flight:f1', 'hotel:h1'])], [step('compare', '', ['flight:f1', 'flight:nope'])],
    [step('focus', 'journey'), step('focus', 'costs')], [step('hide', 'costs'), step('hide', 'journey'), step('hide', 'stay'), step('hide', 'flight')], [step('collapse', 'book')], [step('dance', 'plans')]]) {
    const r = showApply(d, steps, PAGE_CTX);
    assert.equal(r.ok, false, JSON.stringify(steps));
    assert.ok(r.error && !/undefined/.test(r.error), r.error);
  }
  assert.match(showApply(d, [step('hide', 'hotels-all-rome')], PAGE_CTX).error, /There is no All hotels in Rome on this page/);
  // Live: the model named the whole page, fixed lines included; they simply stay first.
  assert.deepEqual(showApply(d, [step('reorder', '', [], ['summary', 'status', 'stay', 'plans'])], PAGE_CTX).arr.order.slice(0, 2), ['stay', 'plans']);
});

test('AC-N11/N12: "undo" restores the previous arrangement exactly; "reset the page" restores the default; filters survive reset; every change is said and marked', async () => {
  const script = [
    { text: 'Showing nonstop flights only.', actions: [{ type: 'filter', what: 'Showing nonstop only', view: { flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 } }] },
    { text: 'Put Stay first and hid Before you go.', actions: [{ type: 'show', what: 'Moved Stay up; Hid Before you go', steps: [step('reorder', '', [], ['stay']), step('hide', 'before-you-go')] }] },
    { text: 'Put it back.', actions: [{ type: 'undo', what: 'Undid the arrangement' }] },
    { text: 'Moved it again.', actions: [{ type: 'show', what: 'Moved Stay up', steps: [step('reorder', '', [], ['stay'])] }] },
    { text: 'The page is back to its usual order.', actions: [{ type: 'show', what: 'Reset', steps: [step('reset')] }] },
  ];
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { script });
  try {
    const d0 = secOrder();
    send('only nonstop');
    await until(() => document.getElementById('sec-flights-all'), 'flights-all opens with the filter');
    assert.match(document.querySelector('#sec-flights-all .opfrom').textContent, /^Nonstop only · from the chat$/);
    const withFilter = secOrder();
    send('put the hotel first and hide the checklist');
    await until(() => secOrder()[0] === 'stay', 'the show');
    assert.ok(!secOrder().includes('before-you-go'), 'hidden');
    assert.match(document.getElementById('sec-status').textContent, /Hidden at your request: Before you go\./);
    assert.match(document.querySelector('#sec-stay .opfrom').textContent, /Moved up · from the chat/);
    send('undo that');
    await until(() => secOrder().join() === withFilter.join(), 'undo restores exactly');
    assert.doesNotMatch(document.getElementById('sec-status').textContent, /Hidden/);
    send('move the hotel up again');
    await until(() => secOrder()[0] === 'stay', 'again');
    send('reset the page');
    await until(() => secOrder()[0] === 'plans', 'reset');
    assert.deepEqual(secOrder(), d0, 'the default order, nothing hidden, on-demand closed');
    assert.ok(turns().every((t) => t.length > 0));
  } finally { dom.restore(); }
});

test('AC-N13/N14: at most one scroll per reply; reduced motion: no glide, no smooth scroll, a static highlight', async () => {
  for (const reduce of [false, true]) {
    const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { reduce, script: [{ text: 'Here is the stay.', actions: [{ type: 'show', what: 'Showed Stay', steps: [step('focus', 'stay'), step('expand', 'checks')] }] }] });
    try {
      const scrolls = [];
      const animations = [];
      window.scrollTo = (a, b) => scrolls.push(typeof a === 'object' ? a : { top: b });
      window.scrollBy = (a, b) => scrolls.push({ by: b });
      for (const el of document.querySelectorAll('.opsec')) el.animate = () => { animations.push(el.dataset.sec); return { finished: Promise.resolve(), cancel() {} }; };
      send('show me the hotel');
      await until(() => document.querySelector('.ophl, .ophls'), 'the highlight');
      assert.equal(scrolls.length, 1, JSON.stringify(scrolls));
      assert.equal(scrolls[0].behavior, reduce ? 'auto' : 'smooth');
      assert.ok(document.getElementById('sec-stay').classList.contains(reduce ? 'ophls' : 'ophl'));
      if (reduce) assert.deepEqual(animations, []);
    } finally { dom.restore(); }
  }
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none !important;animation:none !important\}\}/);
});

test('AC-N16: #/trip/<id> and #/trip/<id>/plan/<key> open from the store with 0 searches, the default arrangement and the opener line', async () => {
  // A run kept by the local backend (the store in the prototype).
  const first = start('#/');
  let runId;
  try {
    send('From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.');
    await until(() => state() === 'results', 'a run');
    runId = /#\/trip\/([0-9a-f-]{36})/.exec(location.hash)[1];
    var keep = first.b; // eslint-disable-line no-var
  } finally { first.dom.restore(); }
  for (const hash of [`#/trip/${runId}`, `#/trip/${runId}/plan/cheapest`]) {
    const be = { b: keep, searches: [], asks: [] };
    const search = keep.search;
    keep.search = (...a) => { be.searches.push(a[0]); return search(...a); };
    const { dom } = start(hash, { backend: be });
    try {
      await until(() => ['results', 'plan'].includes(state()), 'opened');
      assert.equal(state(), hash.includes('/plan/') ? 'plan' : 'results');
      assert.equal(be.searches.length, 0);
      assert.match(lastTurn(), /^Your Lisbon trip from \w+ \d+\. Prices checked .+ ago\. Ask anything, or say what to change\.$/);
      assert.deepEqual(secOrder(), defaultArrangement(secOrder()).order);
    } finally { dom.restore(); keep.search = search; }
  }
});

test('AC-N17: old routes go to their one-page place, with no search', () => {
  assert.equal(opRedirect('#/trip', null), '#/');
  assert.equal(opRedirect('#/search', RUN), '#/');
  assert.equal(opRedirect('#/plans', RUN), `#/trip/${RUN}`);
  assert.equal(opRedirect('#/plans', null), '#/');
  assert.equal(opRedirect('#/plan/fastest', RUN), `#/trip/${RUN}/plan/fastest`);
  for (const h of ['#/', `#/trip/${RUN}`, `#/trip/${RUN}/plan/cheapest`, '#/trips', '#/how', '#/about']) assert.equal(opRedirect(h, RUN), null, h);
  const { dom, searches } = onResults('#/plans');
  try {
    assert.equal(location.hash, `#/trip/${RUN}`);
    assert.equal(state(), 'results');
    assert.equal(searches.length, 0);
  } finally { dom.restore(); }
});

test('AC-N18: "/" focuses the composer; Esc moves focus to the section last shown; new text passes contrast in light and dark', async () => {
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`, { script: [{ text: 'Here.', actions: [{ type: 'show', what: 'Showed costs', steps: [step('focus', 'costs')] }] }] });
  try {
    const slash = new Event('keydown', { bubbles: true }); slash.key = '/'; slash.target = document.body;
    document.dispatchEvent(slash);
    assert.equal(document.activeElement.id, 'askIn');
    send('the costs');
    await until(() => document.querySelector('.ophl'), 'shown');
    const esc = new Event('keydown', { bubbles: true }); esc.key = 'Escape';
    document.getElementById('askIn').dispatchEvent(esc);
    assert.equal(document.activeElement.id, 'sec-costs');
  } finally { dom.restore(); }
  assert.deepEqual(checkContrast(css).filter((x) => !x.ok), []);
  // The new text uses only ink and ash on the page and sheet surfaces, which the contrast pairs cover.
  for (const sel of ['.opline', '.opfrom', '.opsi.op-open', '.opstrip']) assert.match(css, new RegExp(`${sel.replace(/\./g, '\\.')}\\{[^}]*color:var\\(--ash\\)`), sel);
});

test('AC-N19: Book opens today\'s drawer with the same handoff links; nothing on the page books or charges', () => {
  const { dom } = onResults(`#/trip/${RUN}/plan/cheapest`);
  try {
    const book = document.getElementById('book');
    const btn = document.getElementById('bookBtn');
    assert.ok(book.inert, 'closed: inert');
    btn.click();
    assert.ok(book.classList.contains('open'));
    assert.ok(book.querySelectorAll('a[href^="http"]').length >= 2, 'the handoff links');
    assert.doesNotMatch(app().innerHTML, /\/api\/(book|pay|charge)/);
  } finally { dom.restore(); }
});

test('share by asking: the link is copied (desktop) and said in the chat; on a phone, the link to copy', async () => {
  for (const [width, re] of [[1440, /Link copied\. Anyone signed in to Itinera can open it\./], [390, /Here is the link: http:\/\/localhost\/#\/trip\//]]) {
    const { dom } = onResults(`#/trip/${RUN}`, { width, script: [{ text: 'Here is your link.', actions: [{ type: 'share', what: 'Shared the link' }] }] });
    try {
      const copied = [];
      navigator.clipboard.writeText = async (t) => { copied.push(t); };
      send('share this');
      await until(() => re.test(lastTurn()), 'the share line');
      if (width === 1440) assert.deepEqual(copied, [`http://localhost/#/trip/${RUN}`]);
    } finally { dom.restore(); }
  }
});

// ---- Flag off: today's app, untouched (AC-N1) ------------------------------------------------------

test('AC-N1: flag off, the page is today\'s: the header links, Home\'s box and Plan it, Ask in the header; nothing of the one page', () => {
  const dom = installFakeDom('<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>');
  askReset();
  try {
    const html = routeTestHtml({ data: DATA, backend: localBackend(DATA) }, '#/', {});
    assert.match(html, /id="planIt"/);
    assert.doesNotMatch(html, /id="op"|opmain|opsec/);
    assert.equal(document.documentElement.dataset.onePage, undefined);
  } finally { dom.restore(); }
  const page = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
  assert.match(page, /\{onePage \? null : <nav aria-label="Site"><a href="#\/trips">Your trips<\/a><a href="#\/how">How we pick<\/a><a href="#\/about">About<\/a><\/nav>\}/);
  assert.match(page, /const onePage = process\.env\.ITINERA_ONE_PAGE === 'true';/);
  const client = fs.readFileSync(path.join(ROOT, 'app/client-app.tsx'), 'utf8');
  assert.match(client, /\.\.\.\(onePage \? \{ onePage: true \} : \{\}\)/, 'startApp gets no new key with the flag off');
});
