#!/usr/bin/env node
// Round 6 (Kamal: pictures behind the page): text contrast measured on the real pixels.
//
// The DOM audit (scripts/polish-shots.mjs) composites each text's background from its ancestors, so it
// cannot see a picture drawn in its own fixed layer behind the page. This one does: at each state it
// notes every visible text line (its box and colour), hides all text, takes a screenshot, and measures
// the text colour against the pixels that were behind that line (the 5th percentile, so a lone
// antialiased edge doesn't count). WCAG 2.2 AA: 4.5:1, or 3:1 for large text (24 px, or 18.7 px bold).
//
//   node scripts/pixel-contrast.mjs [--base http://localhost:3100] [--out DIR] [--sizes 1280,1520]
//        [--schemes light,dark] [--themes classic,coastal,alpine,desert,city] [--arrange FILE] [--reopen FILE,…]
//   --arrange  an arrangement ({ steps, plan }) added to the sample search's plans, as the AI layout sends it; a
//              step's first folded group is then opened and measured too (`flights-open`).
//   --reopen   saved trips (GET /api/runs/<id>/trip bodies) opened by their link (the store is stubbed) and walked
//              through every step, a window at a time: the AI's arrangement as a real search drew it.
//
// Local only, sample data: --base must be localhost and /api/health must say paid_calls_enabled:false.
// Every request to another host is aborted except Google Fonts. Playwright: `playwright(-core)` from here
// or PW_DIR (see polish-shots.mjs). Output: DIR/report.json and a summary; exit 0 even with findings.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const list = (n, d) => opt(n, d).split(',').map((s) => s.trim()).filter(Boolean);
const BASE = opt('base', 'http://localhost:3100').replace(/\/$/, '');
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'itinera-pixel-contrast')));
const SIZES = list('sizes', '1280,1520').map(Number);
const SCHEMES = list('schemes', 'light,dark');
const THEMES = list('themes', 'classic,coastal,alpine,desert,city');
const TRIP = 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in, walkable, nonstop if we can.';
const ARRANGE = opt('arrange', '') ? JSON.parse(fs.readFileSync(path.resolve(opt('arrange', '')), 'utf8')) : null;
const REOPEN = list('reopen', '').map((f) => JSON.parse(fs.readFileSync(path.resolve(f), 'utf8')));
/** The sample search's answer with the arrangement in its plans, as the AI sends it. */
const withArrangement = (ndjson) => ndjson.split('\n').map((line) => { try { const e = JSON.parse(line); if ((e.type === 'result' || e.type === 'layout') && e.result && !e.result.arrange) e.result.arrange = ARRANGE; return JSON.stringify(e); } catch { return line; } }).join('\n');

const die = (m) => { console.error(`pixel-contrast: ${m}`); process.exit(2); };
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) die(`--base must be localhost (got ${host}).`);
fs.mkdirSync(OUT, { recursive: true });

async function loadChromium() {
  for (const root of [process.cwd(), process.env.PW_DIR].filter(Boolean)) {
    const req = createRequire(path.join(path.resolve(root), 'noop.js'));
    for (const name of ['playwright', 'playwright-core']) { try { return req(name).chromium; } catch { /* next */ } }
  }
  return die('Playwright not found (set PW_DIR to a folder whose node_modules has playwright-core).');
}

// ---- In the page: the text lines (box, colour, size) -------------------------------------------------
function textLines() {
  const rgba = (c) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c); return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null; };
  const out = [];
  const vw = innerWidth;
  const vh = innerHeight;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const s = t.data.trim();
    if (!s || /^[\p{Extended_Pictographic}\p{Emoji_Component}\s·|→←↑↓✓✈↗]+$/u.test(s)) continue;
    const el = t.parentElement;
    if (!el || el.closest('[hidden],[aria-hidden="true"],.sr,.srlive,script,style,svg,option')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    let op = 1;
    for (let n = el; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
    if (op < 0.99) continue; // disabled or fading: not text a reader is asked to read
    const color = rgba(cs.color);
    if (!color || color[3] < 0.05) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const size = parseFloat(cs.fontSize);
    const bold = Number(cs.fontWeight) >= 700;
    for (const r of range.getClientRects()) {
      if (r.width < 4 || r.height < 6 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
      // Partly under something pinned on top (the steps strip, the total bar)? The text scrolls under it: skip.
      const cx = Math.min(vw - 1, Math.max(0, r.left + Math.min(r.width / 2, 12)));
      const covered = [0.2, 0.5, 0.8].some((k) => {
        const hit = document.elementFromPoint(cx, Math.min(vh - 1, Math.max(0, r.top + r.height * k)));
        return hit && !(hit === el || el.contains(hit) || hit.contains(el));
      });
      if (covered) continue;
      out.push({ x: Math.max(0, Math.floor(r.left)), y: Math.max(0, Math.floor(r.top)), w: Math.ceil(Math.min(r.right, vw) - Math.max(0, r.left)), h: Math.ceil(Math.min(r.bottom, vh) - Math.max(0, r.top)), color, large: size >= 24 || (bold && size >= 18.66), text: s.slice(0, 48), sel: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].slice(0, 2).map((c) => `.${c}`).join('')}` });
    }
  }
  return out;
}

// ---- In the page: measure lines against the screenshot with the text hidden ----------------------------
async function measure({ b64, lines }) {
  const img = new Image();
  img.src = `data:image/png;base64,${b64}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (r, gg, b) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
  const res = [];
  for (const l of lines) {
    // The glyphs' band (the middle 60% of the line box), so a neighbour's edge at the box's rim doesn't count.
    const y0 = Math.round(l.y + l.h * 0.2);
    const d = g.getImageData(l.x, y0, Math.max(1, Math.min(l.w, c.width - l.x)), Math.max(1, Math.min(Math.round(l.h * 0.6), c.height - y0))).data;
    const ratios = [];
    for (let i = 0; i < d.length; i += 4 * 3) {
      const [br, bg, bb] = [d[i], d[i + 1], d[i + 2]];
      const a = l.color[3];
      const fr = l.color[0] * a + br * (1 - a); const fg = l.color[1] * a + bg * (1 - a); const fb = l.color[2] * a + bb * (1 - a);
      const L1 = lum(fr, fg, fb); const L2 = lum(br, bg, bb);
      ratios.push((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
    }
    ratios.sort((p, q) => p - q);
    const p5 = ratios[Math.floor(ratios.length * 0.05)] || 21;
    res.push({ ...l, ratio: Math.round(p5 * 100) / 100, min: l.large ? 3 : 4.5 });
  }
  return res;
}

const HIDE = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;text-decoration-color:transparent!important;transition:none!important;animation:none!important}::placeholder{color:transparent!important}';

async function check(page, view, tag, report) {
  await page.waitForTimeout(450);
  // The Next.js dev badge is not part of the app (it sat on the plan's total, "$2,598", at the bottom left).
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  const lines = await page.evaluate(textLines);
  const style = await page.addStyleTag({ content: HIDE });
  await page.waitForTimeout(80);
  const b64 = (await page.screenshot()).toString('base64');
  await style.evaluate((el) => el.remove());
  const res = await page.evaluate(measure, { b64, lines });
  const fails = res.filter((r) => r.ratio < r.min);
  // A view with a line under the bar keeps its pictures: as seen, and with the text hidden (what was measured).
  if (fails.length) {
    fs.writeFileSync(path.join(OUT, `fail-${tag}-${view}-hidden.png`), Buffer.from(b64, 'base64'));
    await page.screenshot({ path: path.join(OUT, `fail-${tag}-${view}.png`) });
  }
  const worst = res.reduce((w, r) => (!w || r.ratio < w.ratio ? r : w), null);
  report.push({ tag, view, lines: res.length, fails: fails.map(({ text, sel, ratio, min, x, y }) => ({ text, sel, ratio, min, x, y })), worst: worst && { text: worst.text, sel: worst.sel, ratio: worst.ratio } });
  console.log(`${tag} ${view}: ${res.length} lines, ${fails.length} under the line${worst ? ` (lowest ${worst.ratio} "${worst.text}")` : ''}`);
}

/** A step's first folded group, opened and measured where it is (the fold row and what it opened). */
async function openFold(page, view, tag, report) {
  const fold = page.locator('#mixWrap .mgfold[aria-expanded="false"]').first();
  if (!(await fold.count())) return;
  await fold.scrollIntoViewIfNeeded().catch(() => {});
  await page.evaluate(() => window.scrollBy(0, -160));
  await fold.click().catch(() => {});
  await check(page, view, tag, report);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** The page a window at a time, from the top (each window under the pinned strip). */
async function windows(page, view, tag, report, max = 8) {
  const H = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = await page.evaluate(() => innerHeight);
  for (let y = 0, k = 0; y < H && k < max; y += vh - 160, k++) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await check(page, `${view}-${k}`, tag, report); }
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** A saved trip by its link (store stubbed), walked through its steps: flights, each hotel, the plan. */
async function walkSaved(trip, w, scheme, theme, tag, report) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w <= 1300 ? 800 : 950 }, colorScheme: scheme });
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); return [host, 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname) || u.protocol === 'data:' ? r.continue() : r.abort(); });
  const page = await ctx.newPage();
  await page.addInitScript((t) => { try { sessionStorage.clear(); localStorage.setItem('itinera.theme', t); } catch { /* fine */ } }, theme);
  await page.route('**/api/prefs', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { theme } }) : r.fulfill({ status: 204, body: '' })));
  await page.route(`**/api/runs/${trip.id}/trip`, (r) => r.fulfill({ json: trip }));
  await page.route(`**/api/runs/${trip.id}/chat`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { ok: true, turns: [], at: 0 } }) : r.fulfill({ status: 204, body: '' })));
  const name = `saved-${trip.id.slice(0, 8)}`;
  try {
    await page.goto(`${BASE}/#/trip/${trip.id}`);
    if (!['results', 'plan'].includes(await waitState(page, ['results', 'plan'], 30000))) return;
    await page.waitForTimeout(900);
    await windows(page, `${name}-flights`, tag, report);
    await openFold(page, `${name}-flights-open`, tag, report);
    for (let i = 1; i <= 3; i++) {
      const review = page.locator('#mixReview');
      if ((await review.count()) && (await review.isEnabled())) break;
      const cont = page.locator('#mixWrap [data-step^="hotel"]').last();
      if (!(await cont.count())) break;
      await cont.click(); await page.waitForTimeout(800);
      await windows(page, `${name}-hotel${i}`, tag, report);
      await openFold(page, `${name}-hotel${i}-open`, tag, report);
    }
    const review = page.locator('#mixReview');
    if ((await review.count()) && (await review.isEnabled())) { await review.click(); await page.waitForTimeout(1200); }
    if ((await state(page)) === 'plan') await windows(page, `${name}-plan`, tag, report, 10);
  } finally { await ctx.close(); }
}

const chromium = await loadChromium();
const h = await (await fetch(`${BASE}/api/health`)).json().catch(() => null);
if (!h || h.paid_calls_enabled !== false) die('the server must run with paid calls off (sample data).');
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
const report = [];
const state = (p) => p.evaluate(() => (document.getElementById('op') || {}).dataset?.state || '');
async function waitState(p, want, ms) { const end = Date.now() + ms; while (Date.now() < end) { const s = await state(p); if (want.includes(s)) return s; await p.waitForTimeout(150); } return state(p); }

for (const w of SIZES) for (const scheme of SCHEMES) for (const theme of THEMES) {
  const tag = `${w}__${scheme}__${theme}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: w <= 1300 ? 800 : 950 }, colorScheme: scheme });
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); return [host, 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname) || u.protocol === 'data:' ? r.continue() : r.abort(); });
  const page = await ctx.newPage();
  await page.addInitScript((t) => { try { sessionStorage.clear(); localStorage.setItem('itinera.theme', t); } catch { /* fine */ } }, theme);
  await page.route('**/api/prefs', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { theme } }) : r.fulfill({ status: 204, body: '' })));
  let release = null;
  await page.route('**/api/search', async (r) => { const res = await r.fetch(); const body = ARRANGE ? withArrangement(String(await res.body())) : await res.body(); await new Promise((x) => { release = x; setTimeout(x, 30000); }); return r.fulfill({ response: res, body }); });
  await page.goto(`${BASE}/#/`);
  await waitState(page, ['empty'], 90000);
  await page.waitForTimeout(800);
  await check(page, 'empty', tag, report);
  await page.locator('#askIn').fill(TRIP);
  await page.locator('#askIn').press('Enter');
  if ((await waitState(page, ['asking', 'searching'], 15000)) === 'asking') {
    await page.waitForTimeout(500);
    await check(page, 'asking', tag, report);
    for (let g = 0; g < 5 && (await state(page)) === 'asking'; g++) {
      const wd = page.locator('.opqw').last();
      const week = wd.locator('.dp-week').first();
      if (await week.count()) await week.click(); else { const b = wd.locator('[data-opt],[data-city]').first(); if (await b.count()) await b.click(); }
      await page.waitForTimeout(700);
    }
  }
  if ((await waitState(page, ['searching'], 8000)) === 'searching') { await check(page, 'searching', tag, report); if (release) release(); }
  if ((await waitState(page, ['results'], 40000)) === 'results') {
    await page.waitForTimeout(700);
    await check(page, 'flights', tag, report);
    await page.evaluate(() => window.scrollTo(0, 600));
    await check(page, 'flights-down', tag, report);
    await openFold(page, 'flights-open', tag, report);
    // UX-2 (H10): Your plan straight from Flights (the steps bar) says the hotel was ours ("Suggested for you: … Change").
    const early = page.locator('.opprog [data-opstep="plan"]');
    if (await early.count()) {
      await early.click(); await page.waitForTimeout(1200);
      if ((await state(page)) === 'plan') {
        await page.evaluate(() => window.scrollTo(0, 0));
        await check(page, 'plan-suggested', tag, report);
        const change = page.locator('#sec-status [data-opsugg]').first();
        if (await change.count()) await change.click(); else await page.locator('.opprog [data-opstep="flights"]').click();
        await page.waitForTimeout(1000);
      }
    }
    // UX-1 (H2): the bar's button is the next step ("Continue to the Lisbon hotel →", then "See your plan →").
    // UX-2: "Change" on the plan opened the hotel step: measured as it lands.
    let hotelSeen = false;
    if ((await state(page)) === 'results' && (await page.locator('#mixWrap .hcard').count())) { hotelSeen = true; await check(page, 'hotel', tag, report); }
    for (let i = 0; i < 6 && (await state(page)) === 'results'; i++) {
      const review = page.locator('#mixReview');
      if ((await review.count()) && (await review.isEnabled())) {
        const next = await review.getAttribute('data-opnext');
        await review.click(); await page.waitForTimeout(1000);
        if (next && !hotelSeen) { hotelSeen = true; await check(page, 'hotel', tag, report); }
        if (next) continue;
        break;
      }
      const choose = page.locator('#mixWrap .opchoose:not(.ghost)').first();
      if (await choose.count()) await choose.click(); else break;
      await page.waitForTimeout(800);
      if (i === 0 && !hotelSeen) { hotelSeen = true; await page.evaluate(() => window.scrollTo(0, 0)); await check(page, 'hotel', tag, report); }
    }
    if ((await state(page)) === 'plan') {
      await check(page, 'plan', tag, report);
      const H = await page.evaluate(() => document.documentElement.scrollHeight);
      const vh = await page.evaluate(() => innerHeight);
      for (let y = vh - 160, k = 1; y < H; y += vh - 160, k++) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await check(page, `plan-${k}`, tag, report); }
      // UX-2 (M5): Home right after the trip says where it is kept, over the first page's art.
      const home = page.locator('#opHome');
      if (await home.count()) { await home.click(); await waitState(page, ['empty'], 8000); await page.waitForTimeout(900); await check(page, 'home-after-trip', tag, report); }
    }
  }
  await ctx.close();
  for (const trip of REOPEN) await walkSaved(trip, w, scheme, theme, tag, report);
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const fails = report.flatMap((r) => r.fails.map((f) => ({ ...f, tag: r.tag, view: r.view })));
console.log(`\n${report.length} views, ${report.reduce((n, r) => n + r.lines, 0)} text lines, ${fails.length} under the line. Report: ${path.join(OUT, 'report.json')}`);
for (const f of fails.slice(0, 40)) console.log(`  ${f.tag} ${f.view}: ${f.ratio} < ${f.min} ${f.sel} "${f.text}"`);
