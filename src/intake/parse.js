// Intake (Phase 0): read the traveler's words into a trip brief.
//
// In Phase 1 this is an LLM call (architecture §2). Phase 0 uses this keyword
// parser so the prototype runs with no account or network. Every field is
// marked:
//   'read'      the traveler said it
//   'inferred'  we guessed it from their words (shown as "guessed")
//   'default'   our default
//   'set'       the traveler set it by hand on the brief (AC3)

// AQ5: an area picked on its pref chip is looked up like the reading's.
import { stopDates } from '../trip/stops.js';
import { findArea, checkStayArea, checkGateway, SAME_REGION_KM, kmApart } from '../curation/prefs.js';
import { airportQuestion, airportChoice, noFlightsQuestion } from '../curation/airport.js';

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// First days offered for a window question: "early October" → Oct 1 or Oct 4.

function toNumber(word) {
  if (/^\d+$/.test(word)) return Number(word);
  return NUMBER_WORDS[word] || null;
}

function isoDate(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Next occurrence of month/day on or after today ("YYYY-MM-DD"). */
function nextDate(month, day, today) {
  const y = Number(today.slice(0, 4));
  const candidate = isoDate(y, month, day);
  return candidate >= today ? candidate : isoDate(y + 1, month, day);
}

function dayDiff(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** Find city mentions with their positions. Longer names first ("mexico city" before "mexico"). */
function findCities(lower, places) {
  const names = [];
  for (const [key, c] of Object.entries(places.cities)) for (const a of c.aliases) names.push({ key, alias: a });
  for (const alias of Object.keys(places.ambiguous)) names.push({ key: null, alias, ambiguous: alias });
  names.sort((a, b) => b.alias.length - a.alias.length);
  const found = [];
  const taken = [];
  for (const n of names) {
    const re = new RegExp(`\\b${n.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    let m;
    while ((m = re.exec(lower))) {
      const start = m.index;
      const end = start + n.alias.length;
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      taken.push([start, end]);
      found.push({ key: n.key, ambiguous: n.ambiguous || null, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// Capitalized words that are never places to plan for (PM-1 guard).
const NOT_PLACES = new Set([
  ...MONTH_NAMES, ...MONTH_SHORT, 'Sept', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'I', 'We', 'My', 'Our', 'The', 'Economy', 'Business', 'Christmas', 'Easter', 'Thanksgiving',
  'Portugal', 'Spain', 'France', 'Italy', 'Germany', 'Japan', 'Korea', 'Mexico', 'Canada', 'Iceland', 'England',
  'Europe', 'Asia', 'America', 'USA', 'US', 'UK', 'Netherlands',
]);

/**
 * PM-1: places the traveler named that the Phase 0 city table doesn't know.
 * We must never drop one silently ("Lisbon and Rome" read as Lisbon only).
 * A capitalized name counts as a place when it follows a travel word:
 * "from X" (origin), "X to <known city>" (origin), or "to / in / visit /
 * and / then / & / plus / →" (destination). Months, days, countries and
 * every city's own neighborhoods (anchors) are ignored.
 * Returns [{ name, role: 'origin' | 'destination' }].
 */
export function findUnknownPlaces(text, places) {
  const known = new Set();
  for (const c of Object.values(places.cities)) {
    known.add(c.name.toLowerCase());
    for (const a of c.aliases || []) known.add(a);
    if (c.anchor) known.add(c.anchor.toLowerCase());
    for (const a of c.anchor_aliases || []) known.add(a);
  }
  for (const a of Object.keys(places.ambiguous)) known.add(a);
  const NAME = "([A-Z][\\p{L}'’-]+(?:\\s+[A-Z][\\p{L}'’-]+)*)";
  const isKnown = (name) => known.has(name.toLowerCase()) || NOT_PLACES.has(name) || NOT_PLACES.has(name.split(/\s+/)[0]);
  const found = [];
  const add = (raw, role) => {
    const full = raw.replace(/^(?:From|To|In|Visit|Visiting|And|Then)\s+/, ''); // "From Rome" → "Rome"
    // L7-1: stop at a month or day name, so "Lisbon March 3-10" is Lisbon, not "Lisbon March".
    const words = [];
    for (const w of full.split(/\s+/)) { if (NOT_PLACES.has(w) || /^(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?$/.test(w)) break; words.push(w); }
    const name = words.join(' ');
    if (name && !isKnown(name) && !found.some((f) => f.name === name)) found.push({ name, role });
  };
  const knownAfterTo = (rest) => [...known].some((k) => rest.toLowerCase().startsWith(k));

  for (const m of text.matchAll(new RegExp(`\\b[Ff]rom\\s+${NAME}`, 'gu'))) add(m[1], 'origin');
  for (const m of text.matchAll(new RegExp(`${NAME}\\s+(?:to|→|->)\\s+(.*)$`, 'gmu'))) {
    if (knownAfterTo(m[2])) add(m[1], 'origin');
  }
  const DEST = `(?:\\b(?:[Tt]o|[Ii]n|[Vv]isit(?:ing)?|and|then|plus)|&|→|->)\\s+(?:then\\s+)?${NAME}`;
  for (const m of text.matchAll(new RegExp(DEST, 'gu'))) add(m[1], 'destination');
  // The first role found wins: "from X" is checked first, so X stays an origin.
  // PM-4: the same places typed in lower case ("lisbon and rome").
  for (const p of findLowercasePlaces(text, places, known)) {
    if (!found.some((f) => f.name.toLowerCase() === p.name.toLowerCase())) found.push(p);
  }
  return found;
}

// ---- Lower-case places (PM-4) ------------------------------------------------------

// Words that often follow "lisbon and …" or "… to" but are not places. A
// lower-case word only counts as a place when it sits next to a city we know
// ("lisbon and rome", "to rome and lisbon", "seattle to rome", "from rome to
// lisbon") and none of its words is in this list.
const NOT_PLACE_WORDS = new Set(`
a an the my our your his her their its this that these those some any all both each
i we me us you he she they it him them myself ourselves
and or but then plus also maybe perhaps possibly probably either
to from for in on at of by with without around about near nearby under over into onto
back return returning home stay stays staying spend spending come coming go going head heading drive driving
see do eat drink relax rest explore visit visiting tour shop love like want need would will can could should
fly flying flight flights hotel hotels room rooms stay airbnb apartment
day days night nights week weeks weekend weekends month months year trip trips side day-trip daytrip
wife husband partner girlfriend boyfriend kids kid children child family friends friend baby parents mom dad
nonstop direct walkable walking cheap budget luxury nice good great beautiful best nearby surroundings surrounding area areas region coast beach beaches countryside
economy business premium first class coach
one two three four five six seven eight nine ten
early mid late next last please thanks
`.trim().split(/\s+/));

const titleCase = (s) => s.replace(/(^|[\s-])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());

/**
 * PM-4: places the traveler typed in lower case that the city table doesn't
 * know, next to a city it does know. Returns [{ name, role }], names in Title Case.
 * `known` is the set of lower-case city names, aliases and neighborhoods.
 */
export function findLowercasePlaces(text, places, known) {
  const lower = text.toLowerCase().replace(/[’']/g, "'");
  const knownCities = [];
  for (const c of Object.values(places.cities)) knownCities.push(c.name.toLowerCase(), ...(c.aliases || []));
  knownCities.push(...Object.keys(places.ambiguous));
  const CITY = `(?:${knownCities.sort((a, b) => b.length - a.length).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
  const WORDS = "([a-z][a-z'-]{2,}(?:\\s+[a-z][a-z'-]{2,}){0,2})";
  const AND = "\\s*,?\\s*(?:and|&|then|plus|\\+)\\s+(?:then\\s+)?(?:on\\s+)?(?:to\\s+)?";
  const months = new Set([...MONTH_NAMES, ...MONTH_SHORT, 'sept'].map((m) => m.toLowerCase()));
  const notPlaces = new Set([...NOT_PLACES].map((w) => w.toLowerCase()));
  const found = [];
  const add = (raw, role) => {
    // Stop at the first word that isn't a place word: "rome for 10 nights" → "rome".
    const words = [];
    for (const w of raw.split(/\s+/)) {
      if (NOT_PLACE_WORDS.has(w) || months.has(w) || notPlaces.has(w) || /\d/.test(w)) break;
      words.push(w);
    }
    const name = words.join(' ');
    if (!name || known.has(name) || knownCities.some((k) => name === k || name.startsWith(k + ' '))) return;
    if (!found.some((f) => f.name.toLowerCase() === name)) found.push({ name: titleCase(name), role });
  };
  // "lisbon and rome", "lisbon then rome", "lisbon & rome"
  for (const m of lower.matchAll(new RegExp(`\\b${CITY}${AND}${WORDS}`, 'g'))) add(m[1], 'destination');
  // "to rome and lisbon", "visit rome then lisbon"
  for (const m of lower.matchAll(new RegExp(`\\b(?:to|in|visit|visiting)\\s+${WORDS}${AND}${CITY}\\b`, 'g'))) {
    const words = m[1].split(/\s+/);
    add(words[words.length - 1], 'destination'); // the word right before "and"
  }
  // "from rome to lisbon": an origin we don't have
  for (const m of lower.matchAll(new RegExp(`\\bfrom\\s+${WORDS}\\s+(?:to|→|->)\\s+${CITY}\\b`, 'g'))) add(m[1], 'origin');
  // "seattle to rome": a sole destination we don't have
  for (const m of lower.matchAll(new RegExp(`\\b${CITY}\\s+(?:to|→|->)\\s+${WORDS}`, 'g'))) add(m[1], 'destination');
  return found;
}

// Cabin classes (spec R1, AC34). The values are what the search adapters send.
export const CABINS = ['economy', 'premium_economy', 'business', 'first'];
export const CABIN_LABELS = { economy: 'Economy', premium_economy: 'Premium economy', business: 'Business', first: 'First' };

/**
 * Cabin class from the traveler's words, or null if none is stated.
 * Premium economy is checked first ("premium economy" contains "economy").
 * "PE" counts only in capitals; "business" needs "class" or "fly/flying"
 * so "a business trip" isn't read as a cabin.
 */
export function findCabin(text) {
  const t = text.toLowerCase();
  if (/\bprem(?:ium)?\.?[\s-]*econ(?:omy)?\b|\beconomy\s*(?:plus|\+)|\bpremium cabin\b/.test(t) || /\bPE\b/.test(text)) return 'premium_economy';
  if (/\bbusiness[\s-]*class\b|\bfly(?:ing)?\s+business\b|\bin\s+business\b|\bbiz\s+class\b|\blie-?flat\b/.test(t)) return 'business';
  if (/\bfirst[\s-]*class\s+(?:flights?|seats?|cabin|tickets?)\b|\bfly(?:ing)?\s+first(?:\s+class)?\b|\bin\s+first\s+class\b/.test(t)) return 'first';
  if (/\beconomy\b|\bcoach\b/.test(t)) return 'economy';
  return null;
}

// ---- Hotel class (Loop 1, spec R16) -------------------------------------------

const STAR_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5 };
// A word that names the stay, so "budget" means the hotel, not the money.
// "h\w{3,4}l" also catches typos like "Hatel" (AC35a).
const STAY_WORD = '(?:h\\w{3,4}l|stays?|places?|rooms?|accommodations?|lodging|guesthouses?|apartments?|airbnbs?)';

/** The default: no class check, nothing said. */
export const defaultHotelClass = () => ({ on: false, mark: 'default', min_stars: 4, budget: false });

/**
 * Hotel class from the traveler's words, or null if nothing is said (R16):
 *   "5-star", "4★", "3 star or better"   → { on, min_stars: N, mark: 'read' }
 *   "cheap / budget / basic" + a stay word → { budget: true, mark: 'read' } (no class check)
 *   "luxury", "upscale", "high-end", "fancy" → 4★ or more, 'inferred' (one tap to 5★)
 */
export function findHotelClass(text) {
  const t = ' ' + text.toLowerCase() + ' ';
  const num = new RegExp('\\b([1-5]|one|two|three|four|five)(?:\\s*(?:or|-|–|to)\\s*(?:[1-5]|one|two|three|four|five))?[\\s-]*(?:stars?\\b|★|\\*)').exec(t);
  if (num) {
    const n = STAR_WORDS[num[1]] || Number(num[1]);
    return { on: true, mark: 'read', min_stars: n, budget: false, said: num[0].trim() };
  }
  const cheap = new RegExp(`\\b(?:cheap|cheaper|budget|basic|inexpensive|low-cost)\\s+${STAY_WORD}\\b|\\b${STAY_WORD}\\s+(?:\\w+\\s+){0,2}(?:be\\s+|is\\s+)?(?:cheap|basic|budget)\\b`).exec(t);
  if (cheap) return { on: false, mark: 'read', min_stars: 4, budget: true };
  const lux = /\b(?:luxury|luxurious|upscale|high-end|high end|fancy)\b/.exec(t);
  // `said` keeps the traveler's word, so the chip can echo it ("Luxury: 4★ or more", Designer D-1).
  if (lux) return { on: true, mark: 'inferred', min_stars: 4, budget: false, said: lux[0] };
  return null;
}

// ---- Loop 4: must-haves per item, times, budget forms, rooms (spec R25–R27) -------

/**
 * Must-haves, each item with its own strength (R25): said directly ("we need
 * parking", "kitchen") = read and hard; said softly ("a kitchen would be nice")
 * or guessed from other words ("with our dog" → pets) = soft. The toggle is
 * `inferred` only when every item is a guess.
 */
export function readMustHaves(lower) {
  const ITEMS = [
    ['pets', /\bpets?\b/, /\b(?:dog|cat|puppy)s?\b/],
    ['parking', /\bparking\b/, /\b(?:rental car|driving|road trip)\b/],
    ['crib', /\bcrib\b|\bcot\b/, /\b(?:baby|infant|toddler)\b/],
    ['accessibility', /\b(?:accessible|accessibility|step-free)\b/, /\bwheelchair\b/],
    ['kitchen', /\bkitchen(?:ette)?\b/, null],
    ['ac', /(?:\ba\/c\b|\bair[- ]?con\w*)/, null],
    ['breakfast', /\bbreakfast\b/, null],
  ];
  const items = [];
  const soft = [];
  let anyRead = false;
  for (const [item, said, hint] of ITEMS) {
    if (said.test(lower)) {
      items.push(item);
      anyRead = true; // the traveler said it (softly or not), so the toggle is `read`
      if (saidSoftly(lower, said)) soft.push(item);
    } else if (hint && hint.test(lower)) {
      items.push(item);
      soft.push(item); // a guess is soft (R22)
    }
  }
  if (!items.length) return null;
  return { on: true, mark: anyRead ? 'read' : 'inferred', items, soft_items: soft };
}

/** "10am" → "10:00", "6pm" → "18:00", "9" → "09:00". With no am/pm, hours up to `pmUpTo` read as pm. */
function clockFrom(h, m, ampm, pmUpTo) {
  let hour = Number(h);
  if (ampm === 'pm' && hour < 12) hour += 12;
  else if (ampm === 'am' && hour === 12) hour = 0;
  else if (!ampm && hour <= pmUpTo) hour += 12;
  if (hour > 23 || Number(m || 0) > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(m || '00').padStart(2, '0')}`;
}

const TIME_RE = '(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?';
const DEPART_RE = new RegExp(`\\b(?:(?:leave|leaving|depart|departing|fly out|flying out|take off)\\s+(?:after|from)|no flights?\\s+before)\\s+${TIME_RE}\\b`);
const ARRIVE_RE = new RegExp(`\\b(?:arrive|arriving|land|landing|back|home|get back|return|returning)\\s+(?:before|by)\\s+${TIME_RE}\\b`);
const MONEY_RE = '\\$\\s?(\\d[\\d,.]*)\\s*(k)?';
const PER_NIGHT_RE = new RegExp(`${MONEY_RE}\\s*(?:a|per|/)\\s*night\\b|${MONEY_RE}\\s*nightly\\b`);
const PER_PERSON_RE = new RegExp(`${MONEY_RE}\\s*(?:per person|a person|each|pp|per head|a head)\\b`);
const moneyOf = (num, k) => Math.round(Number(String(num).replace(/,/g, '')) * (k ? 1000 : 1));

/**
 * R27 (and R26's "two rooms"), read in place on the brief:
 *   "leave after 10am", "no flights before 8am" → Depart after 10:00 / 08:00 (read)
 *   "arrive before 6pm", "back by 6pm"          → Arrive before 18:00 (read)
 *   "no early flights"                          → Depart after 08:00 (inferred)
 *   soft wording on either                      → soft (R22)
 *   "$1,500 per person"                         → budget × travelers (inferred) + a note
 *   "$300 a night"                              → no trip budget; an R17 note
 *   "two rooms" for a party that fits one room  → an R17 note
 */
export function readTimesAndBudgetForms(text, _lower, brief) {
  // Same length as `text`, so a match's index also quotes the traveler's own words.
  const lower = text.toLowerCase().replace(/[’']/g, "'");
  const tg = brief.toggles;
  const dep = DEPART_RE.exec(lower);
  if (dep) {
    const v = clockFrom(dep[1], dep[2], dep[3], 4);
    if (v) tg.depart_after = { on: true, mark: 'read', value: v, ...(saidSoftly(lower, DEPART_RE) ? { strength: 'soft' } : {}) };
  } else if (/\bno early (?:morning )?flights?\b|\bnot too early\b|\bnothing too early\b/.test(lower)) {
    tg.depart_after = { on: true, mark: 'inferred', value: '08:00' }; // PM assumption, like "hate red-eyes" (§3.3)
  }
  const arr = ARRIVE_RE.exec(lower);
  if (arr) {
    const v = clockFrom(arr[1], arr[2], arr[3], 9);
    if (v) tg.arrive_before = { on: true, mark: 'read', value: v, ...(saidSoftly(lower, ARRIVE_RE) ? { strength: 'soft' } : {}) };
  }

  const night = PER_NIGHT_RE.exec(lower);
  if (night) {
    // A nightly price is not a trip budget: never read "$300 a night" as $300 for the trip.
    const said = text.slice(night.index, night.index + night[0].length).trim();
    const nightly = night[1] ? moneyOf(night[1], night[2]) : moneyOf(night[3], night[4]);
    if (brief.budget.amount === nightly) brief.budget = { amount: null, mark: 'default' };
    if (!brief.wishes.includes(said)) brief.wishes.push(said);
  }
  const pp = PER_PERSON_RE.exec(lower);
  if (pp) {
    const party = (brief.travelers.adults || 0) + brief.travelers.children.length;
    const each = moneyOf(pp[1], pp[2]);
    if (party > 0 && each >= 50) {
      const said = text.slice(pp.index, pp.index + pp[0].length).trim();
      brief.budget = { amount: each * party, mark: 'inferred' };
      brief.notes.push(`We read "${said}" as $${(each * party).toLocaleString('en-US')} for ${party}.`);
    }
  }
  const rooms = /\b(?:two|2|separate)\s+rooms\b/.exec(lower);
  if (rooms && (brief.travelers.adults || 0) <= 2) {
    const said = text.slice(rooms.index, rooms.index + rooms[0].length);
    if (!brief.wishes.includes(said)) brief.wishes.push(said);
  }
}

// ---- Rough date windows (docs/design/dates-fix.md §1–§2) --------------------------------
//
// brief.dates.window = { start, end, label, quote } as real dates, or null:
//   early = days 1–10, mid = 10–20, late = 20 to the month's end, a bare month
//   = the whole month. Two parts joined by "or", "to", "through", "–" or "and"
//   make one window from the first's start to the second's end. Both readers
//   give this shape; the UI never works out months or parts itself.

const PART_RE = '(early|mid|late|the end of|end of|the beginning of|beginning of|the start of|start of)';
const PART_KEY = { early: 'early', mid: 'mid', late: 'late', 'the end of': 'late', 'end of': 'late', 'the beginning of': 'early', 'beginning of': 'early', 'the start of': 'early', 'start of': 'early' };
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** First and last day of a month part. */
function partDays(part, y, m) {
  if (part === 'early') return [1, 10];
  if (part === 'mid') return [10, 20];
  if (part === 'late') return [20, lastDay(y, m)];
  return [1, lastDay(y, m)];
}

/** "late February", "early March", "March", "late February or early March": our words for a window. */
export function windowLabel(start, end) {
  const name = (iso) => MONTH_NAMES[Number(iso.slice(5, 7)) - 1];
  const partOf = (iso, isEnd) => {
    const d = Number(iso.slice(8));
    const y = Number(iso.slice(0, 4));
    const m = Number(iso.slice(5, 7)) - 1;
    if (!isEnd) return d === 1 ? 'early' : d === 10 ? 'mid' : d === 20 ? 'late' : null;
    return d === 10 ? 'early' : d === 20 ? 'mid' : d === lastDay(y, m) ? 'late' : null;
  };
  const a = partOf(start, false);
  const b = partOf(end, true);
  if (a === null || b === null) return `${MONTH_SHORT[Number(start.slice(5, 7)) - 1]} ${Number(start.slice(8))} – ${MONTH_SHORT[Number(end.slice(5, 7)) - 1]} ${Number(end.slice(8))}`;
  if (start.slice(0, 7) === end.slice(0, 7)) {
    if (a === 'early' && b === 'late') return name(start);
    if (a === b) return `${a} ${name(start)}`;
    return `${a} to ${b} ${name(start)}`;
  }
  const one = a === 'early' && start.slice(8) === '01' ? '' : `${a} `;
  const two = b === 'late' ? '' : `${b} `;
  return `${one}${name(start)} or ${two}${name(end)}`.replace(/^ /, '');
}

/**
 * A rough window from the text, or null: "late february or early march",
 * "between late Feb and mid March", "in March", "end of February". The year is
 * the next one whose window still ends after today.
 */
export function readWindow(text, today) {
  const lower = text.toLowerCase();
  const one = `(?:${PART_RE}[- ]+)?${MONTH_RE}`;
  const re = new RegExp(`(?:\\b(?:sometime\\s+)?in\\s+|\\bbetween\\s+)?(${one})(?:\\s*(?:or|to|through|until|–|-|—|and)\\s*(${one}))?`, 'g');
  let m;
  while ((m = re.exec(lower))) {
    const lead = /^(?:sometime\s+)?in\s+|^between\s+/.exec(m[0]);
    const part1 = m[2] ? PART_KEY[m[2]] : null;
    // A bare month needs "in" or a part ("may" alone is a verb); "March 3" is a date, not a window.
    if (!part1 && !lead) continue;
    if (!m[4] && new RegExp(`^${MONTH_RE}\\s+\\d`).test(lower.slice(m.index + (lead ? lead[0].length : 0)))) continue;
    const m1 = MONTH_INDEX[m[3]];
    const second = m[4] ? { part: m[5] ? PART_KEY[m[5]] : null, month: MONTH_INDEX[m[6]] } : null;
    const y0 = Number(today.slice(0, 4));
    for (const y of [y0, y0 + 1]) {
      const y2 = second && second.month < m1 ? y + 1 : y;
      const [d1] = partDays(part1, y, m1);
      const [, d2] = second ? partDays(second.part, y2, second.month) : partDays(part1, y, m1);
      const start = isoDate(y, m1, d1);
      const end = isoDate(second ? y2 : y, second ? second.month : m1, d2);
      if (end <= today) continue;
      const from = m.index + (lead ? lead[0].length : 0);
      const quote = text.slice(from, m.index + m[0].length).trim();
      return { start, end, label: windowLabel(start, end), quote };
    }
  }
  return null;
}

/**
 * Week options inside a window (dates-fix §2): starts from window.start to the
 * last start (window.end − nights, or window.start + 4 for a short window),
 * min(4, span/3 + 1) of them, evenly spaced; past ones dropped.
 */
export function windowWeeks(window, nights, today) {
  const n = nights || 7;
  const dayMs = 86400000;
  const t = (iso) => Date.parse(`${iso}T00:00:00Z`);
  let last = addDaysIso(window.end, -n);
  if ((t(last) - t(window.start)) / dayMs < 4) last = addDaysIso(window.start, 4);
  const span = Math.round((t(last) - t(window.start)) / dayMs);
  const count = Math.min(4, Math.floor(span / 3) + 1);
  const starts = [...new Set(Array.from({ length: count }, (_, i) => addDaysIso(window.start, count === 1 ? 0 : Math.round((span * i) / (count - 1)))))];
  const tomorrow = addDaysIso(today, 1);
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dow = (iso) => DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return starts.filter((s) => s >= tomorrow).map((start) => {
    const end = addDaysIso(start, n);
    const endLabel = end.slice(5, 7) === start.slice(5, 7) ? `${Number(end.slice(8))}` : `${MONTH_SHORT[Number(end.slice(5, 7)) - 1]} ${Number(end.slice(8))}`;
    return { value: { start, end }, label: `${MONTH_SHORT[Number(start.slice(5, 7)) - 1]} ${Number(start.slice(8))} – ${endLabel}`, sub: `${dow(start)} to ${dow(end)} · ${n} nights away` }; // UX-2 (H8): the days you fly (hotel nights come with the flights)
  });
}

// ---- Multi-city, phase 1 (decision #52; spec R46–R48) ----------------------------------
//
// Behind ITINERA_MULTI_CITY (parseTrip's opts.multiCity, off by default): with
// it off, "Lisbon and Porto" is "not supported yet" exactly as before (AC4).
// A 2-city trip keeps the 1-city brief and adds:
//   brief.cities  = [{ value, nights, mark, anchor }, { … }]  in visiting order;
//                   cities[0].value === brief.destination.value; nights add up
//                   to brief.dates.nights once both are known; each ≥ 1.
//   brief.between = [{ mode: 'flight' | 'ground' | 'self' | null, mark, said }]
//                   the one hop between the cities. Never assumed (Kamal, #52):
//                   when the text doesn't say, intake asks.
// A brief without `cities` is a 1-city trip, exactly as before.

export const MAX_CITIES = 4; // trip model P5 (decision 122): up to 4 stops
// Copy: docs/design/multi-city.md §A1 (final). "self" reads "I'll" for one traveler.
export const BETWEEN_HELPER = "We can add a flight to the plan. We don't search trains or buses yet.";
export function betweenOptions(brief) {
  const one = (brief && brief.travelers && brief.travelers.adults || 0) + (brief && brief.travelers ? brief.travelers.children.length : 0) === 1;
  return [
    { value: 'flight', label: 'Add a flight' },
    { value: 'ground', label: 'Train or bus' },
    { value: 'self', label: one ? "I'll arrange it" : "We'll arrange it" },
  ];
}
export const BETWEEN_OPTIONS = betweenOptions(null);

/** True for a 2-city brief. */
export const isMultiCity = (brief) => Array.isArray(brief && brief.cities) && brief.cities.length >= 2;

/**
 * Keyword fallback (decision #58): two supported destinations → a 2-city
 * brief with its questions (R46). 3+ supported cities → "not supported yet:
 * up to 2 cities for now" (R48). 1-city briefs and unknown places untouched.
 */
export function readMultiCity(text, lower, brief, places) {
  const second = brief.extra_destinations;
  const known = second.filter((k) => places.cities[k]);
  if (!brief.destination.value || !second.length || known.length !== second.length) return;
  if (second.length + 1 > MAX_CITIES) {
    brief.unsupported_reason = 'cities';
    brief.notes.push(`Up to ${MAX_CITIES} cities for now. Plan ${MAX_CITIES} of them here, or plan each part as its own trip.`);
    return;
  }
  const keys = [brief.destination.value, ...second];
  // Decision #58: nights per city and how to get between them are the Claude
  // reader's job (lib/intake/schema.ts, multi_city). This fallback reads only
  // the two cities and asks the rest; it never guesses.
  brief.cities = keys.map((k) => ({
    value: k, nights: null, mark: 'default',
    anchor: { value: places.cities[k].anchor || places.cities[k].name, mark: 'default' },
  }));
  brief.extra_destinations = [];
  brief.between = keys.slice(1).map(() => ({ mode: null, mark: 'default', said: null }));
  // Trip model P5: one-way is a shape now (no flight home). The Claude reader reads the rest (open-jaw, own places).
  if (/\bone[- ]way\b/.test(lower)) brief.trip_end = 'none';
}

/** Up to 4 splits of a known total, each city ≥ 1 night: the even split first, then one and two nights either way. */
export function splitOptions(total, names) {
  const half = Math.ceil(total / 2);
  const firsts = [...new Set([half, total - half, half + 1, half - 1, half + 2, half - 2])].filter((a) => a >= 1 && total - a >= 1).slice(0, 4);
  return firsts.map((a) => ({ value: [a, total - a], label: `${a} in ${names[0]}, ${total - a} in ${names[1]}` }));
}

/** 3+ stops: the even split (the extra nights to the first stops), and the extra nights to the last ones. */
function evenSplits(total, names) {
  const n = names.length;
  const base = Math.floor(total / n);
  const extra = total - base * n;
  const first = names.map((_, i) => base + (i < extra ? 1 : 0));
  const last = names.map((_, i) => base + (i >= n - extra ? 1 : 0));
  const label = (v) => v.map((k, i) => `${k} in ${names[i]}`).join(', ');
  return (extra ? [first, last] : [first]).filter((v) => v.every((k) => k >= 1)).map((v) => ({ value: v, label: label(v) }));
}

/** The 2-city questions (R46, R47), asked after where and when; they count toward the ≤ 3 (R2). */
export function multiCityQuestions(brief, places) {
  if (!isMultiCity(brief)) return [];
  const q = [];
  const names = brief.cities.map((c) => places.cities[c.value].name);
  const total = brief.dates.nights;
  if (brief.cities.some((c) => c.nights === null) && total >= names.length) {
    const text = names.length === 2 ? `How many nights in ${names[0]} and in ${names[1]}?` : `How many nights in ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}?`;
    q.push({ id: 'city_nights', text, kind: 'choice', options: names.length === 2 ? splitOptions(total, names) : evenSplits(total, names) });
  }
  // Kamal (#52): never assume how they get from one city to the next. One hop at a time, in trip order.
  const hop = names.slice(1).findIndex((_, i) => !brief.between || !brief.between[i] || !brief.between[i].mode);
  if (hop >= 0) q.push({ id: 'between', text: `How will you get from ${names[hop]} to ${names[hop + 1]}?`, helper: BETWEEN_HELPER, kind: 'choice', options: betweenOptions(brief) });
  return q;
}

/** Keep a 2-city brief consistent after an edit: the nights add up to the trip, or the split is asked again. */
export function fixMultiCity(brief) {
  if (!isMultiCity(brief)) return;
  const missing = brief.cities.filter((c) => c.nights === null).length;
  if (brief.dates.start && missing === 1) {
    const known = brief.cities.find((c) => c.nights !== null).nights;
    if (brief.dates.nights - known >= 1) brief.cities = brief.cities.map((c) => (c.nights === null ? { ...c, nights: brief.dates.nights - known, mark: 'inferred' } : c));
  }
  if (brief.cities.every((c) => c.nights !== null)) {
    const sum = brief.cities.reduce((n, c) => n + c.nights, 0);
    if (!brief.dates.start) brief.dates.nights = sum;
    else if (sum !== brief.dates.nights && brief.cities.every((c) => c.nights >= 1)) brief.cities = brief.cities.map((c) => ({ ...c, nights: null, mark: 'default' }));
  }
}

/**
 * Trip model (spec §1 limits): a one-way trip ending at their own place books nothing after its last flight, so that
 * last stop may have 0 nights ("one-way to Tokyo on March 10, I have a place"). Shape only, read from the brief.
 */
export function openEnd(brief) {
  if (!brief || brief.trip_start === 'none' || brief.trip_end !== 'none' || !Array.isArray(brief.own_stays)) return false;
  const last = Array.isArray(brief.cities) && brief.cities.length > 1 ? brief.cities[brief.cities.length - 1]?.value : brief.destination?.value;
  return !!last && brief.own_stays.includes(last);
}

/** R48 limits for a 2-city brief: the reason it can't be planned, or null. */
export function multiCityReason(brief) {
  if (brief.unsupported_reason) return brief.unsupported_reason;
  if (!isMultiCity(brief)) return null;
  if (brief.cities.length > MAX_CITIES) return 'cities';
  const open = openEnd(brief);
  if (brief.cities.some((c, i) => c.nights !== null && c.nights < (open && i === brief.cities.length - 1 ? 0 : 1))) return 'nights';
  if (brief.dates.nights !== null && (brief.dates.nights < (open ? 1 : 2) || brief.dates.nights > 21)) return 'nights';
  return null;
}

/** The trip's dates in order (trip model P5: any number of stops, src/trip/stops.js). */
export function multiCityDates(brief) {
  return stopDates(brief);
}

// ---- Soft wishes (Loop 2, spec R22) ---------------------------------------------

const SOFT_WORDS = /\b(?:if possible|ideally|prefer(?:ably|red)?|would be nice|if we can|nice to have)\b/;

/**
 * True when the first match of `re` sits in a phrase (between , . ; ! ? or a
 * line break) that also has soft wording: "nonstop if possible", "ideally a
 * 4-star hotel", "would be nice to have free cancellation".
 */
export function saidSoftly(lower, re) {
  const m = new RegExp(re.source, re.flags.replace('g', '')).exec(lower);
  if (!m) return false;
  const before = lower.slice(0, m.index);
  const start = Math.max(...['.', ',', ';', '!', '?', '\n'].map((c) => before.lastIndexOf(c))) + 1;
  const rest = lower.slice(m.index + m[0].length);
  const stops = ['.', ',', ';', '!', '?', '\n'].map((c) => rest.indexOf(c)).filter((i) => i >= 0);
  const end = m.index + m[0].length + (stops.length ? Math.min(...stops) : rest.length);
  return SOFT_WORDS.test(lower.slice(start, end));
}

/** A toggle the traveler asked for softly: on, `read`, soft (R22). */
const softToggle = (extra = {}) => ({ on: true, mark: 'read', strength: 'soft', ...extra });

// ---- Wishes we can't check yet (Loop 1, spec R17) -------------------------------

// Stay and flight wishes the brief has no field or toggle for. Each is quoted
// back as written and changes nothing in the search. Longer phrases first.
const WISHES = [
  /\brooftop (?:pool|bar|terrace)\b/, /\b(?:sea|ocean|river|city|harbou?r|lake|mountain) views?\b/, /\bboutique\b/, /\bquiet\b/,
  /\brooftop\b/, /\b(?:swimming )?pool\b/, /\bspa\b/, /\bgym\b/, /\bbalcony\b/, /\bterrace\b/, /\bjacuzzi\b|\bhot tub\b/,
  /\bbeach(?:front)?\b/, /\bromantic\b/, /\bcharming\b/, /\bhistoric\b/, /\bcozy\b|\bcosy\b/, /\bdesign hotel\b/,
  /\b(?:kid|family)[- ]friendly\b/, /\badults[- ]only\b/, /\ball[- ]inclusive\b/, /\blate check-?out\b/, /\bearly check-?in\b/,
  /\bwindow seats?\b/, /\baisle seats?\b/, /\bextra legroom\b/, /\blounge access\b/,
];

/** R17: every wish in WISHES that the text mentions, quoted as written, in text order. */
export function findWishes(text, skip = []) {
  const lower = text.toLowerCase();
  const found = [];
  const taken = [];
  for (const re of WISHES) {
    const m = new RegExp(re.source, 'g').exec(lower);
    if (!m) continue;
    const [start, end] = [m.index, m.index + m[0].length];
    if (taken.some(([a, b]) => start < b && end > a)) continue; // "rooftop pool" already covers "pool"
    if (skip.some((w) => w && w.includes(m[0]))) continue; // already read elsewhere (e.g. the anchor)
    taken.push([start, end]);
    found.push({ at: start, said: text.slice(start, end) });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.said);
}

function emptyToggles() {
  const off = () => ({ on: false, mark: 'default' });
  return {
    nonstop_only: off(),
    no_overnight: off(),
    depart_after: { on: false, mark: 'default', value: '09:00' },
    arrive_before: { on: false, mark: 'default', value: '21:00' },
    checked_bags: off(),
    walkable: off(),
    free_cancellation_only: off(),
    separate_beds: off(),
    must_haves: { on: false, mark: 'default', items: [] },
    hotel_class: defaultHotelClass(),
  };
}

/**
 * Parse free text into a brief. `today` is "YYYY-MM-DD".
 * Returns the brief plus `questions` (≤ 3) and `unsupported` (null or a reason).
 */
export function parseTrip(text, places, today, opts = {}) {
  const lower = ' ' + text.toLowerCase().replace(/[’']/g, "'") + ' ';
  const brief = {
    text,
    today, // kept so later questions (which week?) count from the same day
    origin: { value: null, mark: 'default' },
    destination: { value: null, mark: 'default', ambiguous: null },
    extra_destinations: [],
    dates: { start: null, end: null, nights: null, mark: 'default' },
    travelers: { adults: null, children: [], mark: 'default', ages_missing: false },
    budget: { amount: null, mark: 'default' },
    anchor: { value: null, mark: 'default', said: null },
    cabin: { value: 'economy', mark: 'default' },
    toggles: emptyToggles(),
    notes: [],
    wishes: [], // R17: wishes we can't check yet, quoted as written
  };

  // --- Where -------------------------------------------------------------
  const cities = findCities(lower, places);
  let origin = null;
  for (const c of cities) {
    if (/\bfrom\s+$/.test(lower.slice(Math.max(0, c.start - 6), c.start))) { origin = c; break; }
  }
  if (!origin) {
    const toIdx = lower.search(/\s(?:to|→|->)\s/);
    if (toIdx > -1 && cities.length >= 2 && cities[0].start < toIdx && cities[1].start > toIdx) origin = cities[0];
  }
  // "Seattle to Rome": the only known city sits right before "to", so it is the origin.
  const unknown = findUnknownPlaces(text, places);
  if (!origin && cities.length === 1 && unknown.some((u) => u.role === 'destination') &&
      /^\s+(?:to|→|->)\s/.test(lower.slice(cities[0].end))) origin = cities[0];
  const dests = cities.filter((c) => c !== origin);
  const uniqueDests = [...new Set(dests.map((d) => d.key || d.ambiguous))];
  if (origin) brief.origin = { value: origin.key, mark: 'read' };
  if (uniqueDests.length >= 1) {
    const d = dests[0];
    brief.destination = d.ambiguous
      ? { value: null, mark: 'read', ambiguous: d.ambiguous }
      : { value: d.key, mark: 'read', ambiguous: null };
    brief.extra_destinations = uniqueDests.slice(1);
  }

  // PM-1: say what we couldn't use instead of dropping it.
  brief.unknown_places = unknown;
  const unknownDests = unknown.filter((u) => u.role === 'destination').map((u) => u.name);
  const unknownOrigins = unknown.filter((u) => u.role === 'origin').map((u) => u.name);
  if (unknownDests.length && (brief.destination.value || brief.destination.ambiguous)) {
    // A second destination: v0 plans one (R4), so this is "not supported yet".
    brief.extra_destinations.push(...unknownDests);
    const named = [cityNameOf(brief, places), ...unknownDests].filter(Boolean);
    brief.notes.push(`We read ${named.length} destinations: ${listWords(named)}.`);
  } else if (unknownDests.length) {
    brief.notes.push(`We couldn't find ${listWords(unknownDests)} on our map yet. Check the spelling, or name the nearest city with an airport.`);
  }
  if (unknownOrigins.length && !brief.origin.value) {
    brief.notes.push(`We couldn't find ${listWords(unknownOrigins)} as a starting point yet. Name the nearest city with an airport.`);
  }

  // --- When --------------------------------------------------------------
  const range = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:–|-|—|to|until|through)\\s*(?:${MONTH_RE}\\s+)?(\\d{1,2})\\b`).exec(lower);
  if (range) {
    const m1 = MONTH_INDEX[range[1]];
    const d1 = Number(range[2]);
    const m2 = range[3] ? MONTH_INDEX[range[3]] : m1;
    const d2 = Number(range[4]);
    const start = nextDate(m1, d1, today);
    let end = isoDate(Number(start.slice(0, 4)) + (m2 < m1 ? 1 : 0), m2, d2);
    if (end <= start) end = isoDate(Number(start.slice(0, 4)) + 1, m2, d2);
    brief.dates = { start, end, nights: dayDiff(start, end), mark: 'read', nights_mark: 'read' };
  } else {
    const n = /(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+nights?/.exec(lower);
    if (n) brief.dates.nights = toNumber(n[1]);
    else if (/\ba week\b/.test(lower)) brief.dates.nights = 7;
    // A window without exact dates ("in early October", "mid-March"). We ask
    // which week rather than guess (R2). "in" or early/mid/late is required so
    // that words like "may" don't read as a month.
    // nights_mark: 'read' when the text gave the length, 'default' when 7 is our assumption (dates-fix §1).
    brief.dates.nights_mark = brief.dates.nights === null ? 'default' : 'read';
    // The whole phrase: "late february or early march" is one window (dates-fix §1).
    const win = readWindow(text, today);
    if (win) brief.dates.window = win;
  }

  // --- Who ---------------------------------------------------------------
  const t = brief.travelers;
  const adults = /(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+adults?/.exec(lower);
  const group = /(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of us|people|travell?ers|persons|friends)/.exec(lower);
  const family = /family of (\d+|three|four|five|six|seven|eight)/.exec(lower);
  const kids = /(\d+|one|two|three|four|five)\s+(?:kids|children|child)\b(?:\s*\(([^)]*)\)|\s*(?:aged|ages)\s+([\d,\sand]+))?/.exec(lower);
  if (adults) { t.adults = toNumber(adults[1]); t.mark = 'read'; }
  else if (group) { t.adults = toNumber(group[1]); t.mark = 'read'; }
  else if (/\b(just me|solo|alone|by myself)\b/.test(lower)) { t.adults = 1; t.mark = 'read'; }
  // PM-3: "for 2", "for two" … "for six" = that many adults, when no children are named
  // ("for 2 nights", "for 2-star", "for 2,500" and "for 2 to 3" are not people).
  else if (!kids && !family && forParty(lower)) { t.adults = forParty(lower); t.mark = 'read'; }
  else if (/with my (wife|husband|partner|girlfriend|boyfriend)/.test(lower)) { t.adults = 2; t.mark = 'inferred'; }
  // "a 9 year old", "our 7-year-old": ages given without the word "child" (T3).
  const yearOlds = [...lower.matchAll(/\b(\d{1,2})[- ]years?[- ]olds?\b/g)].map((m) => Number(m[1])).filter((a) => a <= 17);
  if (kids) {
    const count = toNumber(kids[1]);
    const ages = ((kids[2] || kids[3] || '').match(/\d+/g) || []).map(Number);
    t.children = ages.length === count ? ages : new Array(count).fill(null);
    t.ages_missing = ages.length !== count;
    if (t.adults === null) { t.adults = 2; t.mark = 'inferred'; }
  } else if (yearOlds.length) {
    t.children = yearOlds;
    if (t.adults === null) { t.adults = 2; t.mark = 'inferred'; }
  } else if (family) {
    const total = toNumber(family[1]);
    t.adults = 2;
    t.children = new Array(Math.max(0, total - 2)).fill(null);
    t.ages_missing = t.children.length > 0;
    t.mark = 'inferred';
  }

  // --- Budget ------------------------------------------------------------
  const money = /(?:under|below|max(?:imum)?|around|about|up to|budget(?: of| is)?|less than|no more than)?\s*\$\s?(\d[\d,.]*)\s*(k)?\b/.exec(lower);
  if (money) {
    let amount = Number(money[1].replace(/,/g, ''));
    if (money[2]) amount *= 1000;
    if (amount >= 100) brief.budget = { amount: Math.round(amount), mark: 'read' };
  }

  // --- Cabin (AC34) ------------------------------------------------------
  const cabin = findCabin(text);
  if (cabin) brief.cabin = { value: cabin, mark: 'read' };

  // --- Anchor and toggles ------------------------------------------------
  const dest = brief.destination.value ? places.cities[brief.destination.value] : null;
  const near = /\b(walkable to|walk to|walking distance (?:to|of)|near|close to)\s+(?:the\s+)?([a-z][a-z\s]*?)(?=[,.;!]|\s+and\s|\s+under\s|\s+with\s|\s+for\s|\s*$)/.exec(lower);
  if (dest) brief.anchor = { value: dest.anchor || dest.name, mark: 'default', said: null };
  if (near) {
    const said = near[2].trim();
    const walk = near[1].startsWith('walk');
    if (dest && dest.anchor_aliases && dest.anchor_aliases.some((a) => said === a || said === 'the ' + a)) {
      brief.anchor = { value: dest.anchor, mark: 'read', said };
    } else if (dest) {
      brief.anchor = { value: dest.anchor || dest.name, mark: 'inferred', said };
      brief.notes.push(`Sample data measures distances to ${dest.anchor}, not "${said}".`);
    }
    if (walk) brief.toggles.walkable = { on: true, mark: 'inferred' };
  }
  // R61 bug fix: "a walkable hotel near the city center" used to lose the
  // wish, because a "near …" phrase skipped the walkable words below. Same
  // words and marks as before (decisions #57, #58: the Claude intake interprets).
  if (brief.toggles.walkable.on) {
    // already read from "walkable to …"
  } else if (saidSoftly(lower, /\bwalkable\b|\bwalking distance\b/)) {
    brief.toggles.walkable = softToggle(); // "walkable would be nice"
  } else if (/\b(?:very|really|super|must be|should be|has to be|needs to be|be)\s+walkable\b/.test(lower)) {
    // "Hotel should be very walkable" (AC35a): said about the stay, so `read`.
    brief.toggles.walkable = { on: true, mark: 'read' };
  } else if (/\bwalkable\b|\bwalking distance\b|\bon foot\b/.test(lower)) {
    // "We love walkable neighborhoods": a guess that they want to walk to the anchor.
    brief.toggles.walkable = { on: true, mark: 'inferred' };
  }

  // Each toggle: soft wording in the same phrase → `read` + soft (R22, AC47);
  // "only", "must" or no qualifier → hard; indirect wording → `inferred` (also soft).
  const tg = brief.toggles;
  const NONSTOP = /\bnon-?stops?\b|\bdirect flights?\b/;
  if (saidSoftly(lower, NONSTOP)) tg.nonstop_only = softToggle();
  else if (/non-?stop only|only non-?stop|direct (?:flights? )?only/.test(lower)) tg.nonstop_only = { on: true, mark: 'read' };
  else if (NONSTOP.test(lower)) tg.nonstop_only = { on: true, mark: 'inferred' };
  if (saidSoftly(lower, /no overnight flights|no red-?eyes?/)) tg.no_overnight = softToggle();
  else if (/no overnight flights/.test(lower)) tg.no_overnight = { on: true, mark: 'read' };
  else if (/red-?eyes?|overnight flights?/.test(lower)) tg.no_overnight = { on: true, mark: 'inferred' };
  if (/checked bags?|check a bag|checking (?:a )?bags?/.test(lower)) tg.checked_bags = { on: true, mark: 'read' };
  if (/free cancell?ation|refundable/.test(lower)) tg.free_cancellation_only = saidSoftly(lower, /free cancell?ation|refundable/) ? softToggle() : { on: true, mark: 'read' };
  if (/separate beds|twin beds|two beds/.test(lower)) tg.separate_beds = saidSoftly(lower, /separate beds|twin beds|two beds/) ? softToggle() : { on: true, mark: 'read' };
  const must = readMustHaves(lower); // Loop 4: each item with its own strength (R25)
  if (must) tg.must_haves = must;

  // --- Hotel class and unchecked wishes (Loop 1, R16–R17) -----------------
  const cls = findHotelClass(text);
  // "ideally a 4-star hotel" → read + soft (AC47b). A budget stay is never a check, so never soft.
  if (cls && cls.on && cls.mark === 'read' && saidSoftly(lower, /\b(?:[1-5]|one|two|three|four|five)[\s-]*stars?\b|★/)) cls.strength = 'soft';
  if (cls) tg.hotel_class = cls;
  brief.wishes = findWishes(text, [brief.anchor.said]);
  readTimesAndBudgetForms(text, lower, brief); // Loop 4 (R26–R27)
  // Loop 7 (R46): two supported cities → a 2-city brief, only with ITINERA_MULTI_CITY on.
  if (opts.multiCity) readMultiCity(text, lower, brief, places);

  return finishBrief(brief, places);
}

function cityNameOf(brief, places) {
  if (brief.destination.value) return places.cities[brief.destination.value].name;
  return brief.destination.ambiguous ? brief.destination.ambiguous[0].toUpperCase() + brief.destination.ambiguous.slice(1) : null;
}

function listWords(items) {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * D-5: what the "Checked bag for each traveler" switch shows. It is on when the
 * traveler asked, or when we assume a bag because the trip is 7 nights or more
 * (spec F5) and they haven't turned it off by hand ({ on: false, mark: 'set' }).
 */
export function checkedBagsSwitch(brief) {
  const t = brief.toggles.checked_bags;
  const assumed = !t.on && t.mark !== 'set' && (brief.dates.nights || 0) >= 7;
  return { on: t.on || assumed, assumed, state: t.on ? 'On' : assumed ? 'On · assumed for a week or more' : 'Off' };
}

/** PM-3: "for two" / "for 3" → 3, or null. Only 2–6: one is "just me", more is past R4. */
export function forParty(lower) {
  const m = /\bfor\s+(2|3|4|5|6|two|three|four|five|six)\b(?!\s*(?:[,.]\d|-?\s*(?:nights?|days?|weeks?|months?|hours?|hrs?|h\b|stars?|★|beds?|bedrooms?|rooms?|k\b|\$|usd|dollars?|grand|bags?|stops?|(?:-|–|to|or)\s*\d|(?:to|or)\s+(?:three|four|five|six|seven|eight|nine|ten)\b)))/.exec(lower);
  return m ? toNumber(m[1]) : null;
}

/** Recompute questions and limits after any change. */
export function finishBrief(brief, places) {
  fixMultiCity(brief); // Loop 7: nights add up, or the split is asked again
  // Briefs made before Loop 1 (or by tests) have no class toggle or wishes yet.
  if (!brief.toggles.hotel_class) brief.toggles.hotel_class = defaultHotelClass();
  if (!Array.isArray(brief.wishes)) brief.wishes = [];
  // Bags: 1 carry-on each by default; a checked bag each from 7 nights or when asked (spec F5),
  // unless the traveler turned the checked-bag switch off by hand (D-5).
  const checked = checkedBagsSwitch(brief).on;
  brief.bags = {
    value: checked ? 'Carry-on + checked bag each' : 'Carry-on each',
    mark: brief.toggles.checked_bags.on ? brief.toggles.checked_bags.mark : 'default',
  };
  keepStopAirports(brief);
  brief.questions = briefQuestions(brief, places);
  brief.unsupported = unsupportedReason(brief);
  if (!brief.anchor.value && brief.destination.value) {
    const d = places.cities[brief.destination.value];
    brief.anchor = { value: d.anchor || d.name, mark: 'default', said: null };
  }
  return brief;
}

/**
 * Roadmap 11 (NOAIR per stop, more than one stop): the airports already chosen for the other stops of a 2+ stop trip,
 * one per stop, each still a stop of the trip and not the stop the current question (brief.gateway) is about.
 * They are the traveler's answers: the search flies each stop in and out there; hotels stay in the place.
 */
function keepStopAirports(brief) {
  const stops = Array.isArray(brief.cities) && brief.cities.length > 1 ? brief.cities.map((c) => c.value) : [];
  const cur = brief.gateway && brief.gateway.for;
  const seen = new Set();
  const kept = (Array.isArray(brief.stop_airports) ? brief.stop_airports : []).filter((g) => {
    const ok = g && typeof g === 'object' && typeof g.for === 'string' && stops.includes(g.for) && g.for !== cur && !seen.has(g.for) && typeof g.airport === 'string';
    if (ok) seen.add(g.for);
    return ok;
  });
  if (kept.length) brief.stop_airports = kept; else delete brief.stop_airports;
}

/** At most 3 questions, in the order where, when, who (design §4.2). */
/** Airport options as sent by the server (types only): { airport, city, country, tz, lat, lng, minutes, mode }, ≤ 3. */
export function airportOptions(value) {
  const ok = [];
  for (const o of Array.isArray(value) ? value : []) {
    if (!o || typeof o !== 'object' || typeof o.airport !== 'string' || !/^[A-Z]{3}$/.test(o.airport) || ok.some((x) => x.airport === o.airport)) continue;
    const city = typeof o.city === 'string' ? o.city.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!city || /[<>{}]/.test(city) || !Number.isFinite(o.lat) || !Number.isFinite(o.lng) || Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180) continue;
    ok.push({ airport: o.airport, city, country: typeof o.country === 'string' && /^[A-Z]{2}$/.test(o.country) ? o.country : '', tz: typeof o.tz === 'string' ? o.tz.slice(0, 40) : '',
      lat: o.lat, lng: o.lng, minutes: Number.isInteger(o.minutes) && o.minutes > 0 ? o.minutes : 0, mode: ['train', 'bus', 'car', 'ferry'].includes(o.mode) ? o.mode : '',
      // ASK-1: the AI's reason for its rank, and the cached-fare fact (a count, -1 = unchecked), shown with the option.
      ...(typeof o.why === 'string' && o.why.trim() ? { why: o.why.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) } : {}),
      ...(Number.isInteger(o.fares) && o.fares >= -1 ? { fares: o.fares } : {}) });
    if (ok.length >= 3) break;
  }
  return ok;
}

export function briefQuestions(brief, places) {
  const q = [];
  if (!brief.origin.value && brief.trip_start !== 'none') q.push({ id: 'origin', text: 'Where are you flying from?', kind: 'city' }); // P5: stay-only flies nowhere
  if (brief.destination.ambiguous) {
    const a = places.ambiguous[brief.destination.ambiguous];
    q.push({ id: 'destination', text: a.question, kind: 'choice', options: a.options.map((k) => ({ value: k, label: places.cities[k].name })) });
  } else if (!brief.destination.value) q.push({ id: 'destination', text: 'Where do you want to go?', kind: 'city' });
  // NOAIR-1: a place with no airport of its own: which airport the flights go to, before any search (hotels stay there).
  const air = brief.destination.value ? airportQuestion(brief, places) : null;
  if (air) q.push(air);
  // NOAIR-2: a search found no flights to the trip's airport: fly to a bigger one near the place instead? (hotels stay)
  const nf = brief.destination.value && !air ? noFlightsQuestion(brief, places) : null;
  if (nf) q.push(nf);
  if (!brief.dates.start && brief.dates.window) q.push(weekQuestion(brief));
  else if (!brief.dates.start) q.push({ id: 'dates', text: 'When do you want to go?', kind: 'dates', nights: brief.dates.nights });
  if (brief.travelers.adults === null) {
    q.push({ id: 'travelers', text: 'How many travelers?', kind: 'choice', options: ['1', '2', '3', '4'].map((v) => ({ value: v, label: v === '4' ? '4 adults' : v === '1' ? 'Just me' : `${v} adults` })) });
  } else if (brief.travelers.ages_missing) {
    q.push({ id: 'child_ages', text: 'How old are the children?', kind: 'ages', count: brief.travelers.children.length });
  }
  // Loop 7/8 (R46–R47, R54): the nights split, then how to get between the cities: after where, when and who.
  q.push(...multiCityQuestions(brief, places));
  // RESORT-2: what the stay is about, when the AI is unsure (never guessed), or a resort asked for on a 2-place trip.
  const stay = stayQuestion(brief, places);
  if (stay) q.push(stay);
  // STOPS-1: how many stops is fine, after where, when and who.
  const stops = stopsQuestion(brief);
  if (stops) q.push(stops);
  return mergeAiQuestions(q.slice(0, 3), brief);
}

// ---- AI pages phase 2 (AQ1–AQ3): the questions the AI reading picked ----------------
// brief.ai_questions = [{id, ask}] from the Claude reading (lib/intake/index.ts);
// absent for a keyword reading, so today's questions are used unchanged.
// brief.ai_answered = the ids the traveler answered on the page.

/** Our wording when the model's is missing or unusable. */
const AI_ASK = {
  dates: 'When do you want to go?', travelers: 'Who is coming?', children_ages: 'How old are the children?',
  nights_split: 'How many nights in each city?', between: 'How will you get between the cities?',
  budget: 'Do you have a budget in mind?', walk: 'How far are you happy to walk from the hotel?',
  connections: 'How long a connection is fine?', cabin: 'Which cabin would you like?', hotel_class: 'What kind of hotel?',
  seats: 'Do you want to choose your seats? It often costs extra on basic fares.',
};
/** The model's id → the code's question id for the same thing. */
const CODE_ID = { children_ages: 'child_ages', nights_split: 'city_nights' };
/** The code always asks these itself; the model can't reword them (merge rule). */
const REQUIRED_IDS = new Set(['origin', 'destination', 'dates']);
const usd = (n) => `$${n.toLocaleString('en-US')}`;
const opt = (label, ...set) => ({ label, value: { set } }); // set = [[field, value], …] for setBriefField

/**
 * The fixed answers for a question type (the chip menus' options), or null when
 * there is nothing to ask any more (answered, set by hand, or not this trip).
 */
export function aiQuestionOptions(id, brief) {
  const t = brief.travelers;
  const tg = brief.toggles;
  if (id === 'travelers') {
    if (t.mark === 'set') return null;
    return [['Just me', 1], ['2 adults', 2], ['3 adults', 3], ['4 adults', 4]]
      .map(([label, adults]) => opt(label, ['travelers', { adults, children: [] }]));
  }
  if (id === 'children_ages') {
    // Ages missing for known children is the code's own question (merged below); none named → how many first.
    if (t.mark === 'set' || t.children.length) return null;
    const adults = t.adults || 2;
    return [opt('No children', ['travelers', { adults, children: [] }]),
      ...[1, 2, 3].map((n) => opt(`${n} ${n === 1 ? 'child' : 'children'}`, ['travelers', { adults, children: Array(n).fill(null) }]))];
  }
  if (id === 'budget') {
    if (brief.budget.mark === 'set') return null;
    return [opt('No budget', ['budget', null]), ...[2000, 3000, 4000, 6000].map((n) => opt(`About ${usd(n)} all in`, ['budget', n]))];
  }
  if (id === 'walk') {
    if (tg.walkable.mark === 'set') return null;
    return [...[10, 15, 20, 30].map((n) => opt(`Up to ${n} min walk`, ['toggle:walkable', { on: true, max_walk_min: n, transit_ok: false, strength: 'hard' }])),
      opt('Any distance (no walk check)', ['toggle:walkable', { on: false, transit_ok: false }])];
  }
  if (id === 'connections') {
    if (tg.nonstop_only.mark === 'set' || (brief.prefs && brief.prefs.max_layover_min && brief.prefs.max_layover_min.source === 'set')) return null;
    return [opt('Nonstop only', ['toggle:nonstop_only', { on: true, strength: 'hard' }]),
      opt('Connections up to 3 h', ['pref:max_layover_min', 180]), opt('Up to 5 h (our usual)', ['pref:max_layover_min', null]),
      opt('Up to 8 h is fine', ['pref:max_layover_min', 480])];
  }
  if (id === 'cabin') {
    if (brief.cabin.mark === 'set') return null;
    return CABINS.map((c) => opt(CABIN_LABELS[c], ['cabin', c]));
  }
  if (id === 'hotel_class') {
    if (tg.hotel_class.mark === 'set') return null;
    return [opt('Any hotel class', ['toggle:hotel_class', { on: false, budget: false, strength: 'hard' }]),
      ...[3, 4, 5].map((n) => opt(`${n}★ or more`, ['toggle:hotel_class', { on: true, min_stars: n, budget: false, strength: 'hard' }])),
      opt('Budget stay · class not checked', ['toggle:hotel_class', { on: false, budget: true, strength: 'hard' }])];
  }
  if (id === 'seats') {
    // Kamal: the fare with seat selection. Already read from their words or set on its chip → nothing to ask.
    if (brief.prefs && brief.prefs.seats) return null;
    return [opt('Yes, show fares with seat choice', ['pref:seats', 'choose']), opt('No, any seat is fine', ['pref:seats', 'any'])];
  }
  return null; // dates, nights_split, between: only through the code's own questions
}

/**
 * Merge rule (spec AQ3): the code's questions stay and come first; a model
 * question for the same thing only rewords it (never origin, destination or
 * dates). The model's other questions fill the slots left, up to 3 in total.
 */
export function mergeAiQuestions(code, brief) {
  const ai = Array.isArray(brief.ai_questions) ? brief.ai_questions : null;
  if (!ai) return code;
  const done = new Set(brief.ai_answered || []);
  const out = code.map((q) => ({ ...q }));
  const seen = new Set();
  for (const item of ai) {
    if (!item || !AI_ASK[item.id] || seen.has(item.id) || done.has(item.id)) continue;
    seen.add(item.id);
    const same = out.find((q) => q.id === (CODE_ID[item.id] || item.id));
    // ASK-1: the AI's choice of how to ask (popup or chat) goes with the question, its own or the code's for the same thing.
    const how = item.ask_as === 'popup' ? { ask_as: 'popup' } : {};
    if (same) { if (!REQUIRED_IDS.has(same.id) && item.ask) same.text = item.ask; Object.assign(same, how); continue; }
    const options = aiQuestionOptions(item.id, brief);
    if (options) out.push({ id: `ai:${item.id}`, ai: item.id, text: item.ask || AI_ASK[item.id], kind: 'choice', options, ...how });
  }
  return out.slice(0, 3);
}

// ---- STOPS-1 (Kamal: "nonstop is very important. let's ask the user at the beginning if they have preferences on number of stops") ----
/**
 * Settled when their words already said it (#57: the reading's nonstop wish, firm or soft, or a stops limit such as
 * "one stop is fine"), or they answered (the toggle set by hand, or this question answered). Then it is never asked.
 */
export function stopsSettled(brief) {
  const t = brief.toggles && brief.toggles.nonstop_only;
  return Boolean((t && (t.on || t.mark === 'set')) || (brief.prefs && brief.prefs.max_stops) || (brief.ai_answered || []).includes('stops'));
}
export const STOPS_TEXT = 'Any preference on stops?';
/** The trip check's stops question: one tap sets the nonstop wish (hard, soft or none); words work through the chat. */
export function stopsQuestion(brief) {
  if (brief.reader !== 'claude' || stopsSettled(brief)) return null;
  return { id: 'ai:stops', ai: 'stops', text: STOPS_TEXT, kind: 'choice', options: [
    opt('Nonstop only', ['toggle:nonstop_only', { on: true, strength: 'hard' }]),
    opt('Nonstop if possible', ['toggle:nonstop_only', { on: true, strength: 'soft' }]),
    opt('Any is fine', ['toggle:nonstop_only', { on: false }]),
  ] };
}

// ---- RESORT-2 (Kamal: "AI should understand a search is resort targeted (or ask when in doubt)") ----
export const STAY_ASK_TEXT = 'A beach resort, or a place in town?';
/**
 * The stay question from the trip's one decision (brief.stay_ask, lib/stay-style.ts): unsure = which kind of stay;
 * two = resort search works for one destination, with the offer to plan just that one. null when there is none.
 */
export function stayQuestion(brief, places) {
  const a = brief.stay_ask;
  if (!a || (brief.ai_answered || []).includes('stay')) return null;
  if (a.why === 'two') {
    if (!Array.isArray(brief.cities) || brief.cities.length < 2) return null;
    const name = (k) => (places.cities[k] || {}).name || k;
    const one = a.place && a.toggle && brief.cities.some((c) => c.value === a.place) ? [a.place] : brief.cities.map((c) => c.value);
    return { id: 'ai:stay', ai: 'stay', kind: 'choice',
      text: `Resort search works for one destination. Plan just ${one.map(name).join(' or ')}?`,
      options: [...one.map((k) => opt(`Just ${name(k)}`, ['stay_one', k])), opt('Keep both places', ['stay_decision', 'city'])] };
  }
  return { id: 'ai:stay', ai: 'stay', kind: 'choice', text: a.text || STAY_ASK_TEXT, options: [opt('A resort', ['stay_decision', 'resort']), opt('A place in town', ['stay_decision', 'city'])] };
}
/** The stay decision applied as the traveler answered it: the kind of stay, the region (hotels) and the gateway (flights). */
function applyStayAsk(b, places) {
  const a = b.stay_ask;
  delete b.stay_ask;
  if (!a || !a.toggle) return;
  b.toggles.stay_style = { ...a.toggle, mark: 'set' };
  delete b.toggles.stay_style.lean;
  const area = a.area ? checkStayArea({ ...a.area, source: 'set' }, places, b.destination.value) : null;
  if (!area) return;
  b.prefs = { ...(b.prefs || {}), area };
  b.anchor = { value: area.name, mark: 'inferred', said: null };
  if (a.gateway) b.gateway = a.gateway;
}

/** The traveler picks answer `i` of an AI question: apply it, and don't ask that again. */
export function answerAiQuestion(brief, q, i, places) {
  let b = JSON.parse(JSON.stringify(brief));
  b.ai_answered = [...new Set([...(b.ai_answered || []), q.ai])];
  b = finishBrief(b, places);
  for (const [field, value] of q.options[i].value.set) b = setBriefField(b, field, value, places);
  return b;
}

/**
 * "Which week in early October?" with two tap answers (design §8). Uses the
 * nights the traveler gave, else 7. The year is the next one where the first
 * option is still ahead of `brief.today`.
 */
export function weekQuestion(brief) {
  const w = brief.dates.window;
  const nights = brief.dates.nights || 7;
  const today = brief.today || new Date().toISOString().slice(0, 10);
  // dates-fix §2: start days spread across the whole window (up to 4), not two fixed days.
  return { id: 'dates', text: `Which week in ${w.label}?`, kind: 'choice', options: windowWeeks(w, nights, today), nights };
}

function addDaysIso(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** R4: the v0 trip shape. Returns null when supported, else the reason. */
export function unsupportedReason(brief) {
  const people = (brief.travelers.adults || 0) + brief.travelers.children.length;
  if (people > 6) return 'travelers';
  const multi = multiCityReason(brief); // Loop 7 (R48): 3+ cities, nights per city, one-way
  if (multi) return multi;
  if (brief.extra_destinations.length > 0) return 'destinations';
  if (brief.dates.nights !== null && (brief.dates.nights > 21 || brief.dates.nights < (openEnd(brief) ? 0 : 1))) return 'nights';
  return null;
}

/**
 * Live fix (Kamal, rev 00218: the one-size line said "one destination" and "edit the details above", neither true on
 * the one page): what the trip asks for that we can't plan yet, said for its own reason, with the places as answers.
 * → { text, choices } (choices: reply buttons, ≤ 3; [] when the answer is a number).
 */
export function unsupportedText(brief, places) {
  const r = brief && brief.unsupported;
  if (r === 'travelers') return { text: 'Up to 6 travelers in one trip for now. How many are going?', choices: [] };
  if (r === 'nights') return { text: 'Up to 21 nights per trip for now. How many nights should we plan?', choices: [] };
  const name = (k) => (k && places && places.cities && places.cities[k] ? places.cities[k].name : k);
  const firsts = Array.isArray(brief && brief.cities) && brief.cities.length ? brief.cities.map((c) => name(c.value)) : [name(brief && brief.destination && brief.destination.value)];
  const all = [...new Set([...firsts, ...((brief && brief.extra_destinations) || [])].filter((x) => typeof x === 'string' && x))];
  return { text: `I can plan up to ${MAX_CITIES} cities in one trip. Which should we plan?`, choices: all.slice(0, 3).filter((x) => x.length <= 24) };
}

/**
 * The traveler edits a field on the brief (AC3). The field becomes 'set'.
 * field: 'origin' | 'destination' | 'dates' | 'travelers' | 'budget' | 'anchor' | 'toggle:<name>'
 */
export function setBriefField(brief, field, value, places) {
  const b = JSON.parse(JSON.stringify(brief));
  if (field === 'origin') {
    b.origin = { value, mark: 'set' };
    b.notes = b.notes.filter((n) => !/as a starting point yet\. Name the nearest/.test(n)); // answered
  } else if (field.startsWith('pref:')) {
    // Loop 10 (R66): a value picked on a pref chip is the traveler's (source 'set'); null = our usual.
    const key = field.slice(5);
    b.prefs = { ...(b.prefs || {}) };
    if (value === null || value === undefined) delete b.prefs[key];
    else b.prefs[key] = { ...(b.prefs[key] || {}), value, said: '', source: 'set' };
    if (key === 'area') {
      // AQ5: an area picked on its chip is looked up in places.json (name, coordinates) and measured to.
      // HOTEL-1: or a place the AI read from their words, with its own point, radius and core (checked: checkStayArea).
      const ai = value && typeof value === 'object' ? checkStayArea({ ...value, source: 'set' }, places, b.destination.value) : null;
      const a = ai || (value === null || value === undefined || typeof value === 'object' ? null : findArea(places, b.destination.value, value));
      if (ai) b.prefs.area = ai;
      else if (a) b.prefs.area = { value: a.key, name: a.name, lat: a.lat, lng: a.lng, said: '', source: 'set' };
      else delete b.prefs.area;
      const d = places.cities[b.destination.value];
      b.anchor = a ? { value: a.name, mark: 'set', said: null } : { value: d ? d.anchor || d.name : null, mark: 'default', said: null };
    }
  } else if (field === 'cities') {
    // UX-2 (Kamal: compare places): another city pair for a 2-city trip, in visiting order ([{ value }] or keys);
    // each position keeps its nights unless given, and the way between stays as it was answered.
    const prev = Array.isArray(b.cities) ? b.cities : [];
    b.cities = value.map((v, i) => {
      const key = typeof v === 'string' ? v : v.value;
      const pc = places.cities[key] || {};
      const nights = v && Number.isInteger(v.nights) ? v.nights : prev[i] ? prev[i].nights : null;
      return { value: key, nights, mark: 'set', anchor: { value: pc.anchor || pc.name || key, mark: 'default' } };
    });
    b.destination = { value: b.cities[0].value, mark: 'set', ambiguous: null };
    // RESORT-2 (Kamal): resort search is for one destination. A 2-city trip is searched as any 2-city trip, and the wish is
    // said (the question offers to plan just the one), never ignored silently.
    const st = b.toggles.stay_style;
    if (st && st.on && !st.lean && (st.strength === 'hard' || st.mark !== 'inferred')) {
      const at = b.prefs && b.prefs.area && b.prefs.area.spread ? b.prefs.area : null;
      const own = b.cities.find((c) => at && checkStayArea(at, places, c.value));
      b.stay_ask = { why: 'two', place: own ? own.value : '', ...(own ? { toggle: st, area: at, gateway: b.gateway || null } : {}) };
      b.ai_answered = (b.ai_answered || []).filter((x) => x !== 'stay');
    }
    if (st) delete b.toggles.stay_style;
    delete b.gateway;
    delete b.airport_for;
    delete b.airport_other;
    if (b.prefs && b.prefs.area && b.prefs.area.spread) { b.prefs = { ...b.prefs }; delete b.prefs.area; b.anchor = { value: null, mark: 'default', said: null }; }
    const d0 = places.cities[b.cities[0].value] || {};
    if (b.anchor.mark === 'default' || !b.anchor.value) b.anchor = { value: d0.anchor || d0.name || b.cities[0].value, mark: 'default', said: null };
  } else if (field === 'city_nights') {
    // Loop 7: "4 in Lisbon, 3 in Porto" from the nights question (value = [4, 3]).
    b.cities = b.cities.map((c, i) => ({ ...c, nights: value[i], mark: 'set' }));
  } else if (field === 'between') {
    // Loop 7: the traveler's answer to "How do you want to get from Lisbon to Porto?": the first hop not answered
    // (trip model P5: one hop at a time, in trip order), else the first. { mode, at } names the hop (the chat's
    // "train from Porto to Barcelona": the hop into stop at + 1).
    const hops = (Array.isArray(b.between) ? b.between : []).slice();
    const n = Math.max(1, (Array.isArray(b.cities) ? b.cities.length : 2) - 1);
    while (hops.length < n) hops.push({ mode: null, mark: 'default', said: null });
    const named = value && typeof value === 'object' && Number.isInteger(value.at) && value.at >= 0 && value.at < n ? value.at : -1;
    const i = named >= 0 ? named : Math.max(0, hops.findIndex((h) => !h || !h.mode));
    hops[i] = { mode: value && typeof value === 'object' ? value.mode : value, mark: 'set', said: null };
    b.between = hops.slice(0, n);
  } else if (field === 'trip') {
    // Trip model P5 (decision 122): a whole-trip edit (the chat's add / drop / reorder a stop, own place, where it
    // ends), made on the Trip by editTrip and given back as views(): the stops, the hops, the shape and the dates.
    const v = value || {};
    const stops = Array.isArray(v.cities) && v.cities.length >= 2 ? v.cities : null;
    const first = stops ? stops[0].value : v.destination && v.destination.value;
    if (!first || !places.cities[first]) return finishBrief(b, places);
    if (stops) {
      b.cities = stops.map((c) => { const pc = places.cities[c.value] || {}; const was = (b.cities || []).find((x) => x.value === c.value); return { value: c.value, nights: c.nights, mark: 'set', anchor: (was && was.anchor) || { value: pc.anchor || pc.name || c.value, mark: 'default' } }; });
      b.between = (v.between || []).map((h) => ({ mode: h && h.mode ? h.mode : null, mark: h && h.mode ? h.mark || 'set' : 'default', said: (h && h.said) || null }));
    } else { delete b.cities; delete b.between; }
    if (b.destination.value !== first) { b.destination = { value: first, mark: 'set', ambiguous: null }; delete b.gateway; delete b.no_flights; delete b.airport_offer; delete b.airport_options; }
    if (v.own_stays && v.own_stays.length) b.own_stays = [...v.own_stays]; else delete b.own_stays;
    if (v.trip_start === 'none') b.trip_start = 'none'; else delete b.trip_start;
    if (v.trip_end) b.trip_end = v.trip_end; else delete b.trip_end;
    if (v.origin && v.origin.value) b.origin = { value: v.origin.value, mark: v.origin.mark || 'set' };
    if (v.dates && v.dates.start && v.dates.end) b.dates = { ...b.dates, start: v.dates.start, end: v.dates.end, nights: dayDiff(v.dates.start, v.dates.end), mark: 'set' };
    else if (v.dates && Number.isInteger(v.dates.nights)) b.dates = { ...b.dates, nights: v.dates.nights };
    delete b.unsupported_reason;
    b.extra_destinations = [];
    if (b.airport_for && !(b.cities || []).some((c) => c.value === b.airport_for)) { delete b.airport_for; delete b.no_flights; delete b.airport_options; delete b.airport_offer; if (b.gateway && b.gateway.for && b.gateway.for !== b.destination.value) delete b.gateway; }
  } else if (field === 'booking') {
    // Kamal's chat-rules review (2026-12-16): flights and hotels wanted or not, as the AI read their words ({ flights,
    // stays }: 'yes' | 'no' | ''), on the trip model's own fields: no flights = stays only, no hotels = their own place.
    const v = value || {};
    if (v.flights === 'no') { b.trip_start = 'none'; delete b.trip_end; } else if (v.flights === 'yes') delete b.trip_start;
    const stops = Array.isArray(b.cities) && b.cities.length ? b.cities.map((c) => c.value) : [b.destination && b.destination.value].filter(Boolean);
    if (v.stays === 'no') b.own_stays = stops; else if (v.stays === 'yes') delete b.own_stays;
  } else if (field === 'gateway') {
    // RESORT-2: the airport of a stay region (flights only), checked; none = the place's own.
    const g = b.prefs && b.prefs.area && b.prefs.area.spread ? checkGateway(value, [b.prefs.area]) : null;
    if (g) b.gateway = g; else delete b.gateway;
  } else if (field === 'flight_airport') {
    // NOAIR-1: the airport the flights go to for a place with none of its own (checked again); hotels stay in the place.
    const g = airportChoice(b, places, value);
    if (g) {
      b.gateway = g; delete b.airport_other; delete b.airport_nf_other;
      if (g.for && Array.isArray(b.stop_airports)) b.stop_airports = b.stop_airports.filter((x) => x.for !== g.for); // the stop's newest answer
    }
  } else if (field === 'no_flights') {
    // NOAIR-2: the airports a search found no usable flight to (from the result); the question then asks about the others.
    const codes = (Array.isArray(value) ? value : []).filter((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c));
    if (codes.length) b.no_flights = [...new Set(codes)].slice(0, 4); else delete b.no_flights;
    delete b.airport_nf_other;
  } else if (field === 'airport_offer') {
    // NOAIR-3: the other airports the server's fact check kept (cached fares from the origin), in its order.
    const codes = (Array.isArray(value) ? value : []).filter((c) => typeof c === 'string' && /^[A-Z]{3}$/.test(c));
    if (codes.length) b.airport_offer = [...new Set(codes)].slice(0, 3); else delete b.airport_offer;
  } else if (field === 'airport_options') {
    // The server's own options after "no flights" (its no_flights.options), kept so the question never depends on the
    // page's copy of the place. Types only (an IATA code, a city, a point); at most 3.
    const ok = airportOptions(value);
    if (ok.length) b.airport_options = ok; else delete b.airport_options;
  } else if (field === 'airport_for') {
    // NOAIR per stop (trip model P5): the stop with no usable flight (the server's no_flights.for); another stop starts over.
    // Roadmap 11: the stops settled before keep their airport (stop_airports), and this stop gets its own question.
    const ok = typeof value === 'string' && Array.isArray(b.cities) && b.cities.some((c) => c.value === value);
    if (ok && b.airport_for !== value) {
      delete b.no_flights; delete b.airport_options; delete b.airport_offer; delete b.airport_nf_other;
      const kept = (Array.isArray(b.stop_airports) ? b.stop_airports : []).filter((x) => x && x.for !== value && !(b.gateway && x.for === b.gateway.for));
      if (b.gateway && b.gateway.for && b.gateway.for !== value) kept.push(b.gateway);
      const mine = (Array.isArray(b.stop_airports) ? b.stop_airports : []).find((x) => x && x.for === value);
      if (mine) b.gateway = mine; else if (b.gateway && b.gateway.for && b.gateway.for !== value) delete b.gateway;
      if (kept.length) b.stop_airports = kept; else delete b.stop_airports;
      b.ai_answered = (b.ai_answered || []).filter((x) => !String(x).startsWith('airport_nf'));
    }
    if (ok) b.airport_for = value; else delete b.airport_for;
  } else if (field === 'airport_nf_other') {
    // NOAIR-2: "Another airport": the second step names the AI's others (or the traveler types one).
    b.airport_nf_other = true;
  } else if (field === 'airport_other') {
    // NOAIR-1: "Another airport": the second step names the AI's others (or the traveler types one).
    b.airport_other = true;
    b.ai_answered = (b.ai_answered || []).filter((x) => x !== 'airport_alt');
  } else if (field === 'stay_decision') {
    // RESORT-2: the answer to the stay question: a resort (the decision's region and airport), or a place in town.
    if (value === 'resort') applyStayAsk(b, places); else delete b.stay_ask;
  } else if (field === 'stay_one') {
    // RESORT-2: just this place of a 2-place trip, with the resort wish; a place the AI gave no region for keeps its city.
    const a = b.stay_ask;
    const one = setBriefField({ ...b, stay_ask: undefined }, 'destination', value, places);
    if (a && a.place === value) { one.stay_ask = a; applyStayAsk(one, places); }
    else if (a) one.toggles.stay_style = { on: true, kind: 'resort', strength: 'hard', mark: 'set', said: '' };
    return finishBrief(one, places);
  } else if (field === 'destination') {
    const wasTwo = Array.isArray(b.cities) && b.cities.length > 1;
    const pa = b.prefs && b.prefs.area && b.prefs.area.spread ? b.prefs.area : null;
    const pc = places.cities[value];
    const samePlace = b.destination.value === value || Boolean(wasTwo && b.stay_ask && b.stay_ask.place === value) || Boolean(pa && pc && kmApart(pa.lat, pa.lng, pc.anchor_lat, pc.anchor_lng) <= SAME_REGION_KM);
    // Picking one destination makes it a 1-city trip again.
    delete b.cities;
    delete b.between;
    delete b.airport_for; // P5: the stop an airport question was about
    delete b.unsupported_reason;
    // Live fix (rev 00218): the other places read go too (the summary shows one place; they kept the trip unsearchable).
    b.extra_destinations = [];
    b.destination = { value, mark: 'set', ambiguous: null };
    b.extra_destinations = [];
    // RESORT-1: the kind of stay guessed from the old place goes with it (the traveler's own words stay).
    // RESORT-2: the same place picked again, or the town of its stay region (the chat's "just Nassau"), keeps the decision made for it.
    if (!samePlace) { delete b.gateway; delete b.stay_ask; delete b.airport_other; delete b.no_flights; delete b.airport_offer; delete b.airport_options; delete b.airport_nf_other; }
    if (!samePlace && b.toggles.stay_style && b.toggles.stay_style.lean) delete b.toggles.stay_style;
    if (!samePlace && b.prefs && b.prefs.area && b.prefs.area.spread) { delete b.prefs.area; b.anchor = { value: null, mark: 'default', said: null }; }
    // RESORT-2: just the place of a 2-place trip their resort wish was about (said in words): the wish applies there.
    if (b.stay_ask && b.stay_ask.why === 'two' && wasTwo) { if (b.stay_ask.place === value) applyStayAsk(b, places); else delete b.stay_ask; }
    // The traveler picked one destination, so the PM-1 notes are answered.
    b.notes = b.notes.filter((n) => !/^We read \d+ destinations|on our map yet\. Check the spelling/.test(n));
    const d = places.cities[value];
    if (b.anchor.mark === 'default' || !b.anchor.value) b.anchor = { value: d.anchor || d.name, mark: 'default', said: null };
  } else if (field === 'dates') {
    // R60 (AC115): a pick keeps the stated window, so the date panel reopens in Weeks mode.
    b.dates = { start: value.start, end: value.end, nights: dayDiff(value.start, value.end), mark: 'set', ...(b.dates && b.dates.window ? { window: b.dates.window } : {}) };
    if (!b.dates.start || !brief.dates || brief.dates.start !== b.dates.start || brief.dates.end !== b.dates.end) { delete b.no_flights; delete b.airport_offer; delete b.airport_options; delete b.airport_nf_other; } // NOAIR-2: "on these dates"
  } else if (field === 'travelers') {
    b.travelers = { adults: value.adults, children: value.children || [], mark: 'set', ages_missing: (value.children || []).some((a) => a === null) }; // null = age still to ask (AQ1)
  } else if (field === 'budget') b.budget = { amount: value || null, mark: 'set' };
  else if (field === 'anchor') b.anchor = { ...b.anchor, value, mark: 'set' };
  else if (field === 'cabin') b.cabin = { value: CABINS.includes(value) ? value : 'economy', mark: 'set' };
  else if (field.startsWith('toggle:')) {
    const name = field.slice(7);
    b.toggles[name] = { ...b.toggles[name], ...value, mark: 'set' };
    if (name === 'stay_style') { delete b.toggles[name].lean; b.toggles[name].said = ''; delete b.stay_ask; } // RESORT-1: theirs now, not our guess (RESORT-2: and the stay question is answered)
  }
  return finishBrief(b, places);
}

/**
 * Guesses in a brief: fields and toggles marked `inferred` (shown with an
 * outline). Used for the Searching count and to decide whether the traveler
 * must look at the brief before the search starts.
 */
export function briefGuesses(brief) {
  const fields = [brief.origin, brief.destination, brief.dates, brief.travelers, brief.anchor].filter((f) => f && f.mark === 'inferred').length;
  const toggles = Object.values(brief.toggles).filter((t) => t && t.on && t.mark === 'inferred').length;
  return fields + toggles;
}

/**
 * Designer loop-1 §3.2: after "Plan it", go straight to the search when there
 * is nothing to ask, nothing guessed and nothing to flag. Returns true when
 * "Check your trip" must be shown first. Notes and R17 wishes count as
 * something to flag, so nothing the traveler wrote is dropped unseen.
 */
export function tripNeedsCheck(brief) {
  return Boolean(brief.unsupported) || brief.questions.length > 0 || briefGuesses(brief) > 0
    || brief.notes.length > 0 || (brief.wishes || []).length > 0;
}

/** Which sample route (if any) matches the brief. */
export function sampleRouteFor(brief, places) {
  const key = `${brief.origin.value}>${brief.destination.value}`;
  return places.sample_routes.includes(key) ? key : null;
}
