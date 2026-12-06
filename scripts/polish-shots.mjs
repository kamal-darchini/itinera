#!/usr/bin/env node
// Roadmap north-star #5: the pixel audit's screenshots and measurements (docs/design/polish-audit.md).
//
// Walks the one-page flow on a LOCAL server with sample data and, at every state, saves a screenshot
// and measures the page: sideways scroll, text and control contrast, tap targets, things covered by
// sticky/fixed bars, off-scale font sizes, weights, spacing, radii, shadows, motion, icon sizes,
// line length, truncation, price formatting, emoji, layout shift.
//
//   node scripts/polish-shots.mjs [--start] [--base http://localhost:3100] [--out DIR]
//        [--sizes 375,768,1280,1520] [--schemes light,dark] [--themes classic,coastal,alpine,desert,city]
//        [--states empty,asking,plan] [--trip one|two] [--no-full]
//   --trip     one = Seattle → Lisbon (a sample route: full flow to the plan); two = Lisbon + Porto
//              (more questions; on sample data it ends in the no-plans state, shot as `no-plans`).
//   --reopen   FILE[,FILE] saved trips (the body of GET /api/runs/<id>/trip, e.g. a real run kept from a local
//              live check) opened by their link, each in a fresh browser: `reopen-<name>-link` (a browser that never
//              drew it: a shared link, another device; the type not cached yet) and `reopen-<name>-listed` (opened
//              again, now in this browser's Your trips). The store's answer is the file (no store, no search).
//
//   --arrange  FILE an arrangement ({ steps, plan }) added to the sample search's plans, as the AI layout sends it;
//              each step is then also shot with its first folded group open, and the plan after a chat move.
//   --reopen-walk  walk each --reopen trip through its steps (flights, each hotel, the plan) like the main walk.
//
//   --start    starts `next dev` in the current directory (the build to audit) with a clean env:
//              ITINERA_AUTH=off ITINERA_ONE_PAGE=true ITINERA_SEARCH_ENABLED=false ITINERA_STORE=memory
//              ITINERA_MULTI_CITY=true and NO API keys, so no paid call can happen (keyword intake,
//              sample flights and hotels). Without --start, a server must already run at --base.
//   --states   only shoot states whose id starts with one of these (the walk still runs through them).
//
// Safety: --base must be localhost / 127.0.0.1; /api/health must say paid_calls_enabled:false or the
// script stops; every request to another host is aborted except Google Fonts (the page's type).
//
// Playwright: uses `playwright` or `playwright-core` if it resolves from here, else from PW_DIR (a
// folder whose node_modules has it: `mkdir -p /tmp/pw && cd /tmp/pw && npm i playwright-core`).
// The browser: Playwright's Chromium if installed, else the Mac's Google Chrome (channel "chrome").
//
// Output: DIR/<state>__<w>__<scheme>__<theme>.png (+ .full.png), DIR/report.json, and a summary on
// stdout. Exit code 0 even with findings: the audit reads the report; 2 = could not run.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

// ---- Arguments ------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const list = (n, d) => opt(n, d).split(',').map((s) => s.trim()).filter(Boolean);

const BASE = opt('base', 'http://localhost:3100').replace(/\/$/, '');
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'itinera-polish', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19))));
const SIZES = list('sizes', '375,768,1280,1520').map(Number);
const SCHEMES = list('schemes', 'light,dark');
const THEMES = list('themes', 'classic,coastal,alpine,desert,city');
const ONLY = list('states', '');
const TRIP = opt('trip', 'one');
const REOPEN = list('reopen', '').map((f) => {
  const body = JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));
  if (!body || !/^[0-9a-f-]{36}$/.test(body.id || '') || !body.result) die(`--reopen ${f}: not a saved trip (GET /api/runs/<id>/trip body).`);
  return { name: path.basename(f).replace(/\.json$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase(), body };
});
const FULL = !flag('no-full');
// Arranged audit (2026-11-22): every traveler now sees the AI's arrangement, so the audit can draw it. --arrange FILE
// ({ steps, plan }, card ids of the sample data) is what the AI would send with the sample search's plans; with it
// (or --reopen-walk) each step is shot, then its first folded group opened (`<step>-open`), the plan's folded part
// (`plan-folded`) and a chat move of the plan's parts ("Moved up": `plan-moved`). --reopen-walk walks each --reopen
// trip through its steps the same way (`reopen-<name>-step-…`).
const ARRANGE = opt('arrange', '') ? JSON.parse(fs.readFileSync(path.resolve(opt('arrange', '')), 'utf8')) : null;
const REOPEN_WALK = flag('reopen-walk');
const HEIGHT = (w) => (w <= 400 ? 812 : w <= 800 ? 1024 : w <= 1300 ? 800 : 950);
// Backlog 3 (calm motion, no jumps): the layout shift a state may add since the last shot (Chrome's own CLS,
// shifts within 0.5 s of an input excluded). The summary lists every shot over it.
const CLS_BUDGET = 0.02;

const TRIPS = {
  two: 'From Seattle, Lisbon and Porto in late February or early March, me and my wife and our two kids, around $6k all in.',
  one: 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in, walkable, nonstop if we can.',
};

const die = (m) => { console.error(`polish-shots: ${m}`); process.exit(2); };
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) die(`--base must be localhost (got ${host}).`);
const ALLOWED_HOSTS = new Set([host, 'fonts.googleapis.com', 'fonts.gstatic.com']);

// ---- Playwright -----------------------------------------------------------------------------------
async function loadChromium() {
  const roots = [process.cwd(), process.env.PW_DIR].filter(Boolean);
  for (const root of roots) {
    const req = createRequire(path.join(path.resolve(root), 'noop.js'));
    for (const name of ['playwright', 'playwright-core']) {
      try { return req(name).chromium; } catch { /* next */ }
    }
  }
  die('Playwright not found. Run: mkdir -p /tmp/pw && (cd /tmp/pw && npm i playwright-core) && PW_DIR=/tmp/pw node scripts/polish-shots.mjs …');
}

async function launch(chromium) {
  try { return await chromium.launch(); } catch { /* no bundled browser */ }
  try { return await chromium.launch({ channel: 'chrome' }); } catch (e) { die(`no browser: ${e.message.split('\n')[0]}`); }
}

// ---- The local server -----------------------------------------------------------------------------
async function health(timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return await r.json(); } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

function startServer() {
  const port = new URL(BASE).port || '3100';
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1',
    ITINERA_AUTH: 'off', ITINERA_ONE_PAGE: 'true', ITINERA_SEARCH_ENABLED: 'false', ITINERA_STORE: 'memory', ITINERA_MULTI_CITY: 'true' };
  const next = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(next)) die('no node_modules/next here; run from the build folder (npm ci first).');
  const child = spawn(process.execPath, [next, 'dev', '-p', port], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(path.join(OUT, 'server.log'));
  child.stdout.pipe(log); child.stderr.pipe(log);
  return child;
}

// ---- What the page measures (runs in the browser) -------------------------------------------------
// One function, serialised into the page. Returns plain data only.
function audit(o) {
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const cs = (el, p) => getComputedStyle(el, p);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  const memo = new Map();
  const rgba = (c) => { // any CSS colour → [r,g,b,a] (canvas parses color(), oklab, color-mix results)
    if (memo.has(c)) return memo.get(c);
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; const v = [d[0], d[1], d[2], d[3] / 255];
    memo.set(c, v); return v;
  };
  const over = (top, bot) => { const a = top[3] + bot[3] * (1 - top[3]); if (!a) return [0, 0, 0, 0]; return [0, 1, 2].map((i) => (top[i] * top[3] + bot[i] * bot[3] * (1 - top[3])) / a).concat(a); };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = cs(el); if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') return false;
    if (el.closest('[hidden],[aria-hidden="true"] .sr,.sr,.srlive')) return false;
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { // inside a closed drawer (max-height 0, overflow hidden)
      const ps = cs(n); if (ps.overflow !== 'visible') { const pr = n.getBoundingClientRect(); if (pr.height < 1 || pr.width < 1) return false; }
    }
    return true;
  };
  const sel = (el) => { // a short, readable selector
    const id = el.id ? `#${el.id}` : '';
    const c = [...el.classList].slice(0, 2).map((x) => `.${x}`).join('');
    const p = el.parentElement; const pc = p ? `${p.id ? `#${p.id}` : p.classList[0] ? `.${p.classList[0]}` : p.tagName.toLowerCase()} > ` : '';
    return `${pc}${el.tagName.toLowerCase()}${id}${c}`;
  };
  const txt = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const bgOf = (el) => { // the colour behind el, composited up to the page; flags images/gradients
    let layers = []; let image = false; let opac = 1;
    for (let n = el; n; n = n.parentElement) {
      const s = cs(n);
      opac *= Number(s.opacity);
      if (s.backgroundImage && s.backgroundImage !== 'none') image = true;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let out = [255, 255, 255, 1];
    for (const c of layers.reverse()) out = over(c, out);
    return { c: out, image, opac };
  };

  // Tokens, resolved at this viewport (clamp() sizes change with width).
  const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;visibility:hidden;'; document.body.appendChild(probe);
  const tok = (prop, v) => { probe.style[prop] = `var(${v})`; const r = cs(probe)[prop]; probe.style[prop] = ''; return r; };
  const root = cs(document.documentElement);
  const FS = ['--fs-display', '--fs-h1', '--fs-h2', '--fs-h3', '--fs-title', '--fs-lead', '--fs-body', '--fs-ui', '--fs-meta', '--fs-micro', '--fs-total'];
  const fsOk = new Set(FS.map((v) => tok('fontSize', v)).concat(o.fontExempt));
  const rOk = new Set(['--r-s', '--r-m', '--r-l', '--r-xl', '--r-pill'].map((v) => tok('borderTopLeftRadius', v)).concat(o.radiusExempt));
  const shOk = new Set(['--shadow-1', '--shadow-2', '--shadow-3', '--ring', '--ring-strong', '--ring-ash', '--ring-ink', '--ring-sel', '--ring-sel-in'].map((v) => tok('boxShadow', v)).concat('none'));
  const durOk = new Set(['--dur-press', '--dur-hover', '--dur-move', '--dur-reveal', '--dur-drawer'].map((v) => { const s = root.getPropertyValue(v).trim(); return `${s.endsWith('ms') ? parseFloat(s) / 1000 : parseFloat(s)}s`; }).concat('0s'));
  const ez = (e) => e.replace(/\s+/g, '').replace(/(^|[(,])0\./g, '$1.');
  const easeOk = new Set(['--ease', '--ease-out'].map((v) => ez(root.getPropertyValue(v).trim())).concat('ease'));
  probe.remove();

  const all = [...document.querySelectorAll('body *')].filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BR'].includes(el.tagName));
  const vis = all.filter(visible);
  const out = { url: location.href, state: document.body.dataset.opState || '', vw, vh, scrollY: Math.round(scrollY), docH: document.documentElement.scrollHeight };

  // 1 · Sideways scroll
  const clipX = (el) => { for (let n = el.parentElement; n; n = n.parentElement) { const ox = cs(n).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true; } return false; };
  out.hscroll = { scrollWidth: document.documentElement.scrollWidth, clientWidth: vw, over: document.documentElement.scrollWidth > vw,
    offenders: vis.filter((el) => el.getBoundingClientRect().right > vw + 1 && !clipX(el)).slice(0, 10).map((el) => ({ el: sel(el), right: Math.round(el.getBoundingClientRect().right) })) };

  // 2 · Text contrast (4.5:1; 3:1 for large text ≥ 24 px, or ≥ 18.66 px at 700). Disabled controls exempt.
  const textEls = new Set();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? 1 : 2) });
  for (let n = tw.nextNode(); n; n = tw.nextNode()) if (n.parentElement && visible(n.parentElement)) textEls.add(n.parentElement);
  const contrast = [];
  const check = (el, color, label) => {
    const s = cs(el); const px = parseFloat(s.fontSize); const wt = Number(s.fontWeight);
    const large = px >= 24 || (px >= 18.66 && wt >= 700);
    const bg = bgOf(el); const fg = [...rgba(color)]; fg[3] *= bg.opac; // a copy: rgba() results are cached
    const r = ratio(over(fg, bg.c), bg.c); const min = large ? 3 : 4.5;
    if (r < min) contrast.push({ el: sel(el), text: label, ratio: Math.round(r * 100) / 100, min, fg: color, bg: `rgb(${bg.c.slice(0, 3).map(Math.round).join(',')})`, opacity: Math.round(bg.opac * 100) / 100, approx: bg.image || undefined });
  };
  for (const el of textEls) if (!el.closest(':disabled,[aria-disabled="true"]')) check(el, cs(el).color, txt(el));
  for (const el of vis.filter((e) => (e.tagName === 'TEXTAREA' || e.tagName === 'INPUT') && e.placeholder && !e.value)) check(el, cs(el, '::placeholder').color, `placeholder: ${el.placeholder.slice(0, 40)}`);
  out.contrast = contrast.slice(0, 40); out.contrastCount = contrast.length;

  // 3 · Controls: tap targets and boundary contrast (3:1 for controls without visible text).
  const ctrlSel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=radio],[role=tab],[role=menuitem],[tabindex="0"]';
  let ctrls = vis.filter((el) => el.matches(ctrlSel));
  ctrls = ctrls.map((el) => (el.matches('input') && el.closest('label') && visible(el.closest('label')) ? el.closest('label') : el)).filter((el, i, a) => a.indexOf(el) === i);
  const touch = vw < 1100 || matchMedia('(pointer:coarse)').matches;
  const min = touch ? 44 : 24;
  out.targets = { min, small: [], inline: 0 };
  out.boundary = [];
  for (const el of ctrls) {
    const r = el.getBoundingClientRect();
    const inline = el.tagName === 'A' && el.parentElement && /^(P|LI|SPAN|SMALL|DD|TD)$/.test(el.parentElement.tagName) && el.parentElement.innerText.trim().length > el.innerText.trim().length + 3;
    if (r.width < min - 0.5 || r.height < min - 0.5) { if (inline) out.targets.inline++; else out.targets.small.push({ el: sel(el), text: txt(el), w: Math.round(r.width), h: Math.round(r.height) }); }
    const hasText = (el.innerText || '').trim().length > 0 && !el.matches('input,textarea,select');
    if (!hasText && !el.disabled) {
      const s = cs(el); const pb = bgOf(el.parentElement || el).c;
      const cands = [rgba(s.backgroundColor), rgba(s.borderTopColor)].filter((c) => c[3] > 0 && (c !== rgba(s.borderTopColor) || parseFloat(s.borderTopWidth) > 0));
      for (const m of (s.boxShadow || '').matchAll(/(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/gi)) cands.push(rgba(m[1]));
      if (s.accentColor && s.accentColor !== 'auto' && el.matches('input[type=radio],input[type=checkbox],label')) cands.push(rgba(s.accentColor));
      const best = cands.length ? Math.max(...cands.map((c) => ratio(over(c, pb), pb))) : 1;
      if (best < 3) out.boundary.push({ el: sel(el), label: txt(el), ratio: Math.round(best * 100) / 100 });
    }
  }
  out.targets.small = out.targets.small.slice(0, 30);

  // 4 · Covered by a fixed or sticky element (3 points per content element, at this scroll).
  const pinned = vis.filter((el) => { const p = cs(el).position; return p === 'fixed' || p === 'sticky'; });
  const pinOf = (el) => { for (let n = el; n; n = n.parentElement) if (pinned.includes(n)) return n; return null; };
  const content = [...new Set([...textEls, ...ctrls])].filter((el) => !pinOf(el));
  out.pinned = pinned.map((el) => { const r = el.getBoundingClientRect(); return { el: sel(el), top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; });
  out.covered = [];
  for (const el of content) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
    const pts = [[r.left + 3, r.top + 3], [r.left + r.width / 2, r.top + r.height / 2], [r.right - 3, r.bottom - 3]].filter(([x, y]) => x >= 0 && y >= 0 && x < vw && y < vh);
    for (const [x, y] of pts) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
      const p = pinOf(hit);
      if (p) { const pr = p.getBoundingClientRect(); out.covered.push({ el: sel(el), text: txt(el), by: sel(p), bottomBar: pr.top > vh / 2 }); break; }
    }
  }
  out.covered = out.covered.slice(0, 30);

  // 5 · Type: sizes and weights off the scale (per element with text).
  const offFs = {}; const offW = {};
  for (const el of textEls) {
    const s = cs(el);
    if (!fsOk.has(s.fontSize)) (offFs[s.fontSize] ||= []).push(sel(el));
    if (!o.weights.includes(Number(s.fontWeight))) (offW[s.fontWeight] ||= []).push(sel(el));
  }
  const top3 = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { n: v.length, e: [...new Set(v)].slice(0, 3) }]));
  out.fontOff = top3(offFs); out.weightOff = top3(offW);
  out.fontScale = [...fsOk];

  // 6 · Spacing (4 px grid; 0–2 px allowed for hairlines), radius, shadow, motion, icons.
  const spOff = {}; const rOff = {}; const shOff = {}; const mOff = {}; const icons = {};
  const SP = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap'];
  for (const el of vis) {
    const s = cs(el);
    for (const p of SP) { const v = parseFloat(s[p]); if (Number.isFinite(v) && Math.abs(v) > 2 && Math.abs(Math.round(v) % 4) !== 0) (spOff[`${p}:${Math.round(v * 10) / 10}px`] ||= []).push(sel(el)); }
    const rad = s.borderTopLeftRadius; if (rad !== '0px' && !rOk.has(rad) && !rad.endsWith('%')) (rOff[rad] ||= []).push(sel(el));
    if (s.boxShadow !== 'none' && !shOk.has(s.boxShadow)) (shOff[s.boxShadow.slice(0, 90)] ||= []).push(sel(el));
    const durs = s.transitionDuration.split(',').map((x) => x.trim()); const eases = s.transitionTimingFunction.replace(/\s+/g, '').split(/,(?![^(]*\))/);
    durs.forEach((d, i) => { if (d === '0s') return; const e = ez(eases[i] || eases[0]); if (!durOk.has(d) || !easeOk.has(e)) (mOff[`${d} ${e}`] ||= []).push(sel(el)); });
    // A loop (the search round, the skeleton's shimmer) is not a transition: its pace is by design (round 6).
    if (s.animationName !== 'none' && s.animationIterationCount !== 'infinite' && !durOk.has(s.animationDuration)) (mOff[`anim ${s.animationName} ${s.animationDuration}`] ||= []).push(sel(el));
    // The theme's picture behind the page (round 6, #opArt) is a backdrop, not an icon.
    if (el.tagName.toLowerCase() === 'svg' && !el.closest('#opArt')) { const r = el.getBoundingClientRect(); (icons[`${Math.round(r.width)}x${Math.round(r.height)}`] ||= []).push(sel(el)); }
  }
  out.spacingOff = top3(spOff); out.radiusOff = top3(rOff); out.shadowOff = top3(shOff); out.motionOff = top3(mOff);
  out.icons = top3(icons); out.iconOff = Object.keys(icons).filter((k) => !o.iconSizes.includes(k));

  // 7 · Line length (characters per line, only for blocks that wrap).
  out.longLines = [];
  for (const el of textEls) {
    const s = cs(el); if (s.display.startsWith('inline') || el.closest('table,pre,code')) continue;
    const t = (el.innerText || '').trim(); if (t.length < 60) continue;
    cx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const avg = cx.measureText(t).width / t.length;
    const w = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    const cpl = Math.round(w / avg);
    if (cx.measureText(t).width > w && cpl > o.maxCpl) out.longLines.push({ el: sel(el), cpl });
  }
  out.longLines = out.longLines.slice(0, 15);

  // 8 · Truncation: ellipsis / line clamp that hides text must offer the full text (title or aria-label).
  out.truncated = [];
  for (const el of vis) {
    const s = cs(el);
    const ell = s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
    const hidden = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    const clips = s.overflow === 'hidden' || s.overflowX === 'hidden' || s.overflowY === 'hidden';
    if (!hidden || !(ell || clips) || !(el.innerText || '').trim()) continue;
    if (el.matches('textarea,input,select') || el.closest('.sr,.srlive')) continue;
    const full = el.title || el.getAttribute('aria-label') || (el.closest('[aria-label]') && el.closest('[aria-label]').getAttribute('aria-label')) || '';
    out.truncated.push({ el: sel(el), text: txt(el), ellipsis: ell, fullTextOffered: Boolean(full) });
  }
  out.truncated = out.truncated.slice(0, 20);

  // 9 · Prices and numbers.
  out.prices = [];
  const money = /([−-]?)([$€£])(\s?)([\d.,]+)(k?)/g;
  for (const el of textEls) {
    const t = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ');
    for (const m of t.matchAll(money)) {
      const [all, sign, , sp, num, k] = m; const digits = num.replace(/[.,]+$/, '');
      const issues = [];
      if (sp) issues.push('space after symbol');
      if (!k && /^\d{4,}/.test(digits)) issues.push('no thousands separator');
      if (/\.\d{2}$/.test(digits) && !el.closest('[data-cents]')) issues.push('cents shown');
      if (sign === '-') issues.push('hyphen, not minus (−)');
      const inCol = el.closest('td,th,.num,.opprice,.pbar,dd');
      if (inCol && !cs(el).fontVariantNumeric.includes('tabular-nums')) issues.push('not tabular-nums in a column');
      if (issues.length) out.prices.push({ el: sel(el), text: all.trim(), issues });
    }
  }
  out.prices = out.prices.slice(0, 20);

  // 10 · Emoji (no emoji as markers, .claude/skills/designer/SKILL.md).
  out.emoji = [...textEls].filter((el) => /\p{Extended_Pictographic}/u.test([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(''))).slice(0, 10).map((el) => ({ el: sel(el), text: txt(el) }));

  // 11 · Alignment: distinct content-left lines of the page column's blocks, and of the chat.
  const leftOf = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return Math.round(r.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth)); };
  const blocks = [...document.querySelectorAll('#op > *, #opSecs > *, #opSecs > * > h2, #opSecs > * > h3, .site')].filter(visible);
  out.align = { page: [...new Set(blocks.map(leftOf))].sort((a, b) => a - b), chat: [...new Set([...document.querySelectorAll('.asklog > *, #askIn')].filter(visible).map(leftOf))].sort((a, b) => a - b) };
  // 11b · One left edge (Kamal, round 3): the "Itinera" logo's left vs the main column's content left (|dx| <= 1),
  // and the room left between the column's right edge and the docked chat (or the window), in px.
  const logo = document.querySelector('.site .mark');
  const col = ['#sec-summary', '#opProg', '#opSecs', '#opChatSlot'].map((s) => document.querySelector(s)).find((el) => el && visible(el));
  if (logo && col) {
    const lr = logo.getBoundingClientRect();
    const op = document.getElementById('op');
    const opr = op ? op.getBoundingClientRect() : null;
    const chat = document.querySelector('#askPanel.opdocked');
    const right = chat && visible(chat) ? chat.getBoundingClientRect().left : document.documentElement.clientWidth;
    const colRight = opr ? Math.round(opr.right - parseFloat(cs(op).paddingRight)) : null;
    out.edge = { logo: Math.round(lr.left), col: leftOf(col), dx: Math.round(lr.left) - leftOf(col), rightGap: colRight === null ? null : Math.round(right - colRight) };
  }

  // 12 · Layout shift since the last shot (PerformanceObserver set up by the init script).
  out.cls = Math.round((window.__cls || 0) * 1000) / 1000; window.__cls = 0;
  out.clsSrc = (window.__clsSrc || []).slice(0, 6); window.__clsSrc = [];
  return out;
}

const AUDIT_OPTS = {
  fontExempt: ['19px'],                // the logo mark (polish-1 §2)
  radiusExempt: ['20px', '2px'],       // phone writing sheet; the grab bar / 2 px rules
  weights: [300, 400, 500, 600],
  iconSizes: ['16x16', '20x20', '24x24', '28x28', '30x30'],
  maxCpl: 80,
};

// ---- The walk -------------------------------------------------------------------------------------
const report = [];
let shotCount = 0;
const wanted = (id) => !ONLY.length || ONLY.some((s) => id.startsWith(s));

async function settle(page, ms = 500) {
  await page.waitForTimeout(ms);
  // Finite animations only (a progress loop never finishes), and at most 1.5 s.
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => { const t = a.effect && a.effect.getComputedTiming(); return t && Number.isFinite(t.endTime); }).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 1500)),
  ])).catch(() => {});
  // The Next.js dev badge is not part of the app.
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
}

async function shoot(page, combo, id, extra = {}) {
  if (!wanted(id)) return null;
  await settle(page, extra.wait ?? 450);
  const name = `${id}__${combo.w}__${combo.scheme}__${combo.theme}`;
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  if (FULL && !extra.viewportOnly) await page.screenshot({ path: path.join(OUT, `${name}.full.png`), fullPage: true });
  const m = await page.evaluate(audit, AUDIT_OPTS).catch((e) => ({ error: e.message }));
  // Covered content at three scroll positions on the long states. Content passing under a pinned bar
  // mid-scroll is normal; what fails is content still covered at the end of the page
  // under a bottom bar (it can never be read) and a control that can't be clicked (`_click-blocked`).
  if (extra.scrolls) {
    m.coveredAt = {};
    for (const at of ['middle', 'bottom']) {
      await page.evaluate((a) => window.scrollTo(0, a === 'bottom' ? document.documentElement.scrollHeight : document.documentElement.scrollHeight / 2 - innerHeight / 2), at);
      await settle(page, 300);
      if (FULL) await page.screenshot({ path: path.join(OUT, `${name}.${at}.png`) });
      const r = await page.evaluate(audit, AUDIT_OPTS).catch(() => null);
      m.coveredAt[at] = r ? r.covered : null;
    }
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  report.push({ id, ...combo, file: `${name}.png`, ...m });
  shotCount++;
  return m;
}

/** A real click; if something covers the control (a pinned bar), note it as a finding and click by script to go on. */
async function tap(page, loc, combo, what) {
  try { await loc.click({ timeout: 4000 }); }
  catch (e) { report.push({ id: '_click-blocked', ...combo, what, error: e.message.split('\n').find((l) => /intercepts|outside|not visible|Timeout/.test(l)) || e.message.split('\n')[0] }); await loc.evaluate((el) => el.click()); }
}

const state = (page) => page.evaluate(() => document.body.dataset.opState || '');
async function waitState(page, want, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(page); if (want.includes(s)) return s; await page.waitForTimeout(150); }
  return state(page);
}

async function newPage(ctx, { theme, route } = {}) {
  const page = await ctx.newPage();
  await page.addInitScript((t) => {
    window.__cls = 0;
    window.__clsSrc = []; // arranged audit: what moved, so a shot over the budget names its cause
    const tag = (n) => { const d = n && n.nodeType === 1 ? n : n && n.parentElement; return d ? `${d.tagName.toLowerCase()}${d.id ? `#${d.id}` : ''}${typeof d.className === 'string' && d.className.trim() ? `.${d.className.trim().split(/\s+/)[0]}` : ''}` : '?'; };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__clsSrc.push(`${Math.round(e.value * 1000) / 1000} ${(e.sources || []).slice(0, 2).map((s) => `${tag(s.node)} y ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)}`).join(' | ')}`); } }).observe({ type: 'layout-shift', buffered: true }); } catch { /* old browser */ }
    try { sessionStorage.clear(); if (t) localStorage.setItem('itinera.theme', t); else localStorage.removeItem('itinera.theme'); } catch { /* fine */ }
  }, theme || null);
  await page.route('**/api/prefs', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: theme ? { theme } : {} }) : r.fulfill({ status: 204, body: '' })));
  if (route) await route(page);
  return page;
}

async function typeAndSend(page, text) {
  const box = page.locator('#askIn').first();
  await box.click();
  await box.fill(text);
  await box.press('Enter');
}

/** Answers the clarifying questions one by one through their components, shooting each. */
async function answerQuestions(page, combo, quiet = false) {
  let n = 0; let datesShot = false;
  for (let guard = 0; guard < 6; guard++) {
    const st = await waitState(page, ['asking', 'searching', 'results'], 8000);
    if (st !== 'asking') return st;
    await page.waitForTimeout(400);
    const w = page.locator('.opqw').last();
    const has = await w.count();
    if (!has) { await typeAndSend(page, 'you pick'); await page.waitForTimeout(1200); continue; }
    n++;
    const kind = (await w.locator('.datepanel').count()) ? 'dates' : (await w.locator('[data-age]').count()) ? 'ages' : (await w.locator('[data-city]').count()) ? 'city' : 'choice';
    if (!quiet) await shoot(page, combo, kind === 'dates' && !datesShot ? 'asking-dates' : `asking-${n}-${kind}`);
    if (kind === 'dates') datesShot = true;
    if (kind === 'dates') {
      const week = w.locator('.dp-week').first();
      if (await week.count()) await week.click();
      else { const days = w.locator('[data-day]:not([disabled])'); await days.nth(3).click(); await days.nth(10).click(); const use = w.locator('[data-use]'); if (await use.count()) await use.first().click(); }
    } else if (kind === 'ages') {
      const ins = w.locator('[data-age]'); for (let i = 0; i < await ins.count(); i++) await ins.nth(i).fill(String(10 - 3 * i));
      await w.locator('[data-ages]').first().click();
    } else {
      const b = w.locator('[data-opt],[data-city]').first();
      if (await b.count()) await b.click(); else await typeAndSend(page, 'you pick');
    }
    await page.waitForTimeout(900);
  }
  return state(page);
}

/**
 * AI-6c: a saved trip opened by its link in a fresh browser (nothing cached, not in Your trips), then once more in
 * the same browser (now in Your trips). The store's answer is the saved body; its conversation is empty.
 */
async function reopenSaved(browser, combo, trip) {
  const ctx = await browser.newContext({ viewport: { width: combo.w, height: HEIGHT(combo.w) }, colorScheme: combo.scheme, deviceScaleFactor: combo.w <= 800 ? 2 : 1, hasTouch: combo.w < 800, isMobile: combo.w < 800 });
  await ctx.route('**/*', (r) => { const h = new URL(r.request().url()).hostname; return ALLOWED_HOSTS.has(h) || r.request().url().startsWith('data:') ? r.continue() : r.abort(); });
  const id = trip.body.id;
  const route = async (p) => {
    await p.route(`**/api/runs/${id}/trip`, (r) => r.fulfill({ json: trip.body }));
    await p.route(`**/api/runs/${id}/chat`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { ok: true, turns: [], at: 0 } }) : r.fulfill({ status: 204, body: '' })));
  };
  try {
    for (const how of ['link', 'listed']) {
      const p = await newPage(ctx, { theme: combo.theme, route });
      await p.goto(`${BASE}/#/trip/${id}`);
      await waitState(p, ['results', 'plan']);
      await shoot(p, combo, `reopen-${trip.name}-${how}`);
      if (how === 'link' && REOPEN_WALK) await walkSteps(p, combo, `reopen-${trip.name}-`, { arranged: true });
      await p.close();
    }
  } finally { await ctx.close(); }
}

/** The sample search's answer with the arrangement in its plans (and in a late layout's result), as the AI sends it. */
function withArrangement(ndjson) {
  return ndjson.split('\n').map((line) => {
    if (!line.trim()) return line;
    try {
      const e = JSON.parse(line);
      if ((e.type === 'result' || e.type === 'layout') && e.result && !e.result.arrange) e.result.arrange = ARRANGE;
      return JSON.stringify(e);
    } catch { return line; }
  }).join('\n');
}

/** Arranged audit: a step as drawn, then its first folded group opened (the fold row's own state). */
async function shootStep(page, combo, id, arranged) {
  await shoot(page, combo, id, { scrolls: true });
  if (!arranged || !wanted(`${id}-open`)) return;
  const fold = page.locator('#mixWrap .mgfold[aria-expanded="false"]').first();
  if (!(await fold.count())) return;
  await fold.scrollIntoViewIfNeeded().catch(() => {});
  await page.evaluate(() => window.scrollBy(0, -160)); // the row and what it opens, below the pinned strip
  await tap(page, fold, combo, `${id}: open a folded group`);
  await shoot(page, combo, `${id}-open`, { viewportOnly: true });
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** The steps from the Flights step to the plan (each hotel step on the way), shot at each; pre names a saved trip. */
async function walkSteps(page, combo, pre, { arranged = false } = {}) {
  await shootStep(page, combo, `${pre}step-flights`, arranged);
  for (let i = 1; i <= 3; i++) {
    const review = page.locator('#mixReview');
    // UX-1 (H2): the bar's button is the next step ("Continue to the Lisbon hotel →") until the last one, "See your plan →".
    const nextStep = (await review.count()) ? await review.getAttribute('data-opnext') : null;
    if (!nextStep && (await review.count()) && (await review.isEnabled())) break;
    const cont = nextStep ? review : page.locator('#mixWrap [data-step^="hotel"]').last();
    if (!(await cont.count())) break;
    await tap(page, cont, combo, `continue to hotel ${i}`); await page.waitForTimeout(600);
    await shootStep(page, combo, `${pre}step-hotel-${i}`, arranged);
  }
  const review = page.locator('#mixReview');
  if ((await review.count()) && (await review.isEnabled())) await tap(page, review, combo, 'See your plan');
  if ((await waitState(page, ['plan'], 8000)) !== 'plan') return;
  await shoot(page, combo, `${pre}plan`, { scrolls: true });
  const strip = page.locator('.opstrip:not([hidden])');
  if (!pre && combo.w < 1100 && (await strip.count()) && (await strip.first().isVisible())) { await tap(page, strip.first(), combo, 'last-reply strip'); await shoot(page, combo, 'chat-sheet', { viewportOnly: true }); await page.keyboard.press('Escape'); }
  if (!arranged) return;
  // A folded part of the plan: one calm row.
  const row = page.locator('.opsecfold:not([hidden])').first();
  if ((await row.count()) && wanted(`${pre}plan-folded`)) {
    await row.scrollIntoViewIfNeeded().catch(() => {});
    await page.evaluate(() => window.scrollBy(0, -200));
    await shoot(page, combo, `${pre}plan-folded`, { viewportOnly: true });
  }
  // The chat moves a part (the price breakdown above the first part): "Moved up" on it, the parts glide.
  if (!wanted(`${pre}plan-moved`)) return;
  const parts = await page.evaluate(() => [...document.querySelectorAll('#opSecs > [data-sec]')].map((el) => el.dataset.sec).filter((x) => x !== 'plans'));
  if (!parts.includes('costs') || parts[0] === 'costs') return;
  await page.route('**/api/ask', (r) => r.fulfill({ json: { parts: [{ text: 'Moved the price breakdown up.', source: 'our_data' }], cites: [], actions: [{ type: 'arrange', scope: 'plan', plan: { move: 'costs', before: parts[0] }, what: 'Moved the price breakdown up' }], proposal: null, tools: ['arrange'], heard: 'other' } }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await typeAndSend(page, 'Put the price breakdown first');
  await page.locator('#sec-costs .opfrom:not([hidden])').first().waitFor({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  await shoot(page, combo, `${pre}plan-moved`, { viewportOnly: true });
}

/** One full walk for one size × scheme × theme. */
async function walk(browser, combo) {
  const ctx = await browser.newContext({ viewport: { width: combo.w, height: HEIGHT(combo.w) }, colorScheme: combo.scheme, deviceScaleFactor: combo.w <= 800 ? 2 : 1, hasTouch: combo.w < 800, isMobile: combo.w < 800 });
  const blocked = new Set();
  await ctx.route('**/*', (r) => { const h = new URL(r.request().url()).hostname; if (ALLOWED_HOSTS.has(h) || r.request().url().startsWith('data:')) return r.continue(); blocked.add(h); return r.abort(); });
  let runHash = '';
  try {
    // Sign-in page (no session needed with ITINERA_AUTH=off; the page still renders).
    if (combo.theme === THEMES[0] && wanted('signin')) { const p = await newPage(ctx); await p.goto(`${BASE}/login`); await shoot(p, combo, 'signin'); await p.close(); }

    // Theme picker: first visit, nothing saved.
    if (combo.theme === THEMES[0] && wanted('theme-picker')) {
      const p = await newPage(ctx, { theme: null }); await p.goto(`${BASE}/#/`); await waitState(p, ['empty']);
      await p.locator('.opthemes').first().waitFor({ timeout: 6000 }).catch(() => {});
      await shoot(p, combo, 'theme-picker'); await p.close();
    }

    // The main flow.
    let release = null;
    const page = await newPage(ctx, { theme: combo.theme, route: async (p) => {
      await p.route('**/api/trips', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await new Promise((x) => setTimeout(x, 1500)); return r.continue(); });
      await p.route('**/api/search', async (r) => { const res = await r.fetch(); const body = ARRANGE ? withArrangement(String(await res.body())) : await res.body(); await new Promise((x) => { release = x; setTimeout(x, 6000); }); return r.fulfill({ response: res, body }); });
    } });
    await page.goto(`${BASE}/#/`);
    await waitState(page, ['empty']);
    await shoot(page, combo, 'empty');
    await page.locator('#askIn').first().click();
    await page.locator('#askIn').first().fill(TRIPS[TRIP] || TRIPS.two);
    await shoot(page, combo, 'empty-typed', { viewportOnly: true, wait: 200 });
    await page.locator('#askIn').first().press('Enter');
    await page.waitForTimeout(500);
    await shoot(page, combo, 'reading', { viewportOnly: true, wait: 100 });
    const st = await answerQuestions(page, combo);
    if (st === 'searching' || (await waitState(page, ['searching'], 4000)) === 'searching') {
      // Searching with the chat active: the traveler is typing a follow-up.
      await page.locator('#askIn').first().click().catch(() => {});
      await page.locator('#askIn').first().fill('Is there anything nonstop?').catch(() => {});
      await shoot(page, combo, 'searching', { viewportOnly: true, wait: 300 });
      await page.locator('#askIn').first().fill('').catch(() => {});
      if (release) release();
    }
    if ((await waitState(page, ['results', 'plan'], 30000)) === 'results') {
      runHash = await page.evaluate(() => location.hash);
      if (!(await page.locator('#mixWrap').count())) await shoot(page, combo, 'no-plans');
      else await walkSteps(page, combo, '', { arranged: Boolean(ARRANGE) });
    }
    await page.close();

    // A saved trip reopened (store, no search).
    if (runHash && wanted('reopen')) { const p = await newPage(ctx, { theme: combo.theme }); await p.goto(`${BASE}/${runHash}`); await waitState(p, ['results', 'plan']); await shoot(p, combo, 'reopen'); await p.close(); }
    // Saved trips from files (a real run): opened by their link, then again from Your trips.
    for (const trip of REOPEN) if (wanted(`reopen-${trip.name}`)) await reopenSaved(browser, combo, trip);

    // Errors: the daily cap and a failed search (the stream answers blocked / error; no search runs).
    for (const [id, ev] of [['cap-reached', { type: 'blocked', reason: 'daily_search_cap', message: "Today's search limit is reached; it resets at midnight UTC (4 pm Pacific, 5 pm in summer)." }], ['search-error', { type: 'error', message: 'The flight source did not answer in time.' }]]) {
      if (combo.theme !== THEMES[0] || !wanted(id)) continue;
      const p = await newPage(ctx, { theme: combo.theme, route: (pg) => pg.route('**/api/search', (r) => r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${JSON.stringify(ev)}\n` })) });
      await p.goto(`${BASE}/#/`); await waitState(p, ['empty']);
      await typeAndSend(p, TRIPS[TRIP] || TRIPS.two);
      await answerQuestions(p, combo, true).catch(() => {});
      await p.waitForTimeout(1500);
      await shoot(p, combo, id);
      await p.close();
    }

    // Your trips (a plain page from the footer).
    if (combo.theme === THEMES[0] && wanted('trips')) { const p = await newPage(ctx, { theme: combo.theme }); await p.goto(`${BASE}/#/trips`); await shoot(p, combo, 'trips'); await p.close(); }
  } finally {
    if (blocked.size) report.push({ id: '_blocked-hosts', ...combo, hosts: [...blocked] });
    await ctx.close();
  }
}

// ---- Main -----------------------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
let server = null;
if (flag('start')) server = startServer();
const h = await health(server ? 180000 : 5000);
if (!h) { if (server) server.kill(); die(`no server at ${BASE} (use --start, or start one: see the header).`); }
if (h.paid_calls_enabled !== false) { if (server) server.kill(); die('the server has paid calls on (paid_calls_enabled is not false); refusing. Start it with ITINERA_SEARCH_ENABLED=false.'); }

const chromium = await loadChromium();
const browser = await launch(chromium);
const t0 = Date.now();
try {
  for (const w of SIZES) for (const scheme of SCHEMES) for (const theme of THEMES) {
    const combo = { w, scheme, theme };
    process.stdout.write(`${w} ${scheme} ${theme} … `);
    try { await walk(browser, combo); console.log('ok'); } catch (e) { console.log(`failed: ${e.message.split('\n')[0]}`); report.push({ id: '_walk-failed', ...combo, error: e.message.split('\n')[0] }); }
  }
} finally {
  await browser.close();
  if (server) server.kill();
}

// ---- Report ---------------------------------------------------------------------------------------
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ base: BASE, trip: TRIP, at: new Date().toISOString(), health: { intake: h.intake, flights: h.flights, stays: h.stays }, shots: report }, null, 1));
const n = (x) => (Array.isArray(x) ? x.length : x && typeof x === 'object' ? Object.keys(x).length : 0);
const rows = report.filter((r) => !r.id.startsWith('_'));
const cols = ['hscroll', 'contrast', 'boundary', 'targets', 'covered', 'fontOff', 'weightOff', 'spacingOff', 'radiusOff', 'shadowOff', 'motionOff', 'iconOff', 'longLines', 'truncated', 'prices', 'emoji', 'cls', 'edgeDx', 'rightGap'];
const val = (r, c) => (c === 'hscroll' ? (r.hscroll && r.hscroll.over ? 1 : 0) : c === 'contrast' ? r.contrastCount || 0 : c === 'targets' ? n(r.targets && r.targets.small) : c === 'covered' ? n(r.coveredAt && r.coveredAt.bottom && r.coveredAt.bottom.filter((x) => x.bottomBar)) : c === 'cls' ? r.cls || 0 : c === 'edgeDx' ? (r.edge ? r.edge.dx : '-') : c === 'rightGap' ? (r.edge ? r.edge.rightGap : '-') : n(r[c]));
console.log(`\n${shotCount} shots in ${Math.round((Date.now() - t0) / 1000)} s → ${OUT}`);
console.log(['shot', ...cols].join('\t'));
for (const r of rows) console.log([`${r.id}@${r.w}/${r.scheme}/${r.theme}`, ...cols.map((c) => val(r, c))].join('\t'));
for (const r of report.filter((x) => x.id.startsWith('_'))) console.log(`${r.id} ${r.w}/${r.scheme}/${r.theme}: ${r.what ? `${r.what}: ` : ''}${r.error || (r.hosts || []).join(', ')}`);
const overCls = rows.filter((r) => (r.cls || 0) > CLS_BUDGET);
console.log(overCls.length
  ? `${overCls.length} shot${overCls.length === 1 ? '' : 's'} over the layout-shift budget (CLS > ${CLS_BUDGET}): ${overCls.map((r) => `${r.id}@${r.w}/${r.scheme}/${r.theme} ${r.cls}`).join(', ')}`
  : `Layout shift: every shot within the budget (CLS ≤ ${CLS_BUDGET}); none over the layout-shift budget.`);
