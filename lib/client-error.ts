// PLAN-1: a part of the page that threw in the traveler's browser, as one line in the server log.
// Kamal (rev 00243): "The Plan page is blank now, nothing is shown", with nothing in the log. The page now draws each
// part on its own and reports the one that threw (src/ui/app.js reportClientError → POST /api/client-error).
// Only where it happened, the error's own message and its top frames are kept: never the trip, the traveler, a price,
// a run id or the cookie. Anything that looks like an email or a long number is masked; lines are cut short.

export type ClientErrorReport = { where: string; message: string; at: string };

const WHERE_RE = /^[a-z0-9][a-z0-9:_-]{0,59}$/;
const clean = (s: unknown, max: number) => String(s ?? '')
  .replace(/[\u0000-\u001f\u007f]+/g, ' ')
  .replace(/https?:\/\/[^\s)]+\/([^/\s)]+)/g, '$1') // a frame's URL down to its file name
  .replace(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}(?![\w:])/gi, '<email>') // not a Safari frame's "fn@app.js:12:3"
  .replace(/\d{6,}/g, '<n>')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

/** The report the page sent, cleaned; null when it isn't one. */
export function cleanClientError(body: any): ClientErrorReport | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const where = String(body.where || '');
  if (!WHERE_RE.test(where)) return null;
  const message = clean(body.message, 200);
  // Frames only ("at fn (url:l:c)" in Chrome, "fn@url:l:c" in Safari and Firefox), never the message line again.
  const frames = String(body.stack || '').split('\n').filter((l) => /^\s*at\s|@/.test(l)).map((l) => clean(l.replace(/^\s*at\s+/, ''), 120)).filter(Boolean).slice(0, 4);
  return { where, message, at: frames.join(' < ') };
}

/** At most `max` lines a minute from this process (a broken page in a loop can't flood the log). */
export function clientErrorLimiter(max = 30, now = () => Date.now()) {
  let start = now();
  let n = 0;
  return () => {
    const t = now();
    if (t - start >= 60_000) { start = t; n = 0; }
    n += 1;
    return n <= max;
  };
}

export const clientErrorLine = (r: ClientErrorReport) => `[client-error] where=${r.where} message=${JSON.stringify(r.message)}${r.at ? ` at=${JSON.stringify(r.at)}` : ''}`;
