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
// UX-2 (review 2), with the chat's decisions stubbed at /api/ask (as the server's tools make them; no model call):
//   H9  the model reads the first message as exploring; the answer to "Pick a week and we'll start the search" starts it;
//   H10 the flight picked for them is the Recommended card; one tap on another flight stays on Flights and the bar names
//       the hotel step; M9 the hotel step from the steps bar lands with its first prices above the bar;
//   M4  the plan's total says what it covers;
//   H8  a version beside the trip, side by side: the board says the summary's hotel nights.
//   Calendar (Kamal): a date proposal shows the dates on a calendar in the chat; a tap moves them; nothing searched before the yes.
// UX-3 (review 3), sample data made live-looking in the browser (the search's answer marked not-sample, /api/cabin stubbed:
// the same flights at ×1.8 premium economy and ×3.4 business, none in business between the cities; 0 paid calls):
//   H11 premium economy on the flight out, then Business beside it: the tile and the board say the bar's total, the Cabin
//       row says which flights fly which cabin, the Business column never says "Same picks" or "new dates";
//   M12 the Economy pill's "from" is the cheapest card's price, "for 2";
//   H13 one tab, three trips (2 cities, 1 city, the 2 cities again: the server's cached answer): the Lisbon hotel step's
//       bar says "Continue to the Porto hotel →" on the third trip too;
//   M16 at rest a hotel card shows Details, the corner star and Choose (Compare on hover).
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
  // ---- UX-2 (review 2): the chat's decisions stubbed at /api/ask (as the server's tools make them; no model call) ----
  { // H9: the model read the first message as exploring; answering the question that promised the search starts it
    const { ctx, page } = await newPage(w, h);
    const asks = await stubAsk(page, (body, i) => (i === 0 ? { parts: [{ text: 'Let me read your trip.', source: 'trip' }], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: false }], heard: 'trip' } : null));
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, ONE);
    await waitState(page, ['asking'], 15000);
    await page.locator('#askLog .dp-week').first().waitFor({ timeout: 8000 }).catch(() => {});
    const lead = await page.evaluate(() => (document.querySelector('#askLog .opqw .qlead') || { textContent: '' }).textContent);
    await shot(page, `h9-date-question-${w}`);
    await page.locator('#askLog .dp-week').first().click();
    const s = await waitState(page, ['searching', 'results'], 8000);
    await waitState(page, ['results'], 20000); await page.waitForTimeout(800);
    const chat = await page.evaluate(() => document.getElementById('askLog').innerText);
    check(size, 'H9 the answer to "…we\'ll start the search" starts it (model: exploring)', /start the search/.test(lead) && ['searching', 'results'].includes(s) && !/find plans/i.test(chat.replace(/Find plans →/g, '')), `lead "${lead}" · ${s} · asks ${asks.length}`);
    await shot(page, `h9-after-picking-week-${w}`);
    // H10: a tap on a flight card chooses it and stays; the bar names the hotel step; the pick made for them is Recommended.
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    const rec = await page.evaluate(() => { const r = [...document.querySelectorAll('#mixWrap input.mradio[name="mixf"]')].find((x) => x.checked); const c = r && r.closest('.mcard'); return c ? [...c.querySelectorAll('.plab')].map((x) => x.textContent).join(',') : ''; });
    check(size, 'H10 / M2 the flight picked for them is the Recommended card', /Recommended/.test(rec), rec);
    const other = page.locator('#mixWrap .fcard:not(.sel) .mhead').first();
    if (await other.count()) await other.click();
    await page.waitForTimeout(600);
    let v = await look(page);
    const step = await page.evaluate(() => (document.querySelector('.opprog .oppi.now .oppn') || { textContent: '' }).textContent);
    check(size, 'H10 one tap on a flight: still Flights, the bar says the hotel step', step === 'Flights' && v.btn && /^Continue to the Lisbon hotel/.test(v.btn.text), `${step} · ${v.btn && v.btn.text}`);
    await shot(page, `h10-flight-tapped-${w}`);
    // H10: Your plan straight from Flights (the steps bar) says the hotel was ours, with Change.
    await page.locator('.opprog [data-opstep="plan"]').click(); await page.waitForTimeout(1500);
    const early = await page.evaluate(() => (document.querySelector('#sec-status .opsugg') || { textContent: '' }).textContent);
    check(size, 'H10 Your plan before the hotel step: "Suggested for you: … Change"', /^Suggested for you: .+ \(Lisbon hotel\), our Recommended pick\. Change$/.test(early), early || 'none');
    await shot(page, `h10-plan-suggested-${w}`);
    // M9: every way into the hotel step lands with its first prices above the bar: Change, then the steps bar.
    await page.locator('#sec-status [data-opsugg]').click(); await page.waitForTimeout(1200);
    v = await look(page);
    check(size, 'M9 hotel step from "Change" on the plan: first prices above the bar', pricesOk(v), pricesText(v), narrow(w));
    await page.locator('.opprog [data-opstep="flights"]').click(); await page.waitForTimeout(800);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    await page.locator('.opprog [data-opstep="hotel:lisbon"]').click(); await page.waitForTimeout(1200);
    v = await look(page);
    check(size, 'M9 hotel step from the steps bar: first prices above the bar', pricesOk(v), pricesText(v), narrow(w));
    await shot(page, `m9-hotel-from-steps-bar-${w}`);
    // H10: Your plan reached early says the hotel was ours, with Change (Flights → Your plan in the steps bar).
    await page.locator('.opprog [data-opstep="flights"]').click(); await page.waitForTimeout(800);
    const fresh = await page.evaluate(() => document.querySelector('.opprog [data-opstep="plan"]') !== null);
    if (fresh) { await page.locator('.opprog [data-opstep="plan"]').click(); await page.waitForTimeout(1500); }
    const sugg = await page.evaluate(() => (document.querySelector('#sec-status .opsugg') || { textContent: '' }).textContent);
    check(size, 'H10 Your plan after the hotel step was seen: no "Suggested" line', !sugg, sugg || 'none');
    const tsub = await page.evaluate(() => { const c = document.querySelector('#tSub .tcov'); return c && c.getBoundingClientRect().width > 0 ? c.textContent : ''; });
    // Below 1100 px the bar sits on the bottom chat (≤ 180 px together): the line is left to the price breakdown there.
    check(size, 'M4 the total says what it covers (on screen)', /Flights \+ \d+ nights? hotel, incl\. taxes/.test(tsub), tsub || 'not shown below 1100 px', narrow(w));
    v = await look(page);
    check(size, 'CLS UX-2 walk ≤ 0.02', v.cls <= 0.02, String(v.cls));
    await shot(page, `m4-plan-total-${w}`);
    await ctx.close();
  }
  { // H8: a version beside the trip, side by side: the board's nights are the summary's hotel nights
    const { ctx, page } = await newPage(w, h);
    let version = null;
    await stubAsk(page, (body) => {
      if (!/earlier|side by side/.test(body.message)) return null;
      if (/side by side/.test(body.message)) return { parts: [{ text: 'Here they are side by side.', source: 'trip' }], actions: [{ type: 'versions', do: 'board', what: 'Side by side' }] };
      const st = body.view && body.view.stays && body.view.stays[0];
      const end = st ? st.check_out : null;
      const day = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
      if (!end) return null;
      version = { start: day(end, -10), end: day(end, -3) };
      return { parts: [{ text: 'Started one new search beside your trip.', source: 'trip' }], actions: [{ type: 'versions', do: 'add', what: 'Version', add: [{ ops: [{ field: 'dates', value: version }], label: '', sub: '', start: version.start, end: version.end, dest: 'lisbon' }] }] };
    });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, ONE); await answer(page);
    await waitState(page, ['results'], 20000); await page.waitForTimeout(1200);
    await send(page, 'what if we leave 3 days earlier?');
    await page.waitForFunction(() => document.querySelectorAll('#sec-versions [data-vtile]').length === 2 && !document.querySelector('#sec-versions .vtile.busy'), null, { timeout: 20000 }).catch(() => {});
    await send(page, 'side by side'); await page.waitForTimeout(1500);
    const b = await page.evaluate(() => {
      const sum = (document.getElementById('opSumLine') || { textContent: '' }).textContent;
      const cells = [...document.querySelectorAll('#sec-versions .vc small')].map((x) => x.textContent).filter((t) => /night/.test(t));
      const same = (document.querySelector('#sec-versions .vsame') || { textContent: '' }).textContent;
      return { sum, cells, same };
    });
    const n = (/(\d+) nights in Lisbon/.exec(b.sum) || [])[1];
    const all = [...b.cells, b.same].join(' | ');
    check(size, 'H8 the board says the summary\'s hotel nights', n && all.includes(`${n} nights in Lisbon`) && !/\b7 nights\b(?! away)/.test(all), `summary ${n} · board ${all.slice(0, 160)}`);
    await shot(page, `h8-side-by-side-${w}`);
    await ctx.close();
  }
  { // Calendar (Kamal: "AI opens a calendar for user to visualize the dates"): the proposal's dates in the chat, adjusted before the yes
    const { ctx, page } = await newPage(w, h);
    const day = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
    const fmt = (s, e) => { const o = (d) => new Date(`${d}T12:00:00Z`); const m = (d) => o(d).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }); return `${m(s)} ${o(s).getUTCDate()} – ${m(s) === m(e) ? '' : `${m(e)} `}${o(e).getUTCDate()}`; };
    let cur = null;
    const prop = (id, s, e) => ({ id, chips: [`${fmt(s, e)}, 3 days earlier`], note: `Add ${fmt(s, e)} to compare? This runs one more search.`, dates: { current: cur, proposed: [{ start: s, end: e, label: fmt(s, e) }], kind: 'versions' } });
    await stubAsk(page, (body) => {
      if (body.amend) return { proposal: prop('22222222-2222-4222-8222-222222222222', body.amend.start, body.amend.end) };
      if (!/earlier/.test(body.message || '')) return null;
      const st = body.view && body.view.stays && body.view.stays[0];
      if (!st) return null;
      cur = { start: day(st.check_out, -7), end: st.check_out };
      return { parts: [{ text: `I can add ${fmt(day(cur.start, -3), day(cur.end, -3))} next to this trip; it is on the calendar below.`, source: 'trip' }], actions: [], proposal: prop('11111111-1111-4111-8111-111111111111', day(cur.start, -3), day(cur.end, -3)) };
    });
    let searchesAfter = 0;
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, ONE); await answer(page);
    await waitState(page, ['results'], 20000); await page.waitForTimeout(1200);
    await page.route('**/api/search', (r) => { searchesAfter += 1; return r.continue(); });
    await page.evaluate(() => { window.__cls = 0; });
    await send(page, 'what if we leave 3 days earlier?');
    await page.locator('#askLog .opvcal').waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(600);
    // Below 1100 px the conversation is the strip above the composer: a tap opens it as a sheet (the calendar is in it).
    if (narrow(w) && (await page.locator('#opStrip').isVisible().catch(() => false))) { await page.locator('#opStrip').click(); await page.waitForTimeout(500); }
    const c = await page.evaluate(() => {
      const box = document.querySelector('#askLog .opvcal');
      const r = box ? box.getBoundingClientRect() : null;
      const log = document.getElementById('askLog');
      return { rows: box ? box.querySelectorAll('tbody tr').length : 0, fly: box ? box.querySelectorAll('.vcd.fly').length : 0, nights: box ? box.querySelectorAll('.vcd.night').length : 0, cur: box ? box.querySelectorAll('.vcd.cur').length : 0, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, inLog: Boolean(box && log && log.contains(box)) };
    });
    check(size, 'Calendar: the proposal\'s dates on a calendar in the chat (trip grey, new dates ink, flights and nights marked, ≤ 2 months)', c.inLog && c.rows >= 2 && c.rows <= 9 && c.fly === 2 && c.nights >= 5 && c.cur >= 7, `${c.rows} weeks · ${c.w}×${c.h} px · fly ${c.fly} · nights ${c.nights} · trip ${c.cur}`);
    await shot(page, `calendar-proposal-${w}`);
    const first = await page.evaluate(() => (document.querySelector('#askLog .opvcal .vcd.fly') || {}).dataset?.vday || '');
    const earlier = first ? day(first, -1) : '';
    if (earlier) await page.locator(`#askLog .opvcal [data-vday="${earlier}"]`).click();
    await page.waitForTimeout(1200);
    const after = await page.evaluate(() => ({ log: document.getElementById('askLog').innerText, fly: [...document.querySelectorAll('#askLog .opvcal .vcd.fly')].map((x) => x.dataset.vday) }));
    check(size, 'Calendar: a tap moves the new dates (the proposal\'s line follows); nothing is searched before the yes', after.fly[0] === earlier && /Add .* to compare\?/.test(after.log) && searchesAfter === 0, `fly ${after.fly.join(', ')} · searches ${searchesAfter}`);
    const cls = await page.evaluate(() => Math.round((window.__cls || 0) * 1000) / 1000);
    check(size, 'CLS calendar ≤ 0.02', cls <= 0.02, String(cls));
    await shot(page, `calendar-adjusted-${w}`);
    await ctx.close();
  }
  { // H8, 2 cities: the week after, side by side: each city's hotel nights as the summary says them (live: 7 against 3 + 3)
    const { ctx, page } = await newPage(w, h);
    await stubAsk(page, (body) => {
      if (!/week after|side by side/.test(body.message)) return null;
      if (/side by side/.test(body.message)) return { parts: [{ text: 'Here they are side by side.', source: 'trip' }], actions: [{ type: 'versions', do: 'board', what: 'Side by side' }] };
      const st = body.view && body.view.stays;
      const end = st && st.length > 1 ? st[st.length - 1].check_out : null;
      const day = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
      if (!end) return null;
      const v2 = { start: day(end, 0), end: day(end, 7) };
      return { parts: [{ text: 'Started one new search beside your trip.', source: 'trip' }], actions: [{ type: 'versions', do: 'add', what: 'Version', add: [{ ops: [{ field: 'dates', value: v2 }], label: '', sub: '', start: v2.start, end: v2.end, dest: 'lisbon' }] }] };
    });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1200);
    await send(page, 'what if we went the week after?');
    await page.waitForFunction(() => document.querySelectorAll('#sec-versions [data-vtile]').length === 2 && !document.querySelector('#sec-versions .vtile.busy'), null, { timeout: 25000 }).catch(() => {});
    await send(page, 'side by side'); await page.waitForTimeout(1500);
    const b = await page.evaluate(() => ({
      sum: (document.getElementById('opSumLine') || { textContent: '' }).textContent,
      board: [...document.querySelectorAll('#sec-versions .vc small'), document.querySelector('#sec-versions .vsame')].filter(Boolean).map((x) => x.textContent).join(' | '),
    }));
    const lis = (/Lisbon · (\d+) nights?/.exec(b.sum) || [])[1];
    const por = (/Porto · (\d+) nights?/.exec(b.sum) || [])[1];
    check(size, 'H8 2 cities: the board says each city\'s nights as the summary does', lis && por && b.board.includes(`Lisbon ${lis} nights · Porto ${por} nights`) && !/\b7 nights\b(?! away)/.test(b.board), `summary ${lis} + ${por} · board ${b.board.slice(0, 140)}`);
    await shot(page, `h8-two-city-side-by-side-${w}`);
    await ctx.close();
  }
}
/**
 * UX-3: the sample search's answer, marked not-sample so the cabins can be priced (the page then asks /api/cabin, stubbed
 * here: the leg's own flights that pass, ×1.8 premium economy / ×3.4 business, none in business between the cities).
 */
async function liveLooking(page) {
  const legs = {};
  await page.route('**/api/search', async (r) => {
    const res = await r.fetch();
    const text = await res.text();
    const out = text.split('\n').map((line) => {
      if (!line.trim()) return line;
      try { const ev = JSON.parse(line); if (ev.type === 'result' || ev.type === 'layout') { if (ev.type === 'result') ev.sample = false; for (const l of (ev.result && ev.result.legs) || []) legs[l.key] = l; return JSON.stringify(ev); } } catch { /* as it came */ }
      return line;
    }).join('\n');
    return r.fulfill({ status: res.status(), headers: res.headers(), body: out });
  });
  const calls = [];
  await page.route('**/api/cabin', async (r) => {
    const b = JSON.parse(r.request().postData() || '{}');
    calls.push(`${b.cabin}:${b.leg}`);
    const l = legs[b.leg];
    if (b.cached_only) return r.fulfill({ status: 404, json: { reason: 'not_cached' } });
    if (!l || (b.cabin === 'business' && b.leg === 'between')) return r.fulfill({ json: { flights: [], closest: false, looked: 0, checked_at: new Date().toISOString() } });
    const k = b.cabin === 'business' ? 3.4 : 1.8;
    const flights = l.flights.filter((f) => !(f.failures || []).length).slice(0, 4).map((f) => ({ ...f, id: `${b.cabin}:${f.id}`, cabin: b.cabin, total: Math.round(f.total * k) }));
    return r.fulfill({ json: { flights, closest: false, checked_at: new Date().toISOString() } });
  });
  return calls;
}
const fmt$ = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

for (const [w, h] of SIZES.filter(([x]) => x === 1280)) {
  const size = `${w}×${h}`;
  { // H11 + M12 + M16: cabins on the board and the tiles; "from" on the pills; a quiet hotel card
    const { ctx, page } = await newPage(w, h);
    await liveLooking(page);
    await stubAsk(page, (body) => (/business/.test(body.message || '') ? { parts: [{ text: 'Business is beside your trip now.', source: 'trip' }], actions: [{ type: 'cabin', what: 'Business beside your trip', cabin: 'business', legs: [], mode: 'version' }] } : null));
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1500);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    const pill = await page.evaluate(() => {
      const p = document.querySelector('#mixWrap [data-cableg="0"][data-cabin="economy"] .cabp');
      const sec = p && p.closest('section');
      const prices = sec ? [...sec.querySelectorAll('.mcard .mprice .strong')].map((x) => Number(x.textContent.replace(/[^0-9]/g, ''))) : [];
      const party = Number(((sec && sec.querySelector('.mcard .mprice small')) || { textContent: '' }).textContent.replace(/[^0-9]/g, '')) || 1;
      return { pill: p ? p.textContent : '', low: prices.length ? Math.min(...prices) : null, party };
    });
    check(size, 'M12 the Economy pill\'s "from" is the cheapest card shown, "for N" as the cards say', pill.low !== null && pill.pill === `from ${fmt$(pill.low)}${pill.party > 1 ? ` for ${pill.party}` : ''}`, `${pill.pill} · cards from ${pill.low} for ${pill.party}`);
    await shot(page, `m12-cabin-control-${w}`);
    await page.locator('#mixWrap [data-cableg="0"][data-cabin="premium_economy"]').click();
    await page.waitForFunction(() => document.querySelector('#mixWrap [data-cableg="0"][aria-checked="true"]')?.dataset.cabin === 'premium_economy', null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    const barTotal = await page.evaluate(() => Number((document.querySelector('.ibtot') || { dataset: {} }).dataset.total));
    await send(page, 'what would the whole trip cost in business class?');
    await page.waitForFunction(() => document.querySelectorAll('#sec-versions .vhead').length === 2, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
    const b = await page.evaluate(() => {
      const box = document.getElementById('sec-versions');
      const heads = [...box.querySelectorAll('.vhead')];
      const on = heads.findIndex((x) => x.classList.contains('on'));
      const row = (name) => { const l = [...box.querySelectorAll('.vrl')].find((r) => r.textContent === name); const out = []; for (let el = l && l.nextElementSibling; el && el.classList.contains('vc'); el = el.nextElementSibling) out.push(el.innerText.replace(/\s+/g, ' ').trim()); return out; };
      return { on, heads: heads.map((x) => x.innerText.replace(/\s+/g, ' ')), totals: [...box.querySelectorAll('.vc.vct .vm')].map((x) => x.textContent), cabin: row('Cabin'), text: box.innerText };
    });
    check(size, 'H11 the board\'s column on screen is the bar\'s total (premium economy out)', b.on >= 0 && b.totals[b.on] === fmt$(barTotal), `bar ${fmt$(barTotal)} · board ${b.totals.join(' / ')}`);
    check(size, 'H11 the Cabin row says which flights fly which cabin; Business never "Same picks" or "new dates"', b.cabin.length === 2 && /Premium economy on 1 of 3 flights/.test(b.cabin[b.on]) && /Business on 2 of 3 flights/.test(b.cabin[1 - b.on]) && /Economy: Lisbon → Porto/.test(b.cabin[1 - b.on]) && !/Same picks|new dates|Same flights/.test(b.heads.join(' ')), `${b.cabin.join(' | ')} · heads ${b.heads.join(' | ')}`);
    await shot(page, `h11-board-${w}`);
    await page.locator('#vsClose').click(); await page.waitForTimeout(800);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    const t = await page.evaluate(() => [...document.querySelectorAll('#sec-versions .vtile')].map((x) => ({ on: x.classList.contains('on'), tot: (x.querySelector('.vtot') || {}).textContent || '', line: (x.querySelector('.vline') || {}).textContent || '' })));
    const onT = t.find((x) => x.on) || {};
    const bizT = t.find((x) => !x.on) || {};
    check(size, 'H11 the tile on screen says the bar\'s total; the Business tile names the flight that stays economy', (onT.tot || '').startsWith(fmt$(barTotal)) && bizT.line === 'Lisbon → Porto in economy', `on ${onT.tot} · business "${bizT.line}"`);
    await shot(page, `h11-tiles-${w}`);
    // M16: a hotel card at rest.
    await page.locator('.opprog [data-opstep="hotel:lisbon"]').click(); await page.waitForTimeout(1200);
    await page.mouse.move(5, 5);
    const card = await page.evaluate(() => {
      const c = document.querySelector('#mixWrap .mgrid .hcard');
      if (!c) return null;
      const seen = (el) => { if (!el) return false; const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && r.width > 2 && r.height > 2; };
      const ctl = [...c.querySelectorAll('button, input, a.msnap')].filter((el) => seen(el) && !el.closest('.msnap'));
      return { n: ctl.length, names: ctl.map((el) => el.getAttribute('aria-label') || el.textContent.trim()).map((x) => x.slice(0, 24)) };
    });
    check(size, 'M16 a hotel card at rest: at most 3 controls besides its map (Details, the star, Choose)', card && card.n <= 3, card ? card.names.join(' | ') : 'no card');
    await shot(page, `m16-hotel-card-${w}`);
    await ctx.close();
  }
  { // H13: one tab, three trips; the third (the same 2-city trip, the server's cached answer) never skips the Porto hotel
    const { ctx, page } = await newPage(w, h);
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    const home = async () => { await page.locator('#opHome').first().click(); await page.waitForTimeout(800); };
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1200);
    await goNext(page); await page.waitForTimeout(1000); await goNext(page); await page.waitForTimeout(1000);
    await home();
    await send(page, ONE); await answer(page);
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1200);
    await goNext(page); await page.waitForTimeout(1000);
    await home();
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1200);
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
    await goNext(page); await page.waitForTimeout(1500);
    const v = await look(page);
    const step = await page.evaluate(() => (document.querySelector('.opprog .oppi.now .oppn') || { textContent: '' }).textContent);
    check(size, 'H13 the third trip in one tab: the Lisbon hotel step\'s bar says "Continue to the Porto hotel →"', step === 'Lisbon hotel' && v.btn && /^Continue to the Porto hotel/.test(v.btn.text), `${step} · ${v.btn && v.btn.text}`);
    await shot(page, `h13-two-city-bar-${w}`);
    await ctx.close();
  }
  { // UX-4: a cabin proposal's tapped yes runs exactly its fare checks (live: none ran); a Business version, then the plan
    const { ctx, page } = await newPage(w, h);
    const calls = await liveLooking(page);
    const PID = '11111111-2222-4333-8444-000000000001';
    let last = '';
    await stubAsk(page, (body) => {
      const m = body.message || '';
      if (/premium/.test(m)) { last = 'pe'; return { parts: [{ text: 'I can check premium economy on the flight home.', source: 'trip' }], proposal: { id: PID, chips: ['Premium economy next to Economy on Porto → Seattle'], note: 'This checks premium economy fares on 1 flight (1 search).', kind: 'cabin', yes: 'Yes, check the fares' } }; }
      if (body.tap_yes && last === 'pe') return { parts: [{ text: 'Checking now.', source: 'trip' }], actions: [{ type: 'cabin', what: 'Premium economy next to Economy', cabin: 'premium_economy', legs: ['home'], mode: 'compare', proposal_id: PID }] };
      if (/business/.test(m)) return { parts: [{ text: 'Business is beside your trip now.', source: 'trip' }], actions: [{ type: 'cabin', what: 'Business beside your trip', cabin: 'business', legs: [], mode: 'version' }] };
      return null;
    });
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    const skip = page.locator('[data-opthskip]'); if (await skip.count()) await skip.first().click();
    await send(page, TWO); await answer(page, '4 in Lisbon, 3 in Porto');
    await waitState(page, ['results'], 25000); await page.waitForTimeout(1200);
    await send(page, 'can you compare economy and premium economy on the flight home?'); await page.waitForTimeout(1500);
    const yes = page.locator('[data-askyes]');
    const hadYes = await yes.count();
    if (hadYes) await yes.click();
    await page.waitForTimeout(2000);
    const line = await page.evaluate(() => document.getElementById('askLog').innerText);
    check(size, 'UX-4 a cabin proposal has a tapped Yes; it runs exactly its 1 fare check and the chat says the prices', hadYes && calls.filter((c) => c.startsWith('premium_economy:')).length === 1 && /Porto → Seattle: Economy \$[\d,]+ · Premium economy \$[\d,]+/.test(line), `yes ${hadYes} · calls ${calls.join(',')}`);
    await send(page, 'what would the whole trip cost in business class?');
    await page.waitForFunction(() => document.querySelectorAll('#sec-versions .vhead').length === 2, null, { timeout: 15000 }).catch(() => {});
    await page.locator('#vsClose').click().catch(() => {}); await page.waitForTimeout(800);
    await page.locator('.opprog [data-opstep="hotel:lisbon"]').click(); await page.waitForTimeout(900);
    const atLisbon = await page.evaluate(() => (document.querySelector('.opprog .oppi.now .oppn') || {}).textContent);
    for (let k = 0; k < 2 && (await state(page)) !== 'plan'; k++) { await goNext(page); await page.waitForTimeout(1000); }
    check(size, 'UX-4 (H16) with a Business version beside the trip, the steps bar and the bar reach the hotel and the plan', atLisbon === 'Lisbon hotel' && (await state(page)) === 'plan', `${atLisbon} · ${await state(page)}`);
    await shot(page, `ux4-business-version-plan-${w}`);
    await ctx.close();
  }
}

/** UX-2: /api/ask answered by a script (the model's decisions as the server's tools make them); null = the server's own answer. */
async function stubAsk(page, script) {
  const asks = [];
  await page.route('**/api/ask', async (r) => {
    let body = {};
    try { body = JSON.parse(r.request().postData() || '{}'); } catch { body = {}; }
    const out = script(body, asks.length);
    asks.push(body);
    if (!out) return r.continue();
    return r.fulfill({ json: { cites: [], proposal: null, tools: [], ...out } });
  });
  return asks;
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? `; failed: ${failed.map((f) => `${f.size} ${f.what}`).join('; ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
