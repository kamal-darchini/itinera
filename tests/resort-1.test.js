// RESORT-1, the page side, drawn in tests/fake-dom.js with the local backend (sample data, no call): a trip about resorts
// spread along a coast: the line that says what was searched, the Resorts tab (count = cards reachable), the cards' kinds
// labelled AI, and no minutes to a town centre. A city trip draws none of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
async function until(fn, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) { if (fn()) return; await new Promise((r) => realSetTimeout(r, 5)); }
  assert.fail(`timed out waiting for ${what}`);
}
const tabs = () => [...document.querySelectorAll('#mixWrap [data-cats="mixh"] [role="tab"]')];

async function hotels(styled) {
  installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  if (styled) {
    const area = { value: 'ai', name: 'Cascais Bay', lat: 38.697, lng: -9.421, radius_km: 20, avoid_core_km: 0, said: 'resorts', source: 'claude', ai: true, spread: true };
    made.brief = { ...made.brief, prefs: { ...(made.brief.prefs || {}), area }, anchor: { value: 'Cascais Bay', mark: 'inferred', said: null }, toggles: { ...made.brief.toggles, stay_style: { on: true, kind: 'resort', strength: 'soft', mark: 'inferred', said: '', lean: true } } };
    const ids = [...new Set(made.result.staysFor(made.result.plans[0].flight).map((s) => s.name))];
    const seen = new Set();
    const mark = (s) => {
      if (!s || seen.has(s)) return;
      seen.add(s);
      s.stay_kinds = ids.indexOf(s.name) < 2 ? ['resort', 'beachfront'] : [];
      s.near_area = { name: ids.indexOf(s.name) === 0 ? 'Cascais' : '' };
    };
    for (const f of made.result.flights) made.result.staysFor(f).forEach(mark);
    made.result.stays.forEach(mark);
    made.result.plans.forEach((p) => mark(p.stay));
  }
  onePageTestStart({ data: DATA, backend: localBackend(DATA, { multiCity: true }), onePage: true }, `#/trip/${RUN}`, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  await until(() => document.getElementById('mixReview'), 'the flight step');
  document.getElementById('mixReview').click();
  await until(() => tabs().length, 'the hotel step');
  return made;
}

test('a resort trip: what was searched and that it is our guess, the Resorts tab, kinds on the cards, no minutes to a centre', async () => {
  await hotels(true);
  const wrap = document.getElementById('mixWrap').textContent;
  assert.match(wrap, /Resorts first, searched along Cascais Bay · our guess for Lisbon; say so in the chat if you want other stays/);
  assert.doesNotMatch(wrap, /min walk to|min by transit/);
  const tab = tabs().find((t) => /^Resorts/.test(t.textContent));
  assert.match(tab.textContent, /Resorts · 2/);
  tab.click();
  const cards = [...document.getElementById('mixh_catp').querySelectorAll('.mgrid .hcard')].filter((c) => !c.closest('[hidden]'));
  assert.equal(cards.length, 2, 'the count is the cards reachable');
  for (const c of cards) assert.match(c.textContent, /Beachfront resort · AI, from its listing/);
  assert.equal(cards.filter((c) => /In the Cascais area · AI, from its listing/.test(c.textContent)).length, 1);
});

test('a city trip draws none of it', async () => {
  await hotels(false);
  const wrap = document.getElementById('mixWrap').textContent;
  assert.equal(tabs().some((t) => /^Resorts/.test(t.textContent)), false);
  assert.doesNotMatch(wrap, /AI, from its listing|searched along/);
});
