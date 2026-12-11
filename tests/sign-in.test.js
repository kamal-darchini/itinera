// Decision #90: the sign-in page, the footer's Sign out, and the page going to sign in when a
// session ends. Home and the Plan page still draw (tests/fake-dom.js). Fixtures only: no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeTestHtml } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { remoteBackend, signInUrl } from '../src/ui/backend-remote.js';
import { scanCss } from '../scripts/css-scale.mjs';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DATA = { config, places, airports, offers };

function draw(hash, state) {
  const dom = installFakeDom();
  try {
    return { html: routeTestHtml({ data: DATA, backend: localBackend(DATA) }, hash, state), dom };
  } catch (e) { dom.restore(); throw e; }
}

test('sign-in: Home and the Plan page still draw', () => {
  const home = draw('#/', {});
  try { assert.match(home.html, /<textarea id="t1"/); } finally { home.dom.restore(); }
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const id = '11111111-2222-4333-8444-555555555555';
  const plan = draw(`#/trip/${id}/plan/cheapest`, { brief, result, runId: id, now: NOW, text: LISBON_TEXT, sample: true });
  try {
    assert.match(plan.html, /<div class="sect" id="pFlight">/);
    assert.doesNotMatch(plan.html, /undefined|\[object/);
  } finally { plan.dom.restore(); }
});

test('sign-in page: the mark, Username, Password, "Sign in", one error line that never names a field', () => {
  const page = read('app/login/page.tsx');
  const form = read('app/login/login-form.tsx');
  assert.match(page, /className="signin-mark"/);
  assert.match(page, /<h1 className="signin-title">Itinera<\/h1>/);
  assert.match(form, /<span>Username<\/span>/);
  assert.match(form, /<span>Password<\/span>/);
  assert.match(form, /type="password" autoComplete="current-password"/);
  assert.match(form, /autoComplete="username" autoCapitalize="none"/);
  assert.match(form, /\{busy \? 'Signing in…' : 'Sign in'\}/);
  assert.match(form, /role="alert"/);
  const errors = [...form.matchAll(/setError\((?:[^)]*?)"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(errors.includes("That didn't match."));
  for (const e of errors) assert.doesNotMatch(e, /username|password|user name/i, e);
  assert.match(form, /window\.location\.hash/, 'keeps the #/… part of the address');
  assert.match(form, /prefers-color-scheme: dark/, 'light and dark');
});

test('sign-in styles: on the type and spacing scale; 48 px controls, 16 px inputs (no zoom on iPhone), a focus ring', () => {
  const css = read('src/ui/styles.css');
  const block = css.slice(css.indexOf('/* Sign-in (decision #90)'));
  assert.ok(block.length > 100);
  assert.deepEqual(scanCss(block).offenders, []);
  assert.match(block, /\.signin-field input\{[^}]*min-height:48px[^}]*font-size:var\(--fs-body\)/);
  assert.match(block, /\.signin-btn\{[^}]*min-height:48px/);
  assert.match(block, /\.signin-field input:focus-visible\{outline:2px solid var\(--terra\)/);
  assert.match(block, /@media \(max-width:480px\)/);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,6}\b/, 'tokens only, so dark mode and the contrast check follow');
});

test('footer: a small "Sign out" that posts to /api/logout', () => {
  const page = read('app/page.tsx');
  assert.match(page, /<form className="signout" method="post" action="\/api\/logout" data-confirm="Sign out of Itinera"><button type="submit">Sign out<\/button><\/form>/);
  assert.match(read('app/api/logout/route.ts'), /status: 303, headers: \{ location: '\/login', 'set-cookie': sessionCookie\(''\)/);
});

test('session ended: an API 401 from the proxy sends the page to sign in, back to the same screen after', async () => {
  assert.equal(signInUrl({ pathname: '/', search: '', hash: '' }), '/login');
  assert.equal(signInUrl({ pathname: '/', search: '', hash: '#/trip/abc/plan/cheapest' }), '/login?next=%2F%23%2Ftrip%2Fabc%2Fplan%2Fcheapest');
  const real = globalThis.fetch;
  const hadLoc = 'location' in globalThis;
  const realLoc = globalThis.location;
  const went = [];
  globalThis.location = { pathname: '/', search: '', hash: '#/trips', assign: (u) => went.push(u) };
  try {
    const answer = (status, auth) => async () => ({ ok: false, status, headers: { get: (k) => (k === 'x-itinera-auth' ? auth : null) }, json: async () => ({}) });
    globalThis.fetch = answer(401, 'sign-in');
    const b = remoteBackend({ sample: false, data: {} });
    await b.loadRun('11111111-2222-4333-8444-555555555555');
    assert.deepEqual(went, ['/login?next=%2F%23%2Ftrips&ended=1'], 'roadmap #6: the sign-in page says the session ended');
    // A 401 that isn't the sign-in (the rating's admin token) does not leave the page.
    globalThis.fetch = answer(401, null);
    await b.loadRun('11111111-2222-4333-8444-555555555555');
    assert.equal(went.length, 1);
  } finally {
    globalThis.fetch = real;
    if (hadLoc) globalThis.location = realLoc; else delete globalThis.location;
  }
});
