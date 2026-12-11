// Roadmap #6: the last failure per source (Ignav, Aviasales, LiteAPI, ...),
// kept in memory on this instance and shown by /api/health. It is lost on a
// restart and is per instance: enough to see "LiteAPI timed out 4 min ago"
// without opening the logs. Only the error's own message, trimmed: HttpError
// messages name the status and host, never the body, headers or keys.

export type SourceFailure = { at: string; message: string; count: number };

const failures = new Map<string, SourceFailure>();

/** Never let a key-shaped string through, even if a provider echoes one in an error message. */
function clean(message: string): string {
  return message.replace(/(api[_-]?key|token|x-api-key|x-access-token)\s*[=:]\s*\S+/gi, '$1=[hidden]').slice(0, 200);
}

export function recordFailure(source: string, err: unknown, now: number = Date.now()): void {
  const message = clean(String((err as any)?.message || err || 'unknown error'));
  const prev = failures.get(source);
  failures.set(source, { at: new Date(now).toISOString(), message, count: (prev?.count || 0) + 1 });
}

/** { source: { at, message, count } } for every source that has failed since this instance started. */
export function lastFailures(): Record<string, SourceFailure> {
  return Object.fromEntries([...failures.entries()].map(([k, v]) => [k, { ...v }]));
}

/** Tests only. */
export function resetFailures(): void {
  failures.clear();
  successes.clear();
}

// Roadmap 10: "failing now", for the one calm line on Home before a search. A source is failing now when its last
// answer on this instance was a failure, within the last DOWN_FRESH_MS. Any good answer after it clears it, and an
// old failure fades on its own. An engineering freshness window, not a traveler threshold.
export const DOWN_FRESH_MS = 15 * 60_000;
const successes = new Map<string, number>();

/** A source answered (an empty answer is still an answer). */
export function recordSuccess(source: string, now: number = Date.now()): void {
  successes.set(source, now);
}

/** The names, of those asked, whose last answer was a recent failure. */
export function providersDown(names: string[], now: number = Date.now()): string[] {
  return names.filter((name) => {
    const f = failures.get(name);
    if (!f) return false;
    const at = Date.parse(f.at);
    return now - at <= DOWN_FRESH_MS && at > (successes.get(name) ?? -Infinity);
  });
}

/**
 * Wrap a flight or stay source so each answered call records a success (failures are recorded where they are
 * handled: lib/trip-search.ts, lib/split-shift.ts, lib/cabin.ts). Returns the same object; wrapping twice is a no-op.
 */
export function watchSource<T extends { name: string }>(src: T, now: () => number = Date.now): T {
  const s = src as any;
  if (!s || s.__watched) return src;
  for (const m of ['search', 'searchOneWay']) {
    const orig = s[m];
    if (typeof orig !== 'function') continue;
    s[m] = async (...args: unknown[]) => {
      const r = await orig.apply(s, args);
      recordSuccess(s.name, now());
      return r;
    };
  }
  Object.defineProperty(s, '__watched', { value: true });
  return src;
}
