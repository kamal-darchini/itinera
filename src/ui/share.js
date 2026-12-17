// Share link (docs/build-notes/share-link.md): the pure parts of "save and share
// a plan", kept out of app.js so they can be tested in Node.
//   #/trip/<run_id>              the Plans page of a finished search
//   #/trip/<run_id>/plan/<key>   one plan of it
//   #/trip/<run_id>/compare      compare plans (#97): the trip's versions side by side, from that version (Back closes it)
// Reopening reads the stored run: no new search, no paid call.

const RUN_ID = '[0-9a-f-]{36}';
const TRIP_RE = new RegExp(`^#/trip/(${RUN_ID})(?:/plan/([A-Za-z0-9_-]+))?(/compare)?/?(?:\\?([^#]*))?$`);

// Roadmap #18: the Plans link may carry the chosen pair, ids only (never names, dates or
// prices): #/trip/<id>?f=<flightId>&s=<stayId>&c=<cabin>. Two cities: comma-joined ids.
// An id the page doesn't know falls back to the suggestion with a calm note (app.js).
// Roadmap #27: a 2-city link also carries the nights per city on screen, n=<n1>-<n2>.
const PICK_ID_RE = /^[A-Za-z0-9._:~+-]{1,120}$/;
const PICK_CABINS = ['economy', 'premium_economy', 'business', 'first'];
const PICK_MAX_PARTS = 4;
const PICK_SPLIT_RE = /^([1-9]\d?)-([1-9]\d?)$/;

/** Roadmap #27: "4-3" → [4, 3] (each city 1–99 nights), else null. */
export function parseSplit(v) {
  const m = typeof v === 'string' ? PICK_SPLIT_RE.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}
const splitParam = (n) => (Array.isArray(n) && n.length === 2 && n.every((x) => Number.isInteger(x) && x >= 1 && x <= 99) ? `${n[0]}-${n[1]}` : '');

function pickIds(v) {
  if (typeof v !== 'string' || !v) return null;
  const ids = v.split(',');
  if (ids.length > PICK_MAX_PARTS || !ids.every((x) => PICK_ID_RE.test(x))) return null;
  return ids;
}

/**
 * The pick a Plans link carries, or null: { f, s, c }. Each id is a string (1 city) or an
 * array (2 cities, written with commas). A malformed part is dropped on its own; never throws.
 */
export function parsePick(query) {
  if (!query) return null;
  let q;
  try { q = new URLSearchParams(query); } catch { return null; }
  const f = pickIds(q.get('f'));
  const s = pickIds(q.get('s'));
  const c = PICK_CABINS.includes(q.get('c')) ? q.get('c') : null;
  const n = parseSplit(q.get('n'));
  if (!f && !s && !c && !n) return null;
  const one = (ids) => (!ids ? null : ids.length === 1 ? ids[0] : ids);
  return { f: one(f), s: one(s), c, ...(n ? { n } : {}) };
}

/** The query for a pick ('' when there's nothing to carry). Only well-formed ids go in. */
export function pickQuery(pick) {
  if (!pick) return '';
  const ids = (v) => {
    const l = (Array.isArray(v) ? v : v ? [v] : []).map(String);
    return l.length && l.length <= PICK_MAX_PARTS && l.every((x) => PICK_ID_RE.test(x)) ? l.join(',') : '';
  };
  // The id characters are all safe in a hash, so the link stays readable (no %-escapes).
  const parts = [];
  const f = ids(pick.f);
  const s = ids(pick.s);
  if (f) parts.push(`f=${f}`);
  if (s) parts.push(`s=${s}`);
  if (PICK_CABINS.includes(pick.c)) parts.push(`c=${pick.c}`);
  const n = splitParam(pick.n);
  if (n) parts.push(`n=${n}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Two picks name the same pair, cabin and split. */
export function samePick(a, b) {
  return pickQuery(a) === pickQuery(b);
}

/**
 * The screen a hash names. { name, runId, key } (+ pick); name is one of
 * home | trip | search | plans | plan | how | about | trips | trip_missing.
 * Roadmap #10: '#/trips' is Your trips (the list kept in this browser).
 * '#/trip' (no id) stays "Check your trip"; a '#/trip/<not an id>' is a missing trip.
 * Roadmap #18: a Plans link with a well-formed ?f=&s=&c= also gives { pick }.
 */
export function parseRoute(hash) {
  const h = hash || '#/';
  const m = TRIP_RE.exec(h);
  if (m) {
    const pick = m[2] ? null : parsePick(m[4]);
    return { name: m[2] ? 'plan' : 'plans', runId: m[1], key: m[2] || null, ...(pick ? { pick } : {}), ...(m[3] ? { compare: true } : {}) };
  }
  if (h.startsWith('#/trip/')) return { name: 'trip_missing', runId: null, key: null };
  if (h.startsWith('#/plan/')) return { name: 'plan', runId: null, key: h.slice(7) };
  const plain = { '#/plans': 'plans', '#/search': 'search', '#/trip': 'trip', '#/how': 'how', '#/about': 'about', '#/trips': 'trips', '#/profile': 'profile' };
  return { name: plain[h] || 'home', runId: null, key: null };
}

/** The Plans hash: the stable link when the run has an id (with the pick, roadmap #18), else the in-page route. */
export function plansHash(runId, pick) {
  return runId ? `#/trip/${runId}${pickQuery(pick)}` : '#/plans';
}

export function planHash(runId, key) {
  return runId ? `#/trip/${runId}/plan/${key}` : `#/plan/${key}`;
}

/** The full link to copy: this page (query kept) with the trip's hash. */
export function shareUrl(href, hash, base = '') {
  const page = String(href).split('#')[0];
  if (base) {
    // docs/domain.md: the public address (ITINERA_PUBLIC_URL) in place of this host; same path and query.
    try { const u = new URL(page); return `${String(base).replace(/\/+$/, '')}${u.pathname}${u.search}${hash}`; } catch { /* the page's own address */ }
  }
  return `${page}${hash}`;
}

/**
 * "Prices checked Nov 20, 3:12 pm, may have changed." in the viewer's time zone
 * (opts.timeZone for tests). The year shows only when it isn't this year.
 */
export function pricesCheckedLine(checkedAt, nowMs, opts = {}) {
  const t = Date.parse(checkedAt);
  if (!Number.isFinite(t)) return '';
  const tz = opts.timeZone ? { timeZone: opts.timeZone } : {};
  const year = (ms) => new Intl.DateTimeFormat('en-US', { year: 'numeric', ...tz }).format(ms);
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', ...(year(t) !== year(nowMs) ? { year: 'numeric' } : {}), ...tz }).format(t);
  const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, ...tz }).formatToParts(t);
  const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
  const time = `${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()}`;
  return `Prices checked ${day}, ${time}, may have changed.`;
}

/** Roadmap #4: a reopened trip at least this old opens with the "prices may have changed" bar. */
export const STALE_AFTER_H = 24;

/**
 * Roadmap #4: the head of the stale bar, or '' when the prices are under 24 h old:
 * "These prices are 2 days old." (whole days, from when they were checked).
 */
export function staleHead(checkedAt, nowMs) {
  const t = Date.parse(checkedAt);
  if (!Number.isFinite(t)) return '';
  const h = (nowMs - t) / 3600000;
  if (h < STALE_AFTER_H) return '';
  const days = Math.floor(h / 24);
  return `These prices are ${days} day${days === 1 ? '' : 's'} old.`;
}

/**
 * Copy text to the clipboard. env = { clipboard, document } (the browser's by default).
 * Tries the async Clipboard API, then a hidden textarea + execCommand (older Safari,
 * file:// pages). Resolves true or false; never throws.
 */
export async function copyText(text, env = {}) {
  const clip = 'clipboard' in env ? env.clipboard : (typeof navigator !== 'undefined' ? navigator.clipboard : null);
  const doc = 'document' in env ? env.document : (typeof document !== 'undefined' ? document : null);
  if (clip && typeof clip.writeText === 'function') {
    try { await clip.writeText(text); return true; } catch { /* fall through */ }
  }
  if (!doc) return false;
  try {
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    const ok = doc.execCommand('copy');
    doc.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

/** What the quiet confirmation says after a copy. */
export function copyFeedback(ok) {
  return ok ? 'Link copied' : "Couldn't copy. The link is in the address bar.";
}

/** The calm message for a link with nothing to reopen. reason: missing | unfinished | failed | not_kept | offline. */
export function tripUnavailable(reason) {
  switch (reason) {
    case 'unfinished':
      return { title: 'This trip is still being planned.', message: "Its search hasn't finished yet. Open the link again in a minute, or plan a new trip." };
    case 'failed':
      return { title: "This trip's search didn't finish.", message: "There are no plans to show for it. Plan a new trip and we'll search again." };
    case 'not_kept':
      return { title: "This trip can't be reopened.", message: "Its plans weren't kept. Plan a new trip and we'll search again." };
    case 'offline':
      return { title: "We couldn't open this trip.", message: 'Check your connection, then open the link again.' };
    default:
      return { title: "We can't find this trip.", message: 'The link may be incomplete, or the trip was planned on another version of Itinera.' };
  }
}
