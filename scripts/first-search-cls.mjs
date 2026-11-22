#!/usr/bin/env node
// Arranged audit (2026-11-22): the layout shift of a FIRST search, state by state, with what moved.
//
// The polish audit (scripts/polish-shots.mjs) holds the whole search answer and hands it over at once, so it
// never sees the search stream as a traveler does: the steps ticking, the first flights arriving leg by leg,
// the plans landing, the late layout. This script replays a saved trip as that stream, with the live run's
// timings, on a LOCAL sample server (no paid call): the chat's go-ahead, the reading, the trip check, the
// searching rows, the first flights, the plans, the layout. Every layout shift is attributed to the state it
// happened in (start page, reading, asking, searching, results) and to the elements that moved.
//
//   node scripts/first-search-cls.mjs --trip FILE[,FILE] [--base http://localhost:3100] [--sizes 1280,1520]
//        [--schemes light,dark] [--themes coastal] [--speed 1] [--arrange FILE] [--read-early] [--serial] [--out DIR] [--budget 0.02]
//   --trip     saved trips (the body of GET /api/runs/<id>/trip). Its brief is the reading's answer, its result
//              the plans; the first flights are judged from its own flights by the page's code (firstFlights).
//   --arrange  an arrangement ({ steps, plan }) for a trip that has none (a sample trip): what the AI would send.
//   --read-early  the traveler scrolls down to the first flights while the hotels are searched (the plans then
//              land holding the card being read).
//   --speed    1 = the live run's pace (plans at ~36 s on 2 cities since SPEED-1, ~40 s on 1); 0.25 runs 4× faster.
//   --serial   a 2-city stream at the pace before SPEED-1 (one leg, then one city at a time; plans at ~49 s).
//
// Safety: --base must be localhost and /api/health must say paid_calls_enabled:false; every request to another
// host is aborted except Google Fonts. Exit 0 with a table; 1 when a state is over the budget; 2 = could not run.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { firstFlights } from '../src/curation/rank.js';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const list = (n, d) => opt(n, d).split(',').map((s) => s.trim()).filter(Boolean);
const die = (m) => { console.error(`first-search-cls: ${m}`); process.exit(2); };

const BASE = opt('base', 'http://localhost:3100').replace(/\/$/, '');
const OUT = path.resolve(opt('out', path.join(os.tmpdir(), 'itinera-first-search')));
const SIZES = list('sizes', '1280,1520').map(Number);
const SCHEMES = list('schemes', 'light');
const THEMES = list('themes', 'coastal');
const SPEED = Number(opt('speed', '1')) || 1;
const BUDGET = Number(opt('budget', '0.02'));
const TRACE = argv.includes('--trace'); // rects of the page's parts every 250 ms and a shot at each state (debugging)
const READ = argv.includes('--read-early'); // the traveler scrolls to the first flights while the hotels are searched
const SERIAL = argv.includes('--serial'); // a 2-city stream at the pace before SPEED-1 (rev 00188)
const ARRANGE = opt('arrange', '') ? JSON.parse(fs.readFileSync(path.resolve(opt('arrange', '')), 'utf8')) : null;
const TRIPS = list('trip', '').map((f) => {
  const body = JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));
  if (!body || !body.result || !body.brief) die(`--trip ${f}: not a saved trip (GET /api/runs/<id>/trip body).`);
  if (ARRANGE && !body.result.arrange) body.result.arrange = ARRANGE;
  return { name: path.basename(f).replace(/\.json$/, ''), body };
});
if (!TRIPS.length) die('--trip FILE is required (a saved trip).');
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) die(`--base must be localhost (got ${host}).`);
const ALLOWED = new Set([host, 'fonts.googleapis.com', 'fonts.gstatic.com']);
fs.mkdirSync(OUT, { recursive: true });

// ---- The stream, as the live run sent it --------------------------------------------------------------
const wait = (ms) => new Promise((r) => setTimeout(r, Math.round(ms * SPEED)));
const okFlight = (f) => Number.isFinite(f && f.total) && !((f && f.failures) || []).length;
function early(flights, brief, config) {
  try { const all = (flights || []).filter((f) => Number.isFinite(f.total)); return firstFlights({ flights: all, good: all.filter(okFlight) }, brief, config); } catch { return null; }
}

/** The events of one search, each with the delay before it (ms at speed 1): the live 2-city run's pace. */
function events(trip) {
  const r = trip.body.result;
  const b = trip.body.brief;
  const cfg = r.effective_config || {};
  const id = trip.body.id;
  const arr = r.arrange || null;
  const firstArr = arr ? { steps: Object.fromEntries(Object.entries(arr.steps || {}).filter(([k]) => k.startsWith('flights'))), ...(arr.plan ? { plan: arr.plan } : {}) } : null;
  const first = { ...r, ...(firstArr ? { arrange: firstArr } : {}) };
  delete first.layout;
  const out = [[0, { type: 'run', run_id: id }]];
  const ev = (ms, e) => out.push([ms, e]);
  if (r.multi && !SERIAL) {
    // SPEED-1 (rev 00188): the legs at once; each city's hotels once its dates are known (≤ 2 at once); plans at ~36 s.
    ev(150, { type: 'step', step: 'flights', status: 'running', source: 'Ignav' });
    for (const leg of r.legs || []) ev(10, { type: 'step', step: 'part', part: `leg:${leg.key}`, status: 'running' });
    const legDone = [9000, 2000, 2000];
    (r.legs || []).forEach((leg, i) => {
      const e = early(leg.flights, b, cfg);
      ev(legDone[i] ?? 1500, { type: 'step', step: 'part', part: `leg:${leg.key}`, status: 'done', looked: (leg.flights || []).length, ...(e ? { passed: e.passed } : {}) });
      if (e && e.picks.length) ev(5, { type: 'flights', run_id: id, part: `leg:${leg.key}`, ...e });
      if (i === 0) { ev(50, { type: 'step', step: 'stays', status: 'running', source: 'LiteAPI' }); ev(10, { type: 'step', step: 'part', part: `city:${(r.cities || [])[0]?.city}`, status: 'running' }); }
      if (i === 1 && (r.cities || [])[1]) ev(10, { type: 'step', step: 'part', part: `city:${r.cities[1].city}`, status: 'running' });
    });
    (r.cities || []).forEach((c, i) => ev(i === 0 ? 9000 : 5000, { type: 'step', step: 'part', part: `city:${c.city}`, status: 'done', looked: 160, passed: 40 }));
  } else if (r.multi) {
    // --serial: the pace before SPEED-1 (one leg, then one city, at a time; plans at ~49 s), as the 0.276 run had.
    ev(150, { type: 'step', step: 'flights', status: 'running', source: 'Ignav' });
    (r.legs || []).forEach((leg, i) => {
      if (i) ev(50, { type: 'step', step: 'flights', status: 'running', source: 'Ignav' });
      ev(20, { type: 'step', step: 'part', part: `leg:${leg.key}`, status: 'running' });
      const e = early(leg.flights, b, cfg);
      ev(i === 0 ? 9000 : 5500, { type: 'step', step: 'part', part: `leg:${leg.key}`, status: 'done', looked: (leg.flights || []).length, ...(e ? { passed: e.passed } : {}) });
      if (e && e.picks.length) ev(5, { type: 'flights', run_id: id, part: `leg:${leg.key}`, ...e });
    });
    ev(100, { type: 'step', step: 'stays', status: 'running', source: 'LiteAPI' });
    (r.cities || []).forEach((c, i) => {
      ev(20, { type: 'step', step: 'part', part: `city:${c.city}`, status: 'running' });
      ev(i === 0 ? 11000 : 8000, { type: 'step', step: 'part', part: `city:${c.city}`, status: 'done', looked: 160, passed: 40 });
    });
  } else {
    ev(150, { type: 'step', step: 'flights', status: 'running', source: 'Ignav' });
    const e = early(r.flights, b, cfg);
    ev(12000, { type: 'step', step: 'flights', status: 'done', looked: (r.flights || []).length, ...(e ? { passed: e.passed } : {}), source: 'Ignav' });
    if (e && e.picks.length) ev(5, { type: 'flights', run_id: id, part: 'trip', ...e });
    ev(100, { type: 'step', step: 'stays', status: 'running', source: 'LiteAPI' });
    ev(22000, { type: 'step', step: 'stays', status: 'done', looked: (r.stays || []).length, passed: (r.stays || []).length });
  }
  const c = r.counts || {};
  ev(4000, { type: 'step', step: 'flights', status: 'done', looked: (c.flights && c.flights.looked) || 0, passed: (c.flights && c.flights.passed) || 0 });
  ev(5, { type: 'step', step: 'stays', status: 'done', looked: (c.stays && c.stays.looked) || 0, passed: (c.stays && c.stays.passed) || 0 });
  ev(5, { type: 'step', step: 'plans', status: 'done', passed: (r.plans || []).length });
  ev(5, { type: 'result', run_id: id, sample: false, result: first, now: Date.now(), rating_open: false });
  ev(3000, { type: 'layout', run_id: id, layout: r.layout || {}, result: r });
  return out;
}

let current = null; // the trip the next POST streams
const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST' || !current) { res.writeHead(404); res.end(); return; }
  req.resume();
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
  let open = true;
  res.on('close', () => { open = false; });
  const ping = setInterval(() => open && res.write(`${JSON.stringify({ type: 'ping' })}\n`), 10000 * SPEED);
  for (const [ms, e] of events(current)) { await wait(ms); if (!open) break; res.write(`${JSON.stringify(e)}\n`); }
  clearInterval(ping);
  await wait(300);
  res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const STREAM = `http://127.0.0.1:${server.address().port}/stream`;
ALLOWED.add('127.0.0.1');

// ---- The page -------------------------------------------------------------------------------------------
async function loadChromium() {
  for (const root of [process.cwd(), process.env.PW_DIR].filter(Boolean)) {
    const req = createRequire(path.join(path.resolve(root), 'noop.js'));
    for (const name of ['playwright', 'playwright-core']) { try { return req(name).chromium; } catch { /* next */ } }
  }
  return die('Playwright not found (set PW_DIR to a folder whose node_modules has playwright-core).');
}

/** In the page, before any script: every layout shift (value, sources) and every state change, by time. */
function instrument(theme) {
  window.__fs = { shifts: [], states: [] };
  const desc = (n) => { const d = n && n.nodeType === 1 ? n : n && n.parentElement; if (!d) return '?'; const c = typeof d.className === 'string' && d.className.trim() ? `.${d.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''; return `${d.tagName.toLowerCase()}${d.id ? `#${d.id}` : ''}${c}`; };
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        window.__fs.shifts.push({ t: e.startTime, v: e.value, input: e.hadRecentInput, src: (e.sources || []).slice(0, 4).map((s) => `${desc(s.node)} y ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)} h ${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.height)}`) });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch { /* old browser */ }
  const note = () => { const s = document.body && document.body.dataset.opState; const last = window.__fs.states[window.__fs.states.length - 1]; if (s && (!last || last.s !== s)) window.__fs.states.push({ t: performance.now(), s }); };
  document.addEventListener('DOMContentLoaded', () => { note(); new MutationObserver(note).observe(document.body, { attributes: true, attributeFilter: ['data-op-state'] }); });
  try { localStorage.setItem('itinera.theme', theme); sessionStorage.clear(); } catch { /* fine */ }
}

const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

async function run(browser, trip, combo) {
  const ctx = await browser.newContext({ viewport: { width: combo.w, height: combo.w > 1300 ? 950 : 800 }, colorScheme: combo.scheme });
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); return ALLOWED.has(u.hostname) || u.protocol === 'data:' ? r.continue() : r.abort(); });
  const page = await ctx.newPage();
  await page.addInitScript(instrument, combo.theme);
  await page.route('**/api/prefs', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { theme: combo.theme } }) : r.fulfill({ status: 204, body: '' })));
  // The chat's go-ahead (3.0 s, as the live chat) and the reading (2.6 s) answer with the trip's own brief.
  let asks = 0;
  await page.route('**/api/ask', async (r) => { asks++; await wait(3000); return r.fulfill({ json: asks === 1 ? PLAN : { parts: [{ text: 'Noted.', source: 'our_data' }], cites: [], actions: [], proposal: null, tools: [] } }); });
  await page.route('**/api/trips', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await wait(2600); return r.fulfill({ json: { brief: trip.body.brief, source: 'claude', note: null, intake_id: 'replay' } }); });
  current = trip;
  await page.route('**/api/search', (r) => r.continue({ url: STREAM }));
  await page.route(`**/api/runs/${trip.body.id}/trip`, (r) => r.fulfill({ json: trip.body }));
  await page.route(`**/api/runs/${trip.body.id}/chat`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { ok: true, turns: [], at: 0 } }) : r.fulfill({ status: 204, body: '' })));
  await page.goto(`${BASE}/#/`);
  await page.waitForFunction(() => document.body.dataset.opState === 'empty');
  await page.waitForTimeout(1200);
  const box = page.locator('#askIn').first();
  await box.click();
  await box.fill(String(trip.body.text || '').split('\n')[0]);
  await box.press('Enter');
  // A question left open after the reading: one go-ahead in words, as the live run did.
  const t0 = Date.now();
  let said = false;
  let read = false;
  let lastSt = '';
  const trace = [];
  for (;;) {
    await page.waitForTimeout(TRACE ? 250 : 500);
    const st = await page.evaluate(() => document.body.dataset.opState);
    if (TRACE) {
      trace.push(await page.evaluate(() => ({ t: Math.round(performance.now()), st: document.body.dataset.opState, sy: Math.round(scrollY), rects: Object.fromEntries(['op', 'opHero', 'sec-summary', 'opProg', 'sec-status', 'opSecs', 'sec-early', 'opChatSlot', 'askPanel', 'opCompose'].map((id) => { const el = document.getElementById(id); if (!el) return [id, null]; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return [id, `${Math.round(r.y)}+${Math.round(r.height)}${el.hidden ? ' hidden' : ''}${cs.display === 'none' ? ' none' : ''}${cs.opacity !== '1' ? ` op${Number(cs.opacity).toFixed(2)}` : ''}${cs.position !== 'static' ? ` ${cs.position}` : ''}`]; })) })));
      if (st !== lastSt) { await page.screenshot({ path: path.join(OUT, `trace-${trip.name}-${combo.w}-${String(trace.length).padStart(3, '0')}-${st}.png`) }); lastSt = st; }
    }
    if (st === 'results' || st === 'plan') break;
    // --read-early: the traveler scrolls down to read the first flights while the hotels are searched (a wheel).
    if (READ && st === 'searching' && !read) {
      const y = await page.evaluate(() => { const c = document.querySelector('#sec-early [data-ref]'); return c ? Math.round(c.getBoundingClientRect().top - innerHeight * 0.35) : null; });
      if (y !== null && y > 0) { read = true; await page.mouse.move(300, 400); await page.mouse.wheel(0, y); }
    }
    if (st === 'asking' && !said && Date.now() - t0 > 9000 * SPEED + 6000) { said = true; await box.fill('You pick, please find plans.'); await box.press('Enter'); }
    if (Date.now() - t0 > 240000) break;
  }
  await page.waitForTimeout(Math.max(6000, 6000 * SPEED));
  const shot = path.join(OUT, `${trip.name}__${combo.w}__${combo.scheme}__${combo.theme}.png`);
  await page.screenshot({ path: shot });
  const data = await page.evaluate(() => window.__fs);
  if (TRACE) fs.writeFileSync(path.join(OUT, `trace-${trip.name}-${combo.w}.json`), JSON.stringify(trace, null, 0).replace(/},{/g, '},\n{'));
  await ctx.close();
  // Each shift belongs to the state it happened in.
  const stateAt = (t) => { let s = 'load'; for (const x of data.states) if (x.t <= t) s = x.s; return s; };
  const per = {};
  const rows = [];
  for (const s of data.shifts) {
    const st = stateAt(s.t);
    if (!s.input) per[st] = (per[st] || 0) + s.v;
    rows.push({ t: Math.round(s.t), v: Math.round(s.v * 10000) / 10000, st, input: s.input, src: s.src });
  }
  const total = Object.values(per).reduce((a, b) => a + b, 0);
  return { trip: trip.name, ...combo, total: Math.round(total * 1000) / 1000, per: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, Math.round(v * 1000) / 1000])), states: data.states.map((x) => `${Math.round(x.t)} ${x.s}`), shifts: rows };
}

const h = await (async () => { try { const r = await fetch(`${BASE}/api/health`); return r.ok ? await r.json() : null; } catch { return null; } })();
if (!h) die(`no server at ${BASE}.`);
if (h.paid_calls_enabled !== false) die('the server has paid calls on (paid_calls_enabled is not false); refusing.');
const chromium = await loadChromium();
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const results = [];
let over = 0;
try {
  for (const trip of TRIPS) for (const w of SIZES) for (const scheme of SCHEMES) for (const theme of THEMES) {
    const r = await run(browser, trip, { w, scheme, theme });
    results.push(r);
    const bad = Object.entries(r.per).filter(([, v]) => v > BUDGET);
    over += bad.length;
    console.log(`${r.trip} ${w} ${scheme} ${theme}: total ${r.total} · ${Object.entries(r.per).map(([k, v]) => `${k} ${v}`).join(' · ') || 'no shift'}${bad.length ? `  OVER: ${bad.map(([k]) => k).join(', ')}` : ''}`);
    for (const s of r.shifts) if (s.v >= 0.001) console.log(`   t=${s.t} ${s.st}${s.input ? ' (input)' : ''} ${s.v}  ${s.src.join(' | ')}`);
  }
} finally {
  await browser.close();
  server.close();
}
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 1));
console.log(`→ ${OUT}/report.json${over ? ` · ${over} state(s) over ${BUDGET}` : ` · every state ≤ ${BUDGET}`}`);
process.exit(over ? 1 : 0);
