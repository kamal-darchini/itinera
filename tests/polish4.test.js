// Polish 4 (docs/design/polish-4.md, decision #68): the pure parts and the page markup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { partyTotalLine, leadParts } from '../src/curation/present.js';
import { journeyRows } from '../src/curation/journey.js';
import { layoutRows, layoutSections } from '../src/curation/layout.js';
import { config, airports, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');

test('P4-1: one traveler reads "for 1" (Designer audit) with no "each"; two or more keep "each"', () => {
  assert.equal(partyTotalLine(1, 1910), 'for 1');
  assert.equal(partyTotalLine(2, 1246), 'for two · $1,246 each');
  assert.equal(partyTotalLine(9, 100), 'for 9 · $100 each');
  assert.doesNotMatch(app, /each\$\{S\.sample/); // both plan bars use partyTotalLine
});

test('P4-4: the Plans lead drops "Lowest total." after the label; other why lines are unchanged', () => {
  assert.deepEqual(leadParts('Lowest price', 'Lowest total. Trade-off: 1 stop, 4 h 15 m in Newark.'), { label: 'Lowest price', text: 'Trade-off: 1 stop, 4 h 15 m in Newark.' });
  assert.equal(leadParts('Lowest price', 'Lowest total: walkable to Chiado').text, 'walkable to Chiado');
  assert.equal(leadParts('Lowest price', 'A stay near the center for $3,008').text, 'A stay near the center for $3,008');
  assert.match(app, /<span class="ash">\$\{esc\(lp\.label\)\} ·<\/span>/);
});

test('P4-3 (#68): after any layout, Total is the first row and Journey the first Plan section', () => {
  const rows = ['total', 'why', 'flight', 'stay', 'class', 'prices'].map((id) => ({ id, label: id, cells: [] }));
  assert.equal(layoutRows(rows, { compare_rows: ['stay', 'class', 'total', 'flight'] }).rows[0].id, 'total');
  assert.deepEqual(layoutSections({ plan_page: ['stays', 'flight_timeline', 'journey', 'why'] }, 'plan_page').slice(0, 2), ['why', 'journey']);
});

test('P4-10: every journey row carries one of the six glyphs, and only the Book steps use them (decision #71: no Journey section)', () => {
  const { result, ctx } = runSample(LISBON_TEXT, LISBON_DATES);
  const rows = journeyRows(result.plans[0], ctx.brief, config, airports);
  const six = ['depart', 'arrive', 'connect', 'stay', 'free', 'leave'];
  for (const r of rows) assert.ok(six.includes(r.icon), `${r.text} → ${r.icon}`);
  assert.equal(rows[0].icon, 'leave');
  const block = app.match(/const ICONS = \{([\s\S]*?)\n\};/)[1];
  assert.deepEqual([...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).sort(), [...six].sort());
  assert.equal((app.match(/\$\{icon\(/g) || []).length, 2); // the Book step cell and the day-by-day nights row (roadmap #16; decision #71 removed the Journey section)
  assert.doesNotMatch(app, /<h4>Journey<\/h4>/);
  assert.equal((app.match(/leaveCell\(/g) || []).length, 0); // Kamal round 10: no Leave home on the Plan page
});

test('P4-2, P4-6, P4-9, P4-11: trip strip, 16 px phone gutter, Book title and left links, print view', () => {
  assert.equal((app.match(/tripStripHtml\((?:multiS|s)tripCells\(/g) || []).length, 2); // Kamal round 10: the leave-home cell removed
  assert.doesNotMatch(app, /<p class="meta/);
  assert.match(css, /\.tripstrip\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css, /\.tripstrip\{grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,9\.375rem\),1fr\)\)\}/ /* 150 px at 100% text (roadmap #21) */); // decision #71: five cells
  assert.match(css, /@media \(max-width:640px\)\{\.stage\{padding:var\(--s-5\) var\(--s-4\) var\(--s-7\)\}\}/);
  assert.match(app, /<h3 class="bookh">Book in \$\{steps\} steps<\/h3>/); // Designer audit: in the drawer head, with the × Close
  assert.equal((app.match(/\$\{bookHeadHtml\(book\.rows\.length\)\}/g) || []).length, 3); // + renderTripPlan, the trip model's one presenter (P3, behind its flag; P4 removes the other two)
  assert.match(css, /\.book th\.r,\.book td\.r\{text-align:left\}/);
  assert.match(app, /item\('data-print', 'Print or save as PDF'\)/); // Designer audit: in the Share menu
  assert.match(css, /@media print\{[\s\S]*\.rail[\s\S]*\.pbar \.btn/);
});
