// Share link (docs/build-notes/share-link.md): the pure parts of "save and share
// a plan", kept out of app.js so they can be tested in Node.
//   #/trip/<run_id>              the Plans page of a finished search
//   #/trip/<run_id>/plan/<key>   one plan of it
// Reopening reads the stored run: no new search, no paid call.

const RUN_ID = '[0-9a-f-]{36}';
const TRIP_RE = new RegExp(`^#/trip/(${RUN_ID})(?:/plan/([A-Za-z0-9_-]+))?/?$`);

/**
 * The screen a hash names. { name, runId, key }; name is one of
 * home | trip | search | plans | plan | how | about | trip_missing.
 * '#/trip' (no id) stays "Check your trip"; a '#/trip/<not an id>' is a missing trip.
 */
export function parseRoute(hash) {
  const h = hash || '#/';
  const m = TRIP_RE.exec(h);
  if (m) return { name: m[2] ? 'plan' : 'plans', runId: m[1], key: m[2] || null };
  if (h.startsWith('#/trip/')) return { name: 'trip_missing', runId: null, key: null };
  if (h.startsWith('#/plan/')) return { name: 'plan', runId: null, key: h.slice(7) };
  const plain = { '#/plans': 'plans', '#/search': 'search', '#/trip': 'trip', '#/how': 'how', '#/about': 'about' };
  return { name: plain[h] || 'home', runId: null, key: null };
}

/** The Plans hash: the stable link when the run has an id, else the in-page route. */
export function plansHash(runId) {
  return runId ? `#/trip/${runId}` : '#/plans';
}

export function planHash(runId, key) {
  return runId ? `#/trip/${runId}/plan/${key}` : `#/plan/${key}`;
}

/** The full link to copy: this page (query kept) with the trip's hash. */
export function shareUrl(href, hash) {
  return `${String(href).split('#')[0]}${hash}`;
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
