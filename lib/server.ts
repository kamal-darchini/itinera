// Server wiring shared by the API routes: settings, store, cost guard, data.
// Read once per server instance (Cloud Run: max 1 instance, so one copy).

import config from '../config/good-criteria.json' with { type: 'json' };
import places from '../fixtures/places.json' with { type: 'json' };
import airports from '../fixtures/airports.json' with { type: 'json' };
import offers from '../fixtures/sample-offers.json' with { type: 'json' };
import { readSettings } from './settings.ts';
import { getStore } from './store/index.ts';
import { Budget } from './cost.ts';
import { chooseSources } from './providers/index.ts';
import type { FetchLike } from './http.ts';
import { loadLearned } from './places-learned.ts';
import { ensureSamples, sampleLearned } from './samples.ts';

export const DATA = { config, places, airports, offers } as any;

export async function serverDeps() {
  const settings = readSettings();
  const store = await getStore(settings);
  const budget = new Budget(settings, store);
  await loadLearned(store, DATA); // any city (Kamal, 2026-11-21): the cities Claude looked up before
  sampleLearned(DATA); // DEMO-2: the places the samples use
  await ensureSamples(store); // DEMO-1 (#111): the sample trips, stored once per instance
  return { settings, store, budget, sources: chooseSources(settings), fetch: globalThis.fetch as unknown as FetchLike, data: DATA };
}

/** Today on the server, or the browser's date if it is within a day of it (time zones). */
export function todayFrom(clientToday: unknown): string {
  const server = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (typeof clientToday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(clientToday)) {
    const diff = Math.abs(Date.parse(clientToday) - Date.parse(iso(server)));
    if (diff <= 86400000) return clientToday;
  }
  return iso(server);
}

export function jsonError(status: number, message: string) {
  return Response.json({ message }, { status });
}
