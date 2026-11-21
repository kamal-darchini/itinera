// L6-1 (spec R35, AC75–AC77): the Home sample sentence is an animated
// placeholder only, never the box's value. The page itself is checked in a
// browser (scripts/check_prototype.py, build notes); this guards the code shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const home = app.slice(app.indexOf('function renderHome()'), app.indexOf('async function submitHome()'));

test('R35: the demo only ever writes the placeholder, never the value, and never reads the sample', () => {
  assert.ok(home.length > 0);
  // Nothing writes the box's value (Kamal round 11 removed the example trips that used to).
  const writes = [...home.matchAll(/\bt\.value\s*=(?!=)\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(writes, []);
  assert.match(home, /t\.placeholder = DEMO\.slice\(0, \+\+i\);/);
  // The animation timer doesn't call read(), so the sample never makes chips or enables "Plan it".
  const timer = home.slice(home.indexOf('demoTimer = setInterval('), home.indexOf('}, 38);'));
  assert.ok(timer.length > 0 && !/read\(\)/.test(timer), 'the timer never reads the sample');
});

test('R35: the first focus, click/tap or key stops the demo and leaves the full sample as a static placeholder', () => {
  assert.match(home, /for \(const ev of \['focus', 'pointerdown', 'keydown'\]\) t\.addEventListener\(ev, stopDemo\);/);
  assert.match(home, /const stopDemo = \(\) => \{[\s\S]*?t\.placeholder = DEMO;/);
  // Reduced motion (and later visits) start from the static placeholder in the markup.
  assert.match(home, /<textarea id="t1" maxlength="1000" placeholder="\$\{esc\(DEMO\)\}">/);
  assert.match(home, /!reducedMotion\(\)/);
});

test('R35: "Plan it" is disabled while the box is empty (only the sample shows), and submitting reads only the value', () => {
  assert.match(home, /btn\.disabled = v\.trim\(\)\.length === 0;/);
  const submit = app.slice(app.indexOf('async function submitHome()'), app.indexOf('async function submitHome()') + 400);
  assert.match(submit, /if \(!t\.value\.trim\(\) \|\| btn\.dataset\.busy\) return;/);
  assert.match(submit, /S\.text = t\.value;/);
});

test('live outage rev 00087-00089: every element Home looks up by id exists in its own markup (or is null-checked)', () => {
  const ids = [...home.matchAll(/document\.getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  const markup = home.slice(0, home.indexOf('`;') + 2);
  for (const id of ids) {
    const declared = new RegExp(`id="${id}"`).test(markup) || /^(announce|app)$/.test(id);
    const guarded = new RegExp(`if \\(${id === 'starts' ? 'starts' : '__none__'}\\)`).test(home);
    assert.ok(declared || guarded, `Home looks up #${id}, which its markup doesn't have`);
  }
});
