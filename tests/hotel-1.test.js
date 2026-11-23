// HOTEL-1 (Kamal 2026-11-23: "the hotel section is very messy! really hard for user to pick a hotel"), the page side,
// drawn in tests/fake-dom.js with the local backend (sample data, no call):
//   (1) a tab's count = the cards reachable in it (on screen, behind "Show N more", or in a fold row that names its count);
//       an AI arrangement whose open groups fill less than a row opens its folds ("Recommended · 8" showed 2);
//   (2) the star line names the hotel's own city, whatever the trip on the page says (Corpo Santo → "Porto");
//   (3) the categories are code formulas with a stable tie-break: the same hotels give the same members and order,
//       in whatever order the source listed them;
//   (5) the chat chooses a hotel that is under See all: it is chosen and leads Recommended;
//   (6) a stay area the AI read shows on the hotel step, as read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { hotelShelves, shelfMembers, FIXED_CATEGORIES } from '../src/curation/shelves.js';
import { onePerHotel } from '../src/curation/rank.js';
import { setBriefField } from '../src/intake/parse.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, LISBON_TEXT, LISBON_DATES, runSample, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const RUN = '11111111-2222-4333-8444-555555555555';
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const tabs = () => [...document.querySelectorAll('#mixWrap [data-cats="mixh"] [role="tab"]')];
const panel = () => document.getElementById('mixh_catp');
const shownCards = () => [...panel().querySelectorAll('.mgrid .hcard')].filter((c) => !c.closest('[hidden]') && !c.closest('.mgfolded'));
const idOf = (c) => c.dataset.ref.replace(/^hotel:/, '');
const countOf = (t) => Number((t.textContent.match(/· (\d+)/) || [])[1] || 0);
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  if (o.script) b.ask = async (body) => { const s = o.script(body); return { ok: true, body: { parts: [{ text: s.text, source: 'trip' }], cites: [], actions: s.actions || [], proposal: null, tools: [], heard: 'change' } }; };
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  if (o.arrange) made.result.arrange = o.arrange(made.result);
  if (o.brief) made.brief = o.brief(made.brief);
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief: made.brief, result: made.result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  return { S, OP, made, dom };
}
function toHotels() {
  const bar = document.getElementById('mixReview');
  assert.match(bar.textContent, /Continue to the .* hotel/);
  bar.click();
}
/** Every card a tab can reach: on screen, in a fold row (its count), or behind "Show N more". */
function reachable() {
  const folded = [...panel().querySelectorAll('.mgfold[aria-expanded="false"] .mgfn')].reduce((t, x) => t + Number(String(x.textContent).match(/^\d+/)[0]), 0);
  const more = panel().querySelector('[data-catmore]');
  const all = panel().querySelector('[data-shelfall]');
  const behind = all ? Number(all.textContent.match(/See all (\d+)/)[1]) - shownCards().length : 0;
  return { shown: shownCards().length, folded, behind: more ? behind : 0 };
}

test('HOTEL-1 (1): every tab\'s count is the cards it holds; an AI group of 2 with the rest folded opens the rest', async () => {
  const arrange = (result) => {
    const ids = [...new Set((result.stays || []).map((s) => s.id))];
    return { steps: { 'hotels-lisbon': { group_by: 'none', groups: [{ title: 'Luxury and top rated', basis: 'any', ids: ids.slice(0, 1), fold: false, size: 'regular' }], featured: [], rest: 'fold', by: 'ai' } } };
  };
  const x = start({ arrange });
  try {
    await tick();
    toHotels();
    for (const t of tabs()) {
      t.click();
      const r = reachable();
      assert.equal(r.shown + r.folded + r.behind, countOf(t), `${t.textContent.trim()}: ${JSON.stringify(r)}`);
    }
    tabs().find((t) => t.dataset.cat === 'mixh|rec').click();
    assert.equal(panel().querySelectorAll('.mgfolded').length, 0, 'a tab never shows fewer than a row while it holds more');
    assert.equal(shownCards().length, countOf(tabs().find((t) => t.dataset.cat === 'mixh|rec')));
  } finally { x.dom.restore(); }
});

test('HOTEL-1 (2): the star line names the hotel\'s own city, even when the trip on the page names another', async () => {
  const x = start({ brief: (b) => b });
  try {
    await tick();
    x.S.brief = { ...x.S.brief, destination: { ...x.S.brief.destination, value: 'porto' } }; // the page's trip moved on (another city asked)
    toHotels();
    const btn = panel().querySelector('[data-star]');
    assert.match(btn.dataset.star, /^lisbon\|/, 'a Lisbon hotel is starred under Lisbon');
    btn.click();
    await until(() => /Starred\./.test(document.getElementById('askLog').textContent), 'the star line');
    assert.match(document.getElementById('askLog').textContent, /Next time you search Lisbon, it comes first/);
    assert.doesNotMatch(document.getElementById('askLog').textContent, /search Porto/);
  } finally { x.dom.restore(); }
});

test('HOTEL-1 (3): the same hotels give the same categories, members and order, in any order the source lists them', () => {
  const made = runSample(LISBON_TEXT, LISBON_DATES);
  const pool = onePerHotel(made.result.stays);
  // Ties on every number: two copies of a hotel under other ids, same price and rating.
  const twin = (s, id) => ({ ...s, id: `${s.id}-${id}`, hotel_id: `${s.hotel_id || s.id}-${id}` });
  const full = [...pool, twin(pool[0], 'b'), twin(pool[0], 'a')];
  const stories = Object.fromEntries(full.slice(0, 3).map((s) => [s.name, 'restored old building']));
  const opts = { stories, anchor: 'Chiado' };
  const draw = (list) => hotelShelves(list, made.brief, opts).map((x) => ({ key: x.key, count: x.count, ids: shelfMembers(x.key, list, made.brief, opts).map((s) => s.id) }));
  const a = draw(full);
  const shuffled = [...full].reverse();
  const mixed = [...full.filter((_, i) => i % 2), ...full.filter((_, i) => !(i % 2))];
  assert.deepEqual(draw(shuffled), a);
  assert.deepEqual(draw(mixed), a);
  assert.deepEqual(a.map((x) => x.key), FIXED_CATEGORIES.filter((k) => a.some((x) => x.key === k)));
  for (const key of ['closest', 'five', 'four']) assert.deepEqual(shelfMembers(key, shuffled, made.brief, opts).map((s) => s.id), shelfMembers(key, full, made.brief, opts).map((s) => s.id), key);
});

test('HOTEL-1 (5): the chat chooses a hotel that is only under See all: it is chosen and leads Recommended', async () => {
  let want = null;
  const x = start({ script: () => ({ text: 'Chose it.', actions: [{ type: 'choose', kind: 'hotel', id: want }] }) });
  try {
    await tick();
    toHotels();
    const onScreen = new Set(shownCards().map(idOf));
    const st = x.S.result.stays.filter((s) => Number.isFinite(s.total) && !(s.failures || []).length);
    const flight = x.S.result.plans[0].flight;
    const pool = (x.S.result.staysFor(flight) || st).filter((s) => Number.isFinite(s.total) && !(s.failures || []).length);
    const hidden = pool.find((s) => !onScreen.has(s.id) && !shownCards().some((c) => c.textContent.includes(s.name)));
    assert.ok(hidden, 'a hotel of these results not on screen');
    want = hidden.id;
    send(`choose ${hidden.name}`);
    await until(() => shownCards()[0] && idOf(shownCards()[0]) === want, 'the chosen hotel first');
    assert.ok(shownCards()[0].classList.contains('sel'));
  } finally { x.dom.restore(); }
});

test('HOTEL-1 (6): a stay area the AI read shows on the hotel step, as read', async () => {
  const area = { name: 'Suburbs of Lisbon', lat: 38.7104, lng: -9.1408, radius_km: 14, avoid_core_km: 4, said: 'in the suburbs' };
  const x = start({ brief: (b) => setBriefField(b, 'pref:area', area, places) });
  try {
    await tick();
    toHotels();
    const line = document.querySelector('.mstayarea');
    assert.ok(line, 'the line');
    assert.match(line.textContent, /Hotels searched: Suburbs of Lisbon · 4–14 km from Chiado · as the AI read “in the suburbs”/);
  } finally { x.dom.restore(); }
});
