// Sample-data sources (Phase 0 fixtures). Used whenever a provider key is
// missing or the kill switch is off. Never costs anything.

import { searchSample, datedStay, searchSampleOneWay, sampleCityStays } from '../../src/search/sample-adapter.js';
import type { FlightSource, StaySource, Brief, StayWindow, SourceContext, FlightLeg } from './types.ts';

export const fixtureFlights: FlightSource = {
  name: 'Sample data',
  sample: true,
  async search(brief: Brief, ctx: SourceContext) {
    return searchSample(brief, ctx.data.offers, ctx.data.airports, ctx.now).flights;
  },
  // Loop 7: one-way sample legs.
  async searchOneWay(brief: Brief, leg: FlightLeg, ctx: SourceContext) {
    return searchSampleOneWay(brief, leg, ctx.data.offers, ctx.data.airports, ctx.now);
  },
};

export const fixtureStays: StaySource = {
  name: 'Sample data',
  sample: true,
  async search(brief: Brief, win: StayWindow, ctx: SourceContext) {
    const route = ctx.data.offers.routes[`${brief.origin.value}>${brief.destination.value}`];
    // Loop 7: a city of a 2-city trip may have no round-trip route of its own.
    if (!route) return sampleCityStays(brief, brief.destination.value, win, ctx.data.offers, ctx.now);
    return route.stays.map((fx: any) => datedStay(fx, brief, ctx.data.offers.sources, ctx.now, win));
  },
};
