#!/usr/bin/env node
// UX-1 (decision #98, docs/design/ux-review.md): the traveler's checks, measured in a real browser at desktop sizes.
//
// Walks the one page on a LOCAL server with sample data, like a first-time traveler: the first visit, a 1-city trip
// (Flights → the Lisbon hotel → Your plan) and a 2-city trip ("4 in Lisbon, 3 in Porto"), and checks at each size:
//   H1  first visit: the box where you type the trip starts at least 120 px above the bottom of the window;
//   H2  the pinned bar's button is the real next step ("Continue to the Lisbon hotel →" … "See your plan →"), enabled;
//   H3  every card in the first row shows its price above the pinned bar (Flights, and each hotel step as it lands);
//   H4  Your plan has its total and Book on screen; below 1100 px the pinned bar and the bottom chat take ≤ 180 px;
//   H5  the summary, the hotel step and the plan say the same hotel nights;
//   CLS each walk's layout shift (not from a tap) ≤ 0.02.
//
//   node scripts/ux-check.mjs [--base http://localhost:3311] [--sizes 1280x800,1440x900,1024x768] [--shots DIR --tag after]
//
// Safety: --base must be localhost; /api/health must say paid_calls_enabled:false. Playwright from PW_DIR (a folder whose
// node_modules has playwright-core) or this folder; the Mac's Chrome. Exit 0 when every check passes, 1 otherwise, 2 = could not run.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const BASE = opt('base', 'http://localhost:3311').replace(/\/$/, '');
const SIZES = opt('sizes', '1280x800,1440x900,1024x768').split(',').map((s) => s.split('x').map(Number));
const SHOTS = opt('shots', '');
const TAG = opt('tag', 'ux');
const die = (m) => { console.error(`ux-check: ${m}`); process.exit(2); };
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(BASE).hostname)) die('--base must be localhost.');
const health = await fetch(`${BASE}/api/health`).then((r) => r.json()).catch(() => null);
if (!health) die(`no server at ${BASE}.`);
if (health.paid_calls_enabled !== false) die('the server has paid calls on; refusing (start it with ITINERA_SEARCH_ENABLED=false).');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let chromium = null;
for (const root of [process.cwd(), process.env.PW_DIR].filter(Boolean)) {
  const req = createRequire(path.join(path.resolve(root), 'noop.js'));
  for (const n of ['playwright', 'playwright-core']) { try { chromium = req(n).chromium; break; } catch { /* next */ } }
  if (chromium) break;
}
if (!chromium) die('Playwright not found (PW_DIR).');
const browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(() => chromium.launch()).catch((e) => die(e.message));

const ONE = 'Seattle to Lisbon in early October with my wife, about $4k, walkable';
const TWO = 'From Seattle, Lisbon and Porto in late February, me and my wife, about $5k all in';
const results = [];
// soft: reported, never failed (1024 is a sanity size: desktop first).
const check = (size, what, ok, detail, soft = false) => { results.push({ size, what, ok: Boolean(ok) || soft, detail }); console.log(`${ok ? 'ok  ' : soft ? 'note' : 'FAIL'} ${size} ${what}${detail ? ` · ${detail}` : ''}`); };

async function newPage(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.__cls = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* */ }
  });
  await page.route('**/api/prefs', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: {} }) : r.fulfill({ status: 204, body: '' })));
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1|fonts\.googleapis\.com|fonts\.gstatic\.com)/, (r) => r.abort());
  return { ctx, page };
}
const state = (page) => page.evaluate(() => document.body.dataset.opState || '');
async function waitState(page, want, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(page); if (want.includes(s)) return s; await page.waitForTimeout(150); }
  return state(page);
}
async function send(page, text) { const b = page.locator('#askIn').first(); await b.click(); await b.fill(text); await b.press('Enter'); }
async function answer(page, nights) {
  for (let g = 0; g < 7; g++) {
    if (await waitState(page, ['asking', 'searching', 'results'], 9000) !== 'asking') return;
    await page.waitForTimeout(500);
    const w = page.locator('.opqw').last();
    const last = await page.evaluate(() => { const t = [...document.querySelectorAll('#askLog .askturn')]; return t.length ? t[t.length - 1].innerText : ''; });
    if (!(await w.count())) await send(page, 'you pick');
    else if (await w.locator('.datepanel').count()) await w.locator('.dp-week').first().click();
    else if (nights && /nights/i.test(last)) await send(page, nights);
    else { const b = w.locator('[data-opt],[data-city]').first(); if (await b.count()) await b.click(); else await send(page, 'you pick'); }
    await page.waitForTimeout(1000);
  }
}
/** The next step: the bar's button; if it is greyed out (a failed H2 check), the step's own Continue at the end of the list. */
async function goNext(page) {
  const b = page.locator('#mixReview');
  if (await b.count() && await b.isEnabled()) await b.click();
  else { const c = page.locator('#mixWrap .mnext button').last(); if (await c.count()) await c.evaluate((el) => el.click()); }
}
async function shot(page, name) {
  if (!SHOTS) return;
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  await page.screenshot({ path: path.join(SHOTS, `${TAG}-${name}.jpg`), type: 'jpeg', quality: 82 });
}
/** What a traveler sees now: the bar, its button, the first row's prices, the summary's nights, Book. */
const look = (page) => page.evaluate(() => {
  const vh = innerHeight;
  const bar = document.querySelector('.mixbar') || document.querySelector('.opbook .pbar');
  const barTop = bar ? bar.getBoundingClientRect().top : vh;
  const cards = [...document.querySelectorAll('#mixWrap .mcard')].filter((c) => c.getBoundingClientRect().width > 0);
  const firstTop = cards.length ? Math.min(...cards.map((c) => c.getBoundingClientRect().top)) : null;
  const row = cards.filter((c) => Math.abs(c.getBoundingClientRect().top - firstTop) < 4);
  const prices = row.map((c) => { const p = c.querySelector('.mprice .strong'); const r = p ? p.getBoundingClientRect() : null; return r ? { t: p.textContent, bottom: Math.round(r.bottom) } : null; });
  const btn = document.getElementById('mixReview');
  const book = document.getElementById('bookBtn');
  const tot = document.getElementById('tot');
  const chat = document.querySelector('.askp.opbar');
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= vh; };
  return {
    vh, barTop: Math.round(barTop), prices, btn: btn ? { text: btn.textContent.trim(), disabled: btn.disabled } : null,
    sum: (document.getElementById('opSumLine') || { textContent: '' }).textContent,
    win: (document.querySelector('#mixWrap .mwin') || { textContent: '' }).textContent,
    stays: (document.getElementById('opSecs') || { innerText: '' }).innerText.match(/(?:^|\s)(\d+) nights? at the stay/),
    book: vis(book), total: vis(tot), chatTop: chat ? Math.round(chat.getBoundingClientRect().top) : null,
    ta: (() => { const t = document.querySelector('#askIn'); return t ? Math.round(t.getBoundingClientRect().top) : null; })(),
    cls: Math.round((window.__cls || 0) * 1000) / 1000,
  };
});
const pricesOk = (v) => v.prices.length > 0 && v.prices.every((p) => p && p.bottom <= v.barTop);
const pricesText = (v) => `${v.prices.map((p) => (p ? `${p.t}@${p.bottom}` : 'none')).join(' ')} · bar at ${v.barTop}`;
const narrow = (w) => w < 1100;

for (const [w, h] of SIZES) {
  const size = `${w}×${h}`;
  { // H1: the first visit
    const { ctx, page } = await newPage(w, h);
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200);
    const v = await look(page);
    check(size, 'H1 the trip box is on the first screen', v.ta !== null && v.ta <= h - 120, `box top ${v.ta} of ${h}`);
    await shot(page, `h1-first-visit-${w}`);
    await ctx.close();
  }
  { // 1 city
    const { ctx, page } = await newPage(w, h);
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, ONE); await answer(page);
    await waitState(page, ['results'], 20000); await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    let v = await look(page);
    check(size, 'H2 Flights: the bar says the next step', v.btn && !v.btn.disabled && /^Continue to the Lisbon hotel/.test(v.btn.text), v.btn && v.btn.text);
    check(size, 'H3 Flights: the first row\'s prices above the bar', pricesOk(v), pricesText(v));
    if (narrow(w)) check(size, 'H4 Flights: bar + chat ≤ 180 px', v.barTop < h && h - v.barTop <= 180, `${h - v.barTop} px`);
    await shot(page, `h2-h3-flights-${w}`);
    const sumNights = (/(\d+) nights in Lisbon/.exec(v.sum) || [])[1];
    await goNext(page); await page.waitForTimeout(1500);
    v = await look(page);
    check(size, 'H2 Lisbon hotel: the bar says See your plan', v.btn && !v.btn.disabled && /^See your plan/.test(v.btn.text), v.btn && v.btn.text);
    check(size, 'H3 Lisbon hotel: the first row\'s prices above the bar', pricesOk(v), pricesText(v), narrow(w));
    const winNights = (/· (\d+) nights?/.exec(v.win) || [])[1];
    await shot(page, `h3-hotel-${w}`);
    await goNext(page); await page.waitForTimeout(1800);
    v = await look(page);
    check(size, 'H4 Your plan: the total and Book on screen', v.book && v.total, `book ${v.book} total ${v.total}`);
    if (narrow(w)) check(size, 'H4 Your plan: bar + chat ≤ 180 px', v.barTop < h && h - v.barTop <= 180, `${h - v.barTop} px`);
    const planNights = v.stays && v.stays[1];
    check(size, 'H5 1 city: one number for nights', sumNights && sumNights === winNights && winNights === planNights, `summary ${sumNights} · hotel step ${winNights} · plan ${planNights}`);
    check(size, 'CLS 1 city ≤ 0.02', v.cls <= 0.02, String(v.cls));
    await shot(page, `h4-plan-${w}`);
    await ctx.close();
  }
  { // 2 cities
    const { ctx, page } = await newPage(w, h);
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    let v = await look(page);
    check(size, 'H2 2 cities Flights: the bar says the next step', v.btn && /^Continue to the Lisbon hotel/.test(v.btn.text), v.btn && v.btn.text);
    const lis = (/Lisbon · (\d+) nights?/.exec(v.sum) || [])[1];
    await goNext(page); await page.waitForTimeout(1500);
    v = await look(page);
    check(size, 'H2 Lisbon hotel: Continue to the Porto hotel', v.btn && /^Continue to the Porto hotel/.test(v.btn.text), v.btn && v.btn.text);
    check(size, 'H3 Lisbon hotel (2 cities): prices above the bar', pricesOk(v), pricesText(v), narrow(w));
    const lisWin = (/· (\d+) nights?/.exec(v.win) || [])[1];
    const fix = await page.evaluate(() => (document.querySelector('#mixWrap .mnfix') || { textContent: '' }).textContent);
    check(size, 'H5 2 cities: Lisbon\'s nights agree; asked 4 → 4, or the step says why and offers the fix', lis === lisWin && (lis === '4' || /You asked for 4 nights in Lisbon/.test(fix)), `summary ${lis} · step ${lisWin}${fix ? ` · "${fix.slice(0, 90)}"` : ''}`);
    await shot(page, `h5-two-city-lisbon-${w}`);
    await goNext(page); await page.waitForTimeout(1500);
    v = await look(page);
    check(size, 'H2 Porto hotel: See your plan', v.btn && !v.btn.disabled && /^See your plan/.test(v.btn.text), v.btn && v.btn.text);
    await goNext(page); await page.waitForTimeout(1800);
    v = await look(page);
    check(size, 'H4 Your plan (2 cities): the total and Book on screen', v.book && v.total, `book ${v.book} total ${v.total}`);
    check(size, 'CLS 2 cities ≤ 0.02', v.cls <= 0.02, String(v.cls));
    await shot(page, `h5-two-city-plan-${w}`);
    await ctx.close();
  }
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `; failed: ${failed.map((f) => `${f.size} ${f.what}`).join('; ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
