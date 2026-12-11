// Roadmap #6 (#127): every limit and failure a traveler can meet, in one voice and one layout
// (docs/design/limit-states.md). Each state has four parts, always in this order:
//   title   what happened, one plain sentence (never a code, never "Error");
//   still   what still works (the trip, saved trips, samples, the page, the chat);
//   resets  when it comes back, in the traveler's own clock ("today at 4:00 PM"), only for a daily limit;
//   action  one next step that can work now (never a Try again that would be refused again), or none.
// Pure: no DOM. The page and the chat draw it with limitStateHtml; the chat's one-line form is limitSay.

/** The daily limits reset at midnight UTC (lib/cost.ts dayKey). "today at 4:00 PM" / "tomorrow at 9:00 AM", in the traveler's clock. */
export function resetWhen(now = Date.now(), timeZone) {
  const d = new Date(now);
  const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  const tz = timeZone ? { timeZone } : {};
  try {
    const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', ...tz }).format(at);
    const day = (t) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...tz }).format(t);
    return `${day(at) === day(now) ? 'today' : 'tomorrow'} at ${time}`;
  } catch {
    return 'at midnight UTC';
  }
}

/** The server's own reset phrase ("at midnight UTC (4 pm Pacific, 5 pm in summer)") said in the traveler's clock. */
export function localResets(text, now = Date.now(), timeZone) {
  const s = String(text || '');
  if (!/midnight UTC|4 pm Pacific/.test(s)) return s;
  return s.replace(/\bat (midnight UTC(?: \(4 pm Pacific, 5 pm in summer\))?|4 pm Pacific \(5 pm in summer\))/g, resetWhen(now, timeZone));
}

/** True when the browser says it has no network (only a hint; a failed call is the fact). */
export const isOffline = () => typeof navigator !== 'undefined' && navigator && navigator.onLine === false;

const LS_STILL = {
  trip: 'Your trip stays as it is, and Your trips still open.',
  tripChat: 'Your trip stays as it is. Your trips still open, and the chat can still change the trip.',
  guest: 'The sample trip and Your trips still open, and the chat can still change the trip.',
  page: 'Everything on the page still works: pick flights and hotels, compare versions and book.',
  kept: 'Your trip and your words are kept on this device.',
};

/** One action: { label, act } where act is retry | trips | chat | signin | sample (the page wires each). */
const LS_ACT = {
  retry: { label: 'Try again', act: 'retry' },
  searchAgain: { label: 'Search again', act: 'retry' },
  trips: { label: 'Open Your trips', act: 'trips' },
  sample: { label: 'Open the sample trip', act: 'sample' },
  chat: { label: 'Change the trip', act: 'chat' },
  signin: { label: 'Sign in', act: 'signin' },
};

/**
 * The catalogue. resets is the noun that resets ("Searches", "Messages"), '' when nothing resets on a clock.
 * Kinds: search_mine, search_guest, search_all, paused, timeout, provider, offline, versions_mine, versions_all,
 * ask_mine, ask_all, ask_paused, ask_error, ask_offline, signin.
 */
export const LIMIT_COPY = {
  search_mine: { title: "You've used today's searches.", still: LS_STILL.tripChat, resets: 'Searches', action: LS_ACT.trips },
  search_guest: { title: "This guest login has used today's searches.", still: LS_STILL.guest, resets: 'Searches', action: LS_ACT.sample },
  search_all: { title: "Itinera has reached today's search limit.", still: LS_STILL.tripChat, resets: 'Searches', action: LS_ACT.trips },
  paused: { title: 'Searches are paused for now.', still: LS_STILL.trip, resets: '', action: LS_ACT.trips },
  timeout: { title: 'This search took too long, so we stopped it.', still: 'Your trip stays as it is. The flight and hotel sites may be busy.', resets: '', action: LS_ACT.searchAgain },
  provider: { title: "We couldn't finish this search.", still: 'Your trip stays as it is; nothing you entered is lost.', resets: '', action: LS_ACT.searchAgain },
  offline: { title: "We couldn't reach Itinera.", still: LS_STILL.kept, resets: '', action: LS_ACT.retry },
  offline_now: { title: "You're offline.", still: LS_STILL.kept, resets: '', action: LS_ACT.retry },
  versions_mine: { title: "You've used today's versions.", still: 'The versions on screen stay side by side.', resets: 'Versions', action: null },
  versions_all: { title: "Itinera has reached today's limit for versions.", still: 'The versions on screen stay side by side.', resets: 'Versions', action: null },
  ask_mine: { title: "You've used today's chat messages.", still: LS_STILL.page, resets: 'Messages', action: null },
  ask_all: { title: "The chat has reached today's limit.", still: LS_STILL.page, resets: 'The chat', action: null },
  ask_paused: { title: 'The assistant is off for now.', still: LS_STILL.page, resets: '', action: null },
  ask_error: { title: "The assistant didn't answer.", still: 'Your trip is safe. Try again sends your message once more.', resets: '', action: LS_ACT.retry },
  ask_offline: { title: "We couldn't reach Itinera.", still: 'Check your connection. Your trip is safe; Try again sends your message once more.', resets: '', action: LS_ACT.retry },
  ask_offline_now: { title: "You're offline.", still: 'Check your connection. Your trip is safe; Try again sends your message once more.', resets: '', action: LS_ACT.retry },
  signin: { title: 'Your sign-in has ended.', still: 'Your trip and chat are kept on this device; you come back to this page after you sign in.', resets: '', action: LS_ACT.signin },
};

/**
 * Roadmap 10: a source failing right now (lib/provider-health.ts providersDown), said once on Home before the
 * traveler searches, in the same layout. parts: ['flights'] | ['hotels'] | both. null when nothing is down.
 */
export function providerDownState(parts) {
  const p = new Set(Array.isArray(parts) ? parts : []);
  const f = p.has('flights');
  const h = p.has('hotels');
  if (!f && !h) return null;
  const what = f && h ? 'Flight and hotel prices' : f ? 'Flight prices' : 'Hotel prices';
  return {
    kind: 'provider_down',
    title: `${what} aren't coming through right now.`,
    detail: '',
    still: 'You can still describe your trip and search. A search now may come back incomplete; if it does, search again in a few minutes.',
    resets: '',
    action: null,
  };
}

/** "Searches reset today at 4:00 PM." ('' for a state without a clock). */
export function resetLine(noun, now = Date.now(), timeZone) {
  if (!noun) return '';
  const one = /^The /.test(noun);
  return `${noun} ${one ? 'resets' : 'reset'} ${resetWhen(now, timeZone)}.`;
}

/**
 * One designed state: { kind, title, detail, still, resets, action }. o: { detail } a plain sentence that says more
 * (already checked with travelerMessage), { now, timeZone } for the reset line, { action: null } to drop the action.
 */
export function limitState(kind, o = {}) {
  let k = kind;
  if (k === 'offline' && isOffline()) k = 'offline_now';
  if (k === 'ask_offline' && isOffline()) k = 'ask_offline_now';
  const c = LIMIT_COPY[k] || LIMIT_COPY.provider;
  return {
    kind: kind in LIMIT_COPY ? kind : 'provider',
    title: o.title || c.title,
    detail: String(o.detail || ''),
    still: o.still || c.still,
    resets: resetLine(c.resets, o.now, o.timeZone),
    action: 'action' in o ? o.action : c.action,
  };
}

/** The state as one or two sentences, for a chat line (the action said in words). */
export function limitSay(st) {
  return [st.title, st.detail, st.still, st.resets].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

const lsEsc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The shared layout: a quiet block with a terra rule, the title, the detail, what still works, when it resets, and
 * one action. href: where a link action goes ({ trips, sample, signin }); a link action with no href is dropped.
 * role: 'status' (a limit, expected) or 'alert' (a failure the traveler should notice).
 */
export function limitStateHtml(st, { href = {}, role, cls = '', retryAttr = '' } = {}) {
  const r = role || (st.action && st.action.act === 'retry' ? 'alert' : 'status');
  const a = st.action;
  let act = '';
  if (a && a.act === 'retry' && retryAttr) {
    act = `<button type="button" ${retryAttr}>${lsEsc(a.label)}</button>`; // the chat's own Try again (it resends the words)
  } else if (a && (a.act === 'retry' || a.act === 'chat')) {
    act = `<button class="btn sm" type="button" data-lsact="${lsEsc(a.act)}"${a.act === 'retry' && !/^(ask_|offline)/.test(st.kind) ? ' data-paid="the search"' : ''}>${lsEsc(a.label)} →</button>`;
  } else if (a && href[a.act]) {
    act = `<a class="btn sm" href="${lsEsc(href[a.act])}" data-lsact="${lsEsc(a.act)}">${lsEsc(a.label)} →</a>`;
  }
  return `<div class="lstate${cls ? ` ${lsEsc(cls)}` : ''}" data-limit="${lsEsc(st.kind)}" role="${r}">`
    + `<p class="lstate-t">${lsEsc(st.title)}</p>`
    + `${st.detail ? `<p class="lstate-d">${lsEsc(st.detail)}</p>` : ''}`
    + `<p class="lstate-s">${lsEsc(st.still)}</p>`
    + `${st.resets ? `<p class="lstate-r">${lsEsc(st.resets)}</p>` : ''}`
    + `${act ? `<p class="lstate-a">${act}</p>` : ''}</div>`;
}

/**
 * A refused search (the server's `blocked` event) as a state kind. reason: user_cap | guest_cap (cap: searches |
 * versions) | daily_search_cap | provider_cap | version_day_cap | kill_switch | anything else (paused).
 */
export function blockedKind(reason, cap = '', message = '') {
  const r = String(reason || '');
  const versions = cap === 'versions' || /version/i.test(String(message || ''));
  if (r === 'guest_cap') return versions ? 'versions_mine' : 'search_guest';
  if (r === 'user_cap') return versions ? 'versions_mine' : 'search_mine';
  if (r === 'version_day_cap') return 'versions_all';
  if (/cap|limit/.test(r)) return 'search_all';
  return 'paused';
}
