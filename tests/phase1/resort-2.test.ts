// RESORT-2 (Kamal, live: a resort in the Bahamas returned "No plan"). "AI should understand a search is resort targeted (or
// ask when in doubt) and then realizes the closest airport. For flight search, uses the airport and for hotel API call uses
// the region." One decision per trip; hotels by region, flights by gateway; no dead end; city and 2-city trips unchanged.
// tests/recorded/resort-2-nassau.json is our own capture (made-up traveler). Stubs only (no network).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readTrip } from '../../lib/intake/index.ts';
import { checkStyleReading, withStayStyle, placeFromStyle } from '../../lib/stay-style.ts';
import { resetStoriesForTests } from '../../lib/hotel-stories.ts';
import { resetAreasForTests } from '../../lib/stay-area.ts';
import { liteapiStays, stayZones, transferMin, REGION_LISTS_MAX } from '../../lib/providers/liteapi.ts';
import { ignavRequest } from '../../lib/providers/ignav.ts';
import { runSearch } from '../../lib/orchestrator.ts';
import { chooseSources } from '../../lib/providers/index.ts';
import { validateBrief } from '../../lib/validate.ts';
import { runTool } from '../../lib/ask/tools.ts';
import { stayFailures } from '../../src/curation/checks.js';
import { effectiveConfig, gatewayOf, checkGateway, stayAreaText } from '../../src/curation/prefs.js';
import { setBriefField, answerAiQuestion, stayQuestion, parseTrip } from '../../src/intake/parse.js';
import { noteText } from '../../src/curation/present.js';
import { styleRank, styleChipText, notKindText } from '../../src/curation/style.js';
import { normalizeBrief } from '../../lib/result-cache.ts';
import { hotelCard } from '../../src/curation/mix.js';
import { MemoryStore } from '../../lib/store/memory.ts';
import { data, TODAY, liveSettings, budgetFor, fakeFetch, lisbonBrief, recorded, isStyleCall } from './helpers.ts';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const out = (o: any) => ({ body: { content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 400, output_tokens: 80 }, stop_reason: 'end_turn' } });
const CAP = recorded('resort-2-nassau.json');
const DECISION = CAP.decision; // the real reply: resort, beach_resort, firm; Cable Beach and Paradise Island; NAS; wider ["Bahamas"]
const EMPTY_GATE = { airport: '', city: '', country: '', tz: '', lat: 0, lng: 0 };
const CITY = { intent: 'city', kind: 'none', strength: 'lean', said: '', covers: [], place: '', wider: [], ask: '', region: '', areas: [], gateway: EMPTY_GATE };
const NASSAU = { name: 'Nassau', country: 'BS', airport: 'NAS', anchor: 'Downtown Nassau', anchor_lat: 25.0781, anchor_lng: -77.3386, aliases: ['nassau'], areas: {}, learned: true };
const fresh = (nassau = true) => {
  const d = structuredClone({ places: data.places, airports: data.airports });
  if (nassau) { d.places.cities.nassau = structuredClone(NASSAU); d.airports.NAS = { city: 'Nassau', country: 'BS', tz: 'America/Nassau', lat: 25.039, lng: -77.4662 }; }
  return { ...data, ...d };
};
const WORDS = 'Nassau, Bahamas from Seattle, Feb 20 to 27 2027, 2 adults. I want a resort on the beach in the Bahamas.';
async function read(words: string, reading: (r: any) => void, style: any, o: { nassau?: boolean; other?: (body: any) => any } = {}) {
  const settings = liveSettings({ ITINERA_MULTI_CITY: 'true' });
  const { budget, store } = budgetFor(settings);
  const d = fresh(o.nassau !== false);
  const asked: string[] = [];
  const f = fakeFetch([{ match: () => true, respond: (_u, init) => {
    if (isStyleCall(init)) { asked.push('decision'); return out(style); }
    const body = JSON.parse(init.body);
    const sys = JSON.stringify(body.system);
    if (/travel facts of one place/.test(sys)) { asked.push('place'); return o.other ? out(o.other(body)) : { status: 500, body: {} }; }
    if (/place where a traveler wants to stay/.test(sys)) { asked.push('area'); return out({ found: true, name: 'Cable Beach', lat: 25.07, lng: -77.41, radius_km: 1.5, avoid_core_km: 0 }); }
    if (!/other_places/.test(init.body)) { asked.push('entry'); return { status: 500, body: {} }; }
    asked.push('reading');
    const b = recorded('anthropic-intake.json');
    const r = JSON.parse(b.content[1].text);
    r.other_places = []; r.anchor = { said: '', walkable: 'off' };
    reading(r);
    return { body: { ...b, content: [{ type: 'text', text: JSON.stringify(r) }] } };
  } }]);
  const r = await readTrip(words, TODAY, { settings, budget, store, fetch: f.fn as any, places: d.places, data: d as any, config: data.config });
  return { ...r, asked, d };
}
const toNassau = (x: any) => { x.destination.city = 'nassau'; x.destination.ambiguous = 'none'; };
beforeEach(() => { resetStoriesForTests(); resetAreasForTests(); });

// ---- 1. The failure: "Bahamas" beside Nassau, and "on the beach" ------------------------------------------
test('the failing reading (Nassau, with "Bahamas" as another place and "on the beach"): one place, the resort wish kept, one decision; no place lookup, no stay-area call', async () => {
  const r = await read(WORDS, (x) => { toNassau(x); x.other_places = [{ name: 'Bahamas', role: 'destination' }]; x.anchor = { said: 'on the beach', walkable: 'read' }; }, DECISION);
  assert.equal(r.source, 'claude');
  assert.deepEqual(r.asked.sort(), ['decision', 'reading']);
  assert.deepEqual([r.brief.destination.value, r.brief.extra_destinations, r.brief.unsupported], ['nassau', [], null]);
  assert.deepEqual([r.brief.toggles.stay_style.kind, r.brief.toggles.stay_style.strength], ['beach_resort', 'hard']);
  assert.equal(stayAreaText(r.brief.prefs.area), 'Cable Beach and Paradise Island');
  assert.equal(r.brief.gateway.airport, 'NAS');
  assert.equal(r.brief.toggles.walkable.on, false, 'nothing is measured on foot to the AI\'s point');
  assert.equal(r.brief.notes.some((n: string) => /destinations/.test(n)), false);
  assert.equal(styleChipText(r.brief.toggles.stay_style, 'Nassau'), 'Only resorts, beachfront first (you said "a resort on the beach")');
  // The chat's own "places: [nassau]" picks the same place again: the decision stays (it was lost here before).
  const same = setBriefField(r.brief, 'destination', 'nassau', r.d.places);
  assert.deepEqual([same.gateway.airport, same.prefs.area.name, same.toggles.stay_style.strength], ['NAS', 'Cable Beach', 'hard']);
  const lisbon = setBriefField(r.brief, 'destination', 'lisbon', r.d.places);
  assert.deepEqual([lisbon.gateway, lisbon.prefs.area], [undefined, undefined]);
});

test('"Bahamas" alone, not known yet: the decision gives the region and the airport (no lookup); several regions fit: its one question; another real stop is never dropped', async () => {
  const bah = { ...DECISION, place: 'Bahamas', said: 'a resort', wider: ['Bahamas'] };
  const a = await read('a resort in the Bahamas from Seattle', (x) => { x.destination.city = 'Bahamas'; x.destination.ambiguous = 'none'; }, bah, { nassau: false });
  assert.deepEqual(a.asked.filter((x) => x !== 'entry').sort(), ['decision', 'reading']);
  const key = a.brief.destination.value;
  assert.deepEqual([key, a.d.places.cities[key].airport, a.brief.gateway.airport, a.brief.prefs.area.name], ['bahamas', 'NAS', 'NAS', 'Cable Beach']);
  assert.ok(a.learned!.cities.bahamas);
  // Read as the Bahamas while the chat says Nassau: the town of that region keeps it.
  a.d.places.cities.nassau = structuredClone(NASSAU);
  assert.equal(setBriefField(a.brief, 'destination', 'nassau', a.d.places).prefs.area.name, 'Cable Beach');
  const car = await read('a resort in the Caribbean from Seattle', (x) => { x.destination.city = 'none'; x.destination.ambiguous = 'none'; x.other_places = [{ name: 'Caribbean', role: 'destination' }]; },
    { ...DECISION, place: 'Caribbean', said: 'a resort', wider: [], ask: 'Which part of the Caribbean: Aruba, Punta Cana or Jamaica?', areas: [], region: '', gateway: EMPTY_GATE });
  assert.ok(car.brief.notes.includes('Which part of the Caribbean: Aruba, Punta Cana or Jamaica?'));
  assert.deepEqual(car.asked.sort(), ['decision', 'reading']);
  assert.equal(car.brief.toggles.stay_style.strength, 'hard', 'their wish waits for the place they name');
  const two = await read('Nassau and Porto, a resort', (x) => { toNassau(x); x.other_places = [{ name: 'porto', role: 'destination' }]; }, { ...DECISION, said: 'a resort' });
  assert.deepEqual(two.brief.extra_destinations, ['Porto']);
  const far = await read('a resort in the Bahamas', (x) => { x.destination.city = 'Bahamas'; x.destination.ambiguous = 'none'; }, { ...bah, gateway: { ...DECISION.gateway, airport: 'XX' } }, { nassau: false });
  assert.equal(far.asked.includes('place'), true, 'a gateway with a bad code is not believed: the place lookup as before');
});

test('unsure: one question, nothing guessed; "a resort" applies the region and the airport, "a place in town" nothing', async () => {
  const r = await read('a week by the sea in Nassau', toNassau, { ...DECISION, intent: 'unsure', strength: 'lean', said: '', ask: 'A beach resort, or a place in Nassau town?' });
  assert.deepEqual([r.brief.toggles.stay_style, r.brief.gateway], [undefined, undefined]);
  const q: any = r.brief.questions.find((x: any) => x.ai === 'stay');
  assert.deepEqual([q.text, q.options.map((o: any) => o.label)], ['A beach resort, or a place in Nassau town?', ['A resort', 'A place in town']]);
  const yes = answerAiQuestion(r.brief, q, 0, r.d.places);
  assert.deepEqual([yes.toggles.stay_style.kind, yes.toggles.stay_style.mark, yes.prefs.area.name, yes.gateway.airport, yes.stay_ask], ['beach_resort', 'set', 'Cable Beach', 'NAS', undefined]);
  assert.equal(yes.questions.some((x: any) => x.ai === 'stay'), false);
  const town = answerAiQuestion(r.brief, q, 1, r.d.places);
  assert.deepEqual([town.toggles.stay_style, town.gateway, town.stay_ask], [undefined, undefined, undefined]);
});

test('guards: the decision\'s values, the gateway, and the browser\'s brief are checked', () => {
  assert.equal(checkStyleReading({ ...DECISION, intent: 'cruise' }, WORDS), null);
  assert.deepEqual(checkStyleReading({ ...DECISION, wider: ['Bahamas', 'Cuba'] }, WORDS)!.wider, ['Bahamas'], 'a name they never wrote is dropped');
  assert.equal(checkStyleReading({ ...DECISION, areas: Array(9).fill(DECISION.areas[0]) }, WORDS)!.areas.length, 4);
  const main = [DECISION.areas[0]];
  assert.equal(checkGateway({ ...DECISION.gateway, tz: 'Mars/Base' }, main), null);
  assert.equal(checkGateway({ ...DECISION.gateway, airport: 'nas' }, main), null);
  assert.equal(checkGateway(DECISION.gateway, main)!.airport, 'NAS');
  assert.equal(placeFromStyle(checkStyleReading({ ...DECISION, gateway: EMPTY_GATE }, WORDS)), null);
  const { d, b } = nassauBrief();
  const ok = validateBrief(b, d.places, TODAY);
  assert.equal(ok.gateway.airport, 'NAS');
  assert.equal(validateBrief({ ...b, gateway: { airport: '<b>' } }, d.places, TODAY).gateway, undefined);
  assert.equal(validateBrief({ ...b, prefs: {} }, d.places, TODAY).gateway, undefined, 'no region, no gateway');
  assert.notDeepEqual(normalizeBrief(ok), normalizeBrief({ ...ok, gateway: undefined }), 'the cache tells them apart');
});

// ---- 2. Hotels by region, flights by gateway ---------------------------------------------------------------
function nassauBrief(strength = 'firm', style: any = DECISION) {
  const d = fresh();
  const base = parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', data.places, TODAY);
  const b = { ...base, dates: { start: '2027-02-20', end: '2027-02-27', nights: 7, mark: 'read', nights_mark: 'read' }, destination: { value: 'nassau', mark: 'read', ambiguous: null }, anchor: { value: 'Downtown Nassau', mark: 'default', said: null }, reader: 'claude' };
  return { d, plain: b, b: withStayStyle(b, checkStyleReading({ ...style, strength }, WORDS), d.places) };
}
const km = (a: any, b: any) => { const r = (x: number) => (x * Math.PI) / 180; const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
/** LiteAPI as captured: every hotel within the radius asked. */
const liteapi = (urls: string[] = [], hotels: any[] = CAP.hotels) => [
  { match: (u: string) => u.endsWith('/data/hotelTypes'), respond: () => ({ body: { data: CAP.hotelTypes } }) },
  { match: (u: string) => u.startsWith('https://api.liteapi.travel/v3.0/data/hotels'), respond: (u: string) => {
    urls.push(u);
    const q = new URL(u).searchParams;
    const at = { lat: Number(q.get('latitude')), lng: Number(q.get('longitude')) };
    return { body: { data: hotels.filter((h: any) => km(at, { lat: h.latitude, lng: h.longitude }) * 1000 <= Number(q.get('radius'))) } };
  } },
  { match: (u: string) => u === 'https://api.liteapi.travel/v3.0/hotels/rates', respond: (_u: string, init: any) => { const ids = JSON.parse(init.body).hotelIds; return { body: { data: CAP.rates.filter((r: any) => ids.includes(r.hotelId)) } }; } },
];
const WIN = { check_in: '2027-02-21', check_out: '2027-02-27', nights: 6, key: '2027-02-21>2027-02-27' };
async function staysOf(brief: any, d: any, urls: string[] = []) {
  const settings = liveSettings();
  let stats: any = null;
  const ctx: any = { budget: budgetFor(settings).budget, fetch: fakeFetch(liteapi(urls) as any).fn, timeoutMs: 5000, now: Date.parse('2026-11-25T06:00:00Z'), data: { ...d, hotelsPerCall: 50, hotelsPerSearch: 200 }, onStats: (s: any) => { stats = s; } };
  const stays: any[] = await liteapiStays('k', null, true).search(brief, WIN, ctx);
  await liteapiStays('k', null, true).search(brief, { ...WIN, key: 'w2' }, ctx);
  return { stays, stats };
}

test('a resort trip lists each area of its region once and never fewer hotels than the same trip without the wish; at most +3 lists; rates of at most 200 hotels', async () => {
  const { d, b, plain } = nassauBrief();
  const urls: string[] = [];
  const asked = await staysOf(b, d, urls);
  const usual = await staysOf(plain, d);
  assert.equal(usual.stats.hotels, 62, 'as in production without the wish');
  assert.ok(asked.stats.hotels > 150 && asked.stays.length >= usual.stays.length);
  const ids = new Set(asked.stays.map((s) => s.hotel_id));
  assert.ok(usual.stays.every((s) => ids.has(s.hotel_id)), 'every hotel of the usual search is in it');
  assert.equal(urls.length, 2, 'the usual 4 km lie inside Paradise Island\'s 8 km, so no third list; the windows share them');
  assert.equal(new Set(asked.stays.map((s) => s.id)).size, asked.stays.length, 'no hotel twice');
  // The second call narrowing it (what happened live): an area of the old kind beside the wish is never what a resort trip searches.
  const zones = (areas: any[]) => stayZones({ ...areas[0], spread: true, more: areas.slice(1) }, NASSAU)!;
  const four = [DECISION.areas[0], { name: 'a', lat: 25.0, lng: -77.5, radius_km: 6 }, { name: 'b', lat: 25.02, lng: -77.55, radius_km: 6 }, { name: 'c', lat: 25.0, lng: -77.45, radius_km: 6 }].map((a) => ({ ...a, radius_km: 6 }));
  assert.equal(zones(four).length, REGION_LISTS_MAX);
  assert.deepEqual(zones(four).at(-1), { name: '', lat: NASSAU.anchor_lat, lng: NASSAU.anchor_lng, radius_km: 4 }, 'the usual search takes the last place');
  assert.equal(stayZones({ name: 'Exuma', lat: 23.5, lng: -75.8, radius_km: 9, spread: true }, NASSAU)!.length, 1, 'a region far from the airport city: its city is not searched');
  assert.equal(stayZones({ name: 'x', lat: 25, lng: -77, radius_km: 3, ai: true }, NASSAU), null);
});

test('flights go to the gateway, hotels to the region; no minutes to the airport city drop a hotel; the ride is an estimate from coordinates', async () => {
  const { d, b } = nassauBrief();
  assert.equal(ignavRequest(b, d.places).destination, 'NAS');
  const tulum = { ...b, gateway: { airport: 'TQO', city: 'Tulum', country: 'BS', tz: 'America/Cancun', lat: 25.1, lng: -77.4 } };
  assert.equal(ignavRequest(tulum, d.places).destination, 'TQO', 'the gateway, not the city\'s airport');
  assert.deepEqual([gatewayOf({ ...tulum, cities: [{ value: 'nassau' }, { value: 'lisbon' }] }), gatewayOf({ ...tulum, prefs: {} })], [null, null]);
  const { stays } = await staysOf(b, d);
  const s: any = { ...stays.find((x) => x.name === 'Grand Hyatt Baha Mar'), failures: [] };
  const far = { ...s, minutes_to_anchor: 400, walk_min: 900, total: 1822, review: { score10: 8.5, count: 463 }, nights: 6, stay_kinds: ['resort'] };
  const fails = (x: any, brief: any) => stayFailures(x, { config: effectiveConfig(data.config, brief), brief, now: Date.parse('2026-11-25T06:00:00Z') });
  assert.deepEqual(fails(far, b), []);
  assert.deepEqual(fails(far, { ...b, toggles: { ...b.toggles, walkable: { on: true, mark: 'read', strength: 'hard' } } }), [], 'nor a walk to the AI\'s point');
  assert.ok(Number.isInteger(s.airport_transfer_min) && s.airport_transfer_min >= 10 && s.airport_transfer_min <= 25, String(s.airport_transfer_min));
  assert.equal(transferMin({ lat: 25.04, lng: -77.47 }, 23.5, -75.8), null, 'too far or over water: not said');
  assert.match((hotelCard({ ...far, near_area: { name: '' }, cancellation: { free: false }, room: { type: 'x' } } as any, 'x', 'y') as any).transfer, /^About \d+ min by road from the airport$/);
});

// ---- 3. Judge, then rank, then filter; no dead end ------------------------------------------------------------
async function search(brief: any, d: any, kindsOf: (name: string) => string[] | null, patch: (h: any) => any = (h) => h) {
  const settings = liveSettings({ ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_ALLOW_UNLINKED_STAYS: 'true' });
  const { budget, store } = budgetFor(settings);
  const lines: string[] = [];
  const order: string[] = [];
  const f = fakeFetch([
    { match: (u, init) => u === ANTHROPIC && String(init.body).includes('which hotels are historic'), respond: (_u, init) => {
      order.push('judge');
      const list = JSON.parse(JSON.parse(init.body).messages[0].content).hotels;
      return out({ hotels: list.filter((h: any) => kindsOf(h.name)).map((h: any) => ({ hotel: h.id, historic: false, story: '', kinds: kindsOf(h.name), area: '' })) });
    } },
    { match: (u) => u === ANTHROPIC, respond: () => ({ status: 429, body: {} }) },
    { match: (u) => u === 'https://ignav.com/api/fares/round-trip', respond: () => ({ body: CAP.ignav }) },
    ...(liteapi([], CAP.hotels.map(patch)) as any).map((r: any) => ({ ...r, respond: (u: string, i: any) => { if (/rates$/.test(u)) order.push('rates'); return r.respond(u, i); } })),
  ]);
  const events: any[] = [];
  let n = Date.parse('2026-11-25T06:00:00Z');
  const log = console.log;
  console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await runSearch(validateBrief(brief, d.places, TODAY), {}, { settings, budget, store, sources: chooseSources(settings, { ITINERA_FLIGHT_SOURCE: 'ignav', ITINERA_ALLOW_UNLINKED_STAYS: 'true' } as any), fetch: f.fn as any, data: d, now: () => n++, newId: () => 'r1' } as any, (e) => events.push(e));
  } finally { console.log = log; }
  const result = events.find((e) => e.type === 'result')?.result;
  assert.ok(result, JSON.stringify(events.filter((e) => e.type === 'error')));
  return { result, lines, order, brief };
}
/** As the live judging said (2026-11-25): what each listing says it is. */
const KINDS = (name: string): string[] => (/Riu Palace/.test(name) ? ['all_inclusive'] : /Warwick|Sandals|Breezes/.test(name) ? ['resort', 'all_inclusive'] : /Resort|Atlantis|Baha Mar|British Colonial/.test(name) && !/SLS|Margaritaville|^Harborside$/.test(name) ? ['resort'] : []);
const passing = (r: any) => [...new Set(r.stays.filter((s: any) => !s.failures.length).map((s: any) => s.name))].sort();

test('the failure as it was (no kind of stay, one narrow area: 0 of 8 stays passed): STAY-1 drops none of the 8; what the source does not say is said', async () => {
  const { d, plain } = nassauBrief();
  // The circle whose 46 listed, 7 priced, 8 stays match production's counts (Cable Beach, 4 km).
  const old = { ...plain, prefs: { area: { value: 'ai', name: 'Cable Beach', lat: 25.05, lng: -77.3925, radius_km: 4, avoid_core_km: 0, said: 'on the beach', source: 'claude', ai: true } } };
  const r = await search(old, d, KINDS);
  assert.deepEqual([r.result.plans.length, r.result.counts.stays], [3, { looked: 8, passed: 8 }]);
  assert.deepEqual(r.result.stay_drops.checks, {}, 'was S2=10 S4=10 over both windows');
  assert.ok(r.lines.some((l) => /\[run r1\] stay checks: looked=16 passed=16 plans=3$/.test(l)), 'counts only, one line');
  assert.ok(r.result.plans.every((p: any) => p.stay.rating_tier === 4 || p.caveats.some((c: string) => /^Rated/.test(c))), 'the plans are the well rated');
});

test('now: the same trip with its decision finds the resorts, judged before they are filtered; a resort whose text does not say beachfront still counts', async () => {
  const { d, b } = nassauBrief();
  const r = await search(b, d, KINDS);
  assert.equal(r.order.indexOf('judge') > r.order.lastIndexOf('rates'), true, 'judged after the search, before the plans');
  assert.ok(r.result.plans.length >= 3 && !r.result.closest);
  const names = passing(r.result);
  for (const n of ['Grand Hyatt Baha Mar', 'Rosewood Baha Mar', 'The Reef at Atlantis', 'British Colonial Nassau']) assert.ok(names.includes(n), n);
  assert.ok(names.every((n) => KINDS(n as string).includes('resort')), 'firm: only resorts');
  assert.equal(r.result.notes.some((x: any) => /style_none|stays_closest/.test(x.code)), false);
  assert.ok(r.lines.some((l) => /stay checks: looked=\d+ passed=\d+ T_stay_style=\d+\([A-Za-z_]+:\d+[A-Za-z_:,\d]*\).* plans=3$/.test(l)));
  assert.deepEqual([styleRank({ stay_kinds: ['resort'] }, 'beach_resort'), styleRank({ stay_kinds: ['beachfront'] }, 'beach_resort')], [2, 1]);
});

test('firm, no resort passes: said in one line, the closest stays shown and marked; nothing judged: an order, never a filter', async () => {
  const { d, b } = nassauBrief();
  const none = await search(b, d, () => [], (h) => ({ ...h, hotelTypeId: 204 }));
  assert.ok(none.result.plans.length > 0);
  assert.equal(noteText(none.result.notes.find((x: any) => x.code === 'style_none'), b), 'No resorts passed our checks for your dates; these stays come closest.');
  const shown = none.result.stays.filter((s: any) => !s.failures.length);
  assert.ok(shown.length && shown.every((s: any) => s.missed_text.includes('Not listed as a resort')));
  assert.deepEqual((hotelCard(shown[0], 'x', 'y') as any).missed, ['Not listed as a resort']);
  assert.equal(notKindText({ stay_kinds: [] }, { toggles: {} } as any), '');
  resetStoriesForTests();
  const un = await search(b, d, () => null);
  assert.ok(un.result.plans.length > 0);
  assert.equal(un.result.stays.some((s: any) => s.failures.includes('T_stay_style')), false);
});

test('every stay fails another check: it is named, the closest are shown and each says what it misses; a price, link or shared bathroom is never set aside', async () => {
  const { d, b } = nassauBrief();
  const lowRated = (h: any) => ({ ...h, rating: h.rating > 7 ? 7 : h.rating });
  // STAY-1: lower ratings alone are no dead end and no exception.
  const ranked = await search(b, d, KINDS, lowRated);
  assert.ok(ranked.result.plans.length > 0 && !ranked.result.notes.some((x: any) => x.code === 'stays_closest'));
  resetStoriesForTests();
  const asked = (x: any) => ({ ...x, prefs: { ...x.prefs, min_review: { value: 8, said: 'rated 8 or more', source: 'claude' } } });
  const low = await search(asked(b), d, KINDS, lowRated);
  assert.ok(low.result.plans.length > 0);
  const note = low.result.notes.find((x: any) => x.code === 'stays_closest');
  assert.match(noteText(note, b), /^No stay for your dates passed every check \(.+\); these come closest, and each says what it misses\.$/);
  const shown = low.result.stays.filter((s: any) => !s.failures.length);
  assert.ok(shown.every((s: any) => s.missed_text.some((t: string) => /^Rated \d\.\d\/10|^No review score$/.test(t))), JSON.stringify(shown[0]?.missed_text));
  assert.ok(shown.every((s: any) => KINDS(s.name).includes('resort')), 'the kind they want first');
  assert.ok(low.lines.some((l) => /passed=0 .*S2=\d+.* closest=shown plans=/.test(l)), 'the drops are counted before anything is set aside');
  // The same on a city trip: NOPLAN-1, the only stays found are shown as plans (and its own "Try this" rows).
  resetStoriesForTests();
  const { plain } = nassauBrief();
  const city = await search(asked(plain), d, KINDS, lowRated);
  assert.ok(city.result.closest && city.result.only_found && city.result.plans.length > 0);
  assert.equal(city.result.notes.some((x: any) => x.code === 'stays_closest'), false);
});

// ---- 4. City and 2-city trips ------------------------------------------------------------------------------------
test('city trips: the brief, the flight request and the hotel request are unchanged by the decision', async () => {
  const b = await lisbonBrief();
  for (const st of [CITY, { ...CITY, intent: 'other' }]) assert.equal(withStayStyle(b, checkStyleReading({ ...st, place: 'Lisbon' }, 'Lisbon from Seattle'), data.places), b, 'the same object');
  const urls: string[] = [];
  const settings = liveSettings();
  const f = fakeFetch([{ match: (u) => u.includes('/data/hotels'), respond: (u) => { urls.push(u); return { body: { data: [] } }; } }]);
  const ctx: any = { budget: budgetFor(settings).budget, fetch: f.fn, timeoutMs: 5000, now: 0, data: { ...data, hotelsPerCall: 50, hotelsPerSearch: 200 } };
  await liteapiStays('k', null, true).search(b, WIN, ctx);
  const c = data.places.cities.lisbon;
  assert.deepEqual(urls, [`https://api.liteapi.travel/v3.0/data/hotels?latitude=${c.anchor_lat}&longitude=${c.anchor_lng}&radius=4000&limit=200`, `https://api.liteapi.travel/v3.0/data/hotels?countryCode=PT&cityName=Lisbon&limit=200`]);
  assert.deepEqual([ignavRequest(b, data.places).destination, ignavRequest({ ...b, gateway: DECISION.gateway }, data.places).destination], ['LIS', 'LIS'], 'a gateway without a region is nothing');
  // A named part of town still goes through the stay-area call, as before.
  const r = await read('Nassau, near the beach', (x) => { toNassau(x); x.anchor = { said: 'near the beach', walkable: 'off' }; }, { ...CITY, place: 'Nassau' });
  assert.deepEqual([r.asked.includes('area'), r.brief.prefs.area.spread, r.brief.gateway], [true, undefined, undefined]);
});

test('2-city trips: requests unchanged; a resort wish is said with the offer to plan just one place, in the trip check and in the chat', async () => {
  const d = fresh();
  const multi = (x: any) => { x.destination.city = 'nassau'; x.destination.ambiguous = 'none'; x.multi_city = { cities: [{ city: 'nassau', nights: 3 }, { city: 'lisbon', nights: 4 }], between_mode: 'flight', between_said: '' }; };
  const words = 'Nassau then Lisbon, a resort in Nassau';
  const plain = await read(words, multi, { ...CITY });
  const r = await read(words, multi, { ...DECISION, said: 'a resort', kind: 'resort', wider: [] });
  const strip = (b: any) => { const { stay_ask, questions, ...rest } = b; return rest; };
  assert.deepEqual(strip(r.brief), strip(plain.brief), 'nothing the search reads changes');
  const q: any = stayQuestion(r.brief, r.d.places);
  assert.deepEqual([q.text, q.options.map((o: any) => o.label)], ['Resort search works for one destination. Plan just Nassau?', ['Just Nassau', 'Keep both places']]);
  const one = answerAiQuestion(r.brief, q, 0, r.d.places);
  assert.deepEqual([one.cities, one.destination.value, one.toggles.stay_style.kind, one.prefs.area.name, one.gateway.airport], [undefined, 'nassau', 'resort', 'Cable Beach', 'NAS']);
  const inWords = setBriefField(r.brief, 'destination', 'nassau', r.d.places);
  assert.deepEqual([inWords.toggles.stay_style.kind, inWords.prefs.area.name, inWords.stay_ask], ['resort', 'Cable Beach', undefined], 'the same said in the chat');
  const both = answerAiQuestion(r.brief, q, 1, r.d.places);
  assert.deepEqual([both.cities.length, both.stay_ask, both.toggles.stay_style], [2, undefined, undefined]);
  // An open question never stops or changes the search.
  const ready = { ...r.brief, origin: { value: 'seattle', mark: 'read' }, dates: { start: '2027-02-20', end: '2027-02-27', nights: 7, mark: 'read', nights_mark: 'read' }, travelers: { adults: 2, children: [], mark: 'read', ages_missing: false }, ai_questions: [] };
  const v = validateBrief(ready, r.d.places, TODAY, { multiCity: true });
  const { stay_ask: _a, ...noAsk } = ready;
  assert.deepEqual(v, validateBrief(noAsk, r.d.places, TODAY, { multiCity: true }));
  // A resort trip turned into two cities: the region and the airport go, and it is said.
  const { b } = nassauBrief();
  const two = setBriefField(b, 'cities', [{ value: 'nassau', nights: 3 }, { value: 'lisbon', nights: 4 }], d.places);
  assert.deepEqual([two.gateway, two.prefs.area, two.toggles.stay_style, two.stay_ask.place], [undefined, undefined, undefined, 'nassau']);
  // The chat: nothing changes, the model is told to say it and offer one place.
  const settings = liveSettings();
  const o: any = await runTool('propose_brief_change', { stay_style: 'resort' }, { brief: v, data: r.d, settings, budget: budgetFor(settings).budget, fetch: fakeFetch([]).fn, onePage: true, screen: 'plans', log: [], changes: [], actions: [], proposal: null, store: new MemoryStore(), now: () => 0 } as any);
  assert.match(JSON.stringify(o), /Resort search works for one destination.*Nassau and Lisbon.*offer to plan just/);
});
