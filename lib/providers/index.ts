// Choose the sources for a search from settings.
//
// Rules:
//   - Kill switch off (the default) → sample data for everything, no paid call.
//   - Live prices only when BOTH a flight source and the stay source have keys:
//     a plan total mixing real fares with sample hotels would look real and
//     not be. Otherwise the whole search runs on sample data and says so.
//   - The live check (Ignav) runs only when flights come from Travelpayouts
//     (cached) and an Ignav key is set; with ITINERA_FLIGHT_SOURCE=ignav the
//     search itself is live.

import type { Settings } from '../settings.ts';
import type { FlightSource, StaySource, LiveCheck, FlightRecheck } from './types.ts';
import { fixtureFlights, fixtureStays } from './fixtures.ts';
import { travelpayoutsFlights, travelpayoutsMonthFares } from './travelpayouts.ts';
import type { MonthFareSource } from './travelpayouts.ts';
import { ignavFlights, ignavLiveCheck, ignavRecheck, ignavBookingPick } from './ignav.ts';
import { ignavFareChecker, type FareChecker } from '../fare-check.ts';
import { liteapiStays } from './liteapi.ts';
import { watchSource } from '../provider-health.ts';

export type Sources = {
  flights: FlightSource;
  stays: StaySource;
  liveCheck: LiveCheck | null;
  // Decision #65: the better-cabin search (Ignav only: Travelpayouts has no cabin). Null on sample data.
  upgrade?: FlightSource | null;
  // Roadmap #6: when Ignav is the flight source and fails (twice), the cached
  // Travelpayouts fares if a token is set, labelled as cached. Null otherwise.
  fallbackFlights?: FlightSource | null;
  // Roadmap #3: cached month fares for nearby dates (±2 days), when a Travelpayouts token is set. Null otherwise.
  nearby?: MonthFareSource | null;
  // Decision #86: re-check a flight the last search offered by its Ignav id, when an Ignav key is set. Null otherwise.
  recheck?: FlightRecheck | null;
  // B5 fare truth (lib/fare-check.ts): the top flights' fares checked by Ignav id, when an Ignav key is set. Null otherwise.
  fareCheck?: FareChecker | null;
  sample: boolean;
  why: string; // shown in /api/health and the run trace
};

export function chooseSources(s: Settings, env: Record<string, string | undefined> = process.env): Sources {
  const sample = (why: string): Sources => ({ flights: fixtureFlights, stays: fixtureStays, liveCheck: null, sample: true, why });
  if (!s.searchEnabled) return sample('Paid calls are off (ITINERA_SEARCH_ENABLED is not "true").');

  const flightKey = s.flightSearchSource === 'ignav' ? s.keys.ignav : s.keys.travelpayouts;
  if (!flightKey) return sample(`No key for the flight source (${s.flightSearchSource}).`);
  if (!s.keys.liteapi) return sample('No LiteAPI key, so no real hotel prices.');

  // Roadmap 10: the two main sources record each answer, so Home can say when one is failing now (lib/provider-health.ts).
  const flights = watchSource(s.flightSearchSource === 'ignav' ? ignavFlights(s.keys.ignav!) : travelpayoutsFlights(s.keys.travelpayouts!));
  const liveCheck = s.flightSearchSource === 'travelpayouts' && s.keys.ignav ? ignavLiveCheck(s.keys.ignav) : null;
  // Loop 7: a 2-city trip searches one-way legs; Ignav does them even when Travelpayouts is the round-trip source.
  if (!flights.searchOneWay && s.keys.ignav) flights.searchOneWay = ignavFlights(s.keys.ignav).searchOneWay;
  return {
    flights,
    stays: watchSource(liteapiStays(s.keys.liteapi, env.ITINERA_LITEAPI_BOOKING_URL || null, s.allowUnlinkedStays)),
    liveCheck,
    upgrade: s.keys.ignav ? (flights.name === 'Ignav' ? flights : ignavFlights(s.keys.ignav)) : null,
    fallbackFlights: s.flightSearchSource === 'ignav' && s.keys.travelpayouts ? travelpayoutsFlights(s.keys.travelpayouts) : null,
    nearby: s.keys.travelpayouts ? travelpayoutsMonthFares(s.keys.travelpayouts) : null,
    recheck: s.keys.ignav ? ignavRecheck(s.keys.ignav) : null,
    fareCheck: s.keys.ignav ? ignavFareChecker((id, ctx) => ignavBookingPick(s.keys.ignav!, id, ctx)) : null,
    sample: false,
    why: `Live: ${flights.name}${liveCheck ? ' + Ignav live check' : ''}, LiteAPI.`,
  };
}
