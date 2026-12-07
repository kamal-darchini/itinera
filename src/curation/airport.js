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

import { placeGateway, groundOf, gatewayOf, checkGateway } from './prefs.js';
import { fmtDateRange } from './time.js';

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
  // NOAIR-3: any one-destination place (after a failed search too, or an airport the traveler named themselves).
  const one = brief && brief.destination && brief.destination.value && !(Array.isArray(brief.cities) && brief.cities.length > 1);
  const p = placeAirportsOf(brief, places) || (one ? { key: brief.destination.value } : null);
  if (!p || !o) return null;
  // NOAIR-2: a resort trip's flights may go to another airport within reach of its stay region (hotels stay there).
  const a = brief.prefs && brief.prefs.area;
  if (a && a.ai && a.spread) return checkGateway({ ...o }, [a]);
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
 * then any airport we know by that code or city (no distance rule: they named it). null when none matches (the chat asks again).
 */
export function findAirport(brief, places, airports, words) {
  const p = airportChoicesOf(brief, places, airports);
  const w = apNorm(words);
  if (!p || !w) return null;
  const code = /^[a-z]{3}$/.test(w) ? w.toUpperCase() : '';
  const hit = p.options.find((o) => o.airport === code || apNorm(o.city) === w || apNorm(apLabel(o)) === w);
  if (hit) return airportChoice(brief, places, hit);
  const known = Object.entries(airports || {}).filter(([c, a]) => /^[A-Z]{3}$/.test(c) && a && Number.isFinite(a.lat) && (c === code || apNorm(a.city) === w));
  if (known.length !== 1) return null; // none, or a city with several airports: the chat asks which
  const [c, a] = known[0];
  // NOAIR-3 (Kamal: "traveler may suggest another airport"): one they named is honored (named), checked for types only.
  return airportChoice(brief, places, { airport: c, city: a.city, country: a.country, tz: a.tz, lat: a.lat, lng: a.lng, minutes: 0, mode: '', named: true });
}

/**
 * NOAIR-3: the airports the traveler may fly into for this one-destination trip: the AI's for a place with none, the
 * ones left after "no flights", else (a failed search, or an airport they name) the place's bigger ones nearby. null for
 * a 2-city trip or a place we don't know.
 */
export function airportChoicesOf(brief, places, airports = null) {
  const p = placeAirportsOf(brief, places) || noFlightsOf(brief, places, airports);
  if (p) return p;
  const now = flightAirportOf(brief, places, airports);
  return now ? { key: now.key, city: places.cities[now.key], now, options: altAirportsOf(brief, places, airports, []), tried: [] } : null;
}

/**
 * The plan's transfer for a place with no airport: "Pisa (PSA) → Cinque Terre, about 1h 15m by train", the AI's estimate.
 * code = the airport the flight lands at. 2 cities: each city's own closest airport. null when the place has an airport.
 */
/** @param {any} brief @param {any} places @param {any} code @param {string|null} [cityKey] */
export function placeTransfer(brief, places, code, cityKey = null) {
  const key = cityKey || (brief && brief.destination && brief.destination.value);
  const city = key && places && places.cities ? places.cities[key] : null;
  if (!city) return null;
  // NOAIR-2: flights to another airport than the place's own (picked after "no flights", with the AI's ride estimate).
  const gate = !cityKey ? gatewayOf(brief, places) : null;
  if (!city.no_airport && gate && gate.airport === code && code !== city.airport && gate.minutes) return { line: `${apLabel(gate)} → ${city.name}, ${groundText(gate)}`, est: true };
  if (!city.no_airport || !Array.isArray(city.no_airport.options)) return null;
  const chosen = !cityKey ? placeGateway(brief && brief.gateway, places, key) : null;
  const o = (chosen && chosen.airport === code ? chosen : null) || city.no_airport.options.find((x) => x.airport === code);
  if (!o) return null;
  const g = groundText(o);
  return { line: `${apLabel(o)} → ${city.name}${g ? `, ${g}` : ''}`, est: Boolean(g) };
}

// ---- NOAIR-2 (Kamal, live: "could not find any plan for Seattle to Toulon, France. should have told me there are flights
// to Nice, France") ----------------------------------------------------------------------------------------------------
// The place lookup also keeps, for a place whose own airport has limited service, 1–2 bigger airports nearby
// (city.alt_airports, the AI's, checked). When a search finds no usable flight to the airport the trip flies to, the
// result says so (result.no_flights: the airports tried, the ones left) and the trip remembers the airports tried
// (brief.no_flights). The traveler is then asked, as in NOAIR-1, with code-answered buttons:
//   noFlightsQuestion(brief, places, airports)  "No flights reach Toulon (TLN) on these dates. The closest airport with
//                                               more flights is Nice (NCE), about 1h 30m by car. Search flights to Nice?"
// Yes sets the flights' airport (brief.gateway; hotels stay in the place asked) and the trip is searched again, once.
// Wherever flights land elsewhere than the place asked (this, NOAIR-1, a resort gateway), it is said plainly:
//   arrivalOf(brief, places, airports)          { airport, city, place, minutes, mode, tag, summary, book } or null

const fmtCode = (o) => `${o.city} (${o.airport})`;
/** " for May 13 – 22" (the trip's dates), or '' when it has none. */
const datesWords = (brief) => {
  const d = brief && brief.dates;
  try { return d && d.start && d.end ? ` for ${fmtDateRange(d.start, d.end)}` : ''; } catch { return ''; }
};

/** The airport this one-destination trip's flights go to: the chosen gateway, the AI's pick for a place with none, or its own. */
export function flightAirportOf(brief, places, airports = null) {
  if (!brief || !brief.destination || (Array.isArray(brief.cities) && brief.cities.length > 1)) return null;
  const key = brief.destination.value;
  const city = key && places && places.cities ? places.cities[key] : null;
  if (!city) return null;
  const gate = gatewayOf(brief, places);
  if (gate) return { ...gate, key, place: city.name, own: gate.airport === city.airport };
  if (city.no_airport && Array.isArray(city.no_airport.options) && city.no_airport.options[0]) return { ...city.no_airport.options[0], key, place: city.name, own: false };
  const ap = airports && airports[city.airport];
  return { airport: city.airport, city: (ap && ap.city) || city.name, country: city.country, tz: ap && ap.tz, lat: ap ? ap.lat : city.anchor_lat, lng: ap ? ap.lng : city.anchor_lng, minutes: 0, mode: '', key, place: city.name, own: true };
}

const fmtOpt = (o) => ({ airport: o.airport, city: o.city, country: o.country, tz: o.tz, lat: o.lat, lng: o.lng, minutes: groundOf(o).minutes, mode: groundOf(o).mode });

/** The airports this trip could fly to instead, the most useful first, less every airport already tried. */
export function altAirportsOf(brief, places, airports = null, tried = []) {
  const now = flightAirportOf(brief, places, airports);
  if (!now) return [];
  const city = places.cities[now.key];
  const ap = !city.no_airport && airports ? airports[city.airport] : null;
  const own = ap ? [{ airport: city.airport, city: ap.city || city.name, country: ap.country || city.country, tz: ap.tz, lat: ap.lat, lng: ap.lng, minutes: 0, mode: '' }] : [];
  const all = [...own, ...(city.no_airport && Array.isArray(city.no_airport.options) ? city.no_airport.options : []), ...(Array.isArray(city.alt_airports) ? city.alt_airports : [])];
  const skip = new Set([now.airport, ...tried]);
  // The server's own options after a search (brief.airport_options): the page may hold an older copy of a learned place
  // without them (live, Zaragoza: the server offered BCN and MAD, the page knew none and never asked).
  const sent = brief && Array.isArray(brief.airport_options) ? brief.airport_options : [];
  const pool = [...all, ...sent];
  const left = pool.filter((o, i) => o && !skip.has(o.airport) && pool.findIndex((x) => x && x.airport === o.airport) === i).map(fmtOpt);
  // NOAIR-3: the server's fact check (cached fares from the traveler's origin) ordered them (brief.airport_offer, codes).
  // It only orders: an airport it found no cached fare for is still offered, after the others.
  const offer = brief && Array.isArray(brief.airport_offer) ? brief.airport_offer : [];
  if (!offer.length) return left;
  const rank = (o) => { const i = offer.indexOf(o.airport); return i < 0 ? offer.length : i; };
  return left.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map((x) => x.o);
}

/** The airports a trip that found no flights may fly to (its question's options), or null. */
export function noFlightsOf(brief, places, airports = null) {
  const tried = brief && Array.isArray(brief.no_flights) ? brief.no_flights : [];
  const now = tried.length ? flightAirportOf(brief, places, airports) : null;
  if (!now || !tried.includes(now.airport)) return null;
  const options = altAirportsOf(brief, places, airports, tried);
  return options.length ? { key: now.key, city: places.cities[now.key], now, options, tried } : null;
}

/** The search's fact when no usable flight came back: the place, the airports tried and the ones left to ask about. */
export function noFlightsFact(brief, places, airports = null) {
  const now = flightAirportOf(brief, places, airports);
  if (!now) return null;
  const before = Array.isArray(brief.no_flights) ? brief.no_flights : [];
  const tried = [...new Set([...before, now.airport])].slice(0, 4);
  const label = (code) => {
    const a = code === now.airport ? now : airports && airports[code];
    return { airport: code, city: (a && a.city) || code };
  };
  return { place: now.place, tried: tried.map(label), options: altAirportsOf(brief, places, airports, tried).slice(0, 3) };
}

/** The "no plan" words when no airport near the place had flights: the airports tried, named. */
export function noFlightsText(fact) {
  if (!fact || !Array.isArray(fact.tried) || !fact.tried.length) return '';
  const names = fact.tried.map(fmtCode);
  const list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
  return `No flights reach ${list} on these dates.${fact.options && fact.options.length ? '' : ` We know no other airport near ${fact.place}; other dates may work.`}`;
}

/**
 * The question after a search with no usable flight (the trip check's component, answered by code). Its id counts the
 * airports tried, so a second "no flights" asks again. "Another airport" opens the second step with the others.
 */
export function noFlightsQuestion(brief, places, airports = null) {
  const p = noFlightsOf(brief, places, airports);
  if (!p) return null;
  const n = p.tried.length;
  const done = brief.ai_answered || [];
  const [first, ...others] = p.options;
  const pick = (o, text) => ({ label: text, value: { set: [['flight_airport', { ...o, for: p.key, offered: true }]] } });
  if (!brief.airport_nf_other && !done.includes(`airport_nf${n}`)) {
    const g = groundText(first);
    // NOAIR-3 (Kamal: "search the flight first, if no flight found, then ask"): the question says the search happened.
    return {
      id: `ai:airport_nf${n}`, ai: `airport_nf${n}`, kind: 'choice',
      text: `I searched flights to ${fmtCode(p.now)}${datesWords(brief)} and found none. ${fmtCode(first)} is ${n > 1 ? 'another big airport nearby' : 'the nearest big airport'}${g ? `, ${g}` : ''}. Search flights to ${first.city}?`,
      options: [pick(first, 'Yes'), { label: 'Another airport', value: { set: [['airport_nf_other', true]] } }],
    };
  }
  if (done.includes(`airport_nf${n}_alt`)) return null;
  const said = others.map((o) => `${fmtCode(o)}${groundText(o) ? `, ${groundText(o)}` : ''}`);
  return {
    id: `ai:airport_nf${n}_alt`, ai: `airport_nf${n}_alt`, kind: 'choice',
    text: said.length ? `Which airport? ${said.join('; ')}. Or type another.` : `Which airport would you like to fly into? Type its name, or take ${first.city}.`,
    options: [...others.map((o) => pick(o, fmtCode(o))), pick(first, `${fmtCode(first)} after all`)],
  };
}

/**
 * Where the flights land when it isn't the place asked (Kamal: "the traveler may not check the airport"): the card's
 * tag "Nice (NCE) · 1h 30m from Toulon", the summary "Flights to Nice (NCE) · hotels in Toulon", and Book's line
 * "This flight lands in Nice, not Toulon." null when the flights go to the place's own airport.
 */
export function arrivalOf(brief, places, airports = null) {
  const a = flightAirportOf(brief, places, airports);
  if (!a || a.own) return null;
  const g = groundOf(a);
  const same = String(a.city).toLowerCase() === String(a.place).toLowerCase();
  return {
    airport: a.airport, city: a.city, place: a.place, minutes: g.minutes, mode: g.mode,
    tag: g.minutes ? `${fmtCode(a)} · ${fmtGround(g.minutes)} from ${a.place}` : `${fmtCode(a)} · hotels in ${a.place}`,
    summary: `Flights to ${fmtCode(a)} · hotels in ${a.place}`,
    book: same ? `This flight lands at ${fmtCode(a)}.` : `This flight lands in ${a.city}, not ${a.place}.`,
  };
}

/**
 * The code's neutral line above plans that land elsewhere after "no flights" (the AI's note replaces it when it lands):
 * "No flights reach Toulon (TLN) on these dates; these fly to Nice (NCE), about 1h 30m by car (AI estimate)."
 */
export function airportSwitchText(sw) {
  if (!sw || !sw.flights_to || !Array.isArray(sw.tried) || !sw.tried.length) return '';
  const names = sw.tried.map(fmtCode);
  const list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
  const g = groundText(sw.flights_to);
  return `No flights reach ${list} on these dates; these fly to ${fmtCode(sw.flights_to)}${g ? `, ${g} (AI estimate)` : ''}.`;
}

/**
 * NOAIR-3 (Kamal: a timeout is not "no flights"): the words when the flight search to the trip's airport failed (timed
 * out or errored) and nothing usable came back: never "found none". result.search_failed { airport, reason, options }.
 * "The flight search to Toulon (TLN) for May 13 – 22 timed out, so I can't tell yet whether flights go there. Try again,
 * or search flights to Nice (NCE), the nearest big airport, about 1h 30m by car." '' when it isn't that case.
 */
export function flightSearchFailedText(sf, brief) {
  if (!sf || sf.what !== 'flights' || !sf.airport || !sf.airport.airport) return '';
  const how = sf.reason === 'timeout' ? 'timed out' : "didn't finish";
  const o = Array.isArray(sf.options) && sf.options[0];
  const g = o ? groundText(o) : '';
  return `The flight search to ${fmtCode(sf.airport)}${datesWords(brief)} ${how}, so I can't tell yet whether flights go there. ${o ? `Try again, or search flights to ${fmtCode(o)}, the nearest big airport${g ? `, ${g}` : ''}.` : 'Try again in a moment.'}`;
}
