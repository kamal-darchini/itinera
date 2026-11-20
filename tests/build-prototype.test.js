// Polish 1 (P1-2): the prototype bundle broke three times because a module was
// missing from scripts/build.mjs or two modules shared a top-level name. This
// runs the real build (into a temp file) and fails on any error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the prototype build succeeds and inlines every imported module', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'itinera-build-'));
  const out = path.join(dir, 'proto.html');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
    env: { ...process.env, ITINERA_BUILD_OUT: out }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, `build failed:\n${r.stderr}${r.stdout}`);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /---- src\/curation\/options\.js/);
  assert.match(html, /function isNearMiss\(/);
  fs.rmSync(dir, { recursive: true, force: true });
});
