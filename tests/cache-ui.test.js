// Roadmap #1 on the page: "Check prices again" sends fresh: true, and a saved
// result of the same search arrives with `cached`, which shows the existing
// "Prices checked …, may have changed · Check prices again" line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { remoteBackend } from '../src/ui/backend-remote.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');

function streamOf(events) {
  const bytes = new TextEncoder().encode(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  let sent = false;
  return { getReader: () => ({ read: async () => (sent ? { done: true } : ((sent = true), { value: bytes, done: false })) }) };
}

test('Cache UI: the backend posts fresh only when asked, and passes `cached` through', async () => {
  const bodies = [];
  const real = globalThis.fetch;
  const cached = { checked_at: '2026-11-20T15:12:00.000Z', of_run: 'r1' };
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, body: streamOf([{ type: 'result', run_id: 'r1', sample: false, now: 1, result: { plans: [] }, cached }]) };
  };
  try {
    const b = remoteBackend({ sample: false, data: {} });
    const hit = await b.search({}, { relaxations: [] }, () => {});
    assert.deepEqual(hit.cached, cached);
    assert.equal(hit.runId, 'r1');
    await b.search({}, { relaxations: [], fresh: true }, () => {});
    assert.equal(bodies[0].fresh, undefined);
    assert.equal(bodies[1].fresh, true);
  } finally {
    globalThis.fetch = real;
  }
});

test('Cache UI: Check prices again forces a fresh search; a cached result shows when its prices were checked', () => {
  // Roadmap #23: the options also name the run on screen and the kept pair, for the price compare.
  assert.match(app, /data-recheck\]'\)\) \{ S\.undo = \[\]; startSearch\(recheckOpts\(\)\)/);
  assert.match(app, /function recheckOpts\(\) \{[\s\S]*?return \{ fresh: true, compareTo: S\.runId/);
  assert.match(app, /fresh: Boolean\(o\.fresh\)/);
  assert.match(app, /if \(res\.cached\) \{ S\.checkedAt = res\.cached\.checked_at; S\.reopened = true; \}/);
});
