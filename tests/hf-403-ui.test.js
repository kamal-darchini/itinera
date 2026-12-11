// HF-403 (live, rev 00194, 2026-11-22): every AI call from Cloud Run was refused (HTTP 403) for a few minutes
// and Kamal saw "AI is not responsive". When /api/ask fails, the chat says one calm line in the reply's place
// with a small Try again that sends the last words once more (no second history entry); the page and its
// buttons keep working; no waiting line is left behind. An answer that never comes ends on the client.
// tests/fake-dom.js stands in for the browser; ask() is a stub (no network, $0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAsk, askReset, ASK_COPY } from '../src/ui/chat.js';
import { LIMIT_COPY } from '../src/curation/limits.js';
import { routeTestHtml, askHooks, onePageTestStart } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { remoteBackend, ASK_CLIENT } from '../src/ui/backend-remote.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, LISBON_TEXT, LISBON_DATES, runSample } from './helpers.js';

const DATA = { config, places, airports, offers };
const RUN = '11111111-2222-4333-8444-555555555555';
const REPLY = { parts: [{ text: 'Not tight: 4 h 15 m at JFK.', source: 'our_data' }], cites: [], actions: [], proposal: null };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };

const FAILS = {
  '403 (the AI refused)': { ok: false, status: 502, body: { reason: 'llm' } },
  '5xx': { ok: false, status: 503, body: {} },
  'timeout on the client': { ok: false, status: 0, body: { reason: 'timeout' } },
};

const againBtn = () => document.querySelector('#askLog [data-askact="again"]');
const meTurns = () => document.querySelectorAll('#askLog .askme').length;

// ---- The Ask panel (flag off) --------------------------------------------------------------------

const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a><nav aria-label="Site"><a href="#/trips">Your trips</a></nav></header><main id="app"></main><div id="announce" aria-live="polite"></div>';
function panelPage(backend) {
  const dom = installFakeDom(PAGE);
  askReset();
  try {
    const env = { data: DATA, backend };
    routeTestHtml(env, '#/', {});
    startAsk({ backend, hooks: askHooks() });
    return dom;
  } catch (e) { dom.restore(); throw e; }
}

for (const [name, fail] of Object.entries(FAILS)) {
  test(`HF-403 panel · ${name}: one calm line with Try again in the reply's place, no waiting line; Try again sends the same words once more`, async () => {
    const sent = [];
    const backend = { ...localBackend(DATA), ask: async (body) => { sent.push(body.message); return sent.length === 1 ? fail : { ok: true, body: REPLY }; } };
    const dom = panelPage(backend);
    try {
      document.getElementById('askOpen').click();
      const input = document.getElementById('askIn');
      input.value = 'Is the layover tight?';
      document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
      await until(() => againBtn(), 'the Try again');
      const log = document.getElementById('askLog');
      assert.match(log.textContent, /The assistant didn't answer\.Your trip is safe\. Try again sends your message once more\./);
      assert.equal(log.querySelector('.askwait'), null, 'no waiting line left');
      assert.equal(log.querySelectorAll('button').length, 1, 'one small control');
      againBtn().click();
      await until(() => /AI answer/.test(document.getElementById('askLog').innerHTML), 'the answer');
      assert.deepEqual(sent, ['Is the layover tight?', 'Is the layover tight?']);
      assert.equal(meTurns(), 1, 'no second history entry');
      assert.equal(againBtn(), null, 'the line is gone with the answer');
      assert.equal(input.value, '', 'the box is empty again');
    } finally { dom.restore(); }
  });
}

test('HF-403 panel · Try again keeps new words the traveler typed in the box, and sends the last ones', async () => {
  const sent = [];
  const backend = { ...localBackend(DATA), ask: async (body) => { sent.push(body.message); return sent.length === 1 ? FAILS['403 (the AI refused)'] : { ok: true, body: REPLY }; } };
  const dom = panelPage(backend);
  try {
    document.getElementById('askOpen').click();
    const input = document.getElementById('askIn');
    input.value = 'Is the layover tight?';
    document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
    await until(() => againBtn(), 'the Try again');
    input.value = 'and the hotel?';
    againBtn().click();
    await until(() => sent.length === 2, 'sent again');
    assert.equal(sent[1], 'Is the layover tight?');
    assert.equal(input.value, 'and the hotel?', 'what they typed stays');
  } finally { dom.restore(); }
});

test('HF-403 panel · a limit or a pause has no Try again (it would not help)', async () => {
  for (const reason of ['ask_limit', 'paused']) {
    const backend = { ...localBackend(DATA), ask: async () => ({ ok: false, status: reason === 'paused' ? 503 : 429, body: { reason } }) };
    const dom = panelPage(backend);
    try {
      document.getElementById('askOpen').click();
      document.getElementById('askIn').value = 'hi';
      document.getElementById('askForm').dispatchEvent(new Event('submit', { bubbles: true }));
      await until(() => document.querySelector('#askLog .askstate'), reason);
      assert.equal(againBtn(), null, reason);
    } finally { dom.restore(); }
  }
});

// ---- The one page (flag on), on results: the line, Try again, and the page still works -----------

const OP_PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a><form class="signout"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';

test('HF-403 one page · on results a failed answer is one calm line with Try again; the page keeps working; Try again answers', async () => {
  const dom = installFakeDom(OP_PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const sent = [];
  const b = localBackend(DATA);
  b.ask = async (body) => { sent.push(body.message); return sent.length === 1 ? FAILS['403 (the AI refused)'] : { ok: true, body: { ...REPLY, tools: [] } }; };
  try {
    const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
    onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
    const box = document.getElementById('askIn');
    box.value = 'Is the layover tight?';
    const e = new Event('keydown', { bubbles: true });
    e.key = 'Enter';
    e.target = box;
    box.dispatchEvent(e);
    await until(() => againBtn(), 'the Try again');
    const log = document.getElementById('askLog');
    assert.match(log.textContent, new RegExp(LIMIT_COPY.ask_error.title.replace(/[.?]/g, '\\$&')));
    assert.equal(log.querySelector('.askwait'), null, 'no waiting line left');
    // The page's own buttons still work without the AI: the hotel step opens.
    const stepBtn = document.querySelector('#mixWrap [data-step]');
    if (stepBtn) { stepBtn.click(); await tick(); }
    assert.ok(document.getElementById('app').innerHTML.length > 0, 'the page is still drawn');
    againBtn().click();
    await until(() => sent.length === 2 && /Not tight/.test(document.getElementById('askLog').textContent), 'the answer');
    assert.deepEqual(sent, ['Is the layover tight?', 'Is the layover tight?']);
    assert.equal(document.querySelectorAll('#askLog .askme').length, 1, 'no second history entry');
    assert.equal(againBtn(), null);
  } finally { dom.restore(); }
});

// ---- The client: an answer that never comes ends as a failed answer (no spinner left) ------------

test('HF-403 client · /api/ask that never answers ends at ASK_CLIENT.ms as {ok:false, status 0, reason timeout}; offline still throws', async () => {
  const fetchWas = globalThis.fetch;
  const msWas = ASK_CLIENT.ms;
  ASK_CLIENT.ms = 30;
  try {
    globalThis.fetch = (url, init) => new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
    const be = remoteBackend({ sample: false, data: DATA });
    const t0 = Date.now();
    assert.deepEqual(await be.ask({ message: 'hi' }), { ok: false, status: 0, body: { reason: 'timeout' } });
    assert.ok(Date.now() - t0 < 2000);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(be.ask({ message: 'hi' }), /Failed to fetch/);
    globalThis.fetch = async () => ({ ok: false, status: 502, headers: { get: () => null }, json: async () => ({ reason: 'llm' }) });
    assert.deepEqual(await be.ask({ message: 'hi' }), { ok: false, status: 502, body: { reason: 'llm' } });
  } finally { globalThis.fetch = fetchWas; ASK_CLIENT.ms = msWas; }
});
