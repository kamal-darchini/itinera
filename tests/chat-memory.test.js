// North-star #7 (approved backlog 4): the chat remembered per trip. Reopening a trip (a reload, its link
// on another device, Your trips, "go back to my results") draws its own conversation again, from the
// store, as it was: no model call. The page is drawn in tests/fake-dom.js with the local backend
// (sample data); the store is the real server code (lib/chat-thread.ts on a memory store) behind a stub
// of the two calls, with the signed-in user the test sets. No network, no paid call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onePageTestStart } from '../src/ui/app.js';
import { askReset, askStoredTurns, askFromStore, askEarlier, askRequest, ASK_TIMING, ASK_KEEP, ASK_SEND, ASK_EARLIER_MAX } from '../src/ui/chat.js';
import { localBackend } from '../src/ui/backend-local.js';
import { runCuration } from '../src/curation/engine.js';
import { searchSample } from '../src/search/sample-adapter.js';
import { readChat, writeChat } from '../lib/chat-thread.ts';
import { MemoryStore } from '../lib/store/memory.ts';
import { installFakeDom } from './fake-dom.js';
import { config, places, airports, offers, NOW } from './helpers.js';

const DATA = { config, places, airports, offers };
const realSetTimeout = globalThis.setTimeout;
const tick = (ms = 0) => new Promise((r) => realSetTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return; await tick(5); }
  assert.fail(`timed out waiting for ${what}`);
}
if (!globalThis.CSS) globalThis.CSS = { escape: (s) => String(s).replace(/"/g, '\\"') };
Object.assign(ASK_TIMING, { saveMs: 5, retryMs: 5, pullMs: 300 }); // the same steps, quicker

const PAGE = '<header class="site"><a class="mark" href="#/" aria-label="Itinera, home">Itinera</a></header><main id="app"></main><footer class="foot opfoot"><nav class="footnav" aria-label="Site"><a href="#/trips">Your trips</a><form class="signout"><button type="submit">Sign out</button></form></nav></footer><div class="srlive" id="announce" aria-live="polite"></div>';
const TRIP = 'From Seattle, a week in Lisbon Oct 4 to Oct 11 2027 with my wife.';
const TRIP2 = 'From Seattle, a week in Lisbon Nov 1 to Nov 8 2027 with my wife.';
const RUN = '44444444-2222-4333-8444-555555555555';

/** The server's chat thread code on a memory store that knows every trip; `user` is who is signed in. */
function server() {
  const store = new MemoryStore();
  store.getRun = async (id) => ({ id, status: 'done', steps: [] });
  const srv = { store, user: 'kamal', loads: [], saves: [], fail: 0, hang: false };
  srv.loadChat = async (runId) => {
    srv.loads.push({ runId, user: srv.user });
    if (srv.hang) return new Promise(() => {});
    const r = await readChat(store, srv.user, runId);
    return r.status === 200 ? { ok: true, turns: r.body.turns, at: r.body.at } : { ok: false, status: r.status };
  };
  srv.saveChat = async (runId, thread) => {
    srv.saves.push({ runId, user: srv.user, n: thread.turns.length });
    if (srv.fail > 0) { srv.fail -= 1; return { ok: false, status: 503 }; }
    const r = await writeChat(store, srv.user, runId, JSON.parse(JSON.stringify(thread)));
    return { ok: r.status === 200, status: r.status };
  };
  srv.thread = async (runId, user = 'kamal') => (await readChat(store, user, runId)).body.turns;
  return srv;
}

/** The model, scripted: a trip on the first page is plan_trip; "start over" and "go back" move the page; anything else is answered. */
function backend(srv, o = {}) {
  const b = localBackend(DATA, {});
  const asks = [];
  const searches = [];
  const search = b.search.bind(b);
  b.search = o.search ? (...a) => { searches.push(a[0]); return o.search(...a); } : (...a) => { searches.push(a[0]); return search(...a); };
  const reply = (text, actions = [], heard = 'question') => ({ ok: true, body: { parts: [{ text, source: 'general' }], cites: [], actions, proposal: null, tools: [], heard } });
  b.ask = async (body) => {
    asks.push(body);
    if (body.screen === 'home' && !body.brief && !body.run_id && /^From Seattle/.test(body.message)) return reply('Let me read your trip.', [{ type: 'plan', what: 'Planning your trip', agreed: '', ready: true }], 'trip');
    if (/start over/.test(body.message)) return reply('A fresh start. Your Lisbon trip is kept.', [{ type: 'go', what: 'A fresh start', place: 'start', view: '' }], 'change');
    if (/go back/.test(body.message)) return reply('Back to your Lisbon trip.', [{ type: 'go', what: 'Back to your Lisbon trip', place: 'results', view: '' }], 'change');
    return reply(`About "${body.message}": the answer.`);
  };
  b.loadChat = (id) => srv.loadChat(id);
  b.saveChat = (id, t, opt) => srv.saveChat(id, t, opt);
  return { b, asks, searches };
}

function start(hash, be, o = {}) {
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 1280;
  localStorage.setItem('itinera.theme', 'classic');
  for (const [k, v] of Object.entries(o.session || {})) sessionStorage.setItem(k, v);
  const { S } = onePageTestStart({ data: DATA, backend: be.b, onePage: true }, hash, {});
  return { dom, S };
}
function send(text) {
  const box = document.getElementById('askIn');
  box.value = text;
  const e = new Event('keydown', { bubbles: true });
  e.key = 'Enter';
  e.target = box;
  box.dispatchEvent(e);
}
const state = () => (document.getElementById('op') || { dataset: {} }).dataset.state;
const turns = () => [...document.querySelectorAll('#askLog .askturn')].map((t) => [...t.querySelectorAll('p')].map((x) => x.textContent).join(' ').replace(/\s+/g, ' ').trim());
const fire = () => { for (const fn of window.listeners.hashchange || []) fn(); };
const go = (hash) => { location.hash = hash; fire(); };
const tab = () => Object.fromEntries([...Array(sessionStorage.length).keys()].map((i) => [sessionStorage.key(i), sessionStorage.getItem(sessionStorage.key(i))]));
const runOf = () => /#\/trip\/([0-9a-f-]{36})/.exec(location.hash)[1];

/** A trip searched in this tab, then questions about it, each answered; waits until the store has it all. */
async function tripWithChat(srv, be, text, questions) {
  send(text);
  await until(() => state() === 'results', 'the results');
  const run = runOf();
  for (const q of questions) {
    send(q);
    await until(() => turns().some((t) => t.includes(`About "${q}"`)), `the answer to ${q}`);
  }
  await until(async () => (await srv.thread(run)).length === turns().length, 'the thread kept with the trip');
  return run;
}

test('#7: a reload, the link on another device, and Your trips draw the trip\'s own thread from the store, as it was, with no model call', async () => {
  const srv = server();
  const be = backend(srv);
  let first = start('#/', be);
  let r1, r2, t1, t2, session;
  try {
    r1 = await tripWithChat(srv, be, TRIP, ['is the hotel walkable?', 'what time is the flight back?']);
    t1 = turns();
    assert.equal(t1.length, 7, 'the trip, the reply, the progress turn, two questions and their answers');
    assert.match(t1[2], /Found \d+ flights/, 'the search\'s finished lines are part of it');
    // A second trip in the same tab: start over, then another search and its own questions.
    send('start over');
    await until(() => state() === 'empty', 'the first page');
    t1 = [...t1, ...turns()]; // the start-over exchange happened on the first trip: it is part of its thread
    r2 = await tripWithChat(srv, be, TRIP2, ['any rain in November?']);
    t2 = turns();
    assert.notEqual(r1, r2);
    assert.ok((await srv.thread(r1)).some((t) => t.text === 'what time is the flight back?'), 'the first trip kept its thread');
    assert.ok(!(await srv.thread(r2)).some((t) => t.text === 'is the hotel walkable?'), 'the second trip has its own');
    session = tab();
  } finally { first.dom.restore(); }
  const asked = be.asks.length;

  // 1. A reload of the second trip in the same tab.
  first = start(`#/trip/${r2}`, be, { session });
  try {
    await until(() => state() === 'results', 'the trip reopened');
    assert.deepEqual(turns(), t2, 'the same thread, not the older start');
  } finally { first.dom.restore(); }

  // 2. Its link on another device (no tab copy): from the store; then Your trips → the first trip: its own thread.
  const other = start(`#/trip/${r2}`, be);
  try {
    await until(() => state() === 'results', 'the trip opened from its link');
    assert.deepEqual(turns(), t2, 'drawn from the store, as it was');
    assert.doesNotMatch(turns().join(' '), /Prices checked/, 'no opener line over a thread that came back');
    go('#/trips');
    go(`#/trip/${r1}`);
    await until(() => turns().some((t) => t === 'what time is the flight back?'), 'the first trip\'s thread');
    assert.deepEqual(turns(), t1, 'the first trip\'s own thread, not the one on the page before');
    assert.equal(be.asks.length, asked, 'no model call to draw any of it');
    assert.ok(srv.loads.some((l) => l.runId === r1) && srv.loads.some((l) => l.runId === r2), 'read from the store');

    // 3. The next message uses the context: the last 6 turns in full and a short line for the rest.
    send('remind me what we said');
    await until(() => be.asks.length === asked + 1, 'the message');
    const body = be.asks.at(-1);
    assert.equal(body.turns.length, ASK_SEND);
    assert.match(body.earlier, /^3 earlier messages\. They said: "From Seattle, a week in Lisbon Oct 4/);
    assert.equal(body.run_id, r1);
    await until(async () => (await srv.thread(r1)).length === t1.length + 2, 'the new exchange kept too');
  } finally { other.dom.restore(); }
});

test('#7: start over gives a fresh conversation while the trip keeps its thread; "go back to my results" brings it back', async () => {
  const srv = server();
  const be = backend(srv);
  const { dom } = start('#/', be);
  try {
    const run = await tripWithChat(srv, be, TRIP, ['is breakfast included?']);
    const before = turns();
    send('start over');
    await until(() => state() === 'empty', 'the first page');
    assert.equal(turns().length, 2, 'only this exchange');
    await until(async () => (await srv.thread(run)).some((t) => t.text === 'start over'), 'the trip\'s thread kept up to the start over');
    const kept = await srv.thread(run);
    assert.ok(kept.some((t) => t.text === 'is breakfast included?'));
    const saves = srv.saves.length;
    send('what is a good month for Japan?');
    await until(() => turns().some((t) => t.includes('good month for Japan?": the answer')), 'an answer on the first page');
    await tick(30);
    assert.ok(srv.saves.slice(saves).every((s) => s.runId === run) && (await srv.thread(run)).length === kept.length, 'the fresh conversation is not kept as the trip\'s');
    send('go back to my results');
    await until(() => state() === 'results', 'the trip again');
    for (const t of before) assert.ok(turns().includes(t), `back: ${t.slice(0, 40)}`);
  } finally { dom.restore(); }
});

test('#7: a shared link shows the plan only: the person it was shared with sees none of the owner\'s conversation', async () => {
  const srv = server();
  const be = backend(srv);
  const own = start('#/', be);
  let run;
  try { run = await tripWithChat(srv, be, TRIP, ['is the hotel quiet at night?']); } finally { own.dom.restore(); }
  srv.user = 'sara'; // signed in as someone else, on her own device
  const shared = start(`#/trip/${run}`, be);
  try {
    await until(() => state() === 'results', 'the plan');
    const seen = turns().join(' ');
    assert.doesNotMatch(seen, /quiet at night|From Seattle|Found \d+ flights/, 'none of the owner\'s words or replies');
    assert.match(turns()[0], /^Your Lisbon trip from .+ Ask anything, or say what to change\.$/, 'only the opener');
    send('is it close to the metro?');
    await until(() => turns().some((t) => t.includes('close to the metro?": the answer')), 'her answer');
    await until(async () => (await srv.thread(run, 'sara')).length === 2, 'hers, kept as hers (the opener is never kept)');
    assert.ok((await srv.thread(run, 'kamal')).some((t) => t.text === 'is the hotel quiet at night?'), 'the owner\'s thread untouched');
    assert.ok(!(await srv.thread(run, 'kamal')).some((t) => t.text === 'is it close to the metro?'));
  } finally { shared.dom.restore(); }
});

test('#7: a failed save is retried once, then the chat carries on quietly (logged); the next save keeps everything', async () => {
  const srv = server();
  const be = backend(srv);
  const { dom } = start('#/', be);
  const warn = console.warn;
  const logged = [];
  console.warn = (m) => { logged.push(String(m)); };
  try {
    const run = await tripWithChat(srv, be, TRIP, []);
    const n0 = srv.saves.length;
    srv.fail = 2;
    send('is parking easy?');
    await until(() => turns().some((t) => t.includes('parking easy?": the answer')), 'the answer');
    await until(() => logged.some((m) => /not kept with the trip/.test(m)), 'the console says so');
    assert.ok(srv.saves.length - n0 >= 2, 'tried, then once more');
    assert.ok(!document.querySelector('#askLog .askstate'), 'nothing in the chat about it');
    send('and taxis?');
    await until(() => turns().some((t) => t.includes('and taxis?": the answer')), 'the chat still answers');
    await until(async () => (await srv.thread(run)).length === turns().length, 'the next save keeps the whole thread');
    assert.ok((await srv.thread(run)).some((t) => t.text === 'is parking easy?'), 'nothing lost');
  } finally { console.warn = warn; dom.restore(); }
});

test('#7: a slow read never holds the trip back and never overwrites what the store has', async () => {
  const srv = server();
  const be = backend(srv);
  const own = start('#/', be);
  let run;
  try { run = await tripWithChat(srv, be, TRIP, ['how far is the beach?']); } finally { own.dom.restore(); }
  const kept = await srv.thread(run);
  srv.hang = true;
  const t0 = Date.now();
  const slow = start(`#/trip/${run}`, be);
  try {
    await until(() => state() === 'results', 'the trip, without its thread', 2000);
    assert.ok(Date.now() - t0 < 1500, 'it waited at most the read limit');
    assert.match(turns().at(-1), /^Your Lisbon trip from /);
    send('one more thing');
    await until(() => turns().some((t) => t.includes('one more thing": the answer')), 'the answer');
    await tick(40);
    assert.deepEqual(await srv.thread(run), kept, 'the store\'s thread is untouched');
  } finally { slow.dom.restore(); }
});

test('#7: a thread that came back while the window was narrow shows its end once the column docks (the live check found it)', async () => {
  const srv = server();
  const be = backend(srv);
  const own = start('#/', be);
  let run;
  try { run = await tripWithChat(srv, be, TRIP, ['is there a lift?']); } finally { own.dom.restore(); }
  const dom = installFakeDom(PAGE);
  askReset();
  window.innerWidth = globalThis.innerWidth = 800; // the phone layout: the log is folded under the composer
  localStorage.setItem('itinera.theme', 'classic');
  onePageTestStart({ data: DATA, backend: be.b, onePage: true }, `#/trip/${run}`, {});
  try {
    await until(() => state() === 'results' && turns().some((t) => t === 'is there a lift?'), 'the thread from the store');
    const log = document.getElementById('askLog');
    Object.defineProperty(log, 'scrollHeight', { value: 900, configurable: true });
    log.scrollTop = 0;
    window.innerWidth = globalThis.innerWidth = 1280;
    for (const fn of window.listeners.resize || []) fn();
    assert.ok(document.getElementById('askPanel').classList.contains('opdocked'));
    assert.equal(log.scrollTop, 900, 'scrolled to the end');
  } finally { dom.restore(); }
});

test('#7: Home while a search runs: when it finishes, the conversation that led to it is that trip\'s own', async () => {
  const srv = server();
  const pending = [];
  const be = backend(srv, { search: (brief, opts) => new Promise((resolve) => { pending.push({ brief, opts, resolve }); }) });
  const { dom } = start('#/', be);
  try {
    send(TRIP);
    await until(() => pending.length === 1, 'the search');
    document.getElementById('opHome').click();
    await until(() => state() === 'empty', 'the first page');
    const c = pending[0];
    const found = searchSample(c.brief, offers, airports, NOW);
    const result = runCuration({ brief: c.brief, flights: found.flights, stays: found.stays, searchStays: found.searchStays, config: c.opts.config || config, airports, now: NOW });
    c.resolve({ result, sample: true, now: NOW, runId: RUN });
    await until(async () => (await srv.thread(RUN)).length > 0, 'kept with the trip');
    const kept = await srv.thread(RUN);
    assert.equal(kept[0].text, TRIP, 'their words that led to it');
    assert.ok(!kept.some((t) => /keeps going/.test(JSON.stringify(t))), 'not the fresh conversation');
    assert.ok(JSON.parse(sessionStorage.getItem(`itinera.ask.${RUN}`)).length === kept.length, 'and in this tab');
  } finally { dom.restore(); }
});

test('#7: signing out forgets this tab\'s conversations (the next person starts clean)', async () => {
  const srv = server();
  const be = backend(srv);
  const { dom } = start('#/', be);
  try {
    await tripWithChat(srv, be, TRIP, []);
    assert.ok(Object.keys(tab()).some((k) => k.startsWith('itinera.ask.')));
    const f = document.querySelector('form.signout');
    const e = new Event('submit', { bubbles: true, cancelable: true });
    e.target = f;
    f.dispatchEvent(e);
    assert.deepEqual(Object.keys(tab()).filter((k) => k.startsWith('itinera.ask.')), []);
  } finally { dom.restore(); }
});

test('#7 (pure): what the store keeps is only what was shown; ids, components and openers stay out; a live progress turn keeps its finished lines', () => {
  const turns = [
    { role: 'traveler', text: '  plan Lisbon  ' },
    { role: 'itinera', parts: [{ text: 'Your Lisbon trip from Nov 20. Prices checked 2 h ago.', source: 'note' }], actions: [], proposal: null, opener: true },
    { role: 'itinera', parts: [{ text: 'Searching…', source: 'note', stage: 'head', live: true }, { text: 'Found 12 flights; 5 fit.', source: 'note', stage: 'flights' }, { text: 'Checking hotels…', source: 'note', stage: 'stays', live: true }], actions: [], proposal: null, prog: 'live' },
    { role: 'itinera', parts: [{ text: 'Search again with 5 nights?', source: 'trip' }], actions: [{ type: 'act', what: 'Opened the map', steps: [{ ref: 'hotel:x' }] }], proposal: { id: 'p-1', chips: ['5 nights'] }, confirm: { id: 'c-1', what: 'Remove it' }, widget: 'question' },
  ];
  const st = askStoredTurns(turns);
  assert.deepEqual(st, [
    { role: 'traveler', text: 'plan Lisbon' },
    { role: 'itinera', parts: [{ text: 'Found 12 flights; 5 fit.', source: 'note', stage: 'flights' }], prog: 'done' },
    { role: 'itinera', parts: [{ text: 'Search again with 5 nights?', source: 'trip' }], actions: [{ type: 'act', what: 'Opened the map' }], proposal: { chips: ['5 nights'] }, confirm: { what: 'Remove it' } },
  ]);
  const back = askFromStore(st);
  assert.equal(back[2].proposal.id, '', 'an old proposal can\'t be run by id any more');
  assert.deepEqual(askStoredTurns(back), st, 'the round trip is stable (no save on reopening)');
  // The cap: the last 100.
  const many = Array.from({ length: 130 }, (_, i) => ({ role: 'traveler', text: `m${i}` }));
  assert.equal(askStoredTurns(many).length, ASK_KEEP);
  assert.equal(askStoredTurns(many)[0].text, 'm30');
});

test('#7 (pure): the earlier thread as one short line: their first words stay, at most 900 characters; sent only past the last 6 turns', () => {
  const long = Array.from({ length: 40 }, (_, i) => (i % 2 ? { role: 'itinera', parts: [{ text: 'ok' }], actions: [{ what: `Did ${i}` }] } : { role: 'traveler', text: i === 0 ? 'From Seattle, a week in Lisbon in October' : `question number ${i} about the hotels and the flights we found` }));
  const e = askEarlier(long);
  assert.ok(e.length <= ASK_EARLIER_MAX, `${e.length}`);
  assert.match(e, /^40 earlier messages\. They said: "From Seattle, a week in Lisbon in October" · /);
  assert.match(e, /question number 38 /, 'the latest words stay too');
  assert.match(e, /Done: .*Did 39\./);
  assert.equal(askEarlier([]), '');
  const c = { screen: 'plans', runId: RUN, picked: {} };
  const six = long.slice(0, 6);
  assert.equal(askRequest(c, six, 'hi', [], '2026-11-22', null).earlier, undefined, 'six turns or fewer: all in full');
  const body = askRequest(c, long, 'hi', [], '2026-11-22', null);
  assert.equal(body.turns.length, ASK_SEND);
  assert.match(body.earlier, /^34 earlier messages\./);
});
