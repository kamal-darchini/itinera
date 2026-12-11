// Settings, budget and a fixed clock for tests and evals: live-like settings with fake keys and a
// cost budget on a memory store. Used by tests/phase1 and evals/harness.

import { readSettings } from '../lib/settings.ts';
import type { Settings } from '../lib/settings.ts';
import { MemoryStore } from '../lib/store/memory.ts';
import { Budget } from '../lib/cost.ts';
import { resetHotelTypeCache } from '../lib/providers/liteapi.ts';

export const NOW = Date.parse('2026-11-16T18:00:00Z');
export const TODAY = '2026-11-16';
export const clock = () => new Date(NOW);

/** Settings as on a live deploy: kill switch on, every key set (fake values). */
export function liveSettings(extra: Record<string, string> = {}): Settings {
  return readSettings({
    ITINERA_SEARCH_ENABLED: 'true',
    // B5: the fare checks (lib/fare-check.ts) are off unless a test asks for them, so other tests' call counts and
    // prices stay as recorded (the shared booking-links fixture answers every id with one seller price).
    ITINERA_FARE_CHECKS: '0',
    ANTHROPIC_API_KEY: 'test-anthropic', TRAVELPAYOUTS_TOKEN: 'test-tp', IGNAV_API_KEY: 'test-ig', LITEAPI_KEY: 'test-la',
    ...extra,
  });
}

export function budgetFor(settings: Settings, store = new MemoryStore()) {
  resetHotelTypeCache(); // each test starts cold, so call counts don't depend on test order
  return { store, budget: new Budget(settings, store, clock) };
}
