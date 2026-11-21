// Roadmap #23 on the page: "Check prices again" sends the run on screen and the kept
// pair; the compare comes back on the result event and shows as one line at the top
// of Plans (with a "Price history" list from the 3rd check). Sample prices show nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { remoteBackend } from '../src/ui/backend-remote.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

function streamOf(events) {
  const bytes = new TextEncoder().encode(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  let sent = false;
  return { getReader: () => ({ read: async () => (sent ? { done: true } : ((sent = true), { value: bytes, done: false })) }) };
}

test('Price watch UI: the backend sends compare_to and pick only with fresh, and passes price_change through', async () => {
  const bodies = [];
  const real = globalThis.fetch;
  const change = { since: '2026-11-17T23:40:00.000Z', at: '2026-11-19T17:12:00.000Z', delta: -86, parts: [] };
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, body: streamOf([{ type: 'result', run_id: 'r2', sample: false, now: 1, result: { plans: [] }, price_change: change }]) };
  };
  try {
    const b = remoteBackend({ sample: false, data: {} });
    const res = await b.search({}, { relaxations: [], fresh: true, compareTo: 'r1', pick: { f: 'f1', s: 's1' } }, () => {});
    assert.deepEqual(res.priceChange, change);
    await b.search({}, { relaxations: [], compareTo: 'r1', pick: { f: 'f1', s: 's1' } }, () => {});
    assert.equal(bodies[0].compare_to, 'r1');
    assert.deepEqual(bodies[0].pick, { f: 'f1', s: 's1' });
    assert.equal(bodies[1].compare_to, undefined, 'no compare without Check prices again');
    assert.equal(bodies[1].pick, undefined);
  } finally {
    globalThis.fetch = real;
  }
});

test('Price watch UI: the line sits in the Plans trip bar, never for sample prices, and reopens from the stored run', () => {
  assert.match(app, /function tripBarHtml\(\) \{\n  if \(!S\.runId\) return '';\n  return priceChangeHtml\(\) \+ tripBarOnly\(\);/);
  assert.match(app, /if \(!c \|\| S\.sample\) return '';/);
  assert.match(app, /<summary class="ul">Price history<\/summary>/);
  assert.match(app, /S\.priceChange = res\.priceChange \|\| null;/);
  assert.match(app, /S\.priceChange = run\.price_change \|\| null;/);
  assert.match(app, /plansHash\(S\.runId, samePair \|\| undefined\)/);
  assert.match(css, /\.pwline\{/);
  assert.match(css, /\.pwtab\{[^}]*tabular-nums/);
});

test('Price watch UI follow-ups: 2-city column names, the next step, no repeated "Prices checked", the Plan page line on the compared pair', () => {
  assert.match(app, /const \[fCol, hCol\] = pwHistoryCols\(c\);/);
  assert.match(app, /const next = pwNextStep\(c\);/);
  // Under the change line the stale bar only says the prices may have changed (both times are above).
  assert.match(app, /const checked = priceChangeShown\(\) \? 'Prices may have changed since then\.' : pricesCheckedLine\(S\.checkedAt, Date\.now\(\)\);/);
  // The Plan page: the same line, only when the plan on screen is the pair compared.
  assert.match(app, /function planStaleHtml\(\) \{\n  return planChangeHtml\(\) \+ planStaleOnly\(\);/);
  assert.match(app, /if \(!pwIsPlanOf\(c, plan\)\) return '';/);
  assert.match(app, /if \(!c \|\| S\.sample \|\| !S\.result\) return '';/);
  assert.match(css, /\.pwplan\{/);
});
