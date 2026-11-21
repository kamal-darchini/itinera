// Roadmap #22: first run and empty states on Home. The page itself is checked in
// a browser (scripts/check_prototype.py); this guards the code shape: a tap on an
// example fills the box like typing and calls no backend, the examples quiet down
// after typing without shifting, the markup is labelled, and the copy is recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip } from '../src/intake/parse.js';
import { places, TODAY } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
const home = app.slice(app.indexOf('function renderHome()'), app.indexOf('async function submitHome()'));

// The STARTERS and HOME_COPY literals, evaluated on their own (plain data, no imports).
const literal = (name) => {
  const at = app.indexOf(`const ${name} = `);
  assert.ok(at >= 0, `${name} is defined`);
  const end = app.indexOf(name === 'STARTERS' ? '\n];' : '\n};', at) + 3;
  return new Function(`return ${app.slice(at + `const ${name} = `.length, end - 1)}`)();
};
const STARTERS = literal('STARTERS');
const HOME_COPY = literal('HOME_COPY');

test('#22: three examples, each a line in the traveler\'s words, the text it fills and a small meta', () => {
  assert.equal(STARTERS.length, 3);
  for (const [label, text, meta] of STARTERS) {
    assert.ok(label && text && meta, 'line, text and meta are all set');
    assert.doesNotMatch(label, /→/, 'a card fills the box; it does not navigate');
    assert.match(meta, /^\d+ adults?(, \d+ kids)? · \d+ nights · [A-Z]/);
  }
});

test('#22: each meta agrees with what the local reader picks out of the example\'s text', () => {
  for (const [, text, meta] of STARTERS) {
    const b = parseTrip(text, places, TODAY);
    const [who, nights, city] = meta.split(' · ');
    assert.equal(Number(who.match(/^(\d+) adult/)[1]), b.travelers.adults, meta);
    assert.equal(Number((who.match(/(\d+) kids/) || [0, 0])[1]), b.travelers.children.length, meta);
    assert.equal(Number(nights.match(/^\d+/)[0]), b.dates.nights, meta);
    assert.equal(city.toLowerCase().replace(/ /g, '_'), b.destination.value, meta);
  }
});

test('#22: the examples step back once anything is typed, at the same size (nothing shifts)', () => {
  assert.match(home, /starts\.classList\.toggle\('quiet', v\.trim\(\)\.length > 0\);/);
  const quiet = [...css.matchAll(/\.starts\.quiet[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(quiet.length >= 2);
  for (const body of quiet) {
    assert.doesNotMatch(body, /(^|;)\s*(padding|margin|font-size|height|min-height|width|border-width|gap|display)\s*:/,
      `a quiet rule changes only colour and weight: ${body}`);
  }
});

test('#22: Home empty states are calm sentences, and every new string is in docs/copy.md', () => {
  assert.match(home, /heard\.innerHTML = hint; return;/);
  assert.match(home, /heard\.innerHTML = html \|\| nothing;/);
  const copy = fs.existsSync(path.join(ROOT, 'docs/copy.md')) ? fs.readFileSync(path.join(ROOT, 'docs/copy.md'), 'utf8') : null;
  const strings = [...HOME_COPY.checks, HOME_COPY.examples, HOME_COPY.exampleNote, HOME_COPY.emptyBox, HOME_COPY.nothingPicked,
    ...STARTERS.flatMap(([label, , meta]) => [label, meta])];
  for (const s of strings) {
    assert.doesNotMatch(s, /!|undefined|null|NaN|No results/, s);
    if (copy) assert.ok(copy.includes(s), `docs/copy.md records "${s}"`); // docs/ is left out of the image build
  }
  assert.match(home, /Tell us the trip\. We check the flights and hotels and show you the best few first, with everything else one tap away\./);
  assert.match(home, /<b>A few clear picks, never a wall of results\.<\/b>/);
});


test('Kamal round 11: the example trips are gone from Home', () => {
  assert.doesNotMatch(app, /id="starts"/);
  assert.doesNotMatch(app, /data-ex=/);
});
