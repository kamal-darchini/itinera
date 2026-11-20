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

const MARK = { type: 'string', enum: ['read', 'inferred', 'default'] };
// 'soft' = asked for with soft wording ("nonstop if possible"): read, but set aside if nothing passes (R22).
const TOGGLE = { type: 'string', enum: ['off', 'read', 'soft', 'inferred'] };

// ---- Loop 4 (spec R25–R27) ----------------------------------------------------
// HH:MM is checked in code (applyLoop4Reading), so the schema needs no regex support.
const TIME = { type: 'string' }; // "" = no time
const LOOP4_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['depart_after', 'arrive_before', 'budget_kind', 'budget_said', 'soft_must_haves'],
  properties: {
    depart_after: { type: 'object', additionalProperties: false, required: ['time', 'strength'], properties: { time: TIME, strength: TOGGLE } },
    arrive_before: { type: 'object', additionalProperties: false, required: ['time', 'strength'], properties: { time: TIME, strength: TOGGLE } },
    budget_kind: { type: 'string', enum: ['none', 'total', 'per_person', 'per_night'] },
    budget_said: { type: 'string' }, // "" = not said
    soft_must_haves: { type: 'array', items: { type: 'string', enum: ['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast'] } },
  },
};
export const LOOP4_RULES = [
  '- loop4.depart_after / arrive_before: a time the outbound and return flights must leave after / arrive before, as HH:MM 24 h ("leave after 10am" → 10:00, "back by 6pm" → 18:00, "no flights before 8am" → depart_after 08:00). strength as for toggles: "read", "soft" ("ideally leave after 9"), "inferred" ("no early flights" → depart_after 08:00), or "off" with time null.',
  '- loop4.budget_kind: "total" for a trip budget; "per_person" for "$1,500 per person" / "each" / "pp" (budget_usd = that amount per person, not multiplied); "per_night" for "$300 a night" (budget_usd = null: it is not a trip budget); "none" if no budget. budget_said = the words as written ("$1,500 per person"), or null.',
  '- loop4.soft_must_haves: the must_haves items said softly ("a kitchen would be nice") or guessed ("with our dog" → pets). Items said plainly ("we need parking") are not listed here.',
  '- "two rooms" / "separate rooms": an unchecked_wishes item when the party fits one room.',
];

// ---- Loop 7a: multi-city (decision #52) -----------------------------------------
const multiCitySchema = (cities: string[]) => ({
  type: 'object', additionalProperties: false, required: ['cities', 'between_mode', 'between_said'],
  properties: {
    // Decision #58: the meaning lives in these descriptions, not in code.
    cities: {
      type: 'array', description: 'Every destination city of a trip that visits more than one, in the order the traveler will visit them (the first is destination.city). Empty for a one-city trip.',
      items: { type: 'object', additionalProperties: false, required: ['city', 'nights'], properties: {
        city: { type: 'string', enum: cities },
        nights: { type: 'integer', description: 'Nights in this city if the traveler said or clearly implied them ("4 nights in Lisbon and 3 in Porto", "Lisbon (4 nights)"); -1 if not said.' },
      } },
    },
    between_mode: { type: 'string', enum: ['none', 'flight', 'ground', 'self'], description: 'How they get from one city to the next, only if the text says it: flight ("fly to Porto", "a flight between them"), ground (train, bus, drive, car), self ("we\'ll make our own way"). "none" when not said: never guess.' },
    between_said: { type: 'string', description: 'The words that said how, as written; "" if not said.' },
  },
});
export const MULTI_CITY_RULES = [
  '- multi_city.cities: when the trip visits two or more destinations in order ("Lisbon and Rome", "4 nights in Lisbon then 3 in Rome"), every destination city from the list below, in visiting order, the first being destination.city, with its nights if said (else null). A single-destination trip: an empty list. A destination not in the list still goes in other_places.',
  '- multi_city.between_mode: how they get between the cities, only if the text says it: "fly to Porto", "a flight between them" → flight; "train", "bus", "drive", "by car", "rent a car" → ground; "we\'ll make our own way" → self; otherwise "none". Never guess. between_said = those words as written, or null.',
];

// ---- Loop 10 (R63, decisions #57/#58): the traveler's own limits ---------------
// Plain types only: -1 / "" / false = not said. Each value comes with the words it came from.
const n = (d: string) => ({ type: 'integer', description: d });
const q = { type: 'string' }; // the traveler's words (≤ 40 chars) or ""
const PREFS_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['walk_max_min', 'walk_said', 'stay_max_min', 'stay_said', 'area', 'area_said', 'max_stops', 'stops_said', 'journey_ratio', 'journey_said',
    'max_layover_min', 'layover_said', 'any_hour', 'times_said', 'min_review', 'review_said', 'checked_bag', 'bags_said', 'short_connections_said'],
  properties: {
    // R61 (Engineer C): the walk limit; the walk check lives in checks.js (walkLimit).
    walk_max_min: n('Minutes on foot from the stay the traveler would accept; -1 if not said.'), walk_said: q,
    stay_max_min: n('max min stay→center'), stay_said: q,
    area: { type: 'string', description: 'a listed area to stay near' }, area_said: q,
    max_stops: n('max stops'), stops_said: q,
    journey_ratio: { type: 'number', description: 'max journey × fastest' }, journey_said: q,
    max_layover_min: n('max connection min'), layover_said: q,
    any_hour: { type: 'boolean', description: 'any hour ok' }, times_said: q,
    min_review: { type: 'number', description: 'min review /10' }, review_said: q,
    checked_bag: { type: 'string', enum: ['', 'yes', 'no'], description: 'no = carry-on only' }, bags_said: q,
    short_connections_said: q,
  },
};
export const PREFS_RULES = [
  '- prefs.walk_max_min: how many minutes on foot from the stay the traveler would accept to where they want to be: "very walkable" ≈ 10, "walkable" or "within walking distance" ≈ 15, "happy to walk 20 min" = 20; between 5 and 45; -1 if they say nothing about walking. prefs.walk_said = their words about walking as written ("very walkable"), or "".',
  '- anchor.walkable for walking: "read" when asked plainly ("walkable", "walkable hotel", "very walkable", "within walking distance", "walk everywhere"); "soft" with soft wording ("ideally walkable", "walkable if possible"); "inferred" only for indirect wording ("we love walking", "walkable neighborhoods"). "city center", "the center", "downtown" as the place to be near is anchor.said.',
  '- prefs, hotel_class, dates.window_*, toggle strength, loop4 times: interpret their meaning for this trip ("affordable luxury" ≈ 4★), never word maps. Each pref needs its *_said quote, else -1/""/false. short_connections_said: connections under 60 min asked.',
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
    required: ['origin', 'destination', 'other_places', 'dates', 'travelers', 'budget_usd', 'cabin', 'anchor', 'toggles', 'must_haves', 'hotel_class', 'unchecked_wishes', 'loop4', 'multi_city', 'prefs'],
    properties: {
      origin: { type: 'object', additionalProperties: false, required: ['city', 'mark'], properties: { city: orNone(cities), mark: MARK } },
      destination: {
        type: 'object', additionalProperties: false, required: ['city', 'ambiguous', 'mark'],
        properties: { city: orNone(cities), ambiguous: orNone(Object.keys(places.ambiguous)), mark: MARK },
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
      anchor: { type: 'object', additionalProperties: false, required: ['said', 'walkable'], properties: { said: str, walkable: TOGGLE } },
      toggles: {
        type: 'object', additionalProperties: false,
        required: ['nonstop_only', 'no_overnight', 'checked_bags', 'free_cancellation_only', 'separate_beds'],
        properties: { nonstop_only: TOGGLE, no_overnight: TOGGLE, checked_bags: TOGGLE, free_cancellation_only: TOGGLE, separate_beds: TOGGLE },
      },
      must_haves: { type: 'array', items: { type: 'string', enum: ['parking', 'pets', 'crib', 'accessibility', 'kitchen', 'ac', 'breakfast'] } },
      // Loop 1 (R16): the stay's class. min_stars null = no class asked; budget true = a cheap/basic stay.
      hotel_class: {
        type: 'object', additionalProperties: false, required: ['min_stars', 'budget', 'mark', 'soft', 'said'],
        properties: {
          min_stars: { type: 'integer', enum: [-1, 1, 2, 3, 4, 5] }, budget: { type: 'boolean' }, mark: MARK,
          soft: { type: 'boolean' }, said: str,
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
    },
  };
}

export function systemPrompt(places: any, today: string): string {
  const cities = Object.entries(places.cities).map(([k, c]: any) => `${k} = ${c.name}${c.anchor ? ` (neighborhoods: ${[c.anchor, ...(c.anchor_aliases || [])].join(', ')})` : ''}${c.areas ? `; areas: ${Object.values(c.areas).map((a: any) => a.name).join(', ')}` : ''}`).join('\n');
  return [
    'You read a traveler\'s trip description into a structured brief for Itinera, a travel planner. Today is ' + today + '.',
    'Rules:',
    '- "Not said" is never null: use "none" for a choice, "" for text and -1 for a number (a child\'s age not given: -1).',
    '- Only report what the text says or clearly implies. Never invent dates, people, budgets or places.',
    '- mark "read" = stated in the text; "inferred" = a reasonable guess from the words (e.g. "with my wife" → 2 adults); "default" = not mentioned.',
    '- origin.city / destination.city must be one of the city keys below, or null. A place the text names that is not in the list goes in other_places with its role, never silently dropped. Every destination beyond the first also goes in other_places (or destination plus other_places).',
    '- Names may be typed in lower case ("lisbon and rome", "seattle to rome"): a place is still a place. Put every second or unknown place in other_places, in Title Case ("Rome").',
    '- "Portland" alone is ambiguous: destination.ambiguous = "portland", city = null.',
    '- dates: exact dates as YYYY-MM-DD (the next future occurrence), with end = return date; or else a rough window as real dates: window_start and window_end (YYYY-MM-DD) and window_quote (the phrase as typed, without "in" or "sometime in"). early = days 1–10, mid = 10–20, late = 20 to the month\'s end, a bare month = the whole month; two parts joined by or / to / through / and ("late February or early March") make one window from the first\'s start to the second\'s end; the year is the next one whose window ends after today. "" for each when not said. nights if given ("a week" = 7), else -1.',
    '- toggles: "read" only if the traveler asked for it in so many words ("nonstop only", "no overnight flights"); "soft" if they asked for it with soft wording in the same phrase ("nonstop if possible", "ideally no red-eyes", "would be nice to have free cancellation", "we prefer…", "if we can"); "inferred" for indirect wording ("hate red-eyes" → no_overnight inferred); otherwise "off". The same values apply to anchor.walkable.',
    '- anchor.said: the neighborhood or landmark they want to be near, as written; walkable "read"/"inferred" if they want to walk there.',
    '- travelers: "for two" / "for 2" … "for six" (not "for 2 nights") = that many adults, mark "read", unless children are named.',
    '- budget_usd: the total budget in US dollars if stated, else null.',
    '- cabin: the cabin class the traveler asks for or prefers: economy, premium_economy (also "premium economy", "prem econ", "PE", "economy plus"), business ("business class", "flying business", not "a business trip"), first ("first class" flights); null if not stated.',
    '- hotel_class: "N-star", "N★", "N star or better" → min_stars N, mark "read". "luxury", "upscale", "high-end", "fancy" → min_stars 4, mark "inferred". A cheap, budget or basic stay ("a cheap hotel", not "a budget of $2k") → budget true, min_stars null, mark "read". Nothing said → min_stars null, budget false, mark "default". soft true when said softly ("ideally a 4-star hotel"). said = the traveler\'s word for the class ("luxury", "5-star"), or null. Read obvious typos ("Hatel" = hotel).',
    '- unchecked_wishes: every other wish about the trip that no field above covers (e.g. "boutique", "quiet", "rooftop pool", "sea view", "near the beach"), each quoted as the traveler wrote it, a few words at most. Never repeat something another field already holds (places, dates, people, budget, cabin, anchor, toggles, must-haves, hotel class). Empty if none.',
    ...LOOP4_RULES,
    ...MULTI_CITY_RULES,
    ...PREFS_RULES,
    'Cities you can use:',
    cities,
  ].join('\n');
}
