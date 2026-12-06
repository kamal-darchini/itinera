// Roadmap #25: the "About Lisbon" card on the Plan page. Source checks only, no calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanCss } from '../scripts/css-scale.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const remote = fs.readFileSync(path.join(ROOT, 'src/ui/backend-remote.js'), 'utf8');
const local = fs.readFileSync(path.join(ROOT, 'src/ui/backend-local.js'), 'utf8');

test('#25: one card per city on both Plan pages, under Before you go, wired once each', () => {
  // PLAN-1: each part drawn on its own (planPart / planTry).
  assert.match(app, /tripCalHtml\(plan, \[cityName\(b\.destination\.value\)\]\)\)\) \+ planPart\('guides', \(\) => cityGuidesHtml\(\[b\.destination\.value\]\)\)/, '1 city: the destination');
  assert.match(app, /\$\{planPart\('multi:guides', \(\) => cityGuidesHtml\(\(b\.cities \|\| \[\]\)\.map\(\(x\) => x\.value\)\)\)\}/, '2 cities: one per city');
  assert.equal((app.match(/wireCityGuides\(\)\); \/\/ roadmap #25/g) || []).length, 3); // + renderTripPlan, the trip model's one presenter (P3, behind its flag; P4 removes the other two)
});

test('#25: a closed disclosure labelled AI; it loads only when opened, once per city per tab', () => {
  assert.match(app, /<details class="cg"[^>]*\$\{open \? ' open' : ''\}>/, 'closed unless the traveler opened it');
  assert.match(app, /About \$\{esc\(cityName\(k\)\)\}<\/span><span class="cgtag"> · AI summary, check before you go<\/span>/);
  assert.match(app, /d\.addEventListener\('toggle', \(\) => \{\s*if \(d\.open\) \{ GUIDE_OPEN\.add\(guideKey\(city\)\); fillGuide\(city\); \}/);
  const fn = app.slice(app.indexOf('function cityGuidesHtml'), app.indexOf('function fillGuide'));
  assert.doesNotMatch(fn, /loadGuide\(|BACKEND\.cityGuide\(/, 'rendering never asks for the guide');
  assert.match(app, /if \(had && had\.status !== 'error'\) return had\.promise;/, 'two opens share one request; a failure can be tried again');
  assert.match(app, /const canLoadGuide = \(\) => Boolean\(BACKEND && BACKEND\.cityGuide && S\.runId && !S\.sample\);/, 'no card on sample data or without a backend that can');
  assert.match(remote, /async cityGuide\(runId, city\)[\s\S]*?`\/api\/guide\/\$\{encodeURIComponent\(runId\)\}\/\$\{encodeURIComponent\(city\)\}`/);
  assert.doesNotMatch(local, /cityGuide/, 'the sample backend never shows the card');
});

test('#25: a quiet loading line, then sections; a failure is a calm fallback with Try again, never blank', () => {
  assert.match(app, /class="small ash cgload">Gathering a few notes on/);
  assert.match(app, /const GUIDE_FAIL = "We couldn't load this right now\.";/);
  assert.match(app, /data-guide-retry="\$\{esc\(city\)\}">Try again<\/button>/);
  for (const h of ['Neighbourhoods', 'A first day', 'Getting around']) assert.ok(app.includes(`sec('${h}'`), h);
  assert.match(app, /g\.month \? `Weather in \$\{g\.month\}` : 'Weather'/);
  assert.match(app, /Written by AI from general knowledge/);
  assert.match(app, /id="cgb-\$\{esc\(k\)\}" aria-live="polite"/);
  assert.match(app, /box\.setAttribute\('aria-busy', 'true'\)/);
  const body = app.slice(app.indexOf('function guideBodyHtml'), app.indexOf('function cityGuidesHtml'));
  assert.ok((body.match(/esc\(/g) || []).length >= 6, 'every model text is escaped');
});

test('#25: styles in one block of tokens; a closed card never prints', () => {
  const at = css.indexOf('/* ===== Roadmap #25');
  assert.ok(at > 0);
  const block = css.slice(at);
  assert.deepEqual(scanCss(block), { offenders: [], exceptions: [] });
  assert.match(block, /@media print\{\.cg:not\(\[open\]\),\.cgs:not\(:has\(\.cg\[open\]\)\)/);
  assert.ok(!/#[0-9a-f]{3,6}\b/i.test(block), 'colours are tokens');
});
