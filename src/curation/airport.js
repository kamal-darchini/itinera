// NOAIR-1 (Kamal: "if a location traveler searches does not have an airport, find the closest airport, ask traveler if
// that airport works, but keep the hotel in the city/location the traveler requested").
//
// The place lookup (lib/places-learned.ts) says, for a place we learn, whether it has an airport of its own; when it has
// none it keeps the AI's closest practical airport (city.airport, the first option), its ground time and up to 2 others
// (city.no_airport.options). Here, shared by the page and the server:
//
//   groundText(o)                     "about 1h 15m by train" (the AI's estimate; '' when none was given)
//   airportQuestion(brief, places)    the trip check's question before any search: Yes / Another airport, then the others
//   airportChoice(brief, places, o)   the gateway for the airport picked (flights only; hotels stay in the place asked)
//   findAirport(brief, places, airports, words)   an airport named in words (code or city), within reach, or null
//   placeTransfer(brief, places, code)            the plan's one line: "Pisa → Cinque Terre, about 1h 15m by train"
//
// One destination for now: a 2-city trip keeps each city's closest airport (said on the plan's transfer line).

import { placeGateway, groundOf, GATEWAY_MAX_KM, kmApart } from './prefs.js';

const AP_MODE_WORDS = { train: 'by train', bus: 'by bus', car: 'by car', ferry: 'by ferry' };

/** "1h 15m", "45 min", "2h". */
export function fmtGround(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}
/** The AI's ground estimate in words: "about 1h 15m by train"; '' when it gave none. */
export function groundText(o) {
  const g = groundOf(o);
  return g.minutes ? `about ${fmtGround(g.minutes)}${g.mode ? ` ${AP_MODE_WORDS[g.mode]}` : ''}` : '';
}

/** The place's airports when it has none of its own (the AI's pick first), else null. One destination only. */
export function placeAirportsOf(brief, places) {
  if (!brief || !brief.destination || (Array.isArray(brief.cities) && brief.cities.length > 1)) return null;
  const key = brief.destination.value;
  const city = key && places && places.cities ? places.cities[key] : null;
  const opts = city && city.no_airport && Array.isArray(city.no_airport.options) ? city.no_airport.options : [];
  return opts.length ? { key, city, options: opts } : null;
}

/** The gateway for one of the place's airports (or an airport found by words): flights go there, hotels stay put. */
export function airportChoice(brief, places, o) {
  const p = placeAirportsOf(brief, places);
  if (!p || !o) return null;
  return placeGateway({ ...o, for: p.key }, places, p.key);
}

const apLabel = (o) => `${o.city} (${o.airport})`;

/**
 * The trip check's airport question (before any search). Settled once an airport is chosen (by a tap, a typed answer
 * through the chat, or the chat's change); "Another airport" opens the second step with the AI's others. null = none.
 */
export function airportQuestion(brief, places) {
  const p = placeAirportsOf(brief, places);
  if (!p || placeGateway(brief.gateway, places, p.key)) return null;
  const done = brief.ai_answered || [];
  const [first, ...others] = p.options;
  const pick = (o, text) => ({ label: text, value: { set: [['flight_airport', { ...o, for: p.key }]] } });
  if (!brief.airport_other && !done.includes('airport')) {
    const g = groundText(first);
    return {
      id: 'ai:airport', ai: 'airport', kind: 'choice',
      text: `${p.city.name} has no airport. The closest practical one is ${apLabel(first)}${g ? `, ${g}` : ''}. Search flights to ${first.city}?`,
      options: [pick(first, 'Yes'), { label: 'Another airport', value: { set: [['airport_other', true]] } }],
    };
  }
  if (done.includes('airport_alt')) return null;
  const said = others.map((o) => `${apLabel(o)}${groundText(o) ? `, ${groundText(o)}` : ''}`);
  return {
    id: 'ai:airport_alt', ai: 'airport_alt', kind: 'choice',
    text: said.length ? `Which airport? ${said.join('; ')}. Or type another.` : `Which airport would you like to fly into? Type its name, or keep ${first.city}.`,
    options: [...others.map((o) => pick(o, apLabel(o))), pick(first, `${apLabel(first)} after all`)],
  };
}

const apNorm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * An airport the traveler named (its code or its city) for a place with none of its own: one of the AI's options first,
 * then any airport we know within reach of the place (GATEWAY_MAX_KM). null when none matches (the chat asks again).
 */
export function findAirport(brief, places, airports, words) {
  const p = placeAirportsOf(brief, places);
  const w = apNorm(words);
  if (!p || !w) return null;
  const code = /^[a-z]{3}$/.test(w) ? w.toUpperCase() : '';
  const hit = p.options.find((o) => o.airport === code || apNorm(o.city) === w || apNorm(apLabel(o)) === w);
  if (hit) return airportChoice(brief, places, hit);
  const near = (a) => a && Number.isFinite(a.lat) && kmApart(a.lat, a.lng, p.city.anchor_lat, p.city.anchor_lng) <= GATEWAY_MAX_KM;
  const known = Object.entries(airports || {}).filter(([c, a]) => /^[A-Z]{3}$/.test(c) && near(a) && (c === code || apNorm(a.city) === w));
  if (known.length !== 1) return null; // none, or a city with several airports: the chat asks which
  const [c, a] = known[0];
  return airportChoice(brief, places, { airport: c, city: a.city, country: a.country, tz: a.tz, lat: a.lat, lng: a.lng, minutes: 0, mode: '' });
}

/**
 * The plan's transfer for a place with no airport: "Pisa (PSA) → Cinque Terre, about 1h 15m by train", the AI's estimate.
 * code = the airport the flight lands at. 2 cities: each city's own closest airport. null when the place has an airport.
 */
/** @param {any} brief @param {any} places @param {any} code @param {string|null} [cityKey] */
export function placeTransfer(brief, places, code, cityKey = null) {
  const key = cityKey || (brief && brief.destination && brief.destination.value);
  const city = key && places && places.cities ? places.cities[key] : null;
  if (!city || !city.no_airport || !Array.isArray(city.no_airport.options)) return null;
  const chosen = !cityKey ? placeGateway(brief && brief.gateway, places, key) : null;
  const o = (chosen && chosen.airport === code ? chosen : null) || city.no_airport.options.find((x) => x.airport === code);
  if (!o) return null;
  const g = groundText(o);
  return { line: `${apLabel(o)} → ${city.name}${g ? `, ${g}` : ''}`, est: Boolean(g) };
}
