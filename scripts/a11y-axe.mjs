// Roadmap 13: the automated accessibility check (axe-core) over the main flow, in light and dark at 1024, 1280 and 1440.
// Dev only: nothing here ships (axe-core and puppeteer-core are not dependencies; install them outside the repo).
//
//   mkdir -p /tmp/a11ydeps && (cd /tmp/a11ydeps && npm init -y && PUPPETEER_SKIP_DOWNLOAD=1 npm i axe-core puppeteer-core)
//   ITINERA_AUTH=off ITINERA_ONE_PAGE=true npx next dev --webpack -p 3217      (keyless: sample data, no paid call)
//   A11Y_DEPS=/tmp/a11ydeps node scripts/a11y-axe.mjs http://localhost:3217 [state ...]
//
// Prints one line per rule broken (impact, rule, count, first targets) per state; exit 1 on any serious or critical.
// Uses the installed Google Chrome (CHROME=path to override). Findings: docs/design/accessibility.md.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const deps = process.env.A11Y_DEPS;
if (!deps) { console.error('Set A11Y_DEPS to a folder with axe-core and puppeteer-core installed.'); process.exit(2); }
const req = createRequire(path.join(deps, 'package.json'));
const puppeteer = req('puppeteer-core');
const axeSource = fs.readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8');

const BASE = (process.argv[2] || 'http://localhost:3217').replace(/\/$/, '');
const only = process.argv.slice(3);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WIDTHS = (process.env.A11Y_WIDTHS || '1024,1280,1440').split(',').map(Number);
const THEMES = (process.env.A11Y_THEMES || 'light,dark').split(',');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Each state: a URL and the steps that reach it (click a selector, press a key, wait). */
const STATES = [
  { name: 'landing', url: '/?visitor=1' },
  { name: 'login', url: '/login' },
  { name: 'privacy', url: '/privacy' },
  { name: 'terms', url: '/terms' },
  { name: 'data', url: '/data' },
  { name: 'home', url: '/' },
  { name: 'sample-trip', url: '/sample#/trip/' }, // resolved to the first sample trip below
  { name: 'sample-plan', url: '/sample#/trip/', steps: [{ click: '#mixReview' }] },
  { name: 'sample-book', url: '/sample#/trip/', steps: [{ click: '#mixReview' }, { click: '#bookBtn' }] },
  { name: 'sample-ideas', url: '/sample#/ideas' },
];

async function sampleTripHash(page) {
  await page.goto(`${BASE}/?visitor=1`, { waitUntil: 'networkidle2' }); // the front door links the sample trip
  return page.evaluate(() => {
    const a = document.querySelector('a[href*="/sample#/trip/"]');
    return a ? a.getAttribute('href').replace(/^.*#/, '#') : '';
  });
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
let serious = 0;
try {
  const page = await browser.newPage();
  const tripHash = await sampleTripHash(page);
  for (const st of STATES) {
    if (only.length && !only.includes(st.name)) continue;
    let url = BASE + st.url;
    if (url.endsWith('#/trip/')) url = `${BASE}/sample${tripHash}`;
    for (const theme of THEMES) {
      for (const width of WIDTHS) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
        await page.setViewport({ width, height: 900 });
        await page.goto('about:blank');
        await page.goto(url, { waitUntil: 'networkidle2' });
        // The page is drawn by script after load (and a dev server may still be compiling): wait for it to settle.
        await page.waitForFunction(() => { const a = document.getElementById('app'); return !a || a.children.length > 0; }, { timeout: 15000 }).catch(() => {});
        await pause(1200);
        for (const s of st.steps || []) {
          if (s.click) {
            await page.waitForSelector(s.click, { timeout: 10000 }).catch(() => {});
            // A DOM click: the docked chat can sit over a button at small heights (a person scrolls; the check needn't).
            const ok = await page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); return Boolean(el); }, s.click);
            if (!ok) console.log(`  ${st.name}: step target not found: ${s.click}`);
          }
          if (s.key) await page.keyboard.press(s.key);
          await pause(s.wait || 600);
        }
        await page.evaluate(axeSource);
        const res = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
        const tag = `${st.name} ${theme} ${width}`;
        if (!res.violations.length) { console.log(`${tag}: 0 violations`); continue; }
        for (const v of res.violations) {
          if (v.impact === 'serious' || v.impact === 'critical') serious++;
          const targets = v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ');
          const why = v.id === 'color-contrast' ? ' ' + v.nodes.slice(0, 3).map((n) => (n.any[0]?.data ? `${n.any[0].data.contrastRatio}:1 ${n.any[0].data.fgColor}/${n.any[0].data.bgColor}` : '')).join(', ') : '';
          console.log(`${tag}: ${v.impact} ${v.id} x${v.nodes.length}: ${targets}${why}`);
        }
      }
    }
  }
} finally {
  await browser.close();
}
console.log(serious ? `\n${serious} serious or critical findings` : '\nNo serious or critical findings');
process.exit(serious ? 1 : 0);
