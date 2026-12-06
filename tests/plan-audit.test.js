// Designer audit of the Plan page: the Book drawer, the Share menu, the title, route
// changes and the page's copy. Source checks and pure helpers only: no DOM, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { shortChecked } from '../src/ui/app.js';
import { partyTotalLine } from '../src/curation/present.js';
import { handoffBlocks, HANDOFF_NO_LINK_TEXT } from '../src/curation/handoff.js';
import { places, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const fn = (name) => app.slice(app.indexOf(`function ${name}(`), app.indexOf('\n}\n', app.indexOf(`function ${name}(`)) + 2);
const block = css.slice(css.indexOf('/* ===== Designer audit: the Plan page'));

test('Book drawer: each hand-off action is a full-width primary button (≥ 44 px) that opens a new tab', () => {
  assert.match(fn('hoButton'), /<a class="btn hobtn" href="\$\{esc\(l\.url\)\}" target="_blank" rel="noopener"/);
  assert.match(fn('hoButton'), /<span aria-hidden="true">↗<\/span>/);
  assert.match(block, /\.book p\.hoa \.hobtn\{display:flex;width:100%;justify-content:center;min-height:44px/);
  const r = runSample(LISBON_TEXT, LISBON_DATES);
  const [f, s] = handoffBlocks(r.result.plans[0], { ...r.ctx, places, sample: false });
  assert.match(f.button.text, /^(Book flight|Find this flight) on \S/);
  assert.match(s.button.text, /^(Book stay|Find this stay on \S+)$/);
  // No link: calm words, never "test mode".
  assert.equal(HANDOFF_NO_LINK_TEXT, 'Booking link not available yet');
  assert.match(fn('handoffHtml'), /esc\(HANDOFF_NO_LINK_TEXT\)/);
  assert.doesNotMatch(app, /NO_LINK_TEST_TEXT/);
});

test('Book drawer: × Close (aria-label) at its top-right; the plan bar hides while it is open; Esc closes; never restored on a route change', () => {
  assert.match(fn('bookHeadHtml'), /<button class="bookx" type="button" data-bookclose aria-label="Close"><span aria-hidden="true">×<\/span><\/button>/);
  const wb = fn('wireBook');
  assert.match(wb, /panel\.classList\.toggle\('bookon', open\)/);
  assert.match(wb, /\[data-bookclose\]'\)\.addEventListener\('click', \(\) => setOpen\(false, true\)\)/);
  assert.match(wb, /e\.key === 'Escape' && S\.bookOpen/);
  assert.match(wb, /else btn\.focus\(\)/); // focus returns to Book →
  assert.match(block, /\.panel\.bookon \.pbar\{display:none\}/);
  assert.match(block, /\.panel\.bookon \.book\{bottom:0\}/);
  assert.match(block, /\.bookx\{[^}]*width:44px;height:44px/);
  assert.match(fn('route'), /S\.routeName = r\.name;\n\s*S\.bookOpen = false;/);
});

test('Share menu: one button (aria-haspopup="menu", aria-expanded) holding Copy link, Add to calendar, Send to my partner, Print', () => {
  const h = fn('planHeadActs');
  assert.match(h, /<button class="btn ghost sm shbtn" type="button" id="shareBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="shareMenu">Share<\/button>/);
  assert.match(h, /<span class="shpop" id="shareMenu" role="menu" aria-labelledby="shareBtn" hidden>/);
  for (const t of ['Copy link', 'Add to calendar', 'Send to my partner', 'Print or save as PDF']) assert.ok(h.includes(`'${t}'`), t);
  assert.match(h, /role="menuitem" tabindex="-1"/);
  assert.match(h, /data-copy=|data-ics=|data-send=|data-print/);
  // Feedback ("Link copied") lands beside the menu, which closes on a choice.
  assert.match(app, /const feedbackSpot = \(el\) => el\.parentElement\.querySelector\('\.copied'\) \|\| \(el\.closest\('\.shmenu'\)/);
  assert.equal((app.match(/const out = feedbackSpot\(/g) || []).length, 2);
  assert.match(block, /\.shmenu\{position:relative;display:inline-flex;align-items:center;gap:var\(--s-3\);margin-left:auto\}/);
  assert.match(block, /\.shitem\{[^}]*min-height:44px/);
  assert.match(block, /@media print\{\.shmenu,\.bookx\{display:none!important\}\}/);
});

test('Share menu: Esc closes and returns focus to Share; arrows, Home and End move; Tab or a click outside closes', () => {
  const m = fn('wireShareMenu');
  assert.match(m, /e\.key === 'Escape' && !pop\.hidden\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); close\(m, true\)/);
  assert.match(m, /if \(focus\) m\.querySelector\('\.shbtn'\)\.focus\(\)/);
  assert.match(m, /e\.key === 'ArrowDown' \|\| e\.key === 'ArrowUp'/);
  assert.match(m, /e\.key === 'Home' \|\| e\.key === 'End'/);
  assert.match(m, /e\.key === 'Tab'\) \{ e\.preventDefault\(\); close\(m, true\); \}/); // roadmap #21: focus goes back to Share
  assert.match(m, /document\.querySelectorAll\('\.shmenu'\)\.forEach\(\(x\) => \{ if \(x !== m\) close\(x, false\); \}\)/);
  assert.match(app, /wireShare\(\);\n\s*wireShareMenu\(\);/);
  // Back to plans stays its own button.
  assert.equal((app.match(/\$\{backToPlansHtml\(\)\}/g) || []).length, 3); // + renderTripPlan, the trip model's one presenter (P3, behind its flag; P4 removes the other two)
});

test('Plan title: the date range never wraps mid-range (1 and 2 cities)', () => {
  // PLAN-1: each title is drawn on its own (planTry), the same markup.
  assert.match(app, /, <span class="nowrap">\$\{esc\(fmtDateRange\(b\.dates\.start, b\.dates\.end\)\)\}<\/span>`, 'Your plan'\)\}<\/h3>/);
  assert.match(app, /<h3 tabindex="-1">\$\{planTry\('multi:title', \(\) => rangeTitleHtml\(head\.title, fmtDateRange\(b\.dates\.start, b\.dates\.end\)\), 'Your plan'\)\}<\/h3>/);
  assert.match(block, /\.nowrap\{white-space:nowrap\}/);
});

test('Route changes: scroll to the top (Plans restores its kept place), fade only the new section from .6 + 8 px, none with reduced motion', () => {
  const r = fn('route');
  assert.match(r, /window\.scrollTo\(0, y\);[\s\S]*routeIn\(\);[\s\S]*return;/);
  assert.match(r, /window\.scrollTo\(0, 0\);\n\s*routeIn\(\);/);
  assert.match(fn('routeIn'), /const el = app\(\)\.firstElementChild;\n\s*if \(!el \|\| reducedMotion\(\)\) return;/);
  assert.match(block, /\.routein\{animation:routeIn var\(--dur-reveal\) var\(--ease-out\)\}/);
  assert.match(block, /@keyframes routeIn\{from\{opacity:\.6;transform:translateY\(8px\)\}to\{opacity:1;transform:none\}\}/);
  assert.match(block, /@media \(prefers-reduced-motion:reduce\)\{\.routein\{animation:none\}\}/);
  assert.doesNotMatch(block, /opacity:0[;}]/);
});

test('Plan page copy: "for 1", no "Hotels" subtitle, "Use a different stay", "Hotel class 2★", "Private bathroom", "Checked 2 h ago" with the provider as its title', () => {
  assert.equal(partyTotalLine(1, 900), 'for 1');
  assert.match(fn('stayHeadHtml'), /row\.type && !\/\^hotels\?\$\/i\.test\(row\.type\)/);
  assert.match(app, /: `Use a different \$\{part\}`;/);
  assert.doesNotMatch(app, /Swap in another plan's/);
  assert.match(fn('stayAltHtml'), /`Hotel class \$\{esc\(row\.class_cell\.main\)\}`/);
  assert.match(fn('stayFactsHtml'), /\$\{isClass\(x\) \? '' : sub\(planWords\(x\.sub\)\)\}/);
  assert.match(app, /replace\(\/private bathroom \\\(assumed, hotel\\\)\/, 'Private bathroom'\)/);
  assert.equal(shortChecked('Checked live on LiteAPI, 2 h ago'), 'Checked 2 h ago');
  assert.equal(shortChecked('Seen on Aviasales 3 h ago'), 'Seen 3 h ago');
  assert.equal(shortChecked('Itinera estimate — not a live price'), 'Itinera estimate — not a live price');
  assert.match(fn('sourceCell'), /const title = short !== src\.main \? ` title="\$\{esc\(src\.main\)\}"` : '';/);
});
