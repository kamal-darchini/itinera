// Ask Itinera (docs/specs/ask-itinera.md, roadmap #29): the chat panel on Home, Check your trip,
// Plans and Plan. One conversation follows the traveler through the flow.
//
// This module only draws the panel and wires it. The answer comes from the backend
// (backend.ask → POST /api/ask: one Haiku tool-use loop on the server, lib/ask/loop.ts); every
// figure, chip and change card in it is built by code there. The page's own state and actions
// come through the small hooks app.js passes to startAsk() (marked "Ask Itinera hooks" there):
//   ctx()            → { screen, runId, brief, picked } of the screen drawn
//   applyView(view)  → a free filter proposal on Plans; returns an undo function
//   applyOps(ops)    → a free trip change on Check your trip; returns an undo function
//   searchWith(ops)  → the traveler tapped Search again: the page's own search with the changed trip
//   editWith(ops)    → Edit trip first: the changed trip on Check your trip, no search
// Desktop (≥ 1100 px): a non-modal panel docked right. Phone and 200 % zoom: a modal bottom
// sheet that keeps focus inside. Enter sends, Shift+Enter is a new line, Esc closes and gives
// focus back. History lives in this tab only (sessionStorage), 20 turns kept, 6 sent.
// The local prototype has no server, so Ask shows a quiet "live only" note there.

export const ASK_SOURCE_LINES = {
  our_data: 'From the offers',
  listing: "From the hotel's listing",
  guide: 'AI summary',
  general: 'General knowledge, check before you rely on it',
  missing: 'Not in what we found',
};

export const ASK_COPY = {
  button: 'Ask',
  title: 'Ask Itinera',
  placeholder: 'Ask about this trip',
  label: 'AI answer',
  waiting: 'Reading this page…',
  send: 'Send',
  close: 'Close Ask',
  empty: 'Ask anything about this trip: a connection, a hotel, a change you have in mind. Answers use what we found; nothing is booked or searched without your tap.',
  error: "We couldn't answer that just now.",
  offline: "We couldn't reach Itinera. Check your connection, then Try again.",
  again: 'Try again',
  limit: ['No more questions today.', "Today's limit for Ask is reached; it resets at midnight UTC.", 'Your trip is still here, and Edit trip still works.'],
  paused: ['Ask is paused.', 'Your trip is still here.'],
  live: ['Ask works on the live app.', 'This prototype runs on sample data inside the page, so there is no one to ask here.'],
  paid: "This uses one of today's searches.",
  free: 'Uses what we already found. Nothing is searched.',
  freeTrip: 'Changes the trip on this page. Find plans then searches as usual.',
  show: 'Show these',
  apply: 'Apply',
  undo: 'Undo',
  shown: 'Shown on the page.',
  applied: 'Applied to your trip.',
  searchAgain: 'Search again',
  editFirst: 'Edit trip first',
  notNow: 'Not now',
  dismissed: 'Left as it was.',
  searching: 'Searching with the change…',
};

export const ASK_KEEP = 20; // turns kept in the tab
export const ASK_SEND = 6; // turns sent with a message
export const ASK_DOCK_MIN = 1100; // px: docked panel at and above, sheet below
export const ASK_SCREENS_ON = ['home', 'trip', 'plans', 'plan'];

const askEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Pure: the markup (tests draw these without a page) --------------------------------------

/** One reply's parts, each with its source line, under "AI answer". */
export function askReplyHtml(t, i) {
  const parts = (t.parts || []).map((p) => `<p class="askpart">${askEsc(p.text)}<small class="asksrc">${askEsc(ASK_SOURCE_LINES[p.source] || ASK_SOURCE_LINES.missing)}</small></p>`).join('');
  const cites = (t.cites || []).length ? `<ul class="askcites">${t.cites.map((c) => `<li class="askcite">${askEsc(c.text)}${c.url ? ` <a class="ul" href="${askEsc(c.url)}" target="_blank" rel="noopener">View on ${askEsc(c.source || 'the site')}</a>` : ''}</li>`).join('')}</ul>` : '';
  const card = t.proposal ? askProposalHtml(t.proposal, t.state || '', i, t.screen) : '';
  const fups = (t.follow_ups || []).length ? `<div class="askfups" role="group" aria-label="Suggested replies">${t.follow_ups.map((f) => `<button class="mchip askfup" type="button" data-askfill="${askEsc(f)}">${askEsc(f)}</button>`).join('')}</div>` : '';
  return `<div class="askturn askai"><p class="asklbl">${askEsc(ASK_COPY.label)}</p>${parts}${cites}${card}${fups}</div>`;
}

/** A proposed change: code-built chips and the buttons that go with its cost. state: '' | shown | dismissed | searching. */
export function askProposalHtml(p, state, i, screen) {
  const chips = `<ul class="askchips">${(p.chips || []).map((c) => `<li class="askchip">${askEsc(c)}</li>`).join('')}</ul>`;
  let acts;
  if (state === 'shown') acts = `<p class="asknote">${askEsc(p.kind === 'filter' ? ASK_COPY.shown : ASK_COPY.applied)} <button class="ul" type="button" data-askact="undo" data-askturn="${i}">${ASK_COPY.undo}</button></p>`;
  else if (state === 'dismissed') acts = `<p class="asknote">${askEsc(ASK_COPY.dismissed)}</p>`;
  else if (state === 'searching') acts = `<p class="asknote">${askEsc(ASK_COPY.searching)}</p>`;
  else if (p.cost === 'paid') {
    acts = `<p class="asknote">${askEsc(ASK_COPY.paid)}${Number.isFinite(p.searches_left) ? ` ${askEsc(`${p.searches_left} left today.`)}` : ''}</p>
      <p class="askacts"><button class="btn sm" type="button" data-askact="search" data-askturn="${i}">${ASK_COPY.searchAgain}</button><button class="btn sm ghost" type="button" data-askact="edit" data-askturn="${i}">${ASK_COPY.editFirst}</button><button class="ul" type="button" data-askact="dismiss" data-askturn="${i}">${ASK_COPY.notNow}</button></p>`;
  } else {
    const filter = p.kind === 'filter';
    acts = `<p class="asknote">${askEsc(filter ? ASK_COPY.free : ASK_COPY.freeTrip)}</p>
      <p class="askacts"><button class="btn sm" type="button" data-askact="${filter ? 'show' : 'apply'}" data-askturn="${i}">${filter ? ASK_COPY.show : ASK_COPY.apply}</button><button class="ul" type="button" data-askact="dismiss" data-askturn="${i}">${ASK_COPY.notNow}</button></p>`;
  }
  return `<div class="askcard" data-askcost="${askEsc(p.cost)}">${chips}${acts}</div>`;
}

/** A state that replaces the answer: error (with Try again), limit, paused, offline, live only. */
export function askStateHtml(kind) {
  const lines = { limit: ASK_COPY.limit, llm_cap: ASK_COPY.limit, paused: ASK_COPY.paused, live: ASK_COPY.live }[kind];
  if (lines) return `<div class="askturn askstate"><p class="askstrong">${askEsc(lines[0])}</p>${lines.slice(1).map((l) => `<p class="asknote">${askEsc(l)}</p>`).join('')}</div>`;
  const text = kind === 'offline' ? ASK_COPY.offline : ASK_COPY.error;
  return `<div class="askturn askstate"><p class="askstrong">${askEsc(text)}</p><p class="askacts"><button class="btn sm ghost" type="button" data-askact="again">${ASK_COPY.again}</button></p></div>`;
}

/** The conversation: the traveler's words right, the replies left, then the waiting line or a state. */
export function askLogHtml(state) {
  const turns = state.turns || [];
  const rows = turns.map((t, i) => (t.role === 'traveler' ? `<div class="askturn askme"><p>${askEsc(t.text)}</p></div>` : askReplyHtml(t, i))).join('');
  const intro = !turns.length && !state.status ? `<p class="askintro">${askEsc(ASK_COPY.empty)}</p>` : '';
  const wait = state.pending ? `<p class="askwait" role="status">${askEsc(state.waiting || ASK_COPY.waiting)}</p>` : '';
  const st = state.status ? askStateHtml(state.status) : '';
  return `${intro}${rows}${wait}${st}`;
}

/** The whole panel. live: false in the local prototype (no server to ask). */
export function askPanelHtml(state, { live = true } = {}) {
  return `<div class="askhd"><span class="askgrab" aria-hidden="true"></span><h2 class="askttl" id="askTitle" tabindex="-1">${askEsc(ASK_COPY.title)}</h2><button class="askx" type="button" data-askact="close" aria-label="${askEsc(ASK_COPY.close)}">×</button></div>
  <div class="asklog" id="askLog">${live ? askLogHtml(state) : askStateHtml('live')}</div>
  ${live ? `<form class="askform" id="askForm"><label class="srlive" for="askIn">${askEsc(ASK_COPY.placeholder)}</label><textarea id="askIn" class="askin" rows="1" maxlength="600" placeholder="${askEsc(ASK_COPY.placeholder)}"></textarea><button class="btn sm askgo" type="submit">${askEsc(ASK_COPY.send)}</button></form>` : ''}`;
}

/** What one reply is, as text, for the history sent with the next message. */
export function askTurnText(t) {
  if (t.role === 'traveler') return t.text;
  const parts = (t.parts || []).map((p) => p.text).join(' ');
  return t.proposal ? `${parts} [proposed: ${(t.proposal.chips || []).join('; ')}${t.state ? `, ${t.state}` : ''}]` : parts;
}

/** The request body (pure). Home and Check your trip send their brief; Plans and Plan send only the run id. */
export function askRequest(c, turns, message, changes, today) {
  const withBrief = c.screen === 'home' || c.screen === 'trip';
  return {
    screen: c.screen,
    ...(c.runId ? { run_id: c.runId } : {}),
    ...(withBrief && c.brief ? { brief: c.brief } : {}),
    picked: c.picked || {},
    changes: (changes || []).slice(-6),
    turns: turns.slice(-ASK_SEND).map((t) => ({ role: t.role, text: askTurnText(t).slice(0, 600) })),
    message,
    today,
  };
}

/** The status a refused answer shows. */
export function askStatusFor(res) {
  if (!res || res.offline) return 'offline';
  const r = res.body && res.body.reason;
  if (r === 'ask_limit' || r === 'llm_cap') return 'limit';
  if (r === 'paused' || r === 'unavailable') return 'paused';
  return 'error';
}

/** Where the thread is kept: per run, or 'home' before there is one. */
export const askKey = (runId) => `itinera.ask.${runId || 'home'}`;

function askLoad(store, key) {
  try { const v = JSON.parse(store.getItem(key) || '[]'); return Array.isArray(v) ? v.slice(-ASK_KEEP) : []; } catch { return []; }
}
function askSave(store, key, turns) {
  try { store.setItem(key, JSON.stringify(turns.slice(-ASK_KEEP))); } catch { /* full or blocked: the thread stays in memory */ }
}

// ---- The live panel ----------------------------------------------------------------------------

const ASK = { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', last: '', opener: null, undo: new Map(), token: 0 };
const askStore = () => { try { return window.sessionStorage; } catch { return null; } };
const askById = (id) => document.getElementById(id);
const askDocked = () => (window.innerWidth || 0) >= ASK_DOCK_MIN;
const ASK_FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tests only: forget the panel, so the next startAsk() draws it into a fresh page. Returns the state. */
export function askReset() {
  Object.assign(ASK, { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', last: '', opener: null, undo: new Map(), token: 0 });
  return ASK;
}

/** Start Ask once. hooks: see the header. The button goes into the site header; hidden off the four screens. */
export function startAsk({ backend, hooks }) {
  if (ASK.started || typeof document === 'undefined') return;
  const nav = document.querySelector('header.site nav');
  if (!nav) return;
  ASK.started = true;
  ASK.backend = backend;
  ASK.hooks = hooks;
  ASK.live = Boolean(backend && typeof backend.ask === 'function');
  const btn = document.createElement('button');
  btn.setAttribute('type', 'button');
  btn.id = 'askOpen';
  btn.className = 'askbtn';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'askPanel');
  btn.textContent = ASK_COPY.button;
  nav.prepend(btn);
  btn.addEventListener('click', () => (ASK.open ? askClose() : askOpen(btn)));
  const panel = document.createElement('aside');
  panel.id = 'askPanel';
  panel.className = 'askp';
  panel.setAttribute('aria-labelledby', 'askTitle');
  panel.hidden = true;
  document.body.appendChild(panel);
  panel.addEventListener('click', askOnClick);
  panel.addEventListener('keydown', askOnKey);
  panel.addEventListener('submit', (e) => { e.preventDefault(); askSend(); });
  panel.addEventListener('input', (e) => { if (e.target && e.target.id === 'askIn') askGrow(e.target); });
  window.addEventListener('hashchange', askRoute); // after the page's own route() (added first)
  window.addEventListener('resize', askPlace);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', askPlace);
  askRoute();
}

/** After every route: show Ask on the four screens, follow the thread onto the run on screen. */
export function askRoute() {
  if (!ASK.started) return;
  const c = ASK.hooks.ctx();
  const on = ASK_SCREENS_ON.includes(c.screen);
  const btn = askById('askOpen');
  if (btn) btn.hidden = !on;
  if (!on) { if (ASK.open) askClose(true); return; }
  const key = askKey(c.runId);
  if (key !== ASK.key) {
    const store = askStore();
    const kept = store ? askLoad(store, key) : [];
    // One thread follows the traveler (Home → trip → Plans → a new search); a reload picks it up from the tab.
    if (!ASK.turns.length) ASK.turns = kept;
    ASK.key = key;
    if (store && ASK.turns.length) askSave(store, key, ASK.turns);
    ASK.status = '';
    if (ASK.open) askDraw();
  }
}

function askOpen(opener) {
  const panel = askById('askPanel');
  if (!panel) return;
  ASK.open = true;
  ASK.opener = opener || document.activeElement;
  panel.hidden = false;
  panel.innerHTML = askPanelHtml(ASK, { live: ASK.live });
  askPlace();
  const btn = askById('askOpen');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  const input = askById('askIn');
  (input || askById('askTitle') || panel).focus();
  askScrollEnd();
}

function askClose(quiet) {
  const panel = askById('askPanel');
  ASK.open = false;
  if (panel) { panel.hidden = true; panel.innerHTML = ''; }
  document.body.classList.remove('askdock');
  const btn = askById('askOpen');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (!quiet && ASK.opener && ASK.opener.focus) ASK.opener.focus();
}

/** Docked beside the page on desktop (content takes the margin), a modal sheet on phones; the sheet stays above the keyboard. */
function askPlace() {
  const panel = askById('askPanel');
  if (!panel || !ASK.open) return;
  const dock = askDocked();
  panel.classList.toggle('askdocked', dock);
  panel.classList.toggle('asksheet', !dock);
  document.body.classList.toggle('askdock', dock);
  if (dock) { panel.setAttribute('role', 'complementary'); panel.removeAttribute('aria-modal'); } else { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); }
  const vv = window.visualViewport;
  const kb = vv ? Math.max(0, (window.innerHeight || 0) - vv.height - (vv.offsetTop || 0)) : 0;
  panel.style.setProperty('--ask-kb', `${Math.round(kb)}px`);
}

function askGrow(el) {
  const lines = String(el.value || '').split('\n').length;
  el.rows = Math.max(1, Math.min(4, lines));
}

function askScrollEnd() {
  const log = askById('askLog');
  if (log) log.scrollTop = log.scrollHeight || 0;
}

/** Redraw the conversation only (the input keeps what is typed). */
function askDraw() {
  const log = askById('askLog');
  if (log && ASK.live) log.innerHTML = askLogHtml(ASK);
  askScrollEnd();
}

function askSaveNow() {
  const store = askStore();
  if (store && ASK.key) askSave(store, ASK.key, ASK.turns);
}

/** The changes made through Ask on this trip, for the snapshot ("Go back to how it was"). */
function askChanges() {
  try { return JSON.parse(window.sessionStorage.getItem('itinera.ask.changes') || '[]'); } catch { return []; }
}
function askNoteChange(p, c) {
  try {
    const list = askChanges();
    list.push({ when: new Date().toISOString(), what: (p.chips || []).join('; ').slice(0, 80), run_id: c.runId || '' });
    window.sessionStorage.setItem('itinera.ask.changes', JSON.stringify(list.slice(-6)));
  } catch { /* the note is a nicety */ }
}

async function askSend(again) {
  if (ASK.pending || !ASK.live) return;
  const input = askById('askIn');
  const message = again ? ASK.last : String((input && input.value) || '').trim();
  if (!message) return;
  const c = ASK.hooks.ctx();
  if (!again) {
    ASK.turns.push({ role: 'traveler', text: message });
    if (input) { input.value = ''; askGrow(input); }
  }
  ASK.last = message;
  ASK.pending = true;
  ASK.status = '';
  askDraw();
  const token = ++ASK.token;
  const prior = ASK.turns.slice(0, -1);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let res;
  try { res = await ASK.backend.ask(askRequest(c, prior, message, askChanges(), today)); } catch { res = { offline: true }; }
  if (token !== ASK.token) return;
  ASK.pending = false;
  if (res && res.ok) {
    const b = res.body || {};
    ASK.turns.push({ role: 'itinera', parts: b.parts || [], cites: b.cites || [], proposal: b.proposal || null, follow_ups: b.follow_ups || [], screen: c.screen, state: '' });
    askSaveNow();
  } else ASK.status = askStatusFor(res);
  askSaveNow();
  if (ASK.open) askDraw();
}

function askOnClick(e) {
  const t = e.target && e.target.closest ? e.target.closest('[data-askact],[data-askfill]') : null;
  if (!t) return;
  if (t.hasAttribute('data-askfill')) {
    const input = askById('askIn');
    if (input) { input.value = t.getAttribute('data-askfill'); askGrow(input); input.focus(); } // nothing sends until Send
    return;
  }
  const act = t.getAttribute('data-askact');
  if (act === 'close') { askClose(); return; }
  if (act === 'again') { askSend(true); return; }
  const i = Number(t.getAttribute('data-askturn'));
  const turn = ASK.turns[i];
  const p = turn && turn.proposal;
  if (!p) return;
  const c = ASK.hooks.ctx();
  if (act === 'show' && p.view) { ASK.undo.set(i, ASK.hooks.applyView(p.view)); turn.state = 'shown'; askNoteChange(p, c); }
  else if (act === 'apply' && p.ops) { ASK.undo.set(i, ASK.hooks.applyOps(p.ops)); turn.state = 'shown'; askNoteChange(p, c); }
  else if (act === 'undo') { const u = ASK.undo.get(i); if (u) u(); ASK.undo.delete(i); turn.state = ''; }
  else if (act === 'dismiss') turn.state = 'dismissed';
  else if (act === 'search' && p.ops) { turn.state = 'searching'; askNoteChange(p, c); askSaveNow(); ASK.hooks.searchWith(p.ops); }
  else if (act === 'edit' && p.ops) { turn.state = 'dismissed'; askSaveNow(); ASK.hooks.editWith(p.ops); }
  askSaveNow();
  if (ASK.open) askDraw();
}

function askOnKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); askClose(); return; }
  if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'askIn') { e.preventDefault(); askSend(); return; }
  // The sheet keeps focus inside (the docked panel is not modal).
  if (e.key === 'Tab' && !askDocked()) {
    const panel = askById('askPanel');
    const items = panel ? [...panel.querySelectorAll(ASK_FOCUSABLE)] : [];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at === items.length - 1 ? 0 : at + 1);
    if ((e.shiftKey && at <= 0) || (!e.shiftKey && at === items.length - 1) || at < 0) { e.preventDefault(); items[next].focus(); }
  }
}
