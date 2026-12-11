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
// focus back. History lives in this tab (sessionStorage), 100 turns kept, 6 sent in full (the earlier
// ones as one short line, askEarlier). North-star #7 (one page): each trip's conversation is also kept
// with its run in the store, per signed-in traveler (lib/chat-thread.ts), so reopening the trip on any
// device draws it again, as it was (askPull, askOpenThread); it is saved as it goes (askRemember).
// The local prototype has no server, so Ask shows a quiet "live only" note there.

import { pageControls } from './act.js';
import { limitState, limitStateHtml } from '../curation/limits.js';

export const ASK_SOURCE_LINES = {
  our_data: 'From the offers',
  listing: "From the hotel's listing",
  guide: 'AI summary',
  general: 'General knowledge, check before you rely on it',
  missing: 'Not in what we found',
  trip: '', // hotfix: a line about their trip or what was done on the page carries no source line
};

export const ASK_COPY = {
  button: 'Ask',
  handle: 'Ask Itinera',
  title: 'Ask Itinera',
  placeholder: 'Ask about anything on this page',
  label: 'AI answer',
  waiting: 'Thinking…',
  send: 'Send',
  close: 'Close Ask',
  empty: 'Ask about anything on this page, or say what you would like changed. Nothing is searched unless you say yes to it here.',
  // Roadmap #6 (#127): the chat's limits and failures are the shared designed states (src/curation/limits.js):
  // ask_error / ask_offline (with Try again, which resends), ask_mine / ask_all (the reset in the traveler's clock),
  // ask_paused. A limit or a pause has no Try again: it would be refused too.
  again: 'Try again',
  live: ['Ask works on the live app.', 'This prototype runs on sample data inside the page, so there is no one to ask here.'],
  // UX-4 (M19): the second answer under every proposal, and what it says.
  notNow: 'Not now',
  nothingChanges: 'Okay, nothing changes and nothing was searched.',
};

/** UX-4: how long the chat waits for the page's cabin check before saying it is still running (Ignav 15 s + one retry). */
export const ASK_CABIN_WAIT_MS = 40000;
export const ASK_KEEP = 100;// turns kept (the tab, and with the trip in the store: north-star #7)
export const ASK_SEND = 6; // turns sent in full with a message
export const ASK_EARLIER_MAX = 900; // characters: the turns before those, as one short line (askEarlier)
const ASK_TEXT_MAX = 1000; // characters a text, as the store keeps it
/** North-star #7: when the conversation is kept (after a turn settles), the one retry, and how long a trip waits for it. Tests shorten them. */
export const ASK_TIMING = { saveMs: 1200, retryMs: 2000, pullMs: 3000 };
export const ASK_DOCK_MIN = 1100; // px: docked panel at and above, sheet below
export const ASK_SCREENS_ON = ['home', 'trip', 'plans', 'plan'];
const ASK_CHANGES_KEY = 'itinera.ask.changes';

const askEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Pure: the markup (tests draw these without a page) --------------------------------------

/** One reply: its parts, each with its source line, under "AI answer". Plain text only. */
export function askReplyHtml(t, avatar = '') {
  // One page: a line the page itself says (a trip-check question, "Searching now", a link) has no source line.
  const isNote = (p) => p.source === 'note';
  const srcLine = (p) => (p.source in ASK_SOURCE_LINES ? ASK_SOURCE_LINES[p.source] : ASK_SOURCE_LINES.missing);
  const parts = (t.parts || []).map((p) => (isNote(p) ? askNoteHtml(p) : `<p class="askpart">${askEsc(p.text)}${srcLine(p) ? `<small class="asksrc">${askEsc(srcLine(p))}</small>` : ''}</p>`)).join('');
  // One page: the theme's avatar beside the AI's turns (decorative).
  const av = avatar ? `<span class="opav" aria-hidden="true">${askEsc(avatar)}</span>` : '';
  // North-star #6, part 2: the search's progress turn (its lines update in place while it is live).
  const prog = t.prog ? ` data-prog="${t.prog === 'live' ? 'live' : 'done'}"` : '';
  if ((t.parts || []).length && (t.parts || []).every(isNote)) return `<div class="askturn askai askpage"${prog}>${av}${parts}</div>`;
  return `<div class="askturn askai">${av}<p class="asklbl">${askEsc(ASK_COPY.label)}</p>${parts}</div>`;
}

/** One line the page says; a search progress line carries its stage (and "live" while it works). */
function askNoteHtml(p) {
  const stage = p.stage ? ` data-stage="${askEsc(p.stage)}"` : '';
  // #94: a link the page hands over (a site the traveler asked for, when the browser blocked the new tab).
  const text = /^https?:\/\//i.test(String(p.href || '')) ? `<a class="ul" href="${askEsc(p.href)}" target="_blank" rel="noopener noreferrer">${askEsc(p.text)} ↗</a>` : askEsc(p.text);
  return `<p class="askpart asknote1${p.stage ? ' askprog' : ''}${p.live ? ' asklive' : ''}"${stage}>${text}</p>`;
}

/** The chat's status kinds → the shared designed states (roadmap #6). */
export const ASK_LIMIT_KIND = { limit: 'ask_all', mylimit: 'ask_mine', llm_cap: 'ask_all', paused: 'ask_paused', offline: 'ask_offline', error: 'ask_error' };

/** A state that stands in for the answer: error, offline, limit, paused, live only. Text only. now: for the reset line. */
export function askStateHtml(kind, now = Date.now()) {
  if (kind === 'live') return `<div class="askturn askai askstate"><p class="askstrong">${askEsc(ASK_COPY.live[0])}</p><p class="asknote">${askEsc(ASK_COPY.live[1])}</p></div>`;
  // HF-403: a failed answer (the AI or the connection) stands in the reply's place with a small Try again,
  // which sends the last words once more (askAgain). A limit or a pause has none: trying again can't help.
  const st = limitState(ASK_LIMIT_KIND[kind] || 'ask_error', { now });
  return `<div class="askturn askai askstate">${limitStateHtml(st, { cls: 'lstate-chat', retryAttr: 'class="btn sm ghost askagain" data-askact="again"' })}</div>`;
}

/**
 * UX-4 (M19, L13): every proposal has the same tapped answer: "Yes, …" (the words code made from what it runs) and
 * "Not now". A date proposal has them on its calendar; every other one (a place, a cabin, a replacement, a re-check) here.
 */
export function askYesHtml(t, state) {
  if (!state.one || state.pending || !t || t.role !== 'itinera' || !t.proposal || !t.proposal.id || t.widget === 'datesprop') return '';
  const yes = String(t.proposal.yes || 'Yes').slice(0, 40);
  return `<div class="askchoices askyes" role="group" aria-label="Your answer"><button type="button" class="btn sm" data-askyes="${askEsc(yes)}" data-paid="the search">${askEsc(yes)} →</button><button type="button" class="btn sm ghost" data-asknot="1">${askEsc(ASK_COPY.notNow)}</button></div>`;
}

/** The conversation: the traveler's words right, the replies left, then the waiting line or a state. */
export function askLogHtml(state) {
  const turns = state.turns || [];
  // One page: the last turn may carry a component (a trip-check question, the theme picker), mounted by the page.
  const rows = turns.map((t, i) => (t.role === 'traveler' ? `<div class="askturn askme"><p>${askEsc(t.text)}</p></div>` : `${askReplyHtml(t, i > 0 && turns[i - 1].role === 'itinera' ? '' : state.avatar || '')}${t.widget && i === turns.length - 1 && !state.pending ? `<div class="opqw" data-opqw="${askEsc(t.widget)}"></div>` : ''}${Array.isArray(t.choices) && t.choices.length && i === turns.length - 1 && !state.pending ? `<div class="askchoices" role="group" aria-label="Your answer">${t.choices.map((c) => `<button type="button" class="btn sm ghost askchoice" data-askchoice="${askEsc(c)}">${askEsc(c)}</button>`).join('')}</div>` : ''}${i === turns.length - 1 ? askYesHtml(t, state) : ''}`)).join('');
  const intro = !turns.length && !state.status && !state.noIntro ? `<p class="askintro">${askEsc(ASK_COPY.empty)}</p>` : '';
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
  // One page: a question's turn carries its options in words for the model (the page shows them as a component).
  const parts = t.ctx || (t.parts || []).map((p) => p.text).join(' ');
  const did = (t.actions || []).map((a) => a.what).filter(Boolean);
  return `${parts}${did.length ? ` [done: ${did.join('; ')}]` : ''}${t.proposal ? ` [proposed a new search: ${(t.proposal.chips || []).join('; ')}]` : ''}${t.confirm ? ` [asked them to confirm: ${t.confirm.what}]` : ''}`;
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
    // One page: the trip check as it stands (open questions, answered fields), so nothing answered is asked again.
    ...(c.tripCheck ? { trip_check: c.tripCheck } : {}),
    ...(c.searching ? { searching: true } : {}),
    // One page: where the page is (its state, the trip a start-over left, saved trips, the open hotel step).
    ...(c.view ? { view: c.view } : {}),
    changes: (changes || []).slice(-6).map((x) => ({ when: x.when, what: x.what, kind: x.kind, run_id: x.run_id || '', from_run: x.from_run || '' })),
    turns: turns.slice(-ASK_SEND).map((t) => ({ role: t.role, text: askTurnText(t).slice(0, 600) })),
    // North-star #7: the turns before those (a trip reopened later, a long chat), summed up in one short line.
    ...(turns.length > ASK_SEND ? { earlier: askEarlier(turns.slice(0, -ASK_SEND)) } : {}),
    // Only the previous reply's proposal can be run (the server checks it).
    last_proposal_id: last && last.role === 'itinera' && last.proposal ? last.proposal.id : '',
    // One page: only the previous reply's question can be confirmed (act on a {confirm} control; the server checks it).
    ...(last && last.role === 'itinera' && last.confirm ? { last_confirm_id: last.confirm.id } : {}),
    message,
    today,
  };
}

/** The status a refused answer shows. */
export function askStatusFor(res) {
  if (!res || res.offline) return 'offline';
  const r = res.body && res.body.reason;
  if (r === 'ask_limit') return res.body.scope === 'person' ? 'mylimit' : 'limit';
  if (r === 'llm_cap') return 'llm_cap';
  if (r === 'paused' || r === 'unavailable') return 'paused';
  return 'error';
}

/** Where the thread is kept: per run, or 'home' before there is one. */
export const askKey = (runId) => `itinera.ask.${runId || 'home'}`;
const askRunOf = (key) => { const m = /^itinera\.ask\.([0-9a-f-]{36})$/.exec(key || ''); return m ? m[1] : null; };

/**
 * North-star #7: the conversation before the turns sent in full, as one short line the page makes
 * (no model call): what the traveler said (their first words, what the trip is, always stay) and what
 * was done or proposed. At most ASK_EARLIER_MAX characters. '' when there is nothing to say.
 */
export function askEarlier(turns) {
  const said = [];
  const done = [];
  for (const t of turns || []) {
    if (!t) continue;
    if (t.role === 'traveler') {
      const w = String(t.text || '').replace(/\s+/g, ' ').trim();
      if (w) said.push(w.length > 140 ? `${w.slice(0, 139)}…` : w);
      continue;
    }
    for (const a of t.actions || []) if (a && a.what) done.push(String(a.what).replace(/\s+/g, ' ').slice(0, 80));
    if (t.proposal && (t.proposal.chips || []).length) done.push(`proposed ${t.proposal.chips.slice(0, 3).join('; ')}`.slice(0, 120));
  }
  if (!said.length && !done.length) return '';
  const line = (s, d) => `${turns.length} earlier messages.${s.length ? ` They said: ${s.map((w) => `"${w}"`).join(' · ')}.` : ''}${d.length ? ` Done: ${d.join('; ')}.` : ''}`;
  let s = said;
  let d = done.slice(-8);
  let text = line(s, d);
  while (text.length > ASK_EARLIER_MAX && s.length > 2) { s = [s[0], ...s.slice(2)]; text = line(s, d); }
  while (text.length > ASK_EARLIER_MAX && d.length > 1) { d = d.slice(1); text = line(s, d); }
  return text.slice(0, ASK_EARLIER_MAX);
}

/** Text as the store keeps it (lib/chat-thread.ts tidies it the same way). */
const askClip = (v, max = ASK_TEXT_MAX) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, max) : '');

/**
 * North-star #7: the thread as the store keeps it: only what the traveler saw (their words, the replies
 * with their source labels, the search's finished lines, what was done in words). No proposal or
 * confirmation ids, no page refs, no components; the last ASK_KEEP turns.
 */
export function askStoredTurns(turns) {
  const out = [];
  for (const t of askSettled((turns || []).filter(Boolean))) {
    if (t.role === 'traveler') { const text = askClip(t.text); if (text) out.push({ role: 'traveler', text }); continue; }
    // The opener of a reopened trip ("Prices checked 2 h ago") is said fresh each time, never kept.
    if (t.role !== 'itinera' || t.opener) continue;
    const parts = (t.parts || []).slice(0, 8).map((p) => ({ text: askClip(p && p.text), source: String((p && p.source) || 'missing'), ...(p && p.stage ? { stage: String(p.stage) } : {}), ...(p && /^https?:\/\//i.test(String(p.href || '')) ? { href: String(p.href) } : {}) })).filter((p) => p.text);
    if (!parts.length) continue;
    const kept = { role: 'itinera', parts };
    const did = (t.actions || []).filter((a) => a && a.what).slice(0, 8).map((a) => ({ type: String(a.type || ''), what: askClip(a.what, 120) }));
    if (did.length) kept.actions = did;
    const chips = t.proposal && Array.isArray(t.proposal.chips) ? t.proposal.chips.slice(0, 8).map((c) => askClip(String(c), 80)).filter(Boolean) : [];
    if (chips.length) kept.proposal = { chips };
    if (t.confirm && t.confirm.what) kept.confirm = { what: askClip(t.confirm.what, 160) };
    if (t.ctx) kept.ctx = askClip(t.ctx);
    if (t.prog) kept.prog = 'done';
    out.push(kept);
  }
  return out.slice(-ASK_KEEP);
}

/** The store's thread back as the page's turns (drawn as it was; an old proposal or question can't be answered by id any more). */
export function askFromStore(turns) {
  return (Array.isArray(turns) ? turns : [])
    .filter((t) => t && (t.role === 'traveler' ? typeof t.text === 'string' && t.text : t.role === 'itinera' && Array.isArray(t.parts) && t.parts.length))
    .slice(-ASK_KEEP)
    .map((t) => (t.role === 'traveler' ? { role: 'traveler', text: t.text } : {
      role: 'itinera',
      parts: t.parts.map((p) => ({ text: String(p.text || ''), source: String(p.source || 'missing'), ...(p.stage ? { stage: String(p.stage) } : {}), ...(p.href ? { href: String(p.href) } : {}) })),
      actions: Array.isArray(t.actions) ? t.actions.map((a) => ({ type: String(a.type || ''), what: String(a.what || '') })) : [],
      proposal: t.proposal && Array.isArray(t.proposal.chips) ? { id: '', chips: t.proposal.chips.map(String) } : null,
      ...(t.confirm && t.confirm.what ? { confirm: { id: '', what: String(t.confirm.what) } } : {}),
      ...(t.ctx ? { ctx: String(t.ctx) } : {}),
      ...(t.prog ? { prog: 'done' } : {}),
    }));
}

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
    // Approved backlog 5: the card's trade-off line in full ("+$106 · 4 h 15 m less travel"), so the chat can
    // say why one costs more; the cheapest card's line is empty.
    const tr = el.querySelector && el.querySelector('.mtrade');
    const trade = tr ? askText(tr).slice(0, 120) : '';
    if (trade) item.trade = trade;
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

const ASK = { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', opener: null, undo: new Map(), token: 0, raf: 0, one: false, sheet: false, avatar: '', prog: null, ...askKeepState() };
/** North-star #7: what is waiting to be kept (one trip at a time), what each trip has in the store, the reads in flight. */
function askKeepState() {
  return { keep: null, keepTimer: 0, kept: new Map(), pulls: new Map(), pulled: new Map(), noKeep: new Set(), base: null };
}
const askStore = () => { try { return window.sessionStorage; } catch { return null; } };
const askById = (id) => document.getElementById(id);
const askDocked = () => (window.innerWidth || 0) >= ASK_DOCK_MIN;
const ASK_FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function askLoad(store, key) {
  try { const v = JSON.parse(store.getItem(key) || '[]'); return Array.isArray(v) ? askSettled(v.slice(-ASK_KEEP)) : []; } catch { return []; }
}

/**
 * North-star #6, part 2: a thread read back from the tab has no search running, so a progress turn
 * left live (a reload mid-search) keeps only its finished lines; one with none left goes.
 */
function askSettled(turns) {
  const out = [];
  for (const t of turns) {
    if (!t || t.prog !== 'live') { out.push(t); continue; }
    const parts = (t.parts || []).filter((p) => !p.live && p.stage !== 'head').map(({ live, ...p }) => p);
    if (parts.length) out.push({ ...t, prog: 'done', parts });
  }
  return out;
}
/** The tab's copy; its time of change (`<key>.at`) moves only when the words do (the newer copy wins on reopening, #7). */
function askSave(store, key, turns, at) {
  try {
    const v = JSON.stringify(turns.slice(-ASK_KEEP));
    if (store.getItem(key) === v && at === undefined) return;
    store.setItem(key, v);
    store.setItem(`${key}.at`, String(at === undefined ? Date.now() : at));
  } catch { /* full or blocked: the thread stays in memory */ }
}
function askTabAt(store, key) {
  try { return Number(store && store.getItem(`${key}.at`)) || 0; } catch { return 0; }
}

/** Tests only: forget the panel, so the next startAsk() draws it into a fresh page. Returns the state. */
export function askReset() {
  if (ASK.keepTimer) clearTimeout(ASK.keepTimer);
  Object.assign(ASK, { started: false, open: false, live: false, backend: null, hooks: null, key: null, turns: [], pending: false, status: '', opener: null, undo: new Map(), token: 0, raf: 0, one: false, sheet: false, avatar: '', prog: null, ...askKeepState() });
  return ASK;
}

// ---- North-star #7: the conversation kept with its trip (the store) ---------------------------------

const askCanKeep = () => ASK.one && ASK.live && Boolean(ASK.backend) && typeof ASK.backend.saveChat === 'function';
const askWait = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t && t.unref) t.unref(); });

/**
 * After every change: the trip's conversation is kept in the store a moment after the turn settles
 * (one write per settled turn, not per progress tick). A trip read from the store holds its save until
 * that read is in (so it never overwrites what another device kept). Another trip's words still waiting
 * go first (start over, another trip opening).
 */
function askRemember() {
  if (!askCanKeep()) return;
  const run = askRunOf(ASK.key);
  if (ASK.keep && ASK.keep.run !== run) askFlush();
  if (!run || ASK.noKeep.has(run)) return;
  const turns = askStoredTurns(ASK.turns);
  const body = JSON.stringify(turns);
  if (!turns.length || ASK.kept.get(run) === body) { if (ASK.keep) { clearTimeout(ASK.keepTimer); ASK.keepTimer = 0; ASK.keep = null; } return; }
  ASK.keep = { run, turns, body, at: askTabAt(askStore(), ASK.key) || Date.now() };
  if (ASK.keepTimer) clearTimeout(ASK.keepTimer);
  ASK.keepTimer = ASK.pulls.has(run) ? 0 : setTimeout(() => { askFlush(); }, ASK_TIMING.saveMs);
}

/** Keep what is waiting now (keepalive when the page is closing). */
export function askFlush(o = {}) {
  if (ASK.keepTimer) clearTimeout(ASK.keepTimer);
  ASK.keepTimer = 0;
  const k = ASK.keep;
  ASK.keep = null;
  if (!k || !askCanKeep()) return Promise.resolve(false);
  return askPut(ASK.backend, k, o);
}

/** One save, retried once; a failure never reaches the chat (it stays in the tab, and the console says so). */
async function askPut(backend, k, o = {}) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let r = null;
    try { r = await backend.saveChat(k.run, { turns: k.turns, at: k.at }, o.keepalive ? { keepalive: true } : {}); } catch { r = null; }
    if (r && r.ok) { if (ASK.backend === backend) ASK.kept.set(k.run, k.body); return true; }
    // Not this traveler's to keep, or no such trip: a second try would get the same answer.
    if ((r && [400, 401, 403, 404, 413].includes(r.status)) || o.keepalive || attempt === 2) break;
    await askWait(ASK_TIMING.retryMs);
  }
  try { console.warn('[ask] the conversation was not kept with the trip (it stays in this tab)'); } catch { /* no console */ }
  return false;
}

/**
 * A saved trip is opening: read the traveler's own conversation about it from the store, beside the trip
 * (at most ASK_TIMING.pullMs: the trip never waits longer). → { turns, at } | null. Never rejects.
 */
export function askPull(runId) {
  if (!ASK.started || !runId || !askCanKeep() || typeof ASK.backend.loadChat !== 'function') return Promise.resolve(null);
  if (ASK.pulls.has(runId)) return ASK.pulls.get(runId);
  const backend = ASK.backend;
  let timer = 0;
  const late = new Promise((r) => { timer = setTimeout(() => r(null), ASK_TIMING.pullMs); if (timer && timer.unref) timer.unref(); });
  const p = Promise.race([Promise.resolve().then(() => backend.loadChat(runId)).catch(() => null), late]).then((r) => {
    clearTimeout(timer);
    const got = r && r.ok && Array.isArray(r.turns) ? { turns: askFromStore(r.turns), at: Number(r.at) || 0 } : null;
    if (ASK.backend !== backend) return got;
    ASK.pulls.delete(runId);
    ASK.pulled.set(runId, got);
    // Unknown (offline, refused, too slow): this page never overwrites what the store may have for it.
    if (!got) ASK.noKeep.add(runId);
    else ASK.kept.set(runId, JSON.stringify(askStoredTurns(got.turns)));
    if (ASK.keep && ASK.keep.run === runId && !ASK.keepTimer) { if (got) ASK.keepTimer = setTimeout(() => { askFlush(); }, ASK_TIMING.saveMs); else ASK.keep = null; }
    return got;
  });
  ASK.pulls.set(runId, p);
  return p;
}

/**
 * A saved trip opened (Your trips, its link, a reload, another device): its own conversation, drawn as
 * it was (no model call), from the newer of this tab's copy and the store's (askPull, read just before).
 * When askThreadFor moved here first ("open my Lisbon trip"), that latest exchange stays after it.
 * → true when there is a conversation to show (then the page says no opener line).
 */
export function askOpenThread(runId) {
  if (!ASK.started || !runId) return false;
  const key = askKey(runId);
  const store = askStore();
  const kept = store ? askLoad(store, key) : [];
  const pulled = ASK.pulled.get(runId) || null;
  ASK.pulled.delete(runId);
  const newer = Boolean(pulled && pulled.turns.length && pulled.at > askTabAt(store, key));
  const own = newer ? pulled.turns : kept;
  const carry = ASK.key === key && ASK.base && ASK.base.key === key ? ASK.turns.slice(ASK.base.n) : [];
  ASK.prog = null;
  askSwapChanges(ASK.key, key); // UX-2 (H7): only this trip's changes go with its conversation
  ASK.key = key;
  ASK.turns = [...own, ...carry].slice(-ASK_KEEP);
  ASK.base = { key, n: Math.max(0, ASK.turns.length - carry.length) };
  ASK.status = '';
  if (newer && store) askSave(store, key, own, pulled.at); // the tab takes the store's copy, at its time
  if (ASK.turns.length) askSaveNow();
  askDraw();
  return ASK.turns.length > 0;
}

/**
 * Home (or start over) while a search ran: when it finishes, the conversation that led to it becomes that
 * trip's own (the tab and the store), unless the trip already has one here.
 */
export function askKeepThread(runId, turns) {
  if (!ASK.started || !runId || !Array.isArray(turns) || !turns.length) return;
  const store = askStore();
  const key = askKey(runId);
  if (!store || askLoad(store, key).length) return;
  const settled = askSettled(turns).map(({ widget, ...t }) => t);
  if (!settled.length) return;
  askSave(store, key, settled);
  const st = askStoredTurns(settled);
  if (askCanKeep() && st.length && !ASK.noKeep.has(runId)) askPut(ASK.backend, { run: runId, turns: st, body: JSON.stringify(st), at: askTabAt(store, key) || Date.now() });
}

/** Signing out: what is waiting is kept, then this tab forgets every conversation (the next person starts clean). */
function askForgetTab() {
  askFlush({ keepalive: true });
  const store = askStore();
  if (!store) return;
  try {
    const keys = [];
    for (let i = 0; i < store.length; i += 1) { const k = store.key(i); if (k && k.startsWith('itinera.ask.')) keys.push(k); }
    for (const k of keys) store.removeItem(k);
  } catch { /* blocked storage */ }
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
  panel.addEventListener('click', askAgainClick);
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
  if (ASK.one) {
    if (log) {
      log.innerHTML = askLogHtml({ ...ASK, noIntro: true });
      const w = log.querySelector('[data-opqw]');
      if (w && ASK.hooks.mountWidget) ASK.hooks.mountWidget(w, w.getAttribute('data-opqw'));
    }
    askStripDraw(); askScrollEnd(); askPlaceOne(); return;
  }
  if (log && ASK.live) log.innerHTML = askLogHtml(ASK);
  askScrollEnd();
}

function askSaveNow() {
  const store = askStore();
  if (store && ASK.key) askSave(store, ASK.key, ASK.turns);
  askRemember();
}

/** The changes made from the chat on this trip (newest last), kept in the tab. */
function askChanges() {
  try { const v = JSON.parse(window.sessionStorage.getItem(ASK_CHANGES_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function askKeepChanges(list) {
  try { window.sessionStorage.setItem(ASK_CHANGES_KEY, JSON.stringify(list.slice(-6))); } catch { /* the list is a nicety */ }
}
/**
 * UX-2 (H7): the chat's changes belong to one trip's conversation. When the conversation moves to another trip
 * (a fresh start, a saved trip opened, back to the trip left), the list it leaves is kept with that conversation
 * and the one it moves to comes back (none for a new trip): the model never hears another trip's changes
 * (live: a new 2-city trip was told "Earlier you already tried the week after", from the Lisbon trip before).
 * A conversation that follows onto a new run of the same trip (a new search) keeps its list, so undo still works.
 */
function askSwapChanges(from, to) {
  if (from === to || !from) return; // the first route after a reload keeps the tab's list (undo works after a reload)
  try {
    const store = window.sessionStorage;
    if (from) store.setItem(`${ASK_CHANGES_KEY}:${from}`, JSON.stringify(askChanges()));
    const back = to ? store.getItem(`${ASK_CHANGES_KEY}:${to}`) : null;
    store.setItem(ASK_CHANGES_KEY, back || '[]');
  } catch { /* the list is a nicety */ }
}

/**
 * Apply the reply's actions with the page's own code. The chat's changes are a stack in the tab
 * (newest last): each free change keeps what was there before it (plain data, so undo also works
 * after a reload), and a new search keeps the run it came from, so undo reopens that run from the
 * store (no search). Undo takes the top entry off and puts it back.
 */
async function askApply(actions, c) {
  let list = askChanges();
  const notes = [];
  for (const a of actions || []) {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const keep = (kind, was, extra = {}) => {
      if (typeof was === 'function') ASK.undo.set(id, was); // a page that hands back a function (older hooks)
      else if (!was) return; // nothing changed on the page, so nothing to undo
      list.push({ id, when: new Date().toISOString(), what: String(a.what || '').slice(0, 100), kind, run_id: c.runId || '', ...(was && typeof was === 'object' ? { revert: was } : {}), ...extra });
    };
    if (a.type === 'filter' && a.view) keep('filter', ASK.hooks.applyView(a.view));
    else if (a.type === 'choose' && a.id) keep('swap', ASK.hooks.choose(a.kind, a.id));
    else if (a.type === 'brief' && a.ops) keep('trip', a.guessed ? ASK.hooks.applyOps(a.ops, true) : ASK.hooks.applyOps(a.ops));
    // The one page (ITINERA_ONE_PAGE): an arrangement of the view (its undo is a function), and "share this".
    else if (a.type === 'show' && a.steps && ASK.hooks.show) keep('view', ASK.hooks.show(a.steps));
    // Approved item 6: a card grid (or the plan's parts) arranged as the traveler asked; its undo is a function.
    else if (a.type === 'arrange' && a.scope && ASK.hooks.arrange) keep('view', ASK.hooks.arrange(a));
    else if (a.type === 'share' && ASK.hooks.share) { const t = ASK.hooks.share(a.as || 'link'); if (t) notes.push(t); }
    // One page: go_to moves the page (its undo is a function, and plain data for after a reload).
    // "Back to my results" after a fresh start takes that start off the stack instead of adding a move.
    else if (a.type === 'go' && ASK.hooks.go) {
      askKeepChanges(list);
      const key0 = ASK.key;
      const r = ASK.hooks.go(a.place, a.view || '', Number.isInteger(a.back) ? { back: a.back } : {}) || {};
      if (ASK.key !== key0) list = askChanges(); // UX-2 (H7): the page moved to another trip's conversation
      if (r.note) notes.push(r.note);
      if (r.back) {
        let i = list.length - 1;
        while (i >= 0 && list[i].go !== 'start') i -= 1;
        if (i >= 0) { ASK.undo.delete(list[i].id); list.splice(i, 1); }
      } else if (r.undo) keep('view', r.undo, { go: a.place, ...(r.revert ? { revert: r.revert } : {}) });
      // A saved trip opening from the store: the next move of this reply waits until it is on the page.
      if (r.ready && typeof r.ready.then === 'function') { askKeepChanges(list); try { await r.ready; } catch { /* the trip says why */ } list = askChanges(); }
    }
    // Anything else on the page (act): the page presses the control itself; a paid press is undone by reopening the run before it.
    else if (a.type === 'act' && ASK.hooks.act) {
      const r = ASK.hooks.act(a.steps || [], { paid: a.paid === true, confirmed: a.confirmed === true, external: a.external === true }) || {};
      for (const n of r.notes || []) notes.push(n);
      if (a.paid) keep('brief', true, { from_run: c.runId || '' });
      else if (r.undo) keep('view', r.undo, r.revert ? { revert: r.revert } : {});
    }
    else if (a.type === 'plan' && ASK.hooks.plan) ASK.hooks.plan(a.agreed || '', a.ready === true, typeof a.idea === 'string' ? a.idea : '', { places: Array.isArray(a.places) ? a.places.filter((x) => typeof x === 'string') : [], fresh: a.fresh === true });
    // DISCOVER-1: places for their words, drawn as versions on the board (free; a pick fills the brief).
    else if (a.type === 'discover' && a.ideas && ASK.hooks.discover) ASK.hooks.discover(a.ideas);
    // DEMO-1: the home they confirmed or said, kept per user (the server already saved it).
    else if (a.type === 'home' && ASK.hooks.home) ASK.hooks.home({ city: a.city, name: a.name });
    // PROFILE-1: a profile change they said yes to (the server already saved it): the page reads it again.
    else if (a.type === 'profile' && ASK.hooks.profile) ASK.hooks.profile();
    // Compare plans (#97): versions of the trip (add after the typed yes; side by side, close, choose, drop are free).
    else if (a.type === 'versions' && ASK.hooks.versions) {
      let r = ASK.hooks.versions(a) || {};
      if (r && typeof r.then === 'function') { try { r = (await r) || {}; } catch { r = {}; } }
      if (r.note) notes.push(r.note);
      if (r.undo) keep('view', r.undo, r.revert ? { revert: r.revert } : {});
    }
    else if (a.type === 'search' && a.ops) { keep('brief', true, { from_run: c.runId || '' }); askKeepChanges(list); ASK.hooks.searchWith(a.ops, a.what, a.recheck === true); }
    // CABIN-2: another cabin on the flights named, as the page's cabin control does (fare checks only after their yes).
    else if (a.type === 'cabin' && a.cabin && ASK.hooks.cabin) {
      // UX-4 (Kamal, live: the yes came back and nothing was checked, with no word): the page's line always comes, and a
      // check that doesn't answer in time is said as still running, never as done.
      let r = null;
      const name = String(a.cabin).replace(/_/g, ' ');
      let t = 0;
      try { r = await Promise.race([ASK.hooks.cabin(a), new Promise((res) => { t = setTimeout(() => res({ note: `The ${name} check is still running; its prices show on the flights when they arrive.` }), ASK_CABIN_WAIT_MS); })]); } catch { r = { note: `The ${name} check didn't run, so nothing was checked. Ask me to try again.` }; }
      clearTimeout(t);
      if (r && r.note) notes.push(r.note);
    }
    else if (a.type === 'undo') {
      const last = list.pop();
      if (!last) continue;
      const fn = ASK.undo.get(last.id);
      askKeepChanges(list);
      const key0 = ASK.key;
      if (fn) { fn(); ASK.undo.delete(last.id); }
      else if (last.kind === 'brief' && last.from_run) ASK.hooks.reopenRun(last.from_run);
      else if (ASK.hooks.revert) ASK.hooks.revert(last);
      if (ASK.key !== key0) list = askChanges(); // UX-2 (H7): undoing a fresh start brings back that trip's own list
    }
  }
  askKeepChanges(list);
  return notes;
}

/** Today in the traveler's own calendar (YYYY-MM-DD). */
function askToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The page as drawn now: its digest, the one page's arrangement, and every control act can press (#94). */
function askPageNow() {
  let page = null;
  try { page = askPageDigest(document.getElementById('app'), window.innerHeight || 800); } catch { page = null; }
  if (ASK.one && ASK.hooks.arrangement) { const a = ASK.hooks.arrangement(); if (a) page = { ...(page || { sections: [], in_view: null }), arrangement: a }; }
  if (ASK.one) {
    try {
      const layout = Boolean(document.documentElement.getClientRects && document.documentElement.getClientRects().length);
      const controls = pageControls(document, { layout, vh: window.innerHeight || 800, origin: location.origin }).list;
      if (controls.length) page = { ...(page || { sections: [], in_view: null }), controls };
    } catch { /* the other tools still work */ }
  }
  return page;
}

/**
 * Roadmap 13: the reply's words, said once by the page's polite live region (#announce): its text parts only, cut at
 * 400 characters so a long answer is not read twice over (the full reply stays in the conversation).
 */
export function askReplySpeech(parts) {
  const text = (Array.isArray(parts) ? parts : []).filter((p) => p && p.source !== 'note' && typeof p.text === 'string').map((p) => p.text.trim()).filter(Boolean).join(' ');
  return text.length > 400 ? `${text.slice(0, 397).replace(/\s+\S*$/, '')}…` : text;
}
function askSpeak(text) {
  const el = typeof document !== 'undefined' && document.getElementById ? document.getElementById('announce') : null;
  if (!el || !text) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 50);
}
function askAnnounce(parts) {
  const text = askReplySpeech(parts);
  if (text) askSpeak(`Itinera: ${text}`);
}

/** A reply: its turn in the conversation, its actions applied by the page. → what is left to do on the page it moved to ('' = nothing). */
async function askTakeReply(b, c, message) {
  const turn = { role: 'itinera', parts: b.parts || [], actions: (b.actions || []).map((a) => ({ type: a.type, what: a.what })), proposal: b.proposal || null, ...(b.confirm ? { confirm: b.confirm } : {}) };
  // UX-2 (Kamal: "AI opens a calendar for user to visualize the dates"): a proposal that moves the dates shows them on a
  // calendar under the reply (the page's own component), where the traveler can adjust them before the yes.
  if (ASK.one && b.proposal && b.proposal.dates && ASK.hooks.mountWidget) turn.widget = 'datesprop';
  // UX-2 (Kamal: compare places): a choice the reply asks ("Compare" / "Replace") as reply buttons under it.
  if (ASK.one && Array.isArray(b.choices) && b.choices.length) turn.choices = b.choices.slice(0, 3).map((x) => String(x).slice(0, 24));
  // UX-4 (H14): the place a Compare / Replace question is about (its buttons act on it in code).
  if (ASK.one && turn.choices && b.place_ask && typeof b.place_ask === 'object') turn.place = b.place_ask;
  ASK.turns.push(turn);
  askSaveNow();
  if (ASK.open || ASK.one) askDraw();
  askAnnounce(turn.parts); // roadmap 13: a screen reader hears the reply once (the log redraws, so it is not a live region)
  // STUCK-2: a reply that proposes a new search or runs one answers the page's stuck question (no flights, a failed
  // search): its notice, buttons and popup go (before this reply's own popup, if any).
  if (ASK.one && ASK.hooks.stuckDone && (b.proposal || (b.actions || []).some((x) => x && (x.type === 'search' || x.type === 'versions')))) ASK.hooks.stuckDone();
  askPopReply(turn, b); // ASK-1: the AI said this question is big
  const notes = await askApply(b.actions, c);
  // Compare plans (#97): the code-made line under a versions proposal ("2 new searches · 96 left today").
  if (ASK.one && b.proposal && typeof b.proposal.note === 'string' && b.proposal.note) notes.push(b.proposal.note);
  if (ASK.one) {
    if (notes.length) { turn.parts = [...turn.parts, ...notes.map((t) => (t && typeof t === 'object' ? { text: String(t.text || ''), href: String(t.link || ''), source: 'note' } : { text: t, source: 'note' }))]; askSaveNow(); askDraw(); }
    ASK.hooks.afterReply(b.actions || [], message, b.heard || '');
  }
  const go = (b.actions || []).find((a) => a.type === 'go' && typeof a.then === 'string' && a.then.trim());
  return go ? go.then.trim().slice(0, 160) : '';
}

/** #94: once the page has moved, the model finishes what the traveler asked, with the new page's controls (no new traveler turn). */
async function askContinue(message, then) {
  if (!ASK.live) return;
  const c = ASK.hooks.ctx();
  ASK.pending = true;
  askDraw();
  const token = ++ASK.token;
  let res;
  try { res = await ASK.backend.ask({ ...askRequest(c, ASK.turns, message, askChanges(), askToday(), askPageNow()), continuing: then }); } catch { res = null; }
  if (token !== ASK.token) return;
  ASK.pending = false;
  if (!res || !res.ok) { askDraw(); return; }
  await askTakeReply(res.body || {}, c, message); // no further continuation: one per message
}

/** HF-403: Try again under a failed answer sends the traveler's last words once more (no second history entry). */
function askAgain() {
  const last = ASK.turns[ASK.turns.length - 1];
  if (ASK.pending || !ASK.status || !last || last.role !== 'traveler' || !last.text) return;
  askSend(last.text);
}
function askAgainClick(e) {
  const t = e.target && e.target.closest ? e.target.closest('[data-askact="again"]') : null;
  if (t) { e.preventDefault(); askAgain(); return; }
  // UX-4 (M19): a proposal's tapped yes, or "Not now" (code: nothing changes, no model call).
  const y = e.target && e.target.closest ? e.target.closest('[data-askyes]') : null;
  if (y && !ASK.pending) { e.preventDefault(); if (ASK.hooks && ASK.hooks.tapYes) ASK.hooks.tapYes(); askTapYes(y.getAttribute('data-askyes')); return; }
  const n = e.target && e.target.closest ? e.target.closest('[data-asknot]') : null;
  if (n && !ASK.pending) { e.preventDefault(); askNotNow(); return; }
  // UX-2: a reply button ("Compare" / "Replace") is the traveler's answer, said in their words. UX-4 (H14): under a
  // place question the two buttons act in code on the place it asked about (never the bare word to the model).
  const c = e.target && e.target.closest ? e.target.closest('[data-askchoice]') : null;
  if (c && !ASK.pending) {
    e.preventDefault();
    askAnswerChoice(c.getAttribute('data-askchoice'));
  }
}

/** A reply button tapped (under the reply, or in ASK-1's popup): the traveler's answer, in their words. */
function askAnswerChoice(word) {
  if (ASK.pending) return;
  const last = ASK.turns[ASK.turns.length - 1];
  const kind = String(word || '').toLowerCase();
  if (last && last.role === 'itinera' && last.place && (kind === 'compare' || kind === 'replace')) { const place = last.place; delete last.place; askSend(word, { tap_place: { choice: kind, place } }); return; }
  askSend(word);
}

/**
 * ASK-1: a reply the AI marked ask_as: popup also opens the page's popup (the reply stays in the chat): its words, its
 * reply buttons or the proposal's "Yes, …" / "Not now", and an answer in their words; each goes the chat's own way.
 */
function askPopReply(turn, b) {
  if (!ASK.one || !b || b.ask_as !== 'popup' || !ASK.hooks || !ASK.hooks.popup) return;
  const lead = (turn.parts || []).map((p) => String(p.text || '')).join(' ').trim();
  if (!lead) return;
  const yes = turn.proposal && turn.proposal.id && turn.widget !== 'datesprop' ? String(turn.proposal.yes || 'Yes').slice(0, 40) : '';
  const options = yes ? [{ label: yes }, { label: ASK_COPY.notNow }] : (turn.choices || []).map((c) => ({ label: c }));
  ASK.hooks.popup({
    key: `r:${ASK.turns.indexOf(turn)}:${lead.slice(0, 40)}`,
    title: '',
    lead,
    options,
    onPick: (i, label) => {
      if (yes) { if (i === 0) { if (ASK.hooks.tapYes) ASK.hooks.tapYes(); askTapYes(yes); } else askNotNow(); return; }
      askAnswerChoice(label);
    },
    onWords: (w) => askSend(w),
  });
}

/** resend: words sent for the traveler (Try again, a tapped reply); extra: what goes with them (UX-2: tap_yes). */
async function askSend(resend, extra = null) {
  if (ASK.pending || (!ASK.live && !ASK.one)) return;
  const input = askById('askIn');
  const typed = String((input && input.value) || '').trim();
  const message = typeof resend === 'string' ? resend : typed;
  if (!message) return;
  // Try again leaves anything new the traveler typed in the box (the box held the same words, or nothing).
  const clearBox = !(typeof resend === 'string' && typed && typed !== message);
  // One page: the first words are the trip (the page reads them); without Ask, an answer is read with the trip.
  // One page: with Ask live, every message (the first words too) goes to the model, which decides what
  // the traveler wants now (Kamal: a question is answered, a trip is planned only when asked). Without
  // Ask, the page reads the words as the trip, as before.
  if (ASK.one && (ASK.hooks.intercept(message, ASK.live) || (!ASK.live && ASK.hooks.fallback(message)))) {
    ASK.turns.push({ role: 'traveler', text: message });
    if (input && clearBox) { input.value = ''; askGrow(input); }
    ASK.status = '';
    askSaveNow();
    askDraw();
    return;
  }
  if (!ASK.live) return;
  const c = ASK.hooks.ctx();
  // A retry after an error sends the same words again without a second history entry.
  const retry = ASK.status && ASK.turns.length && ASK.turns[ASK.turns.length - 1].role === 'traveler' && ASK.turns[ASK.turns.length - 1].text === message;
  if (!retry) ASK.turns.push({ role: 'traveler', text: message });
  if (input && clearBox) { input.value = ''; askGrow(input); }
  ASK.pending = true;
  ASK.status = '';
  ASK.waiting = ASK.one && ASK.hooks.waitLine ? ASK.hooks.waitLine() : ''; // CHAT-SPEED: never the last message's label
  askDraw();
  const token = ++ASK.token;
  const prior = ASK.turns.slice(0, -1);
  // Compare plans (#97): an answer to a versions proposal: the page draws its tiles at the typed answer (input, so
  // nothing shifts later); a yes makes them searches, any other reply takes them away.
  // (CABIN-2: a cabin proposal has its own count line, but no tiles.)
  const lastProposal = ASK.one && ASK.hooks.reserve && !retry && prior.length && prior[prior.length - 1].role === 'itinera' ? prior[prior.length - 1].proposal : null;
  const asked = lastProposal && lastProposal.kind !== 'cabin' ? lastProposal : null;
  if (asked && asked.note) ASK.hooks.reserve(asked);
  const unreserve = () => { if (asked && asked.note && ASK.hooks.unreserve) ASK.hooks.unreserve(); };
  let res;
  // CHAT-SPEED (roadmap 9): what the chosen tool is doing replies at once ("Preparing the change…"), before the answer.
  const progress = (label) => { if (token === ASK.token && ASK.pending && label) { ASK.waiting = label; askDraw(); } };
  try { res = await ASK.backend.ask({ ...askRequest(c, prior, message, askChanges(), askToday(), askPageNow()), ...(extra || {}) }, progress); } catch { res = { offline: true }; }
  if (token !== ASK.token) { unreserve(); return; }
  ASK.pending = false;
  if (res && res.ok) {
    const then = await askTakeReply(res.body || {}, c, message);
    unreserve();
    // #94: the model moved the page to do something there ("remove this trip" from the trip: Your trips first).
    // The page asks it once more with the new page's controls, to finish it (once per message).
    if (ASK.one && then) await askContinue(message, then);
    return;
  }
  unreserve();
  // One page, before the first results: Ask unavailable → the page reads the answer with the trip itself.
  if (ASK.one && ASK.hooks.fallback(message)) { ASK.status = ''; askSaveNow(); askDraw(); return; }
  ASK.status = askStatusFor(res);
  const again = askById('askIn');
  if (again && !again.value) again.value = message; // Send tries again
  askSaveNow();
  if (ASK.open || ASK.one) askDraw();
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

// ---- One page (docs/design/one-page.md §5; ITINERA_ONE_PAGE) -------------------------------------
// The conversation is always in view: on desktop (≥ 1100 px) a fixed 400 px column from the first
// Send on (before it, the composer is the page's hero); on phones the composer is pinned at the
// bottom with the AI's last reply as a 2-line strip above it (tap it: the whole conversation as a
// sheet, Esc closes). "/" focuses the composer from anywhere; Esc in it moves focus to the section
// the AI last showed (desktop) or closes the sheet. Enter sends, Shift+Enter is a new line.

export const OP_CHAT = {
  title: 'Itinera',
  heroPlaceholder: 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in…',
  placeholder: 'Say it in your words…',
  label: 'Your trip, in your words',
  send: 'Send',
  strip: 'Open the conversation',
};

/** A line the page itself says in the conversation (a trip-check question, "Searching now", the opener). */
export function askSay(text, o = {}) {
  if (!ASK.started || !text) return;
  const last = ASK.turns[ASK.turns.length - 1];
  // The same line again (a reload of a draft): no second copy.
  if (last && last.role === 'itinera' && (last.parts || []).length === 1 && last.parts[0].text === String(text)) {
    if (o.widget) last.widget = o.widget;
  } else ASK.turns.push({ role: 'itinera', parts: [{ text: String(text), source: 'note' }], actions: [], proposal: null, ...(Array.isArray(o.choices) && o.choices.length ? { choices: o.choices.slice(0, 3) } : {}), ...(o.widget ? { widget: o.widget } : {}), ...(o.ctx ? { ctx: o.ctx } : {}), ...(o.opener ? { opener: true } : {}), ...(o.confirm && o.confirm.id ? { confirm: { id: String(o.confirm.id), what: String(o.confirm.what || '') } } : {}) });
  askSaveNow();
  askDraw();
}

/** One page: a pick in a component, said as the traveler's words in the conversation. */
export function askEcho(text) {
  if (!ASK.started || !text) return;
  ASK.turns.push({ role: 'traveler', text: String(text) });
  askSaveNow();
  askDraw();
}

/** One page: an answered or closed component is gone from its turn (the words stay). */
export function askEndWidget(kind) {
  for (const t of ASK.turns) if (t.widget === kind) delete t.widget;
  askSaveNow();
}

/** One page: the theme's avatar beside the AI's turns. */
export function askAvatar(emoji) {
  ASK.avatar = emoji || '';
  if (ASK.started) askDraw();
}

/** The composer's markup: the box and its Send (one control, §2). */
export function opComposerHtml(hero) {
  return `<form class="askform opform" id="askForm"><label class="srlive" for="askIn">${askEsc(OP_CHAT.label)}</label><textarea id="askIn" class="askin" rows="${hero ? 3 : 1}" maxlength="${hero ? 1000 : 600}" placeholder="${askEsc(hero ? OP_CHAT.heroPlaceholder : OP_CHAT.placeholder)}"></textarea><button class="btn sm askgo opgo" type="submit" aria-label="${askEsc(OP_CHAT.send)}"><span aria-hidden="true">↑</span></button></form>`;
}

/** The last reply as one plain line (the phone strip). */
export function askLastLine(turns, pending) {
  if (pending) return ASK_COPY.waiting;
  const last = [...(turns || [])].reverse().find((t) => t.role === 'itinera');
  return last ? (last.parts || []).map((p) => p.text).join(' ') : '';
}

const opDockMin = () => (window.innerWidth || 0) >= ASK_DOCK_MIN;

export function startAskOnePage({ backend, hooks }) {
  if (ASK.started || typeof document === 'undefined') return;
  ASK.started = true;
  ASK.one = true;
  ASK.backend = backend;
  ASK.hooks = hooks;
  ASK.live = Boolean(backend && typeof backend.ask === 'function');
  const panel = document.createElement('aside');
  panel.id = 'askPanel';
  panel.className = 'askp opchat';
  panel.setAttribute('aria-labelledby', 'askTitle');
  panel.innerHTML = `<div class="askhd ophd"><span class="askgrab" aria-hidden="true"></span><h2 class="askttl" id="askTitle" tabindex="-1">${askEsc(OP_CHAT.title)}</h2></div>
    <div class="asklog" id="askLog"></div>
    <div class="opcompose" id="opCompose"><p class="opstrip" id="opStrip" role="button" tabindex="-1" hidden></p>${opComposerHtml(true)}</div>`;
  document.body.appendChild(panel);
  panel.addEventListener('submit', (e) => { e.preventDefault(); askSend(); });
  panel.addEventListener('input', (e) => { if (e.target && e.target.id === 'askIn') askGrow(e.target); });
  panel.addEventListener('keydown', askOnKeyOne);
  panel.addEventListener('click', (e) => { const t = e.target && e.target.closest ? e.target.closest('#opStrip') : null; if (t) askSheet(!ASK.sheet); });
  panel.addEventListener('click', askAgainClick);
  // The composer may sit in the page (the hero): its events reach it there too.
  const compose = askById('opCompose');
  compose.addEventListener('submit', (e) => { if (!panel.contains(compose)) { e.preventDefault(); askSend(); } });
  compose.addEventListener('keydown', (e) => { if (!panel.contains(compose)) askOnKeyOne(e); });
  compose.addEventListener('input', (e) => { if (!panel.contains(compose) && e.target && e.target.id === 'askIn') askGrow(e.target); });
  window.addEventListener('hashchange', askRouteOne);
  window.addEventListener('resize', askPlaceOne);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', askPlaceOne);
  // North-star #7: words still waiting are kept when the tab goes away; signing out forgets this tab's conversations.
  window.addEventListener('pagehide', () => { askFlush({ keepalive: true }); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') askFlush({ keepalive: true }); });
  document.addEventListener('submit', (e) => { const f = e && e.target; if (f && !e.defaultPrevented && f.classList && f.classList.contains('signout')) askForgetTab(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.localName === 'textarea' || t.localName === 'input' || t.localName === 'select' || t.isContentEditable)) return;
    const box = askById('askIn');
    if (box) { e.preventDefault(); box.focus(); }
  });
  askRouteOne();
}

/** After every route: the thread follows the traveler onto each run (as askRoute does). */
export function askRouteOne() {
  if (!ASK.started || !ASK.one) return;
  const c = ASK.hooks.ctx();
  // Compare plans (#97): every version of a trip shares the trip's one thread (keyed by its first run).
  const key = askKey(c.thread || c.runId);
  if (key !== ASK.key) {
    const store = askStore();
    // A fresh page with no trip yet starts a fresh conversation (the draft lived in the page, not the tab).
    const fresh = !c.runId && ASK.hooks.state() === 'empty' && !ASK.turns.length;
    if (fresh && store) { try { store.removeItem(key); } catch { /* blocked storage */ } }
    const kept = store && !fresh ? askLoad(store, key) : [];
    const follows = ASK.turns.length > 0;
    if (!follows) { ASK.turns = kept; askSwapChanges(ASK.key, key); } // UX-2 (H7): another conversation, its own changes
    // North-star #7: the conversation that led to a trip is now that trip's own; the tab's waiting copy
    // goes (a reload of the trip later draws the trip's thread, not this older start).
    else if (c.runId && store && ASK.key === askKey(null)) { try { store.removeItem(ASK.key); store.removeItem(`${ASK.key}.at`); } catch { /* blocked storage */ } }
    ASK.base = follows ? null : { key, n: ASK.turns.length };
    ASK.key = key;
    if (ASK.turns.length) askSaveNow();
    ASK.status = '';
  }
  askDraw();
}

function askStripDraw() {
  const strip = askById('opStrip');
  if (!strip) return;
  const t = askLastLine(ASK.turns, ASK.pending);
  // Roadmap 13: named by the line it shows (label in name), then what a tap does.
  strip.innerHTML = t ? `${askEsc(t)}<span class="sr">. ${askEsc(OP_CHAT.strip)}</span>` : '';
  strip.hidden = !t;
}

/** Where the composer and the conversation sit now (§5); the page's bottom padding follows (--op-dock). */
export function askPlaceOne() {
  if (!ASK.started || !ASK.one) return;
  const panel = askById('askPanel');
  const compose = askById('opCompose');
  if (!panel || !compose) return;
  const dock = opDockMin();
  const st = ASK.hooks.state();
  const hero = st === 'empty';
  // Kamal, round 2: before the first search the conversation sits in the middle of the page (roomy);
  // it docks to the side (desktop) or the bottom (phone) once the search starts.
  const slot = document.getElementById('opChatSlot');
  const center = Boolean(slot) && ['empty', 'reading', 'asking'].includes(st);
  const body = document.body;
  body.classList.toggle('opdock', dock && !center && st !== 'page');
  body.classList.toggle('opphone', !dock && !center);
  body.classList.toggle('opcenter', center);
  panel.classList.toggle('opcentered', center);
  // North-star #7: a thread drawn while the column was a phone bar (log collapsed) shows its end once it docks.
  const docksNow = dock && !center && !panel.classList.contains('opdocked');
  panel.classList.toggle('opdocked', dock && !center);
  panel.classList.toggle('opbar', !dock && !center);
  // Moving the conversation keeps the traveler's focus in the composer.
  const had = panel.contains(document.activeElement);
  if (center) { if (panel.parentNode !== slot) slot.appendChild(panel); }
  else if (panel.parentNode !== document.body) document.body.appendChild(panel);
  if (compose.parentNode !== panel) panel.appendChild(compose);
  panel.hidden = !center && dock && st === 'page' && !ASK.turns.length;
  if (had && !panel.contains(document.activeElement)) { const b = askById('askIn'); if (b) b.focus({ preventScroll: true }); }
  if (dock && ASK.sheet) { ASK.sheet = false; panel.classList.remove('opsheet'); }
  // The box's own words: the hero asks for the trip; after that, any words.
  const box = askById('askIn');
  if (box) {
    const ph = hero ? OP_CHAT.heroPlaceholder : OP_CHAT.placeholder;
    if (box.getAttribute('placeholder') !== ph) box.setAttribute('placeholder', ph);
    box.rows = hero ? 3 : Math.min(Number(box.rows) || 1, 4);
    if (!hero && !box.value) box.rows = 1;
    box.setAttribute('maxlength', st === 'empty' ? '1000' : '600');
  }
  if (center && ASK.sheet) { ASK.sheet = false; panel.classList.remove('opsheet'); }
  if (!dock && ASK.sheet) { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); }
  else { panel.setAttribute('role', 'complementary'); panel.removeAttribute('aria-modal'); }
  const vv = window.visualViewport;
  const kb = vv ? Math.max(0, (window.innerHeight || 0) - vv.height - (vv.offsetTop || 0)) : 0;
  document.documentElement.style.setProperty('--ask-kb', `${Math.round(kb)}px`);
  const r = !dock && !center && compose.getBoundingClientRect ? compose.getBoundingClientRect() : null;
  document.documentElement.style.setProperty('--op-dock', `${r && r.height ? Math.round(r.height) : 0}px`);
  if (docksNow) askScrollEnd();
}

/** The phone sheet: the whole conversation at 88%, focus kept inside; Esc or the strip again closes it. */
function askSheet(open) {
  const panel = askById('askPanel');
  if (!panel || opDockMin()) { ASK.sheet = false; return; }
  ASK.sheet = open;
  panel.classList.toggle('opsheet', open);
  askPlaceOne();
  if (open) { askScrollEnd(); const box = askById('askIn'); if (box) box.focus({ preventScroll: true }); }
}

function askOnKeyOne(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    if (ASK.sheet) { askSheet(false); const box = askById('askIn'); if (box) box.focus({ preventScroll: true }); return; }
    const el = ASK.hooks.lastShown && ASK.hooks.lastShown();
    if (el && document.documentElement.contains(el)) { if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'askIn') { e.preventDefault(); askSend(); return; }
  if (e.key === 'Tab' && ASK.sheet) {
    const panel = askById('askPanel');
    const items = panel ? [...panel.querySelectorAll(ASK_FOCUSABLE)] : [];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at === items.length - 1 ? 0 : at + 1);
    if ((e.shiftKey && at <= 0) || (!e.shiftKey && at === items.length - 1) || at < 0) { e.preventDefault(); items[next].focus(); }
  }
}

/** One page: a quiet waiting line while the page itself reads ("Reading your trip…"); '' ends it. */
export function askWaiting(text) {
  if (!ASK.started || !ASK.one) return;
  ASK.pending = Boolean(text);
  ASK.waiting = text || '';
  askDraw();
}

/** One page: replace a line the page said (e.g. "Searching now") with its outcome, in place. False when it isn't the last line. */
export function askReplaceNote(oldText, newText) {
  const last = ASK.turns[ASK.turns.length - 1];
  if (!ASK.started || !last || last.role !== 'itinera' || (last.parts || []).length !== 1 || last.parts[0].text !== oldText) return false;
  last.parts = [{ text: String(newText), source: 'note' }];
  askSaveNow();
  askDraw();
  return true;
}

/**
 * North-star #6, part 2: the search's calm progress in the conversation. One turn, started with the
 * search, holds at most one line per stage (lines: [{ key, text, live }], 'head' first: the theme's
 * searching line, or the slow line); each call updates that turn in place (no new turns, no flood),
 * wherever it is in the thread, and the traveler can keep chatting below it. The page's own scroll
 * stays where the reader is: it follows only a log that was already at its end.
 */
export function askProgress(lines) {
  if (!ASK.started || !ASK.one) return;
  const parts = (lines || []).filter((l) => l && l.text).map((l) => ({ text: String(l.text), source: 'note', stage: String(l.key), ...(l.live ? { live: true } : {}) }));
  let t = ASK.prog && ASK.turns.includes(ASK.prog) ? ASK.prog : null;
  if (!t) {
    t = { role: 'itinera', parts, actions: [], proposal: null, prog: 'live' };
    ASK.prog = t;
    ASK.turns.push(t);
    askSaveNow();
    askDraw();
    askSpeak(parts[0] ? parts[0].text : ''); // roadmap 13: the search's start is said once; its stage lines are not
    return;
  }
  if (JSON.stringify(t.parts) === JSON.stringify(parts)) return;
  t.parts = parts;
  askSaveNow();
  const log = askById('askLog');
  const el = log && log.querySelector('[data-prog="live"]');
  if (!el) { askDraw(); return; }
  const atEnd = (log.scrollHeight || 0) - (log.scrollTop || 0) - (log.clientHeight || 0) < 32;
  const have = new Map([...el.querySelectorAll('[data-stage]')].map((p) => [p.getAttribute('data-stage'), p]));
  let prev = null;
  for (const p of parts) {
    let line = have.get(p.stage);
    if (!line) {
      line = document.createElement('p');
      line.setAttribute('data-stage', p.stage);
      if (askCalm()) { line.className = 'opin'; requestAnimationFrame(() => requestAnimationFrame(() => line.classList.remove('opin'))); }
      el.insertBefore(line, (prev ? prev.nextElementSibling : el.querySelector('[data-stage]')) || null);
    }
    have.delete(p.stage);
    line.classList.add('askpart', 'asknote1', 'askprog');
    line.classList.toggle('asklive', Boolean(p.live));
    if (line.textContent !== p.text) line.textContent = p.text;
    prev = line;
  }
  for (const gone of have.values()) gone.remove();
  askStripDraw();
  if (atEnd) askScrollEnd();
}

/** Motion is welcome (the new line fades in); none with reduced motion. */
function askCalm() {
  try { return !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
}

/**
 * The search ended (results, nothing found, a failure, Stop): its progress turn keeps only the lines
 * that finished (real counts), the working ones and the searching line go, and the outcome follows: in
 * the same turn when it is still the last one, else as a new line at the end. Nothing is said after this.
 */
export function askProgressEnd(outcome) {
  const t = ASK.prog;
  ASK.prog = null;
  if (!ASK.started) return;
  askSpeak(outcome); // roadmap 13: the search's outcome is said once
  const i = t ? ASK.turns.indexOf(t) : -1;
  if (i < 0) { if (outcome) askSay(outcome); return; }
  t.prog = 'done';
  t.parts = (t.parts || []).filter((p) => !p.live && p.stage !== 'head').map(({ live, ...p }) => p);
  if (i === ASK.turns.length - 1) {
    if (outcome) t.parts.push({ text: String(outcome), source: 'note' });
    if (!t.parts.length) ASK.turns.pop();
    askSaveNow();
    askDraw();
    return;
  }
  if (!t.parts.length) ASK.turns.splice(i, 1);
  if (outcome) askSay(outcome); else { askSaveNow(); askDraw(); }
}

/** The latest exchange: the traveler's last message and what came after it (the reply). */
function askLastExchange() {
  let i = ASK.turns.length - 1;
  while (i >= 0 && ASK.turns[i].role !== 'traveler') i -= 1;
  return i >= 0 ? ASK.turns.slice(i) : ASK.turns.slice(-1);
}

/**
 * One page, "start over" (decision #93): the conversation starts fresh on the first page with only
 * the latest exchange (what they asked and the reply); the trip's own thread stays kept with its run.
 */
export function askFreshThread(withLast = true) {
  if (!ASK.started) return [];
  const left = ASK.turns;
  const carry = withLast ? askLastExchange().map((t) => ({ ...t })) : [];
  for (const t of carry) delete t.widget;
  ASK.prog = null; // a search the page left goes on without its lines (north-star #6)
  ASK.token += 1; // a reply still on its way belongs to the old conversation
  ASK.pending = false;
  askSwapChanges(ASK.key, askKey(null)); // UX-2 (H7): the trip left keeps its changes; the new start has none
  try { window.sessionStorage.removeItem(`${ASK_CHANGES_KEY}:${askKey(null)}`); window.sessionStorage.setItem(ASK_CHANGES_KEY, '[]'); } catch { /* a nicety */ }
  ASK.key = askKey(null);
  ASK.turns = carry;
  ASK.base = null;
  ASK.status = '';
  askSaveNow(); // the trip's own thread, still waiting to be kept, goes to the store first (#7)
  askDraw();
  return left; // north-star #7: a search left running keeps the conversation that led to it (askKeepThread)
}

/** One page: back to a run's own thread (kept in the tab), with the latest exchange after it. */
export function askThreadFor(runId, withLast = true) {
  if (!ASK.started || !runId) return;
  const store = askStore();
  const kept = store ? askLoad(store, askKey(runId)) : [];
  const carry = withLast ? askLastExchange() : [];
  ASK.prog = null;
  askSwapChanges(ASK.key, askKey(runId)); // UX-2 (H7): that trip's own changes come back with its thread
  ASK.key = askKey(runId);
  ASK.turns = [...kept.map((t) => ({ ...t, widget: undefined })), ...carry].slice(-ASK_KEEP);
  // North-star #7: what came from the tab, so a newer copy from the store (askOpenThread) can take its place.
  ASK.base = { key: ASK.key, n: Math.max(0, ASK.turns.length - carry.length) };
  ASK.status = '';
  askSaveNow();
  askDraw();
}

/** UX-2: the proposal waiting for the yes (the last reply's), or null. */
export function askProposalNow() {
  const last = ASK.turns[ASK.turns.length - 1];
  return ASK.started && last && last.role === 'itinera' && last.proposal ? last.proposal : null;
}

/**
 * UX-2: the traveler moved a proposed range on the calendar: the server amends the proposal (code, no model, nothing
 * searched) and the reply's turn takes the new one (its id, chips, line, dates), so their yes runs exactly what the
 * calendar shows. → { ok, proposal } or { ok: false, refused } (the reason in plain words).
 */
export async function askAmend(index, start, end) {
  const last = ASK.turns[ASK.turns.length - 1];
  const p = askProposalNow();
  if (!p || !ASK.live || !ASK.backend) return { ok: false, refused: 'The new dates can be set once the chat is on.' };
  const c = ASK.hooks.ctx();
  let res = null;
  try { res = await ASK.backend.ask({ ...askRequest(c, ASK.turns, 'Adjusting the proposed dates', askChanges(), askToday(), null), amend: { proposal_id: p.id, index, start, end } }); } catch { res = null; }
  if (ASK.turns[ASK.turns.length - 1] !== last) return { ok: false, refused: '' }; // the conversation moved on
  const b = res && res.ok ? res.body || {} : null;
  if (!b || !b.proposal) return { ok: false, refused: (b && b.refused) || 'The new dates could not be set just now.' };
  const old = p.note;
  last.proposal = b.proposal;
  if (old && b.proposal.note) for (const part of last.parts || []) if (part.source === 'note' && part.text === old) part.text = b.proposal.note;
  askSaveNow();
  askDraw();
  return { ok: true, proposal: b.proposal };
}

/** UX-2: the tapped yes under the calendar: said as their words, answered by code (the server runs exactly that proposal). */
/** UX-4 (M19): "Not now" under a proposal: said in the conversation, the proposal left unanswered (nothing runs, no model call). */
export function askNotNow() {
  const last = ASK.turns[ASK.turns.length - 1];
  if (!ASK.started || !last || last.role !== 'itinera' || !last.proposal) return;
  delete last.widget;
  ASK.turns.push({ role: 'traveler', text: ASK_COPY.notNow });
  ASK.turns.push({ role: 'itinera', parts: [{ text: ASK_COPY.nothingChanges, source: 'note' }], actions: [], proposal: null });
  askSaveNow();
  askDraw();
}

/** One page: the traveler's tap sends these words as if typed (Home's "where to" chip for a place the page doesn't know yet). */
export function askSendWords(words) {
  const w = String(words || '').trim();
  if (w) askSend(w);
}

export function askTapYes(words = 'Yes') {
  if (!askProposalNow()) return;
  askSend(words, { tap_yes: true });
}

/** One page: the traveler's own words in this conversation, oldest first (the trip reading uses them). */
export function askTravelerWords() {
  return ASK.turns.filter((t) => t.role === 'traveler').map((t) => String(t.text || ''));
}

/** One page: show a component (a trip question) under the latest reply again, without asking again. */
export function askWidgetOnLast(kind) {
  const last = ASK.turns[ASK.turns.length - 1];
  if (!ASK.started || !last || last.role !== 'itinera') return;
  for (const t of ASK.turns) if (t.widget === kind) delete t.widget;
  last.widget = kind;
  askSaveNow();
  askDraw();
}

/** One page: take back a line the page said, if it is still the last one (the theme picker, once the store knew). */
export function askUnsay(text) {
  const last = ASK.turns[ASK.turns.length - 1];
  if (!ASK.started || !last || last.role !== 'itinera' || (last.parts || [])[0]?.text !== text) return;
  ASK.turns.pop();
  askSaveNow();
  askDraw();
}
