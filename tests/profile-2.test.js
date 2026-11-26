// PROFILE-2 (Kamal: "the profile question is silently in the chat. What about a pop-up? And then a link somewhere on the
// page to the preferences if the user wants to change; asking the AI should also take the user to that preference page."):
// the first-time questions in one calm dialog (once, "1 of 3", Skip, Esc/Close, Done saves), a "Preferences" link in the
// header on every page, the page named "Your preferences" (route #/profile kept), and the chat's go_to profile.
// Drawn in tests/fake-dom.js with the local backend (sample data) and a stubbed profile store; no model call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { profileOp } from '../src/curation/profile.js';
import { profileDialogHtml, PROFILE_COPY } from '../src/ui/profile-page.js';
import { askSystemPrompt } from '../lib/ask/schema.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = { config, places, airports, offers };
const PAGE = '<header class="site opsite"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a><a class="opprefs" href="#/profile">Preferences</a></header><main id="app"></main><footer class="foot opfoot"></footer><div id="announce"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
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
const dlg = () => document.getElementById('pfDlg');
const key = (el, k) => { const e = new Event('keydown', { bubbles: true }); e.key = k; el.dispatchEvent(e); };

/** The first page, a trip typed, a week picked: the search runs on sample data; the profile store is stubbed. */
async function searchOnce(profile, o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const ops = [];
  let kept = profile;
  b.prefs = async () => ({ theme: 'classic', ...(kept ? { profile: kept } : {}) });
  b.saveProfile = async (op) => { ops.push(op); kept = profileOp(kept, op, '2026-11-25'); return { profile: kept }; };
  if (o.ask) b.ask = o.ask;
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  await tick(5);
  send(LISBON_TEXT);
  await until(() => document.querySelector('#askLog .datepanel'), 'the dates question');
  dpClick('[data-week="0"]');
  await until(() => document.getElementById('op') && document.getElementById('op').dataset.state === 'results', 'the results');
  await tick(20);
  return { dom, ops, kept: () => kept };
}

test('PROFILE-2 · the dialog shows once after the first plans: "1 of 3", one question a step, Next enabled by an answer, Done saves in one write', async () => {
  const x = await searchOnce(null);
  try {
    await until(() => dlg() && dlg().hasAttribute('open'), 'the dialog, open (modal)');
    assert.equal(dlg().getAttribute('aria-labelledby'), 'pfDlgTitle');
    assert.equal(dlg().querySelector('.pfdstep').textContent, '1 of 3');
    assert.ok(!turns().some((t) => /quick ones|What matters most/.test(t)), 'not in the chat');
    assert.ok(x.ops.some((o) => o.asked === true), 'asked is kept at once: never shown again');
    const next = () => dlg().querySelector('[data-pfd="next"]');
    assert.equal(next().disabled, true, 'nothing picked yet');
    assert.equal(document.activeElement, dlg().querySelector('[data-pfdrank]'), 'focus inside the dialog');
    dlg().querySelector('[data-pfdrank="price"]').click();
    dlg().querySelector('[data-pfdrank="rating"]').click();
    assert.equal(next().textContent, 'Next');
    next().click();
    assert.equal(dlg().querySelector('.pfdstep').textContent, '2 of 3');
    assert.match(dlg().querySelector('legend').textContent, /Do you usually travel as 2 adults\?/);
    dlg().querySelector('[data-pfdyes="yes"]').click();
    next().click();
    assert.equal(dlg().querySelector('.pfdstep').textContent, '3 of 3');
    assert.equal(next().textContent, 'Done');
    assert.equal(x.ops.filter((o) => o.set).length, 0, 'nothing saved before Done');
    dlg().querySelector('[data-pfdyes="no"]').click();
    next().click();
    assert.equal(dlg(), null, 'gone');
    const w = x.ops.filter((o) => o.set || o.skip);
    assert.equal(w.length, 1, 'one write');
    assert.deepEqual(w[0].set.priorities, ['price', 'rating']);
    assert.deepEqual(w[0].set.party, { adults: 2, children: [] });
    assert.deepEqual(w[0].skip, ['home'], '"No" is a skip: never asked again');
    assert.ok(turns().includes(PROFILE_COPY.saved), 'one line in the chat');
  } finally { x.dom.restore(); }
  const y = await searchOnce(profileOp(null, { asked: true }, '2026-11-25'));
  try {
    await tick(20);
    assert.equal(dlg(), null, 'a second trip: no dialog');
  } finally { y.dom.restore(); }
});

test('PROFILE-2 · Esc or Close skips them all (nothing set, never shown again); Skip leaves one question; Tab wraps inside', async () => {
  const x = await searchOnce(null);
  try {
    await until(() => dlg(), 'the dialog');
    dlg().querySelector('[data-pfd="skip"]').click();
    assert.equal(dlg().querySelector('.pfdstep').textContent, '2 of 3', 'Skip: the next question');
    // Tab from the last control goes back to the first.
    const f = [...dlg().querySelectorAll('button:not([disabled]), input')];
    f.at(-1).focus();
    key(dlg(), 'Tab');
    assert.equal(document.activeElement, f[0], 'focus stays inside');
    key(dlg(), 'Escape');
    assert.equal(dlg(), null, 'Esc closes');
    const w = x.ops.filter((o) => o.set || o.skip);
    assert.equal(w.length, 1);
    assert.equal(w[0].set, undefined, 'nothing set');
    assert.deepEqual(w[0].skip.sort(), ['home', 'party', 'priorities']);
    assert.ok(turns().includes(PROFILE_COPY.skipped));
  } finally { x.dom.restore(); }
  const y = await searchOnce(null);
  try {
    await until(() => dlg(), 'the dialog');
    dlg().querySelector('[data-pfdrank="price"]').click();
    dlg().querySelector('[data-pfd="close"]').click();
    assert.equal(dlg(), null, 'Close closes');
    assert.ok(!y.ops.some((o) => o.set), 'Close saves nothing, even what was tapped');
  } finally { y.dom.restore(); }
});

test('PROFILE-2 · "Preferences" in the header on every page (not for a guest), the page is "Your preferences" at #/profile, marked current', async () => {
  const page = fs.readFileSync(path.join(ROOT, 'app/page.tsx'), 'utf8');
  const header = page.slice(page.indexOf('<header'), page.indexOf('</header>'));
  assert.match(header, /\{onePage && !guest \? <a className="opprefs" href="#\/profile">Preferences<\/a> : null\}/);
  assert.match(page, /<a href="#\/profile">Your preferences<\/a>/, 'the footer link renamed');
  assert.doesNotMatch(page, /What Itinera knows about you/);
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
  assert.match(css, /\.opsite \.opprefs\{margin-left:auto;display:inline-flex;align-items:center;min-height:44px/);
  const dom = installFakeDom(PAGE);
  askReset();
  try {
    const b = localBackend(DATA, {});
    b.prefs = async () => ({ theme: 'classic', profile: null });
    b.saveProfile = async () => ({ profile: null });
    const made = runSample(LISBON_TEXT, LISBON_DATES);
    onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/profile', { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
    assert.equal(document.querySelector('.opprefs').getAttribute('aria-current'), 'page');
    assert.match(document.querySelector('#app h2').textContent, /^Your preferences$/);
    location.hash = `#/trip/${RUN}`;
    for (const fn of window.listeners.hashchange || []) fn();
    assert.equal(document.querySelector('.opprefs').getAttribute('aria-current'), null, 'on the trip: not current');
    assert.ok(document.querySelector('header .opprefs'), 'still in the header');
    await tick(10); // the store's answer lands before the page goes
  } finally { dom.restore(); }
});

test('PROFILE-2 · the chat: "change my preferences" goes to the page (go_to profile); the prompt says when; a named change stays the profile tool', async () => {
  const p = askSystemPrompt({ onePage: true });
  assert.match(p, /"Change my preferences", "what do you know about me" = go_to profile; one named change = the profile tool\./);
  const asks = [];
  const x = await searchOnce(profileOp(null, { asked: true }, '2026-11-25'), {
    // The model's decisions as the server's tools make them: the trip is plan_trip; "change my preferences" is go_to profile.
    ask: async (body) => {
      asks.push(body);
      const prefs = /change my preferences/.test(JSON.stringify(body));
      const actions = prefs ? [{ type: 'go', what: 'Opened Your preferences', place: 'profile', view: '' }] : [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: false }];
      return { ok: true, body: { parts: [{ text: prefs ? 'Here are your preferences.' : 'Let me read your trip.', source: 'trip' }], cites: [], actions, proposal: null, tools: [], heard: prefs ? 'question' : 'trip' } };
    },
  });
  try {
    send('change my preferences');
    await until(() => /#\/profile$/.test(location.hash) && document.querySelector('#app h2') && /Your preferences/.test(document.querySelector('#app h2').textContent), 'the preferences page');
    assert.ok(asks.length >= 1);
  } finally { x.dom.restore(); }
});

test('PROFILE-2 · the dialog markup: one question, its step, Skip, Next/Done, Close; confirm as Yes/No', () => {
  const order = profileDialogHtml({ i: 0, n: 3, intro: 'Three quick ones so next time is faster.', q: { key: 'priorities', kind: 'order', text: 'What matters most?', options: [{ value: 'price', label: 'Price' }] }, answer: [] });
  assert.match(order, /<p class="pfdstep" id="pfDlgStep">1 of 3<\/p>/);
  assert.match(order, /data-pfd="close">Close</);
  assert.match(order, /data-pfd="skip">Skip</);
  assert.match(order, /data-pfd="next" disabled>Next</);
  assert.match(order, /So next time is faster\. Skip any you like\./);
  const yes = profileDialogHtml({ i: 2, n: 3, q: { key: 'home', kind: 'confirm', text: 'Is Seattle, SEA your home airport?', yes: 'Yes' }, answer: 'yes' });
  assert.match(yes, /data-pfd="next">Done</);
  assert.match(yes, /value="yes" data-pfdyes="yes" checked/);
  assert.match(yes, /data-pfdyes="no"/);
  assert.doesNotMatch(yes, /So next time is faster/, 'the lede on the first step only');
});
