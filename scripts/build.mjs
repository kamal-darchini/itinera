// Build dist/itinera-prototype.html: one self-contained page.
//
//   node scripts/build.mjs
//
// Inlines, in dependency order, the ES modules from src/ (import lines and
// `export` keywords removed, everything wrapped in one function scope), the
// JSON the page needs (config + fixtures, as DATA) and src/ui/styles.css into
// src/ui/template.html. No bundler and no packages: the modules are written
// so a plain concatenation works, and this script fails loudly if that stops
// being true (two modules declaring the same top-level name, a network call,
// or a link to any host other than Google Fonts and the sample sites).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Dependency order: each module only uses names from modules above it.
const MODULES = [
  'src/curation/time.js',
  'src/curation/codeshare.js',
  'src/curation/nights.js',
  'src/curation/cabin-label.js',
  'src/curation/tradeoff.js',
  'src/curation/labels.js',
  'src/curation/normalize.js',
  'src/curation/style.js',
  'src/curation/checks.js',
  'src/curation/prefs.js',
  'src/curation/airport.js',
  'src/curation/pick.js',
  'src/curation/options.js',
  'src/curation/limits.js',
  'src/curation/present.js',
  'src/curation/journey.js',
  'src/trip/stops.js', // trip model P5: a brief's stops and ends
  'src/trip/present.js', // trip model P4: the segment presenter's parts (was src/curation/present-multi.js)
  'src/curation/handoff.js',
  'src/curation/hotel-details.js',
  'src/curation/card-facts.js',
  'src/curation/tripcal.js',
  'src/curation/trip-bar.js',
  'src/curation/layout.js',
  'src/curation/engine.js',
  'src/trip/compose.js',
  'src/trip/model.js', // trip model P3: the one plan presenter's segment blocks
  'src/trip/units.js',
  'src/trip/blocks.js',
  'src/curation/minimap.js',
  'src/curation/mix.js',
  'src/curation/price-watch.js',
  'src/curation/profile.js',
  'src/curation/rank.js',
  'src/curation/sticky.js',
  'src/curation/shelves.js',
  'src/curation/arrange.js',
  'src/curation/compare.js',
  'src/intake/parse.js',
  'src/search/sample-adapter.js',
  'src/curation/split.js',
  'src/ui/backend-local.js',
  'src/ui/dates.js',
  'src/ui/share.js',
  'src/ui/place.js',
  'src/ui/discover.js',
  'src/ui/trips.js',
  'src/ui/takeaway.js',
  'src/ui/rating.js',
  'src/ui/onepage.js',
  'src/ui/art.js',
  'src/ui/act.js',
  'src/ui/motion.js',
  'src/ui/versions.js',
  'src/ui/profile-page.js',
  'src/ui/ask-popup.js',
  'src/ui/chat.js',
  'src/ui/funnel.js',
  'src/ui/app.js',
];

const IMPORT_RE = /^import\s[\s\S]*?from\s+['"][^'"]+['"];[ \t]*\n/gm;
const EXPORT_RE = /^export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm;
const TOP_LEVEL_RE = /^(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)|let\s+([A-Za-z_$][\w$]*)|class\s+([A-Za-z_$][\w$]*))/gm;

function fail(msg) {
  console.error(`build failed: ${msg}`);
  process.exit(1);
}

// Every relative import must name a module listed above the importer, or the
// page calls a name that was never inlined ("isNearMiss is not defined").
const IMPORT_FROM_RE = /^import\s[\s\S]*?from\s+['"](\.[^'"]+)['"]/gm;
MODULES.forEach((file, i) => {
  for (const m of read(file).matchAll(IMPORT_FROM_RE)) {
    const dep = path.posix.join(path.posix.dirname(file), m[1]);
    const at = MODULES.indexOf(dep);
    if (at < 0) fail(`${file} imports ${dep}, which is not in MODULES`);
    if (at > i) fail(`${file} imports ${dep}, which is listed after it in MODULES`);
  }
});

const seen = new Map();
const parts = MODULES.map((file) => {
  const code = read(file).replace(IMPORT_RE, '').replace(EXPORT_RE, '');
  if (/^\s*(import|export)\s/m.test(code)) fail(`${file} has an import/export this script can't strip`);
  for (const m of code.matchAll(TOP_LEVEL_RE)) {
    const name = m.slice(1).find(Boolean);
    if (seen.has(name)) fail(`top-level name "${name}" is declared in both ${seen.get(name)} and ${file}`);
    seen.set(name, file);
  }
  return `// ---- ${file} ${'-'.repeat(Math.max(0, 70 - file.length))}\n${code}`;
});

const data = {
  config: JSON.parse(read('config/good-criteria.json')),
  places: JSON.parse(read('data/places.json')),
  airports: JSON.parse(read('data/airports.json')),
  offers: JSON.parse(read('data/sample-offers.json')),
};
// "<" escaped so nothing in the data can close the <script> tag.
const dataJs = `const ITINERA_DATA = ${JSON.stringify(data).replace(/</g, '\\u003c')};`;

// Phase 0: the page runs on the local backend (sample data, no network).
// Loop 8: 2-city trips stay off (R59); "?multicity=1" turns them on in the prototype only, to check the screens.
const start = 'startApp({ data: ITINERA_DATA, backend: localBackend(ITINERA_DATA, { multiCity: /[?&]multicity=1\\b/.test(location.search), fail: (location.search.match(/[?&]fail=(provider|timeout|cap)\\b/) || [])[1] || \'\', lateLayout: /[?&]latelayout=1\\b/.test(location.search) }) });';
const script = `(function () {\n'use strict';\n${dataJs}\n\n${parts.join('\n')}\n${start}\n})();`;
const html = read('src/ui/template.html')
  .replace('/*__STYLES__*/', () => read('src/ui/styles.css'))
  .replace('/*__SCRIPT__*/', () => script);

// Guards: Phase 0 makes no network calls and links nowhere real.
if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon|EventSource/.test(script)) fail('the page script makes a network call');
const ALLOWED = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'www.google.com', 'tile.openstreetmap.org', // decision #72: Google Maps search links; #73: OSM map tiles (images only)
  // Roadmap #28: the official entry-rule pages Before you go links to (src/curation/handoff.js ENTRY_SOURCES; links only, never fetched).
  'vistos.mne.gov.pt', 'france-visas.gouv.fr', 'www.mofa.go.jp', 'www.inm.gob.mx', 'travel.state.gov']);
const hosts = new Set([...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()));
for (const h of hosts) if (!ALLOWED.has(h) && !h.endsWith('.example')) fail(`unexpected host ${h}`);
if (/package|bundle/i.test(read('src/ui/app.js').replace(/\/\/.*$/gm, ''))) fail('"package"/"bundle" wording in the UI (D4)');

// ITINERA_BUILD_OUT lets the build test write somewhere temporary.
const out = process.env.ITINERA_BUILD_OUT ? path.resolve(process.env.ITINERA_BUILD_OUT) : path.join(ROOT, 'dist/itinera-prototype.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`wrote ${path.relative(ROOT, out)} (${(html.length / 1024).toFixed(0)} KB, ${MODULES.length} modules, hosts: ${[...hosts].sort().join(', ')})`);
