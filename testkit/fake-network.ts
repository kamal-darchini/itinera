// Fake network for tests and evals: a replaying fetch that records every call and throws on any
// unexpected URL, plus a route that forbids the network. Used by tests/phase1 and evals/harness.

export type Call = { url: string; init: any };
export type Route = { match: (url: string, init: any) => boolean; respond: (url: string, init: any) => { status?: number; body?: any } | Promise<any> };

/** A fetch that answers from routes and records calls. Unknown URLs throw. */
export function fakeFetch(routes: Route[]) {
  const calls: Call[] = [];
  const fn = async (url: string, init: any = {}) => {
    calls.push({ url, init });
    const r = routes.find((x) => x.match(url, init));
    if (!r) throw new Error(`unexpected network call: ${url}`);
    const out = await r.respond(url, init);
    const status = out.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => out.body, text: async () => JSON.stringify(out.body) };
  };
  return { fn, calls };
}

export const never = { match: () => true, respond: () => { throw new Error('network must not be used'); } };
