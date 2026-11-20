// The JSON the intake model must return (structured outputs: every object
// closed, every field required; null where it doesn't apply). City fields are
// enums of the cities we can search, so the model can't invent an airport.

const MARK = { type: 'string', enum: ['read', 'inferred', 'default'] };
// 'soft' = asked for with soft wording ("nonstop if possible"): read, but set aside if nothing passes (R22).
const TOGGLE = { type: 'string', enum: ['off', 'read', 'soft', 'inferred'] };

export function readingSchema(places: any) {
  const cities = Object.keys(places.cities);
  const nullable = (t: any) => ({ anyOf: [t, { type: 'null' }] });
  return {
    type: 'object',
    additionalProperties: false,
    required: ['origin', 'destination', 'other_places', 'dates', 'travelers', 'budget_usd', 'cabin', 'anchor', 'toggles', 'must_haves', 'hotel_class', 'unchecked_wishes'],
    properties: {
      origin: { type: 'object', additionalProperties: false, required: ['city', 'mark'], properties: { city: nullable({ type: 'string', enum: cities }), mark: MARK } },
      destination: {
        type: 'object', additionalProperties: false, required: ['city', 'ambiguous', 'mark'],
        properties: { city: nullable({ type: 'string', enum: cities }), ambiguous: nullable({ type: 'string', enum: Object.keys(places.ambiguous) }), mark: MARK },
      },
      other_places: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['name', 'role'], properties: { name: { type: 'string' }, role: { type: 'string', enum: ['origin', 'destination'] } } },
      },
      dates: {
        type: 'object', additionalProperties: false, required: ['start', 'end', 'nights', 'window_month', 'window_part'],
        properties: {
          start: nullable({ type: 'string' }), end: nullable({ type: 'string' }), nights: nullable({ type: 'integer' }),
          window_month: nullable({ type: 'integer' }), window_part: nullable({ type: 'string', enum: ['early', 'mid', 'late'] }),
        },
      },
      travelers: {
        type: 'object', additionalProperties: false, required: ['adults', 'children_ages', 'mark'],
        properties: { adults: nullable({ type: 'integer' }), children_ages: { type: 'array', items: nullable({ type: 'integer' }) }, mark: MARK },
      },
      budget_usd: nullable({ type: 'integer' }),
      // AC34: null when the text names no cabin (economy is then our default).
      cabin: nullable({ type: 'string', enum: ['economy', 'premium_economy', 'business', 'first'] }),
      anchor: { type: 'object', additionalProperties: false, required: ['said', 'walkable'], properties: { said: nullable({ type: 'string' }), walkable: TOGGLE } },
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
          min_stars: nullable({ type: 'integer', enum: [1, 2, 3, 4, 5] }), budget: { type: 'boolean' }, mark: MARK,
          soft: { type: 'boolean' }, said: nullable({ type: 'string' }),
        },
      },
      // Loop 1 (R17): wishes no other field covers, quoted as written ("boutique", "quiet").
      unchecked_wishes: { type: 'array', items: { type: 'string' } },
    },
  };
}

export function systemPrompt(places: any, today: string): string {
  const cities = Object.entries(places.cities).map(([k, c]: any) => `${k} = ${c.name}${c.anchor ? ` (neighborhoods: ${[c.anchor, ...(c.anchor_aliases || [])].join(', ')})` : ''}`).join('\n');
  return [
    'You read a traveler\'s trip description into a structured brief for Itinera, a travel planner. Today is ' + today + '.',
    'Rules:',
    '- Only report what the text says or clearly implies. Never invent dates, people, budgets or places.',
    '- mark "read" = stated in the text; "inferred" = a reasonable guess from the words (e.g. "with my wife" → 2 adults); "default" = not mentioned.',
    '- origin.city / destination.city must be one of the city keys below, or null. A place the text names that is not in the list goes in other_places with its role, never silently dropped. Every destination beyond the first also goes in other_places (or destination plus other_places).',
    '- Names may be typed in lower case ("lisbon and rome", "seattle to rome"): a place is still a place. Put every second or unknown place in other_places, in Title Case ("Rome").',
    '- "Portland" alone is ambiguous: destination.ambiguous = "portland", city = null.',
    '- dates: exact dates as YYYY-MM-DD (the next future occurrence), with end = return date; or a month window (window_month 1–12, window_part early/mid/late or null) plus nights if given; "a week" = 7 nights.',
    '- toggles: "read" only if the traveler asked for it in so many words ("nonstop only", "no overnight flights"); "soft" if they asked for it with soft wording in the same phrase ("nonstop if possible", "ideally no red-eyes", "would be nice to have free cancellation", "we prefer…", "if we can"); "inferred" for indirect wording ("hate red-eyes" → no_overnight inferred); otherwise "off". The same values apply to anchor.walkable.',
    '- anchor.said: the neighborhood or landmark they want to be near, as written; walkable "read"/"inferred" if they want to walk there.',
    '- travelers: "for two" / "for 2" … "for six" (not "for 2 nights") = that many adults, mark "read", unless children are named.',
    '- budget_usd: the total budget in US dollars if stated, else null.',
    '- cabin: the cabin class the traveler asks for or prefers: economy, premium_economy (also "premium economy", "prem econ", "PE", "economy plus"), business ("business class", "flying business", not "a business trip"), first ("first class" flights); null if not stated.',
    '- hotel_class: "N-star", "N★", "N star or better" → min_stars N, mark "read". "luxury", "upscale", "high-end", "fancy" → min_stars 4, mark "inferred". A cheap, budget or basic stay ("a cheap hotel", not "a budget of $2k") → budget true, min_stars null, mark "read". Nothing said → min_stars null, budget false, mark "default". soft true when said softly ("ideally a 4-star hotel"). said = the traveler\'s word for the class ("luxury", "5-star"), or null. Read obvious typos ("Hatel" = hotel).',
    '- unchecked_wishes: every other wish about the trip that no field above covers (e.g. "boutique", "quiet", "rooftop pool", "sea view", "near the beach"), each quoted as the traveler wrote it, a few words at most. Never repeat something another field already holds (places, dates, people, budget, cabin, anchor, toggles, must-haves, hotel class). Empty if none.',
    'Cities you can use:',
    cities,
  ].join('\n');
}
