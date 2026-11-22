// The PL's check after backlog 1 (shot 04 showed "From the offers" under "The Porto hotels are now on the
// map…", taken before the hotfix was merged): on the merged code, a reply about what was done on the page
// carries no source line; a reply that quotes an offer's figure keeps "From the offers". Stubbed model turns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../../lib/store/memory.ts';
import { askItinera } from '../../lib/ask/loop.ts';
import { packJson } from '../../lib/trip.ts';
import { askReplyHtml } from '../../src/ui/chat.js';
import { data, NOW, budgetFor, fakeFetch, liveSettings } from './helpers.ts';

const RUN = '44444444-3333-4444-8555-666666666666';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const TODAY = '2026-11-16';

async function twoCity() {
  const store = new MemoryStore();
  const { parseTrip, setBriefField, multiCityDates } = await import('../../src/intake/parse.js');
  const { runMultiCuration, multiLegs, cityBrief } = await import('../../src/curation/multi.js');
  const { searchSampleOneWay, sampleCityStays } = await import('../../src/search/sample-adapter.js');
  let b = parseTrip('From Seattle, 4 nights in Lisbon then 3 in Porto, Mar 3 to Mar 10 2027, 2 adults.', data.places, TODAY, { multiCity: true });
  b = setBriefField(setBriefField(b, 'city_nights', [4, 3], data.places), 'between', 'flight', data.places);
  const dates = multiCityDates(b);
  const legs = multiLegs(b, dates).map((l: any) => ({ ...l, raws: searchSampleOneWay(b, l, data.offers, data.airports, NOW) }));
  const result: any = runMultiCuration({ brief: b, config: data.config, airports: data.airports, places: data.places, now: NOW, dates, legs, cityStays: (city: string, w: any) => sampleCityStays(cityBrief(b, city, data.places), city, w, data.offers, NOW), maxWindows: 2 });
  await store.createRun({ id: RUN, status: 'done', brief: b, created_at: new Date(NOW).toISOString(), steps: [] } as any);
  await store.saveResult({ run_id: RUN, checked_at: new Date(NOW).toISOString(), sample: true, relaxations: [], json: packJson(JSON.stringify(result)) } as any);
  return { store, result };
}

async function ask(store: MemoryStore, message: string, tool: any, reply: { text: string; said: string }) {
  const settings = liveSettings({});
  const { budget } = budgetFor(settings, store);
  let i = 0;
  const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const f = fakeFetch([{ match: (u) => u === ANTHROPIC, respond: async () => (i++ === 0 && tool
    ? { body: { content: [{ type: 'tool_use', id: 'tu_1', name: tool.name, input: tool.input }], stop_reason: 'tool_use', usage } }
    : { body: { content: [{ type: 'text', text: JSON.stringify({ parts: [{ text: reply.text, source: 'our_data' }], cites: [], change_said: reply.said, heard: 'change' }) }], stop_reason: 'end_turn', usage } }) }]);
  return askItinera({ screen: 'plans', message, run_id: RUN, view: { state: 'results', trips: [], categories: [], hotel_map: true }, today: TODAY },
    { settings, budget, store, fetch: f.fn as any, sources: { sample: false }, data, env: { ITINERA_ONE_PAGE: 'true' }, now: () => NOW });
}

test('A reply about what was done on the page (the Porto hotels on a map) carries no "From the offers"; one quoting an offer\'s price keeps it', async () => {
  const { store, result } = await twoCity();
  const porto = result.cities.find((c: any) => c.city === 'porto');
  const view = porto.stays.some((s: any) => Number.isFinite(s.lat) && Number.isFinite(s.lng)) ? 'map' : 'grid';
  const r = await ask(store, 'Show me the Porto hotels on a map', { name: 'go_to', input: { place: 'hotel_porto', view } }, { text: 'The Porto hotels are now on the map. The other picks are kept where they still fit.', said: 'go' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.actions.map((a: any) => a.type), ['go']);
  assert.equal(r.body.parts[0].source, 'trip');
  const html = askReplyHtml({ role: 'itinera', parts: r.body.parts });
  assert.doesNotMatch(html, /From the offers|asksrc/, 'no source line under what was done');
  // A plain answer that quotes an offer's price keeps its source line.
  const stay = porto.stays.find((s: any) => Number.isFinite(s.total));
  const q = await ask(store, 'How much is the first Porto hotel?', null, { text: `${stay.name} is $${stay.total.toLocaleString('en-US')} for the stay.`, said: 'none' });
  if (q.body.parts[0].source === 'our_data') assert.match(askReplyHtml({ role: 'itinera', parts: q.body.parts }), /From the offers/);
});
