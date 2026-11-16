// Sample-data sources (Phase 0 fixtures). Used whenever a provider key is
// missing or the kill switch is off. Never costs anything.

import { searchSample, datedStay } from '../../src/search/sample-adapter.js';
import type { FlightSource, StaySource, Brief, StayWindow, SourceContext } from './types.ts';

export const fixtureFlights: FlightSource = {
  name: 'Sample data',
  sample: true,
  async search(brief: Brief, ctx: SourceContext) {
    return searchSample(brief, ctx.data.offers, ctx.data.airports, ctx.now).flights;
  },
};

export const fixtureStays: StaySource = {
  name: 'Sample data',
  sample: true,
  async search(brief: Brief, win: StayWindow, ctx: SourceContext) {
    const route = ctx.data.offers.routes[`${brief.origin.value}>${brief.destination.value}`];
    if (!route) return [];
    return route.stays.map((fx: any) => datedStay(fx, brief, ctx.data.offers.sources, ctx.now, win));
  },
};
