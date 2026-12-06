// Phase 1 test helpers: settings with fake keys, a replaying fetch that
// records every call (and fails the test on any unexpected URL), the real
// fixtures, and a fixed clock.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSettings } from '../../lib/settings.ts';
import type { Settings } from '../../lib/settings.ts';
import { MemoryStore } from '../../lib/store/memory.ts';
import { Budget } from '../../lib/cost.ts';
import { resetHotelTypeCache } from '../../lib/providers/liteapi.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const json = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
export const recorded = (name: string) => json(`tests/recorded/${name}`);

export const data = {
  places: json('fixtures/places.json'),
  airports: json('fixtures/airports.json'),
  offers: json('fixtures/sample-offers.json'),
  config: json('config/good-criteria.json'),
};

export const NOW = Date.parse('2026-11-16T18:00:00Z');
export const TODAY = '2026-11-16';
export const clock = () => new Date(NOW);

/** Settings as on a live deploy: kill switch on, every key set (fake values). */
export function liveSettings(extra: Record<string, string> = {}): Settings {
  return readSettings({
    ITINERA_SEARCH_ENABLED: 'true',
    ANTHROPIC_API_KEY: 'test-anthropic', TRAVELPAYOUTS_TOKEN: 'test-tp', IGNAV_API_KEY: 'test-ig', LITEAPI_KEY: 'test-la',
    ...extra,
  });
}

export function budgetFor(settings: Settings, store = new MemoryStore()) {
  resetHotelTypeCache(); // each test starts cold, so call counts don't depend on test order
  return { store, budget: new Budget(settings, store, clock) };
}

export type Call = { url: string; init: any };
type Route = { match: (url: string, init: any) => boolean; respond: (url: string, init: any) => { status?: number; body?: any } | Promise<any> };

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

/** RESORT-1: the kind-of-stay call (lib/stay-style.ts) runs beside every reading; tests that count the reading's own calls leave it out. */
export const isStyleCall = (init: any) => /"gateway"/.test(String((init && init.body) || ''));
export const noStyle = (calls: Call[]) => calls.filter((c) => !isStyleCall(c.init));

/** Routes answering like every provider, from tests/recorded. */
export function providerRoutes(): Route[] {
  return [
    { match: (u) => u.startsWith('https://api.travelpayouts.com/aviasales/v3/prices_for_dates'), respond: () => ({ body: recorded('travelpayouts-sea-lis.json') }) },
    { match: (u) => u === 'https://ignav.com/api/fares/round-trip', respond: () => ({ body: recorded('ignav-sea-lis.json') }) },
    { match: (u) => u === 'https://ignav.com/api/fares/booking-links', respond: () => ({ body: recorded('ignav-booking-links.json') }) },
    { match: (u) => u === 'https://api.liteapi.travel/v3.0/data/hotelTypes', respond: () => ({ body: recorded('liteapi-hotel-types.json') }) },
    { match: (u) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotels'), respond: () => ({ body: recorded('liteapi-data-hotels.json') }) },
    { match: (u) => u === 'https://api.liteapi.travel/v3.0/hotels/rates', respond: () => ({ body: recorded('liteapi-rates-lis.json') }) },
    { match: (u) => u === 'https://api.anthropic.com/v1/messages', respond: () => ({ body: recorded('anthropic-intake.json') }) },
  ];
}

/** A Seattle → Lisbon brief, Oct 4 – 11 2027, 2 adults, no toggles. */
export async function lisbonBrief() {
  const { parseTrip } = await import('../../src/intake/parse.js');
  return parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', data.places, TODAY);
}

export const never = { match: () => true, respond: () => { throw new Error('network must not be used'); } };
