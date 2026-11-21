// Ask Itinera (docs/specs/ask-itinera.md): the chat panel's markup, copy and wiring, and the
// page with it: Home and Plan draw without errors with the panel started, a reply shows
// "AI answer" and each part's source line, and a change card offers only what its cost allows.
// tests/fake-dom.js stands in for the browser; the backend's ask() is a stub (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  askPanelHtml, askLogHtml, askReplyHtml, askProposalHtml, askStateHtml, askRequest, askStatusFor, askTurnText, askKey,
  startAsk, askRoute, askReset, ASK_COPY, ASK_SOURCE_LINES, ASK_SEND,
} from '../src/ui/chat.js';
import { routeTestHtml, askHooks } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';
import { checkContrast } from '../scripts/contrast.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>';

const REPLY = {
  parts: [{ text: 'Not tight: 4 h 15 m at JFK.', source: 'our_data' }, { text: 'JFK is big; allow time to walk.', source: 'general' }],
  cites: [{ kind: 'flight', id: 'lis-aa-early', text: 'American · 7:00 am → 8:10 am · 1 stop · 4 h 15 m at JFK · $1,590', url: 'https://faresite.example/x', source: 'FareSite' }],
  proposal: null, follow_ups: ['Show nonstop flights'],
};
const PAID = { id: 'p1', kind: 'brief', cost: 'paid', chips: ['7 → 5 nights', '2 adults → 2 adults, 1 child (9)'], ops: [{ field: 'dates', value: { start: '2027-10-04', end: '2027-10-09' } }], searches_left: 63 };
const FREE = { id: 'p2', kind: 'filter', cost: 'free', chips: ['Hotels by price'], view: { flight_filters: [], hotel_filters: [], hotel_sort: 'price', max_total_usd: -1, flights: 3, hotels: 5 } };

// ---- Markup and copy ---------------------------------------------------------------------------

test('AC-C3: every reply shows "AI answer" and each part\'s source line; cited chips carry the code-built text and a "View on" link', () => {
  const html = askReplyHtml({ role: 'itinera', ...REPLY }, 1);
  assert.match(html, /<p class="asklbl">AI answer<\/p>/);
  assert.equal((html.match(/class="asksrc"/g) || []).length, 2);
  assert.match(html, /From the offers/);
  assert.match(html, /General knowledge, check before you rely on it/);
  assert.match(html, /American · 7:00 am → 8:10 am · 1 stop · 4 h 15 m at JFK · \$1,590/);
  assert.match(html, /<a class="ul" href="https:\/\/faresite\.example\/x" target="_blank" rel="noopener">View on FareSite<\/a>/);
  assert.match(html, /data-askfill="Show nonstop flights"/);
  assert.deepEqual(Object.keys(ASK_SOURCE_LINES), ['our_data', 'listing', 'guide', 'general', 'missing']);
});

test('change cards: free shows Show these (then Undo); paid says it uses a search, with Search again · Edit trip first · Not now', () => {
  const free = askProposalHtml(FREE, '', 3, 'plans');
  assert.match(free, /Hotels by price/);
  assert.match(free, /data-askact="show"[^>]*>Show these</);
  assert.doesNotMatch(free, /Search again|today's searches/);
  assert.match(askProposalHtml(FREE, 'shown', 3, 'plans'), /Shown on the page\. <button class="ul" type="button" data-askact="undo" data-askturn="3">Undo<\/button>/);
  const paid = askProposalHtml(PAID, '', 4, 'plans');
  assert.match(paid, /This uses one of today&#39;s searches\. 63 left today\./);
  assert.match(paid, />Search again<\/button><button class="btn sm ghost"[^>]*>Edit trip first<\/button><button class="ul"[^>]*>Not now</);
  assert.equal((paid.match(/<li class="askchip">/g) || []).length, 2);
  const trip = askProposalHtml({ ...PAID, cost: 'free' }, '', 5, 'trip');
  assert.match(trip, /data-askact="apply"[^>]*>Apply</);
  assert.match(trip, /Find plans then searches as usual/);
});

test('states: error with Try again, offline, the daily limit, the kill switch and the prototype\'s live-only note', () => {
  assert.match(askStateHtml('error'), /We couldn&#39;t answer that just now\.[\s\S]*data-askact="again">Try again/);
  assert.match(askStateHtml('offline'), /We couldn&#39;t reach Itinera\. Check your connection, then Try again\./);
  const limit = askStateHtml('limit');
  for (const l of ASK_COPY.limit) assert.ok(limit.includes(l.replace(/'/g, '&#39;')), l);
  assert.match(askStateHtml('paused'), /Ask is paused\.[\s\S]*Your trip is still here\./);
  assert.match(askPanelHtml({ turns: [] }, { live: false }), /Ask works on the live app\./);
  assert.doesNotMatch(askPanelHtml({ turns: [] }, { live: false }), /<textarea/);
  assert.equal(askStatusFor({ ok: false, body: { reason: 'ask_limit' } }), 'limit');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'llm_cap' } }), 'limit');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'paused' } }), 'paused');
  assert.equal(askStatusFor({ ok: false, body: { reason: 'llm' } }), 'error');
  assert.equal(askStatusFor({ offline: true }), 'offline');
  // Itinera's voice: no exclamation marks anywhere in the panel's copy.
  assert.doesNotMatch(JSON.stringify(ASK_COPY) + JSON.stringify(ASK_SOURCE_LINES), /!/);
});

test('the request: Home and Check your trip send their brief, Plans and Plan only the run id; 6 turns at most', () => {
  const turns = Array.from({ length: 9 }, (_, i) => (i % 2 ? { role: 'itinera', parts: [{ text: `a${i}`, source: 'general' }], proposal: i === 7 ? PAID : null, state: i === 7 ? 'dismissed' : '' } : { role: 'traveler', text: `q${i}` }));
  const home = askRequest({ screen: 'trip', runId: null, brief: { text: 'x' }, picked: {} }, turns, 'hi', [], '2026-11-21');
  assert.deepEqual(home.brief, { text: 'x' });
  assert.equal(home.run_id, undefined);
  assert.equal(home.turns.length, ASK_SEND);
  const plans = askRequest({ screen: 'plans', runId: RUN, brief: { text: 'x' }, picked: { flight_id: 'lis-ua' } }, turns, 'hi', [], '2026-11-21');
  assert.equal(plans.brief, undefined);
  assert.equal(plans.run_id, RUN);
  assert.deepEqual(plans.picked, { flight_id: 'lis-ua' });
  assert.match(askTurnText(turns[7]), /\[proposed: 7 → 5 nights; 2 adults → 2 adults, 1 child \(9\), dismissed\]/);
  assert.equal(askKey(null), 'itinera.ask.home');
  assert.equal(askKey(RUN), `itinera.ask.${RUN}`);
});

test('the log: the traveler right, replies left, the waiting line while a tool runs', () => {
  const html = askLogHtml({ turns: [{ role: 'traveler', text: 'Is it <tight>?' }], pending: true });
  assert.match(html, /<div class="askturn askme"><p>Is it &lt;tight&gt;\?<\/p><\/div>/);
  assert.match(html, /<p class="askwait" role="status">Reading this page…<\/p>/);
});

// ---- The page with the panel --------------------------------------------------------------------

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

test('page: Home draws without errors with Ask in the site header; the prototype shows the live-only note', () => {
  const { html, dom } = page('#/', {});
  try {
    assert.match(html, /<textarea id="t1"/);
    const btn = document.getElementById('askOpen');
    assert.ok(btn && !btn.hidden);
    assert.equal(document.querySelector('header.site nav').firstElementChild.id, 'askOpen', 'Ask comes first in the header');
    btn.click();
    const panel = document.getElementById('askPanel');
    assert.equal(panel.hidden, false);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.match(panel.innerHTML, /Ask works on the live app\./);
    // Esc closes and gives focus back to Ask.
    panel.dispatchEvent(new Event('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(panel.hidden, true);
    assert.equal(document.activeElement, btn);
  } finally { dom.restore(); }
});

test('page: Plan draws without errors; a message sends the run id and shows the reply with its sources (docked at 1280 px)', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const sent = [];
  const backend = { ...localBackend(DATA), ask: async (b) => { sent.push(b); return { ok: true, body: { ...REPLY, proposal: PAID } }; } };
  const { html, dom } = page(`#/trip/${RUN}/plan/cheapest`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true }, backend);
  try {
    assert.match(html, /<h3/);
    assert.doesNotMatch(html, /undefined|\[object/);
    document.getElementById('askOpen').click();
    const panel = document.getElementById('askPanel');
    assert.ok(panel.classList.contains('askdocked'));
    assert.equal(panel.getAttribute('role'), 'complementary');
    assert.ok(document.body.classList.contains('askdock'), 'the page takes the margin');
    const input = document.getElementById('askIn');
    assert.equal(document.activeElement, input);
    input.value = 'Is the JFK connection tight?';
    // Shift+Enter is a new line (no send); Enter sends.
    input.dispatchEvent(new Event('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    assert.equal(sent.length, 0);
    input.dispatchEvent(new Event('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].screen, 'plan');
    assert.equal(sent[0].run_id, RUN);
    assert.equal(sent[0].picked.plan_key, 'cheapest');
    assert.equal(sent[0].brief, undefined);
    const log = document.getElementById('askLog').innerHTML;
    assert.match(log, /askme"><p>Is the JFK connection tight\?/);
    assert.match(log, /AI answer/);
    assert.match(log, /From the offers/);
    assert.match(log, /This uses one of today's searches\./);
    // A follow-up chip fills the input and sends nothing.
    document.querySelector('[data-askfill]').click();
    assert.equal(input.value, 'Show nonstop flights');
    assert.equal(sent.length, 1);
    // Not now leaves the trip as it was.
    document.querySelector('[data-askact="dismiss"]').click();
    assert.match(document.getElementById('askLog').innerHTML, /Left as it was\./);
    // The thread is kept in this tab for the run.
    assert.equal(JSON.parse(sessionStorage.getItem(`itinera.ask.${RUN}`)).length, 2);
  } finally { dom.restore(); }
});

test('page: Edit trip first puts the changed trip on Check your trip, with no search', async () => {
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  let searched = 0;
  const backend = { ...localBackend(DATA), search: async () => { searched += 1; return { blocked: true, message: 'x' }; }, ask: async () => ({ ok: true, body: { ...REPLY, proposal: { ...PAID, ops: [{ field: 'dates', value: { start: brief.dates.start, end: '2027-10-09' } }] } } }) };
  const { dom } = page(`#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true }, backend);
  try {
    document.getElementById('askOpen').click();
    document.getElementById('askIn').value = 'Make it 5 nights';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    document.querySelector('[data-askact="edit"]').click();
    assert.equal(location.hash, '#/trip');
    assert.equal(searched, 0);
    assert.equal(askHooks().ctx().brief.dates.end, '2027-10-09');
  } finally { dom.restore(); }
});

test('page: a phone gets a modal sheet that keeps focus inside; an error offers Try again with the same message', async () => {
  let n = 0;
  const backend = { ...localBackend(DATA), ask: async () => (++n === 1 ? { ok: false, status: 502, body: { reason: 'llm' } } : { ok: true, body: REPLY }) };
  const { dom } = page('#/', {}, backend);
  try {
    window.innerWidth = 375;
    document.getElementById('askOpen').click();
    const panel = document.getElementById('askPanel');
    assert.ok(panel.classList.contains('asksheet'));
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(document.body.classList.contains('askdock'), false);
    document.getElementById('askIn').value = 'Is Lisbon good for kids in winter?';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    assert.match(panel.innerHTML, /We couldn't answer that just now\./);
    document.querySelector('[data-askact="again"]').click();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(n, 2);
    const log = document.getElementById('askLog').innerHTML;
    assert.equal((log.match(/class="askturn askme"/g) || []).length, 1, 'Try again adds no new history entry');
    assert.match(log, /AI answer/);
    // Tab from the last control wraps to the first (the sheet traps focus).
    const items = [...panel.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled])')];
    items.at(-1).focus();
    const ev = new Event('keydown', { key: 'Tab', bubbles: true });
    items.at(-1).dispatchEvent(ev);
    assert.equal(document.activeElement, items[0]);
    assert.ok(ev.defaultPrevented);
  } finally { dom.restore(); }
});

test('page: Ask is hidden off the four screens (How we pick)', () => {
  const { dom } = page('#/how', {});
  try {
    assert.equal(document.getElementById('askOpen').hidden, true);
    location.hash = '#/';
    askRoute();
    assert.equal(document.getElementById('askOpen').hidden, false);
  } finally { dom.restore(); }
});

// ---- Styles: contrast, scale, phone width --------------------------------------------------------

test('styles: the panel uses only the colour tokens (contrast holds in light and dark), docks at 1100 px and fits a 375 px phone', () => {
  const block = css.slice(css.indexOf('/* ---- Ask Itinera'));
  assert.ok(block.length > 500);
  assert.doesNotMatch(block.replace(/rgba?\([^)]*\)/g, ''), /#[0-9a-f]{3,6}\b/i, 'no raw colours');
  assert.deepEqual(checkContrast(css).filter((r) => !r.ok), []);
  assert.match(block, /\.askp\.askdocked\{[^}]*width:var\(--ask-w\)/);
  assert.match(block, /\.askp\.asksheet\{left:0;right:0;[^}]*height:88dvh/);
  assert.match(block, /min-height:44px/);
  // Nothing in the block has a fixed width wider than a 375 px phone except the docked panel (≥ 1100 px only).
  for (const m of block.matchAll(/(?<![-\w])(?:min-)?width:(\d+)px/g)) assert.ok(Number(m[1]) <= 375, m[0]);
  assert.match(block, /@media print\{\.askp,\.askbtn\{display:none!important\}\}/);
});
