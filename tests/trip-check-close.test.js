// PL follow-up to AI-6 (c): in the trip check, what the traveler said in words closes its question. Live, on a
// Lisbon + Porto trip the chat answered "we'll fly between Lisbon and Porto … the search is starting now", but nothing
// recorded it (the chat had no way to), so the same question came back and the search never started.
//   - the chat's brief change now carries how they get between the cities (and "no budget"): the question closes;
//   - a go-ahead to search while a question is still open reads their words with the trip once (as an answer the chat
//     couldn't set), so what they said is taken and nothing is asked twice.
// The page is drawn in tests/fake-dom.js on sample data; the reading is stubbed (the AI reading reads "fly between").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { setBriefField } from '../src/intake/parse.js';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers } from './helpers.js';

const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const TRIP = 'From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.';
const PLAN = { parts: [{ text: 'Let me read your trip.', source: 'our_data' }], cites: [], actions: [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], proposal: null, tools: ['plan_trip'], heard: 'trip' };

function start(reply) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  const b = localBackend(DATA, { multiCity: true });
  const reads = [];
  const searches = [];
  const read = b.read.bind(b);
  // The AI reading reads how they travel between the cities from their words; the keyword parser doesn't.
  // It also reads the nights per city ("4 nights in Lisbon then 3"), so the one question left is how they get between.
  b.read = async (text, today) => {
    reads.push(text);
    const r = await read(text, today);
    if (r.brief.cities) r.brief = setBriefField(r.brief, 'city_nights', [4, 3], places);
    if (/fly between/i.test(text) && r.brief.cities) r.brief = setBriefField(r.brief, 'between', 'flight', places);
    return r;
  };
  b.search = (brief) => { searches.push(brief); return new Promise(() => {}); };
  const asks = [];
  b.ask = async (body) => {
    if (body.screen === 'home' && !body.brief && !body.run_id) return { ok: true, body: PLAN };
    asks.push(body);
    return { ok: true, body: { parts: [{ text: reply.text, source: 'trip' }], cites: [], actions: reply.actions, proposal: null, tools: [], heard: 'change' } };
  };
  onePageTestStart({ data: DATA, backend: b, onePage: true }, '#/', {});
  return { dom, reads, searches, asks };
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => t.textContent.replace(/\s+/g, ' ').trim());
const asked = (re) => turns().filter((t) => re.test(t)).length;
const BETWEEN = /How (will|do) you (get|want to get) from Lisbon to Porto/i;

test('(c) the chat records "fly between the cities": the question closes and the search starts (no question twice)', async () => {
  const x = start({ text: 'Got it: you fly between Lisbon and Porto. The search is starting now.', actions: [{ type: 'brief', what: 'Between the cities: not said → by plane', ops: [{ field: 'between', value: 'flight' }] }, { type: 'plan', what: 'Finding the plans', agreed: '', ready: true }] });
  try {
    send(TRIP);
    await until(() => asked(BETWEEN) === 1, 'the between question');
    send('Fly between the cities, and you pick anything else. Please search now.');
    await until(() => x.searches.length === 1, 'the search');
    assert.equal(x.searches[0].between[0].mode, 'flight');
    assert.equal(asked(BETWEEN), 1, 'asked once');
  } finally { x.dom.restore(); }
});

test('(c) a go-ahead while a question is still open (the chat couldn\'t set it): their words are read with the trip once, then the search', async () => {
  const x = start({ text: 'Got it: we\'ll fly between Lisbon and Porto. The search is starting now.', actions: [{ type: 'plan', what: 'Finding the plans', agreed: '', ready: true }] });
  try {
    send(TRIP);
    await until(() => asked(BETWEEN) === 1, 'the between question');
    const before = x.reads.length;
    send('Fly between the cities, and you pick anything else. Please search now.');
    await until(() => x.searches.length === 1, 'the search');
    assert.equal(x.reads.length, before + 1, 'one more reading, with their words');
    assert.match(x.reads[x.reads.length - 1], /Fly between the cities/);
    assert.equal(asked(BETWEEN), 1, 'never asked twice');
  } finally { x.dom.restore(); }
});
