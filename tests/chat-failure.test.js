// Rev 00281 (Kamal, live): on Home, a timed-out chat answer re-read the last message alone and the chat restarted at
// "Where do you want to go?". A failed or slow answer now keeps the conversation and the trip as they were, shows the
// designed failure state (src/curation/limits.js), and its Try again sends the same words once more. Drawn in
// tests/fake-dom.js with the local backend and a scripted ask() (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers } from './helpers.js';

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
const Q1 = 'Which part of Scotland: Edinburgh, Glasgow, the Highlands or the Isle of Skye? And how many nights in August?';
const Q2 = 'The Highlands is too broad for one airport. Would you like to fly into Inverness, or Glasgow or Edinburgh and travel north from there?';
const A3 = 'Inverness is in the Highlands, the closest of the three. How many nights in August?';

function start(third) {
  installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const reads = [];
  const asks = [];
  const read = b.read.bind(b);
  b.read = (text, today) => { reads.push(text); return read(text, today); };
  const ok = (text) => ({ ok: true, body: { parts: [{ text, source: 'trip' }], cites: [], actions: [], proposal: null, tools: [], heard: 'question' } });
  b.ask = async (body) => {
    asks.push(body);
    if (asks.length === 1) return ok(Q1);
    if (asks.length === 2) return ok(Q2);
    if (asks.length === 3) return third;
    return ok(A3);
  };
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  return { reads, asks };
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const chat = () => document.getElementById('askLog').textContent;

for (const [name, third] of [
  ['a timeout', { ok: false, status: 0, body: { reason: 'timeout' } }],
  ['a failed answer (502)', { ok: false, status: 502, body: { reason: 'llm' } }],
]) {
  test(`${name} on Home keeps the conversation, shows the failure state, never re-reads the last message; Try again answers`, async () => {
    const { reads, asks } = start(third);
    send('from seattle to scotland, auguest');
    await until(() => chat().includes('Which part of Scotland'), 'turn 1');
    send('Highlands');
    await until(() => chat().includes('too broad for one airport'), 'turn 2');
    send('WHICH ONE IS CLOSER TO HIGHLANDS?');
    await until(() => asks.length === 3 && /didn.t answer/.test(chat()), 'the failure state');
    assert.deepEqual(reads, [], 'nothing is read as a new trip');
    assert.doesNotMatch(chat(), /Where do you want to go/);
    assert.match(chat(), /Which part of Scotland/);
    assert.match(chat(), /too broad for one airport/);
    assert.match(chat(), /Your trip is safe/);
    // The third message went with the whole conversation so far.
    assert.deepEqual(asks[2].turns.map((t) => t.text).slice(0, 4), ['from seattle to scotland, auguest', Q1, 'Highlands', Q2]);
    const again = document.querySelector('[data-askact="again"]');
    assert.ok(again, 'Try again is there');
    again.click();
    await until(() => chat().includes('Inverness is in the Highlands'), 'the answer after Try again');
    assert.equal(asks[3].message, 'WHICH ONE IS CLOSER TO HIGHLANDS?');
    assert.equal((chat().match(/WHICH ONE IS CLOSER/g) || []).length, 1, 'no second copy of the message');
    assert.deepEqual(reads, []);
  });
}
