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
}
