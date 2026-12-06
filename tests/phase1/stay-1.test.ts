// STAY-1 (Kamal, 2026-11-24: "your rules are good, go"): unknown is not a failure, only a stated problem or a firm wish
// removes a stay, ratings rank instead of cutting at 8.0. 1-city and resort trips here; 2-city in tests/loop7.test.js. Stubs only.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip, fromWire } from '../../lib/intake/index.ts';
import { resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetAreasForTests } from '../../lib/stay-area.ts';
import { mapLiteapiHotel, liteapiOccupancies } from '../../lib/providers/liteapi.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { hotelFacts } from '../../lib/ask/snapshot.ts';
import { stayDropsLine } from '../../src/curation/engine.js';
import { checkLabel, pickableStays, failName } from '../../src/curation/checks.js';
import { hotelPicks, sortHotels } from '../../src/curation/rank.js';
import { hotelShelves } from '../../src/curation/shelves.js';
import { varietyHotels } from '../../src/curation/hotels.js';
import { hotelCard } from '../../src/curation/mix.js';
import { reviewText } from '../../src/curation/present.js';
import { curate, makeBrief, nonstop, rawStay, config } from '../helpers.js';
import { data, NOW, TODAY, liveSettings, budgetFor, fakeFetch, lisbonBrief, providerRoutes, recorded, isStyleCall } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 80 }, stop_reason: 'end_turn' } });
const rated = (score: number, count = 900) => ({ review: { score, scale: 10, count } });
const at = (nightly: number) => ({ price: { nightly, taxes_total: 0, fees_per_night: 0 } });
const room = (bathroom: any, type = 'Double') => ({ room: { type, rooms: 1, sleeps: 2, beds: '1 double', bathroom } });
const S = (id: string, over: any): any => (rawStay as any)(id, { hotel_id: id, name: `Hotel ${id}`, type: 'Hotels', ...over });
const stayOf = (r: any, id: string) => r.stays.find((s: any) => s.id === id);
const brief = (over: any = {}): any => (makeBrief as any)(over);
beforeEach(() => { resetStoriesForTests(); resetAreasForTests(); });

// ---- 1 city ------------------------------------------------------------------------------------------------
test('a 9.0 beats a 7.6 at a similar price, and an unscored hotel is never the pre-pick while a scored one fits; all are listed', () => {
  const r: any = curate(brief(), [nonstop('f')], [S('seven', { ...at(95), ...rated(7.6) }), S('nine', { ...at(100), ...rated(9.0) }), S('none', { ...at(60), ...rated(0, 515) }), S('few', { ...at(70), ...rated(9.8, 4) })]);
  assert.deepEqual(r.stays.map((s: any) => s.failures), [[], [], [], []]);
  assert.equal(r.plans[0].stay.id, 'nine');
  assert.equal(r.plans.some((p: any) => p.stay.id === 'none'), false);
  for (const p of r.plans) if (p.stay.id !== 'nine') assert.ok(p.caveats.some((c: string) => /^Rated/.test(c)), 'a lower rated stay in a plan says its rating');
  const hp: any = hotelPicks(r.stays, brief(), {});
  assert.deepEqual([hp.picks.length, hp.picks[0].offer.id], [1, 'nine']);
  assert.deepEqual(sortHotels(r.stays, 'rec', hp.score).map((s: any) => s.id), ['nine', 'seven', 'few', 'none']);
  assert.equal(varietyHotels(r.stays, { plans: r.plans, brief: brief() })[0].name, 'Hotel nine');
  const value: any = (hotelShelves(r.stays, brief(), {}) as any[]).find((x) => x.key === 'value');
  assert.deepEqual(value.cards.map((s: any) => s.id), ['nine']);
  // Nothing scored at all: still plans, never a dead end.
  const all: any = curate(brief(), [nonstop('f')], [S('a', { ...at(90), ...rated(0, 0) }), S('b', { ...at(80), ...rated(0, 0) })]);
  assert.ok(all.plans.length > 0 && all.plans[0].stay.id === 'b');
  const mixed: any = curate(brief(), [nonstop('f')], [S('low', { ...at(90), ...rated(5.5) }), S('n', { ...at(40), ...rated(0, 0) })]);
  assert.equal(mixed.plans[0].stay.id, 'low', 'a scored one fits, so an unscored one is not the pick');
});

test('the notes: "No score" and "Bathroom not stated" on the card and in the chat\'s facts; nothing when stated', () => {
  const r: any = curate(brief(), [nonstop('f')], [S('apt', { type: 'Apartments', ...rated(0, 12), ...room(undefined) }), S('ok', rated(8.8))]);
  const apt = stayOf(r, 'apt');
  const c: any = hotelCard(apt, 'x', 'y');
  assert.deepEqual([c.rating, c.bathroom, reviewText(apt)], ['No score', 'Bathroom not stated', { main: 'No score', sub: '12 reviews' }]);
  const f: any = hotelFacts(apt);
  assert.deepEqual([f.rating, f.bathroom, f.rating10], ['no score', 'not stated', undefined]);
  const ok: any = hotelCard(stayOf(r, 'ok'), 'x', 'y');
  assert.deepEqual([ok.rating, ok.bathroom, (hotelFacts(stayOf(r, 'ok')) as any).bathroom], ['8.8/10', '', undefined]);
});

test('removed only for a stated problem: shared, dorm, too small, no price, no link; a hostel that does not say is kept and ranked low; the log line has types and counts only', () => {
  const r: any = curate(brief(), [nonstop('f')], [
    S('shared', room('shared')), S('dorm', { type: 'Hostels', ...room(undefined, 'Bed in 8-Bed Mixed Dormitory Room') }),
    S('small', { room: { type: 'Single', rooms: 1, sleeps: 1, beds: '1 single', bathroom: 'private' } }), S('noprice', { price: {} }), S('nolink', { item_url: null, search_url: null }),
    S('hostel', { type: 'Hostels', ...at(30), ...rated(9.5), ...room(undefined) }), S('hotel', { ...at(200), ...rated(8.1), ...room(undefined) }),
  ]);
  assert.deepEqual(r.stays.map((s: any) => [s.id, s.failures.join()]), [['shared', 'S4'], ['dorm', 'S4'], ['small', 'S3'], ['noprice', 'S5_price'], ['nolink', 'no_link'], ['hostel', ''], ['hotel', '']]);
  assert.deepEqual([stayOf(r, 'hostel').rating_tier, r.plans[0].stay.id], [0, 'hotel']);
  assert.equal(stayDropsLine(r.stay_drops), 'stay checks: looked=7 passed=2 S4=2(Hostels:1,Hotels:1) no_link=1(Hotels:1) S3=1(Hotels:1) S5_price=1(Hotels:1)');
});

test('a rating they asked for still filters, and the words say so', () => {
  const asked = brief({ prefs: { min_review: { value: 8.5, said: 'rated 8.5 or more', source: 'claude' } } });
  const r: any = curate(asked, [nonstop('f')], [S('a', rated(8.2)), S('b', rated(0, 0)), S('c', rated(8.6))]);
  assert.deepEqual(r.stays.map((s: any) => s.failures.join()), ['S2', 'S2', '']);
  assert.equal(checkLabel('S2', r.effective_config, asked, 'stay'), 'Stays: rated under the 8.5 you asked, or no score');
  assert.deepEqual([failName('S2', r.effective_config, asked), failName('S4', config, asked)], ['rated under the 8.5 you asked, or no score', 'shared bathroom or dorm bed']);
});

test('capacity not stated (Kamal: "remove rule 3"): shown, noted, ranked last, never the pre-pick while a stated one fits; a stated too-small one still goes', () => {
  const size = (sleeps: any, rooms: any = 1) => ({ room: { type: 'Double', rooms, sleeps, beds: '1 double', bathroom: 'private' } });
  const r: any = curate(brief(), [nonstop('f')], [S('unsaid', { ...at(50), ...rated(9.5), ...size(undefined) }), S('zero', { ...at(55), ...rated(9.4), ...size(0) }), S('stated', { ...at(200), ...rated(7.2), ...size(2, undefined) }), S('small', size(1))]);
  assert.deepEqual(r.stays.map((s: any) => s.failures.join()), ['', '', '', 'S3']);
  assert.ok(r.plans.every((p: any) => p.stay.id === 'stated'));
  const hp: any = hotelPicks(r.stays, brief(), {});
  assert.deepEqual([hp.picks.map((p: any) => p.offer.id), sortHotels(r.stays.filter((s: any) => !s.failures.length), 'rec', hp.score).map((s: any) => s.id)[0]], [['stated'], 'stated']);
  const u = stayOf(r, 'unsaid');
  assert.deepEqual([(hotelCard(u, 'x', 'y') as any).sleeps, (hotelFacts(u) as any).sleeps, (hotelCard(stayOf(r, 'stated'), 'x', 'y') as any).sleeps, (hotelFacts(stayOf(r, 'stated')) as any).sleeps], ['Sleeps: not stated', 'not stated', '', undefined]);
  const three: any = curate(brief({ travelers: { adults: 3, children: [], mark: 'read' } }), [nonstop('f')], [S('crowded', size(4, 1)), S('unsaid', size(undefined, 1))]);
  assert.deepEqual(three.stays.map((s: any) => s.failures.join()), ['S3', ''], 'over 2 adults a room, where the capacity is stated');
  assert.equal(three.plans[0].stay.id, 'unsaid', 'nothing stated fits: shown, never a dead end');
});

test('LiteAPI: a rate with no maxOccupancy is kept as not stated (the request asks for this party), a stated one is preferred, a stated too-small one goes', async () => {
  const b = await lisbonBrief();
  const win = { check_in: '2027-10-05', check_out: '2027-10-11', nights: 6, key: 'k' };
  const rate = (name: string, amount: number, maxOccupancy?: number, more: any = {}) => ({ name, ...(maxOccupancy === undefined ? {} : { maxOccupancy }), retailRate: { total: [{ amount, currency: 'USD' }] }, cancellationPolicies: { refundableTag: 'NRFN' }, ...more });
  const map = (rates: any[], br = b) => mapLiteapiHotel({ id: 'h', name: 'H', latitude: 38.71, longitude: -9.14, rating: 9, reviewCount: 99 }, { roomTypes: [{ rates }] }, br, win as any, { lat: 38.71, lng: -9.14 }, NOW, null, true).map((s: any) => [s.room.type, s.room.sleeps]);
  assert.deepEqual(map([rate('A', 100), rate('B', 90, 0)]), [['B', 'missing']]);
  assert.deepEqual(map([rate('A', 100), rate('C', 150, 2)]), [['C', 2]], 'the one that states it stands for the hotel');
  assert.deepEqual(map([rate('S', 80, 1)]), []);
  const four = { ...b, travelers: { ...b.travelers, adults: 4 } };
  assert.deepEqual(liteapiOccupancies(four), [{ adults: 2, children: [] }, { adults: 2, children: [] }]);
  assert.deepEqual(map([rate('R1', 100, undefined, { occupancyNumber: 1 }), rate('R2', 100, 2, { occupancyNumber: 2 })], four), [['2 rooms · R1', 'missing']]);
});

test('resort: a resort that does not state its capacity is listed and never picked before one that does', () => {
  const soft: any = { toggles: { stay_style: { on: true, kind: 'resort', strength: 'hard', mark: 'read', said: 'resorts' } } };
  const s = (id: string, sleeps: any, score: any) => ({ id, type: 'Resorts', stay_kinds: ['resort'], total: 100, failures: [], review: { score10: score, count: 900 }, room: { bathroom: 'private', sleeps } });
  assert.deepEqual(pickableStays([s('u', 'missing', 9.5), s('st', 2, 8.1)], soft).map((x: any) => x.id), ['st']);
  assert.deepEqual(pickableStays([s('u', 'missing', 9.5)], soft).map((x: any) => x.id), ['u']);
});

// ---- Resort trips --------------------------------------------------------------------------------------------
test('resort, soft: a fairly rated resort before a better rated hotel; a poor or unscored one never', () => {
  const soft: any = { toggles: { stay_style: { on: true, kind: 'resort', strength: 'soft', mark: 'read', said: 'resorts' } } };
  const s = (id: string, kinds: string[], score: any, count = 900) => ({ id, type: 'Hotels', stay_kinds: kinds, review: { score10: score, count }, room: { bathroom: 'private' } });
  const ids = (xs: any[]) => pickableStays(xs, soft).map((x: any) => x.id);
  assert.deepEqual(ids([s('r78', ['resort'], 7.8), s('h90', [], 9.0)]), ['r78']);
  assert.deepEqual(ids([s('r78', ['resort'], 7.8), s('r85', ['resort'], 8.5)]), ['r85']);
  assert.deepEqual(ids([s('r51', ['resort'], 5.1), s('rnone', ['resort'], 'missing'), s('h90', [], 9.0)]), ['h90']);
});

async function resortSearch(respond: (list: any[]) => any) {
  const settings = liveSettings({ ITINERA_AI_LAYOUT: 'true' });
  const { budget, store } = budgetFor(settings);
  let judged = 0;
  const f = fakeFetch([
    { match: (u, init) => u === ANTHROPIC && String(init.body).includes('which hotels are historic'), respond: (_u, init) => { judged += 1; return respond(JSON.parse(JSON.parse(init.body).messages[0].content).hotels); } },
    { match: (u) => u === ANTHROPIC, respond: () => ({ status: 429, body: {} }) },
    ...providerRoutes().filter((r) => !r.match(ANTHROPIC, {})),
  ]);
  const b = await lisbonBrief();
  b.toggles.stay_style = { on: true, kind: 'resort', strength: 'hard', mark: 'read', said: 'resorts' };
  const events: any[] = [];
  const lines: string[] = [];
  let n = 0;
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await runSearch(b, {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_LITEAPI_BOOKING_URL: 'https://stays.example/h/{hotelId}' } as any), fetch: f.fn as any, data, now: () => NOW + (n++), newId: () => 'r1' } as any, (e) => events.push(e));
  } finally { console.log = log; }
  return { result: events.find((e) => e.type === 'result')?.result, lines, judged };
}
test('resort: judged in one batch before the checks; when the judging fails the search goes on and the log says so', async () => {
  const ok = await resortSearch((list) => out({ hotels: list.map((h: any) => ({ hotel: h.id, historic: false, story: '', kinds: ['resort'], area: '' })) }));
  const iJ = ok.lines.findIndex((l) => l.startsWith('[stories]'));
  const iC = ok.lines.findIndex((l) => /stay checks:/.test(l));
  assert.ok(iJ >= 0 && iJ < iC, 'judged, then checked');
  assert.deepEqual([ok.judged, ok.lines.some((l) => /not all judged/.test(l))], [1, false]);
  resetStoriesForTests();
  const bad = await resortSearch(() => ({ status: 529, body: {} }));
  assert.ok(bad.result.plans.length > 0);
  assert.equal(bad.judged, 1, 'no second call for the same hotels');
  assert.ok(bad.lines.some((l) => /^\[run r1\] stay kinds not all judged before the checks: .+ judged=0\/\d+$/.test(l)), bad.lines.join('\n'));
});

test('live root cause (Aruba): 0 adults is "not said", and a reading that fails keeps the stay decision', async () => {
  assert.equal(fromWire({ travelers: { adults: 0, children_ages: [], mark: 'default' } }).travelers.adults, null);
  const settings = liveSettings();
  const { budget, store } = budgetFor(settings);
  const d: any = structuredClone({ places: data.places, airports: data.airports });
  d.places.cities.aruba = { name: 'Aruba', country: 'AW', airport: 'AUA', anchor: 'Oranjestad', anchor_lat: 12.5186, anchor_lng: -70.0358, aliases: ['aruba'], areas: {}, learned: true };
  d.airports.AUA = { city: 'aruba', country: 'AW', tz: 'America/Aruba', lat: 12.5014, lng: -70.0152 };
  const style = { intent: 'resort', kind: 'resort', strength: 'firm', said: 'a resort', covers: [], place: 'Aruba', wider: [], ask: '', region: '', areas: [{ name: 'Palm Beach', lat: 12.5774, lng: -70.0621, radius_km: 2.5 }], gateway: { airport: 'AUA', city: 'Aruba', country: 'AW', tz: 'America/Aruba', lat: 12.5014, lng: -70.0152 } };
  const read = async (adults: number) => {
    const f = fakeFetch([{ match: () => true, respond: (_u, init) => {
      if (isStyleCall(init)) return out(style);
      const b = recorded('anthropic-intake.json');
      const r = JSON.parse(b.content[1].text);
      r.other_places = []; r.anchor = { said: '', walkable: 'off' }; r.destination.city = 'aruba'; r.destination.ambiguous = 'none'; r.travelers.adults = adults;
      return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
    } }]);
    return readTrip('a resort in Aruba from Seattle', TODAY, { settings, budget, store, fetch: f.fn as any, places: d.places, data: d, config: data.config });
  };
  const zero: any = await read(0);
  assert.deepEqual([zero.source, zero.brief.travelers.adults, zero.brief.toggles.stay_style.kind], ['claude', null, 'resort']);
  const bad: any = await read(99);
  assert.deepEqual([bad.source, bad.reason], ['keywords', 'validation: bad adults']);
  assert.deepEqual([bad.brief.destination.value, bad.brief.toggles.stay_style.kind, bad.brief.toggles.stay_style.strength, bad.brief.prefs.area.name], ['aruba', 'resort', 'hard', 'Palm Beach']);
});
