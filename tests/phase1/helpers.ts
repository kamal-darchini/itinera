// Phase 1 test helpers. The shared parts (fake fetch, settings with fake keys, budget, fixed clock,
// fixtures, sample brief) live in testkit/ and are re-exported here; the rest is used only by tests.

import { json } from '../../testkit/index.ts';
import type { Call, Route } from '../../testkit/index.ts';

export * from '../../testkit/index.ts';

export const recorded = (name: string) => json(`tests/recorded/${name}`);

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
