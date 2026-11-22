// SPEED-1: at most `n` tasks at once, started in the order they were asked for.
// A 2-city search keeps its hotel searches (stay windows) under one of these, so LiteAPI never has
// more than `n` windows in flight for a run (ITINERA_STAYS_CONCURRENCY, default 2: what a 1-city
// search has always done). The tasks' own calls are unchanged: this only decides when each starts.

export type Limiter = <T>(task: () => Promise<T>) => Promise<T>;

export function limiter(n: number): Limiter {
  const max = Math.max(1, Math.floor(n) || 1);
  let active = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    while (active < max && waiting.length) {
      active += 1;
      waiting.shift()!();
    }
  };
  return <T>(task: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    waiting.push(() => {
      Promise.resolve().then(task).then(resolve, reject).finally(() => { active -= 1; next(); });
    });
    next();
  });
}
