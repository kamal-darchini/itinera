// Roadmap 13 (accessibility and keyboard pass, docs/design/accessibility.md): the AI's popup gives focus back however
// it closes, a chat reply is said once by the live region, the trip page has a level-1 heading, icon buttons are
// named, and buttons are named by their own words (WCAG 2.5.3). The rest of the keyboard work (#21) is in
// keyboard-contrast.test.js; the browser check is scripts/a11y-axe.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart, opAskHooks } from '../src/ui/app.js';
import { askReset, askReplySpeech } from '../src/ui/chat.js';
import { ideasStripHtml, ideasBoardHtml, cleanIdeas } from '../src/ui/discover.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><footer class="foot opfoot"></footer><div class="srlive" id="announce" aria-live="polite"></div>';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
let runs = 0;
const nextRun = () => `13131313-2222-4333-8444-${String(++runs).padStart(12, '0')}`;
const SF = { what: 'flights', source: 'Ignav', reason: 'timeout', airport: { airport: 'LIS', city: 'Lisbon' }, options: [{ airport: 'OPO', city: 'Porto', country: 'PT', tz: 'Europe/Lisbon', lat: 41.2481, lng: -8.6814, minutes: 180, mode: 'train' }], ask: { line: 'The Lisbon search timed out. Search Porto instead?', ask_as: 'popup' } };

/** A trip whose search fails with a question the AI asked as a popup (as in stuck-2.test.js); later searches hang. */
async function popupTrip() {
  const dom = installFakeDom(PAGE);
  askReset();
  window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const s = runSample(LISBON_TEXT, LISBON_DATES);
  let n = 0;
  b.search = () => (++n === 1 ? Promise.resolve({ runId: nextRun(), result: { ...s.result, plans: [], search_failed: SF }, sample: true, now: NOW }) : new Promise(() => {}));
  b.ask = async () => ({ ok: true, body: { parts: [{ text: 'Porto has a good airport. Want me to search it?', source: 'trip' }], cites: [], actions: [], proposal: null, tools: [] } });
  const { OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', { brief: s.brief, now: NOW, text: LISBON_TEXT, sample: true });
  OP.ready = true;
  opAskHooks().searchWith([], 'Find plans', false);
  await until(() => document.getElementById('aqDlg'), 'the popup');
  return dom;
}
const inDialog = (el) => Boolean(el && el.closest && el.closest('#aqDlg'));
const onPage = (el) => Boolean(el && el !== document.body && el.closest && el.closest('body'));

test('ask popup: opens with focus on its first answer; Esc gives focus back to the page, never to the top', async () => {
  const dom = await popupTrip();
  try {
    const dlg = document.getElementById('aqDlg');
    assert.equal(dlg.getAttribute('aria-labelledby'), 'aqTitle');
    assert.ok(dlg.hasAttribute('open'), 'shown as a modal dialog (the browser keeps Tab inside)');
    assert.ok(inDialog(document.activeElement) && document.activeElement.hasAttribute('data-aqopt'), 'focus moved in: the first answer');
    const cancel = new Event('cancel');
    dlg.dispatchEvent(cancel); // what Esc fires on a modal <dialog>
    assert.equal(document.getElementById('aqDlg'), null, 'Esc closed it');
    assert.ok(onPage(document.activeElement) && !inDialog(document.activeElement), 'focus is back on a control on the page');
  } finally { dom.restore(); }
});

test('ask popup: a tapped answer or typed words close it with focus back on the page (it used to fall to the top)', async () => {
  for (const how of ['tap', 'words']) {
    const dom = await popupTrip();
    try {
      const dlg = document.getElementById('aqDlg');
      if (how === 'tap') dlg.querySelector('[data-aqopt]').click();
      else {
        dlg.querySelector('[data-aqfree]').value = 'Try Porto';
        dlg.querySelector('[data-aqform]').dispatchEvent(new Event('submit'));
      }
      assert.equal(document.getElementById('aqDlg'), null, `${how}: closed`);
      assert.ok(onPage(document.activeElement) && !inDialog(document.activeElement), `${how}: focus is on the page, not in the closed dialog`);
    } finally { await tick(120); dom.restore(); } // the reply to the typed words lands first
  }
});

test('chat: a reply is said once by the polite live region (its words, not the page notes); long ones are cut', async () => {
  assert.equal(askReplySpeech([{ text: 'Porto works.', source: 'trip' }, { text: '2 searches left today', source: 'note' }]), 'Porto works.');
  assert.equal(askReplySpeech([]), '');
  const long = askReplySpeech([{ text: 'word '.repeat(200), source: 'trip' }]);
  assert.ok(long.length <= 400 && long.endsWith('…'), 'cut at a word, about 400 characters');
  const dom = await popupTrip();
  try {
    document.getElementById('aqDlg').dispatchEvent(new Event('cancel'));
    const box = document.getElementById('askIn');
    box.value = 'what about Porto?';
    const e = new Event('keydown', { bubbles: true });
    e.key = 'Enter';
    e.target = box;
    box.dispatchEvent(e);
    await until(() => document.getElementById('announce').textContent === 'Itinera: Porto has a good airport. Want me to search it?', 'the reply said');
  } finally { await tick(60); dom.restore(); }
});

test('trip page: a level-1 heading for screen readers while Home\'s hero is hidden', async () => {
  const dom = await popupTrip();
  try {
    const h = document.getElementById('opTripH1');
    assert.equal(h.localName, 'h1');
    assert.ok(h.classList.contains('sr'), 'visually hidden: the look is unchanged');
    assert.equal(h.hidden, false);
    assert.equal(document.getElementById('opHero').hidden, true);
  } finally { dom.restore(); }
});

test('icon buttons: every button drawn without words of its own carries a name (aria-label, aria-labelledby or title)', () => {
  const bad = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'src/ui')).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'src/ui', f), 'utf8');
    for (const m of src.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
      const [, attrs, body] = m;
      if (body.length > 1500 || /aria-label(ledby)?=|title=/.test(attrs) || /id="opThemeBtn"/.test(attrs)) continue; // the theme switch is named as it is drawn
      const words = body.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<span[^>]*aria-hidden="true"[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
      if (/\$\{/.test(words)) continue; // words from data
      if (!words.replace(/&[a-z]+;|&#\d+;/g, '').replace(/[×↑→←‹›↗·\s]/g, '')) bad.push(`${f}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('label in name (WCAG 2.5.3): idea tiles and Plan this are named by the words on them, not an aria-label', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo/samples.json'), 'utf8')).ideas;
  const ideas = cleanIdeas(raw) || raw;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const strip = ideasStripHtml(ideas, esc);
  const board = ideasBoardHtml(ideas, esc);
  for (const html of [strip, board]) {
    const picks = [...html.matchAll(/<button type="button" class="[^"]*" data-dpick="[^"]+"([^>]*)>/g)];
    assert.ok(picks.length >= 2);
    for (const p of picks) assert.doesNotMatch(p[1], /aria-label/);
  }
  assert.match(strip, /<span class="vlab">[^<]+<\/span><span class="sr">, <\/span><span class="vsub">/);
  assert.match(board, /data-dpick="[^"]+">Plan this<span aria-hidden="true"> →<\/span><span class="sr">: [^<]+<\/span><\/button>/);
});

test('keyboard: the hidden Compare box is hidden by a clip, so Tab from a card can land on it (visibility:hidden dropped focus to the page)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.op \.mgrid \.mcmpc,\.op \.mgrid \.mcmpdot\{clip-path:inset\(50%\)\}/);
  assert.doesNotMatch(css, /\.mcmpc[^{]*\{[^}]*visibility:hidden/);
});

test('landmarks: the sample bar sits in a named landmark on every page that draws it', () => {
  for (const f of ['app/page.tsx', 'app/sample/page.tsx', 'src/ui/template.html']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const bars = [...src.matchAll(/<p class(?:Name)?="samplebar"([^>]*)>/g)];
    assert.ok(bars.length >= 1, f);
    for (const b of bars) assert.match(b[1], /role="complementary" aria-label="About the prices"/, f);
  }
});
