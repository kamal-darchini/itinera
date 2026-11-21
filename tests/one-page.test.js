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
function say(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  box.dispatchEvent(new Event('keydown', { key: 'Enter', bubbles: true }));
  // Enter on the composer (the hero or the docked chat) sends.
  const ev = new Event('keydown', { bubbles: true });
  void ev;
}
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
