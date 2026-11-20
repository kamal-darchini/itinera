// JSON over HTTP with a hard timeout. The fetch function is injected so tests
// replay recorded responses and never touch the network.

export type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>;

export class HttpError extends Error {
  status: number;
  /** The provider's own error type and message, when its body has them (Anthropic: {error: {type, message}}). */
  detail?: { type?: string; message?: string };
  constructor(message: string, status: number, detail?: { type?: string; message?: string }) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

/** Only `type` and `message` from an error body, trimmed: never the whole body, headers or keys. */
async function errorDetail(res: { json(): Promise<any> }): Promise<{ type?: string; message?: string } | undefined> {
  try {
    const body = await res.json();
    const e = body && typeof body === 'object' ? body.error || body : null;
    if (!e || typeof e !== 'object') return undefined;
    const pick = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : undefined);
    const d = { type: pick(e.type), message: pick(e.message) };
    return d.type || d.message ? d : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchJson(fetchFn: FetchLike, url: string, init: any, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      // Never echo the body: some providers repeat the request, key included.
      throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}`, res.status, await errorDetail(res));
    }
    return await res.json();
  } catch (e: any) {
    if (e && e.name === 'AbortError') throw new HttpError(`timeout after ${timeoutMs} ms (${new URL(url).host})`, 0);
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
