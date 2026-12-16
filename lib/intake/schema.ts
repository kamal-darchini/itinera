// The JSON the intake model must return (structured outputs: every object
// closed, every field required). City fields are enums of the cities we can
// search, so the model can't invent an airport.
//
// P0 (2026-11-20): Anthropic structured outputs allow at most 16 union-typed
// parameters (anyOf / type arrays). Loop 4 took this schema to 18, and every
// live request failed with HTTP 400. So the schema has NO unions: "not said"
// is a sentinel instead of null: "none" in an enum, "" for a string, -1 for a
// number. `fromWire()` (lib/intake/index.ts) turns them back into null before
// the reading is checked, so the rest of the code is unchanged.
// tests/phase1/schema-limits.test.ts keeps it under the limits.

import { ASK_AS, ASK_AS_DESC } from '../../src/curation/ask-as.js';

const MARK = { type: 'string', enum: ['read', 'inferred', 'default'] };
// 'soft' = asked for with soft wording ("nonstop if possible"): read, but set aside if nothing passes (R22).
const TOGGLE = { type: 'string', enum: ['off', 'read', 'soft', 'inferred'] };

// ---- Loop 4 (spec R25–R27) ----------------------------------------------------
// HH:MM is checked in code (applyLoop4Reading), so the schema needs no regex support.
const TIME = { type: 'string' }; // "" = no time
// Phase 2 (AQ4): each time is two plain fields, not a {time, strength} object, so the
// grammar has room for `questions`. fromWire() rebuilds the object the code reads.
const LOOP4_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['depart_after', 'depart_strength', 'arrive_before', 'arrive_strength', 'budget_kind', 'budget_said', 'soft_must_haves'],
  properties: {
    depart_after: TIME, depart_strength: TOGGLE, arrive_before: TIME, arrive_strength: TOGGLE,
    budget_kind: { type: 'string', enum: ['none', 'total', 'per_person', 'per_night'] },
    budget_said: { type: 'string' }, // "" = not said
    soft_must_haves: { type: 'array', items: { type: 'string', enum: ['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast'] } },
  },
};
export const LOOP4_RULES = [
  '- loop4.depart_after / arrive_before: a time the outbound and return flights must leave after / arrive before, as HH:MM 24 h ("leave after 10am" → 10:00, "back by 6pm" → 18:00, "no flights before 8am" → depart_after 08:00). depart_strength / arrive_strength as for toggles: "read", "soft" ("ideally leave after 9"), "inferred" ("no early flights" → depart_after 08:00), or "off" with the time "".',
  '- loop4.budget_kind: "total" for a trip budget; "per_person" for "$1,500 per person" / "each" / "pp" (budget_usd = that amount per person, not multiplied); "per_night" for "$300 a night" (budget_usd = null: it is not a trip budget); "none" if no budget. budget_said = the words as written ("$1,500 per person"), or null.',
  '- loop4.soft_must_haves: the must_haves items said softly ("a kitchen would be nice") or guessed ("with our dog" → pets). Items said plainly ("we need parking") are not listed here.',
  '- "two rooms" / "separate rooms": an unchecked_wishes item when the party fits one room.',
];

// ---- Loop 7a: multi-city (decision #52) -----------------------------------------
const multiCitySchema = (_cities: string[]) => ({
  type: 'object', additionalProperties: false, required: ['cities', 'itinerary'],
  properties: {
    // Decision #58: the meaning lives in these descriptions and MULTI_CITY_RULES, not in code. Trip model P5: the way
    // between cities and the trip's shape are one string of tokens (the P0 grammar guard allows no new property).
    cities: {
      type: 'array', description: 'Stops of a trip to 2+ cities, in visiting order (first = destination.city). [] for one city.',
      items: { type: 'object', additionalProperties: false, required: ['city', 'nights'], properties: {
        city: { type: 'string' },
        nights: { type: 'integer', description: 'Nights there if said. Full days count as nights incl. arrival: "3 full days in Lisbon, a transition day, 2 full days in Porto" = 4 and 3. -1 if not said.' },
      } },
    },
    itinerary: { type: 'string' },
  },
});
export const MULTI_CITY_RULES = [
  '- multi_city.cities: a trip to 2+ destinations ("Lisbon and Rome", "4 nights in Lisbon then 3 in Rome"): every city in order (a key below or its English name), nights if said.',
  '- multi_city.itinerary: tokens joined by ";", "" when none applies. "by=flight" ("fly to Porto"), "by=ground" (train, bus, car) or "by=self" (their own way): between the cities, only if said, never guessed; one per hop in order when they differ ("by=ground;by=flight"). "one_way": no flight back. "no_flights": hotels only, no flight there. "end=<city>": the trip ends in a city that is not a stop. "own=<city>": they already have a place to stay there (no hotel searched), once per city.',
];

// ---- Loop 10 (R63, decisions #57/#58): the traveler's own limits ---------------
// P0 (rev 00024, "compiled grammar is too large"): prefs is a short LIST of
// {name, value, said} instead of 19 fixed properties, so the grammar stays small.
// fromWire() (lib/intake/index.ts) turns it back into the object the code reads.
// Only prefs the traveler spoke to are listed; value is text ("10", "1.25",
// "true", "alfama", "no"), parsed and bounded on the server.
export const PREF_NAMES = ['walk', 'stay', 'area', 'stops', 'journey', 'layover', 'any_hour', 'reviews', 'checked_bag', 'short_connections', 'upgrade', 'seats'];
const PREFS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object', additionalProperties: false, required: ['name', 'value', 'said'],
    properties: { name: { type: 'string', enum: PREF_NAMES }, value: { type: 'string' }, said: { type: 'string' } },
  },
};
export const PREFS_RULES = [
  '- prefs: one item per limit the traveler spoke to, {name, value (never "" except for short_connections), said: their words ≤ 40 chars}; none → []. walk: minutes on foot from the stay they would accept ("very walkable" ≈ 10, "walkable" ≈ 15, "happy to walk 20 min" = 20; 5–45). stay: minutes from the stay to the center. area: one of the city\'s areas below. stops: max stops (0–2); a nonstop wish is the nonstop_only toggle, never stops 0. journey: max journey as × the fastest (e.g. 1.25). layover: max connection minutes. any_hour: "true" if any flight hour is fine. reviews: min review score /10. checked_bag: "yes" or "no" (carry-on only). short_connections: they ask for connections under 60 min (value ""). upgrade: "true" when their words or budget suggest they would pay more for a better flight seat (e.g. "luxury", "premium", "comfortable flight", "business if worth it", "upgrade if it\'s not crazy", a generous budget for a long flight); not when they want the cheapest. seats: "choose" when they want to pick their seats (to sit together, a window or aisle), "any" when any seat is fine.',
  '- walkable for walking: "read" when asked plainly ("walkable", "walkable hotel", "very walkable", "within walking distance", "walk everywhere"); "soft" with soft wording ("ideally walkable", "walkable if possible"); "inferred" only for indirect wording ("we love walking", "walkable neighborhoods"). "city center", "the center", "downtown" as the place to be near is anchor.',
  '- prefs, hotel_class, dates.window_*, toggle strength, loop4 times: interpret their meaning for this trip ("affordable luxury" ≈ 4★), never word maps.',
];

// ---- AI pages phase 2 (AQ1–AQ6): the questions worth asking --------------------
// The model picks up to 3 question types and words them; the answers are our
// fixed answer sets per type (src/intake/parse.js aiQuestions), so the code can apply them.
export const QUESTION_IDS = ['dates', 'travelers', 'children_ages', 'nights_split', 'between', 'budget', 'walk', 'connections', 'cabin', 'hotel_class', 'seats'];
// Kamal: "ask if user wants the price of the fare with seat selection". When to ask is Claude's call (#57, #58).
const QUESTIONS_SCHEMA = {
  type: 'array',
  items: { type: 'object', additionalProperties: false, required: ['id', 'ask', 'ask_as'], properties: {
    id: { type: 'string', enum: QUESTION_IDS, description: 'seats: whether they want to choose seats (often extra on basic fares); ask when it matters, e.g. a couple or family who will want to sit together, or a long flight, and seats are not in prefs.' },
    ask: { type: 'string' },
    // ASK-1/STUCK-1: popup or chat, the AI's call per question (the shared meaning; a live reading proved the room, 2026-12-07).
    ask_as: { type: 'string', enum: [...ASK_AS], description: ASK_AS_DESC },
  } },
};
export const QUESTIONS_RULES = [
  '- questions: up to 3 things worth asking this traveler before we search: only what matters for this trip and is not clear from the text; [] when nothing is. id = the type; ask = one short question in their terms (as few words as possible, #106), ≤ 90 chars, no numbers they did not write. children_ages when children are named without ages. We ask for missing places and dates ourselves.',
];

export function readingSchema(places: any) {
  const cities = Object.keys(places.cities);
  // "Not said" without a union: enums gain "none", strings use "", numbers -1 (see the top of this file).
  const orNone = (values: string[]) => ({ type: 'string', enum: [...values, 'none'] });
  const str = { type: 'string' };
  const int = { type: 'integer' };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['origin', 'destination', 'other_places', 'dates', 'travelers', 'budget_usd', 'cabin', 'anchor', 'walkable', 'toggles', 'must_haves', 'hotel_class', 'unchecked_wishes', 'loop4', 'multi_city', 'prefs', 'questions'],
    properties: {
      origin: { type: 'object', additionalProperties: false, required: ['city', 'mark'], properties: { city: str, mark: MARK } }, // a city key below, or "none"
      destination: {
        type: 'object', additionalProperties: false, required: ['city', 'ambiguous', 'mark'],
        properties: { city: str, ambiguous: str, mark: MARK }, // city key / ambiguous key, or "none"
      },
      other_places: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['name', 'role'], properties: { name: { type: 'string' }, role: { type: 'string', enum: ['origin', 'destination'] } } },
      },
      dates: {
        type: 'object', additionalProperties: false, required: ['start', 'end', 'nights', 'window_start', 'window_end', 'window_quote'],
        properties: {
          start: str, end: str, nights: int,
          // dates-fix §1: a rough window as real dates; "" = none (plain strings: no unions).
          window_start: str, window_end: str, window_quote: str,
        },
      },
      travelers: {
        type: 'object', additionalProperties: false, required: ['adults', 'children_ages', 'mark'],
        properties: { adults: int, children_ages: { type: 'array', items: int }, mark: MARK },
      },
      budget_usd: int,
      // AC34: null when the text names no cabin (economy is then our default).
      cabin: orNone(['economy', 'premium_economy', 'business', 'first']),
      // Phase 2 (AQ4): flat, not an {said, walkable} object (fromWire() rebuilds it).
      anchor: str, walkable: TOGGLE,
      toggles: {
        type: 'object', additionalProperties: false,
        required: ['nonstop_only', 'no_overnight', 'checked_bags', 'free_cancellation_only', 'separate_beds'],
        properties: { nonstop_only: TOGGLE, no_overnight: TOGGLE, checked_bags: TOGGLE, free_cancellation_only: TOGGLE, separate_beds: TOGGLE },
      },
      must_haves: { type: 'array', items: { type: 'string', enum: ['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast'] } },
      // Loop 1 (R16): the stay's class. min_stars null = no class asked; budget true = a cheap/basic stay.
      hotel_class: {
        type: 'object', additionalProperties: false, required: ['min_stars', 'budget', 'mark', 'said'],
        properties: {
          min_stars: { type: 'integer', enum: [-1, 1, 2, 3, 4, 5] }, budget: { type: 'boolean' }, mark: { type: 'string', enum: ['read', 'soft', 'inferred', 'default'] },
          said: str,
        },
      },
      // Loop 1 (R17): wishes no other field covers, quoted as written ("boutique", "quiet").
      unchecked_wishes: { type: 'array', items: { type: 'string' } },
      // Loop 4 (R25–R27), one block so it merges cleanly: flight times, budget forms, soft must-haves.
      loop4: LOOP4_SCHEMA,
      // Loop 7a (decision #52): cities in visiting order, and how to travel between them.
      multi_city: multiCitySchema(cities),
      // Loop 10 (R63): the traveler's own limits, with their words.
      prefs: PREFS_SCHEMA,
      // AI pages phase 2 (AQ1–AQ4): what to ask on Check your trip, in the traveler's terms.
      questions: QUESTIONS_SCHEMA,
    },
  };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The next time each month comes after today, as a calendar fact (READ-1, 2026-11-22). The reading runs
 * without thinking (it took ~6 s of the ~7.5 s), and without it Haiku wrote a past year for ~1 reading in 4
 * ("early October" → 2026-10 on 2026-11-22), which fails the date checks. The traveler's words are still read
 * by the model (#57); this only says which year each month falls in.
 */
export function calendarLine(today: string): string {
  const [y, m] = today.split('-').map(Number);
  const parts: string[] = [];
  for (let k = 1; k <= 12; k++) {
    const mm = ((m - 1 + k) % 12) + 1; // the months after this one, ending with this month
    parts.push(mm === m ? `${MONTH_NAMES[mm - 1]}: ${y} after ${today}, else ${y + 1}` : `${MONTH_NAMES[mm - 1]} ${mm > m ? y : y + 1}`);
  }
  return `The next time each month comes (every date you write is after today): ${parts.join(', ')}.`;
}

export function systemPrompt(places: any, today: string): string {
  const cities = Object.entries(places.cities).filter(([, c]: any) => !c.learned).map(([k, c]: any) => `${k} = ${c.name}${c.anchor ? ` (neighborhoods: ${[c.anchor, ...(c.anchor_aliases || [])].join(', ')})` : ''}${c.areas ? `; areas: ${Object.values(c.areas).map((a: any) => a.name).join(', ')}` : ''}`).join('\n');
  return [
    'You read a traveler\'s trip description into a structured brief for Itinera, a travel planner. Today is ' + today + '.',
    calendarLine(today),
    'Rules:',
    '- "Not said" is never null: use "none" for a choice, "" for text and -1 for a number (a child\'s age not given: -1).',
    '- Only report what the text says or clearly implies. Never invent dates, people, budgets or places.',
    '- mark "read" = stated in the text; "inferred" = a reasonable guess from the words (e.g. "with my wife" → 2 adults); "default" = not mentioned.',
    '- origin.city / destination.city: a city key below when the city is in the list; for any other real place to fly to and stay in (city, town, island, resort or park area), its usual English name in Title Case as they named it ("Istanbul", "Aruba"); "none" when not said. One too broad for one airport ("Italy") goes in other_places with its role. Every destination beyond the first also goes in other_places (or destination plus other_places). Never drop a place silently.',
    '- Names may be typed in lower case ("lisbon and rome", "seattle to istanbul"): a place is still a place. Places in other_places are in Title Case ("Rome").',
    '- "Portland" alone is ambiguous: destination.ambiguous = "portland", city = null.',
    '- dates: exact dates as YYYY-MM-DD (the next future occurrence), with end = return date; or else a rough window as real dates: window_start and window_end (YYYY-MM-DD) and window_quote (the phrase as typed, without "in" or "sometime in"). early = days 1–10, mid = 10–20, late = 20 to the month\'s end, a bare month = the whole month; two parts joined by or / to / through / and ("late February or early March") make one window from the first\'s start to the second\'s end; the year is the next one whose window ends after today. "" for each when not said. nights if given ("a week away" = 7, the days away; #101), else -1.',
    '- toggles: "read" only when they rule everything else out in so many words ("nonstop only", "only nonstop flights", "no overnight flights", "must be nonstop"); "soft" if they asked for it with soft wording in the same phrase, wanting it where it exists but still taking the rest ("nonstop if possible", "nonstop wherever there is one", "nonstop where we can", "as few stops as possible", "ideally no red-eyes", "would be nice to have free cancellation", "we prefer…", "if we can"): a soft wish orders and filters what exists, it never leaves them with nothing; "inferred" for indirect wording ("hate red-eyes" → no_overnight inferred; "we hate connections" alone → nonstop_only inferred); otherwise "off". The same values apply to walkable. checked_bags = a checked bag for each traveler (carry-on only is "off").',
    '- anchor: the neighborhood or landmark they want to be near, as written. For walkable, see the walking rule below.',
    '- travelers: "for two" / "for 2" … "for six" (not "for 2 nights") = that many adults, mark "read", unless children are named.',
    '- budget_usd: the budget in US dollars if stated, as said: a trip total, or a per-person amount as it is (never multiplied; see loop4.budget_kind), else null.',
    '- cabin: the cabin they will fly: economy, premium_economy ("premium economy", "prem econ", "PE", "economy plus"), business ("business class", "flying business", "lie-flat", not "a business trip"), first ("first class" flights); null if not stated. A maybe ("business if it\'s not crazy") is the upgrade pref, not the cabin.',
    '- hotel_class: "N-star", "N★", "N star or better" → min_stars N, mark "read". "luxury", "upscale", "high-end", "fancy" → min_stars 4, mark "inferred". A cheap, budget or basic stay ("a cheap hotel", not "a budget of $2k") → budget true, min_stars null, mark "read". Nothing said → min_stars null, budget false, mark "default". mark "soft" when said softly ("ideally a 4-star hotel"). said = the traveler\'s word for the class ("luxury", "5-star"), or null. Read obvious typos ("Hatel" = hotel).',
    '- unchecked_wishes: every other wish about the trip that no field above covers (e.g. "boutique", "quiet", "rooftop pool", "sea view", "near the beach"), each quoted as the traveler wrote it, a few words at most. Never repeat something another field already holds (places, dates, people, budget, cabin, anchor, toggles, must-haves, hotel class). Empty if none.',
    ...LOOP4_RULES,
    ...MULTI_CITY_RULES,
    ...PREFS_RULES,
    ...QUESTIONS_RULES,
    'Cities we have (use the key; any other real place by its name):',
    cities,
  ].join('\n');
}
