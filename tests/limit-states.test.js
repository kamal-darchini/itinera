// Roadmap #6 (#127): every limit and failure a traveler can hit has one designed state (docs/design/limit-states.md):
// what happened, what still works, when it resets (in the traveler's clock), and one action that can work now.
// Pure checks of src/curation/limits.js and searchFailure, the chat's states, and the one page drawing a refused
// search (tests/fake-dom.js, a stub backend: no network, $0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMIT_COPY, limitState, limitStateHtml, limitSay, resetWhen, localResets, blockedKind } from '../src/curation/limits.js';
import { searchFailure, travelerMessage } from '../src/curation/present.js';
import { askStateHtml, askReset } from '../src/ui/chat.js';
import { onePageTestStart, askHooks, vsBlockedText } from '../src/ui/app.js';
import { localBackend } from '../src/ui/backend-local.js';
import { signInUrl } from '../src/ui/backend-remote.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, runSample, LISBON_TEXT, LISBON_DATES } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LA = 'America/Los_Angeles';
const AT = Date.parse('2026-12-11T18:00:00Z'); // 10 am in Seattle
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
const unesc = (s) => s.replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('the reset is said in the traveler\'s clock: today or tomorrow, with the time', () => {
  assert.equal(resetWhen(AT, LA), 'today at 4:00 PM');
  assert.equal(resetWhen(Date.parse('2026-12-11T10:00:00Z'), 'Asia/Tokyo'), 'tomorrow at 9:00 AM');
  assert.equal(resetWhen(Date.parse('2026-12-11T18:00:00Z'), 'Asia/Tokyo'), 'today at 9:00 AM');
  assert.equal(resetWhen(Date.parse('2026-07-01T18:00:00Z'), LA), 'today at 5:00 PM', 'summer time');
  assert.equal(localResets("You've used your 3 searches for today. They reset at midnight UTC (4 pm Pacific, 5 pm in summer); your trip stays here until then.", AT, LA),
    "You've used your 3 searches for today. They reset today at 4:00 PM; your trip stays here until then.");
  assert.equal(localResets('Your messages reset at 4 pm Pacific (5 pm in summer).', AT, LA), 'Your messages reset today at 4:00 PM.');
  assert.equal(localResets('No reset here.', AT, LA), 'No reset here.');
});

test('every state has a plain title, what still works, at most one action, and no code or dead Try again', () => {
  for (const kind of Object.keys(LIMIT_COPY)) {
    const st = limitState(kind, { now: AT, timeZone: LA });
    assert.ok(st.title && st.still, kind);
    for (const line of [st.title, st.still, st.resets]) if (line) assert.equal(travelerMessage(line), line, `${kind}: no codes in "${line}"`);
    const html = limitStateHtml(st, { href: { trips: '#/trips', sample: '#/trip/x', signin: '/login' } });
    assert.match(html, new RegExp(`data-limit="${kind.replace(/_now$/, '')}"|data-limit="${kind}"`), kind);
    assert.ok((html.match(/<(button|a) /g) || []).length <= 1, `${kind}: one action at most`);
    // A limit that resets on a clock never offers Try again (it would be refused again).
    if (st.resets) assert.doesNotMatch(html, /Try again|Search again/, kind);
    assert.ok(unesc(html).includes(st.title), kind);
  }
});

test('each limit says its designed words and its one action', () => {
  const o = { now: AT, timeZone: LA };
  const href = { trips: '#/trips', sample: '#/trip/s1', signin: '/login?ended=1' };
  const draw = (k) => unesc(limitStateHtml(limitState(k, o), { href }));
  assert.match(draw('search_mine'), /You've used today's searches\.[\s\S]*Your trips still open[\s\S]*Searches reset today at 4:00 PM\.[\s\S]*<a class="btn sm" href="#\/trips" data-lsact="trips">Open Your trips →<\/a>/);
  assert.match(draw('search_guest'), /This guest login has used today's searches\.[\s\S]*The sample trip[\s\S]*href="#\/trip\/s1"[^>]*>Open the sample trip →/);
  assert.match(draw('search_all'), /Itinera has reached today's search limit\.[\s\S]*Searches reset today at 4:00 PM\./);
  assert.match(draw('paused'), /Searches are paused for now\.[\s\S]*Open Your trips/);
  assert.doesNotMatch(draw('paused'), /reset/, 'no clock for the kill switch');
  assert.match(draw('timeout'), /took too long[\s\S]*data-lsact="retry" data-paid="the search">Search again →/);
  assert.match(draw('offline'), /We couldn't reach Itinera\.[\s\S]*kept on this device[\s\S]*data-lsact="retry">Try again →/);
  assert.doesNotMatch(draw('offline'), /data-paid/, 'reaching the server again is not a paid step by itself');
  assert.match(draw('signin'), /Your sign-in has ended\.[\s\S]*come back to this page[\s\S]*href="\/login\?ended=1"[^>]*>Sign in →/);
  assert.match(draw('versions_all'), /today's limit for versions\.[\s\S]*side by side[\s\S]*Versions reset today at 4:00 PM\./);
  assert.match(draw('ask_mine'), /You've used today's chat messages\.[\s\S]*pick flights and hotels[\s\S]*Messages reset today at 4:00 PM\./);
  // A link action with nowhere to go is left out, never drawn dead.
  assert.doesNotMatch(limitStateHtml(limitState('search_mine', o)), /<a /);
  // The browser says it's offline: the title says so.
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  try { assert.equal(limitState('offline').title, "You're offline."); assert.equal(limitState('ask_offline').title, "You're offline."); } finally { if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator; }
  assert.equal(limitSay(limitState('search_all', o)), "Itinera has reached today's search limit. Your trip stays as it is. Your trips still open, and the chat can still change the trip. Searches reset today at 4:00 PM.");
});

test('a refused or failed search maps to its designed state', () => {
  const now = AT;
  const k = (o) => searchFailure({ now, ...o }).state.kind;
  assert.equal(k({ blocked: true, reason: 'user_cap', cap: 'searches', message: "You've used your 3 searches for today." }), 'search_mine');
  assert.equal(k({ blocked: true, reason: 'guest_cap', cap: 'searches', message: 'x' }), 'search_guest');
  assert.equal(k({ blocked: true, reason: 'user_cap', cap: 'versions', message: 'x' }), 'versions_mine');
  assert.equal(k({ blocked: true, reason: 'daily_search_cap', message: '' }), 'search_all');
  assert.equal(k({ blocked: true, reason: 'provider_cap', message: '' }), 'search_all');
  assert.equal(k({ blocked: true, reason: 'kill_switch', message: 'Searches are paused.' }), 'paused');
  assert.equal(blockedKind('version_day_cap'), 'versions_all');
  const slow = searchFailure({ message: 'The search took longer than 240 s', now });
  assert.equal(slow.state.title, 'This search ran past 4 minutes, so we stopped it.');
  assert.equal(slow.state.action.act, 'retry');
  const prov = searchFailure({ message: "Hotels in Lisbon didn't load from LiteAPI. Please try again in a minute.", now });
  assert.equal(prov.state.detail, "Hotels in Lisbon didn't load from LiteAPI.", 'the button is the Try again; the words don\'t repeat it');
  assert.equal(searchFailure({ message: 'http_502 {"error":"BAD_GATEWAY"}', now }).state.detail, 'The search stopped before it finished.', 'no raw codes');
  const lost = searchFailure({ message: 'Failed to fetch', now });
  assert.equal(lost.state.kind, 'offline');
  const brief = searchFailure({ message: "This trip can't be searched: bad dates.", now });
  assert.equal(brief.state.action.act, 'chat');
  assert.match(brief.state.detail, /start after today/);
  for (const f of [searchFailure({ blocked: true, reason: 'user_cap', cap: 'searches', message: '' }), searchFailure({ blocked: true, reason: 'kill_switch' })]) assert.notEqual(f.state.action.act, 'retry', f.state.kind);
});

test('a version refused by a daily cap says the shared state; the trip\'s own limits keep their words', () => {
  assert.match(vsBlockedText({ blocked: true, reason: 'version_day_cap', message: 'x' }, AT), /^Itinera has reached today's limit for versions\. The versions on screen stay side by side\. Versions reset (today|tomorrow) at \d/);
  assert.match(vsBlockedText({ blocked: true, reason: 'user_cap', cap: 'searches', message: 'x' }, AT), /^You've used today's searches\./);
  assert.equal(vsBlockedText({ blocked: true, reason: 'version_trip_cap', message: 'This trip has 4 versions already. Drop one to add another.' }, AT), 'This trip has 4 versions already. Drop one to add another.');
});

test('the chat\'s limits and failures are the same states: Try again only where it can work', () => {
  const html = (k) => unesc(askStateHtml(k, AT));
  assert.match(html('mylimit'), /data-limit="ask_mine"[\s\S]*You've used today's chat messages\./);
  assert.match(html('limit'), /data-limit="ask_all"/);
  assert.match(html('llm_cap'), /data-limit="ask_all"/);
  assert.match(html('paused'), /data-limit="ask_paused"[\s\S]*The assistant is off for now\./);
  for (const k of ['mylimit', 'limit', 'llm_cap', 'paused']) assert.doesNotMatch(html(k), /<button/, k);
  for (const k of ['error', 'offline']) assert.match(html(k), /data-askact="again">Try again<\/button>/, k);
});

test('sign-in ended: the page goes to sign in with ?ended=1 and the sign-in page says so', () => {
  assert.equal(signInUrl({ pathname: '/', search: '', hash: '' }, { ended: true }), '/login?ended=1');
  assert.equal(signInUrl({ pathname: '/', search: '', hash: '#/trips' }, { ended: true }), '/login?next=%2F%23%2Ftrips&ended=1');
  const page = fs.readFileSync(path.join(ROOT, 'app/login/page.tsx'), 'utf8');
  assert.match(page, /LIMIT_COPY\.signin/);
  assert.match(page, /sp\.ended/);
});

test('the shared layout is styled once, on the type and spacing scale', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8');
  const rules = css.split('\n').filter((l) => /^\.lstate/.test(l)).join('\n');
  assert.match(rules, /border-left:2px solid var\(--terra\)/);
  assert.doesNotMatch(rules, /\d+px\s*;?\s*(font|color)|#[0-9a-f]{3,6}/i, 'tokens only');
});

// ---- The one page: a refused search draws the designed state, with its action ---------------------

const PAGE = '<header class="site"><a class="mark" href="#/">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const DATA = { config, places, airports, offers };

function onePage(answer) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, {});
  const searches = [];
  b.search = (brief) => { searches.push(brief); return Promise.resolve().then(() => answer(searches.length)); };
  b.ask = async () => ({ ok: true, body: { parts: [{ text: 'Noted.', source: 'our_data' }], cites: [], actions: [], proposal: null, tools: [] } });
  const { brief } = runSample(LISBON_TEXT, LISBON_DATES);
  const { S } = onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', { brief });
  return { dom, S, searches };
}

test('one page · your own search cap: the state in the status section, Open Your trips, no Try again', async () => {
  const { dom, searches } = onePage(() => ({ blocked: true, reason: 'user_cap', cap: 'searches', message: "You've used your 3 searches for today." }));
  try {
    askHooks().searchWith([], 'Search', false);
    await until(() => document.querySelector('#sec-status .lstate'), 'the designed state');
    const box = document.querySelector('#sec-status .lstate');
    assert.equal(box.getAttribute('data-limit'), 'search_mine');
    assert.match(box.textContent, /You've used today's searches\./);
    assert.match(box.textContent, /Searches reset (today|tomorrow) at \d/);
    const a = box.querySelector('[data-lsact]');
    assert.equal(a.getAttribute('href'), '#/trips');
    assert.doesNotMatch(box.textContent, /Try again/);
    assert.equal(searches.length, 1);
  } finally { dom.restore(); }
});

test('one page · a search that ran too long: Search again runs the same trip once more (the traveler\'s tap)', async () => {
  const { dom, searches } = onePage((n) => (n === 1 ? Promise.reject(new Error('The search took longer than 240 s')) : { blocked: true, reason: 'kill_switch', message: 'Searches are paused.' }));
  try {
    askHooks().searchWith([], 'Search', false);
    await until(() => document.querySelector('#sec-status .lstate[data-limit="timeout"]'), 'the timeout state');
    const btn = document.querySelector('#sec-status [data-lsact="retry"]');
    assert.match(btn.textContent, /Search again/);
    btn.click();
    await until(() => document.querySelector('#sec-status .lstate[data-limit="paused"]'), 'the second answer drawn');
    assert.equal(searches.length, 2, 'one more search, from the tap');
    assert.match(document.querySelector('#sec-status .lstate').textContent, /Searches are paused for now\./);
  } finally { dom.restore(); }
});

// Roadmap 10: a source failing as the page loads (app/page.tsx sends data.status.down) is one calm line on Home.
test('one page · Home says once, before any search, that hotel prices are failing now; nothing when all is well', () => {
  for (const [status, want] of [[{ down: ['hotels'] }, "Hotel prices aren't coming through right now."], [undefined, null]]) {
    const dom = installFakeDom(PAGE);
    try {
      localStorage.setItem('itinera.theme', 'classic');
      onePageTestStart({ data: { ...DATA, ...(status ? { status } : {}) }, backend: localBackend(DATA, {}), onePage: true }, '#/');
      const line = document.querySelector('#opHero .lstate');
      if (!want) { assert.equal(line, null); continue; }
      assert.ok(line, 'the line is on Home');
      assert.equal(line.getAttribute('data-limit'), 'provider_down');
      assert.equal(line.getAttribute('role'), 'status');
      assert.ok(line.textContent.includes(want));
    } finally { dom.restore(); }
  }
});
