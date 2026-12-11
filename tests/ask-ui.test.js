// Ask Itinera (docs/specs/ask-itinera.md): the chat panel and the page with it. Kamal: plain and
// typed: a conversation, an input and Send, nothing else to tap. The reply's actions are applied
// by the page's own code (filter, choose, a trip change, a confirmed search, undo). The chat sends
// a digest of the whole page; the 2-city Plans page's snapshot stays under the cap.
// tests/fake-dom.js stands in for the browser; the backend's ask() is a stub (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  askPanelHtml, askLogHtml, askReplyHtml, askStateHtml, askRequest, askStatusFor, askTurnText, askKey, askPageDigest, askBarOffset,
  startAsk, askRoute, askReset, ASK_COPY, ASK_SOURCE_LINES, ASK_SEND,
} from '../src/ui/chat.js';
import { routeTestHtml, askHooks } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { parseTrip, setBriefField, multiCityDates } from '../src/intake/parse.js';
import { runMultiCuration, multiLegs, cityBrief } from '../src/trip/compose.js';
import { searchSampleOneWay, sampleCityStays } from '../src/search/sample-adapter.js';
import { askSnapshot, cleanPage, estTokens, SNAP_CAP_TOKENS } from '../lib/ask/snapshot.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, TODAY, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';
import { checkContrast } from '../scripts/contrast.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const PREV = '22222222-2222-4333-8444-555555555555';
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>';
const REPLY = { parts: [{ text: 'Not tight: 4 h 15 m at JFK.', source: 'our_data' }, { text: 'JFK is big; allow time to walk.', source: 'general' }], cites: [{ kind: 'flight', id: 'lis-aa-early' }], actions: [], proposal: null };
// The real timer, kept before fake-dom swaps in its unref'd one: on Node 22 (the image) an
// await on an unref'd timer lets the event loop end and cancels the test.
const realSetTimeout = globalThis.setTimeout;
const tick = () => new Promise((r) => realSetTimeout(r, 0));

function twoCity() {
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], places), 'between', 'flight', places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l) => ({ ...l, raws: searchSampleOneWay(b, l, offers, airports, NOW) }));
  const result = runMultiCuration({ brief: b, config, airports, places, now: NOW, dates, legs, cityStays: (city, w) => sampleCityStays(cityBrief(b, city, places), city, w, offers, NOW), maxWindows: 2 });
  return { brief: b, result };
}

// ---- Markup and copy: plain text, nothing to tap but Send -------------------------------------

test('AC-C3: a reply is plain text under "AI answer", each part with its source line; no chips, links or buttons', () => {
  const html = askReplyHtml({ role: 'itinera', ...REPLY, actions: [{ type: 'choose', what: 'Hotel: Casa Graça' }] });
  assert.match(html, /<p class="asklbl">AI answer<\/p>/);
  assert.equal((html.match(/class="asksrc"/g) || []).length, 2);
  assert.match(html, /From the offers/);
  assert.match(html, /General knowledge, check before you rely on it/);
  assert.doesNotMatch(html, /<button|<a |data-ask/);
  assert.deepEqual(Object.keys(ASK_SOURCE_LINES), ['our_data', 'listing', 'guide', 'general', 'missing', 'trip']);
  // Hotfix (Kamal, live): a line about the trip or what was done on the page has no "From the offers".
  const trip = askReplyHtml({ role: 'itinera', parts: [{ text: 'Lisbon is now 5 nights. Search again with that?', source: 'trip' }] });
  assert.doesNotMatch(trip, /asksrc|From the offers/);
});

test('the panel: title, close, the conversation, the input and Send; the states are words (a failed answer adds one small Try again)', () => {
  const panel = askPanelHtml({ turns: [{ role: 'traveler', text: 'hi' }, { role: 'itinera', ...REPLY }] });
  assert.equal((panel.match(/<button/g) || []).length, 2, 'close and Send only');
  assert.match(panel, /<textarea id="askIn"/);
  for (const k of ['limit', 'paused', 'live']) assert.doesNotMatch(askStateHtml(k), /<button/, k);
  // HF-403: a failed answer (the AI unreachable, or the connection) has one Try again, nothing else.
  for (const k of ['error', 'offline']) assert.deepEqual(askStateHtml(k).match(/<button[^>]*>[^<]*<\/button>/g), ['<button type="button" class="btn sm ghost askagain" data-askact="again">Try again</button>'], k);
  // Roadmap #6: the shared designed states (src/curation/limits.js), the reset in the traveler's clock.
  assert.match(askStateHtml('error'), /The assistant didn&#39;t answer\.[\s\S]*Your trip is safe\. Try again sends your message once more\./);
  assert.match(askStateHtml('offline'), /Check your connection\./);
  assert.match(askStateHtml('limit'), /The chat has reached today&#39;s limit\.[\s\S]*Everything on the page still works[\s\S]*The chat resets (today|tomorrow) at \d/);
  assert.match(askStateHtml('mylimit'), /You&#39;ve used today&#39;s chat messages\.[\s\S]*Messages reset (today|tomorrow) at \d/);
  assert.match(askStateHtml('paused'), /The assistant is off for now\.[\s\S]*Everything on the page still works/);
  assert.match(askStateHtml('llm_cap'), /today&#39;s limit\.[\s\S]*reset/);
  assert.match(askPanelHtml({ turns: [] }, { live: false }), /Ask works on the live app\./);
  assert.doesNotMatch(askPanelHtml({ turns: [] }, { live: false }), /<textarea/);
  assert.equal(askStatusFor({ ok: false, body: { reason: 'ask_limit' } }), 'limit');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'llm_cap' } }), 'llm_cap');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'paused' } }), 'paused');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'llm' } }), 'error');
  assert.equal(askStatusFor({ offline: true }), 'offline');
  assert.doesNotMatch(JSON.stringify(ASK_COPY) + JSON.stringify(ASK_SOURCE_LINES), /!/);
  assert.match(askLogHtml({ turns: [{ role: 'traveler', text: 'Is it <tight>?' }], pending: true }), /<div class="askturn askme"><p>Is it &lt;tight&gt;\?<\/p><\/div><p class="askwait" role="status">Thinking…<\/p>/);
});

test('the request: the brief on Home and trip, the run id on Plans and Plan, the page digest, 6 turns, and the previous reply\'s proposal only', () => {
  const turns = Array.from({ length: 9 }, (_, i) => (i % 2 ? { role: 'itinera', parts: [{ text: `a${i}`, source: 'general' }], actions: i === 5 ? [{ type: 'filter', what: 'Showing hotels by price' }] : [], proposal: i === 7 ? { id: PREV, chips: ['7 → 5 nights'] } : null } : { role: 'traveler', text: `q${i}` }));
  const trip = askRequest({ screen: 'trip', runId: null, brief: { text: 'x' }, picked: {} }, turns, 'hi', [], '2026-11-21', null);
  assert.deepEqual(trip.brief, { text: 'x' });
  assert.equal(trip.run_id, undefined);
  assert.equal(trip.turns.length, ASK_SEND);
  assert.equal(trip.last_proposal_id, '', 'the last turn is the traveler\'s, so nothing is waiting');
  const page = { sections: [], in_view: null };
  const plans = askRequest({ screen: 'plans', runId: RUN, brief: { text: 'x' }, picked: { flight_id: 'lis-ua' } }, turns.slice(0, 8), 'yes', [{ when: 'w', what: 'x', kind: 'swap', run_id: RUN, id: 'z' }], '2026-11-21', page);
  assert.equal(plans.brief, undefined);
  assert.equal(plans.run_id, RUN);
  assert.equal(plans.last_proposal_id, PREV);
  assert.deepEqual(plans.page, page);
  assert.deepEqual(plans.changes, [{ when: 'w', what: 'x', kind: 'swap', run_id: RUN, from_run: '' }]);
  assert.match(askTurnText(turns[5]), /\[done: Showing hotels by price\]/);
  assert.match(askTurnText(turns[7]), /\[proposed a new search: 7 → 5 nights\]/);
  assert.equal(askKey(null), 'itinera.ask.home');
});

// ---- The page as drawn ---------------------------------------------------------------------------

function page(hash, state, backend) {
  const dom = installFakeDom(PAGE);
  askReset();
  try {
    const env = { data: DATA, backend: backend || localBackend(DATA) };
    const html = routeTestHtml(env, hash, state);
    startAsk({ backend: env.backend, hooks: askHooks() });
    return { html, dom };
  } catch (e) { dom.restore(); throw e; }
}

test('the page digest: every section in page order, the flights and hotels by id, other lines as text, no HTML', () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true });
  try {
    const d = askPageDigest(document.getElementById('app'), 800);
    const items = d.sections.flatMap((s) => s.items);
    const flights = items.filter((i) => i.kind === 'flight').map((i) => i.id);
    const hotels = items.filter((i) => i.kind === 'hotel').map((i) => i.id);
    assert.ok(flights.includes(result.plans[0].flight.id), 'the chosen flight');
    assert.ok(flights.length >= 2, `${flights.length} flights`);
    assert.ok(d.sections.some((s) => s.title === 'Choose your flight'), 'sections by heading');
    assert.ok(new Set(flights).size === flights.length, 'deduped per section');
    assert.ok(d.sections.some((s) => s.lines.length));
    const text = JSON.stringify(d);
    assert.doesNotMatch(text, /<[a-z]|class=/);
    assert.ok(items.every((i) => i.text && i.text.length <= 140));
    // The server takes it as is (types and sizes), with our facts for every id.
    const snap = askSnapshot({ screen: 'plans', today: TODAY, searchesLeft: 99, brief, result, places, picked: {}, subject: null, changes: [], turns: [], runId: RUN, page: cleanPage(d) });
    for (const id of [...flights, ...hotels]) assert.ok(snap.facts.flights[id] || snap.facts.hotels[id], id);
  } finally { dom.restore(); }
});

test('the 2-city Plans page: the whole page and our facts fit the snapshot cap', () => {
  const { brief, result } = twoCity();
  const { html, dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: brief.text, sample: true });
  try {
    assert.doesNotMatch(html, /undefined|\[object/);
    const d = askPageDigest(document.getElementById('app'), 800);
    const snap = askSnapshot({ screen: 'plans', today: TODAY, searchesLeft: 99, brief, result, places, picked: {}, subject: null, changes: [], turns: [], runId: RUN, page: cleanPage(d) });
    assert.ok(d.sections.length >= 3 && d.sections.some((s) => s.items.length), `${d.sections.length} sections`);
    const n = estTokens(snap);
    assert.ok(n <= SNAP_CAP_TOKENS, `${n} tokens`);
    assert.ok(Object.keys(snap.facts.flights).length >= 3 && Object.keys(snap.facts.hotels).length >= 2);
    assert.equal(snap.plans.length, result.plans.length);
    assert.ok(n > 1000, `${n} tokens: the page is really in it`); // measured 2026-11-21: ~2,100 tokens
  } finally { dom.restore(); }
});

test('the bar offset: the handle and the sheet stop above the page\'s own pinned bottom bars', () => {
  const dom = installFakeDom('<div class="pbar"></div><div class="book open"></div>');
  try {
    const [pbar, book] = document.querySelectorAll('.pbar, .book');
    pbar.getBoundingClientRect = () => ({ top: 712, bottom: 800, height: 88, width: 375 });
    book.getBoundingClientRect = () => ({ top: 500, bottom: 712, height: 212, width: 375 });
    assert.equal(askBarOffset(document, 800), 300);
    book.getBoundingClientRect = () => ({ top: 0, bottom: 0, height: 0, width: 0 });
    assert.equal(askBarOffset(document, 800), 88);
  } finally { dom.restore(); }
});

// ---- The page with the panel ----------------------------------------------------------------------

test('page: Home draws without errors with Ask in the site header; the prototype shows the live-only note', () => {
  const { html, dom } = page('#/', {});
  try {
    assert.match(html, /<textarea id="t1"/);
    const btn = document.getElementById('askOpen');
    assert.equal(document.querySelector('header.site nav').firstElementChild.id, 'askOpen', 'Ask comes first in the header');
    btn.click();
    const panel = document.getElementById('askPanel');
    assert.equal(panel.hidden, false);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.match(panel.innerHTML, /Ask works on the live app\./);
    panel.dispatchEvent(new Event('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(panel.hidden, true);
    assert.equal(document.activeElement, btn);
  } finally { dom.restore(); }
});

test('page: Plan draws; a message sends the run id and the page digest; a swap from the reply applies and undo restores it', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const sent = [];
  const plan = result.plans[0];
  let other = null;
  const answers = () => [
    { ok: true, body: { ...REPLY, actions: [{ type: 'choose', what: `Hotel: ${other.name}`, kind: 'hotel', id: other.id }] } },
    { ok: true, body: { ...REPLY, actions: [{ type: 'undo', what: `Undid: Hotel: ${other.name}` }] } },
  ];
  const backend = { ...localBackend(DATA), ask: async (b) => { sent.push(b); return answers()[sent.length - 1]; } };
  // Plans first (the mix picks its hotel), then the Plan page, where the traveler asks.
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true }, backend);
  try {
    const before = askHooks().ctx().picked.hotel_id;
    other = result.staysFor(plan.flight).find((s) => s.id !== before && Number.isFinite(s.total));
    const html = routeTestHtml({ data: DATA, backend }, `#/trip/${RUN}/plan/cheapest`, {});
    assert.doesNotMatch(html, /undefined|\[object/);
    document.getElementById('askOpen').click();
    const panel = document.getElementById('askPanel');
    assert.ok(panel.classList.contains('askdocked'));
    assert.ok(document.body.classList.contains('askdock'), 'the page takes the margin');
    const input = document.getElementById('askIn');
    assert.equal(document.activeElement, input);
    input.value = 'Use the second hotel instead';
    input.dispatchEvent(new Event('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    assert.equal(sent.length, 0, 'Shift+Enter is a new line');
    input.dispatchEvent(new Event('keydown', { key: 'Enter', bubbles: true }));
    await tick();
    assert.equal(sent[0].screen, 'plan');
    assert.equal(sent[0].run_id, RUN);
    assert.equal(sent[0].picked.plan_key, 'cheapest');
    assert.ok(Array.isArray(sent[0].page.sections) && sent[0].page.sections.length > 0, 'the page digest goes with it');
    assert.equal(location.hash, `#/trip/${RUN}?f=${encodeURIComponent(plan.flight.id)}&s=${encodeURIComponent(other.id)}`, 'the swap shows on Plans, and the link has the new pair');
    routeTestHtml({ data: DATA, backend }, location.hash, {});
    assert.equal(askHooks().ctx().picked.hotel_id, other.id);
    const log = document.getElementById('askLog').innerHTML;
    assert.match(log, /AI answer/);
    assert.doesNotMatch(log, /<button|<a /, 'nothing to tap in the conversation');
    assert.equal(JSON.parse(sessionStorage.getItem('itinera.ask.changes')).at(-1).kind, 'swap');
    input.value = 'Undo that';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await tick();
    assert.equal(sent[1].changes.at(-1).kind, 'swap');
    assert.equal(askHooks().ctx().picked.hotel_id, before, 'back to the hotel before');
    assert.deepEqual(JSON.parse(sessionStorage.getItem('itinera.ask.changes')), []);
  } finally { dom.restore(); }
});

test('page: a confirmed search shows the changed trip before it runs; "go back" reopens the run before it, with no search', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const searched = [];
  const ops = [{ field: 'dates', value: { start: brief.dates.start, end: '2027-10-09' } }, { field: 'travelers', value: { adults: 3, children: [] } }];
  const answers = [
    { ok: true, body: { ...REPLY, actions: [{ type: 'search', what: '7 → 5 nights; 2 adults → 3 adults', ops, proposal_id: PREV }] } },
    { ok: true, body: { ...REPLY, actions: [{ type: 'undo', what: 'Undid: 7 → 5 nights; 2 adults → 3 adults' }] } },
  ];
  let n = 0;
  const backend = { ...localBackend(DATA), search: (b) => { searched.push(b); return new Promise(() => {}); }, ask: async () => answers[n++] };
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true }, backend);
  try {
    document.getElementById('askOpen').click();
    document.getElementById('askIn').value = 'yes';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await tick();
    assert.equal(searched.length, 1);
    assert.deepEqual([searched[0].dates.nights, searched[0].travelers.adults], [5, 3], 'the search runs with the confirmed brief');
    assert.equal(location.hash, '#/search');
    const shown = routeTestHtml({ data: DATA, backend }, '#/search', {});
    assert.match(shown, /3 adults/, 'the Searching screen\'s chips show the confirmed trip');
    const change = JSON.parse(sessionStorage.getItem('itinera.ask.changes')).at(-1);
    assert.deepEqual([change.kind, change.from_run], ['brief', RUN]);
    document.getElementById('askIn').value = 'go back to how it was';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await tick();
    assert.equal(location.hash, `#/trip/${RUN}`, 'the run before reopens from the store');
    assert.equal(searched.length, 1, 'no new search');
  } finally { dom.restore(); }
});

test('page: on a phone the handle is pinned while closed; the sheet keeps focus inside; an error puts the words back for Send', async () => {
  let n = 0;
  const backend = { ...localBackend(DATA), ask: async () => (++n === 1 ? { ok: false, status: 502, body: { reason: 'llm' } } : { ok: true, body: REPLY }) };
  const { dom } = page('#/', {}, backend);
  try {
    window.innerWidth = 375;
    askRoute();
    const handle = document.getElementById('askHandle');
    assert.equal(handle.hidden, false, 'the handle stays in view');
    handle.click();
    const panel = document.getElementById('askPanel');
    assert.ok(panel.classList.contains('asksheet'));
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(handle.hidden, true);
    const input = document.getElementById('askIn');
    input.value = 'Is Lisbon good for kids in winter?';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await tick();
    assert.match(panel.innerHTML, /The assistant didn't answer\./);
    assert.equal(input.value, 'Is Lisbon good for kids in winter?');
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await tick();
    assert.equal(n, 2);
    const log = document.getElementById('askLog').innerHTML;
    assert.equal((log.match(/class="askturn askme"/g) || []).length, 1, 'trying again adds no new history entry');
    assert.match(log, /AI answer/);
    const items = [...panel.querySelectorAll('button:not([disabled]), textarea:not([disabled])')];
    items.at(-1).focus();
    const ev = new Event('keydown', { key: 'Tab', bubbles: true });
    items.at(-1).dispatchEvent(ev);
    assert.equal(document.activeElement, items[0]);
    assert.ok(ev.defaultPrevented);
    panel.dispatchEvent(new Event('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(handle.hidden, false, 'closed again: the handle is back');
  } finally { dom.restore(); }
});

test('page: Ask is hidden off the four screens (How we pick)', () => {
  const { dom } = page('#/how', {});
  try {
    assert.equal(document.getElementById('askOpen').hidden, true);
    assert.equal(document.getElementById('askHandle').hidden, true);
    location.hash = '#/';
    askRoute();
    assert.equal(document.getElementById('askOpen').hidden, false);
  } finally { dom.restore(); }
});

// ---- Styles ----------------------------------------------------------------------------------------

test('styles: tokens only (contrast holds in light and dark), docked at 1100 px, a pinned handle above the bottom bars, fits 375 px', () => {
  const block = css.slice(css.indexOf('/* ---- Ask Itinera'));
  assert.doesNotMatch(block.replace(/rgba?\([^)]*\)/g, ''), /#[0-9a-f]{3,6}\b/i, 'no raw colours');
  assert.deepEqual(checkContrast(css).filter((r) => !r.ok), []);
  assert.match(block, /\.askp\.askdocked\{[^}]*position|\.askp\{position:fixed/);
  assert.match(block, /\.askp\.askdocked\{top:0;right:0;bottom:0;width:var\(--ask-w\)/);
  assert.match(block, /\.askp\.asksheet\{left:0;right:0;bottom:var\(--ask-kb,0px\)/);
  assert.match(block, /\.askhandle\{position:fixed;[^}]*bottom:calc\(var\(--ask-bar,0px\)/);
  assert.match(block, /min-height:44px/);
  assert.doesNotMatch(block, /askchip|askcard|askfup|askcite/, 'no chips or cards left');
  for (const m of block.matchAll(/(?<![-\w])(?:min-)?width:(\d+)px/g)) assert.ok(Number(m[1]) <= 375, m[0]);
  assert.match(block, /@media print\{\.askp,\.askbtn,\.askhandle\{display:none!important\}\}/);
});

test('undo after a reload: the swap is kept on the tab\'s stack as data, so "undo that" still puts the hotel back', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const plan = result.plans[0];
  let other = null;
  const sent = [];
  const answers = () => [
    { ok: true, body: { ...REPLY, actions: [{ type: 'choose', what: `Hotel: ${other.name}`, kind: 'hotel', id: other.id }] } },
    { ok: true, body: { ...REPLY, actions: [{ type: 'undo', what: `Undid: Hotel: ${other.name}` }] } },
  ];
  const backend = { ...localBackend(DATA), ask: async (b) => { sent.push(b); return answers()[sent.length - 1]; } };
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true }, backend);
  try {
    const before = askHooks().ctx().picked.hotel_id;
    other = result.staysFor(plan.flight).find((s) => s.id !== before && Number.isFinite(s.total));
    const send = async (text) => {
      if (document.getElementById('askPanel').hidden) document.getElementById('askOpen').click();
      document.getElementById('askIn').value = text;
      document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
      await tick();
    };
    await send('Use the second hotel instead');
    routeTestHtml({ data: DATA, backend }, location.hash, {});
    assert.equal(askHooks().ctx().picked.hotel_id, other.id);
    const kept = JSON.parse(sessionStorage.getItem('itinera.ask.changes'));
    assert.equal(kept.length, 1);
    assert.equal(kept[0].kind, 'swap');
    assert.equal(kept[0].revert.s, before, 'what was there before, as data');
    assert.equal(sent[0].changes.length, 0);
    // A reload: the chat starts again with nothing in memory; the stack is in the tab.
    askReset();
    startAsk({ backend, hooks: askHooks() });
    await send('Undo that');
    assert.equal(sent[1].changes.at(-1).kind, 'swap', 'the stack goes with the message');
    assert.equal(sent[1].changes.at(-1).revert, undefined, 'only what the server needs');
    routeTestHtml({ data: DATA, backend }, location.hash, {});
    assert.equal(askHooks().ctx().picked.hotel_id, before, 'the original hotel is back');
    assert.deepEqual(JSON.parse(sessionStorage.getItem('itinera.ask.changes')), []);
  } finally { dom.restore(); }
});

test('2-city: a filter from the chat sets every leg\'s and every city\'s list; undo puts the lists back', () => {
  const { brief, result } = twoCity();
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: brief.text, sample: true });
  try {
    const h = askHooks();
    const was = h.applyView({ flight_filters: ['nonstop'], hotel_filters: [], hotel_sort: 'rating', max_total_usd: -1 });
    assert.ok(was && was.lists, 'what was there before');
    const c = h.ctx();
    assert.deepEqual(c.picked.flight_filters, ['nonstop']);
    assert.equal(c.picked.hotel_sort, 'rating');
    const html = document.getElementById('app').innerHTML;
    assert.doesNotMatch(html, /undefined|\[object/);
    assert.ok(h.revert({ kind: 'filter', run_id: RUN, revert: was }));
    assert.deepEqual(h.ctx().picked.flight_filters || [], []);
    assert.equal(h.revert({ kind: 'filter', run_id: PREV, revert: was }), false, 'another run is left alone');
  } finally { dom.restore(); }
});
