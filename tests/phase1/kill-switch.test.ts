// B2 (public release, #127): the kill switch drill, offline. ITINERA_SEARCH_ENABLED=false (anything but exactly
// "true") must stop every paid call path, with every key present, and the page must say so calmly.
// Runbook: docs/runbook.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readSettings, publicStatus } from '../../lib/settings.ts';
import { Budget } from '../../lib/cost.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { cabinFlights } from '../../lib/cabin.ts';
import { readWithHaiku } from '../../lib/intake/haiku.ts';
import { learnCities } from '../../lib/places-learned.ts';
import { askStatusFor, askStateHtml } from '../../src/ui/chat.js';
import { searchFailure } from '../../src/curation/present.js';
import { data, NOW, lisbonBrief } from './helpers.ts';

const KEYS = { ANTHROPIC_API_KEY: 'test-an', IGNAV_API_KEY: 'test-ig', LITEAPI_KEY: 'test-la', TRAVELPAYOUTS_TOKEN: 'test-tp' };
const off = (extra: Record<string, string> = {}) => readSettings({ ITINERA_SEARCH_ENABLED: 'false', ...KEYS, ...extra });

/** A network that records every call and answers none: the drill passes only if it stays empty. */
function wire() {
  const calls: string[] = [];
  const fn = async (url: string) => { calls.push(String(url)); throw new Error('the kill switch let a call through'); };
  return { calls, fn: fn as any };
}

test('drill: the switch reads off for anything but exactly "true"; /api/health says paid calls are off and every source is sample data', () => {
  for (const v of [undefined, '', 'false', 'TRUE', 'yes', '1', ' true']) assert.equal(readSettings({ ...KEYS, ITINERA_SEARCH_ENABLED: v }).searchEnabled, false, String(v));
  const st = publicStatus(off({ ITINERA_FLIGHT_SOURCE: 'ignav' }));
  assert.deepEqual([st.paid_calls_enabled, st.intake, st.flights, st.stays, st.live_check], [false, 'keyword parser', 'sample data', 'sample data', 'off']);
});

test('drill: the one gate every paid call goes through refuses all of them (Ignav, LiteAPI, Travelpayouts, Anthropic)', async () => {
  const store = new MemoryStore();
  const budget = new Budget(off(), store, () => new Date(NOW));
  for (const p of ['ignav', 'liteapi', 'travelpayouts'] as const) {
    assert.deepEqual(await budget.allowCall(p), { ok: false, reason: 'kill_switch' });
    assert.equal(await budget.callsLeft(p), 0);
  }
  assert.deepEqual(await budget.reserveLlm(0.0001), { ok: false, reason: 'kill_switch' });
  const u = await budget.usage();
  assert.deepEqual([u.llm_usd_today, u.calls_today], [0, { travelpayouts: 0, ignav: 0, liteapi: 0 }]);
});

test('drill: every module that calls the network itself goes through that gate (a new paid path without it fails here)', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const files: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) files.push(p); } };
  walk(path.join(root, 'lib'));
  walk(path.join(root, 'app'));
  const direct = /\bfetchAnthropic\(|\bfetchJson\w*\(|\b\w+\.fetch\(|\bfetchFn\(/;
  const gated = /\ballowCall\(|\breserveLlm\(/;
  const callers = files.filter((f) => !/lib[\\/]http\.ts$/.test(f) && direct.test(fs.readFileSync(f, 'utf8')));
  assert.ok(callers.length >= 15, `found ${callers.length} network callers`);
  // Free endpoints, not paid providers: Google's public sign-in keys (B1, lib/google-signin.ts).
  const FREE = new Set(['lib/google-signin.ts']);
  const ungated = callers.filter((f) => !gated.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f)).filter((f) => !FREE.has(f.replace(/\\/g, '/')));
  assert.deepEqual(ungated, [], 'these call the network without the cost guard');
  // Only the server wiring hands the real fetch out; no route or module grabs it on its own (browser code, marked
  // 'use client', calls Itinera's own routes).
  const server = files.filter((f) => !/^['"]use client['"]/m.test(fs.readFileSync(f, 'utf8')));
  const grabs = server.filter((f) => /\bglobalThis\.fetch\b|(?<![.\w])fetch\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(grabs.filter((f) => !/^lib[\\/](server|http)\.ts$/.test(f)), []);
});

test('drill: flights and hotels: a search runs on sample data with 0 calls, and the page labels it', async () => {
  for (const source of ['ignav', 'travelpayouts']) {
    const settings = off({ ITINERA_FLIGHT_SOURCE: source });
    const store = new MemoryStore();
    const budget = new Budget(settings, store, () => new Date(NOW));
    const sources = chooseSources(settings, {});
    assert.equal(sources.sample, true);
    assert.match(sources.why, /Paid calls are off/);
    const net = wire();
    const ev: any[] = [];
    await runSearch(await lisbonBrief(), { relaxations: [] }, { settings, budget, store, sources, fetch: net.fn, data, now: () => NOW }, (e) => ev.push(e));
    const res = ev.find((e) => e.type === 'result');
    assert.ok(res, `a ${source} search still answers`);
    assert.equal(res.sample, true);
    assert.deepEqual(net.calls, []);
  }
});

test('drill: places lookup and the trip reading: no Claude call; the reading falls back to the keyword parser', async () => {
  const settings = off();
  const store = new MemoryStore();
  const budget = new Budget(settings, store, () => new Date(NOW));
  const net = wire();
  const learned = await learnCities(['Zaragoza'], { settings, budget, fetch: net.fn, store, data: { places: structuredClone(data.places), airports: structuredClone(data.airports) } });
  assert.deepEqual(Object.keys(learned.added.cities), []);
  const read: any = await readWithHaiku('Seattle to Lisbon in March', '2026-11-16', data.places, { settings, budget, fetch: net.fn });
  assert.equal(read.ok, false);
  assert.deepEqual(net.calls, []);
});

test('drill: chat: refused before any call; the page says the assistant is off and what still works, with no Try again', async () => {
  const settings = off();
  const store = new MemoryStore();
  const net = wire();
  const r = await askItinera({ screen: 'home', message: 'find me a cheaper hotel', today: '2026-11-16' }, { settings, budget: new Budget(settings, store, () => new Date(NOW)), store, fetch: net.fn, sources: chooseSources(settings, {}), data, env: {}, now: () => NOW });
  assert.deepEqual([r.status, r.body.reason], [503, 'paused']);
  assert.deepEqual(net.calls, []);
  const html = askStateHtml(askStatusFor({ body: r.body }));
  assert.match(html, /The assistant is off for now\./); // roadmap #6: the shared state
  assert.match(html, /Everything on the page still works/);
  assert.doesNotMatch(html, /Try again/);
});

test('drill: fare checks (a cabin): refused before any call, in plain words', async () => {
  const settings = off();
  const store = new MemoryStore();
  const net = wire();
  const r = await cabinFlights({ run_id: 'run-1', cabin: 'business' }, { settings, budget: new Budget(settings, store, () => new Date(NOW)), store, sources: chooseSources(settings, {}), fetch: net.fn, data });
  assert.deepEqual([r.status, r.body.reason], [503, 'kill_switch']);
  assert.match(r.body.message, /^Live prices are off, so .+ can't be priced now\.$/);
  assert.deepEqual(net.calls, []);
});

test('drill: a search refused by the switch reads calm: "Searches are paused", the trip kept, no Try again', () => {
  const f = searchFailure({ blocked: true, reason: 'kill_switch', message: '' });
  assert.deepEqual([f.kind, f.title, f.retry], ['paused', 'Searches are paused for now.', false]);
  assert.match(f.help, /Your trip stays as it is/);
  assert.equal(f.state.action.act, 'trips', 'roadmap #6: the one action goes where things still work');
});
