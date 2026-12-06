// PROFILE-1 on the page (tests/fake-dom.js, the local backend with a stubbed profile store; no model call):
// the one calm page "What Itinera knows about you" (see, Change, Forget, Download, Forget everything), and a trip
// ranked for the traveler ("Ranked for you: rating, then location · change"; the Recommended card names why).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { profileOp } from '../src/curation/profile.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/profile">What Itinera knows about you</a></nav></footer><div id="announce"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const go = (h) => { location.hash = h; for (const fn of window.listeners.hashchange || []) fn(); };

function start(profile, hash) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const ops = [];
  const asks = [];
  let kept = profile;
  b.prefs = async () => ({ theme: 'classic', ...(kept ? { profile: kept } : {}) });
  b.saveProfile = async (op) => { ops.push(op); if (op.forget_all) { kept = null; return { profile: null }; } kept = profileOp(kept, op, '2026-11-25'); return { profile: kept }; };
  b.ask = async (body) => { asks.push(body); return { ok: true, body: { parts: [{ text: 'ok', source: 'trip' }], cites: [], actions: [], proposal: null, tools: [] } }; };
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  const { S } = onePageTestStart({ data: DATA, backend: b, onePage: true }, hash, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  return { dom, b, ops, asks, S };
}

test('PROFILE-1 page: one calm page, 6 sections, "Not set" in grey; Change and Save keep a tap; Forget; Download; Forget everything asks once', async () => {
  const x = start(profileOp(null, { set: { stops: 'nonstop' }, src: 'asked' }, '2026-11-25'), '#/profile');
  await until(() => /Your preferences/.test(document.getElementById('app').textContent) && document.querySelector('[data-pfrow="stops"]'), 'the page');
  const app = document.getElementById('app');
  assert.match(app.textContent, /Used only to plan your trips\. A trip's own words always win\./);
  assert.equal(app.querySelectorAll('.pfgrp').length, 6);
  assert.equal(app.querySelectorAll('.pfrow').length, 15);
  assert.match(app.querySelector('[data-pfrow="stops"]').textContent, /Nonstop only.*you answered · Nov 25/);
  assert.match(app.querySelector('[data-pfrow="cabin"]').textContent, /Not set/);
  // Change cabin → Business → Save: one tap kept, as confirmed.
  app.querySelector('[data-pfchange="cabin"]').click();
  const radio = app.querySelector('[data-pfrow="cabin"] input[value="business"]');
  radio.checked = true;
  app.querySelector('[data-pfsave="cabin"]').click();
  assert.deepEqual(x.ops.at(-1), { set: { cabin: 'business' }, src: 'confirmed' });
  await until(() => /Business/.test(document.querySelector('[data-pfrow="cabin"]').textContent), 'shown');
  // Forget one field.
  document.querySelector('[data-pfforget="stops"]').click();
  assert.deepEqual(x.ops.at(-1), { forget: ['stops'] });
  await until(() => /Not set/.test(document.querySelector('[data-pfrow="stops"]').textContent), 'not set');
  // Download is a plain link to the owner's JSON.
  assert.equal(document.querySelector('.pffoot a').getAttribute('href'), '/api/prefs?download=profile');
  // Forget everything asks once; Keep keeps.
  document.querySelector('[data-pfall="ask"]').click();
  assert.match(document.querySelector('.pfask').textContent, /can't be undone/);
  document.querySelector('[data-pfall="keep"]').click();
  assert.ok(!document.querySelector('.pfask'));
  document.querySelector('[data-pfall="ask"]').click();
  document.querySelector('[data-pfall="yes"]').click();
  assert.deepEqual(x.ops.at(-1), { forget_all: true });
  assert.match(document.getElementById('app').textContent, /Itinera knows nothing about you now/);
  assert.equal(x.asks.length, 0, 'no chat call (no model call)');
});

test('PROFILE-1 trip: priorities Rating > Location rank Recommended for the traveler and the step says so once', async () => {
  const x = start(profileOp(null, { set: { priorities: ['rating', 'location'] }, src: 'asked' }, '2026-11-25'), '#/profile');
  await until(() => document.querySelector('[data-pfrow="priorities"]') && /Rating, then location/.test(document.querySelector('[data-pfrow="priorities"]').textContent), 'loaded');
  go(`#/trip/${RUN}`);
  await until(() => document.getElementById('mixReview'), 'the trip');
  const bar = document.getElementById('mixReview');
  bar.click();
  await until(() => /Ranked for you: rating, then location/.test(document.getElementById('app').textContent), 'the step note');
  const note = document.querySelector('.mrankfor');
  assert.match(note.textContent, /^Ranked for you: rating, then location · change$/);
  assert.equal(note.querySelector('a').getAttribute('href'), '#/profile');
  assert.match(document.getElementById('app').textContent, /First for you: rating \d\.\d/);
  assert.equal(x.asks.length, 0);
});

const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((p) => p.textContent).join(' ').trim());
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const dpClick = (sel) => { const dp = document.querySelector('#askLog .datepanel'); const t = dp.querySelector(sel); assert.ok(t, sel); dp.onclick({ target: t, stopPropagation() {} }); };

/** The first page, a trip typed, a week picked: the search runs on sample data; the profile store is stubbed. */
async function searchOnce(profile) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const ops = [];
  let kept = profile;
  let asks = 0;
  if (b.ask) { const a = b.ask.bind(b); b.ask = (...args) => { asks += 1; return a(...args); }; }
  b.prefs = async () => ({ theme: 'classic', ...(kept ? { profile: kept } : {}) });
  b.saveProfile = async (op) => { ops.push(op); if (op.offer) return { confirm: { id: '99999999-2222-4333-8444-555555555555', what: 'Remember stops' } }; kept = profileOp(kept, op, '2026-11-25'); return { profile: kept }; };
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  await tick(5);
  send(LISBON_TEXT);
  await until(() => document.querySelector('#askLog .datepanel'), 'the dates question');
  dpClick('[data-week="0"]');
  await until(() => document.getElementById('op') && document.getElementById('op').dataset.state === 'results', 'the results');
  await tick(20);
  return { dom, ops, asks: () => asks };
}

test('AC1 on the page (PROFILE-2: in a dialog): after the first plans, ≤ 3 questions, each with Skip, tap only (no model call); the next trip asks none', async () => {
  const x = await searchOnce(null);
  try {
    await until(() => document.getElementById('pfDlg'), 'the dialog');
    const w = () => document.getElementById('pfDlg');
    assert.match(w().textContent, /A few quick questions[\s\S]*So next time is faster\. Skip any you like\./);
    assert.match(w().querySelector('legend').textContent, /What matters most when we rank\? Tap in order\./);
    assert.ok(x.ops.some((o) => o.asked === true), 'marked asked when asked');
    assert.ok(w().querySelector('[data-pfd="skip"]'), 'Skip');
    w().querySelector('[data-pfdrank="rating"]').click();
    w().querySelector('[data-pfdrank="location"]').click();
    assert.deepEqual([...w().querySelectorAll('.pfrank.on .pfnum')].map((n) => n.textContent), ['1', '2']);
    w().querySelector('[data-pfd="next"]').click();
    // Skip every other one: a skip is kept (never asked again) and nothing is set for it.
    while (w() && w().querySelector('[data-pfd="skip"]')) { w().querySelector('[data-pfd="skip"]').click(); await tick(2); }
    const saved = x.ops.find((o) => o.set && o.set.priorities);
    assert.deepEqual(saved.set, { priorities: ['rating', 'location'] });
    assert.equal(saved.src, 'asked');
    assert.ok(turns().some((t) => /Saved\. Change anytime in Preferences\./.test(t)));
    assert.equal(x.asks(), 0, 'no model call for the questions');
  } finally { x.dom.restore(); }
  const y = await searchOnce(profileOp(null, { asked: true }, '2026-11-25'));
  try {
    await tick(20);
    assert.ok(!turns().some((t) => /quick ones|Remember that/.test(t)), 'a second trip asks none');
  } finally { y.dom.restore(); }
});

test('AC3 on the page: nonstop on 2 of the last 3 trips → one "Remember …?" (Remember · Not now · Don\'t ask); Don\'t ask is kept', async () => {
  let p = profileOp(null, { asked: true }, '2026-11-25');
  p = profileOp(p, { pick: { run: '00000000-0000-4000-8000-000000000001', stops: 0 } }, '2026-11-25');
  p = profileOp(p, { pick: { run: '00000000-0000-4000-8000-000000000002', stops: 0 } }, '2026-11-25');
  const x = await searchOnce(p);
  try {
    await until(() => turns().some((t) => /Remember that you prefer nonstop\?/.test(t)), 'the proposal');
    const w = document.querySelector('#askLog .opqw');
    assert.deepEqual([...w.querySelectorAll('button')].map((b) => b.textContent), ['Remember', 'Not now', "Don't ask"]);
    assert.ok(x.ops.some((o) => o.offer && o.offer.key === 'stops'), 'kept for a typed yes too');
    assert.ok(!x.ops.some((o) => o.set), 'nothing saved before the tap');
    w.querySelector('[data-pfrem="never"]').click();
    assert.deepEqual(x.ops.at(-1), { no_ask: 'stops' });
    assert.equal(x.asks(), 0);
  } finally { x.dom.restore(); }
});
