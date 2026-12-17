// GRID-1 (decision 105, Kamal 2026-11-23), drawn in tests/fake-dom.js with the local backend (sample data, no call):
//   "keep 3 hotels in each row, make them wider to fill out the space" and the same count in every tab: one CSS rule,
//   exactly 3 a row on every desktop (≥ 1024 px) for every hotel and flight grid, never 4;
//   "how can I star a hotel …?": the star is a light chip on the photo (contrast ≥ 3:1 over any photo, light and dark),
//   with its words in the tooltip; a category with no hotel isn't drawn; a starred hotel not returned: "Not available today";
//   "once user clicks on a hotel, every group they click should start with the selected hotel": the chosen hotel leads
//   every tab and the AI's groups ("Your pick" where it isn't a member); a tapped card never jumps under the finger;
//   the chat's choice leads at once;
//   decision 106: the chat is told to be as brief as possible (the cached prefix stays flat).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { askSystemPrompt, askTools } from '../lib/ask/schema.ts';
import { estTokens } from '../lib/ask/snapshot.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const css = fs.readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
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
const tabs = () => [...document.querySelectorAll('#mixWrap [data-cats="mixh"] [role="tab"]')];
const cards = () => [...document.querySelectorAll('#mixh_catp .mgrid .hcard')].filter((c) => !c.closest('[hidden]'));
const idOf = (c) => c.dataset.ref.replace(/^hotel:/, '');
const labsOf = (c) => [...c.querySelectorAll('.plab')].map((x) => x.textContent);
const tab = (key) => { const t = tabs().find((x) => x.dataset.cat === `mixh|${key}`); assert.ok(t, `a ${key} tab`); t.click(); };
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
function start(o = {}) {
  installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  const asks = [];
  if (o.script) b.ask = async (body) => { asks.push(body); const s = o.script(body, asks.length - 1); return { ok: true, body: { parts: [{ text: s.text, source: 'trip' }], cites: [], actions: s.actions || [], proposal: null, tools: [], heard: 'change' } }; };
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  if (o.arrange) made.result.arrange = o.arrange(made.result);
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  return { S, OP, asks, made };
}
function toHotels() {
  const bar = document.getElementById('mixReview');
  assert.match(bar.textContent, /Continue to the .* hotel/);
  bar.click();
}
/** A tap on the card (its label): chooses it and stays on the step (Choose moves on). */
function tapCard(c) {
  const r = c.querySelector('.mradio');
  r.checked = true;
  r.dispatchEvent(new Event('change', { bubbles: true }));
}

test('GRID-1 grid: every hotel and flight grid is exactly 3 a row from 1024 px, in every tab, group and step; never 4', () => {
  const block = css.slice(css.indexOf('/* ---- GRID-1 (decision 105'));
  assert.match(block, /@media \(min-width:64em\)\{\n {2}\.mgrid\.mflights,\.mgrid\.mhotels,\.op \.mgrid\.mflights,\.op \.mgrid\.mhotels,\.mcatp \.mgrid\.mhotels,\.op \.mcatp \.mgrid\.mhotels\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
  assert.doesNotMatch(css, /(mhotels|mflights)\{grid-template-columns:repeat\(4,/, 'no 4-a-row hotel or flight grid (the category panel had one from 62rem)');
  // The 3-a-row rule is the last word on the grids: no later rule sets their columns again.
  const after = block.slice(block.indexOf('repeat(3,minmax(0,1fr))') + 10);
  assert.doesNotMatch(after, /\.mgrid[^{]*\{[^}]*grid-template-columns/);
  // A narrow third (1024–1280 with the chat) tightens inside instead of dropping to 2: the price under the name.
  assert.match(block, /@container mgrid \(max-width:44rem\)\{[\s\S]*\.op \.mgrid \.mtop\{flex-direction:column;align-items:flex-start;gap:0\}/);
  assert.match(block, /\.op \.mgrid\{container:mgrid \/ inline-size\}/);
});

test('GRID-1 star: a light chip on the photo, a drawn star, ≥ 3:1 over a black or a white photo in every theme; 44 px; its words in the tooltip', () => {
  const tok = (n) => { const m = new RegExp(`--${n}:(#[0-9A-Fa-f]{6})`).exec(css); assert.ok(m, n); return m[1]; };
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const cr = (a, b) => { const x = L(a); const y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const chip = rgb(tok('chip'));
  // The chip is 92% of --chip over the photo: the worst cases are a black and a white photo.
  const over = (bg) => chip.map((v, i) => v * 0.92 + bg[i] * 0.08);
  const worst = (ink) => Math.min(cr(rgb(ink), over([0, 0, 0])), cr(rgb(ink), over([255, 255, 255])));
  assert.ok(worst(tok('chip-ink')) >= 7, `the star at rest ${worst(tok('chip-ink')).toFixed(2)}:1`);
  for (const t of ['classic', 'coastal', 'alpine', 'desert', 'city']) assert.ok(worst(tok(`chip-on-${t}`)) >= 4.5, `${t} starred ${worst(tok(`chip-on-${t}`)).toFixed(2)}:1`);
  // The chip's colours are not redefined for dark mode: a photo isn't themed.
  const dark = css.slice(css.indexOf('[data-theme="dark"]{'), css.indexOf('}', css.indexOf('[data-theme="dark"]{')));
  assert.doesNotMatch(dark, /--chip/);
  assert.match(css, /\.hstarc\{--chip-on:var\(--chip-on-classic\);--terra:var\(--chip-on\);position:absolute;[^}]*width:44px;height:44px;[^}]*filter:drop-shadow/);
  assert.match(css, /\.hstv\{[^}]*background:color-mix\(in srgb,var\(--chip\) 92%,transparent\)/);
  assert.match(css, /\.hstarc:hover \.hstv,\.hstarc:focus-visible \.hstv\{clip-path:inset\(0 round 16px\)/, 'the word opens on hover and focus (a clip: nothing moves)');
  assert.match(css, /\.hstarc:focus-visible \.hstv\{outline:2px solid var\(--terra\);outline-offset:-2px\}/, 'the one focus ring, inside the chip');
  const x = start();
  return (async () => {
    await tick();
    toHotels();
    const s = cards()[0].querySelector('.hstarc');
    assert.equal(s.getAttribute('title'), 'Star to see it first next time you search Lisbon');
    assert.match(s.getAttribute('aria-label'), /^Star: /);
    assert.ok(s.querySelector('svg.hsti path[fill="none"]'), 'an outlined star');
    assert.equal(s.querySelector('.hstl').textContent, 'Star');
    s.click();
    await tick(5);
    const on = cards()[0].querySelector('.hstarc');
    assert.equal(on.getAttribute('aria-pressed'), 'true');
    assert.ok(on.querySelector('svg.hsti path[fill="currentColor"]'), 'a filled star');
    assert.equal(on.querySelector('.hstl').textContent, 'Starred');
    assert.ok(x.S);
  })();
});

test('GRID-1 the chosen hotel leads: a tapped card stays put; every other tab starts with it ("Your pick" where it isn\'t one); back on the tab, it leads there too', async () => {
  start();
  await tick();
  toHotels();
  const keys = tabs().map((t) => t.dataset.cat.split('|')[1]);
  assert.ok(keys.length >= 3, keys.join(','));
  assert.ok(tabs().every((t) => !/· 0$/.test(t.textContent.trim())), 'no empty tab');
  const count = (k) => Number((tabs().find((x) => x.dataset.cat === `mixh|${k}`).textContent.match(/· (\d+)/) || [])[1] || 0);
  const other = keys.filter((k) => k !== 'rec' && k !== 'starred').sort((a, b) => count(b) - count(a))[0];
  tab(other);
  const before = cards().map(idOf);
  assert.ok(before.length >= 2, `${other}: ${before.length} cards`);
  const at = before.length - 1; // not the first card
  const pick = before[at];
  tapCard(cards()[at]);
  await tick(5);
  assert.deepEqual(cards().map(idOf), before, 'the tab on screen keeps its order (no card jumps under the finger)');
  assert.ok(cards()[at].classList.contains('sel'));
  for (const k of keys.filter((x) => x !== other)) {
    tab(k);
    const c = cards();
    assert.equal(idOf(c[0]), pick, `${k} starts with the chosen hotel`);
    assert.ok(c[0].classList.contains('sel'), `${k}: it is the chosen card`);
    assert.equal(c.filter((x) => idOf(x) === pick).length, 1, `${k}: once`);
    assert.ok(c[0].querySelector('.opchoose[aria-pressed="true"]'), `${k}: its button says Chosen`);
  }
  tab(other);
  assert.equal(idOf(cards()[0]), pick, 'back on its own tab, it leads there too');
  // A hotel not otherwise in a tab carries "Your pick".
  const marked = keys.map((k) => { tab(k); return labsOf(cards()[0]).includes('Your pick'); });
  assert.ok(marked.some(Boolean) || keys.length === 1, 'somewhere it is not a member, it says "Your pick"');
});

test('GRID-1 the chat chooses a hotel: it leads the tab on screen at once and every other tab', async () => {
  let want = null;
  start({ script: () => ({ text: 'Chose it.', actions: [{ type: 'choose', kind: 'hotel', id: want }] }) });
  await tick();
  toHotels();
  tab('rec');
  const ids = cards().map(idOf);
  want = ids[ids.length - 1];
  assert.notEqual(ids[0], want);
  send('choose the last one');
  await until(() => cards()[0] && idOf(cards()[0]) === want, 'the chat\'s hotel first');
  assert.ok(cards()[0].classList.contains('sel'));
  for (const t of tabs()) { t.click(); assert.equal(idOf(cards()[0]), want, t.textContent.trim()); }
});

test('GRID-1 an AI arrangement that folds the chosen hotel\'s group: the pick still leads Recommended, in its first (open) group', async () => {
  const fold = (result) => {
    const ids = [...new Set((result.stays || result.hotels || []).map((s) => s.id))];
    return { steps: { 'hotels-lisbon': { group_by: 'none', groups: [{ title: 'Close in', basis: 'any', ids: ids.slice(0, 1), fold: false, size: 'regular' }, { title: 'Others', basis: 'any', ids: ids.slice(1, 6), fold: true, size: 'regular' }], featured: [], rest: 'fold', by: 'ai' } } };
  };
  start({ arrange: fold });
  await tick();
  toHotels();
  // Choose a hotel from another tab, then open Recommended.
  const other = tabs().map((t) => t.dataset.cat.split('|')[1]).find((k) => k !== 'rec');
  tab(other);
  const pick = idOf(cards()[cards().length - 1]);
  tapCard(cards()[cards().length - 1]);
  await tick(5);
  tab('rec');
  const c = cards();
  assert.equal(idOf(c[0]), pick, 'the pick is the first card of Recommended');
  assert.ok(!c[0].closest('[hidden]') && !c[0].closest('.mgfolded'), 'in an open group');
});

test('GRID-1 the chat (decision 106): as few words as possible; the cached prefix stays flat', () => {
  for (const p of [askSystemPrompt(), askSystemPrompt({ onePage: true })]) {
    // Kamal's chat-rules review (2026-12-16): short by default, but every reading of their words is said (#57); no ban on tap choices.
    assert.match(p, /6\. Short by default: a sentence or two; never repeat what the page or they said; no preamble \("I'm on it"\) or recap unless asked; lists only to compare\. Always say what you read or assumed from their words/);
    assert.doesNotMatch(p, /no options to tap/);
    assert.match(p, /5\. When you are unsure what they mean, ask one short question\./);
  }
  assert.ok(estTokens({ system: askSystemPrompt(), tools: askTools() }) < 4000);
});
