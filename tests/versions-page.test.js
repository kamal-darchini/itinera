// Compare plans, phase 1 (decision #97, docs/specs/compare-plans.md): versions of a trip on the one page.
// Drawn in tests/fake-dom.js with the local backend (sample data, no network). The chat's actions are applied
// with the page's own hook, as the server's tools make them (lib/ask/tools.ts versionsTool, run_search).
// Checked here: the strip and its 4 tile states, ≤ 2 searches at once, one search per version, switching with
// 0 calls and the picks kept, Back, the board (aligned columns, Same in all, best marks, Close / Esc / Back),
// drop and undo, Your trips (one row per trip), the shared link (no strip), the controls diet, reduced motion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart, opAskHooks, versionsTestState } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { pageControls, actPerform, findControl } from '../src/ui/act.js';
import { readTrips, tripMeta, TRIPS_KEY } from '../src/ui/trips.js';
import { versionPlan, boardModel, versionLabel, tileModel, versionsDigest, keptLine, VERSION_COPY } from '../src/ui/versions.js';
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

/** The dates a version moves to, as the server's tool makes its ops (propose: dates only). */
const datesOp = (start, end) => ({ ops: [{ field: 'dates', value: { start, end } }], label: '', sub: '', start, end, dest: 'lisbon' });
const placeOp = (city) => ({ ops: [{ field: 'destination', value: city }], label: '', sub: '', start: LISBON_DATES.start, end: LISBON_DATES.end, dest: city });

/**
 * A fresh one page on a searched Lisbon trip (sample data, run kept by the local backend so the store can reopen
 * it), with a spy on every search (its brief and its opts) and an optional gate: searches wait until released.
 */
function start(o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  localStorage.setItem('itinera.theme', 'classic');
  // Reduced motion unless a test needs motion: the sample search replays its steps at once.
  if (o.motion !== true) window.matchMedia = globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  const b = localBackend(DATA);
  const searches = [];
  const loads = [];
  const raw = b.search.bind(b);
  const gates = [];
  b.search = (brief, opts, onProgress) => {
    searches.push({ brief: JSON.parse(JSON.stringify(brief)), version: opts.version || null });
    if (!o.gate) return raw(brief, opts, onProgress);
    return new Promise((res, rej) => gates.push({ go: () => raw(brief, opts, onProgress).then(res, rej), fail: (e) => rej(e), block: (m) => res({ blocked: true, reason: 'version_day_cap', message: m }) }));
  };
  if (o.ask) b.ask = o.ask;
  const rawLoad = b.loadRun.bind(b);
  b.loadRun = (id) => { loads.push(id); return rawLoad(id); };
  const { brief, result } = runSample(LISBON_TEXT, LISBON_DATES);
  const { S, OP } = onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${RUN}`, { brief, result, runId: RUN, now: NOW, text: LISBON_TEXT, sample: true, checkedAt: new Date(NOW).toISOString() });
  const hooks = opAskHooks();
  return { dom, S, OP, b, searches, loads, gates, hooks, VS: versionsTestState() };
}
const tiles = () => [...document.querySelectorAll('#sec-versions [data-vtile]')];
/** UX-2 (L9): tiles sit in date order, so a test finds a version's tile by its id. */
const tile = (id) => document.querySelector(`#sec-versions [data-vtile="${id}"]`);
const strip = () => document.getElementById('sec-versions');
const add = async (x, list) => { const r = x.hooks.versions({ type: 'versions', do: 'add', add: list }); await tick(5); return r; };
const landed = (x) => x.VS.list.every((v) => v.state !== 'searching');

test('AC-V14 · a trip with one version looks like today: no strip, no new control', () => {
  const x = start();
  try {
    assert.equal(strip().hidden, true);
    assert.equal(tiles().length, 0);
    assert.equal(document.getElementById('vsBoard'), null);
    assert.ok(!pageControls(document).list.some((c) => /Side by side|Versions/.test(c.label)));
  } finally { x.dom.restore(); }
});

test('AC-V2 · the yes adds the tile at once (searching), the trip on screen stays usable; one search with the shifted brief; the tile lands with the total, the change and one line', async () => {
  const x = start({ gate: true });
  try {
    const before = pageControls(document).list.map((c) => c.ref);
    await add(x, [datesOp('2027-10-01', '2027-10-08')]);
    // At the yes: two tiles, the new one searching; the steps below are still there and usable.
    assert.equal(strip().hidden, false);
    assert.equal(tiles().length, 2);
    const t1 = tile('v1');
    assert.deepEqual(tiles().map((t) => t.dataset.vtile), ['v1', 'v0'], 'UX-2 (L9): in date order, Oct 1 – 8 before Oct 4 – 11');
    assert.match(t1.textContent, /Oct 1 – 8/);
    assert.match(t1.textContent, /3 days earlier/);
    assert.ok(t1.classList.contains('busy'));
    assert.equal(t1.getAttribute('aria-disabled'), 'true');
    assert.ok(document.querySelector('#mixWrap [data-step]'), 'the steps are still on the page');
    await until(() => x.gates.length === 1, 'the version search');
    assert.equal(x.searches.length, 1, 'exactly one search');
    assert.deepEqual([x.searches[0].brief.dates.start, x.searches[0].brief.dates.end], ['2027-10-01', '2027-10-08']);
    assert.deepEqual(x.searches[0].version, { trip: RUN, id: 'v1' });
    assert.equal(x.S.runId, RUN, 'the trip on screen is unchanged');
    // The controls diet: exactly the tile radio group and Side by side are new.
    const added = pageControls(document).list.filter((c) => !before.includes(c.ref));
    assert.deepEqual([...new Set(added.map((c) => (c.kind === 'radio' ? 'tiles' : /^Close this version: /.test(c.label) ? 'close' : c.label)))].sort(), ['Side by side', 'close', 'tiles'], 'SMALL-1: and a × on each tile');
    x.gates[0].go();
    await until(() => landed(x), 'the version lands');
    const t = tile('v1');
    assert.ok(!t.classList.contains('busy'));
    assert.match(t.querySelector('.vtot').textContent, /^\$[\d,]+/);
    assert.equal(t.querySelector('.vline').textContent, 'Same flights and hotel', 'sample data: the same flights and hotel on the new dates');
    assert.equal(tile('v0').querySelector('.vline').textContent, VERSION_COPY.onScreen);
    // The record is kept with the trip (the local backend keeps it in the tab), a moment after it lands.
    await tick(450);
    const rec = JSON.parse(sessionStorage.getItem(`itinera-versions-${RUN}`));
    assert.deepEqual(rec.versions.map((v) => [v.id, v.state]), [['v0', 'landed'], ['v1', 'landed']]);
    assert.equal(rec.chosen, RUN);
  } finally { x.dom.restore(); }
});

test('AC-V3 · one yes for 3 versions: three searches, never more than 2 at once; the third starts when one lands', async () => {
  const x = start({ gate: true });
  try {
    await add(x, [datesOp('2027-09-27', '2027-10-04'), datesOp('2027-10-11', '2027-10-18'), placeOp('porto')]);
    await until(() => x.gates.length === 2, 'two searches');
    await tick(20);
    assert.equal(x.gates.length, 2, 'at most 2 at once');
    assert.equal(tiles().length, 4);
    assert.deepEqual(tiles().map((t) => t.querySelector('.vsub').textContent), ['The week before', 'First search', 'Same dates', 'The week after'], 'UX-2 (L9): by date, then by place');
    x.gates[0].go();
    await until(() => x.gates.length === 3, 'the third search after one landed');
    x.gates[1].go(); x.gates[2].go();
    await until(() => landed(x), 'all landed');
    assert.equal(x.searches.length, 3, 'one search per version, no more');
    assert.deepEqual(x.searches.map((s) => s.version.id), ['v1', 'v2', 'v3']);
  } finally { x.dom.restore(); }
});

test('the tile states: no plans fit (the chat offers what would) and failed (nothing charged) keep their place until dropped', async () => {
  const x = start({ gate: true });
  try {
    await add(x, [datesOp('2027-10-11', '2027-10-18'), datesOp('2027-10-18', '2027-10-25')]);
    await until(() => x.gates.length === 2, 'two searches');
    x.gates[0].block("Today's limit for versions is reached; it resets at midnight UTC.");
    x.gates[1].fail(new Error('LiteAPI timed out'));
    await until(() => landed(x), 'both ended');
    const [a, b] = [tile('v1'), tile('v2')];
    assert.match(a.textContent, new RegExp(VERSION_COPY.failed));
    assert.doesNotMatch(a.textContent, /charged/); // UX-3 (L14)
    assert.match(b.textContent, new RegExp(VERSION_COPY.failed));
    assert.equal(a.getAttribute('aria-disabled'), null, 'UX-2 follow-up: a failed tile is the traveler\'s Try again');
    assert.equal(a.getAttribute('data-paid'), 'a new search', 'a search: the chat may press it only after a yes');
    assert.match(a.textContent, /Try again/);
    // An empty result: "No plans fit".
    const m = tileModel({ state: 'empty', label: 'Oct 15 – 22', sub: 'Two weeks after' }, null);
    assert.equal(m.main, 'No plans fit');
    assert.equal(m.line, 'The chat offers what would');
  } finally { x.dom.restore(); }
});

test('AC-V6 · choosing by click, by arrows and Enter, or by words gives the same page and URL, with 0 provider calls; the picks that still fit are kept and said once; Back returns', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08')]);
    await until(() => landed(x), 'landed');
    const v1 = x.VS.list[1];
    const calls = x.searches.length;
    const loads = x.loads.length;
    // By click.
    tile('v1').click();
    await tick(5);
    assert.equal(x.S.runId, v1.run);
    assert.match(location.hash, new RegExp(`^#/trip/${v1.run}/plan/`), 'both picks carried over: the steps resume at Your plan');
    assert.equal(x.searches.length, calls, '0 searches');
    assert.equal(x.loads.length, loads, '0 store reads: the version was in memory');
    assert.match(document.getElementById('sec-status').textContent, /Kept your hotel and flights/);
    assert.equal(document.querySelector('#sec-versions .vtile.on').dataset.vtile, 'v1');
    const byClick = location.hash;
    // Back to the first version: from memory, as it was.
    x.hooks.versions({ type: 'versions', do: 'choose', version: 'v0' });
    await tick(5);
    assert.equal(x.S.runId, RUN);
    // By arrows and Enter: the arrow moves focus, Enter (a button's click) chooses.
    const group = document.querySelector('#sec-versions [role="radiogroup"]');
    tile('v0').focus();
    group.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'ArrowLeft' }));
    assert.equal(document.activeElement.dataset.vtile, 'v1');
    document.activeElement.click();
    await tick(5);
    assert.equal(location.hash, byClick, 'the same page and URL');
    // By words (the chat's choose).
    x.hooks.versions({ type: 'versions', do: 'choose', version: 'v0' });
    await tick(5);
    x.hooks.versions({ type: 'versions', do: 'choose', version: 'v1' });
    await tick(5);
    assert.equal(location.hash, byClick);
    assert.equal(x.searches.length, calls, 'still 0 searches');
  } finally { x.dom.restore(); }
});

test('AC-V7 · the board: aligned columns (one per version), the same as on screen in ash, Same in all, best marks; Close, Esc and Back fold it to the version on screen', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08'), placeOp('porto')]);
    await until(() => landed(x), 'landed');
    document.getElementById('vsBoard').click();
    assert.ok(x.VS.board);
    assert.ok(document.body.classList.contains('opboard'));
    assert.match(location.hash, /\/compare$/);
    const grid = document.querySelector('#sec-versions .vgrid');
    assert.ok(grid.classList.contains('vc3'), '3 columns');
    assert.equal(grid.querySelectorAll('.vhead').length, 3);
    const rows = [...grid.querySelectorAll('.vrl')];
    assert.ok(rows.length >= 3);
    for (const r of rows) {
      let n = 0;
      for (let el = r.nextElementSibling; el && el.classList.contains('vc'); el = el.nextElementSibling) n += 1;
      assert.equal(n, 3, `row ${r.textContent} has one cell per column`);
    }
    assert.match(rows[0].textContent, /^Total for 2 adults/);
    assert.match(document.querySelector('#sec-versions .vsame').textContent, /^Same in all: 2 adults · Economy/);
    // The steps, the plan and the total bar step aside; Home stays (in the board's head).
    assert.equal(document.getElementById('opSecs').hidden, true);
    assert.equal(document.getElementById('opProg').hidden, true);
    assert.ok(document.getElementById('vbHome'));
    // Close.
    document.getElementById('vsClose').click();
    assert.ok(!x.VS.board);
    assert.equal(document.getElementById('opSecs').hidden, false);
    assert.doesNotMatch(location.hash, /compare/);
    // Esc.
    document.getElementById('vsBoard').click();
    document.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Escape', target: document.body }));
    assert.ok(!x.VS.board);
    // Back (the route without /compare).
    document.getElementById('vsBoard').click();
    location.hash = `#/trip/${RUN}`;
    for (const fn of window.listeners.hashchange || []) fn({ type: 'hashchange' });
    await tick(5);
    assert.ok(!x.VS.board);
    assert.ok(tiles().length === 3);
  } finally { x.dom.restore(); }
});

test('the board: choosing a column switches to that version (0 calls) and folds the board; Back returns to the version before', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08')]);
    await until(() => landed(x), 'landed');
    const calls = x.searches.length;
    document.getElementById('vsBoard').click();
    document.querySelector('#sec-versions .vhead[data-vtile="v1"]').click();
    await tick(5);
    assert.ok(!x.VS.board);
    assert.equal(x.S.runId, x.VS.list[1].run);
    assert.equal(x.searches.length, calls);
    assert.doesNotMatch(location.hash, /compare/);
  } finally { x.dom.restore(); }
});

test('AC-V9 · "drop the week after" removes it, undo restores it; the last version can\'t be dropped', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-11', '2027-10-18')]);
    await until(() => landed(x), 'landed');
    const r = x.hooks.versions({ type: 'versions', do: 'remove', version: 'v1' });
    assert.equal(x.VS.list.length, 1);
    assert.equal(strip().hidden, true, 'one version: no strip');
    r.undo();
    assert.deepEqual(x.VS.list.map((v) => v.id), ['v0', 'v1']);
    assert.equal(tiles().length, 2);
    x.hooks.versions({ type: 'versions', do: 'remove', version: 'v1' });
    const none = x.hooks.versions({ type: 'versions', do: 'remove', version: 'v0' });
    assert.equal(none, null, 'the last one stays');
    assert.equal(x.VS.list.length, 1);
  } finally { x.dom.restore(); }
});

test('AC-V10 · Your trips: one row per trip with its count of versions, opening the chosen version; the chat thread is the trip\'s', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08'), datesOp('2027-10-11', '2027-10-18')]);
    await until(() => landed(x), 'landed');
    tile('v1').click();
    await tick(5);
    const rows = readTrips(sessionStorage);
    const mine = rows.filter((t) => t.run_id === RUN || (t.versions && t.versions.open === x.S.runId));
    assert.equal(mine.length, 1, 'one row for the trip');
    assert.equal(mine[0].run_id, RUN);
    assert.equal(mine[0].versions.n, 3);
    assert.equal(mine[0].versions.open, x.S.runId);
    assert.match(tripMeta(mine[0], NOW), /^3 versions · Oct 1 – 8 chosen · \$[\d,]+/);
    assert.ok(!rows.some((t) => t.run_id === x.S.runId), 'no row of the version\'s own');
    // One conversation per trip: the version on screen talks in the trip's thread.
    assert.equal(x.hooks.ctx().thread, RUN);
    assert.equal(x.hooks.ctx().runId, x.S.runId);
  } finally { x.dom.restore(); }
});

test('AC-V10/V11 · reopening: the owner sees the strip from the record; a shared link (no record for that viewer) shows the version\'s plan only', async () => {
  const x = start();
  let rec = null;
  let vRun = null;
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08')]);
    await until(() => landed(x), 'landed');
    await tick(450);
    rec = sessionStorage.getItem(`itinera-versions-${RUN}`);
    vRun = x.VS.list[1].run;
  } finally { x.dom.restore(); }
  assert.ok(rec && vRun);
  // The owner (the record is theirs): opening the version's link draws the strip.
  {
    const dom = installFakeDom(PAGE);
    askReset();
    localStorage.setItem('itinera.theme', 'classic');
    const b = localBackend(DATA);
    sessionStorage.setItem(`itinera-versions-${RUN}`, rec);
    const { brief, result } = runSample(LISBON_TEXT, { start: '2027-10-01', end: '2027-10-08' });
    sessionStorage.setItem(`itinera-run-${vRun}`, JSON.stringify({ id: vRun, status: 'done', checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], text: LISBON_TEXT, brief, json: JSON.stringify({ ...result, staysFor: undefined, stays_by_window: Object.fromEntries(result.flights.map((f) => [f.stay_window.key, result.staysFor(f)])) }), version_of: RUN }));
    try {
      onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${vRun}`);
      // Read with the trip (no shift later): the strip is there the moment the steps are.
      await until(() => document.querySelector('#mixWrap'), 'the trip');
      assert.equal(tiles().length, 2, 'the strip is drawn with the trip');
      assert.equal(document.querySelector('#sec-versions .vtile.on').dataset.vtile, 'v1');
    } finally { dom.restore(); }
  }
  // Someone the link was shared with: their versions record is empty, so the plan only (no strip, no board).
  {
    const dom = installFakeDom(PAGE);
    askReset();
    localStorage.setItem('itinera.theme', 'classic');
    const b = localBackend(DATA);
    const { brief, result } = runSample(LISBON_TEXT, { start: '2027-10-01', end: '2027-10-08' });
    sessionStorage.setItem(`itinera-run-${vRun}`, JSON.stringify({ id: vRun, status: 'done', checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], text: LISBON_TEXT, brief, json: JSON.stringify({ ...result, staysFor: undefined, stays_by_window: Object.fromEntries(result.flights.map((f) => [f.stay_window.key, result.staysFor(f)])) }), version_of: RUN }));
    try {
      onePageTestStart({ data: DATA, backend: b, onePage: true }, `#/trip/${vRun}/compare`);
      await until(() => document.querySelector('#mixWrap'), 'the plan');
      await tick(20);
      assert.equal(tiles().length, 0);
      assert.equal(strip().hidden, true);
      assert.doesNotMatch(location.hash, /compare/, 'no board without versions');
    } finally { dom.restore(); }
  }
});

test('reduced motion: the board opens with no FLIP; with motion, the tiles glide into the column heads', async () => {
  for (const reduce of [true, false]) {
    const x = start({ motion: !reduce });
    try {
      await add(x, [datesOp('2027-10-01', '2027-10-08')]);
      await until(() => landed(x), 'landed');
      const before = x.VS.flips || 0;
      document.getElementById('vsBoard').click();
      assert.equal((x.VS.flips || 0) - before, reduce ? 0 : 1, reduce ? 'no FLIP with reduced motion' : 'the FLIP runs');
    } finally { x.dom.restore(); }
  }
});

test('the chat sees the versions (code\'s figures), and the board\'s row order is the AI\'s (known rows only)', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08')]);
    await until(() => landed(x), 'landed');
    const v = x.hooks.ctx().view.versions;
    assert.equal(v.board, false);
    assert.deepEqual(v.list.map((y) => [y.id, y.on_screen, y.state]), [['v0', true, 'landed'], ['v1', false, 'landed']]);
    assert.equal(typeof v.list[1].total, 'number');
    assert.equal(v.list[1].delta_vs_on_screen, v.list[1].total - v.list[0].total);
    x.hooks.versions({ type: 'versions', do: 'board', what: 'Side by side', rows: ['hotel', 'nope', 'total'] });
    const names = [...document.querySelectorAll('#sec-versions .vrl')].map((r) => r.id);
    assert.equal(names[0], 'vr-total', 'a row the same in all columns folds; the total never does');
    assert.ok(!names.includes('vr-nope'));
  } finally { x.dom.restore(); }
});

// ---- The pure parts (src/ui/versions.js) ------------------------------------------------------

test('versionLabel: code says what each version is, against the first search', () => {
  const b = runSample(LISBON_TEXT, LISBON_DATES).brief;
  const at = (s, e, dest) => ({ ...b, dates: { ...b.dates, start: s, end: e, nights: Math.round((Date.parse(e) - Date.parse(s)) / 864e5) }, ...(dest ? { destination: { ...b.destination, value: dest } } : {}) });
  assert.deepEqual(versionLabel(b, at('2027-10-01', '2027-10-08'), places), { label: 'Oct 1 – 8', sub: '3 days earlier' });
  assert.deepEqual(versionLabel(b, at('2027-10-11', '2027-10-18'), places), { label: 'Oct 11 – 18', sub: 'The week after' });
  assert.deepEqual(versionLabel(b, at('2027-09-27', '2027-10-04'), places), { label: 'Sep 27 – Oct 4', sub: 'The week before' });
  assert.deepEqual(versionLabel(b, at('2027-10-04', '2027-10-13'), places), { label: 'Oct 4 – 13', sub: 'Back 2 days later' });
  assert.deepEqual(versionLabel(b, at('2027-10-02', '2027-10-11'), places), { label: 'Oct 2 – 11', sub: 'Leave 2 days earlier' });
  assert.deepEqual(versionLabel(b, at('2027-10-02', '2027-10-12'), places), { label: 'Oct 2 – 12', sub: '10 nights' });
  assert.deepEqual(versionLabel(b, at('2027-10-04', '2027-10-11', 'porto'), places), { label: 'Porto', sub: 'Same dates' });
});

test('AC-V8 · carry-over: the same hotel and the same flight numbers are kept; otherwise that version\'s Recommended, with its basis named', () => {
  const a = runSample(LISBON_TEXT, LISBON_DATES);
  const b = runSample(LISBON_TEXT, { start: '2027-10-01', end: '2027-10-08' });
  const p0 = a.result.plans[1]; // Fastest: Air Canada + Casa Graça
  const picks = { flights: [p0.flight], stays: [p0.stay] };
  const kept = versionPlan(b.result, b.brief, picks);
  assert.deepEqual([kept.kept.flight, kept.kept.hotel, kept.basis], [true, true, 'Same picks, new dates']);
  assert.equal(kept.flights[0].id, p0.flight.id);
  assert.equal(kept.flights[0].directions[0].dep.slice(0, 10), '2027-10-01', 'the same flight numbers on the new dates');
  assert.equal(keptLine(kept), `Kept your hotel and flights: ${p0.stay.name}, the same ${p0.flight.airline} flights`);
  // A flight the version doesn't have: its Recommended flight; the hotel is still kept when the version has it.
  const odd = { ...p0.flight, directions: p0.flight.directions.map((d) => ({ ...d, segments: d.segments.map((s) => ({ ...s, flight_no: `ZZ ${s.flight_no}` })) })) };
  const hotelOnly = versionPlan(b.result, b.brief, { flights: [odd], stays: [p0.stay] });
  assert.deepEqual([hotelOnly.kept.flight, hotelOnly.kept.hotel, hotelOnly.basis], [false, true, 'Your hotel · new flights']);
  assert.equal(hotelOnly.flights[0].id, b.result.plans[0].flight.id);
  const none = versionPlan(b.result, b.brief, { flights: [odd], stays: [{ ...p0.stay, id: 'nope', hotel_id: 'nope' }] });
  assert.deepEqual([none.kept.flight, none.kept.hotel, none.basis], [false, false, 'Recommended']);
  assert.equal(none.total, b.result.plans[0].total);
});

test('AC-V5 · board figures are each version\'s own; the change is against the version on screen; best marks are code\'s ranking', () => {
  const a = runSample(LISBON_TEXT, LISBON_DATES);
  const b = runSample(LISBON_TEXT, { start: '2027-10-01', end: '2027-10-08' });
  const c = runSample(LISBON_TEXT, { start: '2027-10-11', end: '2027-10-18' });
  // Make the versions differ: b's hotels are $300 cheaper (in its plans and its pool alike).
  const cheaper = JSON.parse(JSON.stringify({ ...b.result, staysFor: undefined, stays_by_window: Object.fromEntries(b.result.flights.map((f) => [f.stay_window.key, b.result.staysFor(f)])) }));
  for (const p of cheaper.plans) { p.stay.total -= 300; p.total -= 300; }
  for (const list of Object.values(cheaper.stays_by_window)) for (const st of list) st.total -= 300;
  const picks = { flights: [a.result.plans[0].flight], stays: [a.result.plans[0].stay] };
  const pa = versionPlan(a.result, a.brief, picks);
  const pb = versionPlan(cheaper, b.brief, picks);
  const pc = versionPlan(c.result, c.brief, picks);
  const m = boardModel([
    { id: 'v0', label: 'Oct 4 – 11', sub: 'First search', on: true, state: 'landed', plan: pa, brief: a.brief, checkedAt: new Date(NOW).toISOString() },
    { id: 'v1', label: 'Oct 1 – 8', sub: '3 days earlier', on: false, state: 'landed', plan: pb, brief: b.brief, checkedAt: new Date(NOW).toISOString() },
    { id: 'v2', label: 'Oct 11 – 18', sub: 'The week after', on: false, state: 'landed', plan: pc, brief: c.brief, checkedAt: new Date(NOW).toISOString() },
  ], { places, now: NOW });
  const total = m.rows.find((r) => r.key === 'total');
  assert.deepEqual(total.cells.map((x) => x.main), [pa.total, pb.total, pc.total].map((n) => `$${Math.round(n).toLocaleString('en-US')}`));
  assert.deepEqual(total.cells.map((x) => x.d), ['', '−$300', '']);
  assert.deepEqual(total.cells.map((x) => x.best || []), [[], ['Lowest'], []]);
  assert.deepEqual(m.cols.map((x) => x.sub), ['On screen', '3 days earlier', 'The week after']);
  assert.deepEqual(m.cols.map((x) => x.basis), ['Your picks', 'Same picks, new dates', 'Same picks, new dates']);
  // The same flights in every column: that row folds into "Same in all"; the dates differ, so they stay.
  assert.ok(m.rows.some((r) => r.key === 'dates'));
  assert.ok(!m.rows.some((r) => r.key === 'flight_out'));
  assert.ok(m.same.some((s) => /^Flights out: United · 1 stop/.test(s)));
  // The digest the chat sees: the same figures, the change against the one on screen.
  const d = versionsDigest([{ id: 'v0', label: 'Oct 4 – 11', state: 'landed', plan: pa, brief: a.brief }, { id: 'v1', label: 'Oct 1 – 8', state: 'landed', plan: pb, brief: b.brief }], 'v0', { places });
  assert.equal(d[1].delta_vs_on_screen, -300);
  assert.equal(d[1].total, Math.round(pb.total));
});

test('AC-V1/V2 through the chat: the proposal shows its code-made line; the typed yes adds the tile and searches once; "side by side" opens the board; "go with the earlier dates" switches with 0 calls', async () => {
  const PID = '99999999-8888-4777-8666-555555555555';
  const replies = [
    { parts: [{ text: 'One new search, next to this plan: Fri Oct 1 – Fri Oct 8. Search it?', source: 'trip' }], actions: [], proposal: { id: PID, chips: ['Oct 1 – 8, 3 days earlier'], note: '1 new search · 98 left today' } },
    { parts: [{ text: 'Searching it now, beside this plan.', source: 'trip' }], actions: [{ type: 'versions', do: 'add', what: 'Oct 1 – 8, 3 days earlier', add: [datesOp('2027-10-01', '2027-10-08')], proposal_id: PID }], proposal: null },
    { parts: [{ text: 'Here they are side by side.', source: 'trip' }], actions: [{ type: 'versions', do: 'board', what: 'Side by side' }], proposal: null },
    { parts: [{ text: 'You are on Oct 1 – 8 now.', source: 'trip' }], actions: [{ type: 'versions', do: 'choose', version: 'v1', what: 'Version: Oct 1 – 8' }], proposal: null },
  ];
  const asks = [];
  const x = start({ ask: async (body) => { asks.push(body); const r = replies[Math.min(asks.length - 1, replies.length - 1)]; return { ok: true, body: { cites: [], tools: [], ...r } }; } });
  const send = async (text) => { const box = document.getElementById('askIn'); box.value = text; const e = new Event('keydown', { bubbles: true }); e.key = 'Enter'; e.target = box; box.dispatchEvent(e); await tick(10); };
  try {
    await send('what if we leave 3 days earlier and come back 3 days earlier?');
    assert.ok(document.getElementById('askLog').textContent.includes('1 new search · 98 left today'), 'the code-made line under the proposal');
    assert.equal(x.searches.length, 0, 'nothing searched before the yes');
    await send('yes');
    assert.equal(asks[1].last_proposal_id, PID, 'only the previous reply\'s proposal can run');
    assert.equal(tiles().length, 2);
    await until(() => landed(x), 'the version lands');
    assert.equal(x.searches.length, 1);
    assert.ok(/Oct 1 – 8 \(3 days earlier\): \$[\d,]+ for two/.test(document.getElementById('askLog').textContent), 'one quiet line when it lands');
    await send('side by side');
    assert.ok(x.VS.board);
    // The chat's request carries the versions (code's figures).
    assert.equal(asks[2].view.versions.list.length, 2);
    await send('go with the earlier dates');
    await tick(10);
    assert.equal(x.S.runId, x.VS.list[1].run);
    assert.ok(!x.VS.board);
    assert.equal(x.searches.length, 1, 'switching: 0 calls');
  } finally { x.dom.restore(); }
});

test('AC-V2 · the tiles are drawn at the typed answer to a versions proposal (input: nothing shifts when the reply lands); a yes makes them searches, a no takes them away', async () => {
  for (const yes of [true, false]) {
    const PID = '99999999-8888-4777-8666-555555555555';
    let release = null;
    const asks = [];
    const x = start({ ask: (body) => {
      asks.push(body);
      if (asks.length === 1) return Promise.resolve({ ok: true, body: { cites: [], tools: [], parts: [{ text: 'Two new searches beside this plan. Search both?', source: 'trip' }], actions: [], proposal: { id: PID, chips: ['Oct 1 – 8, 3 days earlier', 'Oct 11 – 18, the week after'], note: '2 new searches · 97 left today' } } });
      return new Promise((r) => { release = () => r({ ok: true, body: { cites: [], tools: [], parts: [{ text: yes ? 'Searching both now.' : 'Fine, nothing searched.', source: 'trip' }], actions: yes ? [{ type: 'versions', do: 'add', what: '2 versions', add: [datesOp('2027-10-01', '2027-10-08'), datesOp('2027-10-11', '2027-10-18')], proposal_id: PID }] : [], proposal: null } }); });
    } });
    const send = (text) => { const box = document.getElementById('askIn'); box.value = text; const e = new Event('keydown', { bubbles: true }); e.key = 'Enter'; e.target = box; box.dispatchEvent(e); };
    try {
      send('compare the earlier dates and the week after');
      await tick(10);
      assert.equal(tiles().length, 0, 'a proposal alone draws nothing');
      send(yes ? 'yes' : 'no thanks');
      // At the typed answer, before the reply: the tiles are there (their labels from the proposal), nothing searched.
      assert.deepEqual(tiles().map((t) => t.querySelector('.vlab').textContent), ['Oct 4 – 11', 'Oct 1 – 8', 'Oct 11 – 18']);
      assert.deepEqual(tiles().slice(1).map((t) => t.querySelector('.vsub').textContent), ['3 days earlier', 'The week after']);
      assert.equal(x.searches.length, 0);
      assert.equal(document.querySelectorAll('#sec-versions [data-vclose]').length, 0, 'COMPARE-2: a tile reserved at the answer has no × (it becomes a search a moment later), and the one real version is the last');
      assert.deepEqual(asks[1].view.versions || null, null, 'the chat never sees the tiles drawn for the answer');
      release();
      await tick(20);
      if (yes) {
        assert.equal(tiles().length, 3, 'the same tiles, now searching');
        await until(() => landed(x), 'both land');
        assert.equal(x.searches.length, 2);
        assert.deepEqual(x.VS.list.map((v) => v.id), ['v0', 'v1', 'v2']);
        assert.equal(document.querySelectorAll('#sec-versions [data-vclose]').length, 3, 'COMPARE-2: every version added by the yes has its ×');
      } else {
        assert.equal(tiles().length, 0, 'not a yes: the tiles go');
        assert.equal(strip().hidden, true);
        assert.equal(x.searches.length, 0);
      }
    } finally { x.dom.restore(); }
  }
});

test('SMALL-1 · a × on each tile and board column closes that version (free, undoable, its own button); the last version has none', async () => {
  const x = start();
  try {
    await add(x, [datesOp('2027-10-01', '2027-10-08'), placeOp('porto')]);
    await until(() => landed(x), 'landed');
    const calls = x.searches.length;
    const xs = () => [...document.querySelectorAll('#sec-versions [data-vclose]')];
    // The strip: one × per tile, a plain button (Tab reaches it), named for its version.
    assert.equal(xs().length, 3);
    for (const b of xs()) {
      assert.equal(b.localName, 'button');
      assert.notEqual(b.getAttribute('tabindex'), '-1');
      assert.match(b.getAttribute('aria-label'), /^Close this version: /);
      assert.ok(!b.hasAttribute('data-vtile'), 'not a radio: the arrows still move between tiles only');
    }
    assert.match(document.querySelector('#sec-versions [data-vclose="v1"]').getAttribute('aria-label'), /Oct 1 – 8/);
    document.querySelector('#sec-versions [data-vclose="v1"]').click();
    assert.deepEqual(x.VS.list.map((v) => v.id), ['v0', 'v2']);
    assert.equal(tiles().length, 2);
    const undo = document.getElementById('vsUndo');
    assert.ok(undo, 'Undo next to "Closed …"');
    assert.match(document.querySelector('#sec-versions .vclosed').textContent, /^Closed Oct 1 – 8/);
    assert.equal(document.activeElement, undo, 'focus lands on Undo');
    undo.click();
    assert.deepEqual(x.VS.list.map((v) => v.id), ['v0', 'v1', 'v2'], 'back in its place');
    assert.equal(document.getElementById('vsUndo'), null);
    assert.equal(document.activeElement, tile('v1'));
    // The board: a × on each column; closing down to one folds the board, and the last has no ×.
    document.getElementById('vsBoard').click();
    assert.equal(document.querySelectorAll('#sec-versions .vhw [data-vclose]').length, 3);
    document.querySelector('#sec-versions .vhw [data-vclose="v2"]').click();
    assert.ok(x.VS.board, 'two left: the board stays');
    assert.equal(document.querySelectorAll('#sec-versions .vhead').length, 2);
    document.querySelector('#sec-versions .vhw [data-vclose="v1"]').click();
    assert.ok(!x.VS.board, 'one left: the board folds');
    assert.doesNotMatch(location.hash, /compare/);
    assert.equal(tiles().length, 0);
    assert.equal(xs().length, 0, 'the last version can\'t be closed');
    assert.equal(strip().hidden, false, 'the Undo line stays');
    document.getElementById('vsUndo').click();
    assert.deepEqual(x.VS.list.map((v) => v.id), ['v0', 'v1']);
    assert.equal(tiles().length, 2);
    // The version on screen can be closed too: the page moves to another one (0 calls).
    document.querySelector('#sec-versions [data-vclose="v0"]').click();
    await until(() => x.S.runId === x.VS.list.find((v) => v.id === 'v1').run, 'the page on v1');
    assert.equal(x.searches.length, calls, 'closing is free');
  } finally { x.dom.restore(); }
});
