// Roadmap #21 (keyboard part; Kamal dropped the screen-reader part): one visible focus ring,
// pop-ups that keep focus inside / close on Esc / give focus back, WCAG contrast for the colour
// tokens in light and dark, and type that follows the browser's text size (200% text zoom).
// Source and markup checks only: no DOM, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { trapNext } from '../src/ui/app.js';
import { checkContrast, contrastRatio, readTokens, blend, placeholderAlpha } from '../scripts/contrast.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of a top-level function in app.js (up to the next line that starts with "}"). */
function fn(name) {
  const at = app.search(new RegExp(`\\nfunction ${name}\\(`));
  assert.ok(at >= 0, `function ${name}`);
  return app.slice(at, app.indexOf('\n}\n', at) + 2);
}

// ---- Contrast -------------------------------------------------------------------------------

test('contrast: the WCAG formula (black on white 21:1, a colour on itself 1:1, opacity blends)', () => {
  assert.equal(contrastRatio('#000000', '#FFFFFF').toFixed(2), '21.00');
  assert.equal(contrastRatio('#666662', '#666662'), 1);
  assert.equal(blend('#000000', '#FFFFFF', 0.5), '#808080');
});

test('contrast: tokens are read from styles.css, dark over light, aliases resolved', () => {
  const t = readTokens(css);
  assert.equal(t.light.fill, t.light.bg); // --fill:var(--bg)
  assert.notEqual(t.dark.bg, t.light.bg);
  for (const k of ['ink', 'ash', 'terra', 'bg', 'sheet', 'sheet-2', 'tint', 'mist', 'fill']) {
    assert.match(t.light[k], /^#[0-9A-F]{6}$/, `light --${k}`);
    assert.match(t.dark[k], /^#[0-9A-F]{6}$/, `dark --${k}`);
  }
  assert.equal(placeholderAlpha(css), 0.75);
});

test('contrast: every pair passes in light and dark (text 4.5:1, placeholder 3:1, focus ring and control rings 3:1)', () => {
  const rows = checkContrast(css);
  assert.ok(rows.length >= 50);
  assert.deepEqual(rows.filter((r) => !r.ok).map((r) => `${r.theme} --${r.fg} on --${r.bg}: ${r.ratio.toFixed(2)}`), []);
  for (const theme of ['light', 'dark']) {
    for (const fg of ['ink', 'ash', 'terra']) {
      for (const bg of ['bg', 'sheet', 'tint', 'mist']) assert.ok(rows.some((r) => r.theme === theme && r.fg === fg && r.bg === bg && r.kind === 'text'), `${theme} ${fg}/${bg}`);
    }
  }
});

test('contrast: the old tokens failed on --mist (so the check has teeth), the new ones are the smallest change', () => {
  const old = css.replace('--ash:#666662;', '--ash:#6E6E6A;').replace('--terra:#A44A27;', '--terra:#AC4F2A;');
  const bad = checkContrast(old).filter((r) => !r.ok).map((r) => `${r.theme} ${r.fg}/${r.bg}`);
  assert.deepEqual(bad.sort(), ['light ash/mist', 'light terra/mist']);
  assert.match(css, /--ash:#666662;/);
  assert.match(css, /--terra:#A44A27;/);
});

test('contrast: radios and the off switch are marked by an ash ring (3:1), not the hairline', () => {
  assert.match(css, /\.mradio\{appearance:none;[^}]*box-shadow:inset 0 0 0 1\.5px var\(--ash\)/);
  assert.match(css, /\.switch button\{[^}]*box-shadow:var\(--ring-ash\)/);
  assert.match(css, /\.sheetbox textarea::placeholder\{color:var\(--ash\);opacity:\.75\}/);
});

// ---- One focus ring -------------------------------------------------------------------------

test('focus: one ring for everything: 2 px terra, from the token', () => {
  assert.match(noComments, /(^|\n):focus-visible\{outline:2px solid var\(--terra\);outline-offset:2px\}/);
  // Every outline set on a focus state is that ring (the menu row draws it inside, offset -2px).
  const focusRules = [...noComments.matchAll(/([^{}]*:(?:focus-visible|focus-within|focus)[^{}]*)\{([^}]*)\}/g)];
  assert.ok(focusRules.length > 15);
  for (const [, sel, body] of focusRules) {
    const o = /(?:^|;)outline:([^;]+)/.exec(body);
    if (!o) continue;
    if (o[1] === 'none') { assert.match(sel, /\.book p\.lead:focus$/, `outline:none only where :focus-visible draws the ring: ${sel}`); continue; }
    assert.equal(o[1], '2px solid var(--terra)', sel.trim());
  }
  assert.match(css, /\.book p\.lead:focus-visible\{outline:2px solid var\(--terra\)/);
  assert.match(css, /\.sheetbox:has\(textarea:focus\)\{outline:2px solid var\(--terra\)/); // the writing sheet
});

test('focus: custom radios, chips, category tabs, map pins, capsule slots and menu rows all show it', () => {
  for (const sel of ['.mradio:focus-visible', '.mchip:focus-visible', '.mcat:focus-visible', '.hmpin:focus-visible', '.ibslot:focus-visible', '.cabseg .cab:focus-visible', '.shitem:focus-visible', '.mcard:has(.mradio:focus-visible)']) {
    const at = noComments.indexOf(sel);
    assert.ok(at >= 0, sel);
    const body = noComments.slice(noComments.indexOf('{', at), noComments.indexOf('}', at));
    assert.match(body, /outline:2px solid var\(--terra\)/, sel);
  }
  assert.doesNotMatch(noComments, /\.mcard:focus-within/); // a mouse click no longer rings the whole card
});

// ---- Pop-ups: focus stays in, Esc closes, focus goes back ----------------------------------

test('trap: Tab past the last control goes to the first, Shift+Tab before the first to the last', () => {
  assert.equal(trapNext(3, 2, false), 0);
  assert.equal(trapNext(3, 0, true), 2);
  assert.equal(trapNext(3, 1, false), null); // the browser moves on inside
  assert.equal(trapNext(3, 1, true), null);
  assert.equal(trapNext(3, -1, false), 0); // from the drawer's lead line (not a control)
  assert.equal(trapNext(3, -1, true), 2);
  assert.equal(trapNext(0, -1, false), null);
  assert.match(fn('trapTab'), /e\.key !== 'Tab'/);
  assert.match(app, /function focusablesIn\(box\) \{\n\s*return \[\.\.\.box\.querySelectorAll\(FOCUSABLE\)\]\.filter\(\(el\) => !el\.closest\('\[hidden\], \[inert\]'\)/);
});

test('Book drawer: inert while closed (its links are not in the Tab order), Tab stays inside while open, Esc and × return to Book', () => {
  assert.equal((app.match(/id="book"\$\{S\.bookOpen \? '' : ' inert'\}>/g) || []).length, 1); // one presenter (renderTripPlan, trip model P4)
  const wb = fn('wireBook');
  assert.match(wb, /drawer\.inert = !open;/);
  assert.match(wb, /if \(S\.bookOpen\) trapTab\(drawer, e\);/);
  assert.match(wb, /e\.key === 'Escape' && S\.bookOpen\) \{ e\.preventDefault\(\); setOpen\(false, true\); return; \}/);
  assert.match(wb, /else btn\.focus\(\);/);
});

test('Share menu: Tab no longer leaks to the page: it closes the menu and focus returns to Share', () => {
  const m = fn('wireShareMenu');
  assert.match(m, /e\.key === 'Tab'\) \{ e\.preventDefault\(\); close\(m, true\); \}/);
  assert.match(m, /e\.key === 'Escape' && !pop\.hidden\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); close\(m, true\);/);
});

test('map pin groups: opening one moves focus to its first hotel, Tab cycles inside, Esc closes back to the pin', () => {
  const w = fn('wireHotelMap');
  assert.match(w, /if \(open\) \{ const first = panel\.querySelector\('button'\); if \(first\) first\.focus\(\{ preventScroll: true \}\); \}/);
  assert.match(w, /if \(ev\.key === 'Tab'\) \{ trapTab\(g, ev\); return; \}/);
  assert.match(w, /set\(false\);\n\s*b\.focus\(\);/);
});

test('Check your trip: the chip menu and the date panel keep Tab inside; Esc closes them back to the chip', () => {
  for (const name of ['openChipMenu', 'openDatePanel']) {
    const f = fn(name);
    assert.match(f, /pop\.onkeydown = \(e\) => trapTab\(pop, e\);/, name);
    assert.match(f, /pop\.onkeydown = null;/, name);
    assert.match(f, /if \(refocus\) btn\.focus\(\);/, name);
  }
});

test('photos and compare pop-ups are modal <dialog>s: focus stays inside, Esc closes, focus returns to the opener', () => {
  // PROFILE-2 adds the first-time questions' dialog (focus back to where it was: tests/profile-2.test.js).
  assert.equal((app.match(/dlg\.showModal\(\);/g) || []).length, 4); // ASK-1: the AI's big questions (opAskPopup)
  assert.equal((app.match(/if \(opener && opener\.isConnected\) opener\.focus\(\);/g) || []).length, 2);
  assert.match(app, /const back = st\.opener && st\.opener\.isConnected !== false && st\.opener\.focus \? st\.opener : null;\n  if \(back\) back\.focus\(\);/);
});

// ---- 200% text zoom and reduced motion -----------------------------------------------------

test('text zoom: every type token is in rem, so the browser text size scales it', () => {
  const root = /:root\{([\s\S]*?)\n\}/.exec(css)[1];
  const fsTokens = [...root.matchAll(/--fs-[\w-]+:([^;]+);/g)].map((m) => m[1]);
  assert.equal(fsTokens.length, 11);
  for (const v of fsTokens) assert.doesNotMatch(v.replace(/\d+(\.\d+)?vw/g, ''), /\d+px/, v);
  // No pixel font size anywhere: not in the stylesheet, not inline in the page's markup.
  assert.doesNotMatch(noComments, /font-size:\s*[\d.]+px/);
  assert.doesNotMatch(noComments, /font:[^;}]*\b[\d.]+px\//);
  assert.doesNotMatch(app, /font-size:\s*[\d.]+px/);
});

test('text zoom: layouts that held text in px now give way (rem minimums, a wrapping flight line, a container query for See all rows)', () => {
  assert.match(css, /\.mflights\{grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,18\.75rem\),1fr\)\)/);
  assert.match(css, /\.mhotels\{grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,16\.25rem\),1fr\)\)/);
  assert.match(css, /\.fvl\{display:flex;flex-wrap:wrap;/);
  assert.match(css, /\.fvarr\{[^}]*margin-left:auto\}/);
  assert.match(css, /\.mlist\{container-type:inline-size\}\n@container \(max-width:45rem\)\{/);
  assert.match(css, /\.ts\{flex:1 1 5\.625rem;max-width:13\.75rem;/);
  assert.match(css, /\.frow \.sn\{flex-wrap:wrap\}/);
  assert.match(css, /@container \(min-width:40rem\)\{\n {2}\.hmv\{display:grid/);
  assert.match(css, /\.sheetbox textarea\{[^}]*min-height:9\.375rem/);
  // The See all row grid is scoped to the list, so the Plan page's .srow.frow keeps its own columns.
  assert.doesNotMatch(noComments, /(^|\n)\.frow\{display:grid;grid-template-columns:40px/);
});

test('reduced motion: every transition and animation is off', () => {
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\*\{transition:none !important;animation:none !important\}\}/);
  // Script-driven motion checks the setting too.
  assert.match(app, /behavior: reducedMotion\(\) \? 'auto' : 'smooth'/);
  assert.doesNotMatch(app.replace(/reducedMotion\(\) \? 'auto' : 'smooth'/g, ''), /'smooth'/);
});
