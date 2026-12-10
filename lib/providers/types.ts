// One interface per kind of source. Raw offers use the shape the curation
// engine's normalize.js reads (see data/sample-offers.json after dating,
// and src/search/sample-adapter.js), so every source feeds the same checks.

import type { Budget } from '../cost.ts';
import type { FetchLike } from '../http.ts';

export type Brief = any; // the intake brief (src/intake/parse.js shape)
export type RawFlight = any; // normalize.js normalizeFlight input
export type RawStay = any; // normalize.js normalizeStay input
export type StayWindow = { check_in: string; check_out: string; nights: number; key: string };

export type SourceContext = {
  budget: Budget;
  fetch: FetchLike;
  timeoutMs: number;
  /** FLIGHT-RELY: the flight search calls' own timeout (Ignav); timeoutMs when not set. */
  flightTimeoutMs?: number;
  now: number;
  data: { places: any; airports: any; offers: any; hotelsPerCall?: number; hotelsPerSearch?: number };
  /** Sources report what they got (per stay window) so a run never ends with an unexplained 0. */
  onStats?: (stats: StayStats) => void;
  /** MEM-1: the run's own tally of every window's stats (kept through the ctx copies a run makes), for its memory line. */
  tally?: (stats: StayStats) => void;
};

/** What a stay search got back for one window: logged and saved in the run trace. */
export type StayStats = {
  source: string;
  check_in: string;
  check_out: string;
  query: string; // which hotel-list query produced the hotels
  hotels: number; // hotels returned by the list call(s)
  with_coords: number; // of those, with latitude/longitude
  rate_hotels: number; // hotels with at least one rate
  rate_entries: number; // rates across them
  stays: number; // raw stays mapped (before the checks)
  retries?: number; // PM-11: timeouts retried once in this window
  pool?: number; // Kamal #72: hotels asked for in the content call (ITINERA_HOTELS_PER_SEARCH)
  rate_calls?: number; // Kamal #72: rates calls made (batches of hotelsPerRatesCall)
  rates_capped?: boolean; // Kamal #72: a later batch was refused by the daily cap; the batches before it are kept
  rooms?: number; // L7-T3: rooms asked for (only when more than 1)
  multi_room_missing?: number; // L7-T3: hotels with rates, but none for all the rooms together
  multi_room_fallback?: number; // L7-T3: hotels kept by matching rooms without occupancyNumber
  areas?: number; radius_m?: number; // HOTEL-1: the hotel list's radius around the stay area (4 km around the centre by default)
  area_empty?: boolean; // HOTEL-1: the source listed no hotel in the area the traveler asked for
  rates_mb?: number; // MEM-1: the rates answers' size, read item by item (never held whole)
  rates_cut?: 'bytes' | 'memory' | 'time'; // MEM-1: a rates answer stopped early (too big, the heap past its guard, or too slow); what was read is kept
  rates_skipped?: number; // MEM-1: hotels whose own rates were too big to read (or unreadable)
};

export interface FlightSource {
  name: string;
  /** true when results are sample data, not a provider's. */
  sample: boolean;
  search(brief: Brief, ctx: SourceContext, opts?: FlightSearchOpts): Promise<RawFlight[]>;
  /** Loop 7 (multi-city): one one-way search for one leg (city keys and the leg's date). */
  searchOneWay?(brief: Brief, leg: FlightLeg, ctx: SourceContext, opts?: FlightSearchOpts): Promise<RawFlight[]>;
}

/** CABIN-3: what a cabin fallback found (the asked cabin's count, then economy's), per search or per leg. */
export type CabinFallbackFact = { asked_cabin: string; found: number; fallback: 'economy'; fallback_found: number; leg?: { from: string; to: string } };
/** CABIN-3: the main search opts in to the economy fallback by passing onCabinFallback (sources without cabins ignore it). */
/** NOAIR-3: a flight call that timed out or failed during the search (a retry, the economy or nonstop call), so an empty
 * answer is never read as "no flights" (Kamal: Seattle to Toulon timed out and was told "found none"). */
export type FlightTrouble = { kind: 'timeout' | 'error'; where: string; message: string };
export type FlightSearchOpts = { onCabinFallback?: (fact: CabinFallbackFact) => void; onTrouble?: (t: FlightTrouble) => void };

/** One flight leg of a 2-city trip (R49). */
export type FlightLeg = { key: string; from: string; to: string; date: string; from_airport?: string; to_airport?: string }; // P5: a stop's gateway

export interface StaySource {
  name: string;
  sample: boolean;
  search(brief: Brief, win: StayWindow, ctx: SourceContext): Promise<RawStay[]>;
}

/** Fills in what a cached fare lacks (segments, a current price) from a live source. */
export interface LiveCheck {
  name: string;
  enrich(brief: Brief, flights: RawFlight[], ctx: SourceContext): Promise<{ flights: RawFlight[]; matched: number; updatedPrices: number }>;
}

/**
 * Decision #86: re-check one itinerary a past search offered, by the source's own id (Ignav
 * booking-links). One capped call; throws BudgetRefused at the cap or with the kill switch.
 * `flight`: the itinerary as a raw flight (`rechecked: true`), or null when the source gave no
 * priced itinerary for this trip; `link`: the airline's own https booking link, when it gave one.
 */
export type RecheckResult = { flight: RawFlight | null; link: string | null; why: string };
export interface FlightRecheck {
  name: string;
  /** `leg`: a 2-city leg (a one-way itinerary is expected); none: the trip's round trip. */
  recheck(brief: Brief, id: string, ctx: SourceContext, leg?: FlightLeg): Promise<RecheckResult>;
}

/** A source that can't serve this request at all; `message` is shown to the traveler. */
export class SourceUnsupported extends Error {}

/** Thrown when the cost guard says no; the orchestrator falls back and says so. */
export class BudgetRefused extends Error {
  reason: string;
  constructor(source: string, reason: string) {
    super(`${source}: ${reason}`);
    this.reason = reason;
  }
}
