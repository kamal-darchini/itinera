// Roadmap #14: one type and spacing scale. scripts/css-scale.mjs lists every font-size,
// margin, padding, gap, border-radius and box-shadow value in styles.css that is not a
// token or a commented exception; the count must stay 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanCss, offScale } from '../scripts/css-scale.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');

test('(a) styles.css: no off-scale value; every exception says why', () => {
  const { offenders, exceptions } = scanCss(css);
  assert.deepEqual(offenders.map((o) => `${o.line} ${o.selector} ${o.prop}:${o.value}`), []);
  assert.ok(exceptions.length > 0 && exceptions.length <= 50, `exceptions: ${exceptions.length}`); // 50 since the map, itinerary bar and route lines (each still says why)
  for (const e of exceptions) assert.ok(e.reason.length >= 8, `line ${e.line}: "${e.reason}"`);
});

test('the checker: tokens, calc of tokens and keywords pass; raw lengths, rgba shadows and odd radii are listed', () => {
  const { offenders } = scanCss(`
    :root{--s-4:16px;--pbar-h:88px}
    .a{margin:var(--s-4) 0 calc(-1 * var(--s-2));padding:0 auto;gap:var(--s-3) var(--s-6)}
    .b{font:500 var(--fs-ui)/1 var(--f);font-size:var(--fs-meta);border-radius:var(--r-pill);box-shadow:var(--ring),var(--shadow-1)}
    .c{padding:15px 24px;font:400 16px/1.6 var(--f);border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.08)}
    @media (max-width:640px){.d{margin-top:2px!important;box-shadow:none;color:red;width:13px}}
    .e{padding-left:calc(2.6em + var(--s-2))}
  `);
  assert.deepEqual(offenders.map((o) => `${o.selector} ${o.prop}`), [
    '.c padding', '.c font', '.c border-radius', '.c box-shadow', '.d margin-top', '.e padding-left',
  ]);
  assert.equal(offScale('padding', '15px var(--s-5)'), '15px');
  assert.equal(offScale('font', '600 12px/1 var(--f)'), '12px');
  assert.equal(offScale('font', 'inherit'), '');
});

test('an exception covers its own declaration only, and needs a reason', () => {
  const { offenders, exceptions } = scanCss('.x{border-radius:3px /* scale: map credit chip */;padding:3px}.y{gap:.4em/* scale: */}.z{margin:1px;/* scale: optical */padding:2px}');
  assert.deepEqual(exceptions.map((e) => `${e.selector} ${e.prop} | ${e.reason}`), ['.x border-radius | map credit chip', '.z margin | optical']);
  assert.deepEqual(offenders.map((o) => `${o.selector} ${o.prop}`), ['.x padding', '.y gap', '.z padding']);
});

test('the scale itself: 4/8 spacing steps, five radii, three elevations and the rings are tokens on :root', () => {
  const root = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  assert.match(root, /--s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-5:24px; --s-6:32px; --s-7:48px; --s-8:64px; --s-9:96px;/);
  for (const t of ['--r-s:12px', '--r-m:16px', '--r-l:24px', '--r-xl:28px', '--r-pill:999px', '--shadow-1:', '--shadow-2:', '--shadow-3:', '--ring:inset 0 0 0 1px var(--mist)', '--ring-sel:0 0 0 2px var(--ink)']) assert.ok(root.includes(t), t);
  // Every token a rule uses is defined (a typo would silently drop the value).
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  const runtime = new Set(['--pbar-h', '--ibar-h']); // set from app.js at run time
  assert.deepEqual([...used].filter((v) => !defined.has(v) && !runtime.has(v)), []);
});

test('tabular numerals on every price, time and duration container, and each one is drawn by app.js', () => {
  const rule = /\n([^\n{]*)\{font-variant-numeric:tabular-nums\}\n\/\* Roadmap #20/.exec(css);
  assert.ok(rule, 'the tabular-nums rule');
  const sels = rule[1].split(',');
  for (const s of ['.mprice', '.mrp', '.mrj', '.mixtot', '.pbar', '.ffacts dd', '.sfacts dd', '.tline', '.tdays', '.book', '.mcmpp', '.hfacts']) assert.ok(sels.includes(s), s);
  for (const s of sels) {
    const cls = s.trim().split(' ')[0].slice(1);
    assert.ok(new RegExp(`class="[^"]*\\b${cls}\\b|'(?:[\\w-]+ )*${cls}'`).test(app), `${cls} is drawn by app.js`);
  }
  // Plus the existing ones: .num, tables, the date grid and the flight line.
  assert.match(css, /\.num\{font-variant-numeric:tabular-nums\}/);
  assert.match(css, /\.tbl\{[^}]*font-variant-numeric:tabular-nums/);
});
