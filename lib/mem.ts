// MEM-1: the heap, measured per search and guarded while big answers are read.
//
// Cloud Run's 512 MiB gives Node a heap of about 256 MB. A search's rates answers are read item by item
// (lib/json-items.ts), so they never sit in memory whole; this guard is the last line: while reading,
// a heap past HEAP_GUARD of its limit stops the read (what was priced is kept, the log says so) instead
// of the process dying mid-search. One log line per search gives the peak (counts only, no trip details).

import v8 from 'node:v8';

const MB = 1048576;
/** The share of the heap limit past which a big read stops (keeping what it has). */
export const HEAP_GUARD = 0.8;

export const heapUsed = () => process.memoryUsage().heapUsed;
export const heapLimit = () => v8.getHeapStatistics().heap_size_limit;
export const mb = (n: number) => Math.round(n / MB);

/** True when the heap is past `frac` of its limit (tests pass their own `used`/`limit`). */
export function heapTight(frac = HEAP_GUARD, used = heapUsed(), limit = heapLimit()): boolean {
  return limit > 0 && used > frac * limit;
}

/** A light sampler for one search: the highest heap seen (every 100 ms and at each mark), never keeping the process up. */
export function memWatch(everyMs = 100) {
  let peak = heapUsed();
  const look = () => { const h = heapUsed(); if (h > peak) peak = h; };
  const timer = setInterval(look, everyMs);
  (timer as any).unref?.();
  return {
    mark: look,
    done() {
      look();
      clearInterval(timer);
      return { peak_heap_mb: mb(peak), heap_mb: mb(heapUsed()), heap_limit_mb: mb(heapLimit()), rss_mb: mb(process.memoryUsage().rss) };
    },
  };
}
