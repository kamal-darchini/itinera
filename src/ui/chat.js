// Ask Itinera (docs/specs/ask-itinera.md, roadmap #29): the chat on Home, Check your trip, Plans
// and Plan. One conversation follows the traveler through the flow.
//
// Kamal: keep it simple and chat based. The panel is a conversation, an input and Send: no
// suggestion chips, no cards, no buttons in the replies. Any change comes from what the traveler
// types: the model uses its tools on the server (lib/ask/loop.ts) and the reply says what changed.
// Free changes come back as code-made `actions` this module applies at once through the page's own
// code; a new search runs only after the traveler says yes in words to the change proposed in the
// previous reply (the server's run_search checks that).
//
// The traveler can ask about anything on the page, so each message carries a digest of what the
// page drew (askPageDigest: sections in page order, the flights and hotels listed by id, the other
// lines as plain text, what is in view now). The server adds our facts for every id.
//
// The page's state and actions come through the hooks app.js passes to startAsk() (marked
// "Ask Itinera hooks" there): ctx(), applyView, choose, applyOps, searchWith, reopenRun.
// Always in view: desktop (≥ 1100 px) docks a panel fixed beside the page (the page takes the
// margin); phones get a handle pinned at the bottom, above the page's own bottom bars, and the sheet
// opens over where the traveler is. Enter sends, Shift+Enter is a new line, Esc closes and gives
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
  handle: 'Ask Itinera',
  title: 'Ask Itinera',
  placeholder: 'Ask about anything on this page',
  label: 'AI answer',
  waiting: 'Reading this page…',
  send: 'Send',
  close: 'Close Ask',
  empty: 'Ask about anything on this page, or say what you would like changed. Nothing is searched unless you say yes to it here.',
  error: "We couldn't answer that just now. Press Send to try again.",
  offline: "We couldn't reach Itinera. Check your connection, then press Send again.",
  limit: ['No more questions today.', "Today's limit for Ask is reached; it resets at midnight UTC.", 'Your trip is still here, and Edit trip still works.'],
  paused: ['Ask is paused.', 'Your trip is still here.'],
  live: ['Ask works on the live app.', 'This prototype runs on sample data inside the page, so there is no one to ask here.'],
};

export const ASK_KEEP = 20; // turns kept in the tab
export const ASK_SEND = 6; // turns sent with a message
export const ASK_DOCK_MIN = 1100; // px: docked panel at and above, sheet below
export const ASK_SCREENS_ON = ['home', 'trip', 'plans', 'plan'];
const ASK_CHANGES_KEY = 'itinera.ask.changes';

const askEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Pure: the markup (tests draw these without a page) --------------------------------------

/** One reply: its parts, each with its source line, under "AI answer". Plain text only. */
export function askReplyHtml(t) {
  const parts = (t.parts || []).map((p) => `<p class="askpart">${askEsc(p.text)}<small class="asksrc">${askEsc(ASK_SOURCE_LINES[p.source] || ASK_SOURCE_LINES.missing)}</small></p>`).join('');
  return `<div class="askturn askai"><p class="asklbl">${askEsc(ASK_COPY.label)}</p>${parts}</div>`;
}

/** A state that stands in for the answer: error, offline, limit, paused, live only. Text only. */
export function askStateHtml(kind) {
  const lines = { limit: ASK_COPY.limit, llm_cap: ASK_COPY.limit, paused: ASK_COPY.paused, live: ASK_COPY.live }[kind] || [kind === 'offline' ? ASK_COPY.offline : ASK_COPY.error];
  return `<div class="askturn askstate"><p class="askstrong">${askEsc(lines[0])}</p>${lines.slice(1).map((l) => `<p class="asknote">${askEsc(l)}</p>`).join('')}</div>`;
}

/** The conversation: the traveler's words right, the replies left, then the waiting line or a state. */
export function askLogHtml(state) {
  const turns = state.turns || [];
  const rows = turns.map((t) => (t.role === 'traveler' ? `<div class="askturn askme"><p>${askEsc(t.text)}</p></div>` : askReplyHtml(t))).join('');
  const intro = !turns.length && !state.status ? `<p class="askintro">${askEsc(ASK_COPY.empty)}</p>` : '';
  const wait = state.pending ? `<p class="askwait" role="status">${askEsc(state.waiting || ASK_COPY.waiting)}</p>` : '';
  const st = state.status ? askStateHtml(state.status) : '';
  return `${intro}${rows}${wait}${st}`;
}

/** The whole panel: title and close, the conversation, the input and Send. live: false in the local prototype. */
export function askPanelHtml(state, { live = true } = {}) {
  return `<div class="askhd"><span class="askgrab" aria-hidden="true"></span><h2 class="askttl" id="askTitle" tabindex="-1">${askEsc(ASK_COPY.title)}</h2><button class="askx" type="button" data-askact="close" aria-label="${askEsc(ASK_COPY.close)}">×</button></div>
  <div class="asklog" id="askLog">${live ? askLogHtml(state) : askStateHtml('live')}</div>
  ${live ? `<form class="askform" id="askForm"><label class="srlive" for="askIn">${askEsc(ASK_COPY.placeholder)}</label><textarea id="askIn" class="askin" rows="1" maxlength="600" placeholder="${askEsc(ASK_COPY.placeholder)}"></textarea><button class="btn sm askgo" type="submit">${askEsc(ASK_COPY.send)}</button></form>` : ''}`;
}

/** What one turn is, as text, for the history sent with the next message. */
export function askTurnText(t) {
  if (t.role === 'traveler') return t.text;
  const parts = (t.parts || []).map((p) => p.text).join(' ');
  const did = (t.actions || []).map((a) => a.what).filter(Boolean);
  return `${parts}${did.length ? ` [done: ${did.join('; ')}]` : ''}${t.proposal ? ` [proposed a new search: ${(t.proposal.chips || []).join('; ')}]` : ''}`;
}

/** The request body (pure). Home and Check your trip send their brief; Plans and Plan only the run id. */
export function askRequest(c, turns, message, changes, today, page) {
  const withBrief = c.screen === 'home' || c.screen === 'trip';
  const last = turns.length ? turns[turns.length - 1] : null;
  return {
    screen: c.screen,
    ...(c.runId ? { run_id: c.runId } : {}),
    ...(withBrief && c.brief ? { brief: c.brief } : {}),
    picked: c.picked || {},
    ...(page ? { page } : {}),
    changes: (changes || []).slice(-6).map((x) => ({ when: x.when, what: x.what, kind: x.kind, run_id: x.run_id || '', from_run: x.from_run || '' })),
    turns: turns.slice(-ASK_SEND).map((t) => ({ role: t.role, text: askTurnText(t).slice(0, 600) })),
    // Only the previous reply's proposal can be run (the server checks it).
    last_proposal_id: last && last.role === 'itinera' && last.proposal ? last.proposal.id : '',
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

// ---- The page as drawn -------------------------------------------------------------------------

const ASK_LEAF = new Set(['P', 'LI', 'DT', 'DD', 'TR', 'CAPTION', 'FIGCAPTION', 'BUTTON', 'A', 'LABEL', 'LEGEND', 'SMALL', 'H5', 'H6']);
const ASK_HEAD = new Set(['H1', 'H2', 'H3', 'H4', 'SUMMARY']);
const ASK_SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'SVG', 'svg', 'TEXTAREA', 'INPUT', 'SELECT', 'IMG', 'NOSCRIPT']);
const ASK_CARD = '.mcard, .mrow, [data-hmrow]';
const askText = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();

/**
 * A plain digest of what the page drew under `root`, in page order: sections (by heading), the
 * flights and hotels each lists (card ids from the page's own radios), the other lines as text
 * (table rows as "a | b | c"), and what is in view (vh = the viewport height). No HTML; deduped.
 */
export function askPageDigest(root, vh = 800) {
  const sections = [];
  let cur = { title: '', items: [], lines: [] };
  sections.push(cur);
  const seenLines = new Set();
  const rect = (el) => (el.getBoundingClientRect ? el.getBoundingClientRect() : null);
  const visible = (el) => { const r = rect(el); return Boolean(r && (r.width || r.height) && r.bottom > 0 && r.top < vh); };
  // A page with layout (a browser) skips what isn't drawn (display: none); without layout (tests) only hidden marks count.
  const layout = Boolean(root && root.getClientRects && root.getClientRects().length);
  const rendered = (el) => !(el.hidden || el.getAttribute('aria-hidden') === 'true' || (el.classList && el.classList.contains('srlive')) || (layout && el.getClientRects && el.getClientRects().length === 0 && el.localName !== 'tr'));
  let centreTitle = '';
  const centre = vh * 0.4;
  const addLine = (t, el) => {
    const s = t.slice(0, 180);
    if (s.length < 2 || seenLines.has(s) || !/[\p{L}\p{N}]/u.test(s)) return;
    seenLines.add(s);
    cur.lines.push(s);
    if (visible(el)) cur.in_view = true;
  };
  const card = (el) => {
    const radio = el.querySelector && el.querySelector('.mradio');
    const id = radio ? radio.value : el.getAttribute('data-hmrow');
    if (!id || cur.items.some((i) => i.id === id)) return;
    const flight = radio ? /^mixf/.test(radio.getAttribute('name') || '') || el.classList.contains('fcard') || el.classList.contains('frow') : false;
    const item = { kind: flight ? 'flight' : 'hotel', id, text: askText(el).slice(0, 140) };
    if (visible(el)) { item.in_view = true; cur.in_view = true; }
    cur.items.push(item);
  };
  const walk = (el) => {
    for (const ch of el.children || []) {
      if (ASK_SKIP.has(ch.tagName) || !rendered(ch)) continue;
      if (ch.matches && ch.matches(ASK_CARD)) { card(ch); continue; }
      if (ASK_HEAD.has(ch.tagName)) {
        cur = { title: askText(ch).slice(0, 80), items: [], lines: [] };
        sections.push(cur);
        const r = rect(ch);
        if (r && r.top <= centre) centreTitle = cur.title;
        if (visible(ch)) cur.in_view = true;
        continue;
      }
      if (ch.tagName === 'DETAILS' && !ch.hasAttribute('open')) { const s = ch.querySelector('summary'); if (s) addLine(askText(s), s); continue; }
      if (ch.tagName === 'TR') { addLine([...ch.children].map(askText).filter(Boolean).join(' | '), ch); continue; }
      if (ASK_LEAF.has(ch.tagName) && !(ch.querySelector && ch.querySelector(ASK_CARD))) { addLine(askText(ch), ch); continue; }
      // Text sitting directly in a block (a badge, a total) is a line of its own.
      const own = [...(ch.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.data || n.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
      if (own) addLine(own, ch);
      walk(ch);
    }
  };
  if (root) walk(root);
  const out = sections.filter((s) => s.items.length || s.lines.length).slice(0, 40)
    .map((s) => ({ title: s.title, ...(s.in_view ? { in_view: true } : {}), items: s.items.slice(0, 80), lines: s.lines.slice(0, 60) }));
  const ids = out.flatMap((s) => s.items.filter((i) => i.in_view).map((i) => i.id)).slice(0, 12);
  return { sections: out, in_view: { section: centreTitle || (out.find((s) => s.in_view) || {}).title || '', ids } };
}

/** How much of the viewport's bottom the page's own pinned bars take (total bar, mix bar, Book drawer). */
export function askBarOffset(doc = document, vh = window.innerHeight || 0) {
  let off = 0;
  const bars = [...doc.querySelectorAll('.pbar, .mixbar, .book.open')].map((el) => (el.getBoundingClientRect ? el.getBoundingClientRect() : null))
    .filter((r) => r && r.height > 0 && r.top < vh).sort((a, b) => b.bottom - a.bottom);
  for (const r of bars) if (r.bottom >= vh - off - 2) off = Math.max(off, vh - r.top);
  return Math.round(off);
}

// ---- The live panel ----------------------------------------------------------------------------

const ASK = { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', opener: null, undo: new Map(), token: 0, raf: 0 };
const askStore = () => { try { return window.sessionStorage; } catch { return null; } };
const askById = (id) => document.getElementById(id);
const askDocked = () => (window.innerWidth || 0) >= ASK_DOCK_MIN;
const ASK_FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function askLoad(store, key) {
  try { const v = JSON.parse(store.getItem(key) || '[]'); return Array.isArray(v) ? v.slice(-ASK_KEEP) : []; } catch { return []; }
}
function askSave(store, key, turns) {
  try { store.setItem(key, JSON.stringify(turns.slice(-ASK_KEEP))); } catch { /* full or blocked: the thread stays in memory */ }
}

/** Tests only: forget the panel, so the next startAsk() draws it into a fresh page. Returns the state. */
export function askReset() {
  Object.assign(ASK, { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', opener: null, undo: new Map(), token: 0, raf: 0 });
  return ASK;
}

/** Start Ask once: "Ask" in the site header, the handle pinned at the bottom, the panel. */
export function startAsk({ backend, hooks }) {
  if (ASK.started || typeof document === 'undefined') return;
  const nav = document.querySelector('header.site nav');
  if (!nav) return;
  ASK.started = true;
  ASK.backend = backend;
  ASK.hooks = hooks;
  ASK.live = Boolean(backend && typeof backend.ask === 'function');
  const make = (tag, id, cls, text) => {
    const el = document.createElement(tag);
    el.id = id;
    el.className = cls;
    if (tag === 'button') { el.setAttribute('type', 'button'); el.setAttribute('aria-expanded', 'false'); el.setAttribute('aria-controls', 'askPanel'); }
    if (text) el.textContent = text;
    return el;
  };
  const btn = make('button', 'askOpen', 'askbtn', ASK_COPY.button);
  nav.prepend(btn);
  btn.addEventListener('click', () => (ASK.open ? askClose() : askOpen(btn)));
  const handle = make('button', 'askHandle', 'askhandle', ASK_COPY.handle);
  handle.hidden = true;
  document.body.appendChild(handle);
  handle.addEventListener('click', () => askOpen(handle));
  const panel = make('aside', 'askPanel', 'askp');
  panel.setAttribute('aria-labelledby', 'askTitle');
  panel.hidden = true;
  document.body.appendChild(panel);
  panel.addEventListener('click', (e) => { const t = e.target && e.target.closest ? e.target.closest('[data-askact="close"]') : null; if (t) askClose(); });
  panel.addEventListener('keydown', askOnKey);
  panel.addEventListener('submit', (e) => { e.preventDefault(); askSend(); });
  panel.addEventListener('input', (e) => { if (e.target && e.target.id === 'askIn') askGrow(e.target); });
  window.addEventListener('hashchange', askRoute); // after the page's own route() (added first)
  window.addEventListener('resize', askPlace);
  window.addEventListener('scroll', askSoon, { passive: true });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', askPlace);
  askRoute();
}

/** After every route: Ask on the four screens only; the thread follows the traveler onto each run. */
export function askRoute() {
  if (!ASK.started) return;
  const c = ASK.hooks.ctx();
  const on = ASK_SCREENS_ON.includes(c.screen);
  const btn = askById('askOpen');
  if (btn) btn.hidden = !on;
  if (!on && ASK.open) askClose(true);
  if (on) {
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
  askPlace();
}

function askSoon() {
  if (ASK.raf) return;
  ASK.raf = requestAnimationFrame(() => { ASK.raf = 0; askPlace(); });
}

function askOpen(opener) {
  const panel = askById('askPanel');
  if (!panel) return;
  ASK.open = true;
  ASK.opener = opener || document.activeElement;
  panel.hidden = false;
  panel.innerHTML = askPanelHtml(ASK, { live: ASK.live });
  askPlace();
  for (const id of ['askOpen', 'askHandle']) { const b = askById(id); if (b) b.setAttribute('aria-expanded', 'true'); }
  const target = askById('askIn') || askById('askTitle') || panel;
  target.focus({ preventScroll: true }); // the sheet opens over where the traveler is
  askScrollEnd();
}

function askClose(quiet) {
  const panel = askById('askPanel');
  ASK.open = false;
  if (panel) { panel.hidden = true; panel.innerHTML = ''; }
  document.body.classList.remove('askdock');
  for (const id of ['askOpen', 'askHandle']) { const b = askById(id); if (b) b.setAttribute('aria-expanded', 'false'); }
  askPlace();
  if (!quiet && ASK.opener && ASK.opener.focus) ASK.opener.focus({ preventScroll: true });
}

/**
 * Keep Ask in view. Open: docked beside the page on desktop (the page takes the margin), a modal
 * sheet on phones that stops above the keyboard and the page's own bottom bars. Closed: the handle
 * pinned at the bottom, above those bars (on desktop only once "Ask" in the header has scrolled away).
 */
function askPlace() {
  if (!ASK.started) return;
  const panel = askById('askPanel');
  const handle = askById('askHandle');
  const btn = askById('askOpen');
  const on = Boolean(btn && !btn.hidden);
  const dock = askDocked();
  const bar = askBarOffset();
  const vv = window.visualViewport;
  const kb = vv ? Math.max(0, (window.innerHeight || 0) - vv.height - (vv.offsetTop || 0)) : 0;
  document.documentElement.style.setProperty('--ask-bar', `${bar}px`);
  if (handle) {
    const r = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
    const headerAway = !r || r.bottom <= 0;
    handle.hidden = !on || ASK.open || (dock && !headerAway);
  }
  if (!panel || !ASK.open) return;
  panel.classList.toggle('askdocked', dock);
  panel.classList.toggle('asksheet', !dock);
  document.body.classList.toggle('askdock', dock);
  if (dock) { panel.setAttribute('role', 'complementary'); panel.removeAttribute('aria-modal'); } else { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); }
  panel.style.setProperty('--ask-kb', `${Math.round(Math.max(kb, bar))}px`);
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

/** The changes made from the chat on this trip (newest last), kept in the tab. */
function askChanges() {
  try { const v = JSON.parse(window.sessionStorage.getItem(ASK_CHANGES_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function askKeepChanges(list) {
  try { window.sessionStorage.setItem(ASK_CHANGES_KEY, JSON.stringify(list.slice(-6))); } catch { /* the list is a nicety */ }
}

/**
 * Apply the reply's actions with the page's own code. The chat's changes are a stack in the tab
 * (newest last): each free change keeps what was there before it (plain data, so undo also works
 * after a reload), and a new search keeps the run it came from, so undo reopens that run from the
 * store (no search). Undo takes the top entry off and puts it back.
 */
function askApply(actions, c) {
  let list = askChanges();
  for (const a of actions || []) {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const keep = (kind, was, extra = {}) => {
      if (typeof was === 'function') ASK.undo.set(id, was); // a page that hands back a function (older hooks)
      else if (!was) return; // nothing changed on the page, so nothing to undo
      list.push({ id, when: new Date().toISOString(), what: String(a.what || '').slice(0, 100), kind, run_id: c.runId || '', ...(was && typeof was === 'object' ? { revert: was } : {}), ...extra });
    };
    if (a.type === 'filter' && a.view) keep('filter', ASK.hooks.applyView(a.view));
    else if (a.type === 'choose' && a.id) keep('swap', ASK.hooks.choose(a.kind, a.id));
    else if (a.type === 'brief' && a.ops) keep('trip', ASK.hooks.applyOps(a.ops));
    else if (a.type === 'search' && a.ops) { keep('brief', true, { from_run: c.runId || '' }); askKeepChanges(list); ASK.hooks.searchWith(a.ops, a.what); }
    else if (a.type === 'undo') {
      const last = list.pop();
      if (!last) continue;
      const fn = ASK.undo.get(last.id);
      if (fn) { fn(); ASK.undo.delete(last.id); }
      else if (last.kind === 'brief' && last.from_run) ASK.hooks.reopenRun(last.from_run);
      else if (ASK.hooks.revert) ASK.hooks.revert(last);
    }
  }
  askKeepChanges(list);
}

async function askSend() {
  if (ASK.pending || !ASK.live) return;
  const input = askById('askIn');
  const message = String((input && input.value) || '').trim();
  if (!message) return;
  const c = ASK.hooks.ctx();
  // A retry after an error sends the same words again without a second history entry.
  const retry = ASK.status && ASK.turns.length && ASK.turns[ASK.turns.length - 1].role === 'traveler' && ASK.turns[ASK.turns.length - 1].text === message;
  if (!retry) ASK.turns.push({ role: 'traveler', text: message });
  if (input) { input.value = ''; askGrow(input); }
  ASK.pending = true;
  ASK.status = '';
  askDraw();
  const token = ++ASK.token;
  const prior = ASK.turns.slice(0, -1);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let page = null;
  try { page = askPageDigest(document.getElementById('app'), window.innerHeight || 800); } catch { page = null; }
  let res;
  try { res = await ASK.backend.ask(askRequest(c, prior, message, askChanges(), today, page)); } catch { res = { offline: true }; }
  if (token !== ASK.token) return;
  ASK.pending = false;
  if (res && res.ok) {
    const b = res.body || {};
    ASK.turns.push({ role: 'itinera', parts: b.parts || [], actions: (b.actions || []).map((a) => ({ type: a.type, what: a.what })), proposal: b.proposal || null });
    askSaveNow();
    if (ASK.open) askDraw();
    askApply(b.actions, c);
    return;
  }
  ASK.status = askStatusFor(res);
  const again = askById('askIn');
  if (again && !again.value) again.value = message; // Send tries again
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
