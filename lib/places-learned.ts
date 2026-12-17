// Any city (Kamal, 2026-11-21): a destination or starting point we don't have in
// data/places.json is looked up once by Claude Haiku and kept, so Itinera can
// plan a trip to Istanbul as well as to Lisbon.
//
//   learnCities(names, deps) → { added: { cities, airports }, failed: [name], asks: { name: question }, usd }
//
// Same pattern as the other Claude calls (decision #58):
//   - template           a JSON schema whose field descriptions carry the meaning; Haiku fills it
//   - cost guard         reserve the worst case, settle the real usage; the $ caps refuse with 0 calls
//   - checked in code    IATA and country codes, a real IANA time zone, coordinates in range, the
//                        every area the AI gives (no distance rule on airports or areas; the AI judges, 2026-12-07)
//   - kept               one document in run_results (`places_learned`), read once per instance;
//                        a city already learned costs nothing again. A place not found is never kept
// PLACE-1 (Kamal, live: "Aruba" refused as not a town with an airport): a place is anywhere a traveler flies to
// and stays in (a city, a town, an island, an island country, a resort or park area). The model judges whether it
// has one clear airport; when it is too broad or could be several places it words the one question to ask.
// The 13 hand-entered cities stay as they are and always win over a learned one.
//
// North-star #9: the same document keeps, per country, the official entry-rules page Claude
// named for "Before you go" (lib/entry-sources.ts), looked up when a city in a new country is
// learned, so a Plan page needs no extra call. data.places.entry_sources[CC] holds them.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { packJson, snapshotResult } from './trip.ts';
import type { Store } from './store/types.ts';
import type { EntrySource } from './entry-sources.ts';
import { lookupEntry } from './entry-sources.ts';
import { ENTRY_SOURCES } from '../src/curation/handoff.js';
import { ASK_AS, ASK_AS_DESC, askAsOf } from '../src/curation/ask-as.js';

// PLACES-3 (Kamal, 2026-12-16: "do not solve case by case, put decision making in AI hands"): a region, a country, an
// island group or a park is a place too ("Highlands" and "Scotland" came back not_found). The model says what kind of
// place it is and reads a wider one as a traveler would: the base town most visitors stay in and the gateway airport
// they fly into, the other gateways after it, and one short line on its reading that the page shows (a guess the
// traveler can change). No region list, mapping or keyword in code: code checks the shape only.
// Speed: the first pass answers without thinking and says itself whether it is sure; only an unsure answer is looked
// up once more with thinking (PLACE-2's quality where it matters), and a place with airports to choose between has them
// re-ranked by the thinking pass in the background. The places of one call are looked up side by side.
// Measured live 2026-12-16 (Haiku 5.5): fast pass 3-5.5 s (Krakow 3.0, Zaragoza 4.4, Tuscany 5.3, Scotland 3.6); an
// unsure one 11-12 s in all (bare "Highlands"); before, every lookup 11-14 s with thinking (service logs).
//
// PLACE-2 (Kamal, 2026-12-07, "Yes, both"): the place lookup thinks first (Haiku 5.5, adaptive thinking). Without it the
// ASK-1 Zaragoza lookups were unstable (Madrid first 3/4, ride times 105-240 min, "3 hours by AVE"). Measured 2026-12-07,
// 2 runs each: Haiku + thinking put Madrid first (AVE 80 min) and Marseille first (train 60 min) every time at ~$0.001;
// Sonnet 5.5 (no thinking) was no better on the same places at ~$0.009. Runs once per place, ever.
// Thinking counts against max_tokens: 1.7k-2.3k measured in all, so room for a long one.
export const CITY_MAX_TOKENS = 6000;
export const CITY_TIMEOUT_MS = 40_000; // 7-14 s measured with thinking
export const CITY_EFFORT = 'medium';
/** PLACES-3: the first pass answers without thinking; the model's own `sure` decides whether the deep pass runs. */
export type CityPass = 'fast' | 'deep';
/** PLACES-3: what kind of place the traveler named (the model's reading, shown and changeable). */
export const PLACE_KINDS = ['city', 'town', 'island', 'island_group', 'region', 'country', 'park', 'resort_area'];
/** A place wider than one town: read as its base town and gateway airport. */
export const WIDER_KINDS = ['island_group', 'region', 'country', 'park', 'resort_area'];
/** At most this many new cities per reading of the traveler's words. */
export const MAX_NEW_CITIES = 3;
export const LEARNED_DOC = 'places_learned';

/** maxNew: DISCOVER-1 lets one discovery learn up to 5 new places (3 + 2 replacements); every other caller keeps MAX_NEW_CITIES. */
export type LearnDeps = { settings: Settings; budget: Budget; fetch: FetchLike; store?: Store | null; data: { places: any; airports: any }; maxNew?: number };
export type Learned = { cities: Record<string, any>; airports: Record<string, any>; entry?: Record<string, EntrySource> };

/** NOAIR-1: the ways from an airport to a place with none of its own (the plan says "about 1h 15m by train"). */
export const GROUND_MODES = ['train', 'bus', 'car', 'ferry'];
/** NOAIR-1: at most this many other airports the traveler may pick instead. */
export const OTHER_AIRPORTS_MAX = 2;
/** NOAIR-3/4: the version of the airports template a learned place was looked up with (4: own airport even when small;
 *  5: ASK-1, the other airports ranked best-first for a traveler from far away, each with a realistic ride and a reason). */
export const AIR_V = 6; // 6: PLACE-2, looked up with thinking (the places looked up with the weak ranking, once more)

const AREA = {
  type: 'object', additionalProperties: false, required: ['name', 'lat', 'lng'],
  properties: { name: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } },
};

export function citySchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'found', 'ask', 'name', 'reading', 'country', 'own_airport', 'airport', 'airport_city', 'search_code', 'airport_tz', 'airport_lat', 'airport_lng', 'ground_minutes', 'ground_mode', 'airport_why', 'airports_compared', 'other_airports', 'airports_ask_as', 'center', 'center_lat', 'center_lng', 'center_aliases', 'areas', 'aliases', 'region', 'sure'],
    properties: {
      kind: { type: 'string', enum: PLACE_KINDS, description: 'What kind of place the traveler named, as most travelers would mean it: a name several places share is the one most travelers mean (a bare region name is the region travelers visit by that name).' },
      found: { type: 'boolean', description: 'true for any real place a traveler could plan a trip to: a city, a town, an island, an island group, a region, a country, a resort, lake or park area. A place without an airport of its own counts when visitors fly in nearby and go on by train, road or boat. A place wider than one town (a region, a country, an island group, a park, a resort area) is read as a traveler would: the base town most first-time visitors stay in and the gateway airport they fly into; the rest of this template describes that base and that airport, and the other gateways go in other_airports. The traveler sees your reading and can change it, so a sensible default beats a question: a name that could mean several places is read as the one most travelers mean. false only when you cannot place it (a misspelling you cannot place, made up), when the name means clearly different places and none is clearly the usual meaning, or when it is so wide that no one base would suit most trips there; then ask.' },
      ask: { type: 'string', description: 'Only when found is false and the place is real but too broad or could be several places: the one short question to ask the traveler, naming two or three choices. "" otherwise.' },
      name: { type: 'string', description: 'The usual English name of the place they named, spelled right: "Istanbul", "Aruba" (never its main town, Oranjestad); a region by its full name. "" when not found.' },
      reading: { type: 'string', description: 'Only for a place wider than one town (a region, a country, an island group, a park, a resort area): at most 14 words to the traveler on how you read it, its base town and the airport to fly into, e.g. "A region: stay in <town>, fly into <airport city>". "" otherwise.' },
      country: { type: 'string', description: 'ISO 3166-1 alpha-2 code of the country or territory, e.g. "TR", "AW" for Aruba.' },
      own_airport: { type: 'boolean', description: 'true when the place itself (or the town right next to it; for a wider place, anywhere in it, e.g. its gateway) has an airport with scheduled passenger flights, even a small one with few, domestic or seasonal flights (Istanbul, Aruba, Maui, Madeira, Toulon TLN, Zaragoza ZAZ): its flights are searched first. false only when no airport at the place has scheduled flights, so visitors fly in elsewhere and go on by train, road or boat (Cinque Terre, Hallstatt, Banff, Positano, Lake Como).' },
      airport: { type: 'string', description: 'IATA code of the airport for this place, e.g. "IST", "AUA". A wider place: its gateway airport, the one most visitors fly into for its base town. When own_airport is true: always its own airport, even when small ("TLN" for Toulon, "ZAZ" for Zaragoza); bigger ones nearby go in other_airports. When the place has no airport of its own: the best one for a traveler flying in from far away, judged by the realistic ride to the place and by its flights (an airport with substantial scheduled service a little farther away beats a small regional one).' },
      airport_city: { type: 'string', description: 'What travelers call where that airport is: "Istanbul", "Milan" for MXP, "Aruba" for AUA.' },
      search_code: { type: 'string', description: 'IATA metropolitan-area code when the city has several airports under one (e.g. "LON", "NYC", "TYO"); "" when there is none or it equals the airport code.' },
      airport_tz: { type: 'string', description: 'IANA time zone of that airport, e.g. "Europe/Istanbul".' },
      airport_lat: { type: 'number' },
      airport_lng: { type: 'number' },
      ground_minutes: { type: 'integer', description: 'Only when own_airport is false: the realistic time in minutes from that airport to the place by the fastest way most visitors take (ground_mode; a high-speed train where there is one), door to door. 0 when own_airport is true.' },
      ground_mode: { type: 'string', enum: ['none', ...GROUND_MODES], description: 'Only when own_airport is false: how most visitors go from that airport to the place. none when own_airport is true.' },
      airport_why: { type: 'string', description: 'When own_airport is false, or for a place wider than one town: a few words on why that airport is the best pick, e.g. "closest by train, many long-haul flights", "fly straight in". "" otherwise.' },
      // ASK-1: written before other_airports, so their ranks and ride times follow from it (not kept; the ranks are).
      airports_compared: { type: 'string', description: 'Before other_airports (or "" when there are none), in at most 70 words: for each candidate airport, its realistic ride to the place leg by leg with minutes (airport to the station, the train by the real timetable, on to the center), the door-to-door total, and its long-haul service; then the ranking and why. other_airports then follows this ranking with these totals.' },
      other_airports: {
        type: 'array', description: `When own_airport is false: 1 or ${OTHER_AIRPORTS_MAX} other practical airports visitors use for this place, never the airport above. When own_airport is true but that airport is small or has limited service (few airlines, mostly domestic, regional or seasonal flights, e.g. Toulon TLN): the 1 or ${OTHER_AIRPORTS_MAX} nearest airports with substantial scheduled service (many routes, international or hub connections), with their ground time (for Toulon: Nice NCE, Marseille MRS); never another small or regional airport. A wider place: also the other gateways travelers commonly fly into for it, with their ride to the base town. Ranked best-first for a traveler flying in from far away (often a long-haul flight with a connection): weigh the realistic ride to the place against how well the airport is connected (long-haul routes, a hub); the planner keeps your order. [] when the place's airport has wide service (Istanbul, Lisbon).`,
        items: {
          type: 'object', additionalProperties: false, required: ['airport', 'city', 'country', 'tz', 'lat', 'lng', 'minutes', 'mode', 'why'],
          properties: {
            airport: { type: 'string', description: 'Its IATA code.' },
            why: { type: 'string', description: 'At most 8 words on why it ranks where it does, compared with the others, e.g. "shortest ride by high-speed train, many long-haul flights" or "biggest hub, but a longer ride". No times or numbers: minutes carries the ride.' },
            city: { type: 'string', description: 'What travelers call where it is: "Genoa".' },
            country: { type: 'string', description: 'ISO 3166-1 alpha-2 code of its country.' },
            tz: { type: 'string', description: 'Its IANA time zone.' },
            lat: { type: 'number' },
            lng: { type: 'number' },
            minutes: { type: 'integer', description: 'The realistic minutes from it to the place by the fastest way most visitors take (mode), door to door: the airport link to the station, the train, and on to the center. Use the real timetable: high-speed trains (AVE, TGV, Frecciarossa, ICE) often cover 300 km in about 1.5 hours. Only airports within about 4 hours by train or road.' },
            mode: { type: 'string', enum: GROUND_MODES },
          },
        },
      },
      // ASK-1: decided after the airports are listed (the question it is about).
      airports_ask_as: { type: 'string', enum: ASK_AS, description: `How the planner asks the traveler to pick one of these airports. When own_airport is true it asks only after a search found no flights to the place's own airport: the trip is stuck until the traveler picks one, and they may be looking at the empty results, not the chat. When own_airport is false it asks before any search, while the traveler is still describing the trip. ${ASK_AS_DESC}` },
      center: { type: 'string', description: 'The central neighborhood most visitors mean by "the center" or "the old town", e.g. "Sultanahmet"; for an island or an area, the town or beach most visitors stay near, e.g. "Palm Beach" in Aruba; for a wider place, its base town.' },
      center_lat: { type: 'number' },
      center_lng: { type: 'number' },
      center_aliases: { type: 'array', items: { type: 'string' }, description: 'Lower-case words a traveler might use for that center ("old town", "city center", other names of it).' },
      areas: { type: 'array', items: AREA, description: '3 to 5 well-known neighborhoods, towns or beaches of the place where visitors stay, the center first, each with its coordinates, within about 30 km of the center; for a wider place, the towns across it visitors base themselves in, the base town first.' },
      aliases: { type: 'array', items: { type: 'string' }, description: 'Lower-case other names of this same place: English, local, older (e.g. "istanbul", "constantinople"); never a town inside it or a wider region.' },
      region: { type: 'string', description: 'One of: Europe, Asia, Africa, North America, South America, Oceania, Middle East.' },
      sure: { type: 'boolean', description: 'About the facts only: false when you doubt one of them (an airport code, whether an airport has scheduled flights, a ride time that could be off by an hour or more, which real place the name means), or when you set found false for a name you might place with more thought. true otherwise. Your reading of a wider place is a guess the traveler sees and can change; it never makes this false. false makes the planner look the place up once more, more carefully.' },
    },
  };
}

export function citySystemPrompt(): string {
  return [
    'You fill in the travel facts of one place a traveler named, for a trip planner.',
    '- Only real places. An island, an island group, a region, a country, a resort or park area counts as much as a city: judge whether a traveler could fly there and stay, and read a wider place as its base town and gateway airport. If you cannot place it with confidence, set found = false and leave the rest empty (0 for numbers).',
    '- Coordinates are decimal degrees, to 4 decimals.',
    '- A place with its own airport with scheduled flights (even few) keeps that airport; bigger airports within about 4 hours go in other_airports with their realistic ground time, ranked best-first for a traveler flying in from far away, each with its reason. Rank by the whole trip: when two airports both have long-haul service, the one with the shorter, simpler ride to the place comes first; a bigger hub ranks first only when it offers clearly more long-haul flights. A place with none gets the airport most travelers fly into, even in a neighboring town.',
  ].join('\n');
}

/** PLACES-3: pass 'fast' (default) answers without thinking; 'deep' thinks first (PLACE-2), for an answer the fast pass was unsure of. */
export function buildCityRequest(name: string, s: Settings, pass: CityPass = 'fast') {
  const format = { type: 'json_schema', schema: citySchema() };
  return {
    model: s.llm.model,
    max_tokens: CITY_MAX_TOKENS,
    // Cached: a reading can look up several places with the same prompt and template.
    system: [{ type: 'text', text: citySystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `Place: ${String(name).slice(0, 60)}` }],
    // PLACE-2: the deep pass thinks (the airport ranking and ride times need it where they are not clear-cut).
    ...(pass === 'deep'
      ? { thinking: { type: 'adaptive' }, output_config: { effort: CITY_EFFORT, format } }
      : { thinking: { type: 'disabled' }, output_config: { format } }),
  };
}

// ---- The code check on the reply --------------------------------------------------
export const lower = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const cityKey = (name: string) => lower(name).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
const inRange = (lat: unknown, lng: unknown) => typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
export function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const validTz = (tz: unknown) => {
  if (typeof tz !== 'string' || !/^[A-Za-z_]+\/[A-Za-z_\/-]+$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
};
const words = (xs: unknown, max: number) => (Array.isArray(xs) ? xs : [])
  .filter((x) => typeof x === 'string' && x.trim() && x.length <= 40).map((x: string) => lower(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, max);

/**
 * The model's reply → { key, city, airport } in the shape of data/places.json and
 * data/airports.json, or { error } naming the first check it failed.
 */
export function checkCity(raw: any, asked: string): { key: string; city: any; airport: any } | { error: string; ask?: string } {
  if (!raw || typeof raw !== 'object') return { error: 'invalid_output' };
  if (raw.found !== true) {
    const ask = typeof raw.ask === 'string' ? raw.ask.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
    return { error: 'not_found', ...(ask ? { ask } : {}) };
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > 60 || /[<>{}]/.test(name)) return { error: 'bad_name' };
  const key = cityKey(name);
  if (!key) return { error: 'bad_name' };
  if (typeof raw.country !== 'string' || !/^[A-Z]{2}$/.test(raw.country)) return { error: 'bad_country' };
  if (typeof raw.airport !== 'string' || !/^[A-Z]{3}$/.test(raw.airport)) return { error: 'bad_airport' };
  const search = typeof raw.search_code === 'string' && /^[A-Z]{3}$/.test(raw.search_code) && raw.search_code !== raw.airport ? raw.search_code : null;
  if (!validTz(raw.airport_tz)) return { error: 'bad_tz' };
  if (!inRange(raw.airport_lat, raw.airport_lng) || !inRange(raw.center_lat, raw.center_lng)) return { error: 'bad_coords' };
  // NOAIR-4 (Kamal: "drop the 150 km condition … the AI model owns everything"): no distance rule on any airport. The AI
  // judges which airports fit and how far is reasonable (its ground time); code checks only the shape a search needs.
  // An airport that turns out not to work shows in the search result. Other airports never fail the place.
  const own = raw.own_airport !== false;
  const center = typeof raw.center === 'string' && raw.center.trim() && raw.center.length <= 60 ? raw.center.trim() : name;
  const areas: Record<string, any> = {};
  for (const a of Array.isArray(raw.areas) ? raw.areas : []) {
    if (!a || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 60 || !inRange(a.lat, a.lng)) continue;
    const k = lower(a.name);
    if (!areas[k] && Object.keys(areas).length < 5) areas[k] = { name: a.name.trim(), lat: round4(a.lat), lng: round4(a.lng) };
  }
  const aliases = [...new Set([lower(name), lower(asked), ...words(raw.aliases, 6)])].filter((x) => x && x.length <= 40);
  // PLACES-3: the model's reading of the place (its kind, and for a wider place one short line the page shows).
  const kind = typeof raw.kind === 'string' && PLACE_KINDS.includes(raw.kind) ? raw.kind : '';
  const reading = WIDER_KINDS.includes(kind) && typeof raw.reading === 'string' ? raw.reading.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  const city: any = {
    name, airport: raw.airport, country: raw.country, aliases,
    ...(kind ? { kind } : {}), ...(reading ? { reading } : {}),
    anchor: center, anchor_lat: round4(raw.center_lat), anchor_lng: round4(raw.center_lng),
    anchor_aliases: words(raw.center_aliases, 8),
    ...(typeof raw.region === 'string' && raw.region.length <= 20 ? { region: raw.region } : {}),
    ...(Object.keys(areas).length ? { areas } : {}),
    ...(search ? { search_code: search } : {}),
    learned: true,
  };
  const apCity = typeof raw.airport_city === 'string' && raw.airport_city.trim() && raw.airport_city.length <= 60 && !/[<>{}]/.test(raw.airport_city) ? raw.airport_city.trim() : name;
  const airport = { city: apCity, country: raw.country, tz: raw.airport_tz, lat: round4(raw.airport_lat), lng: round4(raw.airport_lng) };
  // NOAIR-1: a place with no airport of its own keeps the AI's closest practical airport (the one above), its ground
  // time, and up to 2 others, each checked like any airport and within reach of the place. A reply that doesn't say
  // (an older template) is read as a place with its own airport: nothing is asked, as before.
  city.own_airport = own;
  const others = (Array.isArray(raw.other_airports) ? raw.other_airports : []).map((o: any) => checkOtherAirport(o, raw.country)).filter(Boolean)
    .filter((o: any, i: number, a: any[]) => o.airport !== raw.airport && a.findIndex((x: any) => x.airport === o.airport) === i);
  const mainWhy = typeof raw.airport_why === 'string' ? raw.airport_why.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!own) city.no_airport = { options: [{ airport: raw.airport, ...airport, ...ground(raw.ground_minutes, raw.ground_mode), ...(mainWhy ? { why: mainWhy } : {}) }, ...others] };
  // NOAIR-2: a place whose own airport has limited service keeps the AI's bigger airports nearby (asked about only when
  // its own airport has no flights on the dates). Always an array once looked up with this template ([] = none).
  city.alt_airports = city.own_airport ? others : [];
  // #129: a wider place is asked about before any search (its gateways, the AI's pick first): its own gateway's city and why.
  if (reading && own) { city.airport_city = apCity; if (mainWhy) city.airport_why = mainWhy; }
  // ASK-1: how the AI wants the airport question asked (popup or chat); the page shows it that way.
  if (!own || others.length) city.airports_ask_as = askAsOf(raw.airports_ask_as);
  city.air_v = AIR_V; // NOAIR-3/4: looked up with this template (own airport even when small, others by ground time)
  return { key, city, airport };
}

/** NOAIR-1/4: the AI's ground time, checked for shape: whole positive minutes and a known way; else none said. */
function ground(minutes: unknown, mode: unknown): { minutes: number; mode: string } {
  const m = typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 ? minutes : 0;
  return { minutes: m, mode: m && typeof mode === 'string' && GROUND_MODES.includes(mode) ? mode : '' };
}

/** NOAIR-1/4: another airport the AI named, checked for shape only (a code, a zone, coordinates); how far is the AI's
 *  call (its ground time). One that fails is dropped alone; the place never fails over it. */
function checkOtherAirport(o: any, country: string): any | null {
  if (!o || typeof o !== 'object' || typeof o.airport !== 'string' || !/^[A-Z]{3}$/.test(o.airport) || !validTz(o.tz) || !inRange(o.lat, o.lng)) return null;
  const name = typeof o.city === 'string' ? o.city.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 60 || /[<>{}]/.test(name)) return null;
  let why = typeof o.why === 'string' ? o.why.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : ''; // NOAIR-3: the AI's reason, shown as its words
  if (/\d/.test(why)) why = ''; // PLACE-2: a time in the words could contradict minutes (live: "about 2.5 hours by AVE" beside 150 min)
  return { airport: o.airport, city: name, country: typeof o.country === 'string' && /^[A-Z]{2}$/.test(o.country) ? o.country : country, tz: o.tz, lat: round4(o.lat), lng: round4(o.lng), ...ground(o.minutes, o.mode), ...(why ? { why } : {}) };
}

/** NOAIR-1: the airports a place with none of its own offers, in the shape of data/airports.json (to merge). */
export function placeAirports(city: any): Record<string, any> {
  const out: Record<string, any> = {};
  const opts = [...(city && city.no_airport && Array.isArray(city.no_airport.options) ? city.no_airport.options : []), ...(city && Array.isArray(city.alt_airports) ? city.alt_airports : [])]; // NOAIR-2: and the bigger ones nearby
  for (const o of opts) out[o.airport] = { city: o.city, country: o.country, tz: o.tz, lat: o.lat, lng: o.lng };
  return out;
}

// ---- Kept cities ------------------------------------------------------------------
/** Add learned cities to the shared data. A hand-entered city or airport always wins. */
export function mergeLearned(data: { places: any; airports: any }, learned: Learned) {
  for (const [k, c] of Object.entries(learned.cities || {})) {
    if (data.places.cities[k]) continue;
    const taken = Object.values(data.places.cities).some((x: any) => x.name.toLowerCase() === String(c.name).toLowerCase());
    if (!taken) data.places.cities[k] = c;
  }
  for (const [code, a] of Object.entries(learned.airports || {})) if (!data.airports[code]) data.airports[code] = a;
  for (const [cc, e] of Object.entries(learned.entry || {})) {
    if ((ENTRY_SOURCES as any)[cc] || !/^[A-Z]{2}$/.test(cc) || !e || typeof (e as any).name !== 'string') continue; // hand-checked pages win
    const kept = (data.places.entry_sources ||= {});
    if (!kept[cc]) kept[cc] = e;
  }
}

/** The learned cities and their airports now in `data` (what the page sends the browser). */
export function learnedIn(data: { places: any; airports: any }): Learned {
  const cities: Record<string, any> = {};
  const airports: Record<string, any> = {};
  for (const [k, c] of Object.entries(data.places.cities) as any) {
    if (!c.learned) continue;
    cities[k] = c;
    if (data.airports[c.airport]) airports[c.airport] = data.airports[c.airport];
    for (const code of Object.keys(placeAirports(c))) if (data.airports[code]) airports[code] = data.airports[code]; // NOAIR-1
  }
  return { cities, airports, entry: { ...(data.places.entry_sources || {}) } };
}

let loaded: Promise<void> | null = null;
let loadedAt = 0;
/** How long a read of the kept cities is reused. Next.js gives the page and the API routes
 *  separate copies of this module, so a city one copy learns reaches the other on its next read. */
export const LEARNED_REFRESH_MS = 30_000;
/** Read the kept cities (at most once per LEARNED_REFRESH_MS per module copy). Never throws. */
export function loadLearned(store: Store, data: { places: any; airports: any }, now = Date.now()): Promise<void> {
  if (!loaded || now - loadedAt > LEARNED_REFRESH_MS) {
    loadedAt = now;
    loaded = (async () => {
      try {
        const snap = await store.getResult(LEARNED_DOC);
        const kept = snap ? snapshotResult(snap) : null;
        if (kept && kept.cities) mergeLearned(data, kept);
      } catch (e: any) {
        console.warn(`[places] learned cities not loaded: ${e?.message || e}`);
        loaded = null; // try again on the next request
      }
    })();
  }
  return loaded;
}
export function resetLearnedForTests() { loaded = null; loadedAt = 0; }

async function keep(store: Store, data: { places: any; airports: any }) {
  try {
    await store.saveResult({ run_id: LEARNED_DOC, checked_at: new Date().toISOString(), sample: false, relaxations: [], json: packJson(JSON.stringify(learnedIn(data))) });
  } catch (e: any) {
    console.warn(`[places] learned cities not kept: ${e?.message || e}`);
  }
}

/** The key of a place we already have (key, name or alias), else null. */
export function knownCity(places: any, name: string): string | null {
  const t = lower(String(name || ''));
  if (!t) return null;
  if (places.cities[t]) return t;
  const hit = Object.entries(places.cities).find(([, c]: any) => lower(c.name) === t || (c.aliases || []).includes(t));
  return hit ? hit[0] : null;
}

/**
 * A learned place to look up once more (its key kept): NOAIR-1 before "own airport?" was asked; NOAIR-2 before bigger
 * airports nearby; NOAIR-3/4 filed as having no airport, or with bigger airports, before the "own airport even when
 * small, others by ground time" template (Toulon was filed as none). Each refresh stamps air_v, so it happens once.
 */
export function staleLearned(c: any): boolean {
  return Boolean(c && c.learned && (c.own_airport === undefined || !Array.isArray(c.alt_airports) || ((c.own_airport === false || c.alt_airports.length > 0) && c.air_v !== AIR_V)));
}

const inFlight = new Map<string, Promise<any>>();
const entryInFlight = new Map<string, Promise<any>>();

/** The entry page we have for `cc`: hand-checked, learned, or null (not asked yet). */
export function entryKnown(data: { places: any }, cc: string): EntrySource | { name: string; url: string; by: string } | null {
  return (ENTRY_SOURCES as any)[cc] || (data.places.entry_sources && data.places.entry_sources[cc]) || null;
}

/** Ask Claude for each country we have no page for yet (one call per country, ever). Never throws. */
async function learnEntries(countries: string[], deps: LearnDeps): Promise<{ entry: Record<string, EntrySource>; usd: number }> {
  const entry: Record<string, EntrySource> = {};
  let usd = 0;
  const todo = [...new Set(countries)].filter((cc) => typeof cc === 'string' && /^[A-Z]{2}$/.test(cc) && !entryKnown(deps.data, cc));
  await Promise.all(todo.map(async (cc) => {
    let p = entryInFlight.get(cc);
    if (!p) { p = lookupEntry(cc, deps); entryInFlight.set(cc, p); }
    let r: any;
    try { r = await p; } finally { entryInFlight.delete(cc); }
    usd += r.usd || 0;
    if (!r.ok) { console.warn(`[entry] ${cc} not looked up: ${r.reason}`); return; }
    if (r.reason) console.warn(`[entry] ${cc}: no official link (${r.reason})`);
    if (!entryKnown(deps.data, cc)) {
      mergeLearned(deps.data, { cities: {}, airports: {}, entry: { [cc]: r.source } });
      entry[cc] = deps.data.places.entry_sources[cc];
    }
  }));
  return { entry, usd };
}

/**
 * On demand (GET /api/entry/<CC>): the entry page for a destination country we plan for, for a
 * Plan page opened before its country had one (e.g. a city learned before north-star #9).
 * Only countries of cities we have; one call per country, ever. Never throws.
 */
export async function entrySourceFor(cc: string, deps: LearnDeps): Promise<{ status: number; body: any }> {
  const code = String(cc || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return { status: 400, body: { reason: 'bad_country' } };
  const have = entryKnown(deps.data, code);
  if (have) return { status: 200, body: { country: code, source: have } };
  if (!Object.values(deps.data.places.cities).some((c: any) => c && c.country === code)) return { status: 404, body: { reason: 'unknown_country' } };
  const r = await learnEntries([code], deps);
  if (r.entry[code] && deps.store) await keep(deps.store, deps.data);
  const now = entryKnown(deps.data, code);
  return now ? { status: 200, body: { country: code, source: now } } : { status: 503, body: { reason: 'unavailable' } };
}

type LookupOut = { ok: true; key: string; city: any; airport: any; usd: number; refine?: Promise<any> } | { ok: false; reason: string; ask?: string; usd: number };

/**
 * PLACES-3: one place, fast first. The fast pass (no thinking) stands when the model says it is sure; when it says it is
 * not, or its reply could not be read, the deep pass (thinking, PLACE-2) answers once more and its answer stands (the
 * fast one is kept only if the deep one fails). A refused or failed request is never retried. One timing line per pass
 * and one per place: `[places] <name> total <ms> ms passes=fast|fast+deep <outcome>`.
 */
async function lookupOne(name: string, deps: LearnDeps): Promise<LookupOut> {
  const started = Date.now();
  const what = String(name).slice(0, 40).replace(/\s+/g, '_');
  const fast = await lookupPass(name, deps, 'fast');
  let out: LookupOut = fast.out;
  let passes = 'fast';
  if (fast.unsure) {
    const deep = await lookupPass(name, deps, 'deep');
    passes = 'fast+deep';
    // The deep answer stands; the fast one only when the deep one failed and the fast one passed the checks.
    out = { ...(deep.out.ok || !fast.out.ok ? deep.out : fast.out), usd: fast.out.usd + deep.out.usd };
  } else if (out.ok && hasAirportChoices(out.city)) {
    // Measured 2026-12-16: without thinking, Zaragoza's other airports came back BCN 200 min before MAD 220 min while the
    // model said it was sure (PLACE-2's problem). The place is used now; its airport choices are refined by the deep
    // pass in the background (refinePlace), before they are offered (only after a search, or when the chat asks).
    passes = 'fast, deep in background';
    out.refine = lookupPass(name, deps, 'deep').then((d) => (d.out.ok ? d.out : null), () => null);
  }
  console.log(`[places] ${what} total ${Date.now() - started} ms passes=${passes} ${out.ok ? 'ok' : out.reason}`);
  return out;
}

/** The place has airports to choose between (its own one's bigger neighbors, or several for a place with none). */
const hasAirportChoices = (city: any) => Boolean(city && ((Array.isArray(city.alt_airports) && city.alt_airports.length) || (city.no_airport && city.no_airport.options.length > 1)));

/** The airport facts of a place, the ones the deep pass refines (the rest stays as the page first got it). */
const AIR_FIELDS = ['airport', 'search_code', 'own_airport', 'no_airport', 'alt_airports', 'airports_ask_as', 'reading', 'airport_city', 'airport_why'];

/**
 * PLACES-3: the deep pass's airports replace the fast pass's for a place learned now, under its key, and are kept. A deep
 * answer for another place (a different name or country) is ignored. Never throws.
 */
async function refinePlace(key: string, refine: Promise<any>, deps: LearnDeps): Promise<void> {
  try {
    const d = await refine;
    const now = deps.data.places.cities[key];
    if (!d || !now || !now.learned || d.city.country !== now.country || cityKey(d.city.name) !== cityKey(now.name)) return;
    const next = { ...now };
    for (const f of AIR_FIELDS) { if (d.city[f] === undefined) delete next[f]; else next[f] = d.city[f]; }
    deps.data.places.cities[key] = next;
    mergeLearned(deps.data, { cities: {}, airports: { [d.city.airport]: d.airport, ...placeAirports(d.city) } });
    const was = [now.airport, ...Object.keys(placeAirports(now))].join(',');
    console.log(`[places] ${key} refined: ${was} → ${[next.airport, ...Object.keys(placeAirports(next))].join(',')}`);
    if (deps.store) await keep(deps.store, deps.data);
  } catch (e: any) {
    console.warn(`[places] ${key} not refined: ${e?.message || e}`);
  }
}

/** One request. unsure: the model said sure=false, or its reply could not be read (the deep pass may do better). sent: a reply came back. */
async function lookupPass(name: string, deps: LearnDeps, pass: CityPass): Promise<{ out: LookupOut; unsure: boolean; sent: boolean }> {
  const s = deps.settings;
  const req = buildCityRequest(name, s, pass);
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const worst = llmUsd({ input_tokens: estIn, output_tokens: CITY_MAX_TOKENS }, s);
  const res = await deps.budget.reserveLlm(worst);
  if (!res.ok) return { out: { ok: false, reason: res.reason || 'llm_cap', usd: 0 }, unsure: false, sent: false };
  const started = Date.now();
  const what = `${String(name).slice(0, 40).replace(/\s+/g, '_')} ${pass}`;
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, CITY_TIMEOUT_MS, 'places');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0); // a failed request isn't billed
    logAnthropicError('places', e);
    const reason = e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
    console.log(llmLogLine('places', what, Date.now() - started, undefined, 0, reason));
    return { out: { ok: false, reason, usd: 0 }, unsure: false, sent: false };
  }
  const usd = body.usage ? llmUsdCached(body.usage, s) : worst;
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  if (body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
  const checked = checkCity(raw, name);
  // One timing line per pass (READ-1): ms, tokens, usd, ok or the check that failed (", unsure" when the model said so).
  const unsure = !raw || raw.sure === false;
  console.log(llmLogLine('places', what, Date.now() - started, tokensOf(body.usage), usd, `${'error' in checked ? checked.error : 'ok'}${raw && raw.sure === false ? ' unsure' : ''}`));
  if ('error' in checked) return { out: { ok: false, reason: checked.error, ...(checked.ask ? { ask: checked.ask } : {}), usd }, unsure, sent: true };
  return { out: { ok: true, ...checked, usd }, unsure, sent: true };
}

/**
 * RESORT-2: a place the trip's own decision already describes (lib/stay-style.ts placeFromStyle): the same code checks,
 * the same keeping, no lookup call (its country's entry page is asked as for any new country). key null = it failed them.
 */
export async function learnPlace(raw: any, asked: string, deps: LearnDeps): Promise<{ key: string | null; added: Learned; usd: number }> {
  const added: Learned = { cities: {}, airports: {} };
  const c = checkCity(raw, asked);
  if ('error' in c) { console.warn(`[places] "${asked}" from the stay decision: ${c.error}`); return { key: null, added, usd: 0 }; }
  const same = knownCity(deps.data.places, c.city.name);
  if (same) return { key: same, added, usd: 0 };
  mergeLearned(deps.data, { cities: { [c.key]: c.city }, airports: { [c.city.airport]: c.airport } });
  if (deps.data.places.cities[c.key] !== c.city) return { key: null, added, usd: 0 };
  added.cities[c.key] = c.city;
  if (deps.data.airports[c.city.airport] === c.airport) added.airports[c.city.airport] = c.airport;
  console.log(`[places] ${String(asked).slice(0, 40).replace(/\s+/g, '_')} from the stay decision ok`);
  const e = await learnEntries([c.city.country], deps);
  if (Object.keys(e.entry).length) added.entry = e.entry;
  if (deps.store) await keep(deps.store, deps.data);
  return { key: c.key, added, usd: e.usd };
}

/**
 * Look up the places we don't have yet, add the ones that pass the checks to
 * `deps.data` and keep them. Names we already know are skipped (0 calls).
 * Never throws; a place that fails stays unknown and the reading says so.
 */
export async function learnCities(names: string[], deps: LearnDeps): Promise<{ added: Learned; failed: string[]; asks: Record<string, string>; usd: number; keys: Record<string, string> }> {
  const added: Learned = { cities: {}, airports: {} };
  const failed: string[] = [];
  const asks: Record<string, string> = {}; // asked name (lower case) → the question to ask when it is too broad or unclear
  const keys: Record<string, string> = {}; // asked name (lower case) → city key
  let usd = 0;
  const s = deps.settings;
  const todo = [...new Set(names.filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, 60)))];
  let looked = 0;
  // PLACES-3: which names to look up is settled first; then every lookup runs side by side (one by one, a trip with a
  // new origin and a new destination waited for both in turn), and the answers are taken in the order asked.
  const jobs: { name: string; known: string | null; fk: string; p: Promise<any> }[] = [];
  for (const name of todo) {
    const known = knownCity(deps.data.places, name);
    // NOAIR-1: a place learned before we asked whether it has an airport of its own is looked up once more (its key stays).
    // NOAIR-2: so is one learned before we asked for bigger airports nearby (no alt_airports yet).
    const kc = known ? deps.data.places.cities[known] : null;
    // NOAIR-3: and one whose bigger airports were picked before the "substantial scheduled service" template (once).
    const stale = staleLearned(kc);
    if (known && !(stale && s.searchEnabled && s.keys.anthropic && looked < (deps.maxNew ?? MAX_NEW_CITIES))) { keys[lower(name)] = known; continue; }
    if (!s.searchEnabled || !s.keys.anthropic || looked >= (deps.maxNew ?? MAX_NEW_CITIES)) { failed.push(name); continue; }
    looked++;
    const fk = lower(name);
    let p = inFlight.get(fk);
    if (!p) { p = lookupOne(name, deps); inFlight.set(fk, p); }
    jobs.push({ name, known, fk, p });
  }
  const answers = await Promise.all(jobs.map((j) => j.p.finally(() => inFlight.delete(j.fk))));
  for (const [i, { name, known, fk }] of jobs.entries()) {
    const r: any = answers[i];
    usd += r.usd || 0;
    if (known) {
      // NOAIR-1 refresh: a failed look keeps the place as it was; a good one replaces it under its key (its aliases kept).
      keys[fk] = known;
      if (!r.ok || !deps.data.places.cities[known] || !deps.data.places.cities[known].learned) continue;
      const was = deps.data.places.cities[known];
      const city = { ...r.city, aliases: [...new Set([...(was.aliases || []), ...(r.city.aliases || [])])].slice(0, 10) };
      deps.data.places.cities[known] = city;
      const aps = { [r.city.airport]: r.airport, ...placeAirports(r.city) };
      mergeLearned(deps.data, { cities: {}, airports: aps });
      added.cities[known] = city;
      for (const code of Object.keys(aps)) if (deps.data.airports[code]) added.airports[code] = deps.data.airports[code];
      if (r.refine) void refinePlace(known, r.refine, deps); // PLACES-3: its airports, refined in the background
      continue;
    }
    if (!r.ok) { console.warn(`[places] "${name}" not learned: ${r.reason}`); failed.push(name); if (r.ask) asks[fk] = r.ask; continue; }
    // The model may name a city we have under another spelling ("Lisboa").
    const same = knownCity(deps.data.places, r.city.name);
    if (same) { keys[fk] = same; continue; }
    mergeLearned(deps.data, { cities: { [r.key]: r.city }, airports: { [r.city.airport]: r.airport, ...placeAirports(r.city) } });
    if (deps.data.places.cities[r.key] !== r.city) { failed.push(name); continue; }
    added.cities[r.key] = r.city;
    if (deps.data.airports[r.city.airport] === r.airport) added.airports[r.city.airport] = r.airport;
    for (const code of Object.keys(placeAirports(r.city))) if (deps.data.airports[code]) added.airports[code] = deps.data.airports[code]; // NOAIR-1
    keys[fk] = r.key;
    if (r.refine) void refinePlace(r.key, r.refine, deps); // PLACES-3: its airports, refined in the background
  }
  // North-star #9: the entry page for each new country, now, so the Plan page needs no call.
  if (Object.keys(added.cities).length) {
    const e = await learnEntries(Object.values(added.cities).map((c: any) => c.country), deps);
    usd += e.usd;
    if (Object.keys(e.entry).length) added.entry = e.entry;
  }
  if ((Object.keys(added.cities).length || added.entry) && deps.store) await keep(deps.store, deps.data);
  return { added, failed, asks, usd, keys };
}
