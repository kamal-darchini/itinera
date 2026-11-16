// JSON over HTTP with a hard timeout. The fetch function is injected so tests
// replay recorded responses and never touch the network.

export type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>;

export class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function fetchJson(fetchFn: FetchLike, url: string, init: any, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      // Never echo the body: some providers repeat the request, key included.
      throw new HttpError(`HTTP ${res.status} from ${new URL(url).host}`, res.status);
    }
    return await res.json();
  } catch (e: any) {
    if (e && e.name === 'AbortError') throw new HttpError(`timeout after ${timeoutMs} ms (${new URL(url).host})`, 0);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
