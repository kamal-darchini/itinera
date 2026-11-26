// JSON over HTTP with a hard timeout. The fetch function is injected so tests
// replay recorded responses and never touch the network.

import { readItems, itemsOf, type ItemsRead, type ItemsLimits } from './json-items.ts';

export type HeadersLike = { get(name: string): string | null };
export type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; headers?: HeadersLike; json(): Promise<any>; text(): Promise<string>; body?: ReadableStream<Uint8Array> | null }>;

/**
 * HF-403: facts about a failed response that say where it came from, for the server log: its content type,
 * Anthropic's `request-id`, Cloudflare's `cf-ray`, whether the body was JSON, and (a body that is not JSON,
 * e.g. an edge or WAF page) its first ~200 characters as text. None of these is a secret; request headers
 * and keys are never kept.
 */
export type HttpErrorInfo = { contentType?: string; requestId?: string; cfRay?: string; json?: boolean; snippet?: string };

export class HttpError extends Error {
  status: number;
  /** The provider's own error type and message, when its body has them (Anthropic: {error: {type, message}}). */
  detail?: { type?: string; message?: string };
  /** HF-403: where the failure came from (HttpErrorInfo). Never in `message`, which callers log as it is. */
  info?: HttpErrorInfo;
  constructor(message: string, status: number, detail?: { type?: string; message?: string }, info?: HttpErrorInfo) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.info = info;
  }
}

/** A response header, cleaned for a log line (printable, short); undefined when absent. */
function headerOf(res: { headers?: HeadersLike }, name: string): string | undefined {
  try {
    const v = res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : null;
    if (typeof v !== 'string' || !v) return undefined;
    return v.replace(/[^\w\-.:/;=+, ]/g, '').slice(0, 100) || undefined;
  } catch {
    return undefined;
  }
}

/** The first ~200 characters of a body that is not JSON, as plain text: tags gone, whitespace collapsed, anything key-like masked. */
export function bodySnippet(text: string, max = 200): string {
  return String(text || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{6,}/g, '[masked]')
    .replace(/[A-Za-z0-9_\-+/=]{40,}/g, '[masked]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Only `type` and `message` from an error body, trimmed (never the whole body, headers or keys), plus the
 * HF-403 facts. The body is read once as text, so a body that is not JSON still says what it is.
 */
async function readError(res: { headers?: HeadersLike; json(): Promise<any>; text?: () => Promise<string> }): Promise<{ detail?: { type?: string; message?: string }; info: HttpErrorInfo }> {
  const info: HttpErrorInfo = { json: false };
  const ct = headerOf(res, 'content-type');
  if (ct) info.contentType = ct;
  const rid = headerOf(res, 'request-id') || headerOf(res, 'x-request-id');
  if (rid) info.requestId = rid;
  const ray = headerOf(res, 'cf-ray');
  if (ray) info.cfRay = ray;
  let body: any;
  let raw = '';
  try { raw = typeof res.text === 'function' ? String((await res.text()) ?? '') : ''; } catch { raw = ''; }
  if (raw.trim()) {
    try { body = JSON.parse(raw); info.json = true; } catch { info.snippet = bodySnippet(raw); }
  }
  // A stub with only json() (or an empty text): read it there (a real body already read throws, which is fine).
  if (!info.json && !info.snippet) {
    try { body = await res.json(); info.json = body !== undefined && body !== null; } catch { /* not JSON */ }
  }
  const e = body && typeof body === 'object' ? body.error || body : null;
  if (!e || typeof e !== 'object') return { info };
  const pick = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : undefined);
  const d = { type: pick(e.type), message: pick(e.message) };
  return { detail: d.type || d.message ? d : undefined, info };
}

/**
 * HF-403: one log line for a failed call: the status, where it came from (content type, request-id, cf-ray),
 * then the API's own error or the start of a body that is not JSON. Never the headers sent, never a key.
 *   HTTP 403 (text/html; request-id req_…; cf-ray 8f…-SJC): body "Access denied …"
 */
export function describeHttpError(e: unknown): string {
  if (!(e instanceof HttpError)) return String((e as any)?.message || e).slice(0, 200);
  if (e.status === 0) return e.message;
  const i = e.info || {};
  const where = [i.contentType, i.requestId ? `request-id ${i.requestId}` : '', i.cfRay ? `cf-ray ${i.cfRay}` : ''].filter(Boolean).join('; ');
  const what = e.detail ? `${e.detail.type || ''} ${e.detail.message || ''}`.trim() : i.snippet ? `body "${i.snippet}"` : i.json === false ? 'no JSON body' : '';
  return `HTTP ${e.status}${where ? ` (${where})` : ''}${what ? `: ${what}` : ''}`;
}

/** HF-403: a 403 with no JSON error body (an edge or WAF page, not the API's own refusal): maybe passing, worth one more try. */
export function isEdgeBlock(e: unknown): boolean {
  return e instanceof HttpError && e.status === 403 && !e.detail && e.info?.json !== true;
}

export async function fetchJson(fetchFn: FetchLike, url: string, init: any, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      // Never echo the body in the message: some providers repeat the request, key included. HF-403: a body
      // that is not JSON is kept apart (masked, cut short) for the Anthropic callers' log line.
      const { detail, info } = await readError(res);
      throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}`, res.status, detail, info);
    }
    return await res.json();
  } catch (e: any) {
    if (e && e.name === 'AbortError') throw new HttpError(`timeout after ${timeoutMs} ms (${new URL(url).host})`, 0);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * MEM-1: fetchJson for a big answer whose `key` array is read element by element as it arrives (lib/json-items.ts):
 * `onItem` gets each element and keeps what it needs, so the whole answer is never in memory. Same timeout (it
 * covers the body too), same errors. A stub with only json() is read the same way from its parsed body.
 */
export async function fetchJsonItems(fetchFn: FetchLike, url: string, init: any, timeoutMs: number, key: string, onItem: (v: any) => void, lim: ItemsLimits = {}): Promise<ItemsRead & { streamed: boolean }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const { detail, info } = await readError(res);
      throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}`, res.status, detail, info);
    }
    const body = res.body;
    if (body && typeof (body as any).getReader === 'function') return { ...(await readItems(body, key, onItem, lim)), streamed: true };
    return { ...itemsOf(await res.json(), key, onItem, lim), streamed: false };
  } catch (e: any) {
    if (e && (e.name === 'AbortError' || ctrl.signal.aborted)) throw new HttpError(`timeout after ${timeoutMs} ms (${new URL(url).host})`, 0);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** A failure worth one more try: a timeout (status 0) or a server error (5xx). Never a 4xx: it would fail the same way. */
export function isRetryable(e: unknown): boolean {
  return e instanceof HttpError && (e.status === 0 || e.status >= 500);
}

/**
 * Roadmap #6: fetchJson with one retry for a timeout or a 5xx, inside a time
 * budget (default two provider timeouts) so a retry never pushes the run past
 * its own timeout. `beforeTry` runs before each try: the cost guard, so the
 * retry is counted and refused like any other call (it never goes past the caps).
 */
export async function fetchJsonRetry(fetchFn: FetchLike, url: string, init: any, timeoutMs: number,
  opts: { beforeTry?: () => Promise<void>; budgetMs?: number; onRetry?: (e: HttpError) => void; clock?: () => number } = {}): Promise<any> {
  const clock = opts.clock || Date.now;
  const started = clock();
  const budgetMs = opts.budgetMs ?? 2 * timeoutMs;
  await opts.beforeTry?.();
  try {
    return await fetchJson(fetchFn, url, init, timeoutMs);
  } catch (e: any) {
    const left = started + budgetMs - clock();
    if (!isRetryable(e) || left < Math.min(1000, timeoutMs / 2)) throw e;
    // At the cap, no retry: the first failure is the honest error (it didn't respond), not "paused".
    try { await opts.beforeTry?.(); } catch { throw e; }
    opts.onRetry?.(e);
    return await fetchJson(fetchFn, url, init, Math.min(timeoutMs, left));
  }
}

/** HF-403: the wait before the one retry of an edge 403. Tests set it to 0. */
export const EDGE_RETRY = { ms: 500 };

/**
 * HF-403: fetchJson with one more try after an edge 403 (isEdgeBlock), a short wait apart; never after a JSON
 * 4xx (the API's own refusal comes back the same). A failed request isn't billed, so the caller's one cost
 * reservation covers both tries. `onRetry` logs the first failure; the caller logs the last one.
 */
export async function fetchJsonEdgeRetry(fetchFn: FetchLike, url: string, init: any, timeoutMs: number, onRetry?: (e: HttpError) => void): Promise<any> {
  try {
    return await fetchJson(fetchFn, url, init, timeoutMs);
  } catch (e: any) {
    if (!isEdgeBlock(e)) throw e;
    onRetry?.(e);
    if (EDGE_RETRY.ms > 0) await new Promise((r) => setTimeout(r, EDGE_RETRY.ms));
    return await fetchJson(fetchFn, url, init, timeoutMs);
  }
}
