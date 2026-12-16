// STUCK-1 (Kamal, 2026-12-07): after a search with no flights (or a failed flight search), one small Haiku call words
// the question and picks popup or chat from the moment. No code rule; when the call fails, no ask (the page asks in the
// chat with a notice). PLACE-2: the place lookup thinks first.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCity, mergeLearned, placeAirports, resetLearnedForTests, buildCityRequest } from '../../lib/places-learned.ts';
import { settleNoFlights } from '../../lib/no-flights.ts';
import { askStuck, checkStuck, stuckFacts, stuckSchema, buildStuckRequest, STUCK_MAX_TOKENS } from '../../lib/stuck-ask.ts';
import { parseTrip } from '../../src/intake/parse.js';
import { data, liveSettings, budgetFor, fakeFetch } from './helpers.ts';

const DAY = '2026-11-16';
const ZARAGOZA = {
  found: true, ask: '', name: 'Zaragoza', country: 'ES', own_airport: true, airport: 'ZAZ', airport_city: 'Zaragoza', search_code: '', airport_tz: 'Europe/Madrid', airport_lat: 41.6662, airport_lng: -1.0415,
  ground_minutes: 0, ground_mode: 'none', airport_why: '', airports_ask_as: 'chat',
  other_airports: [
    { airport: 'MAD', city: 'Madrid', country: 'ES', tz: 'Europe/Madrid', lat: 40.4936, lng: -3.5668, minutes: 135, mode: 'train', why: 'shorter high-speed rail ride, many long-haul flights' },
    { airport: 'BCN', city: 'Barcelona', country: 'ES', tz: 'Europe/Madrid', lat: 41.2974, lng: 2.0833, minutes: 170, mode: 'train', why: 'about 2.5 hours by AVE, big hub' },
  ],
  center: 'Casco Antiguo', center_lat: 41.6561, center_lng: -0.8773, center_aliases: [], areas: [{ name: 'Casco Antiguo', lat: 41.6561, lng: -0.8773 }], aliases: ['zaragoza'], region: 'Europe',
};
const withZaragoza = () => {
  const d: any = { ...data, ...structuredClone({ places: data.places, airports: data.airports }) };
  const c: any = checkCity(ZARAGOZA, 'Zaragoza');
  mergeLearned(d, { cities: { [c.key]: c.city }, airports: { ZAZ: c.airport, ...placeAirports(c.city) } });
  return d;
};
const reply = (obj: any) => ({ status: 200, body: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 400, output_tokens: 60 } } });
const anthropic = (respond: any) => ({ match: (u: string) => u.includes('anthropic.com'), respond });
const settle = async (d: any, fetch: any, settings: any, trouble: any[] = []) => {
  const { budget } = budgetFor(settings);
  const brief = parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY);
  const result: any = { plans: [], flights: [] };
  await settleNoFlights(result, brief, { runId: 't', trouble, flightSource: 'ignav', liveSource: 'ignav', nearby: null, budget, fetch, now: Date.parse(DAY), data: d, settings });
  return result;
};
beforeEach(() => resetLearnedForTests());

test('PLACE-2: the place lookup\'s deep pass thinks first; a reason holding a time is dropped (minutes carries the ride)', () => {
  const req: any = buildCityRequest('Zaragoza', liveSettings(), 'deep');
  assert.deepEqual([req.thinking, req.output_config.effort], [{ type: 'adaptive' }, 'medium']);
  const c: any = checkCity(ZARAGOZA, 'Zaragoza');
  assert.deepEqual(c.city.alt_airports.map((o: any) => [o.airport, o.minutes, o.why || '']), [['MAD', 135, 'shorter high-speed rail ride, many long-haul flights'], ['BCN', 170, '']]);
});

test('STUCK-1: the template is the line and ask_as; the request is small, cached and without thinking', () => {
  const s = liveSettings();
  assert.deepEqual(stuckSchema().required, ['line', 'ask_as']);
  assert.deepEqual(stuckSchema().properties.ask_as.enum, ['chat', 'popup']);
  const req: any = buildStuckRequest('x', s);
  assert.deepEqual([req.model, req.max_tokens, req.thinking, req.system[0].cache_control], [s.llm.model, STUCK_MAX_TOKENS, { type: 'disabled' }, { type: 'ephemeral' }]);
});

test('STUCK-1: no flights → the AI\'s line and its choice (popup) ride on result.no_flights; one call, cost settled', async () => {
  const d = withZaragoza();
  const f = fakeFetch([anthropic(() => reply({ line: 'No flights reach Zaragoza (ZAZ) on May 13. Search Madrid (MAD) instead, about 2h 15 min by train?', ask_as: 'popup' }))]);
  const r = await settle(d, f.fn, liveSettings());
  assert.deepEqual(r.no_flights.options.map((o: any) => o.airport), ['MAD', 'BCN']);
  assert.deepEqual(r.no_flights.ask, { line: 'No flights reach Zaragoza (ZAZ) on May 13. Search Madrid (MAD) instead, about 2h 15 min by train?', ask_as: 'popup' });
  assert.equal(f.calls.length, 1);
  const facts = JSON.parse(f.calls[0].init.body).messages[0].content;
  assert.match(facts, /Madrid \(MAD\), about 2h 15 min by train \(135 min\)/);
  assert.match(facts, /waiting on the results page/);
});

test('STUCK-1: the AI may say chat; a failed call or a made-up number leaves no ask (the page falls back to the chat and a notice)', async () => {
  const d = withZaragoza();
  const chat = await settle(d, fakeFetch([anthropic(() => reply({ line: 'Nothing flies to Zaragoza (ZAZ) then. Try Madrid (MAD)?', ask_as: 'chat' }))]).fn, liveSettings());
  assert.equal(chat.no_flights.ask.ask_as, 'chat');
  const down = await settle(d, fakeFetch([anthropic(() => ({ status: 500, body: { error: { type: 'api_error' } } }))]).fn, liveSettings());
  assert.ok(down.no_flights && !down.no_flights.ask);
  const invented = await settle(d, fakeFetch([anthropic(() => reply({ line: 'Madrid (MAD) has flights from $412.', ask_as: 'popup' }))]).fn, liveSettings());
  assert.equal(invented.no_flights.ask, undefined);
  // No settings (tests, the old callers): no call at all.
  const none = fakeFetch([]);
  const { budget } = budgetFor(liveSettings());
  const result: any = { plans: [], flights: [] };
  await settleNoFlights(result, parseTrip('Seattle to Zaragoza, May 13 to 22 2027, 2 adults', d.places, DAY), { runId: 't', trouble: [], flightSource: 'ignav', liveSource: 'ignav', nearby: null, budget, fetch: none.fn, now: Date.parse(DAY), data: d });
  assert.deepEqual([none.calls.length, result.no_flights.ask], [0, undefined]);
});

test('STUCK-1: a timed-out flight search is described as not finished, and its ask rides on search_failed', async () => {
  const d = withZaragoza();
  const f = fakeFetch([anthropic(() => reply({ line: 'The flight search to Zaragoza (ZAZ) timed out. Try again, or search Madrid (MAD)?', ask_as: 'popup' }))]);
  const r = await settle(d, f.fn, liveSettings(), [{ where: 'ignav', kind: 'timeout' }]);
  assert.equal(r.no_flights, undefined);
  assert.equal(r.search_failed.ask.ask_as, 'popup');
  assert.match(JSON.parse(f.calls[0].init.body).messages[0].content, /did not finish \(it timed out\)/);
});

test('STUCK-1: the code checks shape only: size, type, numbers from the facts', () => {
  const facts = stuckFacts('no_flights', { place: 'Toulon', tried: [{ airport: 'TLN', city: 'Toulon' }], options: [{ airport: 'MRS', city: 'Marseille', minutes: 60, mode: 'train' }] }, { dates: { start: '2027-05-13', end: '2027-05-22' } });
  assert.equal(checkStuck({ line: 'No flights to Toulon (TLN) May 13–22. Search Marseille (MRS), about 60 min by train?', ask_as: 'popup' }, facts)!.ask_as, 'popup');
  assert.equal(checkStuck({ line: 'Fine', ask_as: 'banner' }, facts)!.ask_as, 'chat');
  assert.equal(checkStuck({ line: 'Marseille is 45 min away.', ask_as: 'chat' }, facts), null);
  assert.equal(checkStuck({ line: 'x'.repeat(300), ask_as: 'chat' }, facts), null);
  assert.equal(checkStuck({ ask_as: 'chat' }, facts), null);
});

test('STUCK-1: no key or search off → no call', async () => {
  const f = fakeFetch([]);
  const s = liveSettings({ ITINERA_SEARCH_ENABLED: 'false' });
  const { budget } = budgetFor(s);
  assert.equal(await askStuck('no_flights', { place: 'Toulon', tried: [], options: [] }, {}, { settings: s, budget, fetch: f.fn }), null);
  assert.equal(f.calls.length, 0);
});
