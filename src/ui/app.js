// Itinera: the page (v3 Studio). Used by both the Phase 0 prototype and the
// Phase 1 app.
//
// This file only renders and wires clicks. Every number, label, check and plan
// comes from the tested modules it imports (curation engine, present.js view
// models, intake parser). Where the brief is read and where the search runs is
// the *backend* passed to startApp():
//   - src/ui/backend-local.js   Phase 0: keyword parser + sample data + engine, in the page
//   - src/ui/backend-remote.js  Phase 1: POST /api/trips, streamed POST /api/search
// Live chips while typing always use the keyword parser, so typing costs nothing.
//
// Screens (one hash route each, so Back works): Home #/ → Check your trip #/trip →
// Searching #/search → Plans #/plans → Plan #/plan/<key>. Also #/how, #/about.
// Share link (src/ui/share.js): a finished search lives at #/trip/<run_id> (and
// #/trip/<run_id>/plan/<key>), which reopens it from the store with no new search.
// Check your trip is skipped when there is nothing to ask, guess or flag
// (Designer loop-1 §3.2), and the answer to its last question starts the search.

import { parseTrip, setBriefField, weekQuestion, unsupportedText, CABINS, CABIN_LABELS, briefGuesses, tripNeedsCheck, checkedBagsSwitch, isMultiCity, betweenOptions, finishBrief, multiCityDates, splitOptions, answerAiQuestion } from '../intake/parse.js';
import { styleWant, styleFirm, styleSpread, styleChipText, styleMenu, stylePlural, kindsText } from '../curation/style.js';
import { prefChips, prefMenuItems, anchorPoint, reasonText, stayAreaText, cityAreas } from '../curation/prefs.js';
import { swapOptions, swapPart } from '../curation/pick.js';
import { dateWindow, panelNights, weekOptions, weeksHeader, calendarTap, calendarEnd, calendarStatus, shiftMonth, firstMonth, monthGrid, moveDay, proposalWeeks, proposalLegend } from './dates.js';
import {
  comparisonTable, flightTable, stayTable, breakdownRows, bookRows, howWePicked, noteText, titleFor,
  blockingSentence, relaxationRows, relaxedNote, R13_LABEL, BOOK_NOTE, TOTALS_NOTE, bookPanel, whyText, staySubline,
  fewerLine, countsLine, uncheckedNotes, deadEndLine, ZERO_PASSED_TEXT, SEPARATE_TICKETS_TEXT,
  comparisonKeyLine, nearFlightsTable, TIME_TO_PLACE_TEXT, walkChipText, walkMenuItems, stayFacts, shortDescription,
  searchTimeHint, searchSlowAfterMs, searchStepLine, searchFailure, partyTotalLine, totalCovers, planIncludes, leadParts, nearbyLines, searchChatLines,
} from '../curation/present.js';
import { isSoft, softWish, walkLimit } from '../curation/checks.js';
import { journeyRows } from '../curation/journey.js';
import { fmtMoney, fmtDateRange, addDays, fmtTime, nightsBetween, fmtDuration, localDate, fmtShortDate } from '../curation/time.js';
import { missCaveat, isNearMiss } from '../curation/options.js';
import {
  multiComparisonTable, multiPlansSub, multiNotesOrder, multiPlanHeader, multiFlightGroups, multiStayRows,
  multiBreakdown, multiJourneyRows, multiBookPanel, multiSearchRows, multiSearchTitle, multiWhy, multiParts,
} from '../trip/present.js';
import { priceKeyLine, priceLabel, keyTypeOf, unconfirmedLine, unconfirmedTotalLine, unconfirmedStepLine, mostUnconfirmed } from '../curation/labels.js';
import { layoutRows, layoutSections, aiAgrees } from '../curation/layout.js';
import { minimap, hotelMap } from '../curation/minimap.js';
import { mixOneCity, mixTwoCity, flightCard, hotelCard, hotelPrice, inPlansText, sectionChecked, cityWindowFor, cityPool, windowText, mapsUrl, UNPRICED_TEXT, hotelWindowLine, NO_HOTEL_PASSES_TEXT, baseCabin, cabinOptions, cabinFlightList, cabinButton, cabinErrorText, CABIN_TEXT, MIX_FLIGHTS, seatStepNote } from '../curation/mix.js';
import { flightPicks, hotelPicks, listView, sameHotel, onePerHotel, journeyPerDirection, FLIGHT_SORTS, FLIGHT_FILTERS, HOTEL_SORTS, hotelFilters, LIST_STEP, rankOptsFor, filterFlights, sortFlights, filterHotels, sortHotels } from '../curation/rank.js';
import { goneText, goneLink } from '../curation/sticky.js';
import { hotelShelves, shelfTest, shelfLabel, shelfMembers, shelfLead, SHELF_KEYS, SHELF_TABLE, CATEGORY_STEP } from '../curation/shelves.js';
import { CARD_FACT_KEYS, CARD_FACTS_MAX, CARD_FACT_NAMES, DETAIL_FACTS, cleanFactKeys, cleanFactPlace, suggestFacts, cardFactItems } from '../curation/card-facts.js';
import { configWithRelaxations } from '../curation/engine.js';
import { compareFlights, compareHotels, COMPARE_MAX } from '../curation/compare.js';
import { pwHeadline, pwAgesLine, pwTrackedLine, pwHistoryRows, pwHistoryCols, pwNextStep, pwIsPlanOf, pwMove } from '../curation/price-watch.js';
import { parseRoute, plansHash, planHash, shareUrl, pricesCheckedLine, staleHead, copyText, copyFeedback, tripUnavailable, samePick } from './share.js';
import { sessionStore, readPlace, writePlace, placeNote } from './place.js';
import { currentSplit, searchedSplit, stepSplit, sameSplit, validSplit, splitBrief, splitText, splitShort, keptPick } from '../curation/split.js';
import { tripsStore, readTrips, recordTrip, updateTrip, removeTrip, clearTrips, tripEntry, tripMeta, tripSummary, compareTrips, TRIPS_MAX, TRIPS_COMPARE } from './trips.js';
import { planIcs, icsFileName, planSummaryText, downloadIcs, sendSummary, sendFeedback } from './takeaway.js';
import { rateStart, rateVisible, rateTap, rateSaved, rateCardHtml } from './rating.js';
import { handoffBlocks, multiHandoffBlocks, tripDays, multiTripDays, HANDOFF_NO_LINK_TEXT, planTransfers, transferText, beforeYouGo, entryItem, LATE_ARRIVAL_TEXT } from '../curation/handoff.js';
import { findStay, detailsHotelId, detailsLines, applyHotelDetails, cardPhotos } from '../curation/hotel-details.js';
import { tripMonths, dayLabel } from '../curation/tripcal.js';
import { tripBar } from '../curation/trip-bar.js';
import { planBlocks, blockIds } from '../trip/blocks.js';
import { briefChain } from '../trip/compose.js';
import { flightCabinLabel, cabinFallbackText } from '../curation/cabin-label.js';
import { arrivalOf, noFlightsText, airportSwitchText, flightAirportOf, flightSearchFailedText } from '../curation/airport.js';
import { groupTrades, aiFits } from '../curation/tradeoff.js';
import { oneCityNights, twoCityNights, cityChipWords, briefLead, askedCityNights, stayWindowLine, shortWords, leaveEarlierBrief, landDate } from '../curation/nights.js';
import { normStep, drawStep, isDefaultDraw, arrFlightFacts, arrHotelFacts, flightTest, hotelTester, scopeKind, isScope, normPlan, planOrder, planMove, flightsFirst, movedParts, arrangeWords, isPlanPart, nonstopLine } from '../curation/arrange.js';
import { artHtml, searchMarkSvg } from './art.js';
// Ask Itinera (docs/specs/ask-itinera.md): the chat panel, wired by askHooks() below.
import { startAsk, startAskOnePage, askSay, askUnsay, askRouteOne, askWaiting, askEcho, askEndWidget, askAvatar, askFreshThread, askThreadFor, askTravelerWords, askWidgetOnLast, askProgress, askProgressEnd, askPull, askOpenThread, askKeepThread, askProposalNow, askAmend, askTapYes, askNotNow, askSendWords } from './chat.js';
import { findControl, actPerform, actEffect, actKind } from './act.js';
// One page, one conversation (docs/design/one-page.md), behind ITINERA_ONE_PAGE: see "One page" below.
import { OP_COPY, OP_THEMES, themeOf, showApply, defaultArrangement, arrangementDigest, sectionBase, sectionName, isOnDemand, summaryItems, summaryHtml, opRedirect } from './onepage.js';
// Calm motion, no jumps (approved backlog 3): every change of the one page moves the same short, soft way.
import { MOTION, calmRise, calmFade, calmGlide, calmScrollTo, calmStop, calmAnchor, calmHold, pinnedBottom, calmRects, calmGlideKeys } from './motion.js';
// Compare plans, phase 1 (decision #97): versions of a trip, the strip and the side-by-side board.
import { versionLabel, versionPlan, keptLine, tileModel, boardModel, versionsDigest, versionFlightKey, searchFailedOf, cabinWords, VERSIONS_MAX, VERSION_COPY } from './versions.js';
// PROFILE-1 (docs/specs/profile.md): what Itinera knows about the traveler, owner-only (lib/prefs.ts).
import { applyProfile, profileOverrides, profileQuestions, learnProposal, rankedForText, profileRank, profileOp, PROFILE_INTRO, profileField, profileValue, fieldText, cleanProfile } from '../curation/profile.js';
import { profilePageHtml, readEditor, profileDialogHtml, rememberHtml, PROFILE_COPY } from './profile-page.js';
import { askPopupHtml } from './ask-popup.js';
// Roadmap #6 (#127): every limit and failure in one voice and one layout (docs/design/limit-states.md).
import { limitStateHtml, limitSay, limitState, blockedKind, localResets, providerDownState } from '../curation/limits.js';
import { watchBookClicks } from './funnel.js';
import { cleanIdeas, mergeIdeas, homeIdeas, ideasEntry, ideasView, ideasStripHtml, ideasBoardHtml, ideasClosedHtml, closeIdea, pickText, IDEAS_COPY } from './discover.js';

// Set by startApp(): { config, places, airports } and the backend.
let DATA = null;
let BACKEND = null;
// ITINERA_ONE_PAGE (startApp env.onePage). Off: every line below behaves exactly as before.
let ONE = false;

// ---- State -------------------------------------------------------------------

const S = {
  text: '',
  brief: null,
  config: null, // DATA.config, replaced by a copy when a relaxation changes a threshold
  sample: true, // the last result was sample data (labels follow it)
  progress: {}, // search step → latest progress event
  searchToken: 0, // bumped by Stop / a new search, so late events from an old one are ignored
  searchState: 'idle', // idle | running | blocked | error
  searchMessage: '',
  searchFail: null, // Polish 3: { kind, title, message, help, retry } when a search failed or was refused
  plansTouched: false, // Polish 3: the traveler scrolled, tapped or typed on Plans, so a late layout must not move it
  relaxed: [], // ids of relaxations in force after "Try this" (D-09)
  undo: [], // snapshots taken before each "Try this", so Undo can restore them
  result: null,
  now: 0,
  runId: null, // share link: the run behind S.result (#/trip/<runId>), when the backend gave one
  checkedAt: '', // when its prices were checked (ISO)
  priceChange: null, // roadmap #23: the compare with the run it re-checked (stored numbers, built by code)
  reopened: false, // S.result came from the store, not a search in this tab
  tripToken: 0, // bumped per reopen, so a slow load can't replace a newer screen
  swaps: {}, // plan key → plan after "Change flight / stay"
  bookOpen: false,
  timers: [],
  ratingOpen: false, // roadmap #7: the server allows rating from the page (ITINERA_RATING_OPEN)
  rate: null, // roadmap #7: the rating card's state for S.runId (src/ui/rating.js)
  cabins: { runId: null, map: {} }, // decision #73: cabins loaded on tap for S.runId (cabin → entry)
  routeName: null, // roadmap #18: the screen drawn, so leaving Plans can keep its place
  nearby: null, // roadmap #3: cheaper dates ±2 days for this search (cached fares), from its {type:"nearby"} event
};

// Roadmap Now #2: the fixed set is only for when nothing else is known (and the sample data's routes in sample mode).
const SAMPLE_ROUTES = [['seattle', 'lisbon'], ['denver', 'mexico_city'], ['boston', 'osaka']];
const CHIPS_MAX = 3;
/** Roadmap Now #2: the AI's places for this month (GET /api/home-picks), loaded once per page; null until then. */
const HP = { places: null, loading: null };
const HP_KEY = 'itinera.homePicks';
/** Load the month's AI picks once (this browser keeps them for the month, so a reload asks nothing). Never throws. */
export function hpLoad() {
  if (HP.places) return Promise.resolve(HP.places);
  if (HP.loading) return HP.loading;
  const month = todayLocal().slice(0, 7);
  try { const k = JSON.parse(localStorage.getItem(HP_KEY) || 'null'); if (k && k.month === month && Array.isArray(k.places) && k.places.length) { HP.places = k.places; return Promise.resolve(HP.places); } } catch { /* none kept */ }
  if (!BACKEND || typeof BACKEND.homePicks !== 'function' || BACKEND.sample) { HP.places = []; return Promise.resolve(HP.places); }
  HP.loading = Promise.resolve().then(() => BACKEND.homePicks()).catch(() => []).then((list) => {
    HP.places = Array.isArray(list) ? list.slice(0, 6) : [];
    HP.loading = null;
    if (HP.places.length) { try { localStorage.setItem(HP_KEY, JSON.stringify({ month, places: HP.places })); } catch { /* the page keeps them */ } }
    return HP.places;
  });
  return HP.loading;
}
/** A city's key in the page's places by its name (or alias), else null. */
function cityKeyByName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n || !DATA || !DATA.places) return null;
  const hit = Object.entries(DATA.places.cities).find(([, c]) => String(c.name || '').toLowerCase() === n || (Array.isArray(c.aliases) && c.aliases.includes(n)));
  return hit ? hit[0] : null;
}
/** Recent trips, newest first ([] when the browser keeps none). */
function recentTrips() { try { return readTrips(myTripsStore()).filter((t) => !t.ideas); } catch { return []; } }
/** A trip row's ends from its key, else from its title ("Seattle → Lisbon 4 → Porto 3"): [from, to] keys or null. */
function tripEnds(t) {
  const parts = String(t.title || '').split(' → ').map((x) => x.replace(/\s+\d+$/, '').trim());
  const key = (k, i) => (k && DATA.places.cities[k] ? k : parts.length > 1 ? cityKeyByName(parts[i]) : null);
  return [key(t.from, 0), key(t.to, 1)];
}
/**
 * Roadmap Now #2: Home's example places for a "where from" / "where to" question: [{ key, name }] (key null for a
 * place the page doesn't know yet; its chip sends the name as the traveler's words). Where from: their remembered
 * home, then their recent trips' starting points. Where to: their recent trips' places, topped up by the AI's
 * picks for this month. The fixed set only when none of that is there. Never the other end of the trip.
 */
export function homeCityChips(kind, b = S.brief) {
  const out = [];
  const add = (key, name) => {
    const k = key || cityKeyByName(name);
    const n = k ? cityName(k) : String(name || '').trim();
    if (!n || out.length >= CHIPS_MAX || out.some((x) => x.name.toLowerCase() === n.toLowerCase())) return;
    const other = kind === 'origin' ? b && b.destination && b.destination.value : b && b.origin && b.origin.value;
    if (k && other && k === other) return;
    out.push({ key: k, name: n });
  };
  const trips = recentTrips().map(tripEnds);
  if (kind === 'origin') {
    const home = opHomeKept();
    if (home) add(DATA.places.cities[home.city] ? home.city : null, home.name);
    for (const [from] of trips) if (from) add(from);
  } else {
    for (const [, to] of trips) if (to) add(to);
    for (const p of HP.places || []) add(null, p.name);
  }
  if (!out.length) for (const k of kind === 'origin' ? ['seattle', 'denver', 'boston'] : ['lisbon', 'mexico_city', 'osaka']) add(k);
  return ONE ? out : out.filter((x) => x.key); // the old flow (rollback only) sets keys only
}
/** The route chip's menu: recent trips' routes, else the sample routes (always those with sample data). */
function routeChoices() {
  if (S.sample) return SAMPLE_ROUTES;
  const seen = new Set();
  const out = [];
  for (const [o, d] of recentTrips().map(tripEnds)) {
    if (!o || !d || o === d || seen.has(`${o}>${d}`) || out.length >= CHIPS_MAX) continue;
    seen.add(`${o}>${d}`);
    out.push([o, d]);
  }
  return out.length ? out : SAMPLE_ROUTES;
}
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---- Small helpers -------------------------------------------------------------

// One page: the screens' own renderers draw into a hidden scratch box (#opmain), and the one page
// takes the parts it shows from there (see "One page" below). Off: #app, as always.
const app = () => (ONE && document.getElementById('opmain')) || document.getElementById('app');
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sub = (t) => (t ? `<small>${esc(t)}</small>` : '');
// Polish 2: a time or a duration never breaks across lines ("(55 / m)").
const nwText = (t) => esc(t).replace(/(\d+ h \d+ m|\d+ h|\d+ m(?![a-z])|\d+:\d\d [ap]m|\d+ min)/g, '<span class="nw">$1</span>');
const cityName = (k) => (k && DATA.places.cities[k] ? DATA.places.cities[k].name : null);
const markClass = (m) => (m === 'inferred' ? 'guess' : m === 'default' ? 'def' : 'said');
const markWord = (m) => (m === 'inferred' ? 'guessed' : m === 'default' ? 'default' : 'said');

function announce(text) {
  const el = document.getElementById('announce');
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 50);
}

// Roadmap #21: focus traps for the open drawer, menus and pin groups (the photo and compare
// pop-ups are modal <dialog>s, which trap focus themselves). Tab past the last control goes to
// the first, Shift+Tab before the first goes to the last; Esc closes and focus returns to the opener.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
/**
 * Pure: where Tab goes inside a trap of `count` controls, from `index` (-1 = focus is on none of
 * them, e.g. the drawer's lead line). A number is the control to focus; null lets the browser move.
 */
export function trapNext(count, index, back) {
  if (!count) return null;
  if (index < 0) return back ? count - 1 : 0;
  if (back && index === 0) return count - 1;
  if (!back && index === count - 1) return 0;
  return null;
}
function focusablesIn(box) {
  return [...box.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden], [inert]') && el.getClientRects().length > 0);
}
function trapTab(box, e) {
  if (e.key !== 'Tab') return;
  const items = focusablesIn(box);
  const to = trapNext(items.length, items.indexOf(document.activeElement), e.shiftKey);
  if (to === null) { if (!items.length) e.preventDefault(); return; }
  e.preventDefault();
  items[to].focus();
}

function travelersText(b) {
  const t = b.travelers;
  if (t.adults === null) return null;
  let s = `${t.adults} adult${t.adults === 1 ? '' : 's'}`;
  if (t.children.length) {
    const ages = t.children.every((a) => a !== null) ? ` (${t.children.join(', ')})` : '';
    s += `, ${t.children.length} child${t.children.length === 1 ? '' : 'ren'}${ages}`;
  }
  return s;
}

function partyCount(b) {
  return (b.travelers.adults || 0) + b.travelers.children.length;
}

// The banner says links go to placeholder sample sites, so rows don't repeat it (review D-02).
function link(l) {
  if (!l) return '';
  const title = S.sample ? ' title="Sample link to a placeholder site"' : '';
  return `<a class="ext" href="${esc(l.url)}" target="_blank" rel="noopener"${title}>${esc(l.text)} ↗</a>`;
}

/**
 * Designer audit: "Checked live on LiteAPI, 2 h ago" reads "Checked 2 h ago" (and "Seen on
 * Aviasales 3 h ago" reads "Seen 3 h ago"), the full line with the provider kept as a title.
 */
export function shortChecked(main) {
  const m = /^Checked live on .+, (.+ ago)$/.exec(main) || /^Seen on .+? (\d.* ago)$/.exec(main);
  if (!m) return main;
  return `${main.startsWith('Seen') ? 'Seen' : 'Checked'} ${m[1]}`;
}

/** Source cell (Plan page only): a small "Sample" tag + the short checked line (provider as its title), then the link (D-02). */
function sourceCell(src) {
  const tag = src.sample ? '<span class="stag" title="Sample data, not real prices">Sample</span>' : '';
  const noLink = src.no_link ? `<small>${esc(HANDOFF_NO_LINK_TEXT)}</small>` : '';
  const short = shortChecked(src.main);
  const title = short !== src.main ? ` title="${esc(src.main)}"` : '';
  return `${tag}<span class="${src.sample ? 'ash' : ''}"${title}>${esc(short)}</span>${sub(src.sub)}${link(src.link)}${noLink}`;
}

/** "as listed on LiteAPI" → "As listed on LiteAPI" (the class's source, kept as a tooltip). */
const classTitle = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '');

/** Designer audit: Plan page wording for facts the curation words for its tables. */
const planWords = (t) => String(t || '').replace(/private bathroom \(assumed, hotel\)/, 'Private bathroom').replace(/^private bathroom$/, 'Private bathroom');

function clearTimers() {
  S.timers.forEach(clearTimeout);
  S.timers = [];
}

// ---- Chips (the read-back brief) ------------------------------------------------

/** The chips for a brief: what we heard, each with its mark (said / guessed / default). */
function briefChips(b) {
  const chips = [];
  let nn = null; // decision #100: with the trip on screen, the nights are the hotel nights the picks give
  try { nn = nightsNow(b); } catch { nn = null; }
  const o = cityName(b.origin.value);
  const d = cityName(b.destination.value) || (b.destination.ambiguous ? 'Portland?' : null);
  if (o || d) {
    const mark = [b.origin.mark, b.destination.mark].includes('inferred') ? 'inferred' : (b.origin.value && b.destination.value ? 'read' : 'default');
    // Loop 7: a 2-city trip reads "Seattle → Lisbon 4 → Porto 3" (nights per city once known).
    // Loop 8 (R54, L8-D1): a 2-city trip reads "Seattle → Lisbon → Porto → Seattle", then a chip per city.
    // Trip model P5: the trip as it is shaped: their own place said on its stop, no flight there (hotels only), one way,
    // or ending in another city.
    const keys = isMultiCity(b) ? b.cities.map((c) => c.value) : [b.destination.value];
    const own = new Set(b.own_stays || []);
    const named = keys.map((k, i) => `${isMultiCity(b) ? cityName(k) : d || 'To?'}${own.has(k) ? ' (own place)' : ''}`);
    const back = b.trip_start === 'none' || b.trip_end === 'none' ? '' : b.trip_end ? ` → ${cityName(b.trip_end)}` : isMultiCity(b) ? ` → ${o || 'home'}` : '';
    const route = `${b.trip_start === 'none' ? '' : `${o || 'From?'} → `}${named.join(' → ')}${back}`;
    chips.push({ id: 'route', text: route, mark });
    if (b.trip_start === 'none') chips.push({ id: 'shape', text: 'Hotels only, no flights', mark: 'read' });
    else if (b.trip_end === 'none') chips.push({ id: 'shape', text: 'One way', mark: 'read' });
    // NOAIR-2: flights that land elsewhere than the place asked are said in the summary ("Flights to Nice (NCE) · hotels in Toulon").
    const arr = !isMultiCity(b) && d ? arrivalNow(b) : null;
    if (arr) chips.push({ id: 'arrival', text: arr.summary, mark: 'read' });
    // PLACES-3: a wider place (a region, a country…) as the lookup read it, in the AI's words, shown as a guess the chat
    // can change ("A region: stay in Inverness, fly into Inverness"). #129: asked before any search; it stays after their
    // pick, except for a stop flown to another airport they picked (the arrival says it).
    keys.forEach((k) => {
      const c = k && DATA.places.cities[k];
      if ((b.gateway && (!b.gateway.for || b.gateway.for === k)) || (b.stop_airports || []).some((g) => g && g.for === k)) return;
      if (c && typeof c.reading === 'string' && c.reading) chips.push({ id: `place_read:${k}`, text: isMultiCity(b) ? `${cityName(k)}: ${c.reading}` : c.reading, mark: 'inferred' });
    });
    if (isMultiCity(b)) chips.push(...cityChips(b, nn && nn.two));
    const hop = isMultiCity(b) && b.between && b.between[0];
    if (hop && hop.mode) {
      const how = { flight: 'flight', ground: 'train or bus (not searched)', self: 'you arrange it' }[hop.mode]; // multi-city.md §A1
      // Solid when read from the text, an outline when tapped here (L8-D1).
      chips.push({ id: 'between', text: `${cityName(b.cities[0].value)} → ${cityName(b.cities[1].value)}: ${how}`, mark: hop.mark === 'set' ? 'inferred' : hop.mark });
    }
    // Trip model P5: each later hop that is answered, said the same way.
    (isMultiCity(b) ? b.between || [] : []).slice(1).forEach((h, i) => {
      if (!h || !h.mode) return;
      const how = { flight: 'flight', ground: 'train or bus (not searched)', self: 'you arrange it' }[h.mode];
      chips.push({ id: `between${i + 2}`, text: `${cityName(b.cities[i + 1].value)} → ${cityName(b.cities[i + 2].value)}: ${how}`, mark: h.mark === 'set' ? 'inferred' : h.mark });
    });
  }
  // Decision #100: once the flights are on screen the chip says the hotel nights and, when you land a day later,
  // why ("Oct 1 – 8 · 6 nights in Lisbon, you land Sat Oct 2"); a 2-city split moved by the fix says its nights per city.
  const datesText = () => (nn ? (nn.one || nn.two).chip : isMultiCity(b) && briefLead(b) ? fmtDateRange(b.dates.start, b.dates.end) : `${fmtDateRange(b.dates.start, b.dates.end)} · ${b.dates.nights} nights`);
  if (b.dates.start) chips.push({ id: 'dates', text: datesText(), mark: b.dates.mark });
  else if (b.dates.window) chips.push({ id: 'dates', text: `${b.dates.window.label[0].toUpperCase()}${b.dates.window.label.slice(1)} · ${b.dates.nights || 7} nights`, mark: 'read' });
  else if (b.dates.nights) chips.push({ id: 'dates', text: `${b.dates.nights} nights`, mark: 'read' });
  const who = travelersText(b);
  if (who) chips.push({ id: 'travelers', text: who, mark: b.travelers.mark });
  if (b.budget.amount) chips.push({ id: 'budget', text: `About ${fmtMoney(b.budget.amount)} all in`, mark: b.budget.mark });
  if (isMultiCity(b)) {
    // One anchor chip per city: "Near Chiado (Lisbon)" (L8-D1).
    const w = b.toggles.walkable;
    b.cities.forEach((c, i) => {
      const a = (c.anchor && c.anchor.value) || DATA.places.cities[c.value].anchor || cityName(c.value);
      chips.push({ id: `anchor:${i}`, text: `${w.on ? 'Walk to' : 'Near'} ${a} (${cityName(c.value)})`, mark: w.on && w.mark !== 'default' ? w.mark : (c.anchor && c.anchor.mark) || 'default' });
    });
  } else if (b.anchor.value) {
    const w = b.toggles.walkable;
    // R61: the walk limit and the words behind it ('Walk to Chiado · up to 10 min (you said "very walkable")').
    if (w.on) chips.push({ id: 'anchor', text: walkChipText(b, S.config || DATA.config), mark: w.mark === 'default' ? b.anchor.mark : w.mark });
    else if (!(b.prefs && b.prefs.area)) chips.push({ id: 'anchor', text: `Near ${b.anchor.value}`, mark: b.anchor.mark }); // an area pref has its own chip (AQ5)
  }
  const tg = b.toggles;
  // A soft wish reads "<wish> if possible" (R22); the hard one keeps its plain name.
  for (const k of ['nonstop_only', 'no_overnight', 'free_cancellation_only', 'separate_beds']) {
    const t = tg[k];
    if (t.on) chips.push({ id: `toggle:${k}`, text: isSoft(t) ? TOGGLE_WORDS[k][1] : TOGGLE_WORDS[k][0], mark: t.mark, pref: true });
  }
  // Loop 4 (R25): each must-have says whether it's soft ("kitchen if possible").
  if (tg.must_haves.on) chips.push({ id: 'toggle:must_haves', text: `Must have: ${tg.must_haves.items.map((i) => (softWish(tg.must_haves, i) ? `${MUST_WORDS[i] || i} if possible` : MUST_WORDS[i] || i)).join(', ')}`, mark: tg.must_haves.mark, pref: true });
  // Loop 4 (R27): flight times, naming what is checked (both flights, §3.3).
  for (const k of ['depart_after', 'arrive_before']) {
    const t = tg[k];
    if (t && t.on) chips.push({ id: `toggle:${k}`, text: timeChipText(k, t), mark: t.mark, pref: true });
  }
  if (tg.checked_bags.on) chips.push({ id: 'toggle:checked_bags', text: 'Checked bags', mark: tg.checked_bags.mark, pref: true });
  // Hotel class (Loop 1, R16): same toggle chip pattern; its menu offers Any, 2★–5★, Budget.
  const hc = tg.hotel_class;
  if (hc && hc.on) chips.push({ id: 'hotel_class', text: hotelClassChip(hc), mark: hc.mark, pref: true });
  else if (hc && hc.budget) chips.push({ id: 'hotel_class', text: 'Budget stay', mark: hc.mark, pref: true });
  // RESORT-1: the kind of stay, said or our guess from the place, always shown and one tap to change.
  if (styleWant(b)) chips.push({ id: 'stay_style', text: styleChipText(tg.stay_style, cityName(b.destination.value)), mark: tg.stay_style.mark, pref: true });
  // AI pages phase 2 (AQ5, Loop 10 R66): the traveler's own limits, with their words. The walk and
  // hotel-class ones are already on the anchor and class chips; a checked bag "yes" is the bags chip.
  let upgrade = null;
  for (const c of prefChips(b)) {
    if (c.key === 'walk_max_min' || c.key === 'hotel_class') continue;
    if (c.key === 'checked_bag' && b.prefs.checked_bag.value === 'yes' && tg.checked_bags.on) continue;
    // UX-3 (M13): a better cabin wished for ("maybe business if it's not crazy") is said with the cabin, in one chip.
    if (ONE && c.key === 'upgrade_interest') { upgrade = c; continue; }
    chips.push({ id: c.id, text: c.text, mark: c.mark, pref: true });
  }
  // Cabin (decision #71): always its own chip, so Premium economy, Business and First are one tap away.
  const cabinLabel = CABIN_LABELS[b.cabin.value] || 'Economy';
  // UX-3 (M13): one thing said: the cabin the trip is planned in, and the better one shown for comparison (priced on a
  // tap or a yes in the chat, #73), never "Also show a better cabin" beside a trip that is already in it.
  if (upgrade) chips.push({ id: 'cabin', text: `${cabinLabel}, a better cabin to compare ${reasonText(b.prefs.upgrade_interest)}`, mark: upgrade.mark === 'set' ? 'set' : b.cabin.mark === 'default' ? 'inferred' : b.cabin.mark });
  else chips.push({ id: 'cabin', text: cabinLabel, mark: b.cabin.mark });
  const bagsWords = /checked/i.test(b.bags.value) ? '1 carry-on + 1 checked bag each' : '1 carry-on each';
  const defaultsText = [bagsWords, 'no shared bathrooms'].join(' · ');
  chips.push({ id: 'defaults', text: `Assumed: ${defaultsText}`, mark: 'default', static: true });
  return chips;
}

/**
 * Loop 8 (L8-D1): "Lisbon · 4 nights, Mar 3 – 7"; "Lisbon · 4 nights" before dates; "Lisbon · nights to choose"
 * (outline) when unknown (UX-1 M7: never "?"). Decision #100: hotel nights, with the hotel's dates: before the search
 * what the traveler asked (the brief's split less the days the flight out takes, when known); with the trip on
 * screen (two: nights.js twoCityNights), what the picks give.
 */
function cityChips(b, two = null) {
  const dates = multiCityDates(b);
  const lead = briefLead(b);
  const asked = askedCityNights(b);
  return b.cities.map((c, i) => {
    // Roadmap #27: a night moved on the Plans page reads "(you set it)"; the searched split stays on the stepper.
    const own = c.mark === 'set' && Number.isInteger(c.base_nights) && c.base_nights !== c.nights ? ' (you set it)' : '';
    const x = two && two.cities[i];
    const text = x ? cityChipWords(cityName(c.value), x.nights, x.check_in, x.check_out)
      : cityChipWords(cityName(c.value), asked[i], dates ? (i === 0 ? addDays(dates.start, lead) : dates.change) : null, dates ? (i === 0 ? dates.change : dates.end) : null);
    return { id: `city:${i}`, text: `${text}${own}`, mark: c.nights ? c.mark : 'inferred' };
  });
}

/**
 * Decision #100: the hotel nights the picks on screen give ({ one } or { two }, src/curation/nights.js), so the
 * summary and the steps bar say the same nights as the hotel step and the plan. null when this brief's trip
 * isn't on screen with plans (before the search, a saved trip's line, the old flow).
 */
function nightsNow(b) {
  const r = S.result;
  if (!ONE || !b || b !== S.brief || !r || !Array.isArray(r.plans) || !r.plans.length) return null;
  const st = S.mix && S.mix.for === r ? S.mix : null;
  if (!r.multi) {
    const f = (st && cabinAll(st).find((x) => x.id === st.f)) || r.plans[0].flight;
    return f && Array.isArray(f.directions) ? { one: oneCityNights(b, f, cityName(b.destination.value)) } : null;
  }
  const dates = multiCityDates(b);
  const p0 = r.plans[0];
  if (!dates || !Array.isArray(p0.flights)) return null;
  if (!isMultiCity(b) || (b.own_stays && b.own_stays.length)) return null; // trip model P5: one stop flown one way, or their own place: no nights split to show
  const between = st ? st.m.between : chainDates(b).chain;
  const flights = st ? st.m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i]) || l.flights[0]) : p0.flights;
  if (flights.some((f) => !f || !Array.isArray(f.directions))) return null;
  return { two: twoCityNights(b, b.cities.map((c, i) => cityWindowFor(i, flights, dates, between)), flights[0]) };
}

/** Hard · soft · off wording per toggle (chip text and its menu, Designer loop-2 §B3). */
/** Loop 4 chip words. "10:00" → "10 am", "18:30" → "6:30 pm". */
const MUST_WORDS = { ac: 'A/C', pets: 'pets', parking: 'parking', crib: 'crib', accessibility: 'accessibility', kitchen: 'kitchen', breakfast: 'breakfast' };
function clockWords(v) {
  const [h, m] = v.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}
export function timeChipText(k, t, strength) {
  const soft = strength ? strength === 'soft' : isSoft(t);
  return `${k === 'depart_after' ? 'Depart after' : 'Arrive before'} ${clockWords(t.value)}${soft ? ' if possible' : ''} (both flights)`;
}

const TOGGLE_WORDS = {
  nonstop_only: ['Nonstop only', 'Nonstop if possible', 'Any number of stops'],
  no_overnight: ['No overnight flights', 'No overnight flights if possible', 'Overnight flights are fine'],
  free_cancellation_only: ['Free cancellation only', 'Free cancellation if possible', 'Non-refundable is fine'],
  separate_beds: ['Separate beds', 'Separate beds if possible', 'Any bed setup'],
};

/**
 * Hotel class chip (Designer D-1): echo the traveler's word when the class
 * came from one ("Luxury: 4★ or more"); a number reads "5★ or more"; a soft
 * wish adds "if possible".
 */
function hotelClassChip(hc) {
  const base = `${hc.min_stars}★ or more${isSoft(hc) && hc.mark !== 'inferred' ? ' if possible' : ''}`;
  if (hc.mark === 'inferred' && hc.said) return `${hc.said[0].toUpperCase()}${hc.said.slice(1)}: ${base}`;
  return base;
}

/**
 * interactive: chips are buttons with menus (Your trip). heardOnly: show only
 * what the traveler's words gave us, no defaults (Home live chips, D-07), so a
 * chip never changes look between Home and Your trip.
 */
function chipsHtml(b, interactive, heardOnly) {
  return briefChips(b).filter((c) => !heardOnly || (c.mark !== 'default' && !c.static)).map((c) => {
    const cls = `chip ${markClass(c.mark)}${c.pref ? ' pref' : ''}`;
    if (!interactive) return `<span class="${cls}">${esc(c.text)}</span>`;
    // D-10: the defaults chip is tappable too; it opens More options.
    if (c.static) return `<button class="${cls}" type="button" data-defaults="1" aria-controls="moreBox" aria-label="${esc(c.text)}, default, change">${esc(c.text)}</button>`;
    return `<button class="${cls}" type="button" data-chip="${esc(c.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(c.text)}, ${markWord(c.mark)}, change">${esc(c.text)}</button>`;
  }).join('');
}

/** Menu choices for a chip: each sets one field, which then reads as "said". */
function chipMenu(id, b) {
  const items = [];
  const places = DATA.places;
  if (id === 'route') {
    for (const [o, d] of routeChoices()) {
      items.push({ label: `${cityName(o)} → ${cityName(d)}`, current: b.origin.value === o && b.destination.value === d,
        apply: (x) => setBriefField(setBriefField(x, 'origin', o, places), 'destination', d, places) });
    }
  } else if (id === 'dates') {
    if (b.dates.window) {
      for (const opt of weekQuestion(b).options) items.push({ label: opt.label, current: b.dates.start === opt.value.start, apply: (x) => setBriefField(x, 'dates', opt.value, places) });
    }
    items.push({ other: 'dates' });
  } else if (id === 'travelers') {
    const opts = [['Just me', 1, []], ['2 adults', 2, []], ['3 adults', 3, []], ['4 adults', 4, []], ['2 adults, 2 children (8, 11)', 2, [8, 11]]];
    for (const [label, adults, children] of opts) {
      items.push({ label, current: b.travelers.adults === adults && b.travelers.children.join() === children.join(),
        apply: (x) => setBriefField(x, 'travelers', { adults, children }, places) });
    }
  } else if (id === 'budget') {
    items.push({ label: 'No budget', current: !b.budget.amount, apply: (x) => setBriefField(x, 'budget', null, places) });
    for (const n of [2000, 3000, 4000, 6000]) items.push({ label: `About ${fmtMoney(n)} all in`, current: b.budget.amount === n, apply: (x) => setBriefField(x, 'budget', n, places) });
    items.push({ other: 'budget' });
  } else if (id === 'anchor') {
    // R61-F1 (AC126c): preset walk limits, then transit, then no check; no number input.
    for (const row of walkMenuItems(b, S.config || DATA.config)) {
      items.push({ label: row.label, current: row.current, apply: (x) => setBriefField(x, 'toggle:walkable', row.value, places) });
    }
  } else if (id.startsWith('city:')) {
    // Loop 8: tapping a city chip opens the nights split (the question's answers).
    const names = b.cities.map((c) => cityName(c.value));
    const total = b.dates.nights || b.cities.reduce((n, c) => n + (c.nights || 0), 0);
    if (total >= 2) for (const o of splitOptions(total, names)) items.push({ label: o.label, current: b.cities.every((c, i) => c.nights === o.value[i]), apply: (x) => setBriefField(x, 'city_nights', o.value, places) });
  } else if (id.startsWith('anchor:')) {
    const c = b.cities[Number(id.slice(7))];
    const a = (c.anchor && c.anchor.value) || DATA.places.cities[c.value].anchor || cityName(c.value);
    for (const row of walkMenuItems(b, S.config || DATA.config)) {
      items.push({ label: row.label, current: row.current, apply: (x) => setBriefField(x, 'toggle:walkable', row.value, places) });
    }
  } else if (id === 'between') {
    // Loop 7a: how to travel between the two cities (Kamal, #52).
    for (const o of betweenOptions(b)) items.push({ label: o.label, current: Boolean(b.between && b.between[0] && b.between[0].mode === o.value), apply: (x) => setBriefField(x, 'between', o.value, places) });
  } else if (id === 'hotel_class') {
    const hc = b.toggles.hotel_class;
    const set = (v) => (x) => setBriefField(x, 'toggle:hotel_class', v, places);
    // Designer D-1: a head line, and what we made of the traveler's word.
    items.push({ head: 'Hotel class' });
    if (hc.on && hc.said && hc.mark === 'inferred') items.push({ head: `We read "${hc.said}" as ${hc.min_stars}★ or more.`, note: true });
    items.push({ label: 'Any hotel class', current: !hc.on && !hc.budget, apply: set({ on: false, budget: false, strength: 'hard' }) });
    for (const n of [2, 3, 4, 5]) items.push({ label: `${n}★ or more`, current: hc.on && hc.min_stars === n && !isSoft(hc), apply: set({ on: true, min_stars: n, budget: false, strength: 'hard' }) });
    const n = hc.on ? hc.min_stars : 4;
    items.push({ label: `${n}★ or more if possible`, current: hc.on && isSoft(hc), apply: set({ on: true, min_stars: n, budget: false, strength: 'soft' }) });
    items.push({ label: 'Budget stay · class not checked', current: hc.budget, apply: set({ on: false, budget: true, strength: 'hard' }) });
  } else if (id === 'stay_style') {
    for (const row of styleMenu(b.toggles.stay_style)) items.push({ label: row.label, current: row.current, apply: (x) => setBriefField(x, 'toggle:stay_style', row.value, places) });
  } else if (id.startsWith('pref:')) {
    // AQ5: a pick is the traveler's ("(you set it)"); "Our usual" clears it.
    for (const it of prefMenuItems(id.slice(5), b, S.config || DATA.config, places)) items.push({ label: it.label, current: it.current, apply: (x) => setBriefField(x, id, it.value, places) });
  } else if (id === 'cabin') {
    for (const c of CABINS) items.push({ label: CABIN_LABELS[c], current: b.cabin.value === c, apply: (x) => setBriefField(x, 'cabin', c, places) });
  } else if (id === 'toggle:depart_after' || id === 'toggle:arrive_before') {
    // Hard · soft · off for a flight time (R22, R27).
    const t = b.toggles[id.slice(7)];
    items.push({ label: timeChipText(id.slice(7), t, 'hard'), current: t.on && !isSoft(t), apply: (x) => setBriefField(x, id, { on: true, strength: 'hard' }, places) });
    items.push({ label: timeChipText(id.slice(7), t, 'soft'), current: t.on && isSoft(t), apply: (x) => setBriefField(x, id, { on: true, strength: 'soft' }, places) });
    items.push({ label: id === 'toggle:depart_after' ? 'Any departure time' : 'Any arrival time', current: !t.on, apply: (x) => setBriefField(x, id, { on: false }, places) });
  } else if (id.startsWith('toggle:') && TOGGLE_WORDS[id.slice(7)]) {
    // Hard · soft · off (R22): the traveler's pick is kept as chosen.
    const t = b.toggles[id.slice(7)];
    const [hard, soft, off] = TOGGLE_WORDS[id.slice(7)];
    items.push({ label: hard, current: t.on && !isSoft(t), apply: (x) => setBriefField(x, id, { on: true, strength: 'hard' }, places) });
    items.push({ label: soft, current: t.on && isSoft(t), apply: (x) => setBriefField(x, id, { on: true, strength: 'soft' }, places) });
    items.push({ label: off, current: !t.on, apply: (x) => setBriefField(x, id, { on: false }, places) });
  } else if (id.startsWith('toggle:')) {
    const on = b.toggles[id.slice(7)].on;
    items.push({ label: 'On', current: on, apply: (x) => setBriefField(x, id, { on: true, strength: 'hard' }, places) });
    items.push({ label: 'Off', current: !on, apply: (x) => setBriefField(x, id, { on: false }, places) });
  }
  return items;
}

// ---- The date panel (P0, decision #55, docs/design/dates-fix.md) ---------------------
//
// One component in two places: the dates chip menu (a popover) and the dates
// question (inline). Weeks mode from the traveler's window, Calendar mode with
// one range calendar. No native date inputs. The logic is in src/ui/dates.js.

/**
 * Draw a date panel into `box` and wire it. opts = { inline, last, onPick(start, end), onClose() }.
 * The brief isn't touched until a week or "Use these dates" is picked.
 */
function mountDatePanel(box, opts) {
  const today = todayLocal();
  const b = S.brief;
  const win = dateWindow(b.dates, today);
  const { nights, guess } = panelNights(b.dates); // a guessed length (7) proposes no end (AC116)
  const st = {
    mode: win ? 'weeks' : 'cal',
    sel: { start: b.dates.start || null, end: b.dates.end || null, proposed: null, error: null },
    hover: null,
    focus: null,
    view: null,
  };
  st.view = firstMonth(st.sel, win, today);
  const arrow = opts.inline && opts.last ? ' →' : '';

  const weeksHtml = () => {
    const weeks = weekOptions(b.dates, today);
    return `<p class="dp-head">${esc(weeksHeader(b.dates, today))}</p>
      <div class="dp-weeks" role="menu" aria-label="Weeks">${weeks.map((w, i) => `<button type="button" role="menuitem" class="dp-week" data-week="${i}"${b.dates.start === w.start && b.dates.end === w.end ? ' aria-current="true"' : ''}><span class="num">${esc(w.label)}${arrow}</span><small>${esc(w.sub)}</small></button>`).join('')}</div>
      <button type="button" class="dp-exact" data-mode="cal">Pick exact dates</button>`;
  };
  const dayHtml = (c) => {
    if (!c) return '<td role="gridcell"></td>';
    const cls = ['dp-day', c.inWindow ? 'win' : '', c.start ? 'start' : '', c.end ? 'end' : '', c.proposed ? 'prop' : '', c.band ? 'band' : ''].filter(Boolean).join(' ');
    const tab = c.date === st.focus ? '0' : '-1';
    return `<td role="gridcell"><button type="button" class="${cls}" data-day="${c.date}" tabindex="${tab}" aria-label="${esc(c.aria)}"${c.disabled ? ' disabled aria-disabled="true"' : ''}${c.start || c.end ? ' aria-pressed="true"' : ''}>${c.day}</button></td>`;
  };
  const monthHtml = (ym) => {
    const g = monthGrid(ym, st.sel, win, today, st.hover);
    return `<div class="dp-month"><p class="dp-title">${esc(g.title)}</p>
      <table role="grid" aria-label="${esc(g.title)}"><thead><tr>${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => `<th scope="col" abbr="${d}">${d}</th>`).join('')}</tr></thead>
      <tbody>${g.weeks.map((w) => `<tr>${w.map(dayHtml).join('')}</tr>`).join('')}</tbody></table></div>`;
  };
  const calHtml = () => {
    const canUse = Boolean(st.sel.start && calendarEnd(st.sel));
    const atMin = st.view <= today.slice(0, 7);
    return `<div class="dp-top"><p class="dp-head">Pick your dates</p><span><button type="button" class="dp-nav" data-nav="-1" aria-label="Previous month"${atMin ? ' disabled' : ''}>‹</button><button type="button" class="dp-nav" data-nav="1" aria-label="Next month">›</button></span></div>
      ${win ? `<p class="dp-shade">Shaded: ${esc(win.quote)}</p>` : ''}
      <div class="dp-months">${monthHtml(st.view)}${monthHtml(shiftMonth(st.view, 1))}</div>
      <p class="dp-status" aria-live="polite">${esc(calendarStatus(st.sel, st.hover))}</p>
      <div class="dp-acts"><button type="button" class="btn sm" data-use="1"${canUse ? '' : ' disabled'}>${opts.inline && opts.last ? 'Find plans →' : 'Use these dates'}</button>
        <button type="button" class="ul dp-text" data-clear="1">Clear</button>${win ? '<button type="button" class="ul dp-text" data-mode="weeks">Back to weeks</button>' : ''}</div>`;
  };
  const focusFirst = () => {
    if (st.mode === 'weeks') {
      (box.querySelector('.dp-week[aria-current="true"]') || box.querySelector('.dp-week') || box.querySelector('.dp-exact')).focus();
      return;
    }
    const day = box.querySelector(`[data-day="${st.focus}"]:not([disabled])`) || box.querySelector('[data-day]:not([disabled])');
    if (day) day.focus();
  };
  const render = (refocus) => {
    if (st.mode === 'cal' && !st.focus) {
      const tomorrow = addDays(today, 1);
      st.focus = st.sel.start || (win && win.start > today ? win.start : tomorrow);
      if (st.focus.slice(0, 7) !== st.view && st.focus.slice(0, 7) !== shiftMonth(st.view, 1)) st.view = firstMonth({ start: st.focus }, null, today);
    }
    box.innerHTML = st.mode === 'weeks' ? weeksHtml() : calHtml();
    box.dataset.mode = st.mode;
    if (refocus) focusFirst();
  };
  const tapDay = (date) => {
    st.sel = calendarTap(st.sel, date, guess ? null : nights);
    st.focus = date;
    st.hover = null;
    render(true);
  };

  box.onclick = (e) => {
    e.stopPropagation();
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    if (t.dataset.week !== undefined) { const w = weekOptions(b.dates, today)[Number(t.dataset.week)]; opts.onPick(w.start, w.end); return; }
    if (t.dataset.mode) { st.mode = t.dataset.mode; st.focus = null; render(true); return; }
    if (t.dataset.nav) {
      const next = shiftMonth(st.view, Number(t.dataset.nav));
      if (next >= today.slice(0, 7)) { st.view = next; render(false); box.querySelector(`[data-nav="${t.dataset.nav}"]`).focus(); }
      return;
    }
    if (t.dataset.day) { tapDay(t.dataset.day); return; }
    if (t.dataset.clear) { st.sel = { start: null, end: null, proposed: null, error: null }; render(false); box.querySelector('[data-clear]').focus(); return; }
    if (t.dataset.use) { opts.onPick(st.sel.start, calendarEnd(st.sel)); }
  };
  // Live nights while a start is picked: hovering or focusing a later day previews the band.
  const preview = (e) => {
    const d = e.target.closest && e.target.closest('[data-day]');
    const date = d && !d.disabled ? d.dataset.day : null;
    if (!st.sel.start || st.sel.end || date === st.hover) return;
    st.hover = date;
    const status = box.querySelector('.dp-status');
    if (status) status.textContent = calendarStatus(st.sel, st.hover);
    for (const el of box.querySelectorAll('[data-day]')) {
      const x = el.dataset.day;
      const to = st.hover && st.hover > st.sel.start ? st.hover : st.sel.proposed;
      el.classList.toggle('band', Boolean(to && x > st.sel.start && x < to));
    }
  };
  box.onmouseover = preview;
  box.onfocusin = preview;
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); opts.onClose && opts.onClose(); return; }
    if (st.mode === 'weeks' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = [...box.querySelectorAll('.dp-week, .dp-exact')];
      const i = items.indexOf(document.activeElement);
      if (i > -1) { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
      return;
    }
    const d = e.target.closest && e.target.closest('[data-day]');
    if (!d) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!d.disabled) tapDay(d.dataset.day); return; }
    const next = moveDay(d.dataset.day, e.key);
    if (!next) return;
    e.preventDefault();
    if (next.slice(0, 7) < today.slice(0, 7)) return;
    st.focus = next < addDays(today, 1) ? addDays(today, 1) : next;
    const shown = [st.view, shiftMonth(st.view, 1)];
    const wide = box.offsetWidth >= 600;
    if (!(wide ? shown : [st.view]).includes(st.focus.slice(0, 7))) st.view = st.focus.slice(0, 7) < st.view ? st.focus.slice(0, 7) : (wide ? shiftMonth(st.focus.slice(0, 7), -1) : st.focus.slice(0, 7));
    if (st.view < today.slice(0, 7)) st.view = today.slice(0, 7);
    render(true);
  };
  render(Boolean(opts.focus));
}

/** The dates chip opens the date panel as a popover (replaces the chip menu's date inputs). */
function openDatePanel(btn) {
  const pop = document.getElementById('pop');
  pop.innerHTML = '<div class="datepanel" id="dpPop"></div>';
  pop.classList.add('open', 'dp-pop');
  const box = btn.closest('.sheetbox').getBoundingClientRect();
  const r = btn.getBoundingClientRect();
  pop.style.left = `${Math.max(0, Math.min(r.left - box.left, box.width - Math.min(640, box.width)))}px`;
  pop.style.top = `${r.bottom - box.top + 8}px`;
  btn.setAttribute('aria-expanded', 'true');
  const close = (refocus) => {
    pop.classList.remove('open', 'dp-pop');
    pop.onkeydown = null;
    pop.innerHTML = '';
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', off);
    if (refocus) btn.focus();
  };
  const off = (e) => { if (!pop.contains(e.target)) close(false); };
  setTimeout(() => document.addEventListener('click', off), 0);
  pop.onclick = null;
  pop.onkeydown = (e) => trapTab(pop, e); // roadmap #21: Tab stays in the open panel; Esc closes it
  mountDatePanel(document.getElementById('dpPop'), {
    focus: true,
    onPick: (start, end) => { close(false); S.brief = setBriefField(S.brief, 'dates', { start, end }, DATA.places); renderTrip('dates'); },
    onClose: () => close(true),
  });
}

function openChipMenu(btn) {
  if (btn.dataset.chip === 'dates') { openDatePanel(btn); return; }
  const pop = document.getElementById('pop');
  const items = chipMenu(btn.dataset.chip, S.brief);
  pop.innerHTML = items.map((it, i) => {
    if (it.other === 'dates') {
      return `<div class="other"><label class="small ash">From <input type="date" id="oFrom" value="${esc(S.brief.dates.start || '')}"></label><label class="small ash">To <input type="date" id="oTo" value="${esc(S.brief.dates.end || '')}"></label><button type="button" data-other="dates">Use dates</button></div>`;
    }
    if (it.other === 'budget') {
      return `<div class="other"><label class="small ash">Other… <input type="number" min="100" step="100" id="oBudget" placeholder="Amount in $"></label><button type="button" data-other="budget">Set</button></div>`;
    }
    if (it.head) return `<p class="${it.note ? 'pnote' : 'phead'}" role="presentation">${esc(it.head)}</p>`;
    return `<button type="button" role="menuitem" data-item="${i}"${it.current ? ' aria-current="true"' : ''}>${esc(it.label)}</button>`;
  }).join('');
  const box = btn.closest('.sheetbox').getBoundingClientRect();
  const r = btn.getBoundingClientRect();
  pop.style.left = `${Math.max(0, Math.min(r.left - box.left, box.width - 260))}px`;
  pop.style.top = `${r.bottom - box.top + 8}px`;
  pop.classList.add('open');
  btn.setAttribute('aria-expanded', 'true');
  const close = (refocus) => {
    pop.classList.remove('open');
    pop.onkeydown = null;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onKey);
    if (refocus) btn.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(true); };
  document.addEventListener('keydown', onKey);
  pop.onkeydown = (e) => trapTab(pop, e); // roadmap #21: Tab stays in the open menu; Esc closes it
  pop.onclick = (e) => {
    e.stopPropagation();
    const item = e.target.closest('[data-item]');
    const other = e.target.closest('[data-other]');
    if (item) { S.brief = items[Number(item.dataset.item)].apply(S.brief); close(false); renderTrip(btn.dataset.chip); }
    if (other && other.dataset.other === 'dates') {
      const from = document.getElementById('oFrom').value;
      const to = document.getElementById('oTo').value;
      if (from && to && to > from) { S.brief = setBriefField(S.brief, 'dates', { start: from, end: to }, DATA.places); close(false); renderTrip('dates'); }
    }
    if (other && other.dataset.other === 'budget') {
      const n = Number(document.getElementById('oBudget').value);
      if (n >= 100) { S.brief = setBriefField(S.brief, 'budget', Math.round(n), DATA.places); close(false); renderTrip('budget'); }
    }
  };
  setTimeout(() => document.addEventListener('click', function off(e) {
    if (!pop.contains(e.target)) { close(false); document.removeEventListener('click', off); }
  }), 0);
  const first = pop.querySelector('button, input');
  if (first) first.focus();
}

// ---- 1 · Home -----------------------------------------------------------------

// Roadmap #22: each example is [the card's line, the trip as typed, a small meta].
// A tap only fills the box, as typing would; nothing is searched until "Plan it".
const STARTERS = [
  ['Seattle to Lisbon, early October', 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in. We love food and walkable neighborhoods. No red-eyes, please.', '2 adults · 7 nights · Lisbon'],
  ['Denver to Mexico City, solo', 'Denver to Mexico City, 5 nights in March, just me, near Roma Norte.', '1 adult · 5 nights · Mexico City'],
  ['Boston to Osaka, family of four', 'Boston to Osaka, Apr 3 – 10, 2 adults and 2 kids (8 and 11), nonstop only.', '2 adults, 2 kids · 7 nights · Osaka'],
];
// Roadmap #22: Home's first-run line and empty states (docs/copy.md).
const HOME_COPY = {
  checks: ['Real flight and hotel prices', 'Connections, walk times and reviews checked', 'You book with the airline and hotel'],
  examples: 'Or start from an example',
  exampleNote: 'Fills the box. Nothing is searched until you press Plan it.',
  emptyBox: 'We\'ll pick out where, when and who as you write.',
  nothingPicked: 'We\'ll read all of it when you press Plan it. Where from, where to and when help most.',
};
const DEMO = 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in…';
let demoDone = false;

function renderHome() {
  app().innerHTML = `
  <div class="home">
    <h1 tabindex="-1">Where to next? <span>Just describe it.</span></h1>
    <p class="lede">Tell us the trip. We check the flights and hotels and show you the best few first, with everything else one tap away.</p>
    <ul class="homechecks" aria-label="What we check">${HOME_COPY.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    <form class="sheetbox" id="homeForm">
      <label for="t1" class="small ash">Your trip, in your words</label>
      <textarea id="t1" maxlength="1000" placeholder="${esc(DEMO)}">${esc(S.text)}</textarea>
      <p class="counter" id="count" hidden></p>
      <div class="heard" id="heard1" aria-live="polite"></div>
      <div class="sheetfoot"><span class="small ash">Free · no account needed</span><button class="btn" type="submit" id="planIt">Plan it →</button></div>
    </form>
    <aside class="side">
      <p><b>A few clear picks, never a wall of results.</b>Each one a flight and a stay that pass our checks.</p>
      <p><b>Every price shows its source and age.</b>Confirm the final price with the provider.</p>
    </aside>
    <!-- Kamal round 11: the example trips were removed from Home ("useless"). -->
  </div>`;
  const t = document.getElementById('t1');
  const heard = document.getElementById('heard1');
  const btn = document.getElementById('planIt');
  const count = document.getElementById('count');
  const hint = `<span class="small ash">${esc(HOME_COPY.emptyBox)}</span>`;
  const nothing = `<span class="small ash">${esc(HOME_COPY.nothingPicked)}</span>`;
  // Phase 0 parses locally, so chips can appear as the traveler types (design §4.1).
  const read = () => {
    const v = t.value;
    btn.disabled = v.trim().length === 0;
    count.hidden = v.length <= 900;
    count.textContent = `${v.length} of 1,000`;
    // Roadmap #22: once anything is typed, the examples step back (same size, quieter: no shift).
    if (!v.trim()) { heard.innerHTML = hint; return; }
    const b = parseTrip(v, DATA.places, todayLocal());
    const html = chipsHtml(b, false, true);
    heard.innerHTML = html || nothing;
  };
  let typing = null;
  t.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(read, 120); });
  read();
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitHome(); } });
  document.getElementById('homeForm').addEventListener('submit', (e) => { e.preventDefault(); submitHome(); });

  // L6-1 (R35): the demo sentence is an animated placeholder only, never the
  // box's value, so it is never read, never glued onto the traveler's words and
  // never sent. The first focus, click, tap or key in the box stops it and
  // leaves an empty box with the full sample as a static placeholder.
  // Once per visit; reduced motion gets the static placeholder straight away.
  let demoTimer = null;
  const stopDemo = () => {
    if (!demoTimer) return;
    clearInterval(demoTimer);
    demoTimer = null;
    t.placeholder = DEMO;
  };
  for (const ev of ['focus', 'pointerdown', 'keydown']) t.addEventListener(ev, stopDemo);
  if (!demoDone && !t.value && !reducedMotion()) {
    demoDone = true;
    let i = 0;
    t.placeholder = '';
    demoTimer = setInterval(() => {
      if (document.activeElement === t || t.value) { stopDemo(); return; }
      t.placeholder = DEMO.slice(0, ++i);
      if (i >= DEMO.length) stopDemo();
    }, 38);
  }
}

async function submitHome() {
  const t = document.getElementById('t1');
  const btn = document.getElementById('planIt');
  if (!t.value.trim() || btn.dataset.busy) return;
  S.text = t.value;
  btn.dataset.busy = '1';
  btn.textContent = 'Reading your trip…';
  try {
    // The backend may use the intake agent (Phase 1); it falls back to keywords itself.
    const read = await BACKEND.read(S.text, todayLocal());
    S.brief = read.brief;
    S.intakeNote = read.note || '';
    S.readText = S.text; // R34: the text the backend reader last read
  } catch {
    S.brief = parseTrip(S.text, DATA.places, todayLocal());
    S.intakeNote = '';
    S.readText = null;
  }
  S.config = DATA.config;
  S.relaxed = [];
  S.undo = [];
  // Nothing to ask, guess or flag, and searchable: straight to the search (Designer loop-1 §3.2).
  if (!tripNeedsCheck(S.brief) && BACKEND.canSearch(S.brief).ok) { startSearch(); return; }
  location.hash = '#/trip';
}

// ---- 2 · Check your trip -----------------------------------------------------------

const QUESTION_WORDS = ['', 'One thing to check.', 'Two things to check.', 'Three things to check.'];
// The line above the last question's buttons: answering it starts the search (Designer loop-1 §3.2).
const START_LINES = { choice: "Pick one and we'll start the search.", city: "Pick one and we'll start the search.", dates: "Pick your dates and we'll start the search.", ages: "Add them and we'll start the search." };

function tripStatus(b) {
  if (b.unsupported) return { ok: false, why: 'Not supported yet' };
  if (b.questions.length) return { ok: false, why: `Answer ${b.questions.length} question${b.questions.length === 1 ? '' : 's'} to continue` };
  const can = BACKEND.canSearch(b);
  if (!can.ok) return { ok: false, why: can.why };
  return { ok: true, why: '' };
}

/** One question. `last`: answering it starts the search, so its buttons end in "→". */
function questionHtml(q, i, last) {
  const arrow = last ? ' →' : '';
  const lead = !last ? '' : `<p class="small ash qlead">${esc(q.id === 'dates' && q.kind === 'choice' ? "Pick a week and we'll start the search." : START_LINES[q.kind] || '')}</p>`;
  const opts = (q.options || []).map((o, j) => `<button type="button" aria-pressed="false" data-q="${i}" data-opt="${j}">${esc(o.label)}${arrow}</button>`).join('');
  if (q.id === 'dates' && q.kind === 'choice') return `<div class="q"><p>${esc(q.text)}</p>${lead}<div class="datepanel dp-inline" id="dpInline" data-q="${i}" data-last="${last ? 1 : 0}"></div></div>`;
  if (q.kind === 'choice') return `<div class="q"><p>${esc(q.text)}</p>${q.helper ? `<p class="small ash qhelp">${esc(q.helper)}</p>` : ''}${lead}<div class="seg" role="group" aria-label="${esc(q.text)}">${opts}</div></div>`;
  if (q.kind === 'city') {
    // Live fix (rev 00218): with a discovery open, where to is one of its ideas (a pick), never the sample cities.
    if (q.id === 'destination' && DS.ideas) return `<div class="q"><p>${esc(q.text)}</p>${lead}<div class="seg" role="group" aria-label="${esc(q.text)}">${DS.ideas.cards.map((c) => `<button type="button" aria-pressed="false" data-dpick="${esc(c.id)}">${esc(c.name)}${arrow}</button>`).join('')}</div></div>`;
    // Roadmap Now #2: their home and recent trips, the AI's picks for the month; the fixed set only when none.
    const chips = homeCityChips(q.id === 'origin' ? 'origin' : 'destination');
    return `<div class="q"><p>${esc(q.text)}</p>${lead}<div class="seg" role="group" aria-label="${esc(q.text)}">${chips.map((c) => `<button type="button" aria-pressed="false" data-q="${i}" ${c.key ? `data-city="${esc(c.key)}"` : `data-cityname="${esc(c.name)}"`}>${esc(c.name)}${arrow}</button>`).join('')}</div></div>`;
  }
  if (q.kind === 'dates') {
    // Dates fix (decision #55): no window → the calendar, inline; no native date inputs.
    return `<div class="q"><p>When are you going?</p>${lead}<div class="datepanel dp-inline" id="dpInline" data-q="${i}" data-last="${last ? 1 : 0}"></div></div>`;
  }
  if (q.kind === 'ages') {
    const inputs = Array.from({ length: q.count }, (_, k) => `<label class="small ash">Child ${k + 1} <input type="number" min="0" max="17" data-age="${k}" style="width:70px"></label>`).join('');
    return `<div class="q"><p>${esc(q.text)}</p>${lead}<div class="inline">${inputs}<button class="btn sm ghost" type="button" data-q="${i}" data-ages="1">${last ? 'Find plans →' : 'Save ages'}</button></div></div>`;
  }
  return '';
}

/**
 * "Not used in the search yet" (Designer loop-1 #4, spec R17): every wish we
 * can't check, quoted, plus the intake agent's own note, shown before the
 * search so nothing the traveler wrote is dropped unseen.
 */
function notUsedHtml(b) {
  const wishes = uncheckedNotes(b);
  const intake = S.intakeNote ? `<p class="small ash">${esc(S.intakeNote)}</p>` : '';
  if (!wishes.length) return intake ? `<div class="notused">${intake}</div>` : '';
  return `<div class="notused"><p class="small"><span class="dotnote"></span><b>Not used in the search yet.</b> Plans are picked on price, location, reviews and hotel class.</p>
    ${wishes.map((w) => `<p class="small">${esc(w)}</p>`).join('')}${intake}</div>`;
}

function redEyeNote(b) {
  // Long-haul routes that cross an ocean overnight. The design's second
  // sentence promised "we'll avoid late-night departures"; the engine doesn't
  // do that, so this says what the code actually does (spec §3.3 fallback).
  const d = DATA.places.cities[b.destination.value];
  if (!b.toggles.no_overnight.on || !d || !d.ocean || !b.origin.value) return '';
  return `<p class="note"><b>About red-eyes:</b> every flight from ${esc(cityName(b.origin.value))} to ${esc(d.region)} crosses ${esc(d.ocean)} overnight. ${b.toggles.no_overnight.mark === 'inferred'
    ? "If there's no daytime flight, we'll show overnight options and say so."
    : "You've set No overnight flights, so we'll keep it even if no flight passes."}</p>`;
}

const SWITCHES = [['nonstop_only', 'Nonstop only'], ['no_overnight', 'No overnight flights'], ['walkable', null], ['free_cancellation_only', 'Free cancellation only'], ['checked_bags', 'Checked bag for each traveler']];

/** A More options switch's real state. Checked bags may be on because we assume them (D-5). */
function switchState(b, k) {
  if (k === 'checked_bags') return checkedBagsSwitch(b);
  const on = b.toggles[k].on;
  return { on, state: on ? 'On' : 'Off' };
}

// Polish 1 (P1-14): the control says what a tap does, with a chevron that turns.
const moreLabel = (open) => `${open ? 'Fewer options' : 'More options'}<span class="chev" aria-hidden="true"></span>`;
function setMore(open) {
  const btn = document.getElementById('more');
  btn.setAttribute('aria-expanded', String(open));
  btn.innerHTML = moreLabel(open);
}

function renderTrip(refocusChip) {
  if (ONE) { opRoute(); return; }
  clearTimers();
  if (!S.brief) { location.hash = '#/'; return; }
  // R34 (L5-1): a redraw of Check your trip keeps the text box itself, so the
  // caret, selection, scroll and Cmd/Ctrl+Z history survive, and a control the
  // traveler moved to keeps focus.
  const keptBox = document.querySelector('.compose #t2');
  if (keptBox) S.text = keptBox.value;
  const refocus = refocusChip ? null : focusSelector(document.activeElement);
  const b = S.brief;
  const n = b.questions.length;
  const status = tripStatus(b);
  const title = n ? QUESTION_WORDS[n] : briefGuesses(b) ? 'Check our guesses, then find plans.' : 'Check your trip, then find plans.';
  const can = BACKEND.canSearch(b);
  const routeNote = !b.unsupported && !n && !can.ok && can.note ? `<p class="note">${esc(can.note)}</p>` : '';
  const moreOpen = document.getElementById('more') && document.getElementById('more').getAttribute('aria-expanded') === 'true';
  const html = `
  <div class="compose">
    <h2 tabindex="-1">${esc(title)}</h2>
    <div class="sheetbox">
      <label for="t2" class="small ash">Your trip, in your words</label>
      <textarea id="t2" maxlength="1000">${esc(S.text)}</textarea>
      <div class="heard" aria-label="What we understood" aria-live="polite">${chipsHtml(b, true)}</div>
      <p class="small ash chiphelp">Tap anything to change it. An outline means it's our guess.</p>
      <div class="pop" id="pop" role="menu"></div>
      ${b.unsupported ? `<div class="q"><p class="note" style="margin-top:0">${esc(unsupportedText(b, DATA.places).text)}</p></div>` : b.questions.map((q, i) => questionHtml(q, i, n === 1 && BACKEND.canSearch(b).ok)).join('')}
      ${b.notes.map((x) => `<p class="note">${esc(x)}</p>`).join('')}
      ${redEyeNote(b)}${routeNote}${notUsedHtml(b)}
      <p class="morerow"><button class="small ul morebtn" type="button" id="more" aria-expanded="${moreOpen}" aria-controls="moreBox">${moreLabel(moreOpen)}</button></p>
      <div id="moreBox" ${moreOpen ? '' : 'hidden'}><div class="switches">${SWITCHES.map(([k, label]) => {
        const t = switchState(b, k);
        const name = label || `Walkable to ${b.anchor.value || 'the center'}`;
        const extra = t.assumed ? 'assumed for a week or more' : '';
        return `<div class="switch"><span class="sw-l">${esc(name)}${extra ? `<span class="st">${esc(extra)}</span>` : ''}</span><button type="button" role="switch" aria-checked="${t.on}" aria-label="${esc(name)}" data-switch="${k}"></button></div>`;
      }).join('')}
        <div class="switch"><label for="classSel">Hotel class</label><select id="classSel" data-class="1">${classOptions(b)}</select></div>
      </div></div>
      ${n ? '' : `<div class="sheetfoot">
        <span></span>
        <span>${status.ok ? '' : `<span class="why-disabled">${esc(status.why)}</span>`}<button class="btn" type="button" id="find" ${status.ok ? '' : 'disabled'}>Find plans →</button></span>
      </div>`}
    </div>
  </div>`;
  if (keptBox) swapAroundTextBox(html, keptBox); else app().innerHTML = html;
  if (refocus) { const el = app().querySelector(refocus); if (el) el.focus({ preventScroll: true }); }

  document.querySelectorAll('[data-chip]').forEach((c) => c.addEventListener('click', (e) => { e.stopPropagation(); openChipMenu(c); }));
  const defaults = app().querySelector('[data-defaults]');
  if (defaults) defaults.addEventListener('click', () => {
    const box = document.getElementById('moreBox');
    box.hidden = false;
    setMore(true);
    box.querySelector('[data-switch]').focus();
  });
  if (refocusChip) { const c = document.querySelector(`[data-chip="${refocusChip}"]`); if (c) c.focus(); }

  // The dates question: the date panel, inline (decision #55).
  const dpInline = document.getElementById('dpInline');
  if (dpInline) {
    mountDatePanel(dpInline, {
      inline: true,
      last: dpInline.dataset.last === '1',
      onPick: (start, end) => {
        S.brief = setBriefField(S.brief, 'dates', { start, end }, DATA.places);
        if (b.questions.length === 1 && tripStatus(S.brief).ok) { findPlans(); return; }
        renderTrip('dates');
      },
    });
  }

  // Answers to questions.
  app().querySelectorAll('[data-q]:not(.datepanel)').forEach((el) => el.addEventListener('click', () => {
    const q = b.questions[Number(el.dataset.q)];
    const places = DATA.places;
    if (el.dataset.opt !== undefined && q.ai) {
      S.brief = answerAiQuestion(b, q, Number(el.dataset.opt), places); // AQ1: the AI's question, our answer set
    } else if (el.dataset.opt !== undefined) {
      const v = q.options[Number(el.dataset.opt)].value;
      if (q.id === 'dates') S.brief = setBriefField(b, 'dates', v, places);
      else if (q.id === 'destination') S.brief = setBriefField(b, 'destination', v, places);
      else if (q.id === 'travelers') S.brief = setBriefField(b, 'travelers', { adults: Number(v), children: [] }, places);
      else if (q.id === 'city_nights' || q.id === 'between') S.brief = setBriefField(b, q.id, v, places); // Loop 7
    } else if (el.dataset.city) {
      S.brief = setBriefField(b, q.id, el.dataset.city, places);
    } else if (el.dataset.dates) {
      const from = document.getElementById('qFrom').value;
      const to = document.getElementById('qTo').value;
      if (!(from && to && to > from)) return;
      S.brief = setBriefField(b, 'dates', { start: from, end: to }, places);
    } else if (el.dataset.ages) {
      const ages = [...app().querySelectorAll('[data-age]')].map((i) => Number(i.value));
      if (ages.some((a) => !(a >= 0 && a <= 17) || Number.isNaN(a))) return;
      S.brief = setBriefField(b, 'travelers', { adults: b.travelers.adults, children: ages }, places);
    }
    // The answer to the last open question starts the search, if nothing else blocks it (Designer loop-1 §3.2).
    if (b.questions.length === 1 && tripStatus(S.brief).ok) { findPlans(); return; }
    renderTrip();
  }));

  // Re-read edited text after 800 ms idle, keeping what the traveler set by hand.
  // The redraw replaces the text box, so the cursor, selection and scroll are
  // carried over; otherwise focus puts the cursor back at the start (PM-5).
  let idle = null;
  const box = document.getElementById('t2');
  if (!box.dataset.wired) {
  box.dataset.wired = '1'; // wired once: the same box is kept across redraws
  box.addEventListener('input', (e) => {
    clearTimeout(idle);
    if (e.isComposing) return; // mid-character (IME): wait for compositionend
    idle = setTimeout(rereadNow, 800);
  });
  box.addEventListener('compositionend', () => { clearTimeout(idle); idle = setTimeout(rereadNow, 800); });
  function rereadNow() {
    const old = document.getElementById('t2');
    if (!old || old.value === S.text) return; // already read (Find plans takes pending words itself)
    const keep = { start: old.selectionStart, end: old.selectionEnd, dir: old.selectionDirection, scroll: old.scrollTop, focused: document.activeElement === old };
    S.text = old.value;
    S.brief = rereadKeepingSet(S.text, S.brief);
    renderTrip();
    const t = document.getElementById('t2');
    if (!keep.focused) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(keep.start, keep.end, keep.dir || 'none');
    t.scrollTop = keep.scroll;
  }
  }

  document.getElementById('more').addEventListener('click', () => {
    const box = document.getElementById('moreBox');
    box.hidden = !box.hidden;
    setMore(!box.hidden);
  });
  app().querySelectorAll('[data-switch]').forEach((sw) => sw.addEventListener('click', () => {
    const k = sw.dataset.switch;
    S.brief = setBriefField(S.brief, `toggle:${k}`, { on: !switchState(S.brief, k).on, strength: 'hard' }, DATA.places);
    renderTrip();
    const again = document.querySelector(`[data-switch="${k}"]`);
    if (again) again.focus();
  }));
  const classSel = document.getElementById('classSel');
  classSel.addEventListener('change', () => {
    const v = classSel.value;
    const value = v === 'any' ? { on: false, budget: false } : v === 'budget' ? { on: false, budget: true } : { on: true, min_stars: Number(v), budget: false, strength: 'hard' };
    S.brief = setBriefField(S.brief, 'toggle:hotel_class', value, DATA.places);
    renderTrip();
    const again = document.getElementById('classSel');
    if (again) again.focus();
  });
  const find = document.getElementById('find');
  if (find) find.addEventListener('click', findPlans);
}

/** A fresh search from the brief: relaxations from "Try this" end here
 *  (toggle relaxations already show as switches the traveler can see). */
function findPlans() {
  // Words typed in the last 800 ms aren't re-read yet: take them now.
  const box = document.querySelector('.compose #t2');
  if (box && box.value !== S.text) { S.text = box.value; S.brief = rereadKeepingSet(S.text, S.brief); }
  if (!tripStatus(S.brief).ok) { if (box) { renderTrip(); showOneMore(); } return; }
  S.config = DATA.config;
  S.relaxed = [];
  S.undo = [];
  // R34 (L5-1, decision #49): the text changed since the backend last read it,
  // so read it once more (Claude in live mode, keywords in sample mode).
  if (S.text !== S.readText) { readThenSearch(); return; }
  startSearch();
}

let readToken = 0;

async function readThenSearch() {
  const token = ++readToken;
  const find = document.getElementById('find');
  if (find) { find.disabled = true; find.textContent = 'Reading your trip…'; }
  const r = await briefForSearch({ text: S.text, lastRead: S.readText, brief: S.brief, backend: BACKEND, places: DATA.places, today: todayLocal() });
  if (token !== readToken) return; // a newer search or read took over
  S.brief = r.brief;
  if (r.read) S.intakeNote = r.note;
  S.readText = S.text;
  // P0 (Kamal, rev 00019): never silent. Only a genuinely new question or limit stops the search,
  // and then the page says so, scrolls to it and focuses it.
  if (!tripStatus(S.brief).ok) {
    if (location.hash !== '#/trip') { location.hash = '#/trip'; return; }
    renderTrip();
    showOneMore();
    return;
  }
  startSearch();
}

/** Point at what the re-read needs before the search can start: a lead line, scroll, focus. */
function showOneMore() {
  const q = app().querySelector('.q');
  const target = q || app().querySelector('#find') || app().querySelector('h2');
  if (q) q.insertAdjacentHTML('afterbegin', `<p class="onemore">${esc(ONE_MORE_TEXT)}</p>`);
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  const focusable = q ? q.querySelector('button, input, select') : null;
  (focusable || target).focus({ preventScroll: true });
  announce(`${ONE_MORE_TEXT} ${q ? q.innerText.replace(ONE_MORE_TEXT, '').trim().split('\n')[0] : ''}`.trim());
}

export const ONE_MORE_TEXT = 'One more thing before we search:';

/** P0: how long Find plans waits for the backend re-read before searching with the current brief. */
export const REREAD_TIMEOUT_MS = 3000;

/**
 * P0 (Kamal, rev 00019) on top of R34: the brief to search with.
 *  1. Values set by hand survive (reapplySet), and a field the old brief
 *     already had is never asked again just because the new reader didn't
 *     catch it (keepAnswered): the keyword fallback can't read every date form.
 *  2. Anything genuinely new (a different place or month in the text, a limit)
 *     comes back as questions/unsupported, so the page can point at it.
 *  3. A failed or slow (> timeoutMs) read searches with the current brief.
 * Returns { brief, read, note, fallback }.
 */
export async function briefForSearch({ text, lastRead, brief, backend, places, today, timeoutMs = REREAD_TIMEOUT_MS }) {
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs); });
  try {
    const r = await Promise.race([readForSearch({ text, lastRead, brief, backend, places, today }), slow]);
    if (r.timedOut) return { brief, read: false, note: null, fallback: 'slow' };
    // AI pages phase 2: the re-read at Find plans asks only what the code needs (the traveler already
    // checked the trip); the AI's own questions are for the first Check your trip.
    const fresh = r.read && r.brief.ai_questions ? finishBrief({ ...r.brief, ai_questions: undefined }, places) : r.brief;
    return { ...r, brief: r.read ? keepAnswered(fresh, brief, places) : r.brief, fallback: null };
  } catch {
    return { brief, read: false, note: null, fallback: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A question in the new reading for a field the old brief already had an
 * answer to is not re-asked, unless the new text says something different
 * about it (another month, a place we can't match, children's ages missing).
 */
export function keepAnswered(b, old, places) {
  const ids = new Set(b.questions.map((q) => q.id));
  const oldIds = new Set((old.questions || []).map((q) => q.id));
  const next = JSON.parse(JSON.stringify(b));
  let changed = false;
  const fresh = (id) => ids.has(id) && !oldIds.has(id);
  if (fresh('dates') && old.dates.start) {
    // A window that doesn't hold the old dates is a real change; the same window (or no date words) is the old answer.
    const w = dateWindow(b.dates, b.today || old.dates.start);
    if (!w || (old.dates.start >= addDays(w.start, -3) && old.dates.start <= w.end)) { next.dates = old.dates; changed = true; }
  }
  if (fresh('travelers') && old.travelers.adults) { next.travelers = old.travelers; changed = true; }
  // Children's ages answered before, for the same number of children.
  if (fresh('child_ages') && !old.travelers.ages_missing && old.travelers.children.length === b.travelers.children.length) { next.travelers = old.travelers; changed = true; }
  if (fresh('origin') && old.origin.value && !next.origin.value && !(b.unknown_places || []).some((u) => u.role === 'origin')) { next.origin = old.origin; changed = true; }
  if (fresh('destination') && old.destination.value && !b.destination.value && !b.destination.ambiguous && !(b.unknown_places || []).some((u) => u.role === 'destination')) {
    next.destination = old.destination;
    next.anchor = old.anchor;
    changed = true;
  }
  return changed ? finishBrief(next, places) : b;
}

/** Re-apply every field and toggle the traveler set by hand (mark 'set') from `old` onto a fresh reading. */
export function reapplySet(b, old, places) {
  const keep = {
    origin: () => old.origin.value,
    destination: () => old.destination.value,
    dates: () => ({ start: old.dates.start, end: old.dates.end }),
    travelers: () => ({ adults: old.travelers.adults, children: old.travelers.children }),
    budget: () => old.budget.amount,
    anchor: () => old.anchor.value,
  };
  for (const [f, v] of Object.entries(keep)) if (old[f] && old[f].mark === 'set') b = setBriefField(b, f, v(), places);
  for (const [k, t] of Object.entries(old.toggles)) if (t && t.mark === 'set') { const { mark, ...value } = t; b = setBriefField(b, `toggle:${k}`, value, places); }
  // AQ5 / AC139: prefs picked on their chips survive; the other prefs come from the new reading.
  for (const [k, p] of Object.entries(old.prefs || {})) if (p && p.source === 'set') b = setBriefField(b, `pref:${k}`, p.value, places);
  // An AI question answered on the page is not asked again by the next reading.
  if (old.ai_answered && old.ai_answered.length && b.ai_questions) b = finishBrief({ ...b, ai_answered: [...new Set([...(b.ai_answered || []), ...old.ai_answered])] }, places);
  return b;
}

/**
 * R34: the brief to search with. When the text changed since the backend last
 * read it, read it once more through the backend, then re-apply what the
 * traveler set by hand. Otherwise no call. Returns { brief, read, note }.
 */
export async function readForSearch({ text, lastRead, brief, backend, places, today }) {
  if (text === lastRead) return { brief, read: false, note: null };
  const r = await backend.read(text, today);
  return { brief: reapplySet(r.brief, brief, places), read: true, note: r.note || '' };
}

/** A selector for the focused control on Check your trip (not the text box), so a redraw can give it focus back. */
export function focusSelector(el) {
  if (!el || !el.getAttribute || el.id === 't2') return null;
  const attrs = ['data-chip', 'data-switch', 'data-q', 'data-opt', 'data-city', 'data-defaults', 'data-class', 'id']
    .filter((a) => el.hasAttribute(a)).map((a) => `[${a}="${String(el.getAttribute(a)).replace(/["\\]/g, '\\$&')}"]`);
  return attrs.length ? attrs.join('') : null;
}

/** Put the new Check your trip markup around the kept text box (and its label). */
function swapAroundTextBox(html, keptBox) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const compose = keptBox.closest('.compose');
  const sheet = keptBox.closest('.sheetbox');
  compose.querySelector('h2').replaceWith(tmp.querySelector('h2'));
  for (const el of [...sheet.children]) if (el !== keptBox && el.getAttribute('for') !== 't2') el.remove();
  for (const el of [...tmp.querySelector('.sheetbox').children]) if (el.id !== 't2' && el.getAttribute('for') !== 't2') sheet.appendChild(el);
}

/** Hotel class choices for More options (Loop 1, R16). */
function classOptions(b) {
  const hc = b.toggles.hotel_class;
  const cur = hc.budget ? 'budget' : hc.on ? String(hc.min_stars) : 'any';
  const opts = [['any', 'Any'], ['2', '2★ or more'], ['3', '3★ or more'], ['4', '4★ or more'], ['5', '5★ or more'], ['budget', 'Budget stay']];
  return opts.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
}

/** Re-parse edited text by keywords (free, while typing), then re-apply every field the traveler set by hand. */
function rereadKeepingSet(text, old) {
  return reapplySet(parseTrip(text, DATA.places, todayLocal()), old, DATA.places);
}

// ---- 3 · Searching -----------------------------------------------------------------

function railHtml() {
  // Designer loop-2 §B1: on phones "Edit trip" sits beside "Your trip" and the
  // chips are one sideways-scrolling row; desktop keeps the link at the bottom.
  return `<aside class="rail">
    <div class="railhead"><p class="small ash">Your trip</p><a class="edit ul edit-top" href="#/trip">Edit trip</a></div>
    <p class="words">${esc(S.text)}</p>
    <div class="heard" tabindex="0" aria-label="What we searched for">${chipsHtml(S.brief, false)}</div>
    <a class="edit ul edit-bottom" href="#/trip">Edit trip</a>
  </aside>`;
}

/**
 * Start a search through the backend and show its progress as it streams.
 * Only the newest search may update the page (Stop or a new search bumps the token).
 */
function startSearch(o = {}) {
  if (ONE && S.result) opCarryPicks(); // UX-1 (M1): a new search of the trip on screen takes the traveler's picks along
  const token = searchBegins();
  if (ONE) opSearchStarted(); else if (location.hash === '#/search') renderSearch(); else location.hash = '#/search';
  const onLayout = (ev) => { if (token === S.searchToken) applyLateLayout(ev); };
  const onNearby = (n) => { if (token === S.searchToken) applyNearby(n); };
  // COPY-2 (Kamal): "don't show flights unless search is complete": the server's first flights event is not
  // listened to; while the search runs the page shows only its progress, and the Flights step comes with the plans.
  // A reload must never search again (it costs a search): the run's id goes with the tab's draft as soon as
  // the server names it, and a reload picks the run up by that id (opResumeSearch).
  const onRun = (id) => { if (token !== S.searchToken || !id) return; S.liveRun = id; if (ONE) opSaveDraft(); };
  const brief = S.brief;
  watchSearch(token, brief, BACKEND.search(S.brief, { config: S.config, relaxations: S.relaxed, onLayout, onNearby, onRun, fresh: Boolean(o.fresh), compareTo: o.compareTo || null, pick: o.pick || null }, (ev) => {
    if (token !== S.searchToken) return;
    const pk = ev.step === 'part' ? ev.part : ev.step; // Loop 8: a 2-city search reports each part (R55)
    S.progress[pk] = { ...(S.progress[pk] || {}), ...ev };
    if (ONE || location.hash === '#/search') drawProgress();
    if (ONE) opProgressChat();
  }));
}

/** A search begins on the page (a new one, or one picked up by its run id after a reload). */
function searchBegins() {
  if (ONE) opStuckDone(); // STUCK-2: a new search of this trip ends the stuck question (notice, buttons, popup)
  const token = ++S.searchToken;
  S.result = null;
  S.progress = {};
  S.searchState = 'running';
  S.searchStartedAt = Date.now(); // round 5: the status line says so honestly once a search runs long
  S.searchMessage = '';
  S.searchFail = null;
  S.swaps = {};
  S.bookOpen = false;
  S.runId = null;
  S.reopened = false;
  S.nearby = null;
  S.priceChange = null;
  S.liveRun = null; // the run the server named for this search (kept with the draft: a reload picks it up)
  S.lateLayout = null; // backlog 3: a layout that came before the plans were drawn (applied when they are)
  S.versionOf = null; // a new search is a trip of its own (compare plans: versions search beside it, not here)
  S.lazyLayout = false;
  return token;
}

/** A search's outcome on the page: the plans, a refusal or a failure (only the newest search may draw). */
function watchSearch(token, brief, running) {
  return running.then((res) => {
    // Home (or start over) during the search: the run finished on its own; it joins Your trips.
    if (token !== S.searchToken) { if (ONE) opKeepLeftSearch(token, brief, res); return; }
    if (res.blocked) {
      S.searchState = 'blocked'; S.searchMessage = res.message;
      S.searchFail = searchFailure({ blocked: true, reason: res.reason, cap: res.cap, message: res.message });
      if (ONE) { opSearchEnded(); return; }
      if (location.hash === '#/search') renderSearch();
      return;
    }
    S.result = res.result;
    S.sample = res.sample;
    S.now = res.now;
    S.runId = res.runId || null;
    S.ratingOpen = res.ratingOpen === true;
    // Roadmap #14: parts reused from a recent search: the oldest one's check time, never "just now".
    S.checkedAt = res.pricesAt || new Date(res.now || Date.now()).toISOString();
    // Roadmap #1: a saved result of the same search shows when its prices were checked, and Check prices again.
    if (res.cached) { S.checkedAt = res.cached.checked_at; S.reopened = true; }
    // Roadmap #23: Check prices again compared with the run on screen; open on the same pair.
    S.priceChange = res.priceChange || null;
    const samePair = S.priceChange && S.priceChange.now_ids;
    S.plansTouched = false;
    S.searchState = 'idle';
    noteTrip(); // roadmap #10: Your trips
    if (ONE) { opSearchEnded(); return; }
    if (location.hash === '#/search') location.hash = plansHash(S.runId, samePair || undefined); else renderPlans();
  }).catch((e) => {
    if (token !== S.searchToken) return;
    S.searchState = 'error';
    S.searchMessage = String((e && e.message) || e);
    S.searchFail = searchFailure({ message: S.searchMessage });
    if (ONE) { opSearchEnded(); return; }
    if (location.hash === '#/search') renderSearch();
  });
}

/**
 * The fix for a reload during a search (it searched again: a second paid search). The draft kept the run's
 * id, so the page picks that run up from the store (GET /api/runs/<id> until it is done, then its trip:
 * the resume path a dropped stream already uses). Reads only: no search, no paid call.
 */
function opResumeSearch(runId) {
  const token = searchBegins();
  S.liveRun = runId;
  opSearchStarted();
  watchSearch(token, S.brief, Promise.resolve().then(() => BACKEND.resume(runId)));
}

/**
 * Polish 3: the AI layout arrives after the plans. Apply it only while the
 * traveler hasn't started reading (no scroll, tap or key on Plans, no swap):
 * a quick cross-fade (≤ 200 ms; none with reduced motion). Otherwise keep the
 * default order they are reading.
 */
function applyLateLayout(ev) {
  // Backlog 3: on the one page a late layout never moves the traveler (opLateLayout).
  if (ONE) { if (S.result) opLateLayout(ev); else S.lateLayout = ev; return; }
  if (!ev || !ev.result || !S.result) return;
  if (S.plansTouched || !onPlansRoute() || Object.keys(S.swaps).length) {
    // Roadmap #9: keep the order they are reading, but add the area notes to the hotel cards in place.
    const notes = ev.result.layout && ev.result.layout.area_notes;
    // Roadmap #24: the transfer notes come along too (the Plan page reads them when it next draws).
    const xfer = ev.result.layout && ev.result.layout.transfer_notes;
    if (xfer && Object.keys(xfer).length) S.result.layout = { ...(S.result.layout || {}), transfer_notes: xfer };
    // "Stays with a story": the category joins the chips row when its stories arrive (the row updates in place).
    const stories = ev.result.layout && ev.result.layout.stories;
    const hasStories = Boolean(stories && Object.keys(stories).length);
    if (hasStories) S.result.layout = { ...(S.result.layout || {}), stories };
    if ((notes && Object.keys(notes).length) || hasStories) {
      if (notes && Object.keys(notes).length) S.result.layout = { ...(S.result.layout || {}), area_notes: notes };
      if (onPlansRoute()) {
        // Roadmap #13: no jump: the card at the top of the screen stays put while lines are added; focus stays too.
        const a = readingAnchor();
        const f = document.activeElement;
        const sel = f && f.closest && f.closest('#mixWrap') ? mixFocusSelector(f) : null;
        redrawMix(sel);
        keepReadingAnchor(a);
      }
    }
    return;
  }
  const swap = () => {
    const hadFocus = document.activeElement && document.activeElement.matches('.stage h2');
    forgetPlace(); // roadmap #18: nothing was chosen yet, so the arranged page's own picks lead
    S.result = ev.result;
    renderPlans();
    if (hadFocus) { const h = app().querySelector('.stage h2'); if (h) h.focus({ preventScroll: true }); }
    announce('Plans arranged for your trip.');
  };
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = app().querySelector('.stage');
  if (reduce || !stage) { swap(); return; }
  stage.classList.add('fade-out');
  setTimeout(() => {
    if (S.plansTouched || !onPlansRoute()) { stage.classList.remove('fade-out'); return; }
    swap();
    const next = app().querySelector('.stage');
    if (!next) return;
    next.classList.add('fade-in');
    requestAnimationFrame(() => requestAnimationFrame(() => next.classList.remove('fade-in')));
  }, 90);
}

/**
 * Roadmap #3: cheaper nearby dates arrive after the plans. Kept for this search;
 * drawn into the flight step in place (no jump, focus kept) if Plans is showing.
 * It may come before the plans are drawn: renderPlans reads S.nearby too.
 */
function applyNearby(n) {
  if (!n || !Array.isArray(n.options) || !n.options.length) return;
  S.nearby = n;
  if (!S.result || !onPlansRoute() || !document.getElementById('mixWrap')) return;
  const a = readingAnchor();
  const f = document.activeElement;
  const sel = f && f.closest && f.closest('#mixWrap') ? mixFocusSelector(f) : null;
  redrawMix(sel);
  keepReadingAnchor(a);
}

/** Roadmap #3: "Search these dates": the same trip on the suggested dates, a normal (new) search. */
function searchNearby(start, end) {
  if (!S.brief || !start || !end) return;
  S.brief = setBriefField(S.brief, 'dates', { start, end }, DATA.places); // keeps the window; reads as "set"
  S.undo = [];
  startSearch();
}

const onPlansRoute = () => parseRoute(location.hash).name === 'plans';

/** Polish 3: any scroll, tap or key on Plans means the traveler is reading it. */
function watchPlansReading() {
  const touch = () => { if (onPlansRoute() && S.result) S.plansTouched = true; };
  window.addEventListener('pointerdown', touch, true);
  window.addEventListener('keydown', touch, true);
  window.addEventListener('wheel', touch, { passive: true });
  window.addEventListener('touchmove', touch, { passive: true });
  window.addEventListener('scroll', () => { if (window.scrollY > 24) touch(); }, { passive: true });
}

function tripLengthWord(b) {
  return b.dates.nights === 7 ? 'week' : `${b.dates.nights}-night trip`;
}

/** Progress rows: read the brief, flights, (live check), stays, build plans. */
/** NOAIR-3: the airport a one-destination trip's flights are searched to, "Toulon (TLN)", or ''. */
function opFlightsTo(b) {
  try { const a = flightAirportOf(b, DATA.places, DATA.airports); return a ? `${a.city} (${a.airport})` : ''; } catch { return ''; }
}

function progressRows() {
  const b = S.brief;
  const facts = [b.origin, b.destination, b.dates, b.travelers, b.budget, b.anchor].filter((f) => f.mark === 'read' || f.mark === 'set').length;
  const guesses = briefGuesses(b);
  const p = S.progress;
  const plans = p.plans && p.plans.status === 'done' ? (p.plans.passed ? `${p.plans.passed} plan${p.plans.passed === 1 ? '' : 's'}` : 'None pass') : '';
  if (chainBrief(b)) {
    // Loop 8 (R55): one row per part, in trip order; a hop with no flight stays as an ash row.
    const done = (e) => (!e ? 'todo' : e.status === 'running' ? 'now' : e.status === 'failed' ? 'failed' : 'done');
    const parts = multiSearchRows(b, DATA.places, multiCityDates(b), p, S.result).map((r) => ({ ...r, note: r.state === 'skip' ? '' : stepNote(r.note ? { note: r.note } : (r.passed === 0 ? { passed: 0 } : null), r.state) }));
    return [
      { name: 'Read your trip', state: 'done', looked: '—', passed: `${facts} from your words, ${guesses} guess${guesses === 1 ? '' : 'es'}` },
      ...parts,
      ...(p.live_check ? [{ key: 'live_check', name: 'Live price check on flights', state: done(p.live_check), looked: p.live_check.looked ?? '', passed: p.live_check.passed ?? '' }] : []),
      { key: 'plans', name: 'Build plans', state: done(p.plans), looked: '—', passed: plans },
    ];
  }
  const rows = [
    { name: 'Read your trip', state: 'done', looked: '—', passed: `${facts} from your words, ${guesses} guess${guesses === 1 ? '' : 'es'}` },
    { key: 'flights', name: opFlightsTo(b) ? `Flights to ${opFlightsTo(b)}` : 'Flights' }, // NOAIR-3: the airport searched
    // Polish 3: on a live search the row is there from the start, so nothing jumps when it begins.
    p.live_check || (!BACKEND.sample && S.searchState === 'running') ? { key: 'live_check', name: 'Live price check on flights' } : null,
    { key: 'stays', name: `Places to stay near ${b.anchor.value}` },
    { key: 'plans', name: 'Build plans', looked: '—', passed: plans },
  ].filter(Boolean);
  return rows.map((r) => {
    if (!r.key) return r;
    const e = p[r.key];
    // Polish 3: a live-check row that never started once stays began didn't run this time.
    if (r.key === 'live_check' && !e && (p.stays || p.plans)) return { ...r, state: 'skip', looked: '—', passed: 'Not run this time' };
    const state = !e ? 'todo' : e.status === 'running' ? 'now' : e.status === 'failed' ? 'failed' : 'done';
    return {
      ...r, state, note: stepNote(e, state),
      looked: r.looked !== undefined ? r.looked : e && e.looked !== undefined ? e.looked : state === 'done' ? '—' : '',
      passed: r.passed !== undefined ? r.passed : e && e.passed !== undefined ? e.passed : '',
    };
  });
}

/** A Searching row's note: the step's own, else L4-D13's line when it finished with nothing passing. */
export function stepNote(e, state) {
  if (e && e.note) return e.note;
  return state === 'done' && e && e.passed === 0 ? ZERO_PASSED_TEXT : '';
}

/** Polish 3: which kind of step a row is, for its own short line. */
const stepKind = (r) => (!r.key ? null : r.key.startsWith('leg:') ? 'flights' : r.key.startsWith('city:') ? 'stays' : r.key);

function drawProgress() {
  const body = document.getElementById('progBody');
  if (!body) return;
  const words = { done: 'done', now: 'in progress', todo: 'waiting', failed: 'failed', skip: 'not searched' };
  // The first waiting step shows as working while nothing else is running.
  const rows = progressRows();
  // Polish 3: after a failure, steps still marked working never finished.
  if (S.searchState !== 'running') for (const r of rows) if (r.state === 'now') r.state = 'todo';
  if (S.searchState === 'running' && !rows.some((r) => r.state === 'now')) {
    const next = rows.find((r) => r.state === 'todo');
    if (next) next.state = 'now';
  }
  body.innerHTML = rows.map((r) => {
    const kind = stepKind(r);
    const e = (r.key && S.progress[r.key]) || { looked: typeof r.looked === 'number' ? r.looked : undefined, passed: typeof r.passed === 'number' ? r.passed : undefined };
    const line = r.state === 'skip' ? r.passed : S.searchState !== 'running' && r.state === 'todo' ? 'Not reached' : kind ? searchStepLine(kind, r.state, e) : r.passed;
    const note = r.note && r.state !== 'failed' && r.note !== line ? r.note : '';
    // Kamal, round 6: on the one page the working step's round is the theme's own small scene (art.js).
    return `<li class="step s-${r.state}"><span class="si" aria-hidden="true">${ONE && r.state === 'now' ? searchMarkSvg() : ''}</span><span class="sb">
      <span class="sn">${esc(r.name)}<span class="sr"> (${words[r.state] || 'waiting'})</span></span>
      ${r.sub ? `<small class="ss">${esc(r.sub)}</small>` : ''}
      <span class="sl">${esc(line || '')}${note ? `<span class="snote"> · ${esc(note)}</span>` : ''}</span>
    </span></li>`;
  }).join('');
}

/** Polish 3: a quiet outline of the Plans comparison under the steps, so the page never looks empty. */
function plansSkeleton() {
  const row = (n) => `<div class="skrow">${'<i></i>'.repeat(n)}</div>`;
  return `<div class="skel" aria-hidden="true">${row(4)}${row(4)}${row(4)}${row(4)}${row(4)}${row(4)}</div>`;
}

function renderSearch() {
  if (ONE) { opRoute(); return; }
  clearTimers();
  if (!S.brief || (S.searchState === 'idle' && !S.result)) { location.hash = S.brief ? '#/trip' : '#/'; return; }
  if (S.searchState === 'idle' && S.result) { location.hash = plansHash(S.runId); return; }
  const b = S.brief;
  const multi = isMultiCity(b);
  if (S.searchState === 'blocked' || S.searchState === 'error') {
    // Polish 3: a designed failure block: what happened, what to do, and the steps as they stood.
    const f = S.searchFail || searchFailure({ blocked: S.searchState === 'blocked', message: S.searchMessage });
    app().innerHTML = `<div class="studio">${railHtml()}<div class="stage">
      <section class="failbox fail-${f.kind}" role="alert" aria-labelledby="failH">
        <span class="fi" aria-hidden="true"></span>
        <h2 id="failH" tabindex="-1">${esc(f.title)}</h2>
        <p class="fmsg">${esc(f.message)}</p>
        <p class="fhelp">${esc(f.help)}</p>
        <p class="acts">${f.retry ? '<button class="btn" type="button" id="again" data-paid="a new search">Try again →</button><a class="btn ghost" href="#/trip">Edit trip</a>' : '<a class="btn" href="#/trip">Edit trip →</a>'}</p>
      </section>
      ${f.retry && Object.keys(S.progress).length ? `<p class="small ash steps-cap">Where the search stopped</p><ol class="steps done-list" id="progBody"></ol>` : ''}
    </div></div>`;
    drawProgress();
    document.getElementById('failH').focus({ preventScroll: true });
    const again = document.getElementById('again');
    if (again) again.addEventListener('click', () => startSearch());
    return;
  }
  app().innerHTML = `
  <div class="studio">
    ${railHtml()}
    <div class="stage">
      <h2 tabindex="-1">${esc(multi ? multiSearchTitle(b, DATA.places) : `Finding plans for your ${cityName(b.destination.value)} ${tripLengthWord(b)}.`)}</h2>
      <p class="ash srhint">${esc(searchTimeHint(BACKEND.sample, multi))} ${multi ? 'Next: plans to compare.' : 'Next: up to three plans to compare.'} · <button class="ul ash stop" type="button" id="stop">Stop</button></p>
      <ol class="steps" id="progBody" aria-live="polite" aria-label="Search progress"></ol>
      ${plansSkeleton()}
    </div>
  </div>`;
  drawProgress();
  document.getElementById('stop').addEventListener('click', () => {
    S.searchToken += 1; // ignore whatever the stopped search still sends
    S.searchState = 'idle';
    location.hash = '#/trip';
  });
}

// ---- 4 · Plans ---------------------------------------------------------------------

function ctx() {
  const r = S.result;
  return { brief: S.brief, config: S.config, baseConfig: DATA.config, airports: DATA.airports, now: S.now, sample: S.sample, priceChanges: r.price_changes, overBudget: r.over_budget, overnightFallback: r.overnight_fallback, staysFor: r.staysFor, transferNotes: (r.layout && r.layout.transfer_notes) || {} };
}

/** Polish 5: "Good to know" with caveats: the caveat on its own calm line, then the rest; a repeat says "Same". */
function cavCell(c) {
  const cav = c.cavSame
    ? `<span class="cav ash">Same caveat<span class="sr"> as ${esc(c.base)}</span></span>`
    : c.cav.map((x) => `<span class="cav">${esc(x)}</span>`).join('');
  return `<td class="cavs">${cav}${c.rest.length ? `<span class="cavrest">${esc(c.rest.join(' · '))}</span>` : ''}</td>`;
}

function cmpCell(row, c, baseLabel = 'Lowest price') {
  // Loop 8 (R56): two-line cells, each line led by its city (or one line per flight / stay price).
  if (c.lines) return `<td>${c.lines.map((l) => `<span class="mline${l.muted ? ' ash' : ''}">${l.lead ? `<span class="ash">${esc(l.lead)}${l.colon ? ':' : ''}</span> ` : ''}${esc(l.text)}${l.sub ? `<small>${esc(l.sub)}</small>` : ''}</span>`).join('')}</td>`;
  // R30: a part shared with Lowest price reads "Same…" in ash; screen readers hear "Same as Lowest price".
  if (c.same) return `<td class="ash same">${esc(c.main)}<span class="sr"> as ${esc(baseLabel)}</span>${sub(c.sub)}</td>`;
  if (row.id === 'warnings' && c.cav) return cavCell(c);
  if (row.id === 'total') {
    return `<td class="num big">${c.old ? `<s>${esc(c.old)}</s>` : ''}${esc(c.main)}${sub(c.sub)}${sub(c.sub2)}${c.cov ? `<small class="tcov">${esc(c.cov)}</small>` : ''}</td>`;
  }
  if (row.id === 'reviews') return `<td class="num">${esc(c.main)} <span class="ash">${esc(c.sub)}</span></td>`;
  if (row.id === 'warnings' && c.muted && c.main === 'None') return '<td class="ash">—<span class="sr">Nothing to flag</span></td>'; // P1-17
  const cls = row.id === 'bags' ? 'num' : c.muted ? 'ash' : '';
  return `<td class="${cls}">${esc(c.main)}${sub(c.sub)}</td>`;
}

function howHtml(r) {
  const h = howWePicked(r, S.brief);
  return `<details class="how" id="how"><summary class="ul">How we picked these</summary>
    <p class="small ash" style="margin-top:12px">${h.summary.map(esc).join('<br>')}</p>
    <table class="tbl stack"><caption class="sr">Offers dropped per check</caption>
      <thead><tr><th scope="col">Check</th><th scope="col" class="r">Dropped</th></tr></thead>
      <tbody>${h.rows.map((x) => `<tr><td class="head">${esc(x.check)}</td><td class="r num" data-l="Dropped">${x.dropped}</td></tr>`).join('')}</tbody>
    </table>
    <p class="small ash" style="margin-top:10px">${esc(h.rules)}</p>
  </details>`;
}

/** Decision #59: the compare rows an AI layout plan didn't list, folded under the table. */
function moreRowsHtml(headRow, bodyRows) {
  return `<details class="how more" style="margin-top:14px"><summary class="ul">More details</summary>
      <div class="scroller lpin" tabindex="0" aria-label="More details, scrollable">
        <table class="tbl cmp" style="margin-top:12px"><caption class="sr">More details, one column per plan</caption>
          <thead>${headRow}</thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    </details>`;
}

// ---- Polish 4: trip strip, glyphs, Book steps ------------------------------------------

/** Polish 5: what a plan misses, said once under its why line, calmly (ash lead, a hairline, no terra). */
function planCaveatsHtml(plan) {
  const items = plan.caveat_line ? [plan.caveat_line] : plan.caveats || [];
  if (!items.length) return '';
  return `<div class="pcav" role="note"><p class="small ash">Good to know</p>${items.map((x) => `<p class="small">${esc(x)}</p>`).join('')}</div>`;
}

/**
 * The line under the Plans title. Audit 7: the trip itself (route, dates, who) is said once, by the
 * chips in the rail, so this says only what a plan is; "lowest price first" is gone (the steps order
 * the options now). Closest plans still say they are the closest.
 */
function plansContext(r) {
  if (r.multi) return multiPlansSub(r.plans[0]).replace(/ Lowest price first\.$/, '');
  return `Each plan is one flight and one stay.${r.closest ? ' Closest first.' : ''}`;
}

/** P4-2: When / Who / Stay / Getting there, from the same helpers the comparison uses (no new data). */
function stripCells(plan, b, c) {
  const cmp = comparisonTable([plan], c);
  const cell = (id) => (cmp.rows.find((x) => x.id === id) || { cells: [{}] }).cells[0];
  const fl = cell('flight');
  const st = cell('stay');
  const nights = plan.stay.nights;
  return [
    { dt: 'When', dd: fmtDateRange(b.dates.start, b.dates.end), small: `${nights} night${nights === 1 ? '' : 's'} at the stay` },
    { dt: 'Who', dd: travelersText(b) || '' },
    // R62: never the stay's `area` (live sources put a street address there).
    { dt: 'Stay', dd: plan.stay.name, small: st.sub || '' },
    { dt: 'Getting there', dd: fl.main || '', small: fl.sub || '' },
  ];
}

/** P4-2, 2-city: "Stays: Lisbon 3 nights · Porto 3 nights", "Flights: 3 one-way flights". */
function multiStripCells(plan, b, stays) {
  const nights = plan.stays.reduce((s, x) => s + x.nights, 0) + (b.own_stays ? multiParts(plan, b, DATA.places).stops.filter((x) => x.own).reduce((n, x) => n + (x.nights || 0), 0) : 0); // P5: their own place counts too
  const airlines = [...new Set(plan.flights.map((f) => f.airline))].join(', ');
  // UX-3 (M14): the cabin of each flight, said where the flights are ("Premium economy on 1 of 3 flights").
  const cw = cabinWords(plan, b, DATA.places);
  return [
    { dt: 'When', dd: fmtDateRange(b.dates.start, b.dates.end), small: `${nights} nights` },
    { dt: 'Who', dd: travelersText(b) || '' },
    { dt: 'Stays', dd: plan.stays.map((s, i) => `${stays[i].city} ${s.nights} night${s.nights === 1 ? '' : 's'}`).join(' · '), small: plan.stays.map((s) => s.name).join(' · ') },
    { dt: 'Flights', dd: plan.flights.length === 1 ? 'One-way flight' : plan.flights.length ? `${plan.flights.length} one-way flights` : 'None (not in this plan)', small: [cw && (cw.mixed || cw.key !== 'economy') ? cw.word : '', airlines].filter(Boolean).join(' · ') },
  ];
}

/**
 * UX-3 (M14): what a plan's cabins add, in words, for the line under the total: "premium economy on the flight out".
 * '' when every flight is in the trip's own cabin.
 */
/**
 * Roadmap #7: what each plan's total covers. When every plan's line is the same it is said once under the table
 * ("Totals: …"); otherwise each Total cell carries its own.
 */
function plansCovers(plans) {
  const covs = plans.map((p) => { try { return planIncludes(p, S.brief, planCabinPhrase(p)); } catch { return ''; } });
  const same = covs.every((x) => x === covs[0]);
  return { covs: same ? covs.map(() => '') : covs, note: same && covs[0] ? `Totals: ${covs[0]}. Airport transfers, food and activities aren't included.` : TOTALS_NOTE };
}

/** Roadmap #7: how many flights a multi plan books, in words ("Round trip" for one round-trip fare). */
function flightsWord(fl) {
  const list = (fl || []).filter(Boolean);
  if (list.length === 1 && Array.isArray(list[0].directions) && list[0].directions.length === 2) return 'Round trip';
  return list.length === 1 ? '1 flight' : `${list.length} flights`;
}

function planCabinPhrase(plan) {
  const flights = (plan && (Array.isArray(plan.flights) ? plan.flights : [plan.flight])) || [];
  const base = baseCabin(S.brief);
  const n = flights.length;
  const leg = (i) => (n === 1 ? '' : i === 0 ? 'the flight out' : i === n - 1 ? 'the flight home' : 'the flight between the cities');
  const by = new Map();
  flights.forEach((f, i) => { const c = f && f.cabin && f.cabin !== base ? f.cabin : ''; if (c) by.set(c, [...(by.get(c) || []), i]); });
  if (!by.size) return '';
  return [...by].map(([c, idx]) => `${(CABIN_TEXT[c] || c).toLowerCase()}${n > 1 ? ` on ${idx.length === n ? 'every flight' : idx.map(leg).join(' and ').replace(/ and the flight /g, ' and ')}` : ''}`).join(', ');
}

function tripStripHtml(cells) {
  return `<dl class="tripstrip">${cells.map((x) => `<div><dt>${esc(x.dt)}</dt><dd>${nwText(x.dd)}${x.small ? `<small>${nwText(x.small)}</small>` : ''}</dd></div>`).join('')}</dl>`;
}

// P4-10: six glyphs, 16 px, 1.5 px stroke, currentColor (ash). Journey rows and Book steps only.
const ICONS = {
  depart: '<path d="M2 14h12"/><path d="M3.2 10.6l8.9-4.3a1.2 1.2 0 0 1 1.1 2.1l-8.7 4.2-2.6-1.4z"/><path d="M6.9 8.8 5.8 4.7l1.3-.6 2.9 3.2"/>',
  arrive: '<path d="M2 14h12"/><path d="M2.6 5.6l9.3 3.8a1.2 1.2 0 0 1-.8 2.2L2.4 8.4z"/><path d="M6.8 7.2l2.3-3.6 1.4.5-.8 4.3"/>',
  connect: '<path d="M2.5 5h10M10 2.5 12.5 5 10 7.5"/><path d="M13.5 11h-10M6 8.5 3.5 11 6 13.5"/>',
  stay: '<path d="M2 3.5V13M14 13V9.5a2 2 0 0 0-2-2H7.5v3"/><path d="M2 10.5h12"/><circle cx="4.6" cy="8.4" r="1.2"/>',
  free: '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>',
  leave: '<path d="M2.5 14.5h11"/><path d="M4.5 14.5v-12h7v12"/><circle cx="9.4" cy="8.6" r=".7" fill="currentColor" stroke="none"/>',
};
function icon(name) {
  return ICONS[name] ? `<svg class="ico" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>` : '';
}

/** P4-9: "1 · Flight" → a numbered ink ring, the glyph, then the part. */
function bookStepHtml(step) {
  const m = /^(\d+) · (.+)$/.exec(step);
  if (!m) return esc(step);
  return `<span class="bstep"><span class="ring" aria-hidden="true">${m[1]}</span><span class="sr">Step ${m[1]}: </span>${icon(/^Stay/.test(m[2]) ? 'stay' : 'depart')}${esc(m[2])}</span>`;
}

// ---- Share link -----------------------------------------------------------------------
// A quiet "Copy link" on Plans and Plan; on a reopened trip, when its prices were
// checked and a primary "Check prices again" (one new search, same brief).

function copyLinkHtml(hash, withPick) {
  return `<span class="copyrow"><button class="ul ash copylink" type="button" data-copy="${esc(hash)}"${withPick ? ' data-copy-pick' : ''}>Copy link</button><span class="copied" role="status" aria-live="polite"></span></span>`;
}

/**
 * Roadmap #23: one calm line at the top of Plans after Check prices again, with both
 * checks' times and, from the third check, a "Price history" list. Words carry the
 * direction (up / down), never colour alone. Sample prices are never compared.
 */
function priceChangeHtml() {
  const c = S.priceChange;
  if (!c || S.sample) return '';
  const now = Date.now();
  const head = pwHeadline(c, { nowMs: now });
  if (!head) return '';
  const rows = pwHistoryRows(c, now);
  const [fCol, hCol] = pwHistoryCols(c); // "Flights" / "Hotels" on a 2-city trip
  const hist = rows.length ? `<details class="pwhist"><summary class="ul">Price history</summary>
      <table class="pwtab"><caption class="sr">Each check of these prices, newest first</caption>
        <thead><tr><th scope="col">Checked</th><th scope="col">Total</th><th scope="col">${fCol}</th><th scope="col">${hCol}</th><th scope="col">Change</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.when)}</td><td>${esc(r.total)}</td><td>${esc(r.flight)}</td><td>${esc(r.hotel)}</td><td>${esc(r.change)}</td></tr>`).join('')}</tbody>
      </table></details>` : '';
  const next = pwNextStep(c); // a part no longer offered: the next step
  return `<div class="pwline" role="status"><p class="pwhead">${esc(head)}</p><p class="small ash pwmeta">${next ? `${esc(next)} ` : ''}${esc(pwTrackedLine(c))} ${esc(pwAgesLine(c, now))}</p>${hist}</div>`;
}

/** Roadmap #23: the change line shows (then the stale bar doesn't repeat when prices were checked). */
const priceChangeShown = () => Boolean(S.priceChange && !S.sample && pwHeadline(S.priceChange, { nowMs: Date.now() }));

function tripBarHtml() {
  if (!S.runId) return '';
  return priceChangeHtml() + tripBarOnly();
}

function tripBarOnly() {
  const copy = copyLinkHtml(plansHash(S.runId), true); // roadmap #18: the link opens on the pair chosen when it's copied
  if (!S.reopened) return `<p class="tripbar">${copy}</p>`;
  // Roadmap #4: 24 h or older → the "prices may have changed" bar, a status the screen reader hears.
  const old = staleHead(S.checkedAt, Date.now());
  // Roadmap #23: under the change line (which gives both checks' times) only "may have changed".
  const checked = priceChangeShown() ? 'Prices may have changed since then.' : pricesCheckedLine(S.checkedAt, Date.now());
  if (old) return `<div class="tripbar stale old" role="status">
      <p class="small"><span class="strong">${esc(old)}</span> ${esc(checked)}</p>
      <p class="tacts"><button class="btn sm" type="button" data-recheck data-paid="a new search">Check prices again →</button>${copy}</p>
    </div>`;
  return `<div class="tripbar stale">
      <p class="small info"><span class="dotnote"></span>${esc(checked)}</p>
      <p class="tacts"><button class="btn sm" type="button" data-recheck data-paid="a new search">Check prices again →</button>${copy}</p>
    </div>`;
}

/** Kamal round 10: a clear "Back to plans" at the top of the Plan page; it returns to where they were. */
const backToPlansHtml = () => `<button class="btn ghost sm backbtn" type="button" data-backplans><span aria-hidden="true">←</span> Back to plans</button>`;
function backToPlans() {
  // Kamal (twice): Back to plans must always land on Plans. History is not used: after a 2-city search
  // or a re-check the entry before the plan isn't always Plans, so going back in history could do nothing.
  // Always go to this trip's Plans with the pick on screen; redraw if the address is already there.
  let pick = null;
  try { pick = S.mix && S.result && S.mix.for === S.result ? pickOf(S.mix) : null; } catch { pick = null; }
  const h = plansHash(S.runId, pick);
  if (S.result && location.hash === h) { route(); return; }
  if (!S.result) { location.hash = '#/'; return; } // nothing to go back to: Home
  location.hash = h;
}

/**
 * Designer audit: Copy link, Add to calendar, Send to my partner and Print sit in one
 * "Share" menu (a button with aria-haspopup; arrows move, Esc closes, focus returns).
 * The items keep their data-* hooks, so wireShare and takeAway handle them as before.
 */
function planHeadActs(key) {
  const item = (attr, text) => `<button class="shitem" type="button" role="menuitem" tabindex="-1" ${attr}>${text}</button>`;
  const items = [
    S.runId ? item(`data-copy="${esc(planHash(S.runId, key))}"`, 'Copy link') : '',
    item(`data-ics="${esc(key)}"`, 'Add to calendar'),
    item(`data-send="${esc(key)}"`, 'Send to my partner'),
    item('data-print', 'Print or save as PDF'),
  ].join('');
  return `<span class="phacts shmenu"><span class="copied" role="status" aria-live="polite"></span><button class="btn ghost sm shbtn" type="button" id="shareBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="shareMenu">Share</button><span class="shpop" id="shareMenu" role="menu" aria-labelledby="shareBtn" hidden>${items}</span></span>`;
}

/** The Share menu's keyboard and pointer behaviour (one listener set, for every plan page). */
function wireShareMenu() {
  const menuOf = (t) => t && t.closest && t.closest('.shmenu');
  const close = (m, focus) => {
    const pop = m.querySelector('.shpop');
    if (pop.hidden) return;
    pop.hidden = true;
    m.querySelector('.shbtn').setAttribute('aria-expanded', 'false');
    if (focus) m.querySelector('.shbtn').focus();
  };
  const open = (m, at) => {
    const pop = m.querySelector('.shpop');
    pop.hidden = false;
    m.querySelector('.shbtn').setAttribute('aria-expanded', 'true');
    const items = [...pop.querySelectorAll('[role="menuitem"]')];
    if (items.length) items[at === 'last' ? items.length - 1 : 0].focus();
  };
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const m = menuOf(t);
    document.querySelectorAll('.shmenu').forEach((x) => { if (x !== m) close(x, false); });
    if (!m) return;
    if (t.closest('.shbtn')) { if (m.querySelector('.shpop').hidden) open(m); else close(m, true); return; }
    if (t.closest('[role="menuitem"]')) close(m, true); // the item's own action runs in wireShare
  }, true);
  document.addEventListener('keydown', (e) => {
    const m = menuOf(e.target);
    if (!m) return;
    const pop = m.querySelector('.shpop');
    const items = [...pop.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(e.target);
    if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); e.stopPropagation(); close(m, true); return; }
    if (e.target.closest('.shbtn') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(m, e.key === 'ArrowUp' ? 'last' : 'first'); return; }
    if (i < 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
    // Roadmap #21: focus never leaves an open menu for the page behind it: Tab closes it and focus
    // goes back to Share (the button that opened it).
    else if (e.key === 'Tab') { e.preventDefault(); close(m, true); }
  });
}

function planStaleHtml() {
  return planChangeHtml() + planStaleOnly();
}

/** Roadmap #23: the Plan page of the re-checked pair carries the same change line (one line, both times). */
function planChangeHtml() {
  const c = S.priceChange;
  if (!c || S.sample || !S.result) return '';
  const r = parseRoute(location.hash);
  const plan = r.name === 'plan' && r.key ? currentPlan(r.key) : null;
  if (!pwIsPlanOf(c, plan)) return '';
  const now = Date.now();
  const head = pwHeadline(c, { nowMs: now });
  return head ? `<p class="small pwplan num" role="status"><span class="strong">${esc(head)}</span> <span class="ash">${esc(pwAgesLine(c, now))}</span></p>` : '';
}

function planStaleOnly() {
  if (!S.reopened) return '';
  const old = staleHead(S.checkedAt, Date.now()); // roadmap #4: the same bar on the Plan page at 24 h or more
  const checked = planChangeHtml() ? 'Prices may have changed since then.' : pricesCheckedLine(S.checkedAt, Date.now()); // #23: the line above gives the times
  if (old) return `<div class="tripbar stale old pstale" role="status"><p class="small"><span class="strong">${esc(old)}</span> ${esc(checked)}</p><p class="tacts"><button class="btn sm" type="button" data-recheck data-paid="a new search">Check prices again →</button></p></div>`;
  return `<p class="small info pstale"><span class="dotnote"></span>${esc(checked)} <button class="ul" type="button" data-recheck data-paid="a new search">Check prices again</button></p>`;
}

/** Roadmap #23: Check prices again sends the run on screen and the pair kept on it (ids only), for the compare. */
function recheckOpts() {
  const kept = S.result && S.mix && S.mix.for === S.result && S.result.plans.length ? pickOf(S.mix) : null;
  return { fresh: true, compareTo: S.runId || null, pick: kept && kept.f && kept.s ? { f: kept.f, s: kept.s } : null };
}

/** Where a copy or send says "Copied": next to the link, or beside the Share menu. */
const feedbackSpot = (el) => el.parentElement.querySelector('.copied') || (el.closest('.shmenu') && el.closest('.shmenu').querySelector('.copied'));

/** One listener for every screen: Copy link and Check prices again. */
function wireShare() {
  document.addEventListener('click', async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const copy = t && t.closest('[data-copy]');
    if (copy) {
      const withPick = copy.hasAttribute('data-copy-pick') && S.result && S.mix && S.mix.for === S.result && S.result.plans.length;
      const ok = await copyText(shareUrl(location.href, withPick ? plansHash(S.runId, pickOf(S.mix)) : copy.dataset.copy, DATA.publicUrl));
      const out = feedbackSpot(copy);
      if (!out) return;
      out.textContent = copyFeedback(ok);
      out.classList.add('on');
      clearTimeout(out.hideTimer);
      out.hideTimer = setTimeout(() => out.classList.remove('on'), 2400);
      return;
    }
    if (t && t.closest('[data-backplans]')) { backToPlans(); return; }
    if (t && t.closest('[data-recheck]')) { S.undo = []; startSearch(recheckOpts()); return; }
    const rate = t && t.closest('#rateCard [data-rate],#rateCard [data-choose],#rateCard [data-rate-close],#rateCard [data-rate-edit]');
    if (rate) { await onRateTap(rate); return; }
    const take = t && t.closest('[data-ics],[data-send]');
    if (take) { await takeAway(take); return; }
    if (t && t.closest('[data-print]')) window.print(); // Polish 4 (P4-11): the print styles keep the plan, drop the chrome
  });
}

// ---- Rating card (roadmap #7) ------------------------------------------------------------
// After Plans: "How good were these options?" and "Which would you book?". Quiet,
// dismissible, never blocking; each tap saves on its own. Only for a stored run while
// the server allows rating from the page (src/ui/rating.js holds the markup and state).

function rateState() {
  if (!S.rate || S.rate.runId !== S.runId) S.rate = rateStart(S.runId);
  return S.rate;
}

function rateCardSlot() {
  const plans = (S.result && S.result.plans) || [];
  const st = rateState();
  if (guestDemo()) return ''; // DEMO-1: rating is a test-time tool, not for a guest
  if (!rateVisible(st, { runId: S.runId, ratingOpen: S.ratingOpen, canRate: Boolean(BACKEND && BACKEND.rate), plans })) return '';
  return rateCardHtml(st, plans.map((p) => ({ key: p.key, label: p.label })));
}

/** Redraw the card alone (nothing above it moves); keep focus on what was tapped. */
function redrawRateCard(focusSel) {
  const el = document.getElementById('rateCard');
  if (!el) return;
  const html = rateCardSlot();
  if (!html) { el.remove(); return; }
  el.outerHTML = html;
  const next = focusSel && document.querySelector(`#rateCard ${focusSel}`);
  if (next) next.focus({ preventScroll: true });
}

async function onRateTap(btn) {
  const runId = S.runId;
  const before = rateState();
  const tap = btn.dataset.rate ? { rate: btn.dataset.rate } : btn.dataset.choose ? { choose: btn.dataset.choose }
    : btn.hasAttribute('data-rate-close') ? { close: true } : { edit: true };
  const sel = tap.rate ? `[data-rate="${tap.rate}"]` : tap.choose ? `[data-choose="${CSS.escape(tap.choose)}"]` : tap.edit ? '[data-rate="1"]' : null;
  const { st, send } = rateTap(before, tap);
  S.rate = st;
  redrawRateCard(sel);
  if (!send) return;
  const res = await BACKEND.rate(runId, send);
  if (S.runId !== runId) return; // another trip is on the page now
  S.rate = rateSaved(S.rate, res && res.ok, before);
  redrawRateCard(document.activeElement && document.activeElement.closest('#rateCard') ? sel : null);
}

/** Roadmap #5: "Add to calendar" saves an .ics; "Send to my partner" shares or copies the summary. */
async function takeAway(btn) {
  const key = btn.dataset.ics || btn.dataset.send;
  const plan = S.result && currentPlan(key);
  if (!plan) return;
  const url = S.runId ? shareUrl(location.href, planHash(S.runId, key), DATA.publicUrl) : '';
  if (btn.dataset.ics) { downloadIcs(planIcs(plan, S.brief, DATA, { now: Date.now(), url }), icsFileName(plan, S.brief, DATA.places)); return; }
  const text = planSummaryText(plan, S.brief, DATA, { url, checkedAt: S.checkedAt, now: Date.now() });
  const out = feedbackSpot(btn);
  const said = sendFeedback(await sendSummary(text, 'Our trip plan'));
  if (!out || !said) return;
  out.textContent = said;
  out.classList.add('on');
  clearTimeout(out.hideTimer);
  out.hideTimer = setTimeout(() => out.classList.remove('on'), 2400);
}

/** A stored run, as the backend's loadRun gave it, becomes the page state. No search. */
function useStoredRun(run) {
  S.text = run.text || '';
  S.readText = S.text;
  S.brief = run.brief;
  S.relaxed = (run.relaxations || []).slice();
  S.config = configWithRelaxations(DATA.config, S.relaxed);
  S.result = run.result;
  S.sample = run.sample;
  S.now = Date.now(); // price ages are told from now, honestly
  S.runId = run.id;
  S.checkedAt = run.checked_at;
  S.priceChange = run.price_change || null; // roadmap #23: the compare this run made, as stored
  S.ratingOpen = run.rating_open === true;
  S.versionOf = typeof run.version_of === 'string' ? run.version_of : null; // compare plans (#97): the trip this run is a version of
  S.readNote = typeof run.read_note === 'string' && run.read_note ? { run: run.id, text: run.read_note } : null; // G2: a sample's note on how it was read
  S.lazyLayout = run.lazy_layout === true;
  S.rate = { ...rateStart(run.id), value: (run.rated && run.rated.value) || null, chosen: (run.rated && run.rated.chosen) || null };
  S.reopened = true;
  S.plansTouched = true; // a reopened page never re-arranges itself
  S.searchState = 'idle';
  S.swaps = {};
  S.undo = [];
  S.bookOpen = false;
}

/** Roadmap #13: one quiet placeholder card (a flight or a hotel), the size of the real one. */
function skeletonCard(kind) {
  return `<div class="mcard skcard sk${kind}" aria-hidden="true">${kind === 'hotel' ? '<i class="skph"></i>' : ''}${'<i></i>'.repeat(kind === 'hotel' ? 4 : 5)}</div>`;
}

/**
 * Roadmap #13: while a share link reads its trip, the page is already its real layout in quiet
 * shapes (the Searching skeleton's style): Plans as the rail, title and the step's three cards;
 * Plan as its panel, trip strip and sections. Never a blank page, however slow the read.
 */
function tripOpenSkeleton(name) {
  const bar = (w, cls = '') => `<i class="skbar${cls}" style="width:${w}"></i>`;
  const wait = '<p class="srwait sr" role="status">Opening your trip…</p>';
  if (name === 'plan') {
    return `<div class="planview tripopen skpage" aria-busy="true">${wait}
      <aside class="ghostrail" aria-hidden="true">${bar('60%')}${bar('85%')}</aside>
      <div class="panel" aria-hidden="true">
        <div class="ph">${bar('96px')}</div>
        <div class="pbody">
          <h3 tabindex="-1" class="skh">Opening your trip…</h3>
          <div class="skstrip">${'<i></i>'.repeat(4)}</div>
          <div class="sksect">${bar('80px', ' skt')}${bar('92%')}${bar('70%')}${bar('84%')}</div>
          <div class="sksect">${bar('64px', ' skt')}${bar('88%')}${bar('62%')}</div>
        </div>
      </div>
    </div>`;
  }
  return `<div class="studio tripopen skpage" aria-busy="true">${wait}
    <aside class="rail" aria-hidden="true">${bar('40%')}${bar('92%', ' skw')}${bar('76%', ' skw')}</aside>
    <div class="stage">
      <h2 tabindex="-1">Opening your trip…</h2>
      <p class="ash skline" aria-hidden="true">${bar('min(420px, 80%)')}</p>
      <div class="skmix" aria-hidden="true">
        <div class="sksteps">${bar('64px')}${bar('64px')}${bar('64px')}</div>
        <div class="sksec">${bar('180px', ' skt')}</div>
        <div class="mgrid mflights">${skeletonCard('flight').repeat(3)}</div>
      </div>
    </div>
  </div>`;
}

function openTrip(runId, hash, name) {
  const token = ++S.tripToken;
  clearTimers();
  app().innerHTML = tripOpenSkeleton(name);
  const load = BACKEND.loadRun ? Promise.resolve().then(() => BACKEND.loadRun(runId)) : Promise.resolve({ ok: false, reason: 'missing' });
  load.catch(() => ({ ok: false, reason: 'offline' })).then((res) => {
    if (token !== S.tripToken || location.hash !== hash) return;
    if (!res.ok) { renderTripUnavailable(res.reason); fadeIn(app().firstElementChild); return; }
    useStoredRun(res.run);
    noteTrip(); // roadmap #10: a share link opened is kept in Your trips too
    route();
    fadeIn(app().querySelector('.stage, .panel')); // roadmap #13: the trip replaces its shapes calmly
  });
}

function renderTripUnavailable(reason) {
  clearTimers();
  const m = tripUnavailable(reason);
  app().innerHTML = `<div class="static tripgone">
    <section class="failbox calm" aria-labelledby="goneH">
      <h2 id="goneH" tabindex="-1">${esc(m.title)}</h2>
      <p class="fmsg">${esc(m.message)}</p>
      <p class="acts"><a class="btn" href="#/">Plan a new trip →</a></p>
    </section>
  </div>`;
  document.getElementById('goneH').focus({ preventScroll: true });
}

function renderPlans() {
  if (ONE) { opRoute(); return; }
  clearTimers();
  if (!S.result) { location.hash = S.brief ? '#/trip' : '#/'; return; }
  const r = S.result;
  const b = S.brief;
  // D-09: "Showing plans with 1 stop allowed · Undo".
  const relaxedLine = S.relaxed.length
    ? `<p class="small" style="margin-top:14px"><span class="dotnote"></span>${esc(relaxedNote(S.relaxed, b))}${S.undo.length ? ' · <button class="ul" type="button" id="undo">Undo</button>' : ''}</p>` : '';
  if (r.plans.length === 0) {
    const rows = relaxationRows(r.relaxations);
    // R22: a set-aside soft wish still gets its note; R23: never a silent dead end.
    const asideNotes = r.notes.filter((n) => ['soft_aside', 'overnight_fallback', 'class_fallback'].includes(n.code));
    const dead = deadEndLine(r);
    app().innerHTML = `<div class="studio">${railHtml()}<div class="stage">
      <h2 tabindex="-1">${esc(titleFor(0))}</h2>
      <p class="ash" style="margin-top:12px;font-size:.9375rem">${esc(blockingSentence(r.blocking))}</p>${tripBarHtml()}${relaxedLine}
      <div class="notes" style="margin-top:12px">${asideNotes.map((n) => `<p class="small"><span class="dotnote"></span>${esc(noteText(n, b))}</p>`).join('')}</div>
      ${rows.length ? `<table class="tbl stack" style="margin-top:28px;max-width:640px"><caption class="sr">Changes that would find plans</caption>
        <thead><tr><th scope="col">Try</th><th scope="col" class="r">Plans</th><th scope="col" class="r">From</th><th scope="col"><span class="sr">Action</span></th></tr></thead>
        <tbody>${rows.map((x, i) => `<tr><td class="head">${esc(x.try)}</td><td class="r num" data-l="Plans">${esc(x.plans)}</td><td class="r num" data-l="From">${esc(x.from)}</td><td class="r go"><button class="btn sm ghost" type="button" data-relax="${i}" data-paid="a new search">Try this</button></td></tr>`).join('')}</tbody>
      </table>` : `<p class="note">${esc(dead || "Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again.")}</p>
      <p class="acts deadacts"><a class="btn" href="#/trip">Edit trip →</a></p>`}
      ${nearFlightsHtml(nearFlightsTable(r, { brief: b, config: S.config, now: S.now, sample: S.sample }))}
      ${howHtml(r)}
    </div></div>`;
    app().querySelectorAll('[data-relax]').forEach((btn) => btn.addEventListener('click', () => applyRelaxation(r.relaxations[Number(btn.dataset.relax)])));
    wireUndo();
    return;
  }
  const c = ctx();
  const cmp = r.multi ? multiComparisonTable(r.plans, { ...c, places: DATA.places, result: r }) : comparisonTable(r.plans, c);
  // Decision #59 (AP2): an AI layout plan orders the sections and rows; the rows it
  // doesn't list go in a fold under the table. With no layout, the page is as before (AP1).
  const L = r.layout || null;
  const keys = r.plans.map((p) => p.key);
  const laid = layoutRows(cmp.rows, L, keys);
  const table = { ...cmp, rows: laid.rows };
  // Order on the page (Designer loop-1 §3.4): title, sub, the "why only N"
  // block (R20), notes, the table, the totals note, How we picked.
  const notes = (r.multi ? multiNotesOrder(r.notes) : r.notes).filter((n) => n.code !== 'over_budget');
  const noteLine = (n) => `<p class="small${noteInfo(n)}"><span class="dotnote"></span>${esc(noteText(n, b))}</p>`;
  const why = fewerLine(r, S.config, b);
  const whyBlock = why ? `<div class="whyfew" role="note">
      <p class="lead">${esc(why)}</p>
      <p class="small">${esc(countsLine(r))}</p>
      <p class="small"><button class="ul seechecks" type="button" id="seeChecks">See what we checked</button></p>
    </div>` : '';
  const keyLine = r.multi // R32
    ? priceKeyLine(r.plans.flatMap((p) => [...p.flights, ...p.stays]).map((o) => keyTypeOf(priceLabel(o, c.now, c.config))))
    : comparisonKeyLine(r.plans, c);
  const pc = plansCovers(r.plans);
  const rowHtml = (row) => `<tr><th scope="row"${row.emph ? ' class="strong"' : ''}>${esc(row.label)}</th>${row.cells.map((cell, i) => cmpCell(row, row.id === 'total' && pc.covs[i] ? { ...cell, cov: pc.covs[i] } : cell, r.plans[0].label)).join('')}</tr>`;
  const n = r.plans.length;
  const headRow = `<tr><th scope="col"><span class="sr">Compare</span></th>${table.columns.map((col) => `<th scope="col" class="pc${col.key === 'cheapest' ? ' cg' : ''}${r.closest && col.key !== 'cheapest' ? ' second' : ''}">${esc(col.label)}${col.sub ? `<small class="differs">${esc(col.sub)}</small>` : ''}</th>`).join('')}</tr>`;
  const moreHtml = laid.more.length ? moreRowsHtml(headRow, laid.more.map(rowHtml).join('')) : '';
  // Polish 3: 2-city plans get the layout too, so the lead falls back to the 2-city why line.
  const lead = L ? L.why_lines[keys[0]] || (r.multi ? multiWhy(r.plans[0], b, DATA.places, DATA.airports) : whyText(r.plans[0], b, DATA.airports)) : '';
  const sections = {
    lead: (() => { const lp = leadParts(r.plans[0].label, lead); return `<div class="whyfew"><p class="lead"><span class="ash">${esc(lp.label)} ·</span> ${esc(lp.text)}</p></div>`; })(),
    notes: `${whyBlock}${relaxedLine}<div class="notes" style="margin-top:12px">${notes.map(noteLine).join('')}</div>`,
    compare_table: `<p class="hint above" id="cmpHint" style="display:none">${n === 3 ? 'Swipe to see all three plans →' : 'Swipe to see both plans →'}</p>
    <div class="scroller lpin" id="cmpScroll" tabindex="0" aria-label="Plan comparison, scrollable">
      <table class="tbl cmp" style="margin-top:18px"><caption class="sr">Plan comparison, one column per plan</caption>
        <thead>${headRow}</thead>
        <tbody>${table.rows.map(rowHtml).join('')}</tbody>
        <tfoot><tr class="acts"><th scope="row"><span class="sr">Open</span></th>${r.plans.map((p) => `<td><a class="btn sm${p.key === 'cheapest' ? '' : ' ghost'}" href="${planHash(S.runId, p.key)}">See this plan →</a></td>`).join('')}</tr></tfoot>
      </table>
    </div>${moreHtml}
    <p class="fine pricekey">${keyLine ? `${esc(keyLine)} ` : ''}${esc(pc.note)}${S.sample ? ' Sample data, not real prices.' : ''}</p>`,
    how_we_picked: howHtml(r),
  };
  // Decision #72: the notes, then Choose your flight / Choose your hotel with the sticky bar,
  // then the suggested plans side by side in a fold (the #15 table, unchanged inside it).
  const order = layoutSections(L, 'plans_page');
  const top = order.filter((id) => id === 'lead' || id === 'notes');
  const rest = order.filter((id) => !top.includes(id)).map((id) => (id === 'compare_table'
    ? `<details class="cmpfold"><summary class="ul">Compare the suggested plans side by side</summary>${sections[id]}</details>` : sections[id]));
  // Roadmap #18: a link with another pick than the one on screen (pasted in this tab) shows that pick.
  const st = mixState();
  const link = parseRoute(location.hash).pick;
  if (link && !samePick(link, pickOf(st))) applyPick(st, link);
  app().innerHTML = `<div class="studio">${railHtml()}<div class="stage">
    <h2 tabindex="-1">${esc(titleFor(n, S.result.plans.some((p) => p.closest)))}</h2>
    <p class="ash" style="margin-top:12px;font-size:.9375rem">${esc(plansContext(r))}</p>
    ${tripBarHtml()}
    ${top.map((id) => sections[id]).join('\n    ')}
    <div id="mixWrap">${mixHtml()}</div>
    ${rest.join('\n    ')}
    ${rateCardSlot()}
  </div></div>`;
  wireMix();
  savePlace(); // roadmap #18: the scroll is kept by route(), which restores it
  updateSwipeHint();
  const see = document.getElementById('seeChecks');
  if (see) see.addEventListener('click', () => {
    const how = document.getElementById('how');
    how.open = true;
    how.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    how.querySelector('summary').focus({ preventScroll: true });
  });
  wireUndo();
}

/**
 * R31 (Designer L4-D4): "Flights that passed" / "Closest flights" on the no-plan
 * page. Supporting information after "Try this": links say "View on …", never "Book".
 */
// Polish 1 (P1-9): terra means "the one" or "this costs you something"; notes that
// only inform get an ash dot.
const INFO_NOTES = new Set(['multi_one_way', 'multi_between', 'own_stay', 'stay_shorter', 'repicked']);
const noteInfo = (n) => (INFO_NOTES.has(n.code === 'city_note' && n.note ? n.note.code : n.code) ? ' info' : '');

function nearFlightsHtml(t) {
  if (!t) return '';
  const closest = t.variant === 'closest';
  // P1-19: nothing breaks inside a time or a duration.
  const nwSub = (t) => (t ? `<small>${esc(t).replace(/(\d+ h \d+ m|\d+:\d\d [ap]m)/g, '<span class="nw">$1</span>')}</small>` : '');
  const cell = (c, l) => `<td data-l="${esc(l)}"><span class="nw">${esc(c.main)}</span>${nwSub(c.sub)}</td>`;
  return `<section class="nearfl" aria-labelledby="nearH">
    <h3 id="nearH">${esc(t.head)}</h3>
    <p class="ash">${esc(t.sub)}</p>
    <table class="tbl stack"><caption class="sr">${esc(t.head)}</caption>
      <thead><tr><th scope="col">Flight</th><th scope="col">Out</th><th scope="col">Back</th>${closest ? '<th scope="col">Misses</th>' : ''}<th scope="col" class="r">${esc(t.fare_head)}</th><th scope="col" class="go"><span class="sr">Link</span></th></tr></thead>
      <tbody>${t.rows.map((x) => `<tr><td class="head"><span class="strong">${esc(x.flight.main)}</span>${x.flight.sub ? `<small>${x.flight.sub.split(' · ').map((f) => `<span class="nw">${esc(f)}</span>`).join(' · ')}</small>` : ''}</td>${cell(x.out, 'Out')}${cell(x.back, 'Back')}${closest ? `<td data-l="Misses">${esc(x.misses)}</td>` : ''}<td class="r num" data-l="${esc(t.fare_head)}"><span class="strong">${esc(x.fare.main)}</span>${sub(x.fare.sub)}</td><td class="go" data-l="">${x.link ? link(x.link) : ''}</td></tr>`).join('')}</tbody>
    </table>
    ${t.more ? `<p class="fine">${esc(t.more)}</p>` : ''}
  </section>`;
}

/** The swipe hint shows only when the comparison is wider than its box (Designer loop-1 §3.4). */
function updateSwipeHint() {
  const box = document.getElementById('cmpScroll');
  const hint = document.getElementById('cmpHint');
  if (!box || !hint) return;
  const plans = S.result ? S.result.plans.length : 0;
  hint.style.display = plans > 1 && box.scrollWidth > box.clientWidth + 1 ? 'block' : 'none';
  updateScrollFade(box);
  if (!box.dataset.fade) { box.dataset.fade = '1'; box.addEventListener('scroll', () => updateScrollFade(box), { passive: true }); }
}

/** D-4: a box can still scroll right (more plan columns to see). */
export function canScrollMore(box) {
  return box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
}

/** D-4: right-edge fade on the plan comparison while it can still scroll. */
function updateScrollFade(box) {
  box.classList.toggle('more', canScrollMore(box));
}

/** Undo the last "Try this": restore the brief and rules from before it and show that result again. */
function wireUndo() {
  const btn = document.getElementById('undo');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const prev = S.undo.pop();
    if (!prev) return;
    // Restore the earlier result as it was: no new search, so Undo never costs anything.
    S.brief = prev.brief;
    S.config = prev.config;
    S.relaxed = prev.relaxed;
    S.result = prev.result;
    S.sample = prev.sample;
    S.now = prev.now;
    S.swaps = {};
    renderPlans();
    announce(S.result.plans.length ? titleFor(S.result.plans.length, S.result.plans.some((p) => p.closest)) : `${titleFor(0)} ${blockingSentence(S.result.blocking)}`);
  });
}

function applyRelaxation(x) {
  S.undo.push({ brief: S.brief, config: S.config, relaxed: S.relaxed.slice(), result: S.result, sample: S.sample, now: S.now });
  // A pair row (R24) applies both changes; Undo restores both at once.
  for (const a of x.apply.all || [x.apply]) applyOne(a);
  S.relaxed.push(...(x.ids || [x.id]));
  startSearch();
}

function applyOne(a) {
  const x = { apply: a };
  if (x.apply.turn_off_toggle) {
    S.brief = setBriefField(S.brief, `toggle:${x.apply.turn_off_toggle}`, { on: false }, DATA.places);
  } else if (x.apply.set_toggle) {
    // "Allow 3★ and up" (AC38b): the toggle stays on with a lower value.
    S.brief = setBriefField(S.brief, `toggle:${x.apply.set_toggle}`, x.apply.value, DATA.places);
  } else if (x.apply.set) {
    const copy = JSON.parse(JSON.stringify(S.config));
    for (const [path, value] of Object.entries(x.apply.set)) {
      const keys = path.split('.');
      let o = copy;
      for (const k of keys.slice(0, -1)) o = o[k];
      o[keys[keys.length - 1]] = value;
    }
    S.config = copy;
  }
}

// ---- 5 · Plan (panel) ----------------------------------------------------------------

function currentPlan(key) {
  return S.swaps[key] || S.result.plans.find((p) => p.key === key);
}

/**
 * #65: another plan's flight as one short row: airline and stops · out and back
 * times · journey · fare and Choose. "Details" opens its horizontal timeline and
 * its fare facts (bags, price checked), so no table scrolls sideways.
 */
function flightAltHtml(body, n) {
  const dirs = body.directions;
  const lines = (f) => dirs.map((d, i) => `<span class="fl">${f(d, i)}</span>`).join('');
  return `<li class="salt">
    <div class="srow frow">
      <span class="sn"><span class="tagc">${esc(body.tag)}</span><span class="strong">${esc(dirs.map((d) => d.airline).filter((a, i, all) => all.indexOf(a) === i).join(' / '))}</span>${lines((d, i) => `<small>${i === 0 ? 'Out' : 'Back'} · ${esc(d.via)}</small>`)}</span>
      <span class="ft num">${lines((d, i) => `<span class="ash">${i === 0 ? 'Out' : 'Back'}</span> ${esc(d.depart.main)} → ${esc(d.arrive.main)}<small>${esc(d.depart.sub)} → ${esc(d.arrive.sub.split(' · ')[0])}</small>`)}</span>
      <span class="fj num">${lines((d) => `${esc(d.journey)}<small>journey</small>`)}</span>
      <span class="sp num"><span class="strong">${body.fare.old ? `<s>${esc(body.fare.old)}</s> ` : ''}${esc(body.fare.main)}</span><small>for ${esc(String(n))}${body.fare.delta ? ` · ${esc(body.fare.delta)}` : ''}</small>${body.source && body.source.badge ? `<small class="pbadge">${esc(body.source.badge)}</small>` : ''}<button class="choose" type="button" data-choose="flight:${esc(body.id)}">Choose</button></span>
    </div>
    <details class="sdet"><summary class="ul">Details</summary>${timelineHtml(body.timeline)}${flightFactsHtml(body, n)}</details>
  </li>`;
}

/**
 * Decision #65 (round 5): one direction is one horizontal line. Airports are
 * nodes, flights are arrows with the flight number and flight time, layovers are
 * gaps with the wait and any warning. Under 640 px the line turns into a compact
 * vertical list (one line per node), so nothing scrolls sideways.
 */
function lineHtml(items, label) {
  // Decision #72: a connection airport reads Arrive → Layover → Depart, top to bottom.
  const node = (x) => `<li class="tn${x.lay ? ' tconn' : ''}"><span class="tnh"><span class="strong">${esc(x.code)}</span> <span class="num">${esc(x.time)}${plusMark(x.plus)}</span></span><small>${esc(x.day)} · ${esc(x.city)}${x.terminal ? ` · ${esc(x.terminal)}` : ''}</small>${x.lay ? lay(x.lay) : ''}${x.dep ? `<small class="tdep">departs <span class="num">${esc(x.dep.time)}${plusMark(x.dep.plus)}</span>${x.dep.day !== x.day ? ` ${esc(x.dep.day)}` : ''}${x.dep.terminal ? ` · ${esc(x.dep.terminal)}` : ''}</small>` : ''}</li>`;
  const seg = (x) => `<li class="ts"><span class="tf">${esc(x.flight)}</span><span class="tar" aria-hidden="true"></span><span class="td num">${x.dur ? `<span class="nw">${esc(x.dur)} flight</span>` : ''}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span></li>`;
  const gap = (x) => `<li class="tg${x.notes.length ? ' warn' : ''}"><span>Layover <span class="num nw">${esc(x.dur)}</span></span>${x.notes.length ? `<small>${esc(x.notes.join(' · '))}</small>` : ''}</li>`;
  // Decision #71 (round 6): a layover sits under its connection airport, in the node's column.
  const lay = (x) => `<span class="tlay${x.notes.length ? ' warn' : ''}">Layover <span class="num nw">${esc(x.dur)}</span>${x.notes.length ? `<small>${esc(x.notes.join(' · '))}</small>` : ''}</span>`;
  const out = [];
  items.forEach((x, i) => {
    if (x.kind !== 'gap') return;
    const prev = items[i - 1];
    if (prev && prev.kind === 'node') prev.lay = x; else out.push(i); // no arrival node before it: keep it as a gap
  });
  const nodeWithLay = node;
  return `<ol class="tline" aria-label="${esc(label)}">${items.map((x, i) => (x.kind === 'node' ? nodeWithLay(x) : x.kind === 'seg' ? seg(x) : out.includes(i) ? gap(x) : '')).join('')}</ol>`;
}

/** R62 + #65: the plan's flight, one horizontal line per direction, captioned with its airline. */
function timelineHtml(tl, cabin = '') {
  return `<div class="tl">${tl.directions.map((d) => `<div class="tld${d.head ? ' tdir' : ''}">
    ${d.head ? `<p class="tdh">${esc(d.head)}</p>` : ''}
    <p class="tlcap"><span class="strong">${esc(d.head ? d.sub : d.caption)}</span>${d.airline ? `<span class="strong"> · ${esc(d.airline)}</span>` : ''}${cabin ? `<span class="tlcab"> · ${esc(cabin)}</span>` : ''}</p>
    ${lineHtml(d.line, d.caption)}
  </div>`).join('')}</div>`;
}

/** R62: fare for the party, bags, the price-checked label and "View on … ↗", once under the timeline (one ticket). */
function flightFactsHtml(body, n) {
  return `<dl class="ffacts">
    <div><dt>Fare for ${esc(String(n))}</dt><dd class="num pprice"><span class="strong">${body.fare.old ? `<s>${esc(body.fare.old)}</s> ` : ''}${esc(body.fare.main)}</span>${sub(body.fare.sub)}</dd></div>
    <div><dt>Bags</dt><dd>${esc(body.bags.main)}${sub(body.bags.sub)}</dd></div>
    <div><dt>Price checked</dt><dd>${sourceCell(body.source)}</dd></div>
  </dl>`;
}


// ---- Decision #72: mix and match (Kamal round 7) ------------------------------------------
// Choose your flight, then your hotel; the suggested plans become one-tap pairings; a sticky
// bar holds the pair, its total and "Review plan →" (the Plan page, with the existing swaps).

/** Trip model P5: a trip searched part by part (2+ stops, their own place, no flight there, one way or ending elsewhere). */
const chainBrief = (b) => Boolean(b && (isMultiCity(b) || (b.own_stays && b.own_stays.length) || b.trip_end || b.trip_start));

/** Trip model P5: the trip's dates with its chain (briefChain), for the stay windows of any shape. */
function chainDates(b) {
  const d = multiCityDates(b);
  return d ? { ...d, chain: briefChain(b, d) } : d;
}

/** The mix for the shown result, made once per result; the selection survives re-renders. */
function mixState() {
  const r = S.result;
  if (S.mix && S.mix.for === r) return S.mix;
  if (r.multi) {
    const m = mixTwoCity(r, chainDates(S.brief));
    // CABIN-2: each leg shows its own cabin (the search's to start), with its own loading and message.
    S.mix = { for: r, m, f: [...m.pick.flightIds], s: [...m.pick.stayIds], split: { pend: null, status: 'idle', msg: null }, cabins: m.legs.map(() => baseCabin(S.brief)), lpend: m.legs.map(() => null), lmsg: m.legs.map(() => null) };
  } else {
    const m = mixOneCity(r, ctx(), cityName(S.brief.destination.value));
    // Decision #73: the cabin shown starts as the search's own (the brief's, else Economy).
    S.mix = { for: r, m, f: m.pick.flightId, s: m.pick.stayId, cabin: baseCabin(S.brief), pending: null, msg: null };
  }
  if (ONE) opRecommendedPicks(S.mix); // UX-2 (H10, review 1 M2): what we pick for them is what the cards call Recommended
  restorePlace(S.mix); // roadmap #18: Back or refresh opens where the traveler was
  return S.mix;
}

/**
 * UX-2 (H10, review 1 M2): the picks made for the traveler before they choose are the cards marked Recommended (the
 * flight, then each hotel for the dates that flight gives), the same ranking the cards' labels come from, so the bar,
 * the steps bar and a plan reached early hold what the page recommends ("If you recommend it, why did you pick the
 * other one?"). A kept place, a link or the traveler's own picks still win (restorePlace, the M1 carry, a tap).
 */
function opRecommendedPicks(st) {
  const r = S.result;
  const ro = rankOpts();
  const recOf = (picks) => { const p = picks.find((x) => x.labels.includes('Recommended')); return p ? p.offer : null; };
  try {
    if (!r.multi) {
      const all = cabinAll(st);
      const f = recOf(flightPicks(all, S.brief, { ...ro, prior: stickyPrior('flight', 'trip', st) }).picks);
      if (f && flightChoosable(f)) { st.f = f.id; st.m.pick.flightId = f.id; }
      const flight = all.find((x) => x.id === st.f) || r.plans[0].flight;
      const pool = st.m.staysFor(flight) || [];
      const h = recOf(hotelPicks(onePerHotel(pool), S.brief, { ...ro, prior: stickyPrior('hotel', '0') }).picks);
      if (h && !hotelPrice(h, pool, ctx()).unpriced) { st.s = h.id; st.m.pick.stayId = h.id; }
      return;
    }
    st.m.legs.forEach((l, i) => {
      const f = recOf(flightPicks(legAll(l), S.brief, { ...ro, prior: stickyPrior('flight', l.key, st) }).picks);
      if (f && flightChoosable(f)) { st.f[i] = f.id; st.m.pick.flightIds[i] = f.id; }
    });
    const dates = multiCityDates(S.brief);
    if (!dates) return;
    const flights = st.m.legs.map((l, i) => legAll(l).find((x) => x.id === st.f[i]) || l.flights[0]);
    st.m.cities.forEach((city, i) => {
      const w = cityWindowFor(i, flights, dates, st.m.between);
      const win = city.stays.filter((s) => s.check_in_date === w.check_in && s.check_out_date === w.check_out);
      const h = recOf(hotelPicks(onePerHotel(win), S.brief, { ...ro, prior: stickyPrior('hotel', String(i)) }).picks);
      if (h && hotelPrice(h, cityPool(city, w), ctx()).offer) { st.s[i] = h.id; st.m.pick.stayIds[i] = h.id; }
    });
  } catch { /* the plans' own picks stay */ }
}

// ---- Roadmap #18: keep my place ------------------------------------------------------------
// The Plans page remembers, per run, the pair, the open step, each "See all" list, the cabin
// and the scroll position: in memory for this tab (Back works with storage off) and in
// sessionStorage when the browser allows it (refresh). The Plans link carries the pair, ids
// only (src/ui/share.js). No calls: a kept cabin whose prices aren't in this tab stays on the
// search's cabin with a note, and its button says "See price" until the traveler taps it.

const PLACE_MEM = new WeakMap(); // result → its place, for this tab
const hasWindow = () => typeof window !== 'undefined' && typeof location !== 'undefined';

/** The pair (and cabin, when not the search's own) as a link carries it. */
function pickOf(st) {
  // Roadmap #27: a link to a trip with a night moved carries its split (n=5-2).
  if (S.result.multi) return { f: st.f, s: st.s, n: S.brief.cities.some((c) => Number.isInteger(c.base_nights)) ? currentSplit(S.brief) : null };
  return { f: st.f, s: st.s, c: st.cabin !== baseCabin(S.brief) ? st.cabin : null };
}

/** The place kept for the result on screen: this tab's memory first, then sessionStorage. */
function keptPlace() {
  if (!S.result) return null;
  const mem = PLACE_MEM.get(S.result);
  if (mem) return mem;
  const stored = S.runId ? readPlace(sessionStore(), S.runId) : null;
  if (stored) PLACE_MEM.set(S.result, stored);
  return stored;
}

/** A fresh mix opens at the kept place; a pick in the link wins over the kept pair. */
function restorePlace(st) {
  if (!hasWindow()) return;
  const kept = keptPlace();
  const link = parseRoute(location.hash).pick || null;
  if (kept) applyView(st, kept);
  if (link) applyPick(st, link);
  else if (kept && (kept.f || kept.s)) applyPick(st, { f: kept.f, s: kept.s, c: kept.cabin });
}

/** The open step and each list's open state, sort, filters and rows shown; unknown keys are dropped. */
function applyView(st, p) {
  if (p.step === 'flight' || p.step === 'hotel') st.step = p.step;
  if (p.cmp) st.cmp = Object.fromEntries(Object.entries(p.cmp).map(([k, v]) => [k, [...v]])); // roadmap #17: ids not in this trip are skipped when drawn
  const walkMax = rankOpts().walkMax;
  for (const [name, ls] of Object.entries(p.lists || {})) {
    const flight = name.startsWith('mixf');
    const sorts = (flight ? FLIGHT_SORTS : HOTEL_SORTS).map(([k]) => k);
    const filters = (flight ? FLIGHT_FILTERS : hotelFilters(walkMax)).map(([k]) => k);
    const to = listState(st, name);
    to.open = ls.open === true;
    to.sort = sorts.includes(ls.sort) ? ls.sort : 'rec';
    to.filters = (ls.filters || []).filter((k) => filters.includes(k));
    to.shown = Math.max(LIST_STEP, Math.ceil((ls.shown || 0) / LIST_STEP) * LIST_STEP);
    if (!flight && SHELF_KEYS.includes(ls.shelf)) to.shelf = ls.shelf; else delete to.shelf; // decision #75
  }
  // Decision #80: each city's hotel category and how many of its hotels show (Show 6 more rounds up).
  for (const [name, cv] of Object.entries(p.cats || {})) {
    const to = catState(st, name);
    to.key = cv.key === 'rec' || cv.key === 'starred' || SHELF_KEYS.includes(cv.key) ? cv.key : 'rec';
    if (cv.starSeen) to.starSeen = true;
    to.shown = Math.max(CATEGORY_STEP, Math.ceil((cv.shown || 0) / CATEGORY_STEP) * CATEGORY_STEP);
  }
  // Roadmap #27: a split chosen on the stepper and not updated yet.
  if (st.split && p.pend) setPendingSplit(st, p.pend);
  // The map-first hotel step: each city's Grid or Map view.
  for (const [name, v] of Object.entries(p.views || {})) {
    if (!st.views) st.views = {};
    st.views[name] = v === 'map' ? 'map' : 'grid';
  }
}

/**
 * Show pick { f, s, c } when this trip has it. A part it doesn't know falls back to the
 * suggestion, and a cabin not loaded in this tab to the search's cabin (no call is made);
 * either way one calm line says so (st.note), until the traveler chooses something.
 */
function applyPick(st, pick) {
  const r = S.result;
  let note = null;
  if (r.multi) {
    const ids = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    const fl = ids(pick.f);
    const sl = ids(pick.s);
    st.m.legs.forEach((l, i) => {
      if (!fl[i]) return;
      const f = legAll(l).find((x) => x.id === fl[i] && flightChoosable(x));
      // CABIN-2: a flight in a cabin loaded on tap shows that cabin; one not loaded in this tab says so (no call).
      const cab = /^(economy|premium_economy|business|first):/.exec(String(fl[i]));
      if (f) { st.f[i] = f.id; if (st.cabins) st.cabins[i] = f.cabin || baseCabin(S.brief); } else if (cab && !note) note = { cabin: cab[1] }; else note = 'unknown';
    });
    st.m.cities.forEach((city, i) => {
      if (!sl[i]) return;
      const s = [...city.hotels, ...city.stays].find((x) => x.id === sl[i]); // in that city only
      if (s) st.s[i] = s.id; else note = 'unknown';
    });
    if ((pick.f && fl.length !== st.m.legs.length) || (pick.s && sl.length !== st.m.cities.length)) note = 'unknown';
    // Roadmap #27: a link whose split isn't the one on screen shows it as pending (no call until Update).
    if (pick.n) setPendingSplit(st, pick.n);
  } else {
    const base = baseCabin(S.brief);
    const want = pick.c || base;
    let cabinNote = null;
    if (want === base) st.cabin = base;
    else if (!cabinOptions(S.brief).includes(want)) { st.cabin = base; note = 'unknown'; } else {
      const e = cabinEntry(st, want);
      if (e && e.status === 'ready' && e.flights.length) st.cabin = want;
      else { st.cabin = base; cabinNote = want; }
    }
    st.pending = null;
    st.msg = null;
    const all = cabinAll(st);
    const f = typeof pick.f === 'string' && !cabinNote ? all.find((x) => x.id === pick.f && flightChoosable(x)) : null;
    if (f) st.f = f.id;
    else {
      st.f = st.cabin === base ? st.m.pick.flightId : recommendedId(all);
      if (pick.f && !cabinNote) note = 'unknown';
    }
    if (typeof pick.s === 'string') {
      const flight = all.find((x) => x.id === st.f);
      const s = stayById(st, pick.s) || ((flight && st.m.staysFor(flight)) || []).find((x) => x.id === pick.s);
      if (s) { seeStay(st, s); st.s = s.id; } else note = 'unknown';
    } else if (pick.s) note = 'unknown';
    if (cabinNote && !note) note = { cabin: cabinNote };
  }
  // With no cabin control on screen (sample data), the note doesn't point at a button that isn't there.
  st.note = !note ? null : note === 'unknown' ? placeNote('unknown')
    : placeNote(showCabins(st) ? 'cabin' : 'cabin_off', CABIN_TEXT[note.cabin] || note.cabin, CABIN_TEXT[baseCabin(S.brief)]);
}

/**
 * Keep the Plans page's place. scroll: also keep the scroll position (only while Plans is the
 * page drawn: a scroll, a choice, leaving it, a reload). The link gets the pair too, unless a
 * restore note is showing (then the link keeps what was shared until the traveler chooses).
 */
function savePlace({ scroll = false, leaving = false } = {}) {
  if (!hasWindow() || !S.result || !S.mix || S.mix.for !== S.result || !S.result.plans.length) return;
  if (!leaving && !onPlansRoute()) return;
  const st = S.mix;
  const before = PLACE_MEM.get(S.result);
  const y = scroll ? Math.round(window.scrollY || 0) : before && before.y ? before.y : 0;
  const place = { step: st.step, views: st.views || {}, f: st.f, s: st.s, cabin: st.cabin, lists: st.lists || {}, cmp: st.cmp || {}, cats: st.cats || {}, y };
  if (st.split && st.split.pend) place.pend = st.split.pend; // roadmap #27: a split chosen, not updated yet
  PLACE_MEM.set(S.result, place);
  if (S.runId) writePlace(sessionStore(), S.runId, place);
  if (S.runId && !st.note) picksSave(S.runId, { ...pickOf(st), cabin: st.cabin || null });
  if (leaving || !S.runId || st.note) return;
  const want = plansHash(S.runId, pickOf(st));
  if (location.hash === want) return;
  try { history.replaceState(history.state, '', want); } catch { /* the link keeps the pick it had */ }
}

/** Forget the kept place (a late AI layout re-arranged an untouched page: its own picks lead). */
function forgetPlace() {
  if (!S.result) return;
  PLACE_MEM.delete(S.result);
  if (S.runId) writePlace(sessionStore(), S.runId, {});
}

/** Where Plans was scrolled to, for Back and refresh (0 when nothing is kept). */
function keptScroll() {
  const p = S.result && PLACE_MEM.get(S.result);
  return (p && p.y) || 0;
}

/** Scroll, choices and leaving keep the place; the browser's own scroll restore is off (route() sets it). */
function watchPlace() {
  try { history.scrollRestoration = 'manual'; } catch { /* older browsers: route() still scrolls */ }
  let t = 0;
  window.addEventListener('scroll', () => {
    if (!onPlansRoute()) return;
    clearTimeout(t);
    t = setTimeout(() => savePlace({ scroll: true }), 150);
  }, { passive: true });
  window.addEventListener('pagehide', () => { if (onPlansRoute()) savePlace({ scroll: true }); });
}

/** The badge on a mix card: the suggested plans it belongs to ("Lowest price · More comfort"), from in_plans. */
/** Roadmap #9: the AI layout's area notes (checked: no numbers), by hotel name. */
const areaNotes = () => (S.result && S.result.layout && S.result.layout.area_notes) || {};
/** "Stays with a story": the AI's phrase per hotel name (the category's members), from the same layout call. */
const storyNotes = () => (S.result && S.result.layout && S.result.layout.stories) || {};

/**
 * Decision #73: a map snapshot of where the hotel is, from OpenStreetMap tiles (no key, no paid call),
 * with a dot for the place the walk is measured to. Opens Google Maps. 'card' or 'dialog' size.
 */
function mapSnapHtml(card, size) {
  // Audit 2: a smaller snapshot on cards (96 px tall); the pop-up keeps the larger one.
  const w = size === 'dialog' ? 560 : 320;
  const h = size === 'dialog' ? 220 : 96;
  const mm = minimap({ lat: card.lat, lng: card.lng }, card.anchor_pt, w, h);
  if (!mm) return '';
  const label = `Map: where ${card.name} is${mm.anchor ? `, and ${mm.anchor.name}` : ''}. Opens Google Maps.`;
  return `<a class="msnap msnap-${size}" href="${esc(card.maps)}" target="_blank" rel="noopener" aria-label="${esc(label)}">
    <span class="msin" style="width:${w}px;height:${h}px">${mm.tiles.map((t) => `<img class="mtile" src="${esc(t.url)}" alt="" width="256" height="256" loading="lazy" decoding="async" referrerpolicy="strict-origin-when-cross-origin" style="left:${t.left}px;top:${t.top}px">`).join('')}
    ${mm.anchor ? `<span class="manc" style="left:${mm.anchor.x}px;top:${mm.anchor.y}px"></span><span class="manl" style="left:${mm.anchor.x}px;top:${mm.anchor.y}px">${esc(mm.anchor.name)}</span>` : ''}
    <span class="mpin" style="left:${mm.pin.x}px;top:${mm.pin.y}px"></span></span>
    <small class="mattr">© OpenStreetMap contributors</small>
  </a>`;
}

/**
 * Kamal round 11: one direction drawn as a route line. Times large at each end (with +1),
 * the airports under them, the journey above the line, a dot per stop with its airport and
 * wait; flying parts solid, waiting parts dotted, sized by time. Plain text for screen readers.
 */
function flightLineHtml(d, compact = false) {
  const stops = d.track.filter((p) => p.kind === 'wait');
  const sr = `${d.label ? `${d.label}: ` : ''}departs ${d.dep} from ${d.from}${d.fromCity ? ` (${d.fromCity})` : ''}, arrives ${d.arr}${d.arrPlus ? ' the next day' : ''} in ${d.to}${d.toCity ? ` (${d.toCity})` : ''}, ${d.journey}, ${d.stops}`;
  const track = d.track.map((p) => (p.kind === 'fly'
    ? `<span class="fvfly" style="flex-grow:${Math.max(p.pct, 6).toFixed(1)}"></span>`
    : `<span class="fvwait" style="flex-grow:${Math.max(p.pct, 3).toFixed(1)}"><span class="fvdot"></span>${compact ? '' : `<span class="fvstop"><span class="strong">${esc(p.code)}</span>${p.wait ? ` ${esc(p.wait)}` : ''}</span>`}</span>`)).join('');
  return `<span class="fvl${compact ? ' fvc' : ''}" role="img" aria-label="${esc(sr)}">
    ${d.label ? `<span class="fvlab ash">${esc(d.label)}</span>` : ''}
    <span class="fvend"><span class="fvt num">${esc(d.dep)}</span><span class="fvap">${esc(d.from)}</span>${d.fromCity ? `<span class="fvcity" title="${esc(d.fromCity)}">${esc(d.fromCity)}</span>` : ''}<span class="fvdate">${esc(d.day)}</span></span>
    <span class="fvmid"><span class="fvdur num">${esc(d.journey)}${stops.length ? '' : ' · nonstop'}</span><span class="fvtrack">${track}<span class="fvplane" aria-hidden="true">✈</span></span></span>
    <span class="fvend fvarr"><span class="fvt num">${esc(d.arr)}${plusMark(d.arrPlus)}</span><span class="fvap">${esc(d.to)}</span>${d.toCity ? `<span class="fvcity" title="${esc(d.toCity)}">${esc(d.toCity)}</span>` : ''}<span class="fvdate">${esc(d.arrDate)}</span></span>
  </span>`;
}

/** Kamal round 10: a small "+1" above a time on the next day (read as "next day"). */
const plusMark = (n) => (n > 0 ? `<sup class="tplus"><span aria-hidden="true">+${n}</span><span class="sr">${n === 1 ? ', next day' : `, ${n} days later`}</span></sup>` : '');

const recBadge = (labels) => (labels && labels.length ? `<span class="rec">${esc(labels.join(' · '))}</span>` : '');

/** Audit 1: plan names stay on the Suggested chips; a card or row in them says so once, in ash. */
const inPlansHtml = (labels) => (inPlansText(labels) ? `<small class="minp">${esc(inPlansText(labels))}</small>` : '');
/** Labels of the suggestions using offer `id` for part 'f' or 's' (2 cities: at index i). */
function inPlansLabels(sugs, part, id, i) {
  const key = part === 'f' ? (i === undefined ? 'flightId' : 'flightIds') : (i === undefined ? 'stayId' : 'stayIds');
  return [...new Set(sugs.filter((sg) => (i === undefined ? sg[key] : sg[key][i]) === id).map((sg) => sg.label))];
}

// ---- Decision #73: the cabin choice above "Choose your flight" (1 city) ----------------------

/** Cabins loaded on tap, for the run on screen (a new run starts empty). */
function cabinStore() {
  if (S.cabins.runId !== S.runId) S.cabins = { runId: S.runId, map: {} };
  return S.cabins.map;
}

/** May the page ask the server for a cabin it doesn't have (one Ignav call, on tap only)? */
const canLoadCabin = () => Boolean(BACKEND && BACKEND.searchCabin && S.runId && !S.sample);

/**
 * What the page knows of one cabin: undefined (not loaded) | { status: 'loading' | 'error' }
 * | { status: 'ready', flights, closest }. The search's cabin and the upgrade search's (#65)
 * come with the result; any other comes from POST /api/cabin.
 */
function cabinEntry(st, cabin) {
  const r = S.result;
  const base = baseCabin(S.brief);
  if (cabin === base) return { status: 'ready', flights: st.m.flights.filter((f) => !f.cabin || f.cabin === base), closest: false };
  if (r.upgrade && r.upgrade.cabin === cabin && (r.upgrade_flights || []).length) {
    const own = cabinFlightList(r.upgrade_flights, S.brief);
    const fromPlans = r.plans.map((p) => p.flight).filter((f) => f.cabin === cabin);
    const flights = [...fromPlans, ...own.flights].filter((f, i, a) => a.findIndex((x) => x.id === f.id) === i).slice(0, Math.max(MIX_FLIGHTS, fromPlans.length));
    return { status: 'ready', flights, closest: own.closest && !fromPlans.length };
  }
  return cabinStore()[cabin];
}

/** The flight cards for the cabin shown. */
function cabinList(st) {
  const e = cabinEntry(st, st.cabin);
  return e && e.status === 'ready' && e.flights.length ? e.flights : st.m.flights;
}

/** Show the control: a cabin can be loaded, or more than one is already known (CABIN-2: on any leg of a 2-city trip). */
function showCabins(st) {
  const known = (entry) => cabinOptions(S.brief).filter((c) => { const e = entry(c); return e && e.status === 'ready' && e.flights.length; }).length > 1;
  if (S.result.multi) return canLoadCabin() || st.m.legs.some((l, i) => known((c) => legCabinEntry(st, i, c)));
  return canLoadCabin() || known((c) => cabinEntry(st, c));
}

// ---- CABIN-2 (Kamal: "can we get premium economy or business flight fares?"): a cabin per leg (2 cities) ----
// Each flight step of a 2-city trip has the same control as 1 city: Economy (or the cabin asked for) from the
// search; Premium economy and Business priced on tap, one Ignav call for that leg (cached 3 h), never on
// their own. Loaded flights join the leg (legAll), so the plan, the totals, the bar and the board use them.

const legStoreKey = (l, cabin) => `${l.key}|${cabin}`;
/** The cabin leg i shows (the search's when none was chosen). */
const legCabin = (st, i) => (st.cabins && st.cabins[i]) || baseCabin(S.brief);

/** What the page knows of one cabin on leg i, as cabinEntry: the search's own, or one loaded on tap. */
function legCabinEntry(st, i, cabin) {
  const l = st.m.legs[i];
  const base = baseCabin(S.brief);
  if (cabin === base) return { status: 'ready', flights: legBase(l).filter((f) => !f.cabin || f.cabin === base), closest: false };
  return cabinStore()[legStoreKey(l, cabin)];
}

/** The flights leg i lists: its cabin's (loaded) or the search's. */
function legShown(st, i) {
  const l = st.m.legs[i];
  const c = legCabin(st, i);
  if (c === baseCabin(S.brief)) return legBase(l);
  const e = legCabinEntry(st, i, c);
  return e && e.status === 'ready' && e.flights.length ? e.flights : legBase(l);
}

/** Leg i's cabin control (as cabinsHtml), and its one line: none in this cabin, closest only, or a failure. */
function legCabinsHtml(st, i) {
  if (!showCabins(st)) return '';
  const cur = legCabin(st, i);
  const btns = cabinOptions(S.brief).map((c) => {
    const e = legCabinEntry(st, i, c);
    const lab = cabinButton(c, e, { party: partyCount(S.brief) });
    const on = c === cur;
    const none = e && e.status === 'ready' && !e.flights.length;
    const off = !on && !none && !(e && e.status === 'ready') && !canLoadCabin();
    return `<button type="button" class="cab" role="radio" data-cabin="${esc(c)}" data-cableg="${i}"${!on && !(e && e.status === 'ready') ? ' data-paid="a fare check for this cabin on this flight"' : ''} aria-checked="${on}" tabindex="${on ? 0 : -1}"${e && e.status === 'loading' ? ' aria-busy="true"' : ''}${none || off ? ' aria-disabled="true"' : ''} aria-label="${esc(lab.text)}"><span class="cabn">${esc(lab.name)}</span><span class="cabp num">${esc(lab.sub)}</span></button>`;
  }).join('');
  const msg = st.lmsg && st.lmsg[i];
  const shown = legCabinEntry(st, i, cur);
  let line = '';
  if (msg && msg.kind === 'error') line = `${esc(cabinErrorText(msg.cabin).replace(/ Try again$/, ''))} <button class="ul" type="button" data-cabretry="${esc(msg.cabin)}" data-cableg="${i}" data-paid="a fare check for this cabin on this flight">Try again</button>`;
  else if (msg && msg.kind === 'cap') line = esc(msg.text);
  else if (msg && msg.kind === 'none') line = esc(noCabinText(msg.cabin, (legCabinEntry(st, i, msg.cabin) || {}).looked));
  else if (shown && shown.closest) line = esc(`No ${CABIN_TEXT[cur].toLowerCase()} fare meets every check; these come closest.`);
  return `<div class="seg cabseg" role="radiogroup" aria-label="Cabin for this flight">${btns}</div><p class="small ash cabmsg" aria-live="polite">${line}</p>`;
}

/** CABIN-2: honest when a leg has none: "No business class on this flight route"; the leg keeps its cabin. */
export const noCabinText = (cabin, looked = 0) => (looked > 0
  // Fares came back, but none fits the trip's checks (the checks stay; the flight keeps its cabin).
  ? `${looked} ${(CABIN_TEXT[cabin] || cabin).toLowerCase()} fare${looked === 1 ? '' : 's'} on this flight route, none fits your trip's checks.`
  : `No ${(CABIN_TEXT[cabin] || cabin).toLowerCase()}${cabin === 'premium_economy' ? '' : ' class'} on this flight route.`);

/** Show a cabin on leg i: at once when known, else one call for that leg; the leg then picks that cabin's Recommended. */
async function chooseLegCabin(st, i, cabin) {
  const e = legCabinEntry(st, i, cabin);
  if (cabinBusy(e)) return { status: 'loading' };
  const l = st.m.legs[i];
  const sel = `[data-cabin="${CSS.escape(cabin)}"][data-cableg="${i}"]`;
  st.note = null;
  const show = (entry) => {
    st.cabins[i] = cabin;
    st.lmsg[i] = null;
    st.f[i] = cabin === baseCabin(S.brief) ? st.m.pick.flightIds[i] : recommendedId(entry.flights);
  };
  if (e && e.status === 'ready') {
    if (!e.flights.length) { st.lmsg[i] = { kind: 'none', cabin }; redrawMix(sel); return { status: 'none' }; }
    st.lpend[i] = null;
    show(e);
    redrawMix(sel);
    const f = legAll(l).find((x) => x.id === st.f[i]);
    announce(`${CABIN_TEXT[cabin]} selected for the flight ${legWords(l)}.${f ? ` Flight ${fmtMoney(f.total)}.` : ''}`);
    return { status: 'ready' };
  }
  if (!canLoadCabin()) return { status: 'off' };
  const runId = S.runId;
  st.lpend[i] = cabin;
  st.lmsg[i] = null;
  const res = await loadCabin(runId, cabin, l, sel);
  // The page moved to another trip: the prices stay for later. Off the flight step (the plan, by chat) the
  // choice still applies; only the redraw needs the step on screen (redrawMix does nothing without it).
  if (S.cabins.runId !== runId || S.mix !== st) return { status: res.ok ? 'ready' : 'error' };
  const focusIn = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cabseg, .cabmsg');
  const focus = focusIn ? sel : null;
  if (st.lpend[i] !== cabin) { redrawMix(focus); return { status: res.ok ? 'ready' : 'error' }; } // another cabin was chosen meanwhile
  st.lpend[i] = null;
  if (!res.ok && cabinCapText(res)) { st.lmsg[i] = { kind: 'cap', cabin, text: cabinCapText(res) }; redrawMix(focus); announce(cabinCapText(res)); return { status: 'error' }; }
  if (!res.ok) { st.lmsg[i] = { kind: 'error', cabin }; redrawMix(focus); announce(cabinErrorText(cabin)); return { status: 'error' }; }
  if (!res.flights.length) { st.lmsg[i] = { kind: 'none', cabin }; redrawMix(focus); announce(noCabinText(cabin, res.looked)); return { status: 'none' }; }
  show(res);
  redrawMix(focus);
  announce(`${CABIN_TEXT[cabin]} prices loaded for the flight ${legWords(l)}. ${cabinButton(cabin, cabinStore()[legStoreKey(l, cabin)], { party: partyCount(S.brief) }).sub}.`);
  return { status: 'ready' };
}

/** "to Lisbon" / "home", for the words the page says about one leg. */
const legWords = (l) => (l.key === 'home' ? 'home' : `to ${cityName(l.to)}`);

/**
 * The one call for a cabin the page doesn't have: 1 city (leg null) or one leg of 2. Its entry is 'loading'
 * while it runs (the control says so), then 'ready' or 'error'. The only caller of BACKEND.searchCabin.
 */
async function loadCabin(runId, cabin, leg, focusSel, o = {}) {
  const map = cabinStore();
  const k = leg ? legStoreKey(leg, cabin) : cabin;
  const was = map[k];
  // UX-4 (Kamal, live: "I asked AI to check premium economy fare for me and it didn't check"): the call never waits on a
  // drawing (a redraw that throws used to leave the entry 'loading' for good, with no call made and no word in the chat).
  if (!o.cachedOnly) { map[k] = { status: 'loading', at: Date.now() }; try { redrawMix(focusSel); } catch (e) { console.warn(`[cabin] redraw: ${e && e.message}`); } }
  // The traveler's own yes in the chat is never held back by the chat's free-press gate (ACT_GATE).
  const call = CABIN_YES.n > 0 && OP_RAW.searchCabin ? OP_RAW.searchCabin : BACKEND.searchCabin;
  let res;
  // cachedOnly (a cabin version reopened): the server's 3 h copy or nothing, never a call.
  try { res = await call.call(BACKEND, runId, cabin, leg ? leg.key : undefined, o.cachedOnly ? { cachedOnly: true } : undefined); } catch { res = { ok: false }; }
  if (!res || typeof res !== 'object') res = { ok: false };
  if (S.cabins.runId === runId) {
    if (res.ok) map[k] = { status: 'ready', flights: res.flights || [], closest: res.closest, checked_at: res.checked_at || null, looked: res.looked ?? null };
    else if (!o.cachedOnly) map[k] = { status: 'error' };
    // DEMO-2: a kept copy that is gone leaves no entry (an undefined one broke every reader of the cabins).
    else if (was === undefined) delete map[k];
  }
  return res;
}
/** B2 (#127): a cabin check refused by the person's own daily cap shows the server's calm line, with no Try again. */
const cabinCapText = (res) => (res && /^(guest|user)_cap$/.test(res.reason || '') && res.message ? localResets(String(res.message).slice(0, 300)) : ''); // roadmap #6: the reset in the traveler's clock
/** UX-4: a cabin still 'loading' after a minute is a call that never came back: it may be asked again. */
const cabinBusy = (e) => Boolean(e && e.status === 'loading' && Date.now() - (e.at || 0) < 60000);
/** UX-4: while > 0, the cabin calls are the traveler's confirmed yes (the chat's cabin action). */
const CABIN_YES = { n: 0 };

/** CABIN-2: the flights of one cabin on leg i (2 cities) or the trip's (1 city, i < 0), when known. */
function cabinFlightsFor(st, i, cabin) {
  const e = i >= 0 ? legCabinEntry(st, i, cabin) : cabinEntry(st, cabin);
  if (cabin === baseCabin(S.brief)) return i >= 0 ? legBase(st.m.legs[i]) : [...st.m.flights, ...(S.result.flights || [])].filter((f) => !f.cabin || f.cabin === cabin);
  return e && e.status === 'ready' ? e.flights || [] : null;
}

/**
 * CABIN-2 (Kamal: "AI chat said cannot compare economy and premium economy"): the same flight (its flight
 * numbers) in every cabin the page has priced, cheapest known first in cabin order. → [{ cabin, flight }].
 */
function cabinTwins(st, i, f) {
  const key = versionFlightKey(f);
  if (!key) return [];
  const out = [];
  for (const c of cabinOptions(S.brief)) {
    const list = cabinFlightsFor(st, i, c);
    const t = list && list.find((x) => versionFlightKey(x) === key && Number.isFinite(x.total));
    if (t) out.push({ cabin: c, flight: t });
  }
  return out;
}

/** A flight card's other prices once another cabin is priced: "Economy $982 · Premium economy $1,640". */
function cabinPricesHtml(id, name) {
  if (!S.result || !S.mix || S.mix.for !== S.result) return '';
  const st = S.mix;
  const m = /^mixf(\d+)$/.exec(String(name));
  const i = S.result.multi ? (m ? Number(m[1]) : -2) : name === 'mixf' ? -1 : -2;
  if (i === -2) return '';
  const all = i >= 0 ? legAll(st.m.legs[i]) : [...cabinAll(st), ...st.m.flights];
  const f = all.find((x) => x.id === id);
  const twins = f ? cabinTwins(st, i, f) : [];
  if (twins.length < 2) return '';
  return `<small class="mcabs num">${esc(twins.map((t) => `${CABIN_TEXT[t.cabin]} ${fmtMoney(t.flight.total)}`).join(' · '))}</small>`;
}

/**
 * CABIN-2, by chat: one cabin on the legs named (indexes; none = every leg), as the page's own control would.
 * Known cabins switch at once; the others are one call each (the chat said the count before its yes).
 * → what happened, per leg, for the chat's line.
 */
export async function setLegCabins(cabin, legs) {
  if (!S.result || !S.mix || !S.result.multi) return [];
  const st = S.mix;
  const which = Array.isArray(legs) && legs.length ? legs.filter((i) => Number.isInteger(i) && i >= 0 && i < st.m.legs.length) : st.m.legs.map((_, i) => i);
  const out = await Promise.all(which.map((i) => chooseLegCabin(st, i, cabin)));
  return which.map((i, k) => ({ leg: st.m.legs[i].key, status: out[k].status }));
}

/**
 * CABIN-2, the chat's cabin action ({ type: 'cabin', cabin, legs }): after their typed yes (or at once when every
 * flight named is already priced), the cabin shown as a tap shows it; `after` redraws the plan or the step.
 * → { note }: one line per flight, what it shows now (or that it has none in that cabin and stays as it was).
 */
async function cabinFromChat(a, after) {
  if (!S.result || !a || !CABIN_TEXT[a.cabin]) return { note: '' };
  // UX-4 (Kamal, live: the yes reached the page and no fare was checked, with no word in the chat): the traveler's yes
  // lets the calls through the chat's gate, a failure anywhere is said plainly (never "checked"), and nothing waits forever.
  ACT_GATE.until = 0;
  CABIN_YES.n += 1;
  try {
    return await cabinFromChatRun(a, after);
  } catch (e) {
    console.warn(`[cabin] chat action: ${e && e.message}`);
    return { note: `The ${CABIN_TEXT[a.cabin].toLowerCase()} check didn't run, so nothing was checked. Ask me to try again.` };
  } finally {
    CABIN_YES.n = Math.max(0, CABIN_YES.n - 1);
  }
}
/** UX-4: why a cabin can't be priced here, in plain words (a sample trip, or no trip saved to price it on). */
const cabinOffText = (cabin) => (S.sample ? `These are sample prices, so ${(CABIN_TEXT[cabin] || cabin).toLowerCase()} can't be priced here.` : `The ${(CABIN_TEXT[cabin] || cabin).toLowerCase()} check couldn't start on this trip, so nothing was checked.`);
/** UX-4: a redraw after the prices landed never takes the result line away from the chat. */
const cabinSafe = (fn) => { try { fn(); } catch (e) { console.warn(`[cabin] redraw: ${e && e.message}`); } };
/** UX-4: " for 2" after a party's price (as the cards say it). */
const cabinForN = () => { const n = partyCount(S.brief); return n > 1 ? ` for ${n}` : ''; };

async function cabinFromChatRun(a, after) {
  const st = mixState();
  const cabin = a.cabin;
  const name = CABIN_TEXT[cabin];
  // UX-4: the yes is confirmed with its result: "Seattle → Porto: Premium economy $2,161 for 2."
  const price = (f) => (f && Number.isFinite(f.total) ? ` ${fmtMoney(f.total)}${cabinForN()}` : '');
  if (!canLoadCabin() && cabin !== baseCabin(S.brief)) {
    const known = S.result.multi ? st.m.legs.some((_, i) => cabinFlightsFor(st, i, cabin)) : Boolean(cabinFlightsFor(st, -1, cabin));
    if (!known) return { note: cabinOffText(cabin) };
  }
  let lines = [];
  // Kamal: "AI chat said cannot compare economy and premium economy". compare: the flights stay as they are, each
  // card and this line show both cabins' prices; version: that cabin beside the trip on the board (same hotels).
  if (a.mode === 'compare' || a.mode === 'version') {
    lines = await cabinCompare(st, cabin, a.legs);
    if (a.mode === 'version') { const v = vsAddCabin(cabin); if (v && v.full) lines.push(VERSION_COPY.full || 'There is no room for another version; drop one first.'); }
    else cabinSafe(() => redrawMix(null));
    if (after && a.mode !== 'version') cabinSafe(after);
    return { note: lines.join(' ') };
  }
  if (!S.result.multi) {
    await chooseCabin(st, cabin);
    const e = cabinEntry(st, cabin);
    // Off the flight step the choice still applies (chooseCabin draws only on it).
    if (st.cabin !== cabin && e && e.status === 'ready' && e.flights.length) { st.cabin = cabin; st.f = cabin === baseCabin(S.brief) ? st.m.pick.flightId : recommendedId(e.flights); }
    if (st.cabin === cabin) lines = [`${name}:${price(cabinAll(st).find((x) => x.id === st.f))} on your flight.`];
    else lines = [e && e.status === 'ready' ? `No ${name.toLowerCase()} fares came back for these dates; your flight stays as it was.` : cabinErrorText(cabin).replace(/ Try again$/, ' Ask me to try again.')];
  } else {
    const idx = Array.isArray(a.legs) ? a.legs.map((k) => st.m.legs.findIndex((l) => l.key === k)).filter((i) => i >= 0) : [];
    const done = await setLegCabins(cabin, idx);
    lines = done.map((d) => {
      const i = st.m.legs.findIndex((l) => l.key === d.leg);
      const l = st.m.legs[i];
      const route = `${cityName(l.from)} → ${cityName(l.to)}`;
      if (d.status === 'ready') return `${route}: ${name}${price(legAll(l).find((x) => x.id === st.f[i]))}.`;
      if (d.status === 'off') return `${route}: ${cabinOffText(cabin)}`;
      if (d.status === 'none') return `${route}: ${noCabinText(cabin, (legCabinEntry(st, i, cabin) || {}).looked)} It stays ${CABIN_TEXT[legCabin(st, i)] || 'as it was'}.`;
      return `${route}: ${cabinErrorText(cabin).replace(/ Try again$/, ' Ask me to try again.')}`;
    });
  }
  if (after) cabinSafe(after);
  return { note: lines.join(' ') };
}

/**
 * CABIN-2: price one cabin on the flights named without switching them (one call each not priced yet), then
 * one line per flight with its prices in both cabins: "Seattle → Lisbon: Economy $982 · Premium economy $1,640 (+$658)".
 */
async function cabinCompare(st, cabin, legKeys) {
  const name = CABIN_TEXT[cabin];
  const runId = S.runId;
  const multi = Boolean(S.result.multi);
  const idx = multi ? (Array.isArray(legKeys) && legKeys.length ? legKeys.map((k) => st.m.legs.findIndex((l) => l.key === k)).filter((i) => i >= 0) : st.m.legs.map((_, i) => i)) : [-1];
  await Promise.all(idx.map(async (i) => {
    if (cabin === baseCabin(S.brief) || cabinFlightsFor(st, i, cabin) || !canLoadCabin()) return;
    const e = i >= 0 ? legCabinEntry(st, i, cabin) : cabinEntry(st, cabin);
    if (cabinBusy(e)) return;
    await loadCabin(runId, cabin, i >= 0 ? st.m.legs[i] : null, null);
  }));
  if (S.runId !== runId || S.mix !== st) return [];
  return idx.map((i) => {
    const l = i >= 0 ? st.m.legs[i] : null;
    const route = l ? `${cityName(l.from)} → ${cityName(l.to)}: ` : '';
    const f = l ? legAll(l).find((x) => x.id === st.f[i]) : cabinAll(st).find((x) => x.id === st.f);
    const list = cabinFlightsFor(st, i, cabin);
    if (!list) return `${route}${cabinErrorText(cabin).replace(/ Try again$/, ' Ask me to try again.')}`;
    const looked = ((i >= 0 ? legCabinEntry(st, i, cabin) : cabinEntry(st, cabin)) || {}).looked;
    if (!list.length) return `${route}${noCabinText(cabin, looked)}`;
    const twins = f ? cabinTwins(st, i, f) : [];
    // Every cabin priced for this flight, in cabin order; the asked one with its difference from the search's own
    // cabin (live: after Business was picked, "compare economy and premium economy" must still show Economy).
    const base = twins.find((t) => t.cabin === baseCabin(S.brief)) || twins.find((t) => t.flight.id === (f && f.id));
    const other = twins.find((t) => t.cabin === cabin);
    if (base && other && base.cabin !== other.cabin) {
      const d = other.flight.total - base.flight.total;
      return `${route}${twins.map((t) => `${CABIN_TEXT[t.cabin]} ${fmtMoney(t.flight.total)}${t === other ? ` (${d >= 0 ? '+' : '−'}${fmtMoney(Math.abs(d))})` : ''}`).join(' · ')}${cabinForN()}.`;
    }
    // Not the same flight in that cabin: its cheapest there.
    const low = list.filter((x) => Number.isFinite(x.total)).sort((x, y) => x.total - y.total)[0];
    return low ? `${route}${name} from ${fmtMoney(low.total)}${cabinForN()} (not on this flight).` : `${route}${noCabinText(cabin, looked)}`;
  });
}

/**
 * Kamal round 11: "seat selection … very necessary, ask user if they want it or not." Asked on every
 * trip, at the top of the flight step (no extra screen); the answer is the seats pref and its chip.
 * We never show a guessed seat price: the flight source gives no seat fees (see seatStepNote).
 */
function seatsAskHtml() {
  const v = S.brief && S.brief.prefs && S.brief.prefs.seats ? S.brief.prefs.seats.value : null;
  const b = (val, label) => `<button class="mchip mseatb" type="button" data-seats="${val}" aria-pressed="${v === val}">${esc(label)}</button>`;
  return `<div class="mseats" role="group" aria-labelledby="mseatsH"><span class="small" id="mseatsH">${v ? 'Seats' : 'Do you want to choose your seats?'}</span>${b('any', 'Any seat is fine')}${b('choose', 'Choose seats')}</div>`;
}

function cabinsHtml(st) {
  if (!showCabins(st)) return '';
  const opts = cabinOptions(S.brief);
  const btns = opts.map((c) => {
    const e = cabinEntry(st, c);
    const lab = cabinButton(c, e, { party: partyCount(S.brief) });
    const on = c === st.cabin;
    const none = e && e.status === 'ready' && !e.flights.length;
    const off = !on && !none && !(e && e.status === 'ready') && !canLoadCabin();
    return `<button type="button" class="cab" role="radio" data-cabin="${esc(c)}"${!on && !(e && e.status === 'ready') ? ' data-paid="a fare check for this cabin"' : ''} aria-checked="${on}" tabindex="${on ? 0 : -1}"${e && e.status === 'loading' ? ' aria-busy="true"' : ''}${none || off ? ' aria-disabled="true"' : ''} aria-label="${esc(lab.text)}"><span class="cabn">${esc(lab.name)}</span><small class="cabp num">${esc(lab.sub)}</small></button>`;
  }).join('');
  const shown = cabinEntry(st, st.cabin);
  let msg = '';
  if (st.msg && st.msg.kind === 'error') msg = `${esc(cabinErrorText(st.msg.cabin).replace(/ Try again$/, ''))} <button class="ul" type="button" data-cabretry="${esc(st.msg.cabin)}" data-paid="a fare check for this cabin">Try again</button>`;
  else if (st.msg && st.msg.kind === 'cap') msg = esc(st.msg.text);
  else if (st.msg && st.msg.kind === 'none') msg = esc(`No ${CABIN_TEXT[st.msg.cabin].toLowerCase()} fares came back for these dates.`);
  else if (shown && shown.closest) msg = esc(`No ${CABIN_TEXT[st.cabin].toLowerCase()} fare meets every check; these come closest.`);
  return `<div class="seg cabseg" role="radiogroup" aria-label="Cabin">${btns}</div><p class="small ash cabmsg" aria-live="polite">${msg}</p>`;
}

/** A cabin switch selects that cabin's Recommended flight (round 9), else its first. */
function recommendedId(flights) {
  const p = flightPicks(flights, S.brief).picks.find((x) => x.labels.includes('Recommended'));
  return p ? p.offer.id : flights[0].id;
}

/** Show a cabin: switch at once when it is known, else load it (one call) and switch when it arrives. */
async function chooseCabin(st, cabin) {
  const e = cabinEntry(st, cabin);
  if (cabinBusy(e)) return;
  st.note = null; // roadmap #18: a tap on a cabin answers "tap Business to see its price"
  if (e && e.status === 'ready') {
    if (!e.flights.length) { st.msg = { kind: 'none', cabin }; redrawMix(`[data-cabin="${CSS.escape(cabin)}"]`); return; }
    st.cabin = cabin;
    st.pending = null;
    st.msg = null;
    st.f = cabin === baseCabin(S.brief) ? st.m.pick.flightId : recommendedId(e.flights);
    redrawMix(`[data-cabin="${CSS.escape(cabin)}"]`);
    const f = cabinList(st).find((x) => x.id === st.f);
    announce(`${CABIN_TEXT[cabin]} selected.${f ? ` Flight ${fmtMoney(f.total)}.` : ''}`);
    return;
  }
  if (!canLoadCabin()) return;
  const runId = S.runId;
  st.pending = cabin;
  st.msg = null;
  const res = await loadCabin(runId, cabin, null, `[data-cabin="${CSS.escape(cabin)}"]`);
  if (S.cabins.runId !== runId) return; // another trip is on screen now
  const map = cabinStore();
  if (S.mix !== st || !document.getElementById('mixWrap')) return; // the page moved on; the prices stay for later
  const focusIn = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cabseg, .cabmsg');
  const sel = focusIn ? `[data-cabin="${CSS.escape(cabin)}"]` : null;
  if (st.pending !== cabin) { redrawMix(sel); return; } // the traveler chose another cabin meanwhile
  st.pending = null;
  const appear = () => fadeIn(document.querySelector('#mixWrap .mflights')); // roadmap #13: the shapes give way calmly
  if (!res.ok && cabinCapText(res)) { st.msg = { kind: 'cap', cabin, text: cabinCapText(res) }; redrawMix(sel); appear(); announce(cabinCapText(res)); return; }
  if (!res.ok) { st.msg = { kind: 'error', cabin }; redrawMix(sel); appear(); announce(cabinErrorText(cabin)); return; }
  if (!res.flights.length) { st.msg = { kind: 'none', cabin }; redrawMix(sel); appear(); return; }
  st.cabin = cabin;
  st.f = recommendedId(res.flights);
  redrawMix(sel);
  appear();
  announce(`${CABIN_TEXT[cabin]} prices loaded. ${cabinButton(cabin, map[cabin], { party: partyCount(S.brief) }).sub}.`);
}

function wireCabins(box, st) {
  // CABIN-2: one radiogroup per flight on a 2-city trip (data-cableg = the leg), one on a 1-city trip.
  const pick = (el, c) => (el.dataset.cableg !== undefined ? chooseLegCabin(st, Number(el.dataset.cableg), c) : chooseCabin(st, c));
  [...box.querySelectorAll('.cabseg')].forEach((group) => {
    const btns = [...group.querySelectorAll('.cab')];
    btns.forEach((b, i) => {
      b.addEventListener('click', () => pick(b, b.dataset.cabin));
      // A radiogroup: arrows move between cabins; Space or Enter shows one (a load is never started by an arrow).
      b.addEventListener('keydown', (ev) => {
        const k = ev.key;
        const to = k === 'ArrowRight' || k === 'ArrowDown' ? (i + 1) % btns.length : k === 'ArrowLeft' || k === 'ArrowUp' ? (i - 1 + btns.length) % btns.length : k === 'Home' ? 0 : k === 'End' ? btns.length - 1 : -1;
        if (to < 0) return;
        ev.preventDefault();
        btns.forEach((x, j) => x.setAttribute('tabindex', j === to ? '0' : '-1'));
        btns[to].focus();
      });
    });
  });
  box.querySelectorAll('[data-cabretry]').forEach((b) => b.addEventListener('click', () => {
    const c = b.dataset.cabretry;
    const l = b.dataset.cableg !== undefined && st.m.legs ? st.m.legs[Number(b.dataset.cableg)] : null;
    delete cabinStore()[l ? legStoreKey(l, c) : c];
    pick(b, c);
  }));
}


// ---- Decision #74 (Kamal round 9): three picks first, everything else one tap away ---------
// The Plans page is 3 steps (1 Flight · 2 Hotel · 3 Review); one is open at a time, the others
// fold to a summary row with Change. Each step shows up to 3 picks (labels and reasons from
// rank.js, built from offer data only) and a "See all N" compact list with sort, filter chips,
// Show 10 more and a bottom group for offers that miss a check or have no price. No new calls.

/** A pick's labels: Recommended in the existing .rec (terra) style, the others in ash. */
const pickLabels = (pick, keep = false) => (pick && pick.labels.length ? `<span class="plabs">${pick.labels.map((l) => `<span class="plab${l === 'Recommended' ? ' rec' : ''}">${esc(l)}</span>`).join('<span class="ash" aria-hidden="true">·</span>')}</span>`
  : keep ? '<span class="plabs plabs0" aria-hidden="true"></span>' : ''); // UX-1 H3: a card's rows line up with its neighbours' (the name and price row second)

/**
 * Approved backlog 5: the card's one trade-off line against the cheapest card of its group
 * (src/curation/tradeoff.js): "+$106 · 4 h 15 m less travel", the price difference in the theme ink, the
 * rest in ash. The cheapest says nothing, but its line is still there (empty), so the cards line up and
 * nothing moves when the group changes. One line: on a narrow card the last whole facts give way (the full
 * line is its title, and what a screen reader and the chat read).
 */
const tradeLineHtml = (t) => (t && t.line
  ? `<small class="mtrade" title="${esc(t.line)}">${t.pieces.map((x, i) => `<span class="${i ? 'mtrf' : 'mtrp num'}">${esc(x)}</span>`).join('')}</small>`
  : '<small class="mtrade" aria-hidden="true"></small>');

/** The trade-offs of one group of flight cards (picks), against its cheapest that passes every check. */
const flightTrades = (picks) => groupTrades(picks.map((p) => ({ offer: p.offer, total: p.offer.total, ok: !(p.offer.failures || []).length })), 'flight', { brief: S.brief, baseId: labelled(picks, 'Cheapest') });
/** The id of the pick the page labels so ("Cheapest", "Best value"): the silent card on a tie. */
const labelled = (picks, label) => { const p = picks.find((x) => (x.labels || []).includes(label)); return p ? p.offer.id : undefined; };

/**
 * Approved item 6: how the arrangement draws a card (look = { size, reason }). Kamal (2026-11-22, #99): every card is
 * the standard card in the grid; a featured one is marked quietly (the AI's short reason, dropped when it disagrees
 * with the trade-off line: code wins, and a thin ring in the theme's colour), never bigger.
 */
const lookClass = (look) => (look && look.size === 'featured' ? ' mfeat' : '');
const lookWhyHtml = (look, trade) => (look && look.reason && (!trade || aiFits(look.reason, trade, { numbers: false })) ? `<small class="mwhy">${esc(look.reason)} <span class="ash">· AI</span></small>` : '');

/** Roadmap Now #1: a codeshare twin's other airlines, quiet after the airline name. */
const alsoSoldHtml = (card) => (card && card.also ? `<span class="ash also"> · ${esc(card.also)}</span>` : '');

/** NOAIR-2: where this trip's flights land when it isn't the place asked (a fallback, NOAIR-1's airport, a resort gateway), or null. */
function arrivalNow(b = S.brief) {
  try { return b && DATA && DATA.places ? arrivalOf(b, DATA.places, DATA.airports) : null; } catch { return null; }
}
/** NOAIR-2 (Kamal: "the traveler may not check the airport"): the card's arrival, said plainly ("Lands in Nice (NCE) · 1h 30m from Toulon"). */
function arrivalTagHtml(card) {
  const a = S.result && S.result.multi ? null : arrivalNow();
  if (!a || !card || !card.dirs || !card.dirs[0] || card.dirs[0].to !== a.airport) return '';
  return `<span class="marr"><span class="marr-i" aria-hidden="true">✈</span>Lands in ${esc(a.tag)}</span>`;
}

/** PRICE-TRUST-2: the caution line under a flight price or a total (one wording, labels.js); '' when the fare is confirmed. */
const unconfHtml = (text, tag = 'small', sep = '') => (text ? `<${tag} class="punconf">${sep ? `<span class="sr">${esc(sep)}</span>` : ''}<span class="punconf-i" aria-hidden="true"></span>${esc(text)}</${tag}>` : '');
/** Review 6 (P1): the bar's per-person line, with the caution under it in one column; a confirmed fare: the line as before. */
const barSubHtml = (sub, caution) => `<span class="mixsub">${sub}${caution ? unconfHtml(caution, 'small', '. ') : ''}</span>`;
/** Roadmap #7: the bar's quiet line under the total: what the picks' total covers. */
const pickCovers = (pick) => {
  try {
    if (!pick.parts) return '';
    const cab = planCabinPhrase(pick.parts);
    const t = planIncludes(pick.parts, S.brief, cab, true);
    return t ? `<small class="mixcov" title="${esc(planIncludes(pick.parts, S.brief, cab))}">${esc(t)}</small>` : '';
  } catch { return ''; }
};

function flightCardHtml(card, name, checked, rec, n, pick, cmp = '', trade = null, look = null, quiet = false) {
  return `<div class="mcard fcard${checked ? ' sel' : ''}${lookClass(look)}" data-ref="flight:${esc(card.id)}"><label class="fsel">
    <input class="mradio" type="radio" name="${esc(name)}" value="${esc(card.id)}"${checked ? ' checked' : ''}>
    ${pickLabels(pick, true)}
    <span class="mtop"><span class="mhead"><span class="strong">${esc(card.airline)}</span>${alsoSoldHtml(card)}<span class="ash"> · ${esc(card.stops)}</span>${card.cabin ? `<span class="mcab"> · ${esc(card.cabin)}</span>` : ''}</span>
    <span class="mprice"><span class="strong num">${esc(card.price)}</span><small>for ${esc(String(n))}</small></span></span>
    ${unconfHtml(unconfirmedLine(card, n, quiet))}
    ${lookWhyHtml(look, trade)}
    ${tradeLineHtml(trade)}
    ${cabinPricesHtml(card.id, name)}
    <span class="fvls">${card.dirs.map((d) => flightLineHtml(d)).join('')}</span>
    ${arrivalTagHtml(card)}
    ${card.caveats.map((c) => `<small class="mcav">${esc(c)}</small>`).join('')}
    ${card.seat ? `<small class="mseat${card.seat.kind === 'included' ? ' inc' : ''}">${esc(card.seat.text)}</small>` : ''}
    ${card.recheck ? `<small class="mrechk">${esc(card.recheck)}</small>` : ''}
    ${inPlansHtml(rec)}
  </label>${cmp ? `<p class="hlinks flinks">${cmp}</p>` : ''}${ONE ? opChooseHtml(name, card.id, `${card.airline} ${card.dirs[0] ? card.dirs[0].dep : ''}`.trim(), checked) : ''}</div>`;
}

/**
 * Roadmap #20: a hotel's small facts in one quiet line, "Check-in from 3:00 pm · Meals Room Only",
 * each label in ash and its value as the source gives it. No facts, no line.
 */
function hotelFactsHtml(facts, cls, tag = 'span') {
  if (!facts || !facts.length) return '';
  return `<${tag} class="${cls}">${facts.map((f) => `<span class="hfact"><span class="ash">${esc(f.label)}</span> <span${f.key === 'board' ? '' : ' class="num"'}>${esc(f.text)}</span></span>`).join('<span class="ash" aria-hidden="true"> · </span>')}</${tag}>`;
}

/**
 * Audit 2: a shorter hotel card. Each fact once (class and rating, where and how far, cancellation,
 * the small facts, the price); the reason names only the trade-off; a smaller map; one line of actions,
 * "Details · Compare" (Google Maps is the map itself and sits in the pop-up too).
 */
/**
 * HOTEL-2 (decision 116): the line a card leads with in its tab (the tab's own measure, in bold; "· AI" where it is a
 * judgment). A tab that leads draws the line on every card, empty when a card has none, so the rows line up.
 */
const leadLineHtml = (lead) => (lead === undefined ? '' : lead && lead.text
  ? `<span class="hline hlead"><span class="strong">${esc(lead.text)}</span>${lead.ai ? ` <span class="ash">· ${lead.ai === true ? "AI" : esc(lead.ai)}</span>` : ""}</span>`
  : '<span class="hline hlead hlead0" aria-hidden="true"></span>');

/** HOTEL-2: the facts the traveler chose for every card, in their order ("Meals Breakfast included · To Palm Beach about 6 min walk"). */
function chosenFactsInner(items) {
  return items.map((f) => `<span class="hfact${f.missing ? ' hfmiss' : ''}"><span class="ash">${esc(f.label)}</span> <span${f.key === 'board' || f.key === 'beds' ? '' : ' class="num"'}>${esc(f.text)}</span></span>`).join('<span class="ash" aria-hidden="true"> · </span>');
}

/**
 * HOTEL-2: a card's photos in one fixed frame (the card's own 16:9 / 3:2, so nothing moves as more arrive): a strip that
 * snaps one photo at a time (swipe or trackpad), each lazy, each with its own alt text. One photo: the photo alone.
 */
function photoStripHtml(card, size = 'main', max = 5) {
  const list = cardPhotos(card.photo, max);
  if (list.length < 2) return photoHtml(card, size);
  const n = list.length;
  return `<span class="hctrk" data-hctrk>${list.map((p, i) => `<img class="pimg" src="${esc(p.url)}" alt="${esc(`${card.name}, photo ${i + 1} of ${n}${p.caption ? `: ${p.caption}` : ''}`)}" loading="lazy" decoding="async" width="720" height="480"${i ? ' draggable="false"' : ''}>`).join('')}</span>`;
}

/** HOTEL-2: the strip's controls, over the photo and outside the card's label (a tap on them never chooses the hotel). */
function photoNavHtml(card, max = 5) {
  const n = cardPhotos(card.photo, max).length;
  if (n < 2) return '';
  // COUNT-1 (Kamal: "add … 5 dots at the bottom of images, so the user immediately understands there are multiple
  // images"): on a card, one dot per photo (≤ 5), always shown, the one on screen filled; a tap goes to that photo.
  const dots = max <= 5 ? `<span class="hcdots">${Array.from({ length: n }, (_, i) => `<button type="button" class="hcdot" data-hcdot="${i}" aria-label="${esc(`Photo ${i + 1} of ${n}`)}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</span>` : '';
  return `<span class="hcnav" data-hcnav="${esc(card.id)}"><button type="button" class="hcbtn hcprev" data-hcstep="-1" aria-label="${esc(`Previous photo of ${card.name}`)}" disabled><span aria-hidden="true">‹</span></button><button type="button" class="hcbtn hcnext" data-hcstep="1" aria-label="${esc(`Next photo of ${card.name}`)}"><span aria-hidden="true">›</span></button>${dots}<span class="hccount num" aria-hidden="true">1 / ${n}</span></span>`;
}

function hotelCardHtml(card, name, checked, rec, priced, pick, cmp = '', trade = null, look = null, x = {}) {
  const off = Boolean(priced.unpriced);
  // Backlog 5: an AI line on the card (the area, the story) stays only when it agrees with the trade-off line.
  const fits = (l) => Boolean(l) && (!trade || aiFits(l, trade));
  // HOTEL-2: the chosen facts replace the small facts line; the cancellation line goes into them when chosen, and the
  // walk to the anchor when the chosen distance is to that same place (each fact once).
  const chosen = Array.isArray(x.facts) ? x.facts : null;
  const has = (k) => Boolean(chosen && chosen.some((f) => f.key === k));
  const walkSaid = has('place') && x.placeAnchor && !card.spread; // a resort area the AI read ("In the Cascais area") stays
  return `<div class="mcard hcard${checked ? ' sel' : ''}${off ? ' off' : ''}${lookClass(look)}" data-ref="hotel:${esc(card.id)}"${card.hid ? ` data-hid="${esc(card.hid)}"` : ''}>
    <label class="hsel">
      <span class="mrw"><input class="mradio" type="radio" name="${esc(name)}" value="${esc(card.id)}"${checked ? ' checked' : ''}${off ? ' disabled' : ''}></span>
      <span class="hph" data-hph>${photoStripHtml(card)}</span>
      ${pickLabels(pick, true)}
      <span class="mtop"><span class="mhead"><span class="strong hname">${esc(card.name)}</span></span>
      ${off ? `<span class="mprice"><small class="hoff">${esc(UNPRICED_TEXT[priced.unpriced])}</small></span>`
        : `<span class="mprice"><span class="strong num">${esc(priced.price)}</span><small>${esc(`${priced.nights} night${priced.nights === 1 ? '' : 's'}, incl. taxes`)}</small>${priced.fees ? `<small>${esc(priced.fees)}</small>` : ''}</span>`}</span>
      ${leadLineHtml(x.lead)}
      ${off ? '' : lookWhyHtml(look, trade)}
      ${tradeLineHtml(off ? null : trade)}
      <span class="hline">${esc(card.stars)} · <span class="num">${esc(card.rating)}</span>${card.reviews ? ` <span class="ash">${esc(card.reviews)}</span>` : ''}</span>
      <span class="hline ash">${[card.district ? esc(card.district) : '', card.walk && !walkSaid ? `${esc(card.walk)} · ${card.spread ? 'AI, from its listing' : 'our estimate'}` : ''].filter(Boolean).join(' · ')}</span>
      ${fits(card.area_note) ? `<span class="hline hnote">${esc(card.area_note)} <span class="ash">· AI summary</span></span>` : ''}
      ${card.transfer ? `<span class="hline ash htransfer">${esc(card.transfer)} · our estimate</span>` : ''}
      ${card.bathroom || card.sleeps ? `<span class="hline hmissed">${esc([card.bathroom, card.sleeps].filter(Boolean).join(' · '))}</span>` : ''}
      ${card.missed && card.missed.length ? `<span class="hline hmissed">${esc(card.missed.join(' · '))}</span>` : ''}
      ${card.kinds && styleWant(S.brief) && x.cat !== 'style' ? `<span class="hline hkinds">${esc(card.kinds)} <span class="ash">· AI, from its listing</span></span>` : ''}
      ${card.story_on && x.cat !== 'story' && fits(card.story) ? `<span class="hline hstory"><span class="ash">Story:</span> ${esc(card.story)} <span class="ash">· AI</span></span>` : ''}
      ${has('cancel') ? '' : `<span class="hline">${esc(card.cancel)}</span>`}
      ${chosen ? `<span class="hline hfacts hcfacts" data-hcf>${chosenFactsInner(chosen)}</span>` : hotelFactsHtml(card.facts, 'hline hfacts')}
      ${inPlansHtml(rec)}
    </label>
    ${photoNavHtml(card)}
    ${mapSnapHtml(card, 'card')}
    <p class="hlinks"><button class="ul" type="button" data-photo="${esc(card.id)}" aria-haspopup="dialog" aria-label="${esc(`Details: ${card.name}`)}">Details</button>${cmp ? `<span class="ash mcmpdot" aria-hidden="true">·</span>${cmp}` : ''}${ONE ? '' : starBtnHtml(card)}</p>
    ${ONE ? starBtnHtml(card, 'corner') : ''}
    ${ONE && !off ? opChooseHtml(name, card.id, card.name, checked) : ''}
  </div>`;
}

/** The state of one "See all" list, by its radio name ('mixf', 'mixh', 'mixf1' …). */
function listState(st, name) {
  if (!st.lists) st.lists = {};
  if (!st.lists[name]) st.lists[name] = { open: false, sort: 'rec', filters: [], shown: LIST_STEP };
  return st.lists[name];
}

/** Remember every stay drawn, so a hotel chosen from a list is found again in another window. */
function seeStay(st, s) {
  if (!st.seen) st.seen = new Map();
  if (s && !st.seen.has(s.id)) st.seen.set(s.id, s);
}
function stayById(st, id) {
  if (st.seen && st.seen.has(id)) return st.seen.get(id);
  const r = S.result;
  const all = r.multi ? st.m.cities.flatMap((c) => [...c.hotels, ...c.stays]) : [...st.m.hotels, ...(r.stays || [])];
  return all.find((s) => s.id === id) || null;
}

/** Decision #74: every flight of the cabin shown (the search's, the upgrade search's, or one loaded on tap). */
function cabinAll(st) {
  const r = S.result;
  const base = baseCabin(S.brief);
  const uniq = (l) => l.filter((f, i, a) => f && a.findIndex((x) => x && x.id === f.id) === i);
  if (st.cabin === base) return uniq([...r.plans.map((p) => p.flight).filter((f) => !f.cabin || f.cabin === base), ...st.m.flights.filter((f) => !f.cabin || f.cabin === base), ...(r.flights || [])]);
  if (r.upgrade && r.upgrade.cabin === st.cabin && (r.upgrade_flights || []).length) return uniq([...r.plans.map((p) => p.flight).filter((f) => f.cabin === st.cabin), ...r.upgrade_flights]);
  const e = cabinStore()[st.cabin];
  return e && e.status === 'ready' && e.flights.length ? e.flights : st.m.flights;
}

/** The fits the Recommended score reads: the trip's walk limit and minimum rating (#57: from the reading). */
function rankOpts() {
  const ro = rankOptsFor(S.result, S.brief, S.config); // the server reads the same for the picks it keeps (src/curation/sticky.js)
  const prof = pfRankWith();
  return prof ? { ...ro, profile: prof } : ro;
}

/**
 * Same picks on a repeat search: the last search's Recommended for one part ('trip', a leg key,
 * or a city index), so it keeps its slot unless a new option is clearly better (rank.js stickyBest).
 * Only for the search's own cabin: another cabin's list has its own Recommended.
 */
function stickyPrior(kind, part, st) {
  const sk = S.result && S.result.sticky;
  if (!sk || (kind === 'flight' && st && st.cabin && st.cabin !== baseCabin(S.brief))) return undefined;
  const m = kind === 'flight' ? sk.flights : sk.hotels;
  return m ? m[part] : undefined;
}

/**
 * "United 12:35 pm (1 stop via EWR), offered in your last search, didn't come back this time…" and
 * (decision #86) "Check on United ↗": the airline's own link from a re-check, else a Google Flights
 * search; new tab. An entry saved before #86 is a plain line, without a link.
 */
function goneHtml(part) {
  const sk = S.result && S.result.sticky;
  const lines = (sk && sk.gone && sk.gone[part]) || [];
  return lines.map((g) => {
    const line = typeof g === 'string' ? g : g && g.line;
    if (typeof line !== 'string') return '';
    const l = goneLink(g);
    const a = l ? ` <a class="ext" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.text)} ↗</a>` : '';
    return `<p class="small ash mgone">${esc(goneText(line))}${a}</p>`;
  }).join('');
}

/** A flight a list row may choose: priced, and passing or a near miss (the card says what it misses). */
// Kamal round 10: every priced flight can be chosen and compared; a missed check stays as its caveat (#65).
const flightChoosable = (f) => Number.isFinite(f.total);

/**
 * Audit 3: a list row on fixed grid tracks (radio · airline · times · journey · price · compare), so
 * nothing moves when Compare is ticked. Its own pick label only (Recommended / Cheapest …); a row in
 * suggested plans says so in ash. Audit 5: each direction's journey on its own line.
 */
function flightRowHtml(f, name, checked, rec, c, i, cmp = '', pick = null, quiet = false) {
  const card = flightCard(f, c);
  const ok = flightChoosable(f);
  return `<div class="mrow frow${checked ? ' sel' : ''}${ok ? '' : ' off'}" data-i="${i}" data-ref="flight:${esc(f.id)}"><label class="frl">
    <input class="mradio" type="radio" name="${esc(name)}" value="${esc(f.id)}"${checked ? ' checked' : ''}${ok ? '' : ' disabled'}>
    <span class="mra"><span class="strong">${esc(card.airline)}</span>${alsoSoldHtml(card)}${pickLabels(pick)}${inPlansHtml(rec)}</span>
    <span class="mrd">${card.dirs.map((d) => `<span class="mrdl">${flightLineHtml(d, true)}<small>${esc(d.stops)}</small></span>`).join('')}</span>
    <span class="mrj num" aria-label="${esc(`Journey ${journeyPerDirection(f)}`)}">${card.dirs.map((d) => `<span class="mrjl">${esc(d.journey)}</span>`).join('')}</span>
    <span class="mrp num">${Number.isFinite(f.total) ? `<span class="strong">${esc(card.price)}</span>` : '<small>No fare listed</small>'}${card.cabin ? `<small class="mcab">${esc(card.cabin)}</small>` : ''}${unconfHtml(unconfirmedLine(card, 1, quiet))}</span>
    ${card.caveats.length ? `<small class="mrcav">${esc(card.caveats.join(' · '))}</small>` : ''}
  </label><span class="mrc">${cmp}</span></div>`;
}

function hotelRowHtml(s, name, checked, rec, priced, card, i, cmp = '', pick = null) {
  const off = Boolean(priced.unpriced);
  const cav = (s.failures || []).map((id) => missCaveat(id, s, S.brief, S.config));
  return `<div class="mrow hrow${checked ? ' sel' : ''}${off ? ' off' : ''}" data-i="${i}" data-ref="hotel:${esc(s.id)}">
    <label class="mrl">
      <input class="mradio" type="radio" name="${esc(name)}" value="${esc(s.id)}"${checked ? ' checked' : ''}${off ? ' disabled' : ''}>
      <span class="mrth">${photoHtml(card, 'thumb')}</span>
      <span class="mrh"><span class="strong">${esc(card.name)}</span>${pickLabels(pick)}
        <small>${esc(card.stars)} · <span class="num">${esc(card.rating)}</span>${card.reviews ? ` (${esc(card.reviews.replace(/ reviews$/, ''))})` : ''}${card.walk ? ` · ${esc(card.walk)}` : ''}${card.district ? ` · ${esc(card.district)}` : ''}</small>
        <small>${esc(card.cancel)}</small>
        ${hotelFactsHtml(card.facts, 'hfacts', 'small')}
        ${off ? `<small class="mrcav">${esc(cav.length ? [...new Set(cav)].join(' · ') : UNPRICED_TEXT[priced.unpriced])}</small>` : ''}${inPlansHtml(rec)}</span>
      <span class="mrp num">${off ? '' : `<span class="strong">${esc(priced.price)}</span><small>${esc(`${priced.nights} night${priced.nights === 1 ? '' : 's'}`)}</small>`}</span>
    </label>
    <span class="mrc">${cmp}</span>
    <button class="ul mrph" type="button" data-photo="${esc(card.id)}" aria-haspopup="dialog" aria-label="${esc(`Details: ${card.name}`)}">Details</button>
  </div>`;
}

// ---- Roadmap #17: compare two picks ----------------------------------------------------------
// A "Compare" toggle on each choosable card and row (2 per part at most); with 2 chosen, a calm
// side-by-side table under that step (src/curation/compare.js: offer data only, no calls).
// Kept with the place (roadmap #18): st.cmp = { mixf: [id, id], mixh1: [id] … }.

/** The ids being compared in one part (its radio name: 'mixf', 'mixh', 'mixf0' …). */
function cmpOf(st, name) {
  if (!st.cmp) st.cmp = {};
  return st.cmp[name] || [];
}

/**
 * The Compare tick for offer `id` in part `name`. where: 'card' | 'row' (each has its own focus key).
 * Audit 3: a 20 px checkbox; on a row its label is visually hidden ("Compare <name>"), on a card it
 * reads "Compare". A third tick while two are compared is refused (and said).
 */
function cmpBtnHtml(st, name, where, id, what) {
  const on = cmpOf(st, name).includes(id);
  const full = !on && cmpOf(st, name).length >= COMPARE_MAX;
  // After the first tick, the ticked card says what to do next (it used to say it only in the bottom bar).
  const one = on && cmpOf(st, name).length === 1;
  const words = where === 'row' ? `<span class="sr">${esc(`Compare ${what}`)}</span>` : `<span class="mcmpl">${one ? 'Compare: tick one more' : 'Compare'}</span><span class="sr">${esc(` ${what}`)}</span>`;
  return `<label class="mcmpc${where === 'row' ? ' mcmpr' : ''}"><input class="mcmpx" type="checkbox" data-cmp="${esc(`${name}|${where}|${id}`)}"${on ? ' checked' : ''}${full ? ' aria-disabled="true"' : ''}>${words}</label>`;
}

/**
 * Audit 4: the side-by-side, shown in a dialog (the photos dialog's pattern). Only rows whose difference
 * matters are marked, and the second column carries the delta ("+$187", "−49 m").
 */
function comparePanelHtml(name, model, selId) {
  const noun = model.kind === 'flight' ? 'flights' : 'hotels';
  const hid = `${name}_cmpH`;
  const cell = (col) => (col.id === selId
    ? '<span class="small ash">Your pick</span>'
    : `<button class="btn sm ghost" type="button" data-cmpuse="${esc(`${name}|${col.id}`)}" aria-label="${esc(`Choose ${col.name}`)}">Choose this one</button>`);
  const val = (r, v, i) => `${esc(v)}${i === 1 && r.delta ? ` <span class="mcmpdl num">${esc(r.delta)}</span>` : ''}`;
  return `<section class="mcmpp" id="${esc(name)}_cmp" aria-labelledby="${esc(hid)}">
    <div class="mcmphd"><h4 class="mcmph" id="${esc(hid)}" tabindex="-1">Comparing two ${noun}</h4><span class="mcmpbtns"><button class="ul mcmpclr" type="button" data-cmpclear="${esc(name)}">Clear</button><button class="ul mcmpclr" type="button" data-close>Close</button></span></div>
    <p class="mcmpd num">${esc(model.diff)}.</p>
    <table class="mcmpt" role="table">
      <caption class="sr">${esc(`Two ${noun} side by side. Rows that matter and differ are marked.`)}</caption>
      <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader"><span class="sr">Fact</span></th>${model.cols.map((col) => `<th scope="col" role="columnheader">${esc(col.name)}</th>`).join('')}</tr></thead>
      <tbody role="rowgroup">${model.rows.map((r) => `<tr role="row"${r.marked ? ' class="dif"' : ''}><th scope="row" role="rowheader">${r.marked ? '<span class="dotnote" aria-hidden="true"></span>' : ''}${esc(r.label)}${r.marked ? '<span class="sr">, differs</span>' : ''}</th>${r.values.map((v, i) => `<td role="cell"><span class="mcmpk" aria-hidden="true">${esc(model.cols[i].name)}</span>${val(r, v, i)}</td>`).join('')}</tr>`).join('')}
        <tr role="row" class="mcmpact"><th scope="row" role="rowheader"><span class="sr">Choose</span></th>${model.cols.map((col) => `<td role="cell">${cell(col)}</td>`).join('')}</tr>
      </tbody>
    </table>
    <p class="small ash mcmpkey"><span class="dotnote" aria-hidden="true"></span>Marked rows differ in a way that matters. Every figure is from the offers we found.</p>
  </section>`;
}

/** Audit 3: the tray above the bottom bar: "1 selected", then "2 selected · Compare", per part being compared. */
function compareTrayHtml(st, names) {
  const rows = names.filter((nm) => CMP_MODELS.has(nm) || cmpOf(st, nm).length).map((nm) => {
    const k = cmpOf(st, nm).length;
    const noun = nm.startsWith('mixf') ? 'flights' : 'hotels';
    const ready = CMP_MODELS.has(nm);
    return `<p class="mcmptray" data-tray="${esc(nm)}"><span class="num">${k} selected</span><span class="ash" aria-hidden="true">·</span>${ready
      ? `<button class="ul mcmpgo" type="button" data-cmpopen="${esc(nm)}" aria-haspopup="dialog" aria-label="${esc(`Compare the two ${noun}`)}">Compare</button>`
      : `<span class="ash">Tick one more to compare</span>`}<button class="ul mcmpclr" type="button" data-cmpclear="${esc(nm)}" aria-label="${esc(`Clear the ${noun} to compare`)}">Clear</button></p>`;
  });
  return rows.length ? `<div class="mcmptrays" role="group" aria-label="Compare">${rows.join('')}</div>` : '';
}

/** The compare models of the page drawn last, by part: { model, selId } (the dialog reads them). */
let CMP_MODELS = new Map();

/** Open the side-by-side for part `name` in a modal dialog; focus goes back to the opener on close. */
function openCompare(name, opener) {
  const x = CMP_MODELS.get(name);
  if (!x) return;
  const old = document.getElementById('cmpDlg');
  if (old) old.remove();
  const dlg = document.createElement('dialog');
  dlg.id = 'cmpDlg';
  dlg.className = 'pdlg cmpdlg';
  dlg.setAttribute('aria-labelledby', `${name}_cmpH`);
  dlg.innerHTML = `<div class="pdin">${comparePanelHtml(name, x.model, x.selId)}</div>`;
  document.body.appendChild(dlg);
  let after = null; // a choice or Clear redraws the page once the dialog is gone
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (after) { after(); return; }
    if (opener && opener.isConnected) opener.focus();
  });
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  const st = mixState();
  dlg.querySelectorAll('[data-cmpuse]').forEach((b) => b.addEventListener('click', () => {
    const [nm, ...rest] = b.dataset.cmpuse.split('|');
    const id = rest.join('|');
    const m = /^mix([fh])(\d?)$/.exec(nm);
    const part = m[1] === 'f' ? 'f' : 's';
    st.note = null;
    if (m[2] === '') st[part] = id; else st[part][Number(m[2])] = id;
    after = () => { redrawMix(`[data-cmpopen="${CSS.escape(nm)}"]`); announce(`${part === 'f' ? 'Flight' : 'Hotel'} chosen.`); };
    dlg.close();
  }));
  dlg.querySelector('[data-cmpclear]').addEventListener('click', () => {
    after = () => { clearCompare(st, name); };
    dlg.close();
  });
  dlg.showModal();
  dlg.querySelector(`#${CSS.escape(name)}_cmpH`).focus();
}

/** Clear one part's comparison; focus goes to the first ticked one's box when it is still on screen. */
function clearCompare(st, name) {
  const first = cmpOf(st, name)[0];
  st.cmp[name] = [];
  redrawMix(first ? `[data-cmp="${CSS.escape(`${name}|card|${first}`)}"], [data-cmp="${CSS.escape(`${name}|row|${first}`)}"]` : null);
  announce('Comparison cleared.');
}

// ---- Decision #75 + #80: hotel categories ---------------------------------------------------
// Kamal (#80): "if user can select each category and then sees the hotels, that would be great."
// One row of category chips (a tablist: Recommended first, then the shelves of src/curation/shelves.js
// in the order the reading sets, each with its count) and ONE grid below it: the chosen category's
// hotels, 6 at a time ("Show 6 more"), and "See all N in this category" opens the list filtered to it.
// One hotel is chosen; its radio is checked wherever it shows. The category and rows shown are kept
// with the place (st.cats, roadmap #18).

/** GRID-1: did the traveler choose this hotel themselves (a tap, Choose or the chat), not only see it pre-selected? */
function pickedHere(st, sel) {
  return [...OP.pickedRefs].some((id) => { const s = stayById(st, id); return s && sameHotel(s, sel); });
}

/**
 * GRID-1: the AI's groups of Recommended with the traveler's hotel as the first card of the first group (the first group
 * never folds), taken out of any later group; "Your pick" when the first group wouldn't hold it. Groups left empty go.
 */
function leadGroups(d, lead, isSel, same = sameHotel) {
  if (!lead || !d.groups.length) return d;
  const has = (g) => g.cards.some((x) => same(x.offer, lead));
  if (has(d.groups[0]) && same(d.groups[0].cards[0].offer, lead)) return d;
  const found = d.groups.flatMap((g) => g.cards).find((x) => same(x.offer, lead));
  const inFirst = has(d.groups[0]);
  const card = found ? { ...found } : { id: lead.id, offer: lead, labels: [], size: 'regular', reason: '' };
  if (!inFirst && isSel) card.labels = ['Your pick', ...(card.labels || []).filter((l) => l !== 'Your pick')];
  const groups = d.groups.map((g, i) => {
    const rest = g.cards.filter((x) => !same(x.offer, lead));
    const cards = i === 0 ? [card, ...rest] : rest;
    return { ...g, cards, count: cards.length, labels: [...new Set(cards.flatMap((x) => x.labels || []))] };
  }).filter((g) => g.cards.length);
  return { ...d, groups };
}

/**
 * SMALL-1 (Kamal: "the selected flight or hotel is always the first card in every group", flights too, each leg): the
 * GRID-1 rule for a flight step. Once the traveler has chosen a flight on a leg (a tap or the chat), the leg's grid, its
 * first AI group and its full list start with it; the step on screen keeps its order after a tap (a card never jumps
 * under the finger) and leads with it when the step is opened again; a choice by chat leads at once.
 */
function flightLeadOf(name, st, sel, all) {
  let h = LEAD_HOLD.get(name);
  if (!h || h.key !== 'flight' || h.visit !== OP.visit || h.st !== st) { h = { key: 'flight', visit: OP.visit, st, lead: ONE && sel && OP.pickedRefs.has(String(sel.id)) ? sel.id : null }; LEAD_HOLD.set(name, h); }
  return h.lead ? all.find((f) => String(f.id) === String(h.lead)) || null : null;
}
const sameFlight = (a, b) => Boolean(a && b) && String(a.id) === String(b.id);

/** GRID-1: the chat chose a hotel: every tab of every city leads with it at once (no finger on a card to keep still). */
function releaseHotelHold() {
  LEAD_HOLD.clear();
}
/** GRID-1: per hotel step ('mixh', 'mixh0' …), the order held while the traveler stays on a tab: { key, visit, st, lead }. */
const LEAD_HOLD = new Map();

/** GRID-1 (Kamal, #104): a starred hotel this search didn't return. Free: no lookup by id. */
const STAR_GONE_TEXT = 'Not available today';

/** The category state of one city's hotel step ('mixh', 'mixh0' …): { key, shown }. */
function catState(st, name) {
  if (!st.cats) st.cats = {};
  if (!st.cats[name]) st.cats[name] = { key: 'rec', shown: CATEGORY_STEP };
  return st.cats[name];
}

/** The chip row: one tab per category with its count; arrows, Home and End move between them. */
function categoryChipsHtml(name, cats, on) {
  return `<div class="mcats" role="tablist" aria-label="Hotel categories" data-cats="${esc(name)}">${cats.map((x) => {
    const sel = x.key === on;
    return `<button type="button" role="tab" class="mcat" id="${esc(`${name}_cat_${x.key}`)}" data-cat="${esc(`${name}|${x.key}`)}" aria-selected="${sel}" aria-controls="${esc(name)}_catp" tabindex="${sel ? 0 : -1}">${esc(x.label)} <span class="mcatn num">· ${x.count}</span></button>`;
  }).join('')}</div>`;
}

// ---- Map-first hotel step (Designer option, decisions #73, #80) -------------------------------
// A "Grid · Map" toggle above the hotels (kept with the place, st.views). Map: a compact list of the
// category's hotels beside (≥ 1024 px) or under (narrower) one calm grey OpenStreetMap map with a
// price pin per hotel (terra for the chosen one) and the walk anchor's dot. Pins that would overlap
// move aside or merge into "2 hotels · from $480", which opens on tap. No key, no paid call.

/** One city's hotel view: 'grid' (the default) or 'map'. */
const hotelView = (st, name) => (st.views && st.views[name] === 'map' ? 'map' : 'grid');

/** The segmented "Grid · Map" control. */
function hotelViewToggleHtml(name, on) {
  return `<div class="seg hmseg" role="group" aria-label="Show hotels as">${[['grid', 'Grid'], ['map', 'Map']].map(([k, l]) => `<button type="button" data-hview="${esc(`${name}|${k}`)}" aria-pressed="${k === on}">${l}</button>`).join('')}</div>`;
}

/** "6 min walk" from a card's walk line; '' when unknown. */
const shortWalk = (card) => (/unknown/i.test(card.walk) ? '' : card.walk.replace(/^about /i, '').replace(/ to .*$/, ''));

/** A pin's spoken label: "Hotel name, $542, 6 min walk". */
function hotelPinLabel(e) {
  const walk = shortWalk(e.card);
  return `${e.card.name}, ${e.priced.unpriced ? 'not priced for these dates' : e.priced.price}${walk ? `, ${walk}` : ''}${e.sel ? ', chosen' : ''}`;
}

/** One 96 px row of the map view's list: thumbnail, name, class · rating, walk, price, radio. */
function hotelMapRowHtml(name, e) {
  const { card, priced } = e;
  const off = Boolean(priced.unpriced);
  return `<div class="hmrow${e.sel ? ' sel' : ''}${off ? ' off' : ''}" data-hmrow="${esc(card.id)}" data-ref="hotel:${esc(card.id)}">
    <label class="hmrl">
      <span class="hmth">${photoHtml(card, 'thumb')}</span>
      <span class="hmtx"><span class="strong hmname">${esc(card.name)}</span><small>${esc(card.stars)} · <span class="num">${esc(card.rating)}</span></small><small class="ash">${esc(off ? UNPRICED_TEXT[priced.unpriced] : shortWalk(card) || card.walk)}</small></span>
      <span class="hmpr num">${off ? '' : `<span class="strong">${esc(priced.price)}</span><small>${esc(`${priced.nights} night${priced.nights === 1 ? '' : 's'}`)}</small>`}</span>
      <input class="mradio" type="radio" name="${esc(name)}" value="${esc(card.id)}"${e.sel ? ' checked' : ''}${off ? ' disabled' : ''}>
    </label>
  </div>`;
}

/** One map box ('desk' | 'phone'): tiles, the anchor dot, the pins and groups. '' without coordinates. */
function hotelMapBoxHtml(name, entries, size) {
  const byId = new Map(entries.map((e) => [e.card.id, e]));
  const sel = entries.find((e) => e.sel);
  const anchor = (entries.find((e) => e.card.anchor_pt) || { card: {} }).card.anchor_pt || null;
  const pts = entries.filter((e) => Number.isFinite(e.card.lat) && Number.isFinite(e.card.lng))
    .map((e) => ({ id: e.card.id, lat: e.card.lat, lng: e.card.lng, label: e.priced.unpriced ? '—' : e.priced.price, total: e.priced.unpriced ? NaN : e.priced.total }));
  const mm = hotelMap(pts, anchor, size, sel ? sel.card.id : null);
  if (!mm) return '';
  const pinBtn = (m, cls) => {
    const e = byId.get(m.id);
    return `<button type="button" class="${cls}${e.sel ? ' on' : ''}" data-hmpin="${esc(`${name}|${m.id}`)}" aria-label="${esc(hotelPinLabel(e))}">${cls === 'hmgi' ? `<span class="hmgn">${esc(e.card.name)}</span> ` : ''}<span class="num">${esc(m.label)}</span></button>`;
  };
  const items = mm.items.map((it, i) => {
    const on = it.members.some((m) => byId.get(m.id).sel);
    const ids = it.members.map((m) => m.id).join(' ');
    const pos = `left:${it.x}px;top:${it.y}px`;
    const dot = it.at ? `<span class="hmdot" style="left:${it.at.x}px;top:${it.at.y}px"></span>` : '';
    if (it.members.length === 1) return `${dot}<span class="hmg${on ? ' on' : ''}" data-hmids="${esc(ids)}" style="${pos}">${pinBtn(it.members[0], 'hmpin')}</span>`;
    const gid = `${name}_hm_${size}_${i}`;
    const names = it.members.map((m) => byId.get(m.id).card.name).join(', ');
    return `${dot}<span class="hmg${on ? ' on' : ''}" data-hmids="${esc(ids)}" style="${pos}"><button type="button" class="hmpin hmgrp${on ? ' on' : ''}" data-hmgrp="${esc(gid)}" aria-expanded="false" aria-controls="${esc(gid)}" aria-label="${esc(`${it.label}: ${names}. Show them.`)}"><span class="num">${esc(it.label)}</span></button><span class="hmgl" id="${esc(gid)}" hidden>${it.members.map((m) => pinBtn(m, 'hmgi')).join('')}</span></span>`;
  }).join('');
  return `<div class="hmbox hmbox-${size}">
    <span class="hmin" style="width:${mm.w}px;height:${mm.h}px">${mm.tiles.map((t) => `<img class="mtile" src="${esc(t.url)}" alt="" width="256" height="256" loading="lazy" decoding="async" referrerpolicy="strict-origin-when-cross-origin" style="left:${t.left}px;top:${t.top}px">`).join('')}
      ${mm.anchor ? `<span class="manc" style="left:${mm.anchor.x}px;top:${mm.anchor.y}px"></span><span class="manl" style="left:${mm.anchor.x}px;top:${mm.anchor.y}px">${esc(mm.anchor.name)}</span>` : ''}
      ${items}</span>
    <small class="mattr">© OpenStreetMap contributors</small>
  </div>`;
}

/**
 * The map view of one city's hotels. entries: [{ card, priced, sel }] in the category's order; labId:
 * what names the radiogroup. The list comes first (so the pins follow it in the tab order). Side by
 * side when the step is 640 px or wider (a 1180 px window and up beside the Plans rail); narrower,
 * the map is drawn above the list.
 */
function hotelMapViewHtml(name, labId, entries) {
  const sel = entries.find((e) => e.sel) || entries.find((e) => e.card.maps);
  const anchor = (entries.find((e) => e.card.anchor_pt) || { card: {} }).card.anchor_pt;
  const label = `Map of these hotels${anchor && anchor.name ? ` and ${anchor.name}` : ''}. Each price pin chooses its hotel.`;
  return `<div class="hmcq"><div class="hmv">
    <div class="hmlist" role="radiogroup" aria-labelledby="${esc(labId)}">${entries.map((e) => hotelMapRowHtml(name, e)).join('')}</div>
    <div class="hmap" role="group" aria-label="${esc(label)}">${hotelMapBoxHtml(name, entries, 'desk')}${hotelMapBoxHtml(name, entries, 'phone')}
      ${sel && sel.card.maps ? `<p class="hmfoot"><a class="ext" href="${esc(sel.card.maps)}" target="_blank" rel="noopener">${esc(`Open ${sel.card.name} in Google Maps`)}</a></p>` : ''}</div>
  </div></div>`;
}

/**
 * The "See all N" block for one radio name. kind 'flight' | 'hotel'. items: every offer; view: listView's
 * result; rowHtml(o, i): one row. Closed: the button only.
 */
function seeAllHtml(st, name, kind, items, view, rowHtml, walkMax, shelfName = '') {
  const ls = listState(st, name);
  const noun = kind === 'flight' ? 'flight' : 'hotel';
  const n = items.length;
  const btn = `<button class="ul mallbtn" type="button" data-all="${esc(name)}" aria-expanded="${ls.open}" aria-controls="${esc(name)}_list">${ls.open ? `Hide the full list` : `See all ${n} ${noun}${n === 1 ? '' : 's'}`}</button>`;
  if (!ls.open) return `<div class="mall">${btn}</div>`;
  const far = kind === 'hotel' && styleSpread(S.brief); // RESORT-1: no walk to sort or filter by on a spread-out trip
  const sorts = kind === 'flight' ? FLIGHT_SORTS : HOTEL_SORTS.filter(([k]) => !(far && k === 'walk'));
  const filters = kind === 'flight' ? FLIGHT_FILTERS : hotelFilters(walkMax).filter(([k]) => !(far && k === 'walk'));
  let i = 0;
  const rows = (l) => l.map((o) => rowHtml(o, i++)).join('');
  const head = kind === 'flight' ? 'Also found (misses a check)' : 'Also found (misses a check or not priced for these dates)';
  return `<div class="mall">${btn}
    <div class="mlist" id="${esc(name)}_list">
      <div class="mltools">
        <label class="mlsort"><span class="small ash">Sort</span><select data-sort="${esc(name)}">${sorts.map(([k, l]) => `<option value="${k}"${ls.sort === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <div class="mchips" role="group" aria-label="Filters">${shelfName ? `<button class="mchip mshchip" type="button" data-shelfoff="${esc(name)}" aria-pressed="true" aria-label="${esc(`${shelfName}: remove this filter`)}">${esc(shelfName)}<span aria-hidden="true"> ×</span></button>` : ''}${filters.map(([k, l]) => `<button class="mchip" type="button" data-filt="${esc(name)}:${k}" aria-pressed="${ls.filters.includes(k)}">${esc(l)}</button>`).join('')}</div>
      </div>
      <p class="small ash mlcount" aria-live="polite">${view.matching === n ? `${n} ${noun}${n === 1 ? '' : 's'}` : `${view.matching} of ${n} ${noun}s match`}${view.more ? `, showing ${view.matching - view.more}` : ''}</p>
      ${view.matching ? '' : `<p class="small mlnone">No ${noun}s match these filters. <button class="ul" type="button" data-clearf="${esc(name)}">Clear filters</button></p>`}
      <div class="mrows" role="radiogroup" aria-label="${kind === 'flight' ? 'All flights' : 'All hotels'}">${view.main.length && view.missed.length ? `<p class="mlgh mlgok">${esc(`Pass every check · ${view.main.length}`)}</p>` : ''}${rows(view.main)}
        ${view.missed.length ? `<p class="mlgh">${esc(`${head} · ${view.missed.length}`)}</p>${rows(view.missed)}` : ''}</div>
      ${view.more ? `<button class="ul mlmore" type="button" data-more="${esc(name)}">Show ${Math.min(LIST_STEP, view.more)} more</button>` : ''}
    </div></div>`;
}

/** The step line at the top: 1 Flight · 2 Hotel · 3 Review, the open step marked for screen readers. */
function stepsHtml(st, multi) {
  const names = multi ? ['Flights', 'Hotels', 'Review'] : ['Flight', 'Hotel', 'Review'];
  const cur = st.step === 'hotel' ? 1 : 0;
  return `<ol class="msteps" aria-label="Steps">${names.map((x, i) => `<li${i === cur ? ' aria-current="step"' : ''}${i < cur ? ' class="done"' : ''}><span class="msn num">${i + 1}</span>${esc(x)}</li>`).join('')}</ol>`;
}

/** A folded step: one summary row, a button with aria-expanded, "Change". */
/** Kamal round 11: a clear break between the flight step and the hotel step: a full-width rule with the step's name. */
function stepDivider(num, name) {
  return `<div class="mdivide" role="separator" aria-label="${esc(`Step ${num}: ${name}`)}"><span class="mdivl"><span class="msn num">${num}</span>${esc(name)}</span></div>`;
}

function foldHtml(step, num, title, what, price) {
  return `<section class="msec mstep folded" aria-label="${esc(`Step ${num}, ${title}`)}">
    <button type="button" class="mfold" data-step="${step}" aria-expanded="false"><span class="msn num">${num}</span><span class="mfw"><span class="strong">${esc(title)}</span><span class="mfwhat">${esc(what)}</span></span>${price ? `<span class="mfp num">${esc(price)}</span>` : ''}<span class="ul mfch">Change</span></button>
  </section>`;
}

/** Audit 7: " · Checked 2 h ago" after a hotel step's window line, the providers in its tooltip. */
const checkedHtml = (chk) => (chk && chk.text ? ` <span class="mchk" title="${esc(chk.title)}">· ${esc(chk.text)}</span>` : '');

// ---- Roadmap #26: the living itinerary bar --------------------------------------------------
// The Plans bar is a two-slot capsule: the flight (airline, outbound times) and the stay (a small
// photo, the name, the nights). A slot that changes fills in with a soft spring (≤ 240 ms) and the
// total rolls to its new value (240 ms); neither moves with reduced motion. A slot is a button that
// opens its step. 2 cities: the legs and the cities fold into "3 flights" / "2 hotels".

const PLANE_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" focusable="false"><path d="M1.5 9.2l13-5.2-3.4 9.6-3.3-3.1-2.4 2.3.2-3.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
const BED_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" focusable="false"><path d="M1.5 12.5v-8M1.5 10h13v2.5M14.5 10V8.2c0-1-.8-1.7-1.7-1.7H7v3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.2" cy="8.2" r="1.2" fill="currentColor"/></svg>';

/**
 * One slot: { kind: 'flight'|'hotel', key, empty, main, sub (HTML, already escaped), thumb (HTML), pre, post }.
 * Roadmap 13: the button is named by its own words (WCAG 2.5.3, label in name): pre and post are said, not shown.
 */
function barSlotHtml(sl) {
  const media = sl.thumb ? `<span class="ibth" aria-hidden="true">${sl.thumb}</span>` : `<span class="ibic" aria-hidden="true">${sl.kind === 'flight' ? PLANE_ICON : BED_ICON}</span>`;
  // Round 5 (4): the name is clamped to one line in the bar; its full words are the tooltip (and the button's aria-label).
  const said = (t) => (t ? `<span class="sr">${esc(t)}</span>` : '');
  return `<button class="ibslot${sl.empty ? ' ibempty' : ''}" type="button" data-slot="${sl.kind}" data-slotkey="${esc(sl.key)}">${media}<span class="ibw">${said(sl.pre ? `${sl.pre} ` : '')}<span class="ibm"${sl.full ? ` title="${esc(sl.full)}"` : ''}>${esc(sl.main)}</span>${sl.sub ? `${said(', ')}<span class="ibs num">${sl.sub}</span>` : ''}${said(sl.post)}</span></button>`;
}

/** The chosen stay's photo row: the one its card drew (PHOTO_ROWS), else a fresh one (only its photo is read). */
const barCard = (s) => PHOTO_ROWS.get(s.id) || hotelCard(s, '', '');
const nightsText = (k) => `${k} night${k === 1 ? '' : 's'}`;
const thumbOf = (card) => (card && card.photo && (card.photo.thumb || card.photo.main || card.photo.sample) ? photoHtml(card, 'thumb') : '');

/** 1 city: the chosen flight's outbound ("7:40 am → 8:00 am⁺¹") and the chosen stay. */
function oneCitySlots(flight, fc, cab, sel, hp, mkCard) {
  const d = fc.dirs[0];
  const airline = `${d.airline || fc.airline}${cab && cab !== 'economy' ? ` · ${CABIN_TEXT[cab] || cab}` : ''}`;
  const fl = {
    kind: 'flight', key: flight.id, empty: false, main: airline,
    sub: `${esc(d.dep)} → ${esc(d.arr)}${plusMark(d.arrPlus)}`,
    pre: 'Flight:', post: '. Change the flight',
  };
  const priced = sel && !hp.unpriced;
  const ho = priced
    ? { kind: 'hotel', key: sel.id, empty: false, main: sel.name, full: sel.name, sub: esc(nightsText(hp.nights)), thumb: thumbOf(mkCard(sel)), pre: 'Hotel:', post: '. Change the hotel' }
    : { kind: 'hotel', key: '', empty: true, main: 'Choose a hotel', sub: sel ? esc('Not priced for these dates') : '', post: sel ? `: ${sel.name}` : '' };
  return { flight: fl, hotel: ho };
}

/** 2 cities: "3 flights" (the airlines) and "2 hotels" (the cities, the nights), or what is left to choose. */
function twoCitySlots(flights, c, rows, mkCard) {
  const airlines = flights.map((f) => flightCard(f, c).airline).filter((x, i, a) => a.indexOf(x) === i).join(', ');
  const fl = { kind: 'flight', key: flights.map((f) => f.id).join('|'), empty: false, main: flightsWord(flights), sub: esc(airlines), post: '. Change the flights' };
  const ok = rows.filter((x) => x.sel && !x.pr.unpriced);
  const left = rows.filter((x) => !(x.sel && !x.pr.unpriced)).map((x) => cityName(x.city.city));
  const nights = ok.reduce((t, x) => t + (x.pr.nights || 0), 0);
  if (!ok.length) {
    const main = rows.length === 1 ? 'Choose a hotel' : `Choose ${rows.length} hotels`;
    return { flight: fl, hotel: { kind: 'hotel', key: '', empty: true, main, sub: '', post: `: ${left.join(' and ')}` } };
  }
  const key = ok.map((x) => x.sel.id).join('|');
  const thumb = thumbOf(mkCard(ok[0]));
  if (left.length) {
    const rest = `Choose a hotel in ${left.join(' and ')}`;
    return { flight: fl, hotel: { kind: 'hotel', key, empty: true, main: `${ok.length} of ${rows.length} hotels`, sub: esc(rest), thumb } };
  }
  const cities = rows.map((x) => cityName(x.city.city)).join(' + ');
  return { flight: fl, hotel: { kind: 'hotel', key, empty: false, main: `${rows.length} hotels`, sub: esc(`${cities} · ${nightsText(nights)}`), thumb, post: `: ${ok.map((x) => x.sel.name).join(' and ')}. Change the hotels` } };
}

/** The total's roll lasts this long (ms). */
export const ROLL_MS = 240;

/**
 * What the bar does after a redraw: which slots fill in (their pick changed to a chosen one) and
 * whether the total rolls. Nothing on the first draw of a result, nothing with reduced motion.
 * prev / next: { flight, hotel, total } (slot keys, '' when empty; the total or null).
 */
export function barMotion(prev, next, reduce) {
  if (!prev || reduce) return { fill: [], roll: null };
  const fill = ['flight', 'hotel'].filter((k) => next[k] && next[k] !== prev[k]);
  const roll = Number.isFinite(prev.total) && Number.isFinite(next.total) && prev.total !== next.total ? { from: prev.total, to: next.total } : null;
  return { fill, roll };
}

/** The rolled total at t (0..1 of ROLL_MS): eased out, whole dollars, exactly `to` at the end. */
export function rollAt(from, to, t) {
  const x = Math.min(1, Math.max(0, t));
  return x >= 1 ? to : Math.round(from + (to - from) * (1 - (1 - x) ** 3));
}

/** After a redraw: fill the changed slots, roll the total, keep the page padded for the phone bar. */
function animateBar(st, box) {
  const bar = box.querySelector('.mixbar');
  if (!bar) return;
  const keyOf = (k) => { const el = bar.querySelector(`[data-slot="${k}"]`); return el && !el.classList.contains('ibempty') ? el.dataset.slotkey : ''; };
  const tot = bar.querySelector('.ibtot');
  const next = { flight: keyOf('flight'), hotel: keyOf('hotel'), total: tot ? Number(tot.dataset.total) : null };
  const mo = barMotion(st.bar, next, reducedMotion());
  st.bar = next;
  mo.fill.forEach((k) => {
    const el = bar.querySelector(`[data-slot="${k}"]`);
    el.classList.add('ibfill');
    el.addEventListener('animationend', () => el.classList.remove('ibfill'), { once: true });
  });
  if (mo.roll && tot) {
    const t0 = performance.now();
    const step = (now) => {
      if (!tot.isConnected) return;
      const t = (now - t0) / ROLL_MS;
      tot.textContent = fmtMoney(rollAt(mo.roll.from, mo.roll.to, t));
      if (t < 1) requestAnimationFrame(step);
    };
    tot.textContent = fmtMoney(mo.roll.from);
    requestAnimationFrame(step);
  }
  padForBar(bar);
}

/** Phones: the bar is fixed to the bottom; the page keeps its height free (--ibar-h) so nothing hides behind it. */
let BAR_RO = null;
function padForBar(bar) {
  const set = () => document.documentElement.style.setProperty('--ibar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
  set();
  if (BAR_RO) BAR_RO.disconnect();
  if (typeof ResizeObserver !== 'function') return;
  BAR_RO = new ResizeObserver(set);
  BAR_RO.observe(bar);
}

/** The mix section and its sticky bar, as HTML (1 or 2 cities). */
/** NOPLAN-1: the code's neutral line when every flight found misses a check beyond the usual closest set. */
export const ONLY_FOUND_TEXT = 'None of the flights found meets every check. These are the only ones available; each says what it misses.';
/**
 * NOPLAN-1 (Kamal: "show whatever is available, with a note"): above the first flight step of closest plans, the
 * AI's note (layout.closest_note, its prompt decides the words); until it lands, or if it never does, a neutral line.
 */
export function closestNoteHtml(name, fp, r = S.result) {
  const first = name === 'mixf' || name === 'mixf0';
  // CABIN-3: the asked cabin came back short and economy is shown: the AI's note says it, else the code's neutral line.
  const fb = first && r && r.cabin_fallback ? r.cabin_fallback : null;
  const sw = first && r && r.airport_switch ? r.airport_switch : null; // NOAIR-2: the flights land at another airport, at their yes
  const ai = first && r && (r.closest || fb || sw) && r.layout && typeof r.layout.closest_note === 'string' ? r.layout.closest_note : '';
  const closest = fp && fp.closest ? (fp.only || (first && r && r.only_found) ? ONLY_FOUND_TEXT : 'No flight meets every check; these come closest.') : '';
  const text = ai || [airportSwitchText(sw), cabinFallbackText(fb), closest].filter(Boolean).join(' ');
  return text ? `<p class="small ash${first ? ' mclosest' : ''}">${esc(text)}</p>` : '';
}

function mixHtml() {
  const st = mixState();
  const r = S.result;
  const n = partyCount(S.brief);
  const c = ctx();
  const ro = rankOpts();
  if (!st.step) st.step = 'flight';
  if (ONE) opStepsBegin(); // approved item 6: which grids this draw shows (a grid kept on screen keeps its arrangement)
  PHOTO_ROWS = new Map();
  CMP_MODELS = new Map();
  const sugActive = (sg) => (r.multi ? sg.flightIds.join() === st.f.join() && sg.stayIds.join() === st.s.join() : sg.flightId === st.f && sg.stayId === st.s);
  const sugs = `<div class="sugs" role="group" aria-label="Suggested pairs"><span class="small ash">Suggested:</span>${st.m.suggestions.map((sg) => `<button class="sug" type="button" data-sug="${esc(sg.key)}" aria-pressed="${sugActive(sg)}">${esc(sg.label)} · <span class="num">${esc(fmtMoney(sg.total))}</span></button>`).join('')}</div>`;
  const cardOf = (h, anchor, place, pt, city = '') => {
    const card = hotelCard(h, anchor, place, areaNotes(), storyNotes());
    card.anchor_pt = pt && pt.spread ? null : pt; // RESORT-1: an island's stay areas are not a centre to draw or measure to
    // STAR-1: which city's hotel it is and the source's hotel id, for its star.
    // HOTEL-1 (Kamal: starring Lisbon's Corpo Santo said "Next time you search Porto"): the hotel's own city, from where
    // it stands (the nearest city centre within 40 km), never only the trip's destination on the page.
    card.city_key = hotelCityKey(h, city || (S.brief && S.brief.destination && S.brief.destination.value) || '');
    card.hotel_key = starKeyOf(h);
    card.stars_n = Number.isInteger(h.stars) ? h.stars : null;
    card.area_text = starKnown(h.area) ? String(h.area).slice(0, 60) : '';
    card.hid = detailsHotelId(h); // HOTEL-2: its photos and room facts arrive with the hotel's details, by this id
    PHOTO_ROWS.set(card.id, card);
    return card;
  };
  /** One step's flight picks and list. all: every flight; selId; name; head id; labels(f). */
  const flightBlock = (all, sel, name, hid, labels, part) => {
    // Roadmap #13: while a cabin loads (#73), quiet card shapes stand where its picks will be.
    if (name === 'mixf' && st.pending) return `<div class="mgrid mflights skcards" id="${hid}_wait" aria-busy="true" aria-label="${esc(`Loading ${(CABIN_TEXT[st.pending] || st.pending).toLowerCase()} prices`)}">${skeletonCard('flight').repeat(3)}</div>`;
    const fp = flightPicks(all, S.brief, { ...ro, prior: stickyPrior('flight', part, st) });
    const picks = [...fp.picks];
    if (sel && !picks.some((p) => p.offer.id === sel.id)) picks.unshift({ offer: sel, labels: [], reason: '' });
    const pickOfF = (f) => { const p = fp.picks.find((x) => x.offer.id === f.id); return p ? { labels: p.labels, reason: '' } : null; };
    // Roadmap #17: a Compare tick on each flight that can be chosen; the side-by-side opens from the tray.
    const what = (f) => { const fc = flightCard(f, c); return `${fc.airline}, ${fc.stops.toLowerCase()}, ${fc.price}`; };
    const cmpBtn = (f, where) => (flightChoosable(f) ? cmpBtnHtml(st, name, where, f.id, what(f)) : '');
    // Approved item 6: the grid as the AI (or the traveler, through the chat) arranged it; the default draws as before.
    // SMALL-1: the traveler's flight first on this leg (its grid, its first group, its full list), as GRID-1 does hotels.
    const lead = flightLeadOf(name, st, sel, all);
    if (lead) { const i = picks.findIndex((p) => sameFlight(p.offer, lead)); if (i > 0) picks.unshift(...picks.splice(i, 1)); }
    const drawn0 = ONE ? opDrawFlights(name, all, picks, fp, sel, c) : null;
    const drawn = drawn0 && lead ? leadGroups(drawn0, lead, sameFlight(lead, sel), sameFlight) : drawn0;
    // AI-6c: a nonstop wished (the traveler's own toggle, or a group the arrangement asked for) and none among these
    // flights: one calm line from the flights themselves, once above the grid (never a title that implies nonstops above).
    const offerable = all.filter(opOkOffer);
    const tgN = S.brief.toggles && S.brief.toggles.nonstop_only;
    const noNonstop = ONE ? nonstopLine(offerable.length ? offerable : all, { wished: Boolean(tgN && tgN.on), hard: Boolean(tgN && tgN.on && tgN.strength !== 'soft' && (tgN.mark !== 'inferred' || tgN.strength === 'hard')), missed: OP.stepMissed[opScopeOf(name)] || [], leg: Boolean(r.multi) }) : '';
    const onPage = drawn ? drawn.groups.flatMap((g) => g.cards.map((x) => ({ offer: x.offer, labels: x.labels, reason: '' }))) : picks;
    const trades = flightTrades(onPage); // backlog 5: each card against the cheapest of these
    // Review 6 (P3): when most fares on the step are unconfirmed, it's said once here and each card keeps its per-person figure.
    const quiet = mostUnconfirmed(onPage.map((p) => p.offer));
    const uncStep = quiet ? `<p class="small punconf punstep"><span class="punconf-i" aria-hidden="true"></span>${esc(unconfirmedStepLine(onPage.map((p) => p.offer)))}</p>` : '';
    const one = (p, look = null) => flightCardHtml(flightCard(p.offer, c), name, p.offer.id === sel.id, labels(p.offer), n, p, cmpBtn(p.offer, 'card'), trades.get(p.offer.id), look, quiet);
    const cards = drawn ? '' : picks.map((p) => one(p)).join('');
    const grid = drawn ? opGroupsHtml(opScopeOf(name), drawn, 'flight', hid, (x) => one({ offer: x.offer, labels: x.labels, reason: '' }, x)) : `<div class="mgrid mflights" role="radiogroup" aria-labelledby="${hid}">${cards}</div>`;
    const ls = listState(st, name);
    const view = listView(all, ls, 'flight', { score: fp.score, ok: (f) => Number.isFinite(f.total) && !(f.failures || []).length });
    if (lead && view.main.includes(lead)) view.main = [lead, ...view.main.filter((x) => !sameFlight(x, lead))]; // SMALL-1: the pick first here too
    const list = seeAllHtml(st, name, 'flight', all, view, (f, i) => flightRowHtml(f, `${name}_all`, f.id === sel.id, labels(f), c, i, cmpBtn(f, 'row'), pickOfF(f), quiet));
    const two = cmpOf(st, name).map((id) => all.find((f) => f.id === id && flightChoosable(f))).filter(Boolean);
    if (two.length === COMPARE_MAX) CMP_MODELS.set(name, { model: compareFlights(two[0], two[1], c), selId: sel.id });
    // Audit 7: one freshness line for the step, the providers in its tooltip.
    const chk = sectionChecked(all, c);
    const checked = chk.text ? `<p class="small ash mchk" title="${esc(chk.title)}">${esc(chk.text)}</p>` : '';
    // Kamal (seat choice): said once per flight step, never a guessed seat price.
    const seatNote = name === 'mixf' || name === 'mixf0' ? seatStepNote(all, S.brief) : null;
    const seatP = seatNote ? `<p class="small ash mseatnote">${esc(seatNote)}</p>` : '';
    return `${uncStep}${name === 'mixf' || name === 'mixf0' ? seatsAskHtml() : ''}${ONE ? pfRankedNote('flight') : ''}${closestNoteHtml(name, fp)}${noNonstop ? `<p class="small ash mnonstop">${esc(noNonstop)}.</p>` : ''}${grid}${goneHtml(part)}${list}${checked}${seatP}`;
  };
  /**
   * One city's hotel step (decisions #75, #80): the category chips, then one grid of the chosen
   * category's hotels, then the full list. all: every stay of the window (passing or not); extra: shown
   * hotels with no price here. sh: { anchor, spent, multi }: the walk anchor's name, and what the flights
   * (and the other city's hotel) already take from the trip budget.
   */
  const hotelBlock = (allOffers, extra, sel, name, hid, labels, mkCard, sh = {}) => {
    allOffers.forEach((s) => seeStay(st, s));
    const all = onePerHotel(allOffers, sel && allOffers.find((s) => s.id === sel.id)); // one row per hotel, not per room rate
    const hp = hotelPicks(all, S.brief, { ...ro, prior: stickyPrior('hotel', sh.part), anchor: sh.anchor });
    // The categories come from the same hotels (no call); which and in what order follow the reading (#57).
    const budget = S.brief.budget && Number.isFinite(S.brief.budget.amount) ? S.brief.budget.amount : null;
    const so = {
      ...ro, brief: S.brief, anchor: sh.anchor, multi: Boolean(sh.multi), score: hp.score, picks: hp.picks.map((p) => p.offer),
      budget, budgetLeft: budget !== null && Number.isFinite(sh.spent) ? budget - sh.spent : null,
      stories: storyNotes(),
    };
    const shelves = hotelShelves(all, S.brief, so);
    const selIn = sel && all.find((s) => sameHotel(s, sel));
    // The chosen hotel joins Recommended only when no category holds it (so a card chosen in a category never jumps).
    const inACat = Boolean(selIn) && shelves.some((x) => shelfTest(x.key, all, so)(selIn));
    const recPicks = [...hp.picks];
    if (sel && !inACat && !recPicks.some((p) => sameHotel(p.offer, sel))) recPicks.unshift({ offer: selIn || sel, labels: [], reason: '' });
    const cs = catState(st, name);
    // Approved item 6: Recommended as the AI (or the traveler, through the chat) arranged it; the default draws as before.
    const drawnRec = ONE && sh.shown ? opDrawHotels(name, all, recPicks, hp, sel, so, st) : null; // only the grid on screen
    // STAR-1: "Your starred hotels" first, when the traveler starred any in this city: those that came back priced for
    // these dates, and the others said plainly. The AI's arrangement is Recommended's only, so it never folds or hides it.
    const starred = sh.city ? starredFor(sh.city) : [];
    const starIn = starred.length ? all.filter((s) => starred.some((x) => x.hotel_id === starKeyOf(s))) : [];
    const starOut = starred.filter((x) => !all.some((s) => starKeyOf(s) === x.hotel_id));
    // GRID-1: a category with no hotel isn't drawn ("Historic & unique · 0" was a tab that showed nothing). Starred stays:
    // its tab says which starred hotels didn't come back.
    const shelvesOn = shelves.filter((x) => x.count > 0);
    const catKeys = shelvesOn.length || starred.length ? [...(starred.length ? ['starred'] : []), 'rec', ...shelvesOn.map((x) => x.key)] : [];
    // Shown first, once, when they come with the search; a star given on this step never moves the traveler off the grid.
    // UX-4 (M20): a hotel the traveler chose (a reopened trip, their own tap, one a new search kept) opens on its own tab:
    // the starred tab first only when it holds their pick, or when the pick is still ours.
    const theirs = Boolean(selIn) && (S.reopened || OP.pickedRefs.has(String(selIn.id)) || OP.keepRefs.has(String(selIn.id)));
    const pickTab = theirs && !starIn.some((s) => sameHotel(s, selIn)) ? (recPicks.some((p) => sameHotel(p.offer, selIn)) ? 'rec' : (shelves.find((x) => shelfTest(x.key, all, so)(selIn)) || { key: 'rec' }).key) : '';
    if (!cs.starSeen && (STARS.loaded || starred.length)) { cs.starSeen = true; if (starred.length) cs.key = pickTab || 'starred'; }
    if (!catKeys.includes(cs.key)) cs.key = 'rec';
    const catKey = catKeys.includes(cs.key) ? cs.key : 'rec';
    const items = [...all, ...extra.filter((h) => !all.some((s) => sameHotel(s, h)))];
    const ls = listState(st, name);
    const ok = (s) => all.includes(s) && Number.isFinite(s.total) && !(s.failures || []).length;
    // Roadmap #17: a Compare tick on each hotel priced for these dates.
    const cmpBtn = (s, where) => (!hotelPrice(s, all, c).unpriced ? cmpBtnHtml(st, name, where, s.id, `${s.name}, ${hotelPrice(s, all, c).price}`) : '');
    // A hotel's own pick label wherever it shows (audit 1); the reason only in Recommended.
    const pickOfH = (s) => { const p = hp.picks.find((x) => sameHotel(x.offer, s)); return p ? { labels: p.labels, reason: '' } : null; };
    // GRID-1 (Kamal: "once user clicks on a hotel, every group they click should start with the selected hotel"): once the
    // traveler has chosen a hotel here (a tap or the chat), every category, AI group and the full list of this city start
    // with it; one that isn't otherwise in that category says "Your pick". The tab on screen when a card is tapped keeps
    // its order until the traveler leaves it (a card never jumps under the finger); a choice by chat leads at once.
    const leadOf = () => {
      if (!sh.shown) { LEAD_HOLD.delete(name); return null; }
      let h = LEAD_HOLD.get(name);
      if (!h || h.key !== catKey || h.visit !== OP.visit || h.st !== st) { h = { key: catKey, visit: OP.visit, st, lead: ONE && sel && pickedHere(st, sel) ? sel.id : null }; LEAD_HOLD.set(name, h); }
      const l = h.lead ? stayById(st, h.lead) : null;
      return l ? all.find((x) => sameHotel(x, l)) || null : null;
    };
    const lead = leadOf();
    // COUNT-1: the lead another tab will have when the traveler opens it (the hold is only the tab on screen's).
    const leadThere = sh.shown && ONE && sel && pickedHere(st, sel) ? selIn || null : null;
    const leadFor = (key) => (key === catKey ? lead : leadThere);
    const isSelLead = (l) => Boolean(l && sel && sameHotel(l, sel));
    const leadIsSel = isSelLead(lead);
    const leadFirst = (list, l = lead) => {
      if (!l) return list;
      const i = list.findIndex((p) => sameHotel(p.offer, l));
      if (i === 0) return list;
      if (i > 0) return [list[i], ...list.slice(0, i), ...list.slice(i + 1)];
      const own = pickOfH(l) || { labels: [], reason: '' };
      return [{ offer: l, ...own, labels: isSelLead(l) ? ['Your pick', ...own.labels.filter((x) => x !== 'Your pick')] : own.labels }, ...list];
    };
    // COUNT-1 (Kamal: "Recommended shows 6 hotels, but shows 4"): each tab's members exactly as its panel draws them (the
    // pick first, the AI's groups with folds opened as drawn), so a tab's count is the cards it holds, never a count
    // taken before the pick joined or a fold hid some.
    const withPick = (s) => ({ offer: s, ...(pickOfH(s) || { labels: [], reason: '' }) });
    const tabDraw = (key) => {
      const l = leadFor(key);
      if (key === 'rec' && drawnRec) {
        const d = leadGroups(drawnRec, l, isSelLead(l));
        return { drawn: d, members: d.groups.flatMap((g) => g.cards.map((x) => ({ offer: x.offer, labels: x.labels, reason: '' }))) };
      }
      return { drawn: null, members: leadFirst(key === 'rec' ? recPicks : key === 'starred' ? starIn.map(withPick) : shelfMembers(key, all, S.brief, so).map(withPick), l) };
    };
    const draws = new Map(catKeys.map((k) => [k, tabDraw(k)]));
    const countOf = (key) => (draws.get(key) || tabDraw(key)).members.length;
    const cats = catKeys.map((key) => {
      if (key === 'starred') return { key, label: 'Your starred hotels', count: countOf(key) };
      if (key === 'rec') return { key, label: 'Recommended', count: countOf(key) };
      const x = shelvesOn.find((y) => y.key === key);
      return { key, label: x.label, count: countOf(key), sub: x.sub, size: x.count };
    });
    const cat = cats.find((x) => x.key === catKey) || { key: 'rec' };
    const now = draws.get(cat.key) || tabDraw(cat.key);
    const drawn = now.drawn;
    const members = now.members;
    const shown = cat.key === 'rec' || cat.key === 'starred' ? members : members.slice(0, Math.max(CATEGORY_STEP, cs.shown));
    const more = members.length - shown.length;
    // "Stays with a story": its cards say what the story is (the AI's phrase, labelled AI).
    const catCard = (o) => (cat.key === 'story' ? { ...mkCard(o), story_on: true } : mkCard(o));
    // Backlog 5: each card against the cheapest card shown with it, at the prices for these dates.
    const trades = groupTrades(shown.map((p) => { const pr = hotelPrice(p.offer, all, c); return { offer: p.offer, total: pr.unpriced ? null : pr.total, ok: !pr.unpriced }; }), 'stay', { baseId: labelled(shown, 'Best value') });
    // HOTEL-2 (decision 116): every card of a tab leads with that tab's measure (Recommended: its one-line reason), and
    // shows the facts the traveler chose ("Show on cards"), the same on every card.
    const cf = cardFactsFor(sh.city || S.brief.destination.value);
    const leadOpts = { anchor: sh.anchor, stories: so.stories, kinds: (s) => (kindsText(s) || {}).text || '' };
    const cardLead = (p) => (cat.key === 'starred' ? undefined
      : shelfLead(cat.key, p.offer, { ...leadOpts, reason: cat.key === 'rec' ? (hp.picks.find((x) => sameHotel(x.offer, p.offer)) || {}).reason : '' }));
    const oneH = (p, look = null, story = false) => {
      const card = story ? { ...mkCard(p.offer), story_on: true } : catCard(p.offer);
      const ctx = { place: cf.place, lead: cat.key, loading: cfLoading(p.offer) };
      CARD_CTX.set(card.id, { keys: cf.keys, ...ctx });
      return hotelCardHtml(card, name, sameHotel(p.offer, sel), labels(p.offer), hotelPrice(p.offer, all, c), p, cmpBtn(p.offer, 'card'), trades.get(p.offer.id), look,
        { lead: cardLead(p), facts: cf.keys.length ? cardFactItems(p.offer, cf.keys, ctx) : null, placeAnchor: Boolean(cf.place && cf.place.anchor), cat: cat.key });
    };
    const cards = drawn ? '' : shown.map((p) => oneH(p)).join('');
    // "See all" opened from a category: that category's hotels (a chip says so and clears it).
    const shelfOn = ls.shelf && SHELF_KEYS.includes(ls.shelf) ? ls.shelf : null;
    const listItems = shelfOn ? items.filter(shelfTest(shelfOn, all, so)) : items;
    const view = listView(listItems, ls, 'hotel', { score: hp.score, walkMax: ro.walkMax, ok });
    if (lead && ok(lead) && listItems.includes(lead)) view.main = [lead, ...view.main.filter((x) => !sameHotel(x, lead))]; // GRID-1: the pick first here too
    const list = seeAllHtml(st, name, 'hotel', items, view, (s, i) => hotelRowHtml(s, `${name}_all`, sameHotel(s, sel), labels(s), ok(s) ? hotelPrice(s, all, c) : { unpriced: all.includes(s) ? 'not_available' : 'not_searched' }, mkCard(s), i, ok(s) ? cmpBtn(s, 'row') : '', pickOfH(s)), ro.walkMax, shelfOn ? shelfLabel(shelfOn, so) : '');
    const pooled = (id) => { const s = all.find((x) => x.id === id) || stayById(st, id); const p = s && hotelPrice(s, all, c); return p && !p.unpriced ? p.offer : null; };
    const two = cmpOf(st, name).map(pooled).filter((s, i, a) => s && a.findIndex((x) => x && x.id === s.id) === i);
    if (two.length === COMPARE_MAX) {
      const model = compareHotels(two[0], two[1], { priced: two.map((s) => hotelPrice(s, all, c)), card: mkCard });
      CMP_MODELS.set(name, { model, selId: sel ? (two.find((s) => sameHotel(s, sel)) || {}).id : null });
    }
    // Roadmap #19: hotels priced here, but none passes every check: say so, and where to look.
    const none = all.length && !hp.picks.length ? `<p class="small ash">${esc(NO_HOTEL_PASSES_TEXT)}</p>` : '';
    const gridLab = cats.length ? `${name}_cat_${cat.key}` : hid;
    // The map-first option (Designer): a Grid · Map toggle when a shown hotel has coordinates; kept with the place.
    const mapped = shown.some((p) => Number.isFinite(p.offer.lat) && Number.isFinite(p.offer.lng));
    const asMap = mapped && hotelView(st, name) === 'map';
    const toggle = mapped ? hotelViewToggleHtml(name, asMap ? 'map' : 'grid') : '';
    const factsCtl = shown.length && !asMap ? cardFactsCtlHtml(name, sh.city || S.brief.destination.value, cf) : '';
    const grid = (toggle || factsCtl ? `<div class="hctl">${toggle}${factsCtl}</div>` : '') + (asMap
      ? hotelMapViewHtml(name, gridLab, shown.map((p) => ({ card: mkCard(p.offer), priced: hotelPrice(p.offer, all, c), sel: sameHotel(p.offer, sel) })))
      : drawn ? opGroupsHtml(opScopeOf(name), drawn, 'hotel', gridLab, (x, g) => oneH({ offer: x.offer, labels: x.labels, reason: '' }, x, g.basis === 'story'))
        : `<div class="mgrid mhotels" role="radiogroup" aria-labelledby="${gridLab}">${cards}</div>`);
    const tools = cats.length && (more > 0 || (cat.key !== 'rec' && cat.key !== 'starred'))
      ? `<p class="mcatmore">${more > 0 ? `<button class="ul mlmore" type="button" data-catmore="${esc(name)}">Show ${Math.min(CATEGORY_STEP, more)} more</button>` : ''}${cat.key !== 'rec' && cat.key !== 'starred' ? `<button class="ul mshall" type="button" data-shelfall="${esc(`${name}|${cat.key}`)}">See all ${cat.size || cat.count} in this category</button>` : ''}</p>` : '';
    // STAR-1: a starred hotel that didn't come back for these dates: said plainly, never priced (no extra call).
    const outHtml = cat.key === 'starred' && starOut.length
      ? `<ul class="mstarout" aria-label="Starred, not in these results">${starOut.map((x) => `<li><span class="strong">${esc(x.name)}</span> <span class="ash">· ${esc(STAR_GONE_TEXT)}</span>${starBtnHtml({ city_key: x.city, hotel_key: x.hotel_id, name: x.name })}</li>`).join('')}</ul>` : '';
    const emptyStar = cat.key === 'starred' && !starIn.length ? `<p class="small ash">None of your starred hotels in ${esc(cityName(sh.city))} came back for these dates.</p>` : '';
    const panel = cats.length
      ? `${categoryChipsHtml(name, cats, cat.key)}<div class="mcatp" id="${esc(name)}_catp" role="tabpanel" aria-labelledby="${esc(`${name}_cat_${cat.key}`)}">${cat.sub ? `<p class="small ash mcatsub">${esc(cat.sub)}</p>` : ''}${emptyStar}${starIn.length || cat.key !== 'starred' ? grid : ''}${outHtml}${tools}</div>`
      : grid;
    return { html: `${none}${ONE && catKey === 'rec' ? pfRankedNote('hotel') : ''}${panel}${list}`, cards: recPicks, shelves, checked: sectionChecked(all, c) };
  };
  let body = '';
  let pick = null;
  let slots = null; // the itinerary bar's flight and stay slots (roadmap #26)
  if (!r.multi) {
    const m = st.m;
    // Decision #73: the cards are the shown cabin's flights; hotels re-price for the chosen one's window.
    const all = cabinAll(st);
    const flight = all.find((f) => f.id === st.f) || all[0];
    const pool = m.staysFor(flight) || [];
    const w = flight.stay_window;
    const fc = flightCard(flight, c);
    const flabels = (f) => inPlansLabels(m.suggestions, 'f', f.id);
    if (st.step === 'flight') {
      body += `<section class="msec mstep" aria-labelledby="mfH"><h3 class="mixh" id="mfH" tabindex="-1">Choose your flight</h3>
      ${cabinsHtml(st)}
      ${flightBlock(all, flight, 'mixf', 'mfH', flabels, 'trip')}
      ${nearbyHtml(st)}
      <p class="mnext"><button class="btn sm" type="button" data-step="hotel">Continue to hotel</button></p></section>`;
    } else if (!ONE) {
      const d0 = flight.directions[0];
      const dl = flight.directions[flight.directions.length - 1];
      body += foldHtml('flight', 1, 'Flight', `${fc.airline} · ${fc.stops.toLowerCase()} · ${fmtDateRange(localDate(d0.dep), localDate(dl.dep))}`, fc.price);
    }
    const selStay = stayById(st, st.s);
    const anchorPt = anchorPoint(DATA.places, S.brief);
    const hb = hotelBlock(pool, m.hotels, selStay, 'mixh', 'mhH', (s) => inPlansLabels(m.suggestions, 's', s.id), (s) => cardOf(s, m.anchor, m.place, anchorPt, S.brief.destination.value), { anchor: (anchorPt && anchorPt.name) || m.anchor, spent: flight.total, part: '0', shown: st.step === 'hotel', city: S.brief.destination.value });
    const hp = selStay ? hotelPrice(selStay, pool, c) : { unpriced: 'not_available' };
    body += stepDivider(2, 'Hotels');
    if (st.step === 'hotel') {
      body += `<section class="msec mstep" aria-labelledby="mhH"><h3 class="mixh" id="mhH" tabindex="-1">Choose your hotel</h3>
      <p class="small ash mwin">${esc(ONE && w && pool.length ? stayWindowLine(w.check_in, w.check_out, w.check_in > localDate(flight.directions[0].dep)) : hotelWindowLine(w ? windowText(w.check_in, w.check_out, w.nights) : '', pool.length, false))}${checkedHtml(hb.checked)}</p>
      ${stayAreaLineHtml(S.brief, pool.length)}${styleNoneHtml()}
      ${hb.html}</section>`;
    } else if (!ONE) {
      body += foldHtml('hotel', 2, 'Hotel', selStay ? `${selStay.name}${hp.unpriced ? ` · ${UNPRICED_TEXT[hp.unpriced]}` : ` · ${hp.nights} night${hp.nights === 1 ? '' : 's'}`}` : 'Choose a hotel', hp.unpriced ? '' : hp.price);
    }
    const cab = flight.cabin || baseCabin(S.brief);
    pick = { what: `${fc.airline}, ${fc.stops.toLowerCase()}${cab !== 'economy' ? `, ${(CABIN_TEXT[cab] || cab).toLowerCase()}` : ''}`, stays: [selStay && !hp.unpriced ? selStay.name : ''], total: selStay && !hp.unpriced ? flight.total + hp.total : null, flights: [flight], parts: { flights: [flight], stays: selStay && !hp.unpriced ? [selStay] : [] } };
    slots = oneCitySlots(flight, fc, cab, selStay, hp, barCard);
  } else {
    const m = st.m;
    const dates = multiCityDates(S.brief);
    const flights = m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i]) || l.flights[0]);
    if (st.step === 'flight') {
      m.legs.forEach((l, i) => {
        const head = l.key === 'home' ? 'Choose your flight home' : `Choose your flight to ${cityName(l.to)}`;
        // CABIN-2: each flight has its own cabin choice; the cards are that cabin's flights.
        body += `<section class="msec mstep" aria-labelledby="mfH${i}"><h3 class="mixh" id="mfH${i}" tabindex="-1">${esc(head)}</h3>
        ${legCabinsHtml(st, i)}
        ${flightBlock(legShown(st, i), flights[i], `mixf${i}`, `mfH${i}`, (f) => inPlansLabels(m.suggestions, 'f', f.id, i), l.key)}</section>`;
      });
      body += '<p class="mnext"><button class="btn sm" type="button" data-step="hotel">Continue to hotels</button></p>';
    } else if (!ONE) {
      body += foldHtml('flight', 1, 'Flights', `${flightsWord(flights)} · ${flights.map((f) => flightCard(f, c).airline).filter((x, i, a) => a.indexOf(x) === i).join(', ')}`, fmtMoney(flights.reduce((t, f) => t + f.total, 0)));
    }
    const stays = [];
    let total = flights.reduce((t, f) => t + f.total, 0);
    const hotelRows = [];
    // Decision #75: each city's "Within your budget" shelf counts the flights and the other city's chosen hotel.
    const chosen = m.cities.map((city, i) => {
      const sel = stayById(st, st.s[i]);
      const pr = sel ? hotelPrice(sel, cityPool(city, cityWindowFor(i, flights, dates, m.between)), c) : { unpriced: 'not_available' };
      return pr.unpriced ? 0 : pr.total;
    });
    const flightsTotal = flights.reduce((t, f) => t + f.total, 0);
    m.cities.forEach((city, i) => {
      const w = cityWindowFor(i, flights, dates, m.between);
      const nights = nightsBetween(w.check_in, w.check_out);
      const pool = cityPool(city, w);
      const winAll = city.stays.filter((s) => s.check_in_date === w.check_in && s.check_out_date === w.check_out);
      const pc = DATA.places.cities[city.city] || {};
      const anchor = pc.anchor || pc.name || cityName(city.city); // the city's anchor, as cityBrief reads it
      const pt = pc.anchor_lat !== undefined ? { name: anchor, lat: pc.anchor_lat, lng: pc.anchor_lng } : null;
      const sel = stayById(st, st.s[i]);
      const hb = hotelBlock(winAll, city.hotels, sel, `mixh${i}`, `mhH${i}`, (s) => inPlansLabels(m.suggestions, 's', s.id, i), (s) => cardOf(s, anchor, cityName(city.city), pt, city.city),
        { anchor, multi: true, spent: flightsTotal + chosen.reduce((t, x, j) => t + (j === i ? 0 : x), 0), part: String(i), shown: st.step === 'hotel' && (!ONE || (st.city || 0) === i), city: city.city });
      const pr = sel ? hotelPrice(sel, pool, c) : { unpriced: 'not_available' };
      hotelRows.push({ city, sel, pr });
      if (i === 0) body += stepDivider(2, 'Hotels');
      // The one page: one city's hotels per step, then on to the next city (Kamal, round 2).
      if (st.step === 'hotel' && (!ONE || (st.city || 0) === i)) {
        const nextCity = ONE && i < m.cities.length - 1 ? m.cities[i + 1] : null;
        body += `<section class="msec mstep" aria-labelledby="mhH${i}"><h3 class="mixh" id="mhH${i}" tabindex="-1">Choose your hotel in ${esc(cityName(city.city))}</h3>
        <p class="small ash mwin">${esc(ONE && pool.length ? stayWindowLine(w.check_in, w.check_out, w.check_in > (i === 0 ? dates.start : dates.change)) : hotelWindowLine(windowText(w.check_in, w.check_out, nights), pool.length, true))}${checkedHtml(hb.checked)}</p>
        ${ONE && i === 0 ? nightsFixHtml(m, flights, dates) : ''}
        ${hb.html}${nextCity ? `<p class="mnext"><button class="btn sm" type="button" data-step="hotel${i + 1}">Continue to the ${esc(cityName(nextCity.city))} hotel</button></p>` : ''}</section>`;
      }
      stays.push(sel && !pr.unpriced ? sel : null);
      total = sel && !pr.unpriced && total !== null ? total + pr.total : null;
    });
    if (st.step !== 'hotel' && !ONE) {
      body += foldHtml('hotel', 2, 'Hotels', hotelRows.map((x) => (x.sel ? x.sel.name : `Choose a hotel in ${cityName(x.city.city)}`)).join(' + '), hotelRows.every((x) => x.sel && !x.pr.unpriced) ? fmtMoney(hotelRows.reduce((t, x) => t + x.pr.total, 0)) : '');
    }
    pick = { what: flightsWord(flights), stays: stays.map((x) => (x ? x.name : '')), total, flights, parts: { flights, stays: stays.filter(Boolean) } };
    slots = twoCitySlots(flights, c, hotelRows, (x) => barCard(x.sel));
  }
  const per = pick.total !== null && n > 1 ? ` · ${fmtMoney(Math.round(pick.total / n))} each` : '';
  // Audit 3: the parts of the open step that can be compared, for the tray above the bar.
  const cmpNames = r.multi
    ? (st.step === 'hotel' ? st.m.cities.map((x, i) => `mixh${i}`) : st.m.legs.map((x, i) => `mixf${i}`))
    : [st.step === 'hotel' ? 'mixh' : 'mixf'];
  const bar = `<div class="mixbar" role="region" aria-label="Your selection">${compareTrayHtml(st, cmpNames)}
    <div class="mixsel ibcap" role="group" aria-label="Your itinerary">${barSlotHtml(slots.flight)}${barSlotHtml(slots.hotel)}</div>
    <p class="mixtot num" aria-live="polite" aria-atomic="true">${pick.total !== null ? `<span class="strong ibtot" aria-hidden="true" data-total="${esc(String(pick.total))}">${esc(fmtMoney(pick.total))}</span><span class="sr">Total ${esc(fmtMoney(pick.total))}</span>${barSubHtml(`<small>for ${esc(String(n))}${esc(per)}${S.sample ? ' · sample data' : ''}</small>${pickCovers(pick)}`, unconfirmedTotalLine(pick.flights))}` : '<small id="mixWhy">Choose a hotel priced for these dates.</small>'}</p>
    <button class="btn" type="button" id="mixReview"${pick.total === null ? ' disabled' : ''}>Review plan →</button>
  </div>`;
  const note = st.note ? `<p class="small info mnote" role="status"><span class="dotnote"></span>${esc(st.note)}</p>` : '';
  // Same picks on a repeat search: one quiet line when every earlier Recommended kept its place.
  const same = r.sticky && r.sticky.held ? '<p class="small ash msame">Same picks as your last search.</p>' : '';
  // The one page: no suggested-pairs row (the steps lead); a slim progress bar instead of the step list.
  if (ONE) return opMixWords(`<div class="mix opmix" id="mix">${note}${same}${body}</div>${bar}`, st);
  return `<div class="mix" id="mix">${note}${same}${sugs}${stepsHtml(st, r.multi)}${body}</div>${bar}`;
}

/**
 * Tests only (node, no DOM, no calls): the Plans mix as HTML for a result, after setup(st) opens a
 * step or a list. Runs the same mixHtml the page runs, so a broken path fails a test, not a traveler.
 */
export function mixTestHtml(data, brief, result, setup) {
  DATA = data;
  S.config = data.config;
  S.sample = true;
  S.brief = brief;
  S.result = result;
  S.mix = null;
  const st = mixState();
  // Roadmap #18: setup may restore a kept place or a shared pick, as Back, refresh or a link would.
  if (setup) setup(st, { applyPick: (p) => applyPick(st, p), applyView: (p) => applyView(st, p) });
  return mixHtml();
}

/**
 * Decision #100 (UX-1 H5): the first city's step says plainly when the flight out cuts the nights asked short
 * ("You asked for 4 nights in Lisbon; you land Sun Feb 21, so it has 3.") and offers the fix in one tap: fly out
 * that many days earlier, for the nights asked in each city. A new search, so it runs only on the traveler's own
 * tap (data-paid: the chat proposes it and waits for a typed yes).
 */
function nightsFixHtml(m, flights, dates) {
  const b = S.brief;
  if (!dates || !isMultiCity(b) || (b.own_stays && b.own_stays.length)) return ''; // P5: no split fix around their own place
  const tn = twoCityNights(b, m.cities.map((c, i) => cityWindowFor(i, flights, dates, m.between)), flights[0]);
  if (!tn.fix) return '';
  const names = b.cities.map((c) => cityName(c.value));
  const [a, z] = tn.cities;
  return `<p class="small mnfix">${esc(shortWords(names[0], a.asked, a.nights))} <button class="ul" type="button" data-nightsfix="${esc(String(tn.fix.days))}" data-paid="a new search">${esc(tn.fix.words)}</button><span class="ash"> for ${esc(`${a.asked} in ${names[0]} and ${z.asked} in ${names[1]}`)} (a new search).</span></p>`;
}

/** The fix's search: the same trip flying out earlier, the split counting the travel days (nights.js leaveEarlierBrief). */
function searchLeaveEarlier(days) {
  if (!S.brief || !isMultiCity(S.brief) || !(days > 0)) return;
  S.brief = finishBrief(leaveEarlierBrief(S.brief, days), DATA.places);
  S.undo = [];
  startSearch();
}

// ---- UX-1 (M1): the traveler's picks survive a new search ------------------------------------------------
// "make it 5 nights" → yes reset Air Canada and Hotel Rua Nova to the cheapest pair, with no word. Now the picks the
// traveler made (a card they chose, by tap or in words) go with the new search; when the same flight or hotel
// comes back they stay chosen, and the chat says once which were kept and which changed and why. No call.

/**
 * A flight's identity across searches: per direction its flight numbers (the same flights on other dates match),
 * else its airline and times of day. '' when it has no directions.
 */
export function flightSameKey(f) {
  if (!f || !Array.isArray(f.directions) || !f.directions.length) return '';
  return f.directions.map((d) => {
    const segs = Array.isArray(d.segments) ? d.segments : [];
    const nos = segs.map((s) => (s && typeof s.flight_no === 'string' && s.flight_no !== 'missing' ? s.flight_no.replace(/\s+/g, '') : '')).filter(Boolean);
    if (segs.length && nos.length === segs.length) return nos.join('+');
    return `${String(f.airline || '')}@${String(d.dep || '').slice(11, 16)}>${String(d.arr || '').slice(11, 16)}`;
  }).join('|');
}
const hotelSameKey = (s) => (s && s.hotel_id && s.hotel_id !== 'missing' ? `h:${s.source || ''}:${s.hotel_id}` : `n:${String((s && s.name) || '').trim().toLowerCase()}`);

/** The trip's places, so picks go only with a new search of the same trip (other dates, nights, cabin…). */
const routeKey = (b) => (b && b.origin ? `${b.origin.value}>${isMultiCity(b) ? b.cities.map((c) => c.value).join('+') : b.destination.value}` : '');

/** Before a new search of the trip on screen: the picks the traveler made, to look for in the new results. */
function opCarryPicks() {
  const r = S.result;
  const st = r && S.mix && S.mix.for === r ? S.mix : null;
  if (!ONE || !st || !r.plans.length) return;
  OP.carry = null;
  const c = ctx();
  const mine = (id, def) => Boolean(id) && (id !== def || OP.pickedRefs.has(String(id)));
  const fl = (f) => ({ key: flightSameKey(f), name: flightCard(f, c).airline });
  const ht = (s) => ({ key: hotelSameKey(s), name: s.name });
  const out = { multi: Boolean(r.multi), route: routeKey(S.brief), flights: [], hotels: [] };
  if (!r.multi) {
    const f = cabinAll(st).find((x) => x.id === st.f);
    const h = stayById(st, st.s);
    if (f && mine(st.f, st.m.pick.flightId)) out.flights[0] = fl(f);
    if (h && mine(st.s, st.m.pick.stayId)) out.hotels[0] = ht(h);
  } else {
    st.m.legs.forEach((l, i) => { const f = legAll(l).find((x) => x.id === st.f[i]); if (f && mine(st.f[i], st.m.pick.flightIds[i])) out.flights[i] = fl(f); });
    st.m.cities.forEach((city, i) => { const h = stayById(st, st.s[i]); if (h && mine(st.s[i], st.m.pick.stayIds[i])) out.hotels[i] = ht(h); });
  }
  if (out.flights.some(Boolean) || out.hotels.some(Boolean)) OP.carry = out;
}

/**
 * The new results are in (opSearchEnded): choose the carried picks where they came back (flights first, then each
 * hotel for the dates the chosen flights give). → the chat's one line ("Kept your picks: …"), or '' with nothing carried.
 */
function opApplyCarry() {
  const k = OP.carry;
  OP.carry = null;
  const r = S.result;
  if (!k || !r || !r.plans.length || Boolean(r.multi) !== k.multi || routeKey(S.brief) !== k.route) return '';
  const st = mixState();
  const c = ctx();
  const kept = [];
  const lost = [];
  const pickFlight = (want, list, set) => {
    if (!want) return;
    const f = list.find((x) => flightChoosable(x) && flightSameKey(x) === want.key);
    if (f) { set(f.id); kept.push(want.name); OP.keepRefs.add(String(f.id)); } else lost.push({ name: want.name, why: 'isn\'t offered for the new dates' });
  };
  const hotelSteps = opSteps().filter((x) => x.id.startsWith('hotel:')).map((x) => x.id);
  const pickHotel = (want, pool, w, set, step) => {
    if (!want) return;
    const s = pool.find((x) => hotelSameKey(x) === want.key && !hotelPrice(x, pool, c).unpriced);
    const when = w ? fmtDateRange(w.check_in, w.check_out) : 'the new dates';
    if (s) { set(s.id); kept.push(want.name); OP.keepRefs.add(String(s.id)); if (OP.seenSeed && OP.seenSeed.run === S.runId && step) OP.seenSeed.steps.push(step); } else lost.push({ name: want.name, why: `has no room priced for ${when}` });
  };
  if (!r.multi) {
    pickFlight(k.flights[0], cabinAll(st), (id) => { st.f = id; });
    const f = cabinAll(st).find((x) => x.id === st.f) || r.plans[0].flight;
    pickHotel(k.hotels[0], st.m.staysFor(f) || [], f.stay_window, (id) => { st.s = id; }, hotelSteps[0]);
  } else {
    const dates = multiCityDates(S.brief);
    st.m.legs.forEach((l, i) => pickFlight(k.flights[i], legAll(l), (id) => { st.f[i] = id; }));
    const flights = st.m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i]) || l.flights[0]);
    st.m.cities.forEach((city, i) => { const w = dates ? cityWindowFor(i, flights, dates, st.m.between) : null; pickHotel(k.hotels[i], w ? cityPool(city, w) : [], w, (id) => { st.s[i] = id; }, hotelSteps[i]); });
  }
  return carryWords(kept, lost);
}

/** The chat's one line after a new search: which picks were kept, which changed and why. */
export function carryWords(kept, lost) {
  const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const a = kept.length ? `I kept your pick${kept.length === 1 ? '' : 's'}: ${list(kept)}.` : '';
  const b = lost.map((x) => `${x.name} ${x.why}, so the best match is picked instead.`).join(' ');
  return [a, b, lost.length ? 'You can choose any other in its step.' : ''].filter(Boolean).join(' ');
}

/**
 * Roadmap #3: at most 2 calm lines under the flights: cheaper dates ±2 days (cached
 * fares, never a plan total). Economy shown, 1 city, and only for this search.
 */
function nearbyHtml(st) {
  if (!S.nearby || !S.result || S.result.multi) return '';
  const lines = nearbyLines(S.nearby, S.brief, st.cabin || baseCabin(S.brief));
  if (!lines.length) return '';
  const rows = lines.map((l) => `<li class="mnear"><p class="mneart">${esc(l.text)}</p><p class="small ash">${esc(l.sub)}</p>
    <button class="btn sm ghost" type="button" data-paid="a new search" data-nearby="${esc(`${l.start}|${l.end}`)}" aria-label="${esc(l.aria)}">Search these dates</button></li>`).join('');
  return `<section class="mnears" aria-labelledby="mnH"><h4 class="mshh" id="mnH">Nearby dates</h4><ul class="mnearl">${rows}</ul></section>`;
}

/**
 * Tests only: draw one screen the way the page does, through route() and its wiring, in the
 * `document` the test installed (tests/fake-dom.js). state is merged into S (a result, brief,
 * runId …), so a Plan link opens without a search. Returns #app's markup.
 */
export function routeTestHtml(env, hash, state = {}) {
  DATA = env.data;
  BACKEND = env.backend;
  ONE = env.onePage === true;
  S.config = DATA.config;
  S.sample = BACKEND.sample;
  Object.assign(S, { swaps: {}, bookOpen: false, routeName: null }, state);
  location.hash = hash;
  route();
  return app().innerHTML;
}

/** Mix-and-match markup with nearby dates already in (tests: the "nearby" event's copy and wiring). */
export function mixTestHtmlNearby(data, brief, result, nearby, setup) {
  S.nearby = nearby;
  try { return mixTestHtml(data, brief, result, setup); } finally { S.nearby = null; }
}

/** Tests only: the compare dialog's panel for part `name` after mixTestHtml drew the page ('' when not two). */
export function compareTestHtml(data, brief, result, setup, name) {
  mixTestHtml(data, brief, result, setup);
  const x = CMP_MODELS.get(name);
  return x ? comparePanelHtml(name, x.model, x.selId) : '';
}

// ---- Roadmap #27: shift a night, keep the flights ------------------------------------------
// On a 2-city trip a stepper moves one night between the cities. A tick only changes the
// split shown as pending (no call); "Update hotels and the hop flight" asks the backend
// (POST /api/split: at most 1 Ignav call for the hop, none for train/bus or on my own, plus the
// two cities' stay windows). The answer is a run of its own: its link carries the split, Back
// returns to the run before it, and the flights out and home the traveler chose stay chosen.

/** May the page move a night: a 2-city run with an id, and a backend that can (live prices on, or the prototype). */
const canShiftSplit = () => Boolean(BACKEND && BACKEND.shiftSplit && S.runId && (!S.sample || BACKEND.runsInTab));

/** Show `nights` as the pending split, when it is a valid other split of this trip; the split on screen clears it. */
function setPendingSplit(st, nights) {
  const now = currentSplit(S.brief);
  if (!now || !validSplit(nights, now[0] + now[1])) return;
  st.split.pend = sameSplit(nights, now) ? null : [...nights];
  st.split.status = 'idle';
  st.split.msg = null;
}

/** The split control above the steps: "Lisbon 4 nights · Porto 3", − / +, and Update once it moved. */
function splitHtml(st) {
  const b = S.brief;
  const now = currentSplit(b);
  const dates = multiCityDates(b);
  if (!st.split || !now || !dates || now[0] + now[1] < 2 || !canShiftSplit()) return '';
  const sp = st.split;
  const shown = sp.pend || now;
  const names = b.cities.map((c) => cityName(c.value));
  const busy = sp.status === 'loading';
  const less = stepSplit(shown, -1);
  const more = stepSplit(shown, 1);
  const fly = b.between && b.between[0] && b.between[0].mode === 'flight';
  const searched = searchedSplit(b);
  const shd = multiCityDates(splitBrief(b, shown));
  const daysLine = `${names[0]} ${fmtDateRange(shd.start, shd.change)} · ${names[1]} ${fmtDateRange(shd.change, shd.end)}. Your flights out and home stay the same.`;
  const toSearched = sp.pend && sameSplit(sp.pend, searched);
  const goText = toSearched ? `Show the plans for ${splitShort(searched)}` : fly ? 'Update hotels and the hop flight' : 'Update hotels';
  const what = toSearched ? 'These are the plans you searched, so nothing new is looked up.'
    : `Updating looks up hotels in both cities for these nights${fly ? ` and the ${names[0]} → ${names[1]} flight on ${fmtShortDate(shd.change)}` : ''}.`;
  const pend = sp.pend ? `<div class="msplitp" role="status">
      <p class="small">The plans below are still for ${esc(splitShort(now))}. ${esc(what)}</p>
      <p class="msplita"><button class="btn sm" type="button" data-splitgo data-paid="a new price check for the new split"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? 'Updating…' : esc(goText)}</button>${busy ? '' : `<button class="ul" type="button" data-splitundo>Keep ${esc(splitShort(now))}</button>`}</p>
      ${sp.msg ? `<p class="small msplite">${esc(sp.msg)}</p>` : ''}
    </div>` : '';
  // The searched split (Claude's reading, or the traveler's answer) stays in view, one tap away.
  const by = b.cities[0].base_mark === 'read' ? 'Claude read' : 'You searched';
  const own = !sameSplit(now, searched) && !sp.pend
    ? `<p class="small ash msplitw"><span class="msplitmark">You set it</span> ${esc(`${by} ${names[0]} ${searched[0]} · ${names[1]} ${searched[1]}.`)} <button class="ul" type="button" data-splitback>Back to ${esc(splitShort(searched))}</button></p>` : '';
  return `<section class="msplit" aria-labelledby="msplitH"${busy ? ' aria-busy="true"' : ''}>
    <div class="msplitrow">
      <h3 class="msplith" id="msplitH">Nights in each city</h3>
      <div class="msplitstep" role="group" aria-labelledby="msplitH" data-splitgroup>
        <button class="msplitb" type="button" data-split="-1" aria-label="${esc(`One night less in ${names[0]}, one more in ${names[1]}`)}"${!less || busy ? ' disabled' : ''}><span aria-hidden="true">−</span></button>
        <output class="msplitv num">${esc(splitText(shown, names))}</output>
        <button class="msplitb" type="button" data-split="1" aria-label="${esc(`One night more in ${names[0]}, one less in ${names[1]}`)}"${!more || busy ? ' disabled' : ''}><span aria-hidden="true">+</span></button>
      </div>
    </div>
    <p class="small ash msplitd">${esc(daysLine)}</p>
    ${own}${pend}
  </section>`;
}

function wireSplit(box, st) {
  const tick = (d) => {
    if (!st.split || st.split.status === 'loading') return;
    const next = stepSplit(st.split.pend || currentSplit(S.brief), d);
    if (!next) return;
    setPendingSplit(st, next);
    // Focus stays on the button pressed; at a bound (now disabled) it moves to the other one.
    redrawMix(`[data-split="${d}"]`);
    const same = document.querySelector(`#mixWrap [data-split="${d}"]`);
    const other = document.querySelector(`#mixWrap [data-split="${-d}"]`);
    if (same && same.disabled && other) other.focus({ preventScroll: true });
    announce(splitText(next, S.brief.cities.map((c) => cityName(c.value))));
  };
  box.querySelectorAll('[data-split]').forEach((b) => b.addEventListener('click', () => tick(Number(b.dataset.split))));
  // Keyboard: the arrow keys move a night while focus is on the stepper (the buttons also work with Enter and Space).
  const g = box.querySelector('[data-splitgroup]');
  if (g) g.addEventListener('keydown', (ev) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
    if (!d) return;
    ev.preventDefault();
    tick(d);
  });
  const go = box.querySelector('[data-splitgo]');
  if (go) go.addEventListener('click', () => updateSplit(st));
  const undo = box.querySelector('[data-splitundo]');
  if (undo) undo.addEventListener('click', () => { setPendingSplit(st, currentSplit(S.brief)); redrawMix('[data-split="1"]'); announce(`Kept ${splitText(currentSplit(S.brief), S.brief.cities.map((c) => cityName(c.value)))}.`); });
  const back = box.querySelector('[data-splitback]');
  if (back) back.addEventListener('click', () => { setPendingSplit(st, searchedSplit(S.brief)); redrawMix('[data-splitgo]'); });
}

/** "Update": one backend call, then the new run on screen with the traveler's flights out and home kept. */
async function updateSplit(st) {
  const sp = st.split;
  if (!sp || !sp.pend || sp.status === 'loading' || !canShiftSplit()) return;
  const want = sp.pend;
  const runId = S.runId;
  const names = S.brief.cities.map((c) => cityName(c.value));
  sp.status = 'loading';
  sp.msg = null;
  redrawMix('[data-splitgo]');
  announce(`Updating the plans for ${splitText(want, names)}.`);
  const res = await BACKEND.shiftSplit(runId, want, { f: [st.f[0], st.f[st.f.length - 1]] });
  if (S.mix !== st || S.runId !== runId) return; // the page moved on
  if (!res.ok) {
    sp.status = 'error';
    sp.msg = localResets(res.message || "Couldn't update the plans for these nights. Try again");
    redrawMix('[data-splitgo]');
    announce(sp.msg);
    return;
  }
  // Back to this run shows it as it is (its place is kept without the pending split).
  const prev = { f: [...st.f], hotels: st.s.map((id) => { const x = stayById(st, id); return x ? { id: x.id, hotel_id: x.hotel_id, source: x.source } : null; }) };
  sp.pend = null;
  sp.status = 'idle';
  savePlace({ scroll: true });
  const run = res.run;
  S.brief = run.brief;
  S.result = run.result;
  S.runId = run.id;
  S.checkedAt = run.checked_at;
  S.sample = run.sample;
  S.now = Date.now();
  S.swaps = {};
  S.nearby = null;
  S.priceChange = null;
  S.mix = null;
  // A new history entry (no hashchange: the page is drawn here), so Back returns to the run before.
  try { history.pushState(history.state, '', plansHash(run.id)); } catch { /* the address keeps the old link; the page is right */ }
  const nst = mixState();
  nst.step = st.step;
  if (st.views) nst.views = { ...st.views };
  const keep = keptPick(prev, S.result);
  if (keep) {
    keep.f.forEach((id, i) => { if (id) nst.f[i] = id; });
    keep.s.forEach((id, i) => { if (id) nst.s[i] = id; });
  }
  noteTrip(); // roadmap #10: the shifted trip has its own row in Your trips
  renderPlans();
  const el = document.querySelector('#mixWrap [data-split="1"]:not([disabled]), #mixWrap [data-split="-1"]');
  if (el) el.focus({ preventScroll: true });
  const calls = run.calls || {};
  announce(`Updated: ${splitText(currentSplit(S.brief), names)}. Your flights out and home are the same.${run.same ? '' : calls.ignav ? ' The flight between the cities and the hotels are new.' : ' The hotels are new.'}`);
}

/** Tests only: the 2-city mix with a backend that can move a night (no call is made by drawing). */
export function splitTestHtml(data, brief, result, setup, backend = { shiftSplit: async () => ({ ok: false }), runsInTab: true }) {
  const was = { b: BACKEND, id: S.runId };
  BACKEND = backend;
  S.runId = 'run-split-test';
  try { return mixTestHtml(data, brief, result, setup); } finally { BACKEND = was.b; S.runId = was.id; }
}

/** 2 cities: every flight a leg's search found (the cards' list first). */
function legBase(l) {
  const all = [...l.flights, ...(l.all || [])];
  return all.filter((f, i) => f && all.findIndex((x) => x && x.id === f.id) === i);
}

/** 2 cities: every flight the leg has, CABIN-2's cabins loaded on tap too (their ids are cabin-prefixed, never alike). */
function legAll(l) {
  const map = S.cabins.runId === S.runId ? S.cabins.map : {}; // read only: never resets another run's cabins
  const loaded = Object.keys(map).filter((k) => k.startsWith(`${l.key}|`) && map[k].status === 'ready').flatMap((k) => map[k].flights || []);
  return loaded.length ? [...legBase(l), ...loaded.filter((f) => !legBase(l).some((x) => x.id === f.id))] : legBase(l);
}

/** Re-draw the mix after a choice; focus stays on the control that changed. */
function redrawMix(focusSel) {
  const box = document.getElementById('mixWrap');
  if (!box) return;
  // One page (Kamal, round 3): nothing the traveler clicks moves the page. The box keeps its height while
  // the new cards (and their photos) lay out, and the control clicked stays where it was on screen.
  const keep = ONE ? opKeepPlace(box, focusSel) : null;
  box.innerHTML = mixHtml();
  wireMix();
  const el = focusSel && box.querySelector(focusSel);
  if (el) el.focus({ preventScroll: true });
  if (keep) keep();
  savePlace({ scroll: true }); // roadmap #18
  // UX-1: a pick can change the hotel nights (the summary says them, #100) and whether the plan can be reached
  // (the steps bar opens it): both follow the picks at once.
  if (ONE) { opDrawSummary(); opShowProgress(); }
}

/**
 * Roadmap #13: an update in place (the late area notes) keeps what the traveler is reading
 * still: the first card or row at the top of the screen stays where it was.
 */
function mixFocusSelector(el) {
  if (el.matches('input[name]')) return `input[name="${CSS.escape(el.name)}"][value="${CSS.escape(el.value)}"]`;
  // CABIN-2: a cabin of one flight among several (2 cities).
  if (el.hasAttribute('data-cabin') && el.hasAttribute('data-cableg')) return `[data-cabin="${CSS.escape(el.getAttribute('data-cabin'))}"][data-cableg="${CSS.escape(el.getAttribute('data-cableg'))}"]`;
  const a = ['data-gfold', 'data-cabin', 'data-all', 'data-sort', 'data-filt', 'data-step', 'data-sug', 'data-photo', 'data-more', 'data-cmp', 'data-cmpuse', 'data-cmpclear', 'data-cmpopen', 'data-shelfall', 'data-cat', 'data-catmore', 'data-star', 'data-shelfoff', 'data-hview', 'data-hmpin', 'data-split', 'data-splitgo', 'data-splitundo', 'data-splitback', 'id'].find((x) => el.hasAttribute(x));
  return a ? `[${a}="${CSS.escape(el.getAttribute(a))}"]` : null;
}
function readingAnchor() {
  const box = document.getElementById('mixWrap');
  if (!box) return null;
  const els = [...box.querySelectorAll('.mcard, .mrow, .mfold, .mixh')];
  const i = els.findIndex((el) => el.getBoundingClientRect().bottom > 0);
  return i < 0 ? null : { i, top: els[i].getBoundingClientRect().top };
}
function keepReadingAnchor(a) {
  const box = a && document.getElementById('mixWrap');
  const el = box && box.querySelectorAll('.mcard, .mrow, .mfold, .mixh')[a.i];
  if (!el) return;
  const d = el.getBoundingClientRect().top - a.top;
  if (Math.abs(d) >= 1) window.scrollBy(0, d);
}

/** Roadmap #13: content that replaces placeholder shapes fades in (≤ 200 ms; none with reduced motion). */
function fadeIn(el) {
  if (!el || reducedMotion()) return;
  el.classList.add('appear', 'pre');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('pre')));
  setTimeout(() => el.classList.remove('appear'), 260);
}

/** Open a step (Change, Continue, or a flight tapped): the other folds; its heading takes focus and scrolls into view. */
function openStep(st, step) {
  if (ONE) { opGoToStep(step); return; }
  st.step = step;
  redrawMix();
  const box = document.getElementById('mixWrap');
  const h = box && box.querySelector(`.mstep:not(.folded) .mixh`);
  if (!h) return;
  h.focus({ preventScroll: true });
  const sec = h.closest('.mstep');
  sec.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

function wireMix() {
  const box = document.getElementById('mixWrap');
  if (!box) return;
  const st = mixState();
  box.querySelectorAll('[data-seats]').forEach((b) => b.addEventListener('click', () => {
    S.brief = setBriefField(S.brief, 'pref:seats', b.dataset.seats, DATA.places);
    redrawMix(`[data-seats="${b.dataset.seats}"]`);
  }));
  // A flight tapped with a pointer moves on to the hotel; arrow keys only move the choice (keyboard users: Continue).
  box.querySelectorAll('.mflights, .frow').forEach((el) => el.addEventListener('pointerdown', () => { st.ptr = Date.now(); }));
  box.querySelectorAll('.mradio').forEach((inp) => inp.addEventListener('change', () => {
    const m = /^mix([fh])(\d?)(_all|_s\d)?$/.exec(inp.name); // _s0 …: a hotel shelf (decision #75)
    const part = m[1] === 'f' ? 'f' : 's';
    st.note = null; // the traveler chose: a restore note has done its job
    if (ONE) OP.pickedRefs.add(inp.value); // approved item 6: their own pick is never folded
    if (m[2] === '') st[part] = inp.value; else st[part][Number(m[2])] = inp.value;
    // UX-2 (H10): on the one page a tap chooses and stays; the bar's button moves on (the step it names is one not seen yet).
    if (!ONE && part === 'f' && !S.result.multi && st.ptr && Date.now() - st.ptr < 1500) {
      st.ptr = 0;
      const f = cabinAll(st).find((x) => x.id === inp.value);
      openStep(st, 'hotel');
      if (f) announce(`Flight ${fmtMoney(f.total)} chosen. Now choose your hotel.`);
      return;
    }
    redrawMix(`input[name="${inp.name}"][value="${CSS.escape(inp.value)}"]`);
  }));
  box.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => openStep(st, b.dataset.step)));
  // Approved item 6: a folded group opens in place (its cards rise in) or folds again; the fold stays where it was.
  box.querySelectorAll('[data-gfold]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.gfold;
    const opening = !OP.gopen.has(k);
    if (opening) OP.gopen.add(k); else OP.gopen.delete(k);
    redrawMix(`[data-gfold="${CSS.escape(k)}"]`);
    const g = opening ? [...box.querySelectorAll('[data-group]')].find((x) => x.dataset.group === k) : null;
    if (g) g.querySelectorAll('.mcard').forEach((c, i) => calmRise(c, { y: 6, delay: Math.min(i, 4) * 30 }));
  }));
  // Roadmap #3: a new (paid) search only on this tap.
  box.querySelectorAll('[data-nearby]').forEach((b) => b.addEventListener('click', () => {
    const [start, end] = b.dataset.nearby.split('|');
    searchNearby(start, end);
  }));
  // Decision #100: the nights fix (fly out earlier for the nights asked): a new search, only on this tap.
  box.querySelectorAll('[data-nightsfix]').forEach((b) => b.addEventListener('click', () => searchLeaveEarlier(Number(b.dataset.nightsfix))));
  box.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => {
    const ls = listState(st, b.dataset.all);
    ls.open = !ls.open;
    if (ls.open) ls.shelf = null; // the full list; a shelf's own "See all" filters it
    redrawMix(`[data-all="${CSS.escape(b.dataset.all)}"]`);
  }));
  box.querySelectorAll('[data-sort]').forEach((sel) => sel.addEventListener('change', () => {
    const ls = listState(st, sel.dataset.sort);
    ls.sort = sel.value;
    ls.shown = LIST_STEP;
    redrawMix(`[data-sort="${CSS.escape(sel.dataset.sort)}"]`);
  }));
  box.querySelectorAll('[data-filt]').forEach((b) => b.addEventListener('click', () => {
    const [name, k] = b.dataset.filt.split(':');
    const ls = listState(st, name);
    ls.filters = ls.filters.includes(k) ? ls.filters.filter((x) => x !== k) : [...ls.filters, k];
    ls.shown = LIST_STEP;
    redrawMix(`[data-filt="${CSS.escape(b.dataset.filt)}"]`);
  }));
  box.querySelectorAll('[data-clearf]').forEach((b) => b.addEventListener('click', () => {
    listState(st, b.dataset.clearf).filters = [];
    redrawMix(`[data-all="${CSS.escape(b.dataset.clearf)}"]`);
  }));
  box.querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => {
    const ls = listState(st, b.dataset.more);
    const from = ls.shown;
    ls.shown += LIST_STEP;
    redrawMix(`#${CSS.escape(b.dataset.more)}_list [data-i="${from}"] .mradio:not([disabled]), #${CSS.escape(b.dataset.more)}_list .mlmore`);
  }));
  wireCategories(box, st);
  wireHotelMap(box, st);
  // Roadmap #17 + audit 3: Compare ticks (2 per part); the tray opens the side-by-side; Clear.
  box.querySelectorAll('[data-cmp]').forEach((b) => b.addEventListener('click', (ev) => {
    st.ptr = 0;
    const [name, , ...rest] = b.dataset.cmp.split('|');
    const id = rest.join('|');
    const kind = name.startsWith('mixf') ? 'flights' : 'hotels';
    const list = cmpOf(st, name);
    if (list.includes(id)) st.cmp[name] = list.filter((x) => x !== id);
    else if (list.length >= COMPARE_MAX) { ev.preventDefault(); announce(`You can compare two ${kind} at a time. Clear one first.`); return; } else st.cmp[name] = [...list, id];
    redrawMix(`[data-cmp="${CSS.escape(b.dataset.cmp)}"]`);
    // Kamal: "how does compare work? I don't see anything happening." The second tick opens the comparison at once.
    if (st.cmp[name].length === COMPARE_MAX) openCompare(name, box.querySelector(`[data-cmp="${CSS.escape(b.dataset.cmp)}"]`) || b);
  }));
  box.querySelectorAll('[data-cmpopen]').forEach((b) => b.addEventListener('click', () => openCompare(b.dataset.cmpopen, b)));
  box.querySelectorAll('[data-cmpclear]').forEach((b) => b.addEventListener('click', () => clearCompare(st, b.dataset.cmpclear)));
  // Audit 6: the whole card is the hit area (its links, buttons and ticks keep their own job).
  box.querySelectorAll('.mcard').forEach((cd) => cd.addEventListener('click', (ev) => {
    if (ev.target.closest('a, button, input, label, select')) return;
    const r = cd.querySelector('.mradio');
    if (r && !r.disabled && !r.checked) r.click();
  }));
  box.querySelectorAll('[data-sug]').forEach((btn) => btn.addEventListener('click', () => {
    const sg = st.m.suggestions.find((x) => x.key === btn.dataset.sug);
    st.note = null;
    if (S.result.multi) { st.f = [...sg.flightIds]; st.s = [...sg.stayIds]; } else {
      // Decision #73: a suggested pair shows its flight's cabin (the Better cabin plan's, or the search's).
      const pf = (S.result.plans.find((p) => p.key === sg.key) || {}).flight;
      st.cabin = (pf && pf.cabin) || baseCabin(S.brief);
      st.pending = null;
      st.msg = null;
      st.f = sg.flightId; st.s = sg.stayId;
    }
    redrawMix(`[data-sug="${CSS.escape(sg.key)}"]`);
    announce(`${sg.label} selected. Total ${fmtMoney(sg.total)}.`);
  }));
  const rv = document.getElementById('mixReview');
  // UX-1 (H2): on the one page the bar's button is the next step until the last one, then the plan.
  if (rv) rv.addEventListener('click', () => (rv.dataset.opnext ? openStep(st, rv.dataset.opnext) : reviewMix()));
  // Roadmap #26: a bar slot opens its step and focuses its heading.
  box.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => openStep(st, b.dataset.slot)));
  animateBar(st, box);
  if (st.step === 'flight') wireCabins(box, st); // CABIN-2: 2-city trips have one cabin control per flight
  if (S.result.multi) wireSplit(box, st);
  wirePhotos(box);
  wireCardFacts(box); // HOTEL-2
  wireStrips(box);
  watchCardDetails(box);
}

/**
 * The map-first hotel step: the Grid · Map toggle; a row hovered or focused lifts its pin; a pin
 * (or a hotel in an opened group) chooses that hotel and brings its row into view; a group opens
 * and closes on tap (Escape closes it).
 */
function wireHotelMap(box, st) {
  box.querySelectorAll('[data-hview]').forEach((b) => b.addEventListener('click', () => {
    const [name, v] = b.dataset.hview.split('|');
    if (hotelView(st, name) === v) return;
    if (!st.views) st.views = {};
    st.views[name] = v;
    redrawMix(`[data-hview="${CSS.escape(b.dataset.hview)}"]`);
    announce(v === 'map' ? 'Showing the hotels on a map.' : 'Showing the hotels as a grid.');
  }));
  box.querySelectorAll('[data-hmrow]').forEach((row) => {
    const wrap = row.closest('.hmv');
    const sel = `.hmg[data-hmids~="${CSS.escape(row.dataset.hmrow)}"]`;
    const lift = (on) => wrap.querySelectorAll(sel).forEach((g) => g.classList.toggle('lift', on));
    row.addEventListener('pointerenter', () => lift(true));
    row.addEventListener('pointerleave', () => lift(row.contains(document.activeElement)));
    row.addEventListener('focusin', () => lift(true));
    row.addEventListener('focusout', () => lift(false));
  });
  box.querySelectorAll('[data-hmpin]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.hmpin;
    const [name, ...rest] = key.split('|');
    const id = rest.join('|');
    const m = /^mixh(\d?)$/.exec(name);
    const radio = [...b.closest('.hmv').querySelectorAll('.hmlist .mradio')].find((r) => r.value === id);
    if (m && radio && !radio.disabled && !radio.checked) {
      st.note = null;
      if (m[1] === '') st.s = id; else st.s[Number(m[1])] = id;
      redrawMix(null);
      // Focus stays on the pin in the box on screen (or on its group, now closed).
      const seen = (x) => x.offsetParent !== null;
      const pin = [...document.querySelectorAll(`#mixWrap [data-hmpin="${CSS.escape(key)}"]`)].find(seen)
        || [...document.querySelectorAll(`#mixWrap .hmg[data-hmids~="${CSS.escape(id)}"] .hmgrp`)].find(seen);
      if (pin) pin.focus({ preventScroll: true });
      const nm = radio.closest('.hmrow').querySelector('.hmname');
      announce(`${nm ? nm.textContent : 'Hotel'} chosen.`);
    }
    const row = document.querySelector(`#mixWrap .hmrow[data-hmrow="${CSS.escape(id)}"]`);
    if (row) row.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }));
  box.querySelectorAll('[data-hmgrp]').forEach((b) => {
    const g = b.closest('.hmg');
    const panel = g.querySelector('.hmgl');
    const set = (open) => { b.setAttribute('aria-expanded', String(open)); panel.hidden = !open; g.classList.toggle('open', open); };
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') !== 'true';
      set(open);
      // Roadmap #21: an opened group takes focus to its first hotel; Tab cycles inside it until Esc.
      if (open) { const first = panel.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
    });
    g.addEventListener('keydown', (ev) => {
      if (b.getAttribute('aria-expanded') !== 'true') return;
      if (ev.key === 'Tab') { trapTab(g, ev); return; }
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      set(false);
      b.focus();
    });
  });
}

/**
 * Decision #80: the category chips. A tap (or an arrow, Home, End) shows that category in the one grid;
 * the page doesn't move (the chip row stays where it was on screen) and the grid fades in (none with
 * reduced motion). "Show 6 more" adds the next six; "See all N in this category" opens the list filtered.
 */
function wireCategories(box, st) {
  const show = (name, key, focus) => {
    const cs = catState(st, name);
    const row = box.querySelector(`[data-cats="${CSS.escape(name)}"]`);
    const top = row ? row.getBoundingClientRect().top : null;
    const sx = row ? row.scrollLeft : 0;
    if (cs.key !== key) { cs.key = key; cs.shown = CATEGORY_STEP; }
    redrawMix(focus ? `[data-cat="${CSS.escape(`${name}|${key}`)}"]` : null);
    const row2 = document.querySelector(`#mixWrap [data-cats="${CSS.escape(name)}"]`);
    if (!row2) return;
    row2.scrollLeft = sx;
    const chip = row2.querySelector('[aria-selected="true"]');
    if (chip && (chip.offsetLeft < row2.scrollLeft || chip.offsetLeft + chip.offsetWidth > row2.scrollLeft + row2.clientWidth)) row2.scrollLeft = Math.max(0, chip.offsetLeft - 16);
    if (top !== null) { const d = row2.getBoundingClientRect().top - top; if (Math.abs(d) >= 1) window.scrollBy(0, d); }
    fadeIn(document.getElementById(`${name}_catp`));
    const x = chip ? chip.textContent.replace(/\s+/g, ' ').trim() : '';
    if (x) announce(`${x.replace(' · ', ', ')} hotels.`);
  };
  box.querySelectorAll('[data-cats]').forEach((row) => {
    const tabs = [...row.querySelectorAll('[data-cat]')];
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => { const [name, key] = t.dataset.cat.split('|'); show(name, key, true); });
      t.addEventListener('keydown', (ev) => {
        const k = ev.key;
        const to = k === 'ArrowRight' ? (i + 1) % tabs.length : k === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : k === 'Home' ? 0 : k === 'End' ? tabs.length - 1 : -1;
        if (to < 0) return;
        ev.preventDefault();
        const [name, key] = tabs[to].dataset.cat.split('|');
        show(name, key, true);
      });
    });
  });
  box.querySelectorAll('[data-catmore]').forEach((b) => b.addEventListener('click', () => {
    const name = b.dataset.catmore;
    const cs = catState(st, name);
    const from = cs.shown;
    cs.shown += CATEGORY_STEP;
    redrawMix(`#${CSS.escape(name)}_catp .mcard:nth-child(${from + 1}) .mradio, [data-catmore="${CSS.escape(name)}"]`);
  }));
  box.querySelectorAll('[data-shelfall]').forEach((b) => b.addEventListener('click', () => {
    const [name, key] = b.dataset.shelfall.split('|');
    const row = SHELF_TABLE.find((r) => r.key === key);
    if (!row) return;
    // The list as the category reads: its hotels, in its own order (a list sort: Walk, Rating, Price or Recommended).
    Object.assign(listState(st, name), { open: true, shelf: key, sort: row.sort, filters: [], shown: LIST_STEP });
    redrawMix(`[data-shelfoff="${CSS.escape(name)}"]`);
    const list = document.getElementById(`${name}_list`);
    if (list) list.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }));
  box.querySelectorAll('[data-shelfoff]').forEach((b) => b.addEventListener('click', () => {
    listState(st, b.dataset.shelfoff).shelf = null;
    redrawMix(`[data-all="${CSS.escape(b.dataset.shelfoff)}"]`);
    announce('Showing every hotel.');
  }));
}

/** "Review plan →": the suggested plan when the pair is one, else the nearest plan with the parts swapped in. */
/** Open the plan the picks make. → true when it opened, false when a pick is missing. */
function reviewMix() {
  const st = mixState();
  const r = S.result;
  const plans = r.plans;
  const b = S.brief;
  const go = (key) => {
    // Compare plans (#97): a version chosen from the board lands on its plan in place of the board's entry (Back returns).
    if (ONE && S.hashReplace) { S.hashReplace = false; opReplace(planHash(S.runId, key)); opRoute(); return; }
    location.hash = planHash(S.runId, key); if (ONE && !opFiresHashchange()) opRoute();
  };
  if (!r.multi) {
    const f = cabinAll(st).find((x) => x.id === st.f);
    if (!f) return false;
    const pr = hotelPrice(stayById(st, st.s) || { id: st.s }, st.m.staysFor(f) || [], ctx());
    if (!f || pr.unpriced) return false;
    const s = pr.offer;
    const exact = plans.find((p) => p.flight.id === f.id && p.stay.id === s.id);
    if (exact) { delete S.swaps[exact.key]; go(exact.key); return true; }
    const base = plans.find((p) => p.flight.id === f.id) || plans.find((p) => p.stay.id === s.id) || plans[0];
    let next = base;
    if (next.flight.id !== f.id) next = swapPart(next, 'flight', f, b, plans[0].total, r.staysFor);
    if (next.stay.id !== s.id) next = swapPart(next, 'stay', s, b, plans[0].total, r.staysFor);
    S.swaps[base.key] = next;
    go(base.key);
    return true;
  }
  const dates = multiCityDates(b);
  const flights = st.m.legs.map((l, i) => legAll(l).find((x) => x.id === st.f[i]));
  if (flights.some((x) => !x)) return false;
  const stays = st.m.cities.map((city, i) => hotelPrice(stayById(st, st.s[i]) || { id: st.s[i] }, cityPool(city, cityWindowFor(i, flights, dates, st.m.between)), ctx()).offer);
  if (stays.some((x) => !x)) return false;
  const exact = plans.find((p) => p.flights.every((f, i) => f.id === flights[i].id) && p.stays.every((s, i) => s.id === stays[i].id));
  if (exact) { delete S.swaps[exact.key]; go(exact.key); return true; }
  const base = plans[0];
  const total = flights.reduce((t, f) => t + f.total, 0) + stays.reduce((t, s) => t + s.total, 0);
  const delta = total - base.total;
  // UX-3 (M14): the extra a cabin costs, against the same flight in the trip's own cabin ("+$786 vs. Lowest price:
  // premium economy on the flight out"), never "your own pairing" for what is a cabin.
  const cabinIn = baseCabin(b);
  const extra = flights.reduce((t, f, i) => {
    if (!f.cabin || f.cabin === cabinIn) return t;
    const twin = legBase(st.m.legs[i]).find((x) => versionFlightKey(x) && versionFlightKey(x) === versionFlightKey(f) && Number.isFinite(x.total));
    return t + (twin ? f.total - twin.total : 0);
  }, 0);
  const cabWords = planCabinPhrase({ flights });
  const why = cabWords && Math.round(extra) !== 0 ? (Math.round(extra) === Math.round(delta) ? cabWords : `${cabWords} (${extra > 0 ? '+' : '−'}${fmtMoney(Math.abs(extra))}) and your own picks`) : 'your own pairing';
  const legName = (l) => (l.key === 'home' ? 'Flight home' : `Flight to ${cityName(l.to)}`);
  const caveats = flights.flatMap((f, i) => (f.failures || []).map((id) => `${legName(st.m.legs[i])}: ${missCaveat(id, f, b, S.config).replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}`));
  S.swaps[base.key] = {
    ...base, label: 'Your plan', custom: true, flights, stays, total, per_person: Math.round(total / partyCount(b)), delta, caveats, misses: [], closest: false, gain: null,
    tradeoff: { line: delta === 0 ? `Your own pairing; the same total as ${base.label}` : `${delta > 0 ? '+' : '−'}${fmtMoney(Math.abs(delta))} vs. ${base.label}: ${why}`, delta, same: null },
  };
  go(base.key);
  return true;
}

// ---- Decision #71: hotel photo, "Photos and details" pop-up ---------------------------

let PHOTO_ROWS = new Map(); // stay id → its row (name, type, photo, description), for the pop-up


/** A photo, or the sample placeholder (a CSS gradient), at a fixed aspect ratio: no layout shift. */
function photoHtml(row, size) {
  const src = size === 'thumb' ? row.photo.thumb || row.photo.main : row.photo.main || row.photo.thumb;
  if (src) return `<img class="pimg" src="${esc(src)}" alt="${esc(row.name)}" loading="lazy" decoding="async" width="${size === 'thumb' ? 96 : 720}" height="${size === 'thumb' ? 96 : 480}">`;
  return `<span class="pimg pholder" role="img" aria-label="${esc(row.name)}${row.photo.sample ? ' (sample, no photo)' : ' (no photo)'}"></span>`;
}
const hasMedia = (row) => Boolean(row.photo && (row.photo.main || row.photo.thumb || row.photo.sample)) || Boolean(row.description);

/** The plan's stay header: the photo (tap to open the pop-up), the name and type, "Photos and details". */
/** Decision #72: the Google Maps search for a stay row: its address, else its area and city. */
function mapsFor(row, city) {
  return mapsUrl(row.name, [row.address || row.area, city].filter((x) => x && x !== 'missing').join(', '));
}

function stayHeadHtml(row, city) {
  const media = hasMedia(row);
  const maps = `<a class="ul ext shmaps" href="${esc(mapsFor(row, city))}" target="_blank" rel="noopener">Open in Google Maps</a>`;
  return `<div class="shead">
    ${media ? `<button class="sphoto" type="button" tabindex="-1" data-photo="${esc(row.id)}" aria-haspopup="dialog" aria-label="${esc(`Photos of ${row.name || 'the stay'}`)}">${photoHtml(row, 'main')}</button>` : ''}
    <div class="shtext"><p class="shname">${esc(row.name)}</p>${row.type && !/^hotels?$/i.test(row.type) ? `<p class="small ash">${esc(row.type)}</p>` : ''}<p class="shlinks">${media ? `<button class="ul shopen" type="button" data-photo="${esc(row.id)}" aria-haspopup="dialog">Photos and details</button>` : ''}${maps}</p></div>
  </div>`;
}

/** Another option's stay row leads with its thumbnail. */
function thumbHtml(row) {
  return row.photo && (row.photo.thumb || row.photo.main || row.photo.sample) ? `<span class="sthumb">${photoHtml(row, 'thumb')}</span>` : '';
}

// ---- Decision #78: check-in/check-out times and bed types, on demand ---------------------

/** In-tab cache: hotel id → { status: 'loading' | 'ready' | 'error', promise, details }. */
const HOTEL_INFO = new Map();

/** May the page ask for this stay's details (a live run, a LiteAPI stay, a backend that can)? */
const canLoadHotelInfo = (s) => Boolean(BACKEND && BACKEND.hotelDetails && S.runId && !S.sample && detailsHotelId(s));

/**
 * The hotel's details for a stay: one GET /api/hotel/<run>/<hotel> per hotel per tab (two
 * taps at once share it; a failure is not retried in this tab). Merged into every stay of
 * that hotel on the page. → Promise<details | null>. Never throws.
 */
function loadHotelInfo(s) {
  if (!canLoadHotelInfo(s)) return Promise.resolve(null);
  const id = detailsHotelId(s);
  const had = HOTEL_INFO.get(id);
  if (had) return had.promise;
  const entry = { status: 'loading', details: null, promise: null };
  entry.promise = Promise.resolve().then(() => BACKEND.hotelDetails(S.runId, id)).then((res) => {
    if (!res || !res.ok) { entry.status = 'error'; return null; }
    entry.status = 'ready';
    entry.details = res.details;
    mergeHotelInfo(res.details);
    return res.details;
  }, () => { entry.status = 'error'; return null; });
  HOTEL_INFO.set(id, entry);
  return entry.promise;
}

/** Merge what arrived into the trip on screen (the result and any swapped plan). Returns stays changed. */
function mergeHotelInfo(details) {
  return details && S.result ? applyHotelDetails({ result: S.result, swaps: S.swaps }, details) : 0;
}

// ---- HOTEL-2 (decision 116): more photos on every card, and the facts the traveler picks -------------------
// The photos and the room facts (size, beds, check-in) come with the hotel's details (GET /api/hotel, the same
// LiteAPI /data/hotel call as Details, cached per hotel 7 days across searches). Asked for only for the cards that
// come into view, at most CARD_DETAILS_MAX hotels per search; a hotel already asked for in this tab is not asked again.

/** The traveler's card facts: keys (null: not picked yet, so the trip's suggestion shows) and a named place per city. */
const CF = { keys: null, places: {} };
/** card id → how its facts were drawn ({ keys, place, lead, loading }), so a card redraws its facts in place. */
const CARD_CTX = new Map();
/** The "Show on cards" panels open (by radio name), and each one's place choices. */
const CF_OPEN = new Set();
const CF_PLACES = new Map();
// COUNT-1 (Kamal: "some hotels still have only 1 image"): 24 left cards past the 24th hotel seen in a search (6 tabs of
// up to 6, plus Show more) on one photo; 40 covers the tabs a traveler opens. Each is ≤ 1 LiteAPI call on a miss (none on
// a cached hotel), inside the same LiteAPI daily cap (ITINERA_LITEAPI_CALLS_PER_DAY, 1,200; no per-call fee).
export const CARD_DETAILS_MAX = 40;
const CARD_DETAILS_ASKED = { run: null, n: 0 };

/** One city's card facts: the traveler's (kept in prefs), else the trip's suggestion. → { keys, place, suggested, own }. */
function cardFactsFor(city) {
  const pt = city && DATA.places && DATA.places.cities && DATA.places.cities[city] ? anchorPoint(DATA.places, S.brief, city) : null;
  const own = cleanFactPlace(pt ? { name: pt.name, lat: pt.lat, lng: pt.lng, anchor: true } : null);
  const place = cleanFactPlace(CF.places[city]) || own;
  if (Array.isArray(CF.keys)) return { keys: cleanFactKeys(CF.keys), place, suggested: false, own };
  const sg = suggestFacts(S.brief, { place: own });
  return { keys: sg.keys, place: sg.place || place, suggested: true, own };
}

/** Are this stay's details on their way (its room facts read "…" until they come)? */
function cfLoading(s) {
  if (!s || !canLoadHotelInfo(s) || typeof IntersectionObserver !== 'function') return false;
  const had = HOTEL_INFO.get(detailsHotelId(s));
  if (had) return had.status === 'loading';
  return CARD_DETAILS_ASKED.run !== S.runId || CARD_DETAILS_ASKED.n < CARD_DETAILS_MAX;
}

/** Keep the card facts for this traveler (prefs, owner-only); the tab keeps them when the store can't. */
function cfKeep() {
  if (BACKEND && BACKEND.savePrefs) Promise.resolve().then(() => BACKEND.savePrefs({ card_facts: { keys: CF.keys || [], places: CF.places } })).catch(() => {});
}

/** Set the card facts (and a city's place: an object, or null for the trip's own); → undo. */
function cfApply(keys, place, city) {
  const was = { keys: CF.keys, places: { ...CF.places } };
  CF.keys = cleanFactKeys(keys);
  if (city && place !== undefined) { if (place) CF.places[city] = cleanFactPlace(place); else delete CF.places[city]; }
  cfKeep();
  return () => { CF.keys = was.keys; CF.places = was.places; cfKeep(); if (document.getElementById('mixWrap')) redrawMix(); };
}

/** The quiet "Show on cards" control of one hotel step: a button, and when open the facts to tick (up to 4) and the place. */
function cardFactsCtlHtml(name, city, cf) {
  const open = CF_OPEN.has(name);
  const id = `${name}_cf`;
  const btn = `<button type="button" class="ul hcfbtn" data-cfopen="${esc(name)}" aria-expanded="${open}" aria-controls="${esc(id)}">Show on cards</button>`;
  if (!open) return `<div class="hcf" data-cfcity="${esc(city)}">${btn}</div>`;
  const areas = city && DATA.places && DATA.places.cities && DATA.places.cities[city] ? cityAreas(DATA.places, city) : [];
  const opts = [cf.own, ...areas.map((a) => cleanFactPlace({ name: a.name, lat: a.lat, lng: a.lng }))].filter(Boolean);
  if (cf.place && !opts.some((p) => p.name === cf.place.name)) opts.push(cf.place);
  const list = opts.filter((p, i) => opts.findIndex((q) => q.name === p.name) === i);
  CF_PLACES.set(name, list);
  const on = new Set(cf.keys);
  const full = on.size >= CARD_FACTS_MAX;
  const sel = Math.max(0, list.findIndex((p) => cf.place && p.name === cf.place.name));
  const select = list.length ? ` <select class="hcfsel" data-cfplace="${esc(name)}" aria-label="Distance to">${list.map((p, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>to ${esc(p.name)}</option>`).join('')}</select>` : '';
  return `<div class="hcf" data-cfcity="${esc(city)}">${btn}<fieldset class="hcfp" id="${esc(id)}"><legend class="small ash">${cf.suggested ? `Suggested for this trip. Pick up to ${CARD_FACTS_MAX}; the tab's own measure always leads.` : `Kept for you. Up to ${CARD_FACTS_MAX}; the tab's own measure always leads.`}</legend>${CARD_FACT_KEYS.map((k) => `<span class="hcfo"><label><input type="checkbox" data-cfkey="${esc(`${name}|${k}`)}"${on.has(k) ? ' checked' : ''}${!on.has(k) && full ? ' disabled' : ''}> ${esc(CARD_FACT_NAMES[k])}</label>${k === 'place' ? select : ''}</span>`).join('')}</fieldset></div>`;
}

function wireCardFacts(box) {
  box.querySelectorAll('[data-cfopen]').forEach((b) => b.addEventListener('click', () => {
    const n = b.dataset.cfopen;
    if (CF_OPEN.has(n)) CF_OPEN.delete(n); else CF_OPEN.add(n);
    redrawMix(`[data-cfopen="${CSS.escape(n)}"]`);
  }));
  box.querySelectorAll('[data-cfkey]').forEach((i) => i.addEventListener('change', () => {
    const [, k] = i.dataset.cfkey.split('|');
    const city = (i.closest('[data-cfcity]') || { dataset: {} }).dataset.cfcity || '';
    const cf = cardFactsFor(city);
    const keys = i.checked ? [...cf.keys.filter((x) => x !== k), k] : cf.keys.filter((x) => x !== k);
    cfApply(keys, undefined, city);
    redrawMix(`[data-cfkey="${CSS.escape(i.dataset.cfkey)}"]`);
    announce(`${CARD_FACT_NAMES[k]} ${i.checked ? 'shown' : 'hidden'} on hotel cards.`);
  }));
  box.querySelectorAll('[data-cfplace]').forEach((sel) => sel.addEventListener('change', () => {
    const n = sel.dataset.cfplace;
    const city = (sel.closest('[data-cfcity]') || { dataset: {} }).dataset.cfcity || '';
    const p = (CF_PLACES.get(n) || [])[Number(sel.value)];
    if (!p) return;
    const cf = cardFactsFor(city);
    const keys = cf.keys.includes('place') || cf.keys.length >= CARD_FACTS_MAX ? cf.keys : [...cf.keys, 'place'];
    cfApply(keys, p.anchor ? null : p, city);
    redrawMix(`[data-cfplace="${CSS.escape(n)}"]`);
    announce(`Hotel cards show the distance to ${p.name}.`);
  }));
}

/** The photo strip's arrows, keys and count (a strip on a card, or in Details). */
function wireStrip(nav, trk) {
  const n = trk.children.length;
  const prev = nav.querySelector('.hcprev');
  const next = nav.querySelector('.hcnext');
  const count = nav.querySelector('.hccount');
  const at = () => Math.min(n - 1, Math.max(0, Math.round(trk.scrollLeft / Math.max(1, trk.clientWidth))));
  const dots = [...nav.querySelectorAll('[data-hcdot]')];
  const mark = (i) => dots.forEach((d, j) => { if (j === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
  const sync = () => { const i = at(); if (count) count.textContent = `${i + 1} / ${n}`; if (prev) prev.disabled = i === 0; if (next) next.disabled = i === n - 1; mark(i); };
  const to = (i) => { const k = Math.min(n - 1, Math.max(0, i)); trk.scrollTo({ left: k * trk.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' }); mark(k); };
  const go = (d) => to(at() + d);
  nav.querySelectorAll('[data-hcstep]').forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); go(Number(b.dataset.hcstep)); }));
  dots.forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); to(Number(b.dataset.hcdot)); }));
  nav.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); go(ev.key === 'ArrowLeft' ? -1 : 1); } });
  trk.addEventListener('scroll', sync, { passive: true });
}
function wireStrips(root) {
  root.querySelectorAll('[data-hcnav]').forEach((nav) => {
    const host = nav.closest('.hcard, .pdfig');
    const trk = host && host.querySelector('[data-hctrk]');
    if (trk && !nav.dataset.wired) { nav.dataset.wired = '1'; wireStrip(nav, trk); }
  });
}

/** A card's photos and chosen facts redrawn in place when its hotel's details arrive (nothing else moves). */
function patchHotelCards(hid) {
  const st = S.result ? mixState() : null;
  if (!st) return;
  document.querySelectorAll(`#mixWrap .hcard[data-hid="${CSS.escape(hid)}"]`).forEach((el) => {
    const id = String(el.dataset.ref || '').replace(/^hotel:/, '');
    const card = PHOTO_ROWS.get(id);
    const s = stayById(st, id);
    if (!card || !s) return;
    if (s.photo && Array.isArray(s.photo.more)) card.photo = { ...card.photo, more: s.photo.more };
    const ph = el.querySelector('[data-hph]');
    if (ph && !el.querySelector('[data-hcnav]') && cardPhotos(card.photo).length > 1) {
      ph.innerHTML = photoStripHtml(card);
      const label = el.querySelector('.hsel');
      if (label) { label.insertAdjacentHTML('afterend', photoNavHtml(card)); wireStrips(el); }
    }
    const ctx = CARD_CTX.get(id);
    const f = el.querySelector('[data-hcf]');
    if (ctx && f) f.innerHTML = chosenFactsInner(cardFactItems(s, ctx.keys, { ...ctx, loading: false }));
  });
}

let CARD_IO = null;
/** Ask for the details of the hotel cards that come into view (lazy; at most CARD_DETAILS_MAX hotels a search). */
function watchCardDetails(root) {
  if (CARD_IO) { CARD_IO.disconnect(); CARD_IO = null; }
  if (!S.runId || S.sample || typeof IntersectionObserver !== 'function') return;
  if (CARD_DETAILS_ASKED.run !== S.runId) { CARD_DETAILS_ASKED.run = S.runId; CARD_DETAILS_ASKED.n = 0; }
  const st = mixState();
  const want = (el) => {
    const s = stayById(st, String(el.dataset.ref || '').replace(/^hotel:/, ''));
    const hid = el.dataset.hid;
    if (!s || !hid || !canLoadHotelInfo(s)) return;
    const had = HOTEL_INFO.get(hid);
    if (had && had.status !== 'loading') { patchHotelCards(hid); return; }
    if (!had) { if (CARD_DETAILS_ASKED.n >= CARD_DETAILS_MAX) { patchHotelCards(hid); return; } CARD_DETAILS_ASKED.n += 1; }
    loadHotelInfo(s).then(() => patchHotelCards(hid));
  };
  CARD_IO = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { CARD_IO.unobserve(e.target); want(e.target); } }), { rootMargin: '160px 0px' });
  root.querySelectorAll('.mgrid .hcard[data-hid]').forEach((el) => CARD_IO.observe(el));
}

/** The pop-up's quiet details block: the times, then the beds. Empty when the hotel gave none. */
function hotelInfoHtml(details, s) {
  const lines = detailsLines(details, s && s.room && s.room.type);
  return lines.map((l) => `<p class="small">${l.label ? `<span class="ash">${esc(l.label)}</span> ` : ''}<span${l.key === 'times' ? ' class="num"' : ''}>${esc(l.text)}</span></p>`).join('');
}

/** Fill the open pop-up's details block: cached at once, else a loading line, then the facts (or nothing). */
function fillPhotoInfo(dlg, s) {
  const box = dlg.querySelector('#pdInfo');
  if (!box) return;
  const had = HOTEL_INFO.get(detailsHotelId(s));
  if (had && had.status === 'ready') { box.innerHTML = hotelInfoHtml(had.details, s); if (!box.innerHTML) box.remove(); return; }
  if (had && had.status === 'error') { box.remove(); return; }
  box.innerHTML = '<p class="small ash">Loading check-in times and beds…</p>';
  box.setAttribute('aria-busy', 'true');
  loadHotelInfo(s).then((details) => {
    if (!box.isConnected) return;
    box.removeAttribute('aria-busy');
    const html = details ? hotelInfoHtml(details, s) : '';
    if (html) box.innerHTML = html; else box.remove(); // a failure shows nothing extra
    if (details) fillGallery(dlg, s); // HOTEL-2: the hotel's own photos came with them
  });
}

/** HOTEL-2: Details shows every photo the hotel gives (up to 12) in one strip, in the same frame as the main photo. */
function galleryHtml(row, offer) {
  const card = { ...row, photo: { ...row.photo, ...(offer && offer.photo && Array.isArray(offer.photo.more) ? { more: offer.photo.more } : {}) } };
  return `${photoStripHtml(card, 'main', 12)}${photoNavHtml(card, 12)}`;
}
function fillGallery(dlg, offer) {
  const fig = dlg && dlg.isConnected && dlg.querySelector('[data-pdgal]');
  const row = fig && PHOTO_ROWS.get(fig.dataset.pdgal);
  if (!row || fig.querySelector('[data-hcnav]')) return;
  const html = galleryHtml(row, offer);
  if (!/data-hcnav/.test(html)) return;
  fig.querySelector('[data-pdph]').innerHTML = html;
  wireStrips(fig);
}

/**
 * The Plan page asks once for its stays' details; when they add something, the page
 * redraws in place (same plan, same hash), so the stay sheet and the Book hand-off show them.
 */
/** Redraw in place, keeping focus on the same control when it has an id. */
function keepFocus(redraw) {
  const id = document.activeElement && document.activeElement.id;
  redraw();
  const el = id && document.getElementById(id);
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
}

function planHotelInfo(stays, redraw) {
  const hash = location.hash;
  for (const s of stays) {
    if (!canLoadHotelInfo(s)) continue;
    const had = HOTEL_INFO.get(detailsHotelId(s));
    if (had && had.status !== 'loading') { if (had.status === 'ready' && mergeHotelInfo(had.details)) redraw(); continue; }
    loadHotelInfo(s).then((details) => {
      // Merged on arrival (loadHotelInfo); redraw only when it gave something we show.
      if (!details || !detailsLines(details, s.room && s.room.type).length) return;
      if (location.hash === hash && document.getElementById('book')) keepFocus(redraw);
    });
  }
}

/** The pop-up: a modal <dialog> (focus stays inside, Esc closes), focus back to the opener on close. */
function openPhotos(id, opener) {
  const row = PHOTO_ROWS.get(id);
  if (!row) return;
  const offer = S.result ? findStay({ result: S.result, swaps: S.swaps }, id) : null;
  const withInfo = canLoadHotelInfo(offer);
  const old = document.getElementById('photoDlg');
  if (old) old.remove();
  const d = shortDescription(row.description, 600);
  const credit = row.photo.main || row.photo.thumb ? `Photo: ${row.photo.credit || 'the hotel'}` : row.photo.sample ? 'Sample placeholder, no photo' : '';
  const dlg = document.createElement('dialog');
  dlg.id = 'photoDlg';
  dlg.className = 'pdlg';
  dlg.setAttribute('aria-labelledby', 'pdTitle');
  dlg.innerHTML = `<div class="pdin">
    <div class="pdhead"><h3 id="pdTitle">${esc(row.name)}</h3>${starBtnHtml(row)}<button class="ul pdclose" type="button" data-close>Close</button></div>
    <figure class="pdfig" data-pdgal="${esc(id)}"><span class="pdph" data-pdph>${galleryHtml(row, offer)}</span>${credit ? `<figcaption class="fine">${esc(credit)}</figcaption>` : ''}</figure>
    ${withInfo ? '<section class="pdinfo" id="pdInfo" aria-live="polite" aria-label="Check-in, check-out and beds"></section>' : ''}
    ${row.lat !== undefined ? mapSnapHtml(row, 'dialog') : ''}
    ${row.area_note ? `<p class="small">${esc(row.area_note)} <span class="ash">· AI summary</span></p>` : ''}
    ${row.maps ? `<p class="pdmaps"><a class="ul ext" href="${esc(row.maps)}" target="_blank" rel="noopener">Open in Google Maps</a></p>` : ''}
    ${row.description ? `<section class="pddesc" aria-label="From the hotel"><p class="small ash">From the hotel</p>
      <div class="pdtext" id="pdText">${nwParas(d.short)}</div>
      ${d.more ? '<button class="ul" type="button" id="pdMore" aria-expanded="false" aria-controls="pdText">Read more</button>' : ''}
    </section>` : '<p class="small ash">The hotel gives no description.</p>'}
  </div>`;
  document.body.appendChild(dlg);
  wireStrips(dlg);
  if (withInfo) fillPhotoInfo(dlg, offer);
  const close = () => dlg.close();
  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); }); // a tap on the backdrop
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); }); // the dialog's own Esc, not the Book drawer's
  dlg.addEventListener('close', () => { dlg.remove(); if (opener && opener.isConnected) opener.focus(); });
  const more = dlg.querySelector('#pdMore');
  if (more) more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    dlg.querySelector('#pdText').innerHTML = nwParas(open ? row.description : d.short);
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Show less' : 'Read more';
  });
  dlg.showModal();
  dlg.querySelector('[data-close]').focus();
}
const nwParas = (t) => String(t).split('\n').map((p) => `<p>${esc(p)}</p>`).join('');

function wirePhotos(root = app()) {
  root.querySelectorAll('[data-photo]').forEach((btn) => btn.addEventListener('click', () => {
    const opener = btn.classList.contains('sphoto') ? btn.parentElement.querySelector('.shopen') || btn : btn;
    openPhotos(btn.dataset.photo, opener);
  }));
}

/**
 * Decision #65 (round 5): a stay as a two-column fact sheet (label | value),
 * grouped Hotel · Location · Room · Cancellation · Price. No wide table.
 */
function stayFactsHtml(groups) {
  // Designer audit: "Hotel class 2★"; the source's "as listed on …" moves from a subline to the title.
  const isClass = (x) => x.label === 'Hotel class';
  const ddAttr = (x, g) => (isClass(x) ? `${x.main === 'Class not listed' ? ' class="ash"' : ''}${x.sub ? ` title="${esc(classTitle(x.sub))}"` : ''}` : g.group === 'Price' && !x.source ? ' class="num pprice"' : ''); // Kamal round 6: the stay's price, larger
  const item = (x, g) => `<div><dt>${esc(x.label)}</dt><dd${ddAttr(x, g)}>${x.source ? sourceCell(x.source) : `${esc(planWords(x.main))}${isClass(x) ? '' : sub(planWords(x.sub))}`}</dd></div>`;
  return `<div class="sfacts">${groups.map((g) => `<section class="sg"><h5>${esc(g.group)}</h5><dl>${g.items.map((x) => item(x, g)).join('')}</dl></section>`).join('')}</div>`;
}

/** #65: another plan's stay as one short row (name, class, walk, reviews, price, Choose); the full sheet on tap. */
function stayAltHtml(row, anchorLabel, priceLabel) {
  return `<li class="salt">
    <div class="srow">
      <span class="sn">${thumbHtml(row)}<span class="snt"><span class="tagc">${esc(row.tag)}</span><span class="strong">${esc(row.stay.main)}</span></span></span>
      <span class="sc${row.class_cell.sub ? '' : ' ash'}"${row.class_cell.sub ? ` title="${esc(classTitle(row.class_cell.sub))}"` : ''}>${row.class_cell.sub ? `Hotel class ${esc(row.class_cell.main)}` : esc(row.class_cell.main)}</span>
      <span class="sw num">${esc(row.to_anchor.main)}<small>${esc(anchorLabel.replace(/^To /, 'to '))} · our estimate</small></span>
      <span class="sv num">${esc(row.reviews.main)}${sub(row.reviews.sub)}</span>
      <span class="sp num"><span class="strong">${esc(row.total.main)}</span><small>${esc(row.total.delta)}</small>${row.source && row.source.badge ? `<small class="pbadge">${esc(row.source.badge)}</small>` : ''}<button class="choose" type="button" data-choose="stay:${esc(row.id)}">Choose</button></span>
    </div>
    <details class="sdet"><summary class="ul">Details</summary>${stayFactsHtml(stayFacts(row, anchorLabel, priceLabel))}</details>
  </li>`;
}

/**
 * Roadmap #15: the Book drawer's hand-off, one block per flight and per stay: what to
 * pick on the other site, the price we saw (source and age), and a button that says
 * where it opens (new tab, rel=noopener, ↗). Lines come from src/curation/handoff.js.
 */
/** Designer audit: the hand-off's action is a full-width primary button, opening in a new tab. */
function hoButton(l) {
  const title = S.sample ? ' title="Sample link to a placeholder site"' : '';
  return `<a class="btn hobtn" href="${esc(l.url)}" target="_blank" rel="noopener"${title}>${esc(l.text)} <span aria-hidden="true">↗</span><span class="sr"> (opens in a new tab)</span></a>`;
}

function handoffHtml(blocks) {
  const line = (x) => `<div><dt>${esc(x.label)}</dt><dd>${nwText(x.text)}${x.sub ? `<small>${nwText(x.sub)}</small>` : ''}</dd></div>`;
  return `<div class="hoffs">${blocks.map((x) => `<section class="hoff">
    <h4 class="hoh">${bookStepHtml(x.title)}</h4>
    <dl class="hol">${x.lines.map(line).join('')}</dl>
    <p class="hop"><span class="strong num">${esc(x.price.main)}</span>${x.price.subs.map((t) => `<small>${esc(t)}</small>`).join('')}</p>
    <p class="hoa">${x.button ? `${hoButton(x.button)}${x.hint ? `<small>${esc(x.hint)}</small>` : ''}` : `<span class="small ash">${esc(HANDOFF_NO_LINK_TEXT)}</span>`}</p>
    <p class="hon">${esc(x.note)}</p>
  </section>`).join('')}</div>`;
}

/**
 * Roadmap #16: the trip day by day, a calm vertical list. A day has its heading and its
 * times (local, as the flight line shows them; "+1" when an event falls on a later
 * date); the nights between are one collapsed row.
 */
/**
 * Kamal round 10: the trip on a calendar. Flight days carry a plane dot, stay nights a band
 * (a second city a lighter band), with a legend; every day has a full screen-reader label.
 */
function tripCalHtml(plan, cityNames) {
  const months = tripMonths(plan, cityNames);
  if (!months.length) return '';
  let night = 0;
  const cell = (c) => {
    if (!c) return '<td class="tce" aria-hidden="true"></td>';
    const inStay = c.stay !== null;
    if (inStay) night += 1;
    const cls = ['tcd', inStay ? `tcs tcs${Math.min(c.stay, 1)}` : '', c.fly.length ? 'tcf' : '', c.first ? 'tc1' : '', c.last ? 'tcz' : ''].filter(Boolean).join(' ');
    const on = inStay || c.fly.length;
    return `<td class="${cls}"${on ? ` aria-label="${esc(dayLabel(c, night))}"` : ''}>${c.stayStart && c.city ? `<span class="tccity" aria-hidden="true">${esc(c.city)}</span>` : ''}<span class="num">${c.day}</span>${c.fly.length ? '<span class="tcplane" aria-hidden="true"></span>' : ''}</td>`;
  };
  const cities = [...new Set(cityNames.filter(Boolean))];
  const legend = `<p class="tcleg small ash"><span><i class="tclf" aria-hidden="true"></i>Flight day</span>${(cities.length ? cities : ['Your stay']).map((n, i) => `<span><i class="tcls tcs${Math.min(i, 1)}" aria-hidden="true"></i>${esc(cities.length ? `Nights in ${n}` : n)}</span>`).join('')}</p>`;
  return `<div class="tcal">${months.map((m) => `<table class="tcm"><caption>${esc(m.title)}</caption>
    <thead><tr>${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => `<th scope="col" abbr="${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]}">${d}</th>`).join('')}</tr></thead>
    <tbody>${m.weeks.map((w) => `<tr>${w.map(cell).join('')}</tr>`).join('')}</tbody></table>`).join('')}${legend}</div>`;
}

function tripDaysHtml(days, cal = '') {
  const ev = (e) => `<li><span class="tdt num">${e.time ? nwText(e.time) : ''}${e.plus > 0 ? ` <span class="tdp"><span aria-hidden="true">+${e.plus}</span><span class="sr">${e.plus === 1 ? 'next day' : `${e.plus} days later`}</span></span>` : ''}</span><span class="tdx">${nwText(e.text)}</span></li>`;
  const item = (d) => (d.kind === 'stay'
    ? `<li class="tdn">${icon('stay')}<div><h5 class="tdh5">${esc(d.heading)}</h5><small>${esc(d.sub)}</small></div></li>`
    : `<li class="tdd"><h5 class="tdh5">${esc(d.heading)}</h5><ul class="tde">${d.events.map(ev).join('')}</ul></li>`);
  return `<div class="sect tdsect">
          <div class="sect-h"><h4>Day by day</h4></div>
          <div class="tdwrap">${cal}<ol class="tdays" aria-label="Your trip, day by day">${days.map(item).join('')}</ol></div>
        </div>`;
}

/** Roadmap #24: under a stay's facts, the airport to the hotel in a straight line (and the late-night hint). None without coordinates. */
function transferHtml(t) {
  if (!t) return '';
  return `<div class="xfer"><p class="small"><span class="strong">From the airport</span> ${esc(transferText(t))}</p>${t.late ? `<p class="small info"><span class="dotnote"></span>${esc(LATE_ARRIVAL_TEXT)}</p>` : ''}</div>`;
}

/**
 * Roadmap #28: Before you go, a short checklist under Day by day. It can be hidden; the
 * choice is remembered in this browser (localStorage, which can throw: then it simply shows).
 */
const BYG_KEY = 'itinera-before-you-go-hidden';
function bygHidden() {
  try { return localStorage.getItem(BYG_KEY) === '1'; } catch { return false; }
}
function setBygHidden(hide) {
  try { if (hide) localStorage.setItem(BYG_KEY, '1'); else localStorage.removeItem(BYG_KEY); } catch { /* storage off: this page only */ }
}
function bygInnerHtml(items, hidden) {
  if (hidden) return '<p class="bygoff"><button class="ul" type="button" data-byg="show" aria-controls="byg">Show Before you go</button></p>';
  const item = (x) => `<li><span class="bygbox" aria-hidden="true"></span><div><span class="strong">${esc(x.text)}</span><small>${esc(x.sub)}${x.link ? ` <a class="ul ext" href="${esc(x.link.url)}" target="_blank" rel="noopener">${esc(x.link.text)}<span class="sr"> (opens in a new tab)</span></a>` : ''}</small></div></li>`;
  return `<div class="sect-h"><h4 id="bygH">Before you go</h4><span class="acts"><button class="ul" type="button" data-byg="hide" aria-controls="byg">Hide</button></span></div>
          <ul class="bygl" aria-labelledby="bygH">${items.map(item).join('')}</ul>`;
}
function beforeGoHtml(items) {
  if (!items || !items.length) return '';
  const hidden = bygHidden();
  return `<section class="sect byg${hidden ? ' bygh' : ''}" id="byg"${hidden ? ' aria-label="Before you go, hidden"' : ''}>${bygInnerHtml(items, hidden)}</section>`;
}
function wireBeforeGo(items) {
  const box = document.getElementById('byg');
  if (!box) return;
  box.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-byg]');
    if (!btn) return;
    const hide = btn.dataset.byg === 'hide';
    setBygHidden(hide);
    box.classList.toggle('bygh', hide);
    if (hide) box.setAttribute('aria-label', 'Before you go, hidden'); else box.removeAttribute('aria-label');
    box.innerHTML = bygInnerHtml(items, hide);
    const next = box.querySelector('[data-byg]');
    if (next) next.focus({ preventScroll: true });
    announce(hide ? 'Before you go hidden.' : 'Before you go shown.');
  });
  loadEntrySources(items, box);
}

/**
 * North-star #9: a country with no entry page yet (e.g. a city learned before #9) is asked
 * once per tab (GET /api/entry/<CC>: one Haiku call on the server, once per country ever).
 * Until then, or if it fails, the line stays neutral with no link.
 */
const ENTRY_ASKED = new Map(); // CC -> promise
function loadEntrySources(items, box) {
  if (!BACKEND || !BACKEND.entrySource || S.sample) return;
  for (const x of items) {
    if (!x.pending) continue;
    const cc = x.pending;
    if (!ENTRY_ASKED.has(cc)) ENTRY_ASKED.set(cc, Promise.resolve().then(() => BACKEND.entrySource(cc)).catch(() => null));
    ENTRY_ASKED.get(cc).then((res) => {
      if (!res || !res.ok || !res.source) return;
      const kept = (DATA.places.entry_sources ||= {});
      if (!kept[cc]) kept[cc] = res.source;
      const i = items.findIndex((y) => y.id === `entry:${cc}`);
      if (i < 0) return;
      items[i] = entryItem(cc, DATA.places);
      if (box.isConnected && !box.classList.contains('bygh')) box.innerHTML = bygInnerHtml(items, false);
    });
  }
}

/**
 * Roadmap #25: "About Lisbon", a quiet card under Before you go (one per city on a 2-city
 * trip). Closed by default; opening it asks GET /api/guide/<run>/<city> once per city per tab
 * (1 Haiku call on the server's miss, none on its 30-day hit). Loading shows a quiet line,
 * a failure a calm fallback with Try again: never blank. It prints only when opened.
 */
const GUIDES = new Map(); // `${run}|${city}` → { status: 'loading' | 'ready' | 'error', promise, guide }
const GUIDE_OPEN = new Set(); // cards the traveler opened, so a redraw keeps them open
const canLoadGuide = () => Boolean(BACKEND && BACKEND.cityGuide && S.runId && !S.sample);
const guideKey = (city) => `${S.runId}|${city}`;
const GUIDE_FAIL = "We couldn't load this right now.";

function loadGuide(city) {
  const k = guideKey(city);
  const had = GUIDES.get(k);
  if (had && had.status !== 'error') return had.promise;
  const entry = { status: 'loading', guide: null, promise: null };
  entry.promise = Promise.resolve().then(() => BACKEND.cityGuide(S.runId, city)).then((res) => {
    if (!res || !res.ok) { entry.status = 'error'; return null; }
    entry.status = 'ready';
    entry.guide = res.guide;
    return res.guide;
  }, () => { entry.status = 'error'; return null; });
  GUIDES.set(k, entry);
  return entry.promise;
}

function guideBodyHtml(g) {
  const sec = (title, inner) => (inner ? `<div class="cgsec"><h5 class="cgh">${esc(title)}</h5>${inner}</div>` : '');
  const nb = (g.neighbourhoods || []).length ? `<ul class="cgl cgnb">${g.neighbourhoods.map((n) => `<li><span class="strong">${esc(n.name)}</span><small>${esc(n.why)}</small></li>`).join('')}</ul>` : '';
  const ideas = (g.first_day || []).length ? `<ul class="cgl">${g.first_day.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `${sec('Neighbourhoods', nb)}${sec(g.month ? `Weather in ${g.month}` : 'Weather', g.weather ? `<p>${esc(g.weather)}</p>` : '')}${sec('A first day', ideas)}${sec('Getting around', g.getting_around ? `<p>${esc(g.getting_around)}</p>` : '')}
          <p class="fine cgnote">Written by AI from general knowledge, for your words. Check times, prices and openings before you go.</p>`;
}
function guideStateHtml(city) {
  const e = GUIDES.get(guideKey(city));
  if (!e) return '';
  if (e.status === 'ready') return guideBodyHtml(e.guide);
  if (e.status === 'error') return `<p class="small cgfail">${esc(GUIDE_FAIL)} <button class="ul" type="button" data-guide-retry="${esc(city)}">Try again</button></p>`;
  return `<p class="small ash cgload">Gathering a few notes on ${esc(cityName(city) || city)}…</p>`;
}

function cityGuidesHtml(cities) {
  if (!canLoadGuide()) return '';
  const keys = [...new Set((cities || []).filter((k) => cityName(k)))];
  if (!keys.length) return '';
  const card = (k) => {
    const open = GUIDE_OPEN.has(guideKey(k));
    return `<details class="cg" id="cg-${esc(k)}" data-guide="${esc(k)}"${open ? ' open' : ''}>
          <summary class="cgsum" id="cgs-${esc(k)}"><span class="cgname">About ${esc(cityName(k))}</span><span class="cgtag"> · AI summary, check before you go</span></summary>
          <div class="cgbody" id="cgb-${esc(k)}" aria-live="polite">${open ? guideStateHtml(k) : ''}</div>
        </details>`;
  };
  return `<section class="sect cgs" aria-label="${esc(keys.length > 1 ? 'About the cities' : `About ${cityName(keys[0])}`)}">${keys.map(card).join('')}</section>`;
}

function fillGuide(city) {
  const box = document.getElementById(`cgb-${city}`);
  if (!box) return;
  const e = GUIDES.get(guideKey(city));
  if (e && e.status === 'ready') { box.innerHTML = guideStateHtml(city); return; }
  const p = loadGuide(city);
  box.innerHTML = guideStateHtml(city);
  box.setAttribute('aria-busy', 'true');
  p.then(() => {
    if (!box.isConnected) return;
    box.removeAttribute('aria-busy');
    box.innerHTML = guideStateHtml(city);
  });
}

function wireCityGuides() {
  for (const d of app().querySelectorAll('details[data-guide]')) {
    const city = d.dataset.guide;
    d.addEventListener('toggle', () => {
      if (d.open) { GUIDE_OPEN.add(guideKey(city)); fillGuide(city); } else GUIDE_OPEN.delete(guideKey(city));
    });
    d.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('[data-guide-retry]');
      if (!btn) return;
      fillGuide(city);
      const sum = document.getElementById(`cgs-${city}`);
      if (sum) sum.focus({ preventScroll: true });
    });
    if (d.open) { const e = GUIDES.get(guideKey(city)); if (!e || e.status === 'loading') fillGuide(city); }
  }
}

/** A plan title whose date range ends it: the range is one unbreakable span. */
function rangeTitleHtml(title, range) {
  return title.endsWith(range) ? `${esc(title.slice(0, title.length - range.length))}<span class="nowrap">${esc(range)}</span>` : esc(title);
}

/**
 * Backlog "Next" (#82): the trip end to end in one calm bar under the Plan title: home → flight →
 * each stay (sized by its nights) → the hop → flight home, a date under each point. From the chosen
 * flights and stays only, so a swap redraws it. A part with a place on the page is a button that
 * scrolls there; phones stack it as a short vertical line (CSS).
 * ids: target → the element id it scrolls to ('' or missing: not interactive).
 */
function tripSpanHtml(bar, ids) {
  const pt = (p, cls = '', hide = '') => `<span class="tbpt${cls}"${hide}><span class="tbd num">${esc(p.day)}</span>${p.place ? `<span class="tbp">${esc(p.place)}</span>` : ''}</span>`;
  const seg = (x) => {
    const id = ids[x.target] || '';
    const part = (hide) => `<span class="tblab"${hide}><span class="tbt${x.kind === 'fly' ? ' num' : ''}">${esc(x.title)}</span><span class="tbs">${esc(x.sub)}</span></span><span class="tbline" aria-hidden="true">${x.kind === 'stay' ? '' : '<span class="tbplane">✈</span>'}</span>${pt(x.start, '', hide)}`;
    const inner = part('');
    // Roadmap 13: the button is named by its sentence as content, the short marks beside it hidden from screen readers
    // (an aria-label over different visible words fails WCAG 2.5.3, label in name).
    return `<li class="tbseg tb-${x.kind}${x.kind === 'stay' ? ` tbtone${x.tone}` : ''}" style="--w:${x.weight}">${id
      ? `<button class="tbb" type="button" data-tbgo="${esc(id)}"><span class="sr">${esc(x.sr)}</span>${part(' aria-hidden="true"')}</button>`
      : `<span class="tbb" aria-label="${esc(x.sr)}" role="group">${inner}</span>`}</li>`;
  };
  return `<div class="tbar" role="group" aria-label="${esc(bar.label)}"><ol class="tbol">${bar.segs.map(seg).join('')}<li class="tbseg tbend"><span class="tbb"><span class="tblab" aria-hidden="true"></span><span class="tbline" aria-hidden="true"></span>${pt(bar.end)}</span></li></ol></div>`;
}

/** A trip-bar part scrolls its section into view and moves focus to its heading (no scroll jump with reduced motion). */
function wireTripSpan() {
  app().querySelectorAll('[data-tbgo]').forEach((btn) => btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.tbgo);
    if (!el) return;
    const h = el.querySelector('h4, h5, .tdh');
    const to = h || el;
    if (!to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
    to.focus({ preventScroll: true });
    scrollToSection(el);
  }));
}

/** Designer audit: the drawer's head: its title and a × Close at the top-right. */
function bookHeadHtml(steps) {
  return `<div class="bookhd"><h3 class="bookh">Book in ${steps} steps</h3><button class="bookx" type="button" data-bookclose aria-label="Close"><span aria-hidden="true">×</span></button></div>`;
}

// Polish 1 (P1-1): the Book drawer opens on screen wherever the reader is; focus moves
// into it and Esc or × closes it. Designer audit: while it is open the sticky plan bar
// is hidden (it would cover the drawer); the drawer then sits at the bottom of the screen.
function wireBook() {
  const btn = document.getElementById('bookBtn');
  const drawer = document.getElementById('book');
  const panel = drawer.closest('.panel');
  const setOpen = (open, focus) => {
    S.bookOpen = open;
    drawer.classList.toggle('open', open);
    panel.classList.toggle('bookon', open);
    btn.setAttribute('aria-expanded', String(open));
    drawer.inert = !open; // roadmap #21: a closed drawer's links are never reached by Tab
    if (!focus) return;
    if (open) { const lead = drawer.querySelector('.lead'); if (lead) lead.focus({ preventScroll: true }); } else btn.focus();
  };
  if (S.bookOpen) setOpen(true, false);
  btn.addEventListener('click', () => setOpen(!S.bookOpen, true));
  drawer.querySelector('[data-bookclose]').addEventListener('click', () => setOpen(false, true));
  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.bookOpen) { e.preventDefault(); setOpen(false, true); return; }
    if (S.bookOpen) trapTab(drawer, e); // roadmap #21: Tab stays in the open drawer (Esc or × leaves it)
  });
}

/**
 * Live check (revs 00096–00097): the browser's own smooth scroll sometimes didn't move, or landed
 * late and overrode a correction. So the page runs its own short ease-out (420 ms, frame by frame,
 * each step instant) to the section's top with 16 px of air; at 700 ms it stops and jumps there if
 * it isn't there. A wheel, touch or key from the traveler stops it. Reduced motion: one jump.
 */
const SECTION_GAP = 16;
const SECTION_MS = 420;
let sectionRun = null;
function scrollToSection(el) {
  if (sectionRun) sectionRun.stop();
  const target = () => Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - SECTION_GAP));
  if (reducedMotion()) { window.scrollTo({ top: target(), behavior: 'instant' }); return; }
  const from = window.scrollY;
  const to = target();
  const t0 = performance.now();
  const run = { done: false };
  const userMoved = () => run.stop();
  const quit = ['wheel', 'touchstart', 'keydown'];
  run.stop = () => {
    run.done = true;
    clearTimeout(run.t);
    quit.forEach((k) => window.removeEventListener(k, userMoved));
    if (sectionRun === run) sectionRun = null;
  };
  quit.forEach((k) => window.addEventListener(k, userMoved, { passive: true }));
  const step = (now) => {
    if (run.done) return;
    const k = Math.min(1, (now - t0) / SECTION_MS);
    window.scrollTo({ top: from + (to - from) * (1 - (1 - k) ** 3), behavior: 'instant' });
    if (k < 1) requestAnimationFrame(step);
  };
  run.t = setTimeout(() => {
    const off = el.isConnected && Math.abs(el.getBoundingClientRect().top - SECTION_GAP) > 4;
    run.stop();
    if (off) window.scrollTo({ top: target(), behavior: 'instant' });
  }, 700);
  sectionRun = run;
  requestAnimationFrame(step);
}

function renderPlan(key) {
  if (ONE && !OP.harvesting) { opDrawPlan(key); return; }
  if (renderTripPlan(key)) return; // trip model (decision 122): one presenter for every trip
  // The plan's parts couldn't be laid out (a kept result this page can't read): say so, with the way back.
  const app = document.getElementById('app');
  if (app) app.innerHTML = `<section class="planview">${planErrHtml()}<p><a class="btn ghost" href="${esc(plansHash(S.runId))}">Back to the plans</a></p></section>`;
}

// ---- Trip model: one plan presenter (decision 122, docs/specs/trip-model.md §4 step 5) ------------------------------
// The plan page for any trip is drawn here from the plan's segment blocks (src/trip/blocks.js):
// one shell (head, title, trip bar, strip, why, notes, day by day, guides, Flights, Stays, costs, before you go, the
// Book drawer and the total), one Flights section drawn from the flight blocks and one Stays section from the stay
// blocks, one set of wiring. N = 1 draws the 1-city page and N = 2 the 2-city page exactly as the old pages did
// (tests/trip-present.test.js, against their recorded markup). → false when the plan's blocks can't be made.
let TRIP_DRAWN = 0;
/** Tests only: how many plan pages the one presenter has drawn. */
export const tripPresentCount = () => TRIP_DRAWN;
function renderTripPlan(key) {
  clearTimers();
  const r = S.result;
  if (!r || !r.plans.find((p) => p.key === key)) { location.hash = r ? plansHash(S.runId) : '#/'; return true; }
  const b = S.brief;
  const plan = currentPlan(key); // decision #72: a mixed pair is a swap
  const blocks = planTry('blocks', () => planBlocks(plan, b, DATA.places), null);
  if (!blocks) return false;
  TRIP_DRAWN += 1;
  const one = !r.multi; // N = 1: one round-trip fare, one stay
  const pre = one ? '' : 'multi:'; // PLAN-1: where a part broke, as each page has named it
  const places = DATA.places;
  const plans = r.plans;
  const c = one ? ctx() : { ...ctx(), places, result: r };
  const cp = { ...c, places }; // the handoff, trip bar and transfers read the places
  const n = partyCount(b);
  const flightsB = blocks.filter((x) => x.kind === 'flight');
  const staysB = blocks.filter((x) => x.kind === 'stay');
  const cityNames = staysB.map((x) => cityName(x.place));

  // The head: a swapped part (D-03) makes it "Your plan" on 1 city; 2 cities keep the plan's label (a swap is a mixed pair).
  const shown = plans.find((p) => p.key === key);
  const changed = one ? ['flight', 'stay'].filter((part) => plan[part].id !== shown[part].id).length : 0;
  const headerLabel = changed ? 'Your plan' : plan.label;
  const headerColor = one ? (shown.key === 'cheapest' && headerLabel === shown.label ? 'var(--terra)' : 'var(--ink)') : (plan.key === 'cheapest' && !plan.custom ? 'var(--terra)' : 'var(--ink)');
  const changeNote = changed && plan.delta !== 0 ? `${plan.delta > 0 ? '+' : '−'}${fmtMoney(Math.abs(plan.delta))} vs. ${plans[0].label}` : ''; // UX-1 (L4)
  const range = fmtDateRange(b.dates.start, b.dates.end);
  const title = one
    ? planTry('title', () => `${esc(cityName(b.origin.value))} to ${esc(cityName(b.destination.value))}, <span class="nowrap">${esc(range)}</span>`, 'Your plan')
    : planTry('multi:title', () => rangeTitleHtml(planTry('multi:head', () => multiPlanHeader(plan, b, places, travelersText(b)), { title: '' }).title, range), 'Your plan');
  const book = one
    ? planTry('book', () => bookPanel(plan, { brief: b, config: S.config, now: S.now, sample: S.sample }), { rows: [], lead: '', note: '' }) // L4-D3
    : planTry('multi:book', () => multiBookPanel(plan, b, places, c), { rows: [], lead: '', note: '' });
  const byg = planTry(`${pre}before-you-go`, () => beforeYouGo(plan, cp), null); // roadmap #28
  const xfers = planTry(`${pre}transfers`, () => planTransfers(plan, cp), []); // roadmap #24: the first landing, then the hop

  // Flights: a round-trip fare is today's Flight card (timeline, fare facts, the other plans' flights); one-way fares
  // are today's leg cards, one per flight block, each headed by where it goes.
  const ft = one ? planTry('flight-table', () => flightTable(plan, plans, c), null) : null;
  const groups = one ? null : planTry('multi:flights', () => multiFlightGroups(plan, b, places, c), null);
  // Roadmap #7: a round-trip fare's block draws its way out and its way home (the fare said once, on the way out).
  const legCard = (blk) => groups.filter((x) => x.key === blk.key).map((g, k) => legDirCard(blk, g, k)).join('');
  const legDirCard = (blk, g, k) => {
    const [legName, ...legRest] = String(g.caption).split(' · ');
    const cab = flightCabinLabel((plan.flights || []).find((f) => f.id === g.id) || {}, b); // Kamal round 6
    return `<div class="tld tdir"${k === 0 ? ` id="${esc(blk.id)}"` : ''}>
    <p class="tdh">${esc(legName)}</p>
    <p class="tlcap"><span class="strong">${esc(legRest.join(' · '))}</span>${g.leg_airline ? `<span class="strong"> · ${esc(g.leg_airline)}</span>` : ''}${cab ? `<span class="tlcab"> · ${esc(cab)}</span>` : ''}</p>
    ${lineHtml(g.line, g.caption)}
    ${g.round_back ? '' : `<dl class="ffacts">
      <div><dt>Fare for ${esc(String(n))}</dt><dd class="num pprice"><span class="strong">${esc(g.fare.main)}</span>${sub(g.fare.sub)}</dd></div>
      <div><dt>Bags</dt><dd>${esc(g.bags.main)}${sub(g.bags.sub)}</dd></div>
      <div><dt>Price checked</dt><dd>${sourceCell(g.source)}</dd></div>
    </dl>`}
  </div>`;
  };
  const roundCard = (blk) => {
    const estimates = [plan.flight, plan.stay].some((o) => o.price_type === 'estimate');
    return `<div class="sect" id="${esc(blk.id)}">
          <div class="sect-h"><h4>Flight</h4></div>
          ${planPart('flight', () => `${estimates ? '<p class="small info"><span class="dotnote"></span>Ranked on estimated prices.</p>' : ''}
          ${timelineHtml(ft.timeline, flightCabinLabel(blk.offer, b))}
          ${flightFactsHtml(ft.current, n)}
          ${ft.others.length ? `<div class="fother">
            <h5>Flights from your other plans</h5>
            <ul class="srows">${ft.others.map((o) => flightAltHtml(o, n)).join('')}</ul>
          </div>` : ''}`)}
        </div>`;
  };
  const flightsHtml = one ? roundCard(flightsB[0]) : !flightsB.length ? '' : `<div class="sect">
          <div class="sect-h"><h4>Flights</h4></div>
          <div class="tl">${planPart('multi:flights', () => flightsB.map(legCard).join(''))}</div>
        </div>`;

  // Stays: one stay is today's Stay card (with the other plans' stays to swap in); several are one card per city.
  const st = one ? planTry('stay-table', () => stayTable(plan, plans, c), null) : null;
  const rows = one ? null : planTry('multi:stays', () => multiStayRows(plan, b, places, c), null);
  const sOther = one ? planTry('stay-toggle', () => {
    const from = [...new Set(swapOptions(plan, plans, 'stay', r.staysFor).flatMap((o) => o.in_plans))];
    if (!from.length) return '';
    return from.length === 1 ? `Swap in the ${from[0]} plan's stay` : 'Use a different stay'; // D-04
  }, '') : '';
  const cityCard = (blk) => {
    const x = rows[blk.index];
    const y = { ...x, stay: { ...x.stay, main: x.stay.main.replace(`${x.city} · `, '') },
      to_anchor: x.anchor ? { ...x.to_anchor, sub: x.to_anchor.sub.replace(`to ${x.anchor} · `, '') } : x.to_anchor };
    return `<div class="mstay" id="${esc(blk.id)}"><h5 class="mcity">${esc(x.city)}</h5>${stayHeadHtml(x, x.city)}${stayFactsHtml(stayFacts(y, x.anchor ? `To ${x.anchor}` : 'To your place', 'Total, incl. taxes'))}${transferHtml(xfers[blk.index])}</div>`;
  };
  const stayCard = (blk) => `<div class="sect" id="${esc(blk.id)}">
          <div class="sect-h"><h4>Stay</h4>${sOther ? `<span class="acts"><button class="ul" type="button" data-alts="hT" aria-expanded="false" data-closed="${esc(sOther)}">${esc(sOther)}</button></span>` : ''}</div>
          ${planPart('stay', () => `${stayHeadHtml(st.current, cityNames[0])}
          ${stayFactsHtml(stayFacts(st.current, st.headers[3], st.headers[st.headers.length - 1]))}`)}
          ${planPart('transfer', () => transferHtml(planTransfers(plan, cp)[0]))}
          ${planPart('stay-others', () => (st.others.length ? `<div class="salts" id="hT"><h5>Stays from your other plans</h5>
            <ul class="srows">${st.others.map((o) => stayAltHtml(o, st.headers[3], st.headers[st.headers.length - 1])).join('')}</ul>
          </div>` : ''))}
        </div>`;
  // Trip model P5: a stop at their own place is a quiet card in trip order (nothing to book there).
  const ownCard = (blk) => `<div class="mstay mown" id="${esc(blk.id)}"><h5 class="mcity">${esc(cityName(blk.place))}</h5><p class="small ash">Your own place. No hotel searched.</p></div>`;
  const stayBlocks = blocks.filter((x) => x.kind === 'stay' || x.kind === 'own');
  const staysHtml = one ? stayCard(staysB[0]) : `<div class="sect">
          <div class="sect-h"><h4>${staysB.length === 1 && stayBlocks.length === 1 ? 'Stay' : 'Stays'}</h4></div>
          ${planPart('multi:stays', () => stayBlocks.map((x) => (x.kind === 'own' ? ownCard(x) : cityCard(x))).join(''))}
        </div>`;

  // The why line: on 1 city the AI's checked line when it agrees with the code-built trade-off (roadmap #2 (c), #59).
  const L = r.layout || null;
  const aiLine = one && L && L.why_lines && L.why_lines[plan.key];
  const aiWhy = plan.tradeoff && !plan.closest ? (aiLine && aiAgrees(aiLine, plan.tradeoff) ? `${plan.tradeoff.line}. ${aiLine}` : null) : aiLine;
  const why = () => (one
    ? `${aiWhy && headerLabel === plan.label ? `<p class="pwhy">${nwText(aiWhy)}</p>` : `${headerLabel === plan.label ? `<p class="pwhy">${nwText(whyText(plan, b, DATA.airports))}</p>` : ''}`}${planCaveatsHtml(plan)}`
    : `<p class="pwhy">${nwText(multiWhy(plan, b, places, DATA.airports))}</p>${planCaveatsHtml(plan)}`);
  // A hop by land is a line, not a booking: today's "Train or bus between" note (and the one-way note) on 2 cities.
  const notes = one ? [] : planTry('multi:notes', () => multiNotesOrder(r.notes).filter((x) => x.code === 'multi_one_way' || x.code === 'multi_between' || x.code === 'own_stay'), []);
  const breakdown = one ? () => breakdownRows(plan) : () => multiBreakdown(plan, b, places);
  const parts = {
    why: planPart(`${pre}why`, why),
    ...(one ? {} : { notes: planPart('multi:notes', () => notes.map((x) => `<p class="small${noteInfo(x)}" style="margin-top:10px"><span class="dotnote"></span>${esc(noteText(x, b))}</p>`).join('')) }),
    // Roadmap #16: the day-by-day timeline, then each city's guide (roadmap #25).
    journey: planPart(`${pre}journey`, () => tripDaysHtml(one ? tripDays(plan, cp) : multiTripDays(plan, c), tripCalHtml(plan, cityNames))) + planPart(`${pre}guides`, () => cityGuidesHtml(staysB.map((x) => x.place))),
    flight_timeline: flightsHtml,
    stays: staysHtml,
    breakdown: planPart(`${pre}costs`, () => `<details class="brk"><summary class="ul">Price breakdown</summary>
          <table class="tbl stack"><caption class="sr">Price breakdown</caption>
            <tbody>${breakdown().map((x) => `<tr><td class="head">${esc(x.item)}</td><td class="r num" data-l="">${esc(x.amount)}</td></tr>`).join('')}</tbody>
          </table>
        </details>`),
  };
  // Decision #59: the AI layout orders the 1-city page; 2 cities keep today's fixed order.
  const order = one ? planTry('order', () => layoutSections(L, 'plan_page'), ['why', 'journey', 'flight_timeline', 'stays', 'breakdown', 'book'])
    : ['why', 'notes', 'journey', 'flight_timeline', 'stays', 'breakdown'];
  const strip = one ? () => stripCells(plan, b, c) : () => multiStripCells(plan, b, rows || []);
  const handoff = one ? () => handoffBlocks(plan, cp) : () => multiHandoffBlocks(plan, c);
  app().innerHTML = `
  <div class="planview">
    <aside class="ghostrail" aria-hidden="true"><p>Your trip</p><p style="margin-top:8px">${esc(S.text.slice(0, 60))}${S.text.length > 60 ? '…' : ''}</p></aside>
    <div class="panel" role="region" aria-label="${esc(plan.label)} plan">
      ${backToPlansHtml()}
      <div class="ph"><span class="small" style="color:${headerColor};font-weight:500">${esc(headerLabel)}</span>${planPart(`${pre}head-acts`, () => planHeadActs(key))}</div>
      <div class="pbody">
        <h3 tabindex="-1">${title}</h3>
        ${planPart(`${pre}trip-bar`, () => tripSpanHtml(tripBar(plan, cp), blockIds(blocks)))}
        ${planPart(`${pre}strip`, () => tripStripHtml(strip()))}
        <span class="r13">${esc(R13_LABEL)}</span>${planPart(`${pre}stale`, () => planStaleHtml())}
        ${order.filter((id) => id in parts).map((id) => parts[id]).join('\n\n        ')}
        ${byg ? planPart(`${pre}before-you-go`, () => beforeGoHtml(byg)) : ''}
      </div>

      <div class="book${one ? '' : ' multi'}${S.bookOpen ? ' open' : ''}" id="book"${S.bookOpen ? '' : ' inert'}><div class="in">
        ${bookHeadHtml(book.rows.length)}
        <p class="lead" tabindex="-1">${esc(book.lead)}</p>
        ${planPart(`${pre}book-covers`, () => `<p class="bcov"><span class="num strong">${esc(fmtMoney(plan.total))}</span> covers: ${esc(planIncludes(plan, b, planCabinPhrase(plan)))}.</p>`)}
        ${planPart(`${pre}handoff`, () => handoffHtml(handoff()))}
        ${!one && book.not_booked ? `<p class="notbooked">${esc(book.not_booked)}</p>` : ''}
        <p>${esc(book.note)}${S.sample ? ' These are sample links to placeholder sites.' : ''}</p>
      </div></div>
      <div class="pbar">
        <p class="t num"><span id="tot">${esc(fmtMoney(plan.total))}</span><small id="tSub">${esc(partyTotalLine(n, plan.per_person))}${S.sample ? ' · sample data' : ''}${unconfHtml(unconfirmedTotalLine(one ? [plan.flight] : plan.flights), 'span', '. ')}${ONE ? `<span class="sr">. </span><span class="tcov" title="${esc(planTry(`${pre}covers-full`, () => planIncludes(plan, b, planCabinPhrase(plan)), ''))}">${esc(planTry(`${pre}covers`, () => totalCovers(plan, b.budget, planCabinPhrase(plan), b, true), ''))}</span>` : ''}</small>${one ? `<span class="chgd" id="chg">${esc(changeNote)}</span>` : ''}</p>
        <button class="btn" type="button" id="bookBtn" aria-expanded="${S.bookOpen}" aria-controls="book">Book →</button>
      </div>
    </div>
  </div>`;

  // 1 city: the other plans' stays open in place, and any of them (or a flight) can be swapped in (D-03).
  app().querySelectorAll('[data-alts]').forEach((btn) => btn.addEventListener('click', () => {
    const tbl = document.getElementById(btn.dataset.alts);
    const open = tbl.classList.toggle('showalts');
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? 'Hide' : btn.dataset.closed;
  }));
  app().querySelectorAll('[data-choose]').forEach((btn) => btn.addEventListener('click', () => {
    const [part, id] = btn.dataset.choose.split(':');
    const offer = (part === 'flight' ? r.flights : r.stays).find((o) => o.id === id);
    const next = swapPart(currentPlan(key), part, offer, b, r.plans[0].total, r.staysFor);
    S.swaps[key] = next;
    renderPlan(key);
    const what = part === 'flight' ? `Flight changed to ${offer.airline}` : `Stay changed to ${offer.name}`;
    const diff = next.delta === 0 ? '' : `, ${next.delta > 0 ? 'plus' : 'minus'} ${fmtMoney(Math.abs(next.delta))}`;
    announce(`${what}. Total ${fmtMoney(next.total)}${diff}.`);
  }));
  planTry(`${pre}wire-book`, () => wireBook());
  planTry(`${pre}wire-trip-bar`, () => wireTripSpan());
  if (byg) planTry(`${pre}wire-before-you-go`, () => wireBeforeGo(byg));
  planTry(`${pre}wire-guides`, () => wireCityGuides()); // roadmap #25
  // The photos and each stay's details (decision #78: once per stay), from the stay blocks.
  PHOTO_ROWS = one
    ? new Map(st ? [st.current, ...st.others].map((x) => [x.id, { ...x, maps: mapsFor(x, cityNames[0]) }]) : [])
    : new Map((rows || []).map((x) => [x.id, { ...x, maps: mapsFor(x, x.city) }]));
  planTry(`${pre}wire-photos`, () => wirePhotos());
  planTry(`${pre}details`, () => planHotelInfo(staysB.map((x) => x.offer), () => renderPlan(key)));
  return true;
}

// ---- PLAN-1: Your plan never goes blank -----------------------------------------------------------
// Kamal (rev 00243): "The Plan page is blank now, nothing is shown." One part threw (a swapped plan's why line) and the
// whole page went with it, with nothing in the server log. Now each part is drawn on its own: a part that throws shows
// one short note in its place, the rest still draws, and the error goes to the server log (POST /api/client-error:
// where it happened and the error's own words, never the trip, the traveler or any price).
export const PLAN_PART_NOTE = "This part of your plan couldn't be shown just now. Everything else is below; reloading may bring it back.";
const planErrHtml = () => `<p class="small ash planerr" role="note">${esc(PLAN_PART_NOTE)}</p>`;
/** fn(), or `fallback` when it throws (reported once as plan:<where>). */
function planTry(where, fn, fallback = undefined) {
  try { return fn(); } catch (e) { reportClientError(`plan:${where}`, e); return fallback; }
}
/** A part's HTML, or the short note when drawing it throws. */
function planPart(where, fn) {
  const html = planTry(where, fn, null);
  return html === null || html === undefined ? planErrHtml() : html;
}
const CLIENT_ERRORS = { sent: new Set(), n: 0 };
/** Tell the server log what broke (where + the error's own message and top frames). At most 10 a page, each once. Never throws. */
function reportClientError(where, e) {
  try {
    const message = String((e && e.message) || e || '').slice(0, 200);
    const key = `${where}|${message}`;
    if (typeof console !== 'undefined' && console.warn) console.warn(`[itinera] ${where}:`, e);
    if (CLIENT_ERRORS.sent.has(key) || CLIENT_ERRORS.n >= 10) return;
    CLIENT_ERRORS.sent.add(key);
    CLIENT_ERRORS.n += 1;
    const stack = String((e && e.stack) || '').split('\n').slice(1, 5).join('\n').slice(0, 600);
    if (BACKEND && BACKEND.clientError) Promise.resolve(BACKEND.clientError({ where, message, stack })).catch(() => {});
  } catch { /* reporting is a nicety */ }
}

// ---- Roadmap #10: Your trips ---------------------------------------------------------------
// The last 10 trips searched or opened in this browser (src/ui/trips.js), each reopening its
// share link (no search). Tick two to compare them side by side: each is read from its stored
// snapshot with the existing loadRun (GET /api/runs/<id>/trip; no provider call). Nothing leaves
// the browser except those reads. The prototype keeps its runs in the tab, so its list does too.

const TRIPS_UI = { sel: [], runs: new Map(), token: 0, confirmClear: false };
const myTripsStore = () => tripsStore(Boolean(BACKEND && BACKEND.runsInTab));

/** Keep the trip on screen in Your trips (a search finished, or a share link opened). Never throws. */
function noteTrip() {
  if (!S.runId || !S.result || !S.brief) return;
  // Compare plans (#97): one row per trip: a version updates its trip's row (vsNoteTrip), never a row of its own.
  if (ONE && (S.versionOf || (vsOnScreen() && VS.list.length > 1))) { vsNoteTrip(); return; }
  try {
    // Roadmap #23: a re-checked trip keeps one row (it replaces the run it compared with), with its move.
    const change = S.priceChange && !S.sample ? { delta: pwMove(S.priceChange), of_run: S.priceChange.of_run } : null;
    recordTrip(myTripsStore(), tripEntry({ runId: S.runId, brief: S.brief, result: S.result, checkedAt: S.checkedAt, places: DATA.places, now: Date.now(), change, summary: ONE ? opSummaryItems() : null }));
  } catch { /* the list is a convenience: the trip itself is unaffected */ }
}

/** Leaving Plans: keep the pair on screen with the trip's row, when it isn't the lowest-price plan. */
function noteTripChoice() {
  try {
    if (!S.runId || !S.result || S.result.multi || !S.mix || S.mix.for !== S.result) return;
    const lead = S.result.plans[0];
    const same = lead && lead.flight && lead.stay && lead.flight.id === S.mix.f && lead.stay.id === S.mix.s;
    const e = tripEntry({ runId: S.runId, brief: S.brief, result: S.result, checkedAt: S.checkedAt, chosen: same ? null : { f: S.mix.f, s: S.mix.s }, places: DATA.places });
    updateTrip(myTripsStore(), S.runId, { chosen: e.chosen || null });
  } catch { /* as above */ }
}

function tripRowHtml(t, now, sel) {
  // DISCOVER-1: a discovery is one row; it opens on the first page with the same cards (0 calls), nothing to compare.
  if (t.ideas) {
    const id = `tr_${t.run_id.slice(0, 8)}`;
    return `<li class="trow tideas">
    <span class="tpick" aria-hidden="true"></span>
    <div class="tmain"><a class="ttl" id="${id}" href="#/" data-dopen="${esc(t.run_id)}">${esc(t.title)}</a>
      <p class="tmeta">${esc(tripMeta(t, now))}</p></div>
    <button class="ul trm" type="button" data-trm="${esc(t.run_id)}" data-confirm="${esc(`Remove ${t.title} from Your trips`)}" aria-label="${esc(`Remove ${t.title}`)}">Remove</button>
  </li>`;
  }
  const on = sel.includes(t.run_id);
  const full = !on && sel.length >= TRIPS_COMPARE;
  const id = `tr_${t.run_id.slice(0, 8)}`;
  return `<li class="trow${on ? ' on' : ''}">
    <label class="tpick"><input type="checkbox" data-tpick="${esc(t.run_id)}"${on ? ' checked' : ''}${full ? ' disabled' : ''} aria-describedby="${id}"><span>Compare trips</span></label>
    <div class="tmain"><a class="ttl" id="${id}" href="#/trip/${esc((t.versions && t.versions.open) || t.run_id)}">${esc(t.title)}</a>
      <p class="tmeta num">${esc(tripMeta(t, now))}</p></div>
    <button class="ul trm" type="button" data-trm="${esc(t.run_id)}" data-confirm="${esc(`Remove ${t.title} from Your trips`)}" aria-label="${esc(`Remove ${t.title}`)}">Remove</button>
  </li>`;
}

function tripsStatusText(list, sel) {
  if (list.length < TRIPS_COMPARE) return '';
  return sel.length === 0 ? 'Tick two trips to compare them.' : sel.length === 1 ? 'Tick one more to compare.' : 'Comparing two trips below.';
}

/**
 * Roadmap #10: the Your trips page (exported for tests). o = { list, sel, now, inTab, confirmClear }.
 * No trips → the calm empty state with Plan a trip.
 */
export function tripsPageHtml({ list, sel = [], now = Date.now(), inTab = false, confirmClear = false, stars = [] }) {
  const where = inTab ? 'in this tab' : 'in this browser';
  if (!list.length) {
    return `<div class="static trips">
      <h2 tabindex="-1">Your trips</h2>
      <section class="tempty" aria-label="No trips yet">
        <p>Trips you plan ${where} will appear here, so you can reopen or compare them.</p>
        <p class="acts"><a class="btn" href="#/">Plan a trip →</a></p>
      </section>
      ${starredListHtml(stars)}
    </div>`;
  }
  return `<div class="static trips">
    <h2 tabindex="-1">Your trips</h2>
    <p>The last ${TRIPS_MAX} trips you planned ${where}. They stay on this device; open one to see its plans again, no new search.</p>
    <ul class="tlist" aria-label="Your trips">${list.map((t) => tripRowHtml(t, now, sel)).join('')}</ul>
    <div class="tfoot"><p class="small ash tstat" id="tstat" tabindex="-1">${esc(tripsStatusText(list, sel))}</p>
      <button class="ul tclr" type="button" data-tclear="1" data-confirm="Clear all your trips from this list">${confirmClear ? `Clear all ${list.length}? Tap again` : 'Clear all'}</button></div>
    <div id="tcmp"></div>
    ${starredListHtml(stars)}
  </div>`;
}

/**
 * STAR-1: Your trips' "Starred hotels", by city, each with Unstar. A later search of that city shows them first
 * ("Your starred hotels"). Kept with the signed-in traveler (/api/stars).
 */
export function starredListHtml(stars = []) {
  if (!stars.length) return '';
  const cities = [...new Set(stars.map((x) => x.city))];
  return `<section class="tstars" aria-labelledby="tsH"><h3 id="tsH">Starred hotels</h3>
    <p class="small ash">A search of the city shows these first, priced for its dates.</p>
    ${cities.map((c) => `<h4 class="tsc">${esc(cityName(c) || c)}</h4><ul class="tslist">${stars.filter((x) => x.city === c).map((x) => `<li><span class="strong">${esc(x.name)}</span>${x.stars ? ` <span class="ash">· ${'★'.repeat(x.stars)}</span>` : ''}${x.area ? ` <span class="ash">· ${esc(x.area)}</span>` : ''}${starBtnHtml({ city_key: x.city, hotel_key: x.hotel_id, name: x.name })}</li>`).join('')}</ul>`).join('')}
  </section>`;
}

function renderTrips(focusSel) {
  clearTimers();
  const list = readTrips(myTripsStore());
  TRIPS_UI.sel = TRIPS_UI.sel.filter((id) => list.some((t) => t.run_id === id));
  app().innerHTML = tripsPageHtml({ list, sel: TRIPS_UI.sel, now: Date.now(), inTab: Boolean(BACKEND && BACKEND.runsInTab), confirmClear: TRIPS_UI.confirmClear, stars: STARS.list });
  if (list.length) {
    wireTrips();
    if (TRIPS_UI.sel.length === TRIPS_COMPARE) drawTripCompare();
  }
  if (focusSel) { const el = app().querySelector(focusSel); if (el) el.focus({ preventScroll: true }); }
}

function wireTrips() {
  const box = app().querySelector('.trips');
  if (!box) return;
  box.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-tpick]');
    if (!cb) return;
    const id = cb.dataset.tpick;
    TRIPS_UI.sel = cb.checked ? [...TRIPS_UI.sel.filter((x) => x !== id), id].slice(-TRIPS_COMPARE) : TRIPS_UI.sel.filter((x) => x !== id);
    TRIPS_UI.confirmClear = false;
    renderTrips(`[data-tpick="${id}"]`);
    if (TRIPS_UI.sel.length === TRIPS_COMPARE) announce('Comparing two trips. The comparison is below the list.');
  });
  box.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-trm]');
    if (rm) {
      const list = readTrips(myTripsStore());
      const i = list.findIndex((t) => t.run_id === rm.dataset.trm);
      removeTrip(myTripsStore(), rm.dataset.trm);
      TRIPS_UI.sel = TRIPS_UI.sel.filter((x) => x !== rm.dataset.trm);
      TRIPS_UI.confirmClear = false;
      const next = readTrips(myTripsStore());
      // Focus stays in the list: the next row's Remove (or the previous), else the title.
      const to = next[Math.min(i, next.length - 1)];
      renderTrips(to ? `[data-trm="${to.run_id}"]` : 'h2');
      announce('Trip removed from this list.');
      return;
    }
    if (e.target.closest('[data-tclear]')) {
      if (!TRIPS_UI.confirmClear && !e.itineraConfirmed) { TRIPS_UI.confirmClear = true; renderTrips('[data-tclear]'); return; }
      TRIPS_UI.confirmClear = false;
      TRIPS_UI.sel = [];
      clearTrips(myTripsStore());
      renderTrips('h2');
      announce('List cleared. Each trip still opens from its link.');
      return;
    }
    if (e.target.closest('[data-tcmpclear]')) {
      TRIPS_UI.sel = [];
      renderTrips('#tstat');
    }
  });
}

/** Read one kept trip (memory first, for this page), with the backend's own reopen path. */
function loadTripRun(id) {
  if (TRIPS_UI.runs.has(id)) return Promise.resolve(TRIPS_UI.runs.get(id));
  if (S.runId === id && S.result) return Promise.resolve({ ok: true, run: { id, checked_at: S.checkedAt, brief: S.brief, result: S.result } });
  const load = BACKEND.loadRun ? Promise.resolve().then(() => BACKEND.loadRun(id)) : Promise.resolve({ ok: false, reason: 'missing' });
  return load.catch(() => ({ ok: false, reason: 'offline' })).then((res) => {
    if (res && res.ok) TRIPS_UI.runs.set(id, res);
    return res || { ok: false, reason: 'missing' };
  });
}

function drawTripCompare() {
  const box = document.getElementById('tcmp');
  if (!box) return;
  const ids = TRIPS_UI.sel.slice(0, TRIPS_COMPARE);
  const token = ++TRIPS_UI.token;
  box.innerHTML = '<p class="small ash tcwait" role="status">Opening both trips…</p>';
  Promise.all(ids.map(loadTripRun)).then((answers) => {
    if (token !== TRIPS_UI.token || !document.getElementById('tcmp')) return;
    const list = readTrips(myTripsStore());
    const failed = answers.findIndex((a) => !a.ok);
    if (failed >= 0) {
      const names = ids.filter((id, i) => !answers[i].ok).map((id) => (list.find((t) => t.run_id === id) || { title: 'A trip' }).title).join(' and ');
      const m = tripUnavailable(answers[failed].reason);
      box.innerHTML = `<section class="mcmpp tcmpp" aria-labelledby="tcmpH"><div class="mcmphd"><h3 class="mcmph" id="tcmpH" tabindex="-1">${esc(m.title)}</h3><button class="ul mcmpclr" type="button" data-tcmpclear="1">Clear</button></div>
        <p class="mcmpd">${esc(`${names}. ${m.message}`)}</p></section>`;
      return;
    }
    const sums = answers.map((a, i) => tripSummary(a.run, (list.find((t) => t.run_id === ids[i]) || {}).chosen, DATA.places));
    box.innerHTML = tripCompareHtml(compareTrips(sums[0], sums[1], Date.now()));
    fadeIn(box.firstElementChild);
  });
}

/** Roadmap #10: two trips side by side (exported for tests); model = compareTrips(). */
export function tripCompareHtml(model) {
  return `<section class="mcmpp tcmpp" aria-labelledby="tcmpH">
    <div class="mcmphd"><h3 class="mcmph" id="tcmpH" tabindex="-1">Comparing two trips</h3><button class="ul mcmpclr" type="button" data-tcmpclear="1">Clear</button></div>
    <p class="mcmpd num">${esc(model.diff)}.</p>
    <table class="mcmpt" role="table">
      <caption class="sr">Two trips side by side. Rows that differ are marked.</caption>
      <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader"><span class="sr">Fact</span></th>${model.cols.map((col) => `<th scope="col" role="columnheader"><a href="#/trip/${esc(col.run_id)}">${esc(col.name)}</a></th>`).join('')}</tr></thead>
      <tbody role="rowgroup">${model.rows.map((r) => `<tr role="row"${r.differs ? ' class="dif"' : ''}><th scope="row" role="rowheader">${r.differs ? '<span class="dotnote" aria-hidden="true"></span>' : ''}${esc(r.label)}${r.differs ? '<span class="sr">, differs</span>' : ''}</th>${r.values.map((v, i) => `<td role="cell"><span class="mcmpk" aria-hidden="true">${esc(model.cols[i].name)}</span>${esc(v)}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>
    <p class="small ash mcmpkey"><span class="dotnote" aria-hidden="true"></span>Marked rows differ. Every figure is from each trip's saved search; prices may have changed since.</p>
  </section>`;
}

// ---- Static pages ----------------------------------------------------------------------

function renderHow() {
  const c = DATA.config;
  const fc = c.flight_checks;
  const sc = c.stay_checks;
  const rows = (list) => list.map(([a, b2]) => `<tr><td class="head">${esc(a)}</td><td data-l="">${esc(b2)}</td></tr>`).join('');
  const t = (cap, list, first = 'Check') => `<table class="tbl stack"><caption class="sr">${esc(cap)}</caption><thead><tr><th scope="col">${esc(first)}</th><th scope="col">Rule</th></tr></thead><tbody>${rows(list)}</tbody></table>`;
  app().innerHTML = `<div class="static">
    <h2 tabindex="-1">How we pick plans</h2>
    <p>Every plan is one flight and one stay. Each must pass every check below, plus any preference you turn on. Among the ones that pass, the lowest total comes first; at most two alternatives each change one part for one reason.</p>
    <h4>A good flight</h4>${t('Flight checks', [
      ['Stops', `At most ${fc.F1_max_stops} stop each way`],
      ['Journey time', `Each direction at most ${fc.F2_max_journey_ratio} × the fastest offer on the route`],
      ['Safe connections', `${fc.F3_min_layover_domestic_min} min to ${fc.F3_max_layover_min / 60} h (${fc.F3_min_layover_international_or_terminal_change_min} min with immigration or a terminal change), same airport, one ticket. ${SEPARATE_TICKETS_TEXT}`],
      ['Sensible hours', `Departs at or after ${fmtTime(fc.F4_earliest_departure)}; doesn't land between midnight and ${fmtTime(fc.F4_earliest_arrival)}`],
      ['Honest price', `Fare incl. taxes known; bags added (1 carry-on each, a checked bag each from ${fc.F5_checked_bag_from_nights} nights), estimated if the source doesn't say`],
    ])}
    <h4>A good stay</h4>${t('Stay checks', [
      ['Location', `At most ${sc.S1_max_minutes_to_anchor} min on foot or by transit to where you want to be`],
      ['Time to your place', TIME_TO_PLACE_TEXT], // R33 (L4-D7)
      ['Reviews', `They rank stays, they don't remove them: plans use stays rated ${sc.S2_min_score_out_of_10.toFixed(1)} / 10 or more from at least ${sc.S2_min_reviews} reviews while any fits; a lower score, few reviews or no score comes after. If you ask for a rating, it's a check`],
      ['Fits the party', `Sleeps everyone, at most ${sc.S3_max_adults_per_room} adults per room, when the source states it. When it doesn't, the stay is shown after the others and says so`],
      ['Private', 'No dorm beds or shared bathrooms. When the source does not state the bathroom, the stay is shown and says so (hostels and guesthouses rank low)'],
      ['Honest price', 'Rate × nights + taxes + mandatory fees; unknown fees are labeled'],
    ])}
    <h4>The plans</h4>${t('Plan rules', [
      ['Lowest price', 'Lowest total trip cost, with a well-rated stay while one fits; ties go to the shorter journey'],
      ['Fastest', `Shortest journey with the Lowest price stay, if it saves at least ${c.plans.fastest_min_saving_min / 60} h`],
      ['Best located', `Closest stay with the Lowest price flight, if at least ${c.plans.best_located_min_closer_min} min closer`],
      ['More comfort', `The Lowest price flight with the stay that has the most stars (as the source lists them), then the best reviews, if it has more stars or reviews at least ${c.plans.comfort_min_review_gain} higher`],
      ['Cost cap', `Fastest and Best located cost at most ${c.plans.alternative_cost_cap_ratio} × Lowest price and stay within your budget; More comfort ${c.plans.comfort_cap === 'budget' ? `may use your whole budget (without one, at most ${c.plans.alternative_cost_cap_ratio} ×)` : `costs at most ${c.plans.alternative_cost_cap_ratio} × Lowest price, within your budget`}`],
    ], 'Plan')}
    <h4>Prices</h4><p>Every price shows its source, its type and its age: "checked live" (we asked the site during this search), "seen … ago" (a price saved from the site, not a quote; it may have changed), or "our estimate". ${BACKEND.sample ? 'In this version every price is sample data, not a real price. ' : ''}Rules version ${esc(c.version)}.</p>
  </div>`;
}

/** DEMO-1 (#111): "How it's built", one screen: the agent loop, the guardrails, the data, the cost, who built it. */
export const ABOUT_BLOCKS = [
  ['The agent loop', 'Each message goes to a language model with a set of tools: read the trip, search, compare versions, find places, and press any control on the page, the same ones you can. Anything that costs money, like a search or a fare check, waits for your yes. It runs on Claude today; the loop itself is model-agnostic.'],
  ['Guardrails', 'Every number on screen comes from data, never from the model. Code checks that each action the model claims really happened, and that what it says about your trip matches the page. Places it suggests must be real, with an airport in reach. Daily caps bound searches, messages and spend.'],
  ['Real data', 'Flights from Ignav (live fares) and Travelpayouts (cached fares). Hotels from LiteAPI (live rates). Maps from OpenStreetMap. Each price shows its source and when it was checked; you book each part with its provider.'],
  ['Cost per trip', 'A planned trip costs a few cents: about a tenth of a cent per chat message, a fraction of a cent to read the trip and lay out the page, and about half a cent of flight calls for a two-city search. Hotel rates have no per-call fee.'],
  ['Who built it', 'Built by Kamal with a team of AI agents: a project lead, engineers, a product manager and a designer, each an agent, with Kamal deciding what ships.'],
];
function renderAbout() {
  app().innerHTML = `<div class="static about">
    <h2 tabindex="-1">How Itinera is built</h2>
    <p class="lede">An AI agent plans the trip with you. Code keeps it honest.</p>
    <div class="aboutgrid">${ABOUT_BLOCKS.map(([h, t]) => `<section><h4>${esc(h)}</h4><p>${esc(t)}</p></section>`).join('')}</div>
    <p class="small">${BACKEND.sample ? 'This copy runs on sample data: nothing is live, booked or paid. ' : 'Nothing is booked or paid here. '}Prices and availability aren't guaranteed; confirm the final price with each provider.</p>
  </div>`;
}

// ---- One page, one conversation (docs/design/one-page.md; ITINERA_ONE_PAGE) ----------------------
// One page that builds downward in place: the summary line, a quiet status line, then sections
// (the three plans, then the chosen plan: day by day, flight, stay, costs, before you go, and the
// sections the traveler asks to see). The conversation drives it (src/ui/chat.js startAskOnePage):
// the trip check's questions are chat turns, and the AI arranges the page with one view-only tool,
// `show` (src/ui/onepage.js showApply, the same code the server checks it with).
// The plan's parts are the Plan page's own markup and wiring: renderPlan draws into a hidden scratch
// box (#opmain) and its parts are moved into their sections, then trimmed to the controls diet (§3).
// Facts, prices and money stay in code (#57); the first search starts by itself once nothing is left
// to settle (Kamal's choice 2), every later one only after a typed yes (G1, run_search).

const OP = {
  harvesting: false, // renderPlan is drawing into the scratch box for the one page
  reading: false, // the first words are being read
  asking: null, // the question asked in the chat now (a brief question)
  asked: [], // question ids already asked in the chat (one per turn, ≤ 3)
  aiDone: [], // AI questions the traveler answered in words
  answers: [], // fallback (no Ask): the traveler's answers, read again with the trip text
  autoKey: '', // the brief the first search started for, so it starts once per brief
  chosen: null, // the chosen plan's key
  arr: null, // the arrangement (onepage.js) of the sections on the page now
  arrKey: '', // which trip's arrangement it is (sessionStorage per trip)
  present: [], // the built-in sections drawn now
  filters: null, // the chat's filter on flights-all / hotels-all (data, kept by "reset the page")
  lastShown: null, // the section the AI last showed (Esc in the composer focuses it)
  highlight: 0,
  answered: [], // trip-check fields the traveler answered (typed or picked): never asked again (Kamal: answers must stick)
  theme: 'classic', // the look the traveler picked (onepage.js OP_THEMES), kept per user
  ready: false, // the traveler asked to plan or search (Kamal, 2026-11-22): only then does the first search start
  offered: '', // the brief the "ready to search" offer was said for (said once)
  promise: false, // UX-2 (H9): the question asked now said "… and we'll start the search": answering it is the go-ahead
  seenBy: new Map(), // UX-2 (H10), UX-3 (H13): per run (a trip, each version), the steps the traveler has opened (the bar's next step is one not seen yet)
  seenSeed: null, // UX-3 (H13): { run, steps } the next run's seen steps start from (a new search: Flights + the hotels it kept)
  homeNote: '', // UX-2 (M5): the trip just left, said once on the first page ("Your Lisbon trip is saved in Your trips")
  prev: null, // the trip "start over" left (decision #93): "go back to my results" and Back bring it back as it was
  home: null, // DEMO-1: their home city once confirmed or said ({ city, name }, kept per user in prefs): never asked again
  themePicked: false, // round 6: a look picked in this tab since it opened (the store's answer then never overrides it)
  gen: 0, // Home: bumped by every fresh start, so a reading still on its way can't bring the trip back
  left: null, // Home during a search: { token } of the search left running (it joins Your trips when done)
  trail: [], // where the traveler has been on the page, oldest first (the chat's "go back two steps")
  opening: null, // a saved trip loading from the store (the chat's next move waits for it)
  landing: null, // backlog 3: what the traveler was looking at when the plans landed (held where it was)
  was: '', // backlog 3: the state drawn before (the first page rises in when it comes back)
  routed: null, // backlog 3: the hash just drawn and when (the browser's hashchange for it doesn't draw it twice)
  carry: null, // UX-1 (M1): the traveler's picks, carried into a new search of the trip ({ multi, flights, hotels })
  keepRefs: new Set(), // UX-1 (M1): the picks kept by the new search (their own picks there too: never folded)
  // Approved item 6 (the AI owns the page): each card grid's arrangement (src/curation/arrange.js).
  stepRun: '', // the trip the grids' arrangements below belong to
  stepChatMap: {}, // scope → the arrangement the traveler asked for in the chat (wins over the AI's; kept in the tab)
  stepUsed: {}, // scope → the arrangement a grid was last drawn with (held while the traveler stays on it: CALM-3)
  stepNow: new Set(), // the grids drawn by the last draw of the step
  stepPrev: new Set(), // the grids drawn by the draw before it
  gopen: new Set(), // 'scope|group' folds the traveler opened
  askedRefs: new Set(), // cards the traveler asked the chat to show (never folded)
  stepGroups: {}, // scope → its groups as drawn (titles, counts, folds), for the chat
  stepMissed: {}, // AI-6c: scope → the bases its arrangement asked for that no card of the grid fits ('nonstop' on a leg with none)
  pickedRefs: new Set(), // cards the traveler chose themselves (a tick, Choose, the chat): never folded
  stepResult: null, // the result the grids' state above was drawn for
  reread: "", // (c): the traveler words already read again with the trip after a go-ahead (once each)
};

const opById = (id) => document.getElementById(id);
const opSecEl = (id) => opById(`sec-${id}`);
const OP_ARR_KEY = (k) => `itinera.op.arr.${k || 'home'}`;

/** DEMO-1 (#111): a guest's sample trips (stored real runs, 0 calls to open): Home's quiet "Or try a sample" line. */
const guestDemo = () => (DATA && DATA.demo && DATA.demo.guest === true ? DATA.demo : null);
/** Roadmap 8 (#127): a signed-out visitor on /sample (the samples only; src/ui/backend-visitor.js, no network). */
const opVisitor = () => Boolean(guestDemo() && guestDemo().visitor === true);
const OP_VISITOR_OPENER = 'A sample: what Itinera made of one sentence. Look around the plans, flights and hotels. The chat opens once you have an invite.';
function opSampleHtml() {
  const d = guestDemo();
  if (!d || !d.trip) return '';
  const ideas = d.ideas ? ` <span aria-hidden="true">·</span> <button type="button" class="ul" id="dsSample">${esc(OP_COPY.sampleIdeas)}</button>` : '';
  return `<p class="opsample" id="opSample">${esc(OP_COPY.sampleLead)} <a class="ul" href="#/trip/${esc(d.trip.id)}">${esc(OP_COPY.sampleTrip)}</a>${ideas} <span class="opsamplec">${esc(d.trip.checked)}</span></p>`;
}

/** Roadmap 10: one calm line on Home when a flight or hotel source is failing as the page loads (app/page.tsx). */
function opProviderDownHtml() {
  const st = providerDownState(DATA && DATA.status && DATA.status.down);
  return st ? limitStateHtml(st, { role: 'status', cls: 'lstate-home' }) : '';
}

/** The one page's shell inside #app, drawn once and kept across every state (AC-N2). */
function opShell() {
  const root = document.getElementById('app');
  if (opById('op')) return opById('op');
  root.innerHTML = `<div class="op" id="op" data-state="empty">
    <section class="ophero" id="opHero" data-sec="hero">
      <h1 tabindex="-1">${esc(OP_COPY.headline)} <span>${esc(OP_COPY.headlineSub)}</span></h1>
      <p class="lede">${esc(OP_COPY.lede)}</p>${opSampleHtml()}${opProviderDownHtml()}
      <p class="ophomenote" id="opHomeNote" hidden></p>
      <div class="opheroslot" id="opHeroSlot"></div>
    </section>
    <section class="opvers opideas" id="sec-ideas" data-sec="ideas" aria-labelledby="dsTitle" hidden></section>
    <section class="opsum" id="sec-summary" data-sec="summary" aria-label="Your trip" hidden><p class="opasked" id="opAsked" hidden></p><p class="opsumline" id="opSumLine"></p></section>
    <section class="opstatus" id="sec-status" data-sec="status" hidden></section>
    <section class="opvers" id="sec-versions" data-sec="versions" aria-label="Versions of this trip" hidden></section>
    <nav class="opprogw" id="opProg" aria-label="Your picks" hidden></nav>
    <div class="opchatslot" id="opChatSlot"></div>
    <div class="opsecs" id="opSecs"></div>
    <div class="opbook" id="opBook" hidden></div>
    <div id="opmain" hidden></div>
  </div>`;
  // UX-2 (H10): "Suggested for you: … Change" on Your plan opens that hotel step.
  opById('sec-status').addEventListener('click', (e) => { const b = e.target && e.target.closest ? e.target.closest('[data-opsugg]') : null; if (b) opGoToStep(b.dataset.opsugg); });
  return opById('op');
}

/** Leaving the one page for a plain page (Your trips, How we pick, About): the shell goes, the chat stays. */
function opTeardown() {
  const root = document.getElementById('app');
  // The conversation sits in the page only while centred (the first page): it stays when the page goes.
  const panel = document.getElementById('askPanel');
  if (panel && opById('op') && opById('op').contains(panel)) document.body.appendChild(panel);
  if (opById('op')) root.innerHTML = '';
}

function opState() {
  if (!opById('op')) return 'page';
  if (S.result) return OP.chosen ? 'plan' : 'results';
  if (S.searchState === 'running') return 'searching';
  if (!S.brief && /^#\/trip\//.test(location.hash || '')) return 'searching'; // a saved trip opening: the chat docks at once (polish #10)
  if (OP.reading) return 'reading';
  if (!S.brief) return 'empty';
  return 'asking';
}

function opSetState(st) {
  const op = opShell();
  op.dataset.state = st;
  opById('opHero').hidden = st !== 'empty';
  document.body.dataset.opState = st;
  // Backlog 3: a saved trip's link reserved the page's height before the script ran (app/page.tsx); the state does now.
  document.body.classList.remove('opopen');
  if (st !== 'empty') document.body.classList.remove('opfirst');
  // Home, start over: the first page rises back in (opacity and 8 px; none with reduced motion).
  if (st === 'empty' && OP.was && OP.was !== 'empty') calmRise(opById('opHero'), { from: 0.6 });
  OP.was = st;
  // UX-2 (M5): the first page right after a trip says once, calmly, where that trip is kept (it never seems lost).
  const note = opById('opHomeNote');
  if (note) {
    if (st !== 'empty') OP.homeNote = '';
    note.hidden = !OP.homeNote;
    note.innerHTML = OP.homeNote ? `Your ${esc(OP.homeNote)} is saved in <a href="#/trips">Your trips</a>.` : '';
  }
  opShowProgress(st); // Kamal (Home): the pinned strip with Home, past the start page
  dsDraw(); // DISCOVER-1: the ideas board belongs to the first page (a wish in the main box starts it)
  const sw = opById('opThemeSw'); // Kamal, round 6 (5): the look switch is for the start page only
  // G11 (review 5): a guest's Home has no look menu.
  if (sw) { sw.hidden = st !== 'empty' || Boolean(guestDemo()); if (sw.hidden) { const pop = opById('opThemePop'); if (pop && !pop.hidden) { pop.hidden = true; opById('opThemeBtn').setAttribute('aria-expanded', 'false'); } } }
}

/** The summary line: read-only (no tab stop), redrawn on any brief change (AC-N7). */
function opDrawSummary() {
  const box = opById('sec-summary');
  if (!box) return;
  if (!S.brief) {
    box.hidden = !OP.reading;
    if (OP.reading) opById('opSumLine').innerHTML = `<span class="opsi op-open">${esc(themeOf(OP.theme).loading)}</span>`;
    return;
  }
  box.hidden = false;
  opDrawAsked();
  opById('opSumLine').innerHTML = summaryHtml(opSummaryItems());
  opPinOffset();
}

/**
 * G2 (review 5): above a trip's summary, the traveler's own sentence in quotes, and for a sample its stored note on how
 * that sentence was read (data from the sample file). Only with results: while a trip is read, its words are in the chat.
 */
function opDrawAsked() {
  const el = opById('opAsked');
  if (!el) return;
  const text = S.result ? String(S.text || '').trim() : '';
  const note = text && S.readNote && S.readNote.run === S.runId ? S.readNote.text : '';
  el.hidden = !text;
  el.innerHTML = text ? `<span class="opaskedq"><span class="opaskedl">Asked</span> “${esc(text)}”</span>${note ? `<span class="opaskednote">${esc(note)}</span>` : ''}` : '';
}

/** The summary line's items for the brief now (drawn above, and kept with the trip in Your trips: AI-6c). */
function opSummaryItems() {
  if (!S.brief) return [];
  return pfSummary(summaryItems(briefChips(S.brief), S.result ? [] : opOpenQuestions(S.brief)));
}

/** The status line's contents (one quiet line, or the search's steps while it runs). */
function opStatus(html) {
  const box = opById('sec-status');
  if (!box) return;
  box.hidden = !html;
  box.innerHTML = html || '';
}

/**
 * The questions still open: the brief's own (≤ 3), less every one the traveler already answered.
 * Read from the brief and the answered list, so a field that is set is never asked again (Kamal:
 * he gave his dates three times). An AI question is done once answered in words.
 */
function opOpenQuestions(b) {
  return (b && b.questions ? b.questions : []).filter((q) => (q.ai ? !OP.aiDone.includes(q.ai) : !(OP.answered.includes(q.id) && opHasAnswer(b, q.id))));
}

/** Hotfix (Kamal, live 2026-11-22): an answered field counts only while the brief still holds its answer (a later change can clear the nights split). */
function opHasAnswer(b, id) {
  if (id === 'city_nights') return Array.isArray(b.cities) && b.cities.every((c) => Number.isInteger(c.nights));
  if (id === 'between') return Boolean(Array.isArray(b.between) && b.between.length && b.between.every((h) => h && h.mode)); // P5: every hop answered
  if (id === 'dates') return Boolean(b.dates && b.dates.start);
  if (id === 'travelers') return Boolean(b.travelers && Number.isInteger(b.travelers.adults));
  if (id === 'origin' || id === 'destination') return Boolean(b[id] && b[id].value);
  return true;
}

/** The trip-check fields a change touches (ops from the chat's tools, or a pick). */
const OP_Q_FIELDS = ['dates', 'origin', 'destination', 'travelers', 'city_nights', 'between'];
function opMarkAnswered(ids) {
  for (const id of ids) if (OP_Q_FIELDS.includes(id) && !OP.answered.includes(id)) OP.answered.push(id);
}
const opFieldOf = (b, id) => (!b ? null : id === 'city_nights' ? (b.cities || []).map((c) => c.nights) : b[id]);

/** After a re-read, every answered field keeps the traveler's answer (the reader may have read the trip text afresh). */
function opKeepAnswered(next, old) {
  const b = JSON.parse(JSON.stringify(next));
  for (const id of OP.answered) {
    if (id === 'city_nights') { if (Array.isArray(old.cities) && Array.isArray(b.cities)) b.cities = b.cities.map((c, i) => ({ ...c, nights: (old.cities[i] || {}).nights ?? c.nights, mark: (old.cities[i] || {}).mark || c.mark })); }
    else if (old[id] !== undefined) b[id] = JSON.parse(JSON.stringify(old[id]));
  }
  if (OP.answered.includes('dates') && b.dates && b.dates.start) b.dates.mark = old.dates && old.dates.mark === 'inferred' ? 'inferred' : 'set';
  return finishBrief(b, DATA.places);
}

// ---- The draft trip in this tab: answers survive a reload (sessionStorage) ----------------------
const OP_DRAFT_KEY = 'itinera.op.draft';
function opSaveDraft() {
  try {
    if (!S.brief || S.result) { sessionStorage.removeItem(OP_DRAFT_KEY); return; }
    sessionStorage.setItem(OP_DRAFT_KEY, JSON.stringify({ text: S.text, readText: S.readText || null, brief: S.brief, answered: OP.answered, aiDone: OP.aiDone, asked: OP.asked, answers: OP.answers, ready: OP.ready, offered: OP.offered, ...(S.searchState === 'running' ? { searching: true, run: S.liveRun || '' } : {}) }));
  } catch { /* the draft is a nicety; the page still works */ }
}
function opLoadDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(OP_DRAFT_KEY) || 'null');
    if (!d || !d.brief || typeof d.brief !== 'object' || !Array.isArray(d.brief.questions)) return false;
    Object.assign(S, { text: d.text || '', readText: d.readText || null, brief: d.brief, config: DATA.config, relaxed: [], undo: [] });
    Object.assign(OP, { answered: d.answered || [], aiDone: d.aiDone || [], asked: d.asked || [], answers: d.answers || [], ready: d.ready !== false, offered: d.offered || '' });
    // A reload while the search ran: its run is picked up by id; without one (it hadn't started), nothing is searched.
    if (d.searching === true) return { searching: true, run: typeof d.run === 'string' && /^[0-9a-f-]{36}$/.test(d.run) ? d.run : '' };
    return true;
  } catch { return false; }
}

// ---- The clarifying questions as the existing components, inside the chat (Kamal, round 2) --------
// The same markup as Check your trip (questionHtml, the date panel); a pick sets the brief at once
// (as a tap did), is echoed as the traveler's words, and the next question comes. The traveler can
// still answer in words instead. Between the cities adds "Let's discuss it in chat".
const OP_DISCUSS = "Let's discuss it in chat";
function opQuestionWidget(box) {
  const q = OP.asking;
  // NOAIR-2: the airport question after a search with no flights is asked over that (plan-less) result: its buttons show.
  const overResult = S.result && !(S.result.no_flights && !S.result.plans.length && String(q && q.ai || '').startsWith('airport_nf'));
  if (!box || !q || overResult || !S.brief) { if (box) box.remove(); return; }
  const b = S.brief;
  const i = b.questions.indexOf(b.questions.find((x) => x.id === q.id && x.text === q.text));
  if (i < 0) { box.remove(); return; }
  const last = opOpenQuestions(b).length === 1 && BACKEND.canSearch(b).ok;
  // Roadmap Now #2: the AI's places for the month, once; the chips are drawn again when they land.
  if (b.questions[i].kind === 'city' && !HP.places) hpLoad().then(() => { if (OP.asking === q && box.isConnected) opQuestionWidget(box); });
  let html = questionHtml(b.questions[i], i, last);
  // The words are the turn above; the component keeps only its choices.
  html = html.replace(/^<div class="q"><p>[\s\S]*?<\/p>/, '<div class="q opq">');
  if (q.id === 'between') html = html.replace(/<\/div><\/div>$/, `<button type="button" aria-pressed="false" data-opdiscuss="1">${esc(OP_DISCUSS)}</button></div></div>`);
  box.innerHTML = html;
  const dp = box.querySelector('.datepanel');
  if (dp) mountDatePanel(dp, { inline: true, last, onPick: (start, end) => opPick(q, { dates: { start, end } }, fmtDateRange(start, end)) });
  box.querySelectorAll('[data-q]:not(.datepanel)').forEach((el) => el.addEventListener('click', () => {
    if (el.dataset.opt !== undefined) opPick(q, { opt: Number(el.dataset.opt) }, el.textContent.replace(/\s*→\s*$/, ''));
    else if (el.dataset.city) opPick(q, { city: el.dataset.city }, el.textContent.replace(/\s*→\s*$/, ''));
    else if (el.dataset.cityname) askSendWords(el.dataset.cityname); // a place the page doesn't know yet: their words, read as typed
    else if (el.dataset.ages) {
      const ages = [...box.querySelectorAll('[data-age]')].map((x) => Number(x.value));
      if (ages.some((a) => !(a >= 0 && a <= 17) || Number.isNaN(a))) return;
      opPick(q, { ages }, `Ages ${ages.join(', ')}`);
    }
  }));
  const talk = box.querySelector('[data-opdiscuss]');
  if (talk) talk.addEventListener('click', () => { const c = opById('askIn'); if (c) { c.focus(); c.placeholder = 'Tell us how you would like to get between the cities…'; } });
}

/** A pick in a question's component: the brief changes at once, the answer sticks, the next question comes. */
function opPick(q, v, said) {
  const b = S.brief;
  const places = DATA.places;
  if (v.dates) S.brief = setBriefField(b, 'dates', v.dates, places);
  else if (v.city) S.brief = setBriefField(b, q.id, v.city, places);
  else if (v.ages) S.brief = setBriefField(b, 'travelers', { adults: b.travelers.adults, children: v.ages }, places);
  else if (q.ai) S.brief = answerAiQuestion(b, q, v.opt, places);
  else {
    const val = q.options[v.opt].value;
    if (q.id === 'travelers') S.brief = setBriefField(b, 'travelers', { adults: Number(val), children: [] }, places);
    else S.brief = setBriefField(b, q.id, val, places);
  }
  if (q.ai) OP.aiDone.push(q.ai); else opMarkAnswered([q.id]);
  askEcho(said);
  opAfterBrief();
}

/**
 * The theme picker, inside the chat: one radio group (Kamal, round 2). UX-1 (H1): one quiet row of five looks
 * (emoji and name; the feel is the tooltip) with Skip at its end, so the box where you type your trip stays on the
 * first screen at 768, 800 and 900 px high.
 */
function opThemeWidget(box) {
  if (!box) return;
  box.innerHTML = `<div class="opthrow"><fieldset class="opthemes"><legend class="sr">Pick a look</legend>${OP_THEMES.map((t) => `<label class="opthc" data-optheme="${esc(t.id)}" title="${esc(t.feel)}"><input type="radio" class="opthr" name="optheme" value="${esc(t.id)}"${t.id === OP.theme ? ' checked' : ''}><span class="opthe" aria-hidden="true">${esc(t.emoji)}</span><span class="opthn">${esc(t.name)}</span><small class="opthf sr">${esc(t.feel)}</small></label>`).join('')}</fieldset>`
    + '<button type="button" class="ul opthskip" data-opthskip="1" aria-label="Skip for now: Classic, and you can change it any time by asking" title="Keep Classic for now">Skip</button></div>';
  box.querySelectorAll('.opthr').forEach((r) => r.addEventListener('change', () => opPickTheme(r.value)));
  const skip = box.querySelector('[data-opthskip]');
  if (skip) skip.addEventListener('click', () => opPickTheme('classic', true));
}

function opMountWidget(box, kind) {
  if (kind === 'question') opQuestionWidget(box);
  else if (kind === 'findplans') opFindPlansWidget(box);
  else if (kind === 'datesprop') opDatesPropWidget(box);
  else if (kind === 'theme') opThemeWidget(box);
  else if (kind === 'profileq') opProfileQWidget(box);
  else if (kind === 'remember') opRememberWidget(box);
  else if (box) box.remove();
}

// ---- Themes (Kamal, round 2): a small token set each, remembered per user ----------------------
const OP_THEME_KEY = 'itinera.theme';
const OP_WELCOME = 'Welcome. Pick a look, or skip for now; you can change it any time.'; // UX-1 (H1): one line
function opApplyTheme(id) {
  const t = themeOf(id);
  OP.theme = t.id;
  document.documentElement.dataset.opTheme = t.id;
  askAvatar(t.emoji);
  opDrawArt(t.id);
  opThemeSwitchShow();
}

/** Kamal, round 6: the theme's picture behind the page (src/ui/art.js): one fixed layer, drawn once per theme. */
function opDrawArt(id) {
  const body = document.body;
  if (!body) return;
  let el = opById('opArt');
  if (!el) {
    el = document.createElement('div');
    el.className = 'opart';
    el.id = 'opArt';
    el.setAttribute('aria-hidden', 'true');
    body.prepend(el);
  }
  if (el.dataset.t === id) return;
  el.dataset.t = id;
  el.innerHTML = artHtml(id);
}

// ---- Kamal, round 6 (5): a quiet look switch on the start page ---------------------------------------
// The theme's emoji and name at the right of the header (ash; the theme's ink on hover and focus). It opens
// the five looks as one radio group; a pick applies at once and is kept like a pick in the chat (this tab and
// /api/prefs). Shown on the start page only (CSS): later, "change theme" in the chat does it.
const OP_SWITCH_CHEVRON = '<svg class="opthbc" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5 6.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function opThemeSwitch() {
  const head = document.querySelector('header.site');
  if (!head || opById('opThemeSw')) return;
  const box = document.createElement('div');
  box.className = 'opthsw';
  box.id = 'opThemeSw';
  box.innerHTML = `<button type="button" class="opthb" id="opThemeBtn" aria-expanded="false" aria-controls="opThemePop"></button>
    <fieldset class="opthpop" id="opThemePop" hidden><legend class="sr">Pick a look</legend>${OP_THEMES.map((t) => `<label class="opthpi"><input type="radio" class="opthpr" name="opthsw" value="${esc(t.id)}"><span class="opthsws" data-t="${esc(t.id)}" aria-hidden="true"></span><span aria-hidden="true">${esc(t.emoji)}</span><span>${esc(t.name)}</span></label>`).join('')}</fieldset>`;
  head.appendChild(box);
  const btn = opById('opThemeBtn');
  const pop = opById('opThemePop');
  const open = (on, focus) => {
    pop.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) {
      const cur = [...pop.querySelectorAll('.opthpr')].find((r) => r.checked);
      if (focus && cur) cur.focus();
    } else if (focus) btn.focus();
  };
  btn.addEventListener('click', () => open(pop.hidden, true));
  pop.querySelectorAll('.opthpr').forEach((r) => r.addEventListener('change', () => { if (r.checked) opSetTheme(r.value); }));
  // A pointer pick (or Enter) closes the list; arrow keys move through the looks and show each at once.
  pop.addEventListener('click', (e) => { if (e.detail > 0 && e.target && e.target.closest && e.target.closest('.opthpi')) setTimeout(() => open(false, true), 0); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); open(false, true); }
    else if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('opthpr')) { e.preventDefault(); open(false, true); }
  });
  box.addEventListener('focusout', (e) => { if (!pop.hidden && e.relatedTarget && !box.contains(e.relatedTarget)) open(false, false); });
  document.addEventListener('click', (e) => { if (!pop.hidden && e.target && !box.contains(e.target)) open(false, false); });
  opThemeSwitchShow();
}
/** The switch says the look on screen: "🌊 Coastal" (its name for screen readers says what it does). */
function opThemeSwitchShow() {
  const btn = opById('opThemeBtn');
  if (!btn) return;
  const t = themeOf(OP.theme);
  btn.innerHTML = `<span class="opthbe" aria-hidden="true">${esc(t.emoji)}</span><span class="opthbn"><span class="opthbl">Theme</span> ${esc(t.name)}</span>${OP_SWITCH_CHEVRON}`; // G11: says what it is
  btn.setAttribute('aria-label', `Theme ${t.name}: change the look`); // roadmap 13: the name starts with the words on screen (WCAG 2.5.3)
  for (const r of document.querySelectorAll('#opThemePop .opthpr')) r.checked = r.value === t.id;
}
/** Apply and keep a theme (per user, and in this browser); a look picked in this tab wins over the store's answer. */
function opKeepTheme(id) {
  const t = themeOf(id);
  OP.themePicked = true;
  opApplyTheme(t.id);
  try { localStorage.setItem(OP_THEME_KEY, t.id); } catch { /* the tab keeps it */ }
  if (BACKEND.savePrefs) Promise.resolve().then(() => BACKEND.savePrefs({ theme: t.id })).catch(() => {});
  return t;
}
/** A look picked in the switch, or by the chat (go_to theme + a theme id): applied and kept; the first-visit picker in the chat has its answer. */
function opSetTheme(id) {
  const t = opKeepTheme(id);
  askEndWidget('theme');
  askUnsay(OP_WELCOME);
  return t;
}
function opPickTheme(id, skipped = false) {
  const t = opKeepTheme(id);
  askEndWidget('theme');
  askSay(skipped ? `${t.emoji} Classic for now. Say "change theme" any time.` : `${t.emoji} ${t.name} it is. Say "change theme" any time.`);
}
/** The theme on the first visit: this browser's, else the user's (Firestore), else ask with the picker. */
async function opLoadTheme() {
  let id = null;
  try { id = localStorage.getItem(OP_THEME_KEY); } catch { id = null; }
  if (id) opApplyTheme(id);
  // Polish #10: on a first visit the picker is drawn with the page (not after the store answers), so nothing
  // below it jumps; if the store already knows this traveler's theme, it applies and the picker goes.
  const asked = !id && !S.result && !guestDemo(); // DEMO-1: a guest's first screen is the trip box, not a look picker
  if (asked) { opApplyTheme('classic'); askSay(OP_WELCOME, { widget: 'theme' }); }
  OP.themePicked = false;
  let saved = null;
  if (BACKEND.prefs) { try { saved = await BACKEND.prefs(); } catch { saved = null; } }
  if (saved && saved.home) opSetHome(saved.home, false); // DEMO-1: the stored home, whatever the theme does
  pfTake(saved);
  // HOTEL-2: this traveler's card facts (owner-only prefs); a login with none starts from the trip's suggestion.
  if (saved) {
    const cf = saved.card_facts;
    CF.keys = cf && Array.isArray(cf.keys) ? cleanFactKeys(cf.keys) : null;
    CF.places = {};
    for (const [k, p] of Object.entries(cf && cf.places && typeof cf.places === 'object' ? cf.places : {})) { const c = cleanFactPlace(p); if (c) CF.places[k] = c; }
    if (cf && S.result && document.getElementById('mixWrap')) redrawMix();
  }
  else if (saved) opForgetHome(); // this login has none: never another login's on the same browser
  if (OP.themePicked) return; // round 6: a look picked while the store answered wins (nothing stale applied or saved)
  if (saved && saved.theme) {
    opApplyTheme(saved.theme);
    try { localStorage.setItem(OP_THEME_KEY, themeOf(saved.theme).id); } catch { /* fine */ }
    if (asked) askUnsay(OP_WELCOME);
    return;
  }
  if (id && BACKEND.savePrefs) Promise.resolve().then(() => BACKEND.savePrefs({ theme: themeOf(id).id })).catch(() => {});
}


// ---- ASK-1: the AI's big questions as one calm popup (the question stays in the chat too) -------------------------
// Kamal: "Can we ask AI to decide if a question/clarification is big, then it pops a window ... we don't have to manage
// one by one." Any question carrying the AI's ask_as: popup (a trip-check question, the airport question, a chat reply)
// opens this dialog; a tap goes down the same path as the chat's buttons, typed words as if typed. No list of questions.
const AQ = { open: null, popped: [] };

/** spec: { key, title, lead, options: [{ label, detail }], onPick(i, label), onWords(text) }. Once per key. */
function opAskPopup(spec) {
  if (!spec || typeof document === 'undefined' || !spec.key || AQ.popped.includes(spec.key)) return;
  if (opById('pfDlg') || (AQ.open && AQ.open.key === spec.key)) return; // never on top of another dialog
  AQ.popped.push(spec.key);
  opAskPopupClose(false);
  const dlg = document.createElement('dialog');
  dlg.id = 'aqDlg';
  dlg.className = 'pdlg pfdlg aqdlg';
  dlg.setAttribute('aria-labelledby', 'aqTitle');
  if (spec.lead) dlg.setAttribute('aria-describedby', 'aqLead');
  dlg.innerHTML = askPopupHtml(spec);
  document.body.appendChild(dlg);
  AQ.open = { key: spec.key, spec, opener: document.activeElement, stuck: spec.stuck === true };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); const stuck = AQ.open && AQ.open.stuck; opAskPopupClose(true); if (stuck) opStuckDone(); });
  dlg.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-aqopt], [data-aq="close"]') : null;
    if (!t) return;
    if (t.hasAttribute('data-aqopt')) {
      const i = Number(t.getAttribute('data-aqopt'));
      const o = (spec.options || [])[i];
      opAskPopupClose(true); // roadmap 13: focus goes back, never to the page's top
      if (o && spec.onPick) spec.onPick(i, o.label);
    } else { const stuck = AQ.open && AQ.open.stuck; opAskPopupClose(true); if (stuck) opStuckDone(); }
  });
  const form = dlg.querySelector('[data-aqform]');
  if (form) form.addEventListener('submit', (e) => {
    e.preventDefault();
    const w = String((dlg.querySelector('[data-aqfree]') || {}).value || '').trim();
    if (!w) return;
    opAskPopupClose(true);
    if (spec.onWords) spec.onWords(w); else askSendWords(w);
  });
  try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); }
  const first = dlg.querySelector('[data-aqopt], [data-aqfree]');
  if (first) first.focus();
}
/** Close the popup; back = focus returns where it was (Close, Esc). The question stays in the chat. */
function opAskPopupClose(back) {
  const dlg = typeof document !== 'undefined' ? opById('aqDlg') : null;
  const was = AQ.open;
  AQ.open = null;
  if (dlg) { try { dlg.close(); } catch { /* gone */ } dlg.remove(); }
  if (!back || !was) return;
  // Roadmap 13: back to the control that had focus; if the page redrew it away, to the chat's input.
  const to = was.opener && was.opener !== document.body && was.opener.isConnected !== false && was.opener.focus ? was.opener : opById('askIn');
  if (to && to.focus) to.focus();
}
/** A trip question the AI marked ask_as: popup: its title and short line, its options with their details. */
function opPopQuestion(q) {
  if (!q || q.ask_as !== 'popup') return;
  const opts = q.kind === 'choice' && Array.isArray(q.options) ? q.options : [];
  opAskPopup({
    key: `q:${q.id}|${q.text}`,
    title: q.title || '',
    lead: q.lead || q.text,
    options: opts.map((o) => ({ label: o.label, detail: o.detail || '' })),
    stuck: String(q.ai || '').startsWith('airport_nf'), // STUCK-2: the no-flights question
    // The same path as the question's buttons in the chat (opPick), while it is still the question asked.
    onPick: (i, label) => { if (OP.asking && OP.asking.id === q.id) opPick(OP.asking, { opt: i }, label); },
  });
}
/** A trip question asked in the chat (its buttons under it), and as a popup when the AI said so. */
function opAskQuestion(q, words) {
  askEndWidget('question');
  askSay(words, { widget: 'question', ctx: opQuestionText(q) });
  opPopQuestion(q);
}

/** A question as one chat turn: its words, and its options said in words (no buttons, AC-N5). */
function opQuestionText(q) {
  const labels = (q.options || []).map((o) => o.label).filter(Boolean);
  if (q.kind === 'city') return q.text;
  if (!labels.length) return q.id === 'dates' && q.kind === 'dates' ? 'When are you going?' : q.text;
  const base = String(q.text).replace(/[?.]\s*$/, '');
  const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
  return `${base}: ${list}?`;
}

// ---- Before the results: empty → reading → asking → searching ----------------------------------

/** The first Send: the page reads the words (the Claude intake, keywords as its fallback). */
async function opStartTrip(text, ready = true, places = [], booking = null) {
  S.text = text;
  OP.reading = true;
  OP.asked = []; OP.aiDone = []; OP.answers = []; OP.asking = null; OP.autoKey = ''; OP.answered = [];
  // Kamal (2026-11-22): the search runs only once the traveler asked for it (the model's plan_trip says; without Ask, the words were the trip).
  OP.ready = ready; OP.offered = '';
  opReform(opDraw);
  askWaiting(themeOf(OP.theme).loading);
  const gen = OP.gen;
  let read = null;
  try { read = await BACKEND.read(S.text, todayLocal()); } catch { read = null; }
  if (gen !== OP.gen) return; // Home while reading: the trip was left
  if (read) {
    S.brief = read.brief;
    S.intakeNote = read.note || '';
    S.readText = S.text;
  } else {
    S.brief = parseTrip(S.text, DATA.places, todayLocal());
    S.intakeNote = '';
    S.readText = null;
  }
  // GUARD-1: one place the chat understood is the trip's place (the reading may have taken others from the words).
  const one = places.length === 1 && DATA.places.cities[places[0]] ? places[0] : '';
  if (one && S.brief && (S.brief.destination?.value !== one || (S.brief.extra_destinations || []).length || (S.brief.cities || []).length > 1)) {
    try { S.brief = setBriefField(S.brief, 'destination', one, DATA.places); } catch { /* the reading stands */ }
  }
  // Kamal's chat-rules review (2026-12-16): flights / hotels wanted or not, as the chat read their words, on the reading.
  if (booking && S.brief) { try { S.brief = setBriefField(S.brief, 'booking', booking, DATA.places); } catch { /* the reading stands */ } }
  // DEMO-1: no origin in their words (and none we couldn't place): their stored home is where they fly from.
  const home = opHomeKept();
  if (home && S.brief && S.brief.origin && !S.brief.origin.value && !(S.brief.unknown_places || []).some((u) => u.role === 'origin') && DATA.places.cities[home.city]) {
    try { S.brief = setBriefField(S.brief, 'origin', home.city, DATA.places); } catch { /* the question asks */ }
  }
  pfApplyToTrip();
  OP.reading = false;
  askWaiting('');
  S.config = DATA.config;
  S.relaxed = [];
  S.undo = [];
  opAfterBrief();
}

/** After every brief change before the first results: ask the next open question, or start the search. */
function opAfterBrief() {
  const b = S.brief;
  opSaveDraft();
  if (!b) { opDraw(); return; }
  // GUARD-1: a trip outside the hard limits is never searched; the page shows why and the chat's model explains it
  // (it sees brief.cant_plan_yet): no line of code's in the chat.
  if (b.unsupported) { opDraw(); return; }
  const qs = opOpenQuestions(b);
  if (qs.length) {
    const q = qs[0];
    const same = OP.asking && OP.asking.id === q.id && OP.asking.text === q.text;
    OP.asking = q;
    // UX-2 (H9): the last question says "Pick a week and we'll start the search" (questionHtml's `last`): its answer is the go-ahead.
    OP.promise = qs.length === 1 && BACKEND.canSearch(b).ok;
    if (!OP.asked.includes(q.id)) OP.asked.push(q.id);
    opDraw();
    opAskQuestion(q, same ? `${ONE_MORE_TEXT} ${q.text}` : q.text);
    return;
  }
  OP.asking = null;
  askEndWidget('question');
  const promised = OP.promise;
  OP.promise = false;
  const can = BACKEND.canSearch(b);
  if (!can.ok) { opDraw(); askSay([can.why, can.note].filter(Boolean).join(' ')); return; }
  // UX-2 (H9): they answered the question that promised the search: the search starts, as it said.
  if (promised && !OP.ready) { OP.ready = true; opSaveDraft(); }
  // Kamal's choice 2: the first search starts by itself once nothing is left to settle.
  const key = opBriefKey(b);
  if (S.searchState === 'running' && key === OP.autoKey) return;
  // Kamal (2026-11-22): "only when traveler is ready to search, the chat does the search". Exploring:
  // the trip is complete, so the page offers the search once; their go-ahead is the chat's plan_trip.
  if (!OP.ready) {
    opDraw();
    if (OP.offered !== key) { OP.offered = key; opSaveDraft(); askEndWidget('findplans'); askSay(OP_COPY.readyOffer, { widget: 'findplans' }); }
    return;
  }
  OP.autoKey = key;
  startSearch();
}

/**
 * A reload while a search ran (the draft says so). With the run's id: pick it up by id, no new search.
 * Without one (the reload came before the server named the run): nothing is searched; a new search
 * waits for their go-ahead in words ("find plans": the chat's plan_trip).
 */
const OP_RELOAD_ASK = 'The reload stopped your search before it began. Nothing was charged. Find plans when you are ready.';
function opAfterReload(runId) {
  OP.asking = null;
  if (runId && BACKEND && typeof BACKEND.resume === 'function') { OP.autoKey = opBriefKey(S.brief); opResumeSearch(runId); return; }
  OP.ready = false;
  OP.offered = opBriefKey(S.brief); // the offer below says it; the usual one isn't said again
  opSaveDraft();
  opDraw();
  askEndWidget('findplans');
  askSay(OP_RELOAD_ASK, { widget: 'findplans' });
}

/**
 * UX-2 (Kamal: "when user directs AI to search for new dates, AI opens a calendar for user to visualize the dates"): under
 * a reply that proposes new dates (a version, or the trip's own dates changed), the trip check's calendar shows them: the
 * trip on screen in grey, the proposed range in ink with the days you fly circled and the nights at the hotel shaded
 * (#100/#101: from the day you land; per city on 2 cities). A tap moves the range (a first tap is the day you leave, the
 * length kept; a later one the day you come home): the server amends the proposal (nothing is searched) and the line
 * above says the new dates. "Yes, add it" is the one tapped yes (the same as typing yes). Keyboard: arrows, Enter.
 * One grid of the weeks needed (at most 9, ≤ 2 months), drawn in place in the chat: nothing on the page moves.
 */
const OP_VCAL = { id: '', active: 0, sel: null, busy: false, msg: '', focus: '', amending: false };
function opDatesPropWidget(box) {
  const p = askProposalNow();
  const d = p && p.dates;
  if (!box || !d || !S.result || !S.brief || !Array.isArray(d.proposed) || !d.proposed.length) { if (box) box.remove(); return; }
  // A new proposal starts fresh; the one our own adjustment made keeps the adjustment in progress (its second tap).
  if (OP_VCAL.id !== p.id) { if (OP_VCAL.amending) OP_VCAL.id = p.id; else Object.assign(OP_VCAL, { id: p.id, active: 0, sel: null, busy: false, msg: '', focus: '' }); }
  if (OP_VCAL.active > d.proposed.length - 1) OP_VCAL.active = 0;
  const today = todayLocal();
  const lead = opLandLead();
  const withNights = (r) => ({ ...r, nights: opStayWindows(r.start, r.end, lead) });
  const proposed = d.proposed.map(withNights);
  const act = proposed[OP_VCAL.active] || proposed[0];
  const sel = OP_VCAL.sel;
  const range = sel && sel.start ? { start: sel.start, end: calendarEnd(sel) || sel.start } : act;
  const g = proposalWeeks({ current: d.current, proposed, active: OP_VCAL.active, sel, selNights: sel && sel.start ? opStayWindows(range.start, range.end, lead) : [], today });
  if (!OP_VCAL.focus || OP_VCAL.focus < g.first || OP_VCAL.focus > g.last) OP_VCAL.focus = range.start;
  const leg = proposalLegend(d.current, range);
  const many = d.kind === 'versions' && proposed.length > 1;
  const cell = (c) => {
    // UX-3 (M17): each range is a band inside its own row (the trip's rounds at its first and last day).
    const cls = ['vcd', c.cur ? 'cur' : '', c.cur && c.date === d.current.start ? 'cur0' : '', c.cur && c.date === d.current.end ? 'cur1' : '', c.curFly ? 'curfly' : '', c.prop ? 'prop' : '', c.propFly ? 'fly' : '', c.night >= 0 ? `night n${c.night}` : '', c.other ? 'other' : ''].filter(Boolean).join(' ');
    return `<td role="gridcell"><button type="button" class="${cls}" data-vday="${c.date}" tabindex="${c.date === OP_VCAL.focus ? 0 : -1}" aria-label="${esc(c.aria)}"${c.past ? ' disabled aria-disabled="true"' : ''}><span class="vcn">${c.day}</span>${c.mon ? `<small class="vcm">${esc(c.mon)}</small>` : ''}</button></td>`;
  };
  const status = OP_VCAL.busy ? 'Setting the new dates…' : OP_VCAL.msg || (sel && sel.start && !sel.end ? calendarStatus(sel) : 'Tap a day to move the new dates; the length stays. Then tap another day to change the return.');
  const yes = d.kind === 'versions' ? (proposed.length === 1 ? 'Yes, add it' : 'Yes, add them') : 'Yes, search these dates';
  box.innerHTML = `<div class="opvcal" data-actok aria-label="The new dates on a calendar">`
    + (many ? `<div class="vcal-pick" role="radiogroup" aria-label="Which dates to move">${proposed.map((x, i) => `<button type="button" role="radio" class="vcal-pk" data-vpick="${i}" aria-checked="${i === OP_VCAL.active}">${esc(x.label)}</button>`).join('')}</div>` : '')
    + `<p class="vcal-key"><span class="vk vk-cur" aria-hidden="true"></span>${esc(leg.current)}<span class="vk vk-prop" aria-hidden="true"></span>${esc(leg.proposed)}<span class="vk vk-fly" aria-hidden="true"></span>the days you fly${isMultiCity(S.brief) ? `<span class="vkc">${esc(`nights: solid ${cityName(S.brief.cities[0].value)}, dashed ${cityName(S.brief.cities[1].value)}`)}</span>` : ''}</p>`
    + `<table class="vcal" role="grid" aria-label="Your trip and the new dates"><thead><tr>${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((x) => `<th scope="col" abbr="${x}">${x}</th>`).join('')}</tr></thead><tbody>${g.weeks.map((w) => `<tr>${w.map(cell).join('')}</tr>`).join('')}</tbody></table>`
    + `<p class="vcal-status" aria-live="polite">${esc(status)}</p>`
    + `<div class="vcal-acts"><button type="button" class="btn sm" data-vyes="1" data-paid="the search"${OP_VCAL.busy ? ' disabled' : ''}>${esc(yes)} →</button><button type="button" class="btn sm ghost" data-vnot="1">Not now</button></div></div>`;
  const tap = async (date) => {
    if (OP_VCAL.busy) return;
    const had = box.contains(document.activeElement);
    const len = nightsBetween(act.start, act.end);
    OP_VCAL.sel = calendarTap(OP_VCAL.sel || { start: null, end: null, proposed: null, error: null }, date, len);
    OP_VCAL.focus = date;
    OP_VCAL.msg = '';
    const end = calendarEnd(OP_VCAL.sel);
    if (!end) { opDatesPropWidget(box); opVcalFocus(box, had); return; }
    OP_VCAL.busy = true;
    opDatesPropWidget(box); opVcalFocus(box, had);
    OP_VCAL.amending = true;
    let r;
    try { r = await askAmend(Number.isInteger(act.index) ? act.index : OP_VCAL.active, OP_VCAL.sel.start, end); } finally { OP_VCAL.amending = false; }
    OP_VCAL.busy = false;
    if (!r.ok) { OP_VCAL.sel = null; OP_VCAL.msg = r.refused || ''; }
    else if (OP_VCAL.sel && OP_VCAL.sel.end) OP_VCAL.sel = null; // both ends set: the proposal says it now
    OP_VCAL.id = r.ok ? r.proposal.id : OP_VCAL.id;
    const live = document.querySelector('#askLog .opqw[data-opqw="datesprop"]');
    if (live) { opDatesPropWidget(live); opVcalFocus(live, had); }
  };
  box._vclick = (e) => {
    const t = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!t || t.disabled) return;
    if (t.dataset.vday) { tap(t.dataset.vday); return; }
    if (t.dataset.vpick !== undefined) { OP_VCAL.active = Number(t.dataset.vpick); OP_VCAL.sel = null; OP_VCAL.msg = ''; opDatesPropWidget(box); return; }
    if (t.dataset.vyes) { ACT_GATE.until = 0; askTapYes(yes.replace(/ →$/, '')); }
    if (t.dataset.vnot) askNotNow(); // UX-4 (M19): the same two answers under every proposal
  };
  box._vkey = (e) => {
    const c = e.target && e.target.closest ? e.target.closest('[data-vday]') : null;
    if (!c) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!c.disabled) tap(c.dataset.vday); return; }
    const next = moveDay(c.dataset.vday, e.key);
    if (!next) return;
    e.preventDefault();
    OP_VCAL.focus = next < g.first ? g.first : next > g.last ? g.last : next;
    for (const b of box.querySelectorAll('[data-vday]')) b.tabIndex = b.dataset.vday === OP_VCAL.focus ? 0 : -1;
    const f = box.querySelector(`[data-vday="${OP_VCAL.focus}"]`);
    if (f) f.focus();
  };
  // One listener each, for every redraw of this box (the handlers above follow the latest draw).
  if (!box._vwired) { box._vwired = true; box.addEventListener('click', (e) => box._vclick(e)); box.addEventListener('keydown', (e) => box._vkey(e)); }
}
/** Keyboard users keep their place on the calendar after it is drawn again (focus only when it was there). */
function opVcalFocus(box, had) {
  const f = had && box && box.querySelector(`[data-vday="${OP_VCAL.focus}"]`);
  if (f) f.focus({ preventScroll: true });
}
/** UX-2: the days the flight out takes (0: you land the day you leave), from the flights on screen. */
function opLandLead() {
  const nn = nightsNow(S.brief);
  if (nn && nn.one) return Math.max(0, nightsBetween(S.brief.dates.start, nn.one.check_in));
  if (nn && nn.two) return nn.two.lateDays || 0;
  return 0;
}
/** UX-2: a proposed range's nights at the hotel (#100: from the day you land; 2 cities: each city's, by the trip's split). */
function opStayWindows(start, end, lead) {
  const land = addDays(start, lead);
  if (!isMultiCity(S.brief)) return [{ check_in: land, check_out: end }];
  try {
    const b = setBriefField(S.brief, 'dates', { start, end }, DATA.places);
    const md = multiCityDates(b);
    if (md && md.change) return [{ check_in: land, check_out: md.change }, { check_in: md.change, check_out: end }];
  } catch { /* the whole stay, one shade */ }
  return [{ check_in: land, check_out: end }];
}

/**
 * UX-2 (H9): the go-ahead as a button in the chat, under the offer ("Find plans →"), never a phrase to type. A tap is
 * the traveler's own: their words go in the conversation and the search starts (it is the page's one paid control here).
 */
function opFindPlansWidget(box) {
  if (!box) return;
  if (S.result || !S.brief || S.searchState === 'running' || opOpenQuestions(S.brief).length) { box.remove(); return; }
  box.innerHTML = `<div class="opqgo"><button type="button" class="btn sm" data-opfind="1" data-paid="the search">${esc(OP_COPY.findPlans)} →</button></div>`;
  const b = box.querySelector('[data-opfind]');
  if (b) b.addEventListener('click', () => opFindPlansNow());
}
function opFindPlansNow() {
  if (S.result || !S.brief || S.searchState === 'running') return;
  ACT_GATE.until = 0; // the traveler's own tap
  askEndWidget('findplans');
  askEcho(OP_COPY.findPlans);
  OP.ready = true;
  OP.offered = '';
  opSaveDraft();
  opAfterBrief();
}

/** The trip's search key: the first search starts once per brief. */
function opBriefKey(b) {
  return b ? JSON.stringify([b.origin, b.destination, b.cities, b.dates, b.travelers, b.cabin, b.toggles, b.prefs, b.budget, b.gateway ? b.gateway.airport : null, (b.stop_airports || []).map((g) => g.airport)]) : ''; // NOAIR-2: another airport is another search (Roadmap 11: any stop's)
}

/** The traveler's answer, when Ask can't take it (the local prototype, Ask paused): read the trip again with it. */
async function opFallbackAnswer(message, words = '') {
  // No trip yet: the trip is everything they said in this conversation, never the last message alone.
  if (!S.brief) { opStartTrip(String(words || '').trim() || message); return; }
  const q = OP.asking;
  // Without Ask, an answer that names one of the question's own options picks it, as a tap did (no reading of words).
  const norm = (t) => String(t).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  const opt = q && (q.options || []).findIndex((o) => o.label && norm(message).includes(norm(o.label)));
  if (q && opt >= 0) {
    const o = q.options[opt];
    if (q.ai) S.brief = answerAiQuestion(S.brief, q, opt, DATA.places);
    else if (q.id === 'travelers') S.brief = setBriefField(S.brief, 'travelers', { adults: Number(o.value), children: [] }, DATA.places);
    else if (['dates', 'destination', 'city_nights', 'between'].includes(q.id)) S.brief = setBriefField(S.brief, q.id, o.value, DATA.places);
    if (!q.ai) opMarkAnswered([q.id]);
    if (S.brief !== null && !opOpenQuestions(S.brief).some((x) => x.id === q.id && x.text === q.text)) { opAfterBrief(); return; }
  }
  OP.answers.push(q ? `${opQuestionText(q)} ${message}` : message);
  if (q && q.ai) OP.aiDone.push(q.ai);
  const text = `${S.text}\n${OP.answers.join('\n')}`;
  let next = null;
  askWaiting(themeOf(OP.theme).loading);
  const gen = OP.gen;
  try { next = (await BACKEND.read(text, todayLocal())).brief; } catch { next = parseTrip(text, DATA.places, todayLocal()); }
  if (gen !== OP.gen) return; // Home while reading
  askWaiting('');
  const old = S.brief;
  S.brief = opKeepAnswered(reapplySet(next, old, DATA.places), old);
  // What the answer settled sticks: the asked field, if the reading now has it.
  if (q && !q.ai && JSON.stringify(opFieldOf(S.brief, q.id)) !== JSON.stringify(opFieldOf(old, q.id)) && !S.brief.questions.some((x) => x.id === q.id && x.text === q.text)) opMarkAnswered([q.id]);
  opAfterBrief();
}

/**
 * After an Ask reply on the trip check: the question asked was answered in words. When the reply
 * changed nothing in the brief (the model only talked), the answer is read with the trip instead, so
 * the traveler never has to give it twice (Kamal: his dates were asked three times).
 */
function opAfterReply(actions, message, heard = '') {
  if (S.result || S.searchState === 'running') return;
  const q = OP.asking;
  const changed = (actions || []).some((a) => a.type === 'brief');
  // Another kind of change (a theme, a move, a trip to plan): the question stays as it is, nothing is re-asked.
  if ((actions || []).some((a) => a.type !== 'brief')) return;
  // Kamal (2026-11-22): a question (or small talk) gets its answer and nothing else: it is never read as an
  // answer to the trip check, and the open question is not asked again; its component stays under the reply.
  if (!changed && heard && heard !== 'trip') { if (q && !S.result) askWidgetOnLast('question'); else if (!q && !S.result && OP.offered && !OP.ready) askWidgetOnLast('findplans'); return; }
  if (q && !changed && message) { opFallbackAnswer(message); return; }
  if (q && q.ai && !OP.aiDone.includes(q.ai)) OP.aiDone.push(q.ai);
  opAfterBrief();
}

function opSearchStarted() {
  opReform(() => {
    opSaveDraft();
    opDraw();
    // Live (backlog 1): the trip check's centred chat could leave the page scrolled; the search's own lines start at the top.
    calmStop();
    window.scrollTo(0, 0);
    OP.searchLine = themeOf(OP.theme).searching || OP_COPY.searching; // round 4: the theme's own words, once
    opProgressChat(); // the chat docks to its column here (chat.js askPlaceOne)
  });
}

/**
 * Backlog 3: the chat docking to its column as a search starts (or coming back to the middle of the first page)
 * re-forms the whole page: the column, the header and the chat fade in together at their new places (220 ms,
 * from 0), so the move is never seen as a jump (often no tap starts it: a trip that needs no question searches by
 * itself; "start over" by chat). Not on the page's first draw.
 */
const opDockKey = () => ['opdock', 'opphone', 'opcenter'].map((c) => document.body.classList.contains(c)).join('|');
const opHeroShown = () => { const h = opById('opHero'); return Boolean(h && !h.hidden); };
function opReform(fn) {
  const first = !OP.was;
  const was = document.body ? opDockKey() : '';
  const hero = opHeroShown();
  const out = fn();
  if (first || !document.body) return out;
  if (opDockKey() !== was) {
    // Arranged audit: the whole page box, not its parts: at 1520 the centred page itself slides left as the chat
    // docks (0.073 of layout shift at the search's start); the chat fades with it when it sits outside the page.
    const page = document.querySelector('.page');
    const chat = document.getElementById('askPanel');
    for (const el of [page || opById('op'), chat && !(page && page.contains(chat)) ? chat : null]) calmFade(el, { from: 0, ms: MOTION.ms });
  } else if (hero && !opHeroShown()) {
    // The start page giving way to the trip (the chat's go-ahead, ~3 s after the Send: no tap starts it): the
    // headline leaves, the summary comes, the centred chat moves up; the column re-forms in one fade (was 0.049–0.070).
    for (const el of [opById('op'), document.querySelector('.opfoot')]) calmFade(el, { from: 0, ms: MOTION.ms });
  }
  return out;
}

/**
 * North-star #6, part 2: the chat's calm lines for the running search: the theme's searching line (or,
 * once the search runs long, the same slow line the status shows: one voice), then at most one line per
 * stage, from the same progress rows the page's steps draw, updated in place (chat.js askProgress).
 */
function opProgressChat() {
  if (!ONE || S.searchState !== 'running' || !S.brief) return;
  const b = S.brief;
  const multi = chainBrief(b);
  let words = {};
  try {
    if (multi) {
      // Trip model P5: every part of any shape, by its key (out, between, between2…, home).
      const mp = multiParts(null, b, DATA.places);
      const at = (i) => (mp.stops[i] ? mp.stops[i].name : mp.origin);
      const legs = Object.fromEntries(mp.legs.map((l) => [l.key, l.key === 'out' ? { from: mp.origin, to: at(0) } : l.key === 'home' ? { from: at(mp.stops.length - 1), to: l.end || mp.origin } : { from: at(l.into - 1), to: at(l.into) }]));
      words = { legs, cities: Object.fromEntries(mp.cities.map((c) => [c.key, { name: c.name, anchor: c.anchor }])) };
    } else words = { from: cityName(b.origin.value), to: cityName(b.destination.value), anchor: b.anchor && b.anchor.value, toAirport: opFlightsTo(b) };
  } catch { words = {}; }
  let lines = [];
  try { lines = searchChatLines(progressRows(), words); } catch { lines = []; }
  const slow = !BACKEND.sample && S.searchStartedAt && Date.now() - S.searchStartedAt >= searchSlowAfterMs(multi);
  askProgress([{ key: 'head', text: slow ? opSearchHint() : (OP.searchLine || OP_COPY.searching), live: true }, ...lines]);
}

/** Polish #12: the search's outcome takes the place of its searching line; the lines that finished stay above it. */
function opSayOutcome(text) {
  askProgressEnd(text);
}

/**
 * Home or start over while a search ran: the run went on (the server keeps it either way, and its paid
 * calls were made), so when it finishes it joins Your trips, and "go back to my results" opens it.
 */
function opKeepLeftSearch(token, brief, res) {
  if (!OP.left || OP.left.token !== token) return;
  const chat = OP.left.chat;
  OP.left = null;
  if (!res || res.blocked || !res.result || !res.runId || !brief) return;
  try { recordTrip(myTripsStore(), tripEntry({ runId: res.runId, brief, result: res.result, checkedAt: new Date(res.now || Date.now()).toISOString(), places: DATA.places, now: Date.now(), change: null })); } catch { /* the list is a convenience */ }
  askKeepThread(res.runId, chat);
  if (!S.result && !(OP.prev && OP.prev.s)) { OP.prev = { runId: res.runId, hash: plansHash(res.runId), title: opTripName(brief) }; opKeepPrev(); }
}

/** The search ended: results in place (the run's link replaces #/), or what stopped it, in words. */
function opSearchEnded() {
  if (S.result) {
    OP.chosen = null;
    if (S.lateLayout) { opLateLayout(S.lateLayout); S.lateLayout = null; }
    opSaveDraft(); // the trip record now holds the brief; the tab's draft is done
    // Arranged audit: the plans land in one fade where the progress was (COPY-2: no flight card is on the page
    // before them, so there is nothing to hold in place).
    OP.landing = {};
    if (S.runId) opReplace(plansHash(S.runId));
    opSeedSeen(S.runId); // UX-3 (H13): a search starts on Flights (a cached answer too); the carry adds the hotels it kept
    const kept = opApplyCarry(); // UX-1 (M1): the traveler's own picks, where they came back
    opRoute();
    OP.landing = null;
    if (!S.result.plans.length && opNoFlightsAsk()) { opProfileAfterPlans(); return; } // NOAIR-2
    opSayOutcome(kept || (S.result.plans.length ? `Pick your flights first; then ${opSteps().filter((x) => x.id.startsWith('hotel:')).map((x) => `the ${x.name}`).join(', then ')}. Ask me anything along the way.` : opTradeoffLine()));
    opProfileAfterPlans();
    return;
  }
  OP.carry = null;
  const f = S.searchFail || searchFailure({ blocked: S.searchState === 'blocked', message: S.searchMessage });
  // Hotfix (Kamal, live 2026-11-22): after a search that didn't run, the next one waits for their go-ahead
  // again (a trip change then never searches by itself), and the chat says plainly that it didn't run.
  OP.ready = false;
  opSaveDraft();
  opDraw();
  const refused = /^This trip can't be searched/.test(String(S.searchMessage || ''));
  // Roadmap #6: the page shows the designed state; the chat says it once, short, with what to say next.
  const st = f.state || limitState('provider');
  opSayOutcome(`${refused ? 'The search didn\'t run. ' : ''}${st.title} ${st.detail} ${st.resets} ${f.retry ? 'Say "try again" to search once more, or what to change.' : refused ? 'Say what to change.' : st.still}`.replace(/\s+/g, ' ').trim());
}

/**
 * NOAIR-2 (Kamal: "should have told me there are flights to Nice"): no usable flight to the trip's airport. The trip
 * remembers the airports tried and the chat asks, with the trip check's component (Yes / Another airport, answered by
 * code; a typed answer goes through the chat). Yes sets the flights' airport and the trip is searched once more.
 * true when it asked; false when no other airport is known (the no-plan line then names the airports tried).
 */
function opNoFlightsAsk() {
  const nf = S.result && S.result.no_flights;
  if (!nf || !Array.isArray(nf.tried) || !nf.options || !nf.options.length || !S.brief) return false;
  if (nf.for) S.brief = setBriefField(S.brief, 'airport_for', nf.for, DATA.places); // trip model P5: the stop asked about
  S.brief = setBriefField(S.brief, 'no_flights', nf.tried.map((t) => t.airport), DATA.places);
  // The server's own options (the page's copy of a learned place may not have them yet, live: Zaragoza), in the AI's
  // order (ASK-1: the cached-fare check only adds a fact to each, never reorders), with its ride and reason.
  S.brief = setBriefField(S.brief, 'airport_options', nf.options, DATA.places);
  const q = opOpenQuestions(S.brief).find((x) => String(x.ai || '').startsWith('airport_nf'));
  if (!q) return false;
  OP.asking = q;
  opSaveDraft();
  askProgressEnd(''); // NOAIR-3: the search's finished lines stay ("No flights came back to Toulon (TLN)…"), then the question
  // STUCK-1: the AI read this moment (the server's one call after the search): its line and popup or chat. When that
  // call failed: the chat, with a notice on the page (opStuckNotice), never a popup by rule.
  const ai = opStuckAsk(nf);
  const asked = ai ? { ...q, ask_as: ai.ask_as, text: ai.line, lead: ai.line } : { ...q, ask_as: 'chat' };
  OP.asking = asked;
  opAskQuestion(asked, asked.text);
  return true;
}

/** STUCK-1: the AI's { line, ask_as } on a no-flights or failed-search outcome, checked for shape; null when it has none. */
function opStuckAsk(fact) {
  const a = fact && fact.ask;
  return a && typeof a.line === 'string' && a.line.trim() ? { line: a.line.trim(), ask_as: a.ask_as === 'popup' ? 'popup' : 'chat' } : null;
}

/** STUCK-1: the fallback's visible notice on the results (the AI's call failed, so the question is only in the chat). */
function opStuckNotice(r) {
  const nf = r && r.no_flights;
  if (!nf || opStuckAsk(nf) || !Array.isArray(nf.options) || !nf.options.length) return '';
  if (OP.stuckDone === r) return '';
  return `<p class="note opstuck" role="status" data-stuck="1">${esc(`${noFlightsText(nf)} Pick an airport to search instead in the chat.`)}</p>`;
}

/**
 * STUCK-2 (Kamal, live on 00264: he answered the Zaragoza question in the chat, Madrid was searched, and the page's
 * notice and its buttons stayed): a stuck question is one thing with one lifecycle. Answered by any path (a popup
 * tap or Close, a chat button, typed words that lead to a proposal or a search) or a new search of this trip: the
 * page's notice and its buttons go and the popup closes. The chat keeps the history. Kept per result (a redraw of
 * the same result doesn't bring it back; a new result is a new moment).
 */
const OP_STUCK_DONE = 'What to try next is in the chat.';
const OP_STUCK_DONE_HTML = `<p class="ash opsub">${OP_STUCK_DONE}</p>`;
function opStuckDone() {
  if (S.result) OP.stuckDone = S.result;
  if (AQ.open && AQ.open.stuck) opAskPopupClose(false);
  if (typeof document === 'undefined') return;
  for (const el of [...document.querySelectorAll('[data-stuck]')]) {
    if (el.getAttribute('data-stuck') === '2') { const p = document.createElement('p'); p.className = 'ash opsub'; p.textContent = OP_STUCK_DONE; el.replaceWith(p); } else el.remove();
  }
}

/** STUCK-1: a failed flight search the AI said to ask as a popup: Try again, or its first other airport (the pane's buttons). */
function opStuckPopup(r) {
  const sf = r && r.search_failed;
  const ai = sf && opStuckAsk(sf);
  if (!ai || ai.ask_as !== 'popup') return;
  const alt = Array.isArray(sf.options) ? sf.options[0] : null;
  opAskPopup({
    key: `sf:${S.runId || ''}|${ai.line}`,
    title: "We couldn't finish this search",
    lead: ai.line,
    options: [{ label: 'Try again', detail: '' }, ...(alt ? [{ label: `Search flights to ${alt.city}`, detail: '' }] : [])],
    stuck: true,
    onPick: (i) => { if (!S.result || !S.brief) return; if (i === 0) opAskHooks().searchWith([], 'Try again', true); else if (alt) opSearchAltAirport(alt.airport); },
  });
}

/** NOAIR-3: the other airport offered after a failed flight search, searched once (the traveler's own tap). */
function opSearchAltAirport(code) {
  const sf = S.result && S.result.search_failed;
  const o = sf && Array.isArray(sf.options) ? sf.options.find((x) => x.airport === code) : null;
  if (!o || !S.brief || !S.brief.destination) return;
  const value = { ...o, for: S.brief.destination.value, offered: true }; // the server's own offer (as the no-flights question's)
  if (!setBriefField(S.brief, 'flight_airport', value, DATA.places).gateway) return;
  askEcho(`Search flights to ${o.city} (${o.airport})`);
  opAskHooks().searchWith([{ field: 'flight_airport', value }], `Flights to ${o.city}`, false);
}

/** One or two sentences on the trade-off, from the code's own why lines (no figure the code didn't make). */
function opTradeoffLine() {
  const r = S.result;
  const failed = r && !r.plans.length ? searchFailedOf(r) : '';
  const fx = failed ? flightSearchFailedText(r.search_failed, S.brief) : ''; // NOAIR-3: never "found none" after a timeout
  const ai = failed ? opStuckAsk(r.search_failed) : null; // STUCK-1: the AI's words for this moment
  if (ai) { opStuckPopup(r); return `${ai.line} Tap a button, or tell me.`; }
  if (fx) return `${fx} Tap a button, or tell me.`;
  if (failed) return `This search couldn't finish: ${failed}. Tap Try again, or say "try again".`;
  if (r && !r.plans.length && r.no_flights) return `${noFlightsText(r.no_flights)} Say what to change.`; // NOAIR-2: the airports tried, named
  if (!r || !r.plans.length) return 'Nothing we found fits every check. The table shows what would find plans; say which to try, or what to change.';
  const L = r.layout || null;
  const p0 = r.plans[0];
  let lead = '';
  try { lead = (L && L.why_lines && L.why_lines[p0.key]) || (r.multi ? multiWhy(p0, S.brief, DATA.places, DATA.airports) : whyText(p0, S.brief, DATA.airports)); } catch { lead = ''; }
  const other = r.plans.slice(1).map((p) => (p.tradeoff && p.tradeoff.line ? `${p.label}: ${p.tradeoff.line}` : '')).find(Boolean);
  const dot = (t) => (/[.?]$/.test(t) ? t : `${t}.`);
  return `${dot(`${p0.label}: ${lead || fmtMoney(p0.total)}`)} ${other ? dot(other) : 'Choose one to see it in full.'}`;
}

/** Replace the URL without a new history entry (the first search's run, a redirect). */
function opReplace(hash) {
  try { history.replaceState(history.state, '', hash); } catch { /* not allowed: set it */ }
  if ((location.hash || '#/') !== hash) location.hash = hash;
}

/** The page before the results, by state. Sections are added, filled or folded, never redrawn whole. */
function opDraw() {
  const st = opState();
  opSetState(st);
  opDrawSummary();
  if (st === 'results' || st === 'plan') return;
  opDropPlanSections();
  if (st === 'searching') {
    opStatus(`<p class="opline" id="opSearchHint">${esc(opSearchHint())} <button class="btn sm ghost stop" type="button" id="stop">Stop</button></p><ol class="steps opsteps" id="progBody" aria-label="Search progress"></ol>`);
    drawProgress();
    opById('stop').addEventListener('click', opStop);
    // Kamal, round 5 (2): while the search runs the page shows only the calm progress; "The plans" comes with real plans.
    const plans = opSecEl('plans');
    if (plans) plans.remove();
    opWatchSlowSearch();
    return;
  }
  const fail = S.searchState === 'blocked' || S.searchState === 'error' ? (S.searchFail || searchFailure({ blocked: S.searchState === 'blocked', message: S.searchMessage })) : null;
  // Roadmap #6: the designed state (what happened, what still works, when it resets, one action).
  opStatus(fail ? limitStateHtml(fail.state || limitState('provider'), { href: limitHrefs() }) : '');
  const plans = opSecEl('plans');
  if (plans) plans.remove();
}

/**
 * Roadmap #6: a version refused before it searched, in the shared voice: a daily cap or a pause as its designed
 * state (with the reset in the traveler's clock); the trip's own limits (4 versions, 2 at once) in the server's words.
 */
export function vsBlockedText(res, now = Date.now()) {
  if (!res) return "that search didn't run.";
  if (res.reason === 'version_trip_cap' || res.reason === 'version_busy') return localResets(res.message || "that search didn't run.", now);
  return limitSay(limitState(blockedKind(res.reason, res.cap, res.message), { now }));
}

/** Roadmap #6: where a designed state's link actions go (a guest's sample trip only when there is one). */
function limitHrefs() {
  const d = guestDemo();
  return { trips: '#/trips', ...(d && d.trip ? { sample: `#/trip/${d.trip.id}` } : { sample: '#/trips' }) };
}

/** Roadmap #6: a designed state's button: Try again searches the same trip once more (the traveler's tap); Change the trip opens the chat. */
function limitAct(e) {
  const b = e.target && e.target.closest ? e.target.closest('button[data-lsact]') : null;
  if (!b) return;
  e.preventDefault();
  const act = b.getAttribute('data-lsact');
  if (act === 'retry') {
    if (ONE && S.brief) opAskHooks().searchWith([], 'Try again', Boolean(S.result));
    else if (S.brief) startSearch();
    return;
  }
  if (act === 'chat') { const c = document.getElementById('askIn'); if (c) c.focus(); }
}

/** Kamal, round 5 (3): the status line under the progress: how long it usually takes, and an honest line once it runs long. */
function opSearchHint() {
  return searchTimeHint(BACKEND.sample, isMultiCity(S.brief), S.searchStartedAt ? Date.now() - S.searchStartedAt : 0);
}

/** Once the search passes "usually", the status line says so (same line, no new turn); never after it ended. */
function opWatchSlowSearch() {
  if (OP.slowTimer) clearTimeout(OP.slowTimer);
  OP.slowTimer = null;
  if (S.searchState !== 'running' || !S.searchStartedAt || BACKEND.sample) return;
  const left = searchSlowAfterMs(isMultiCity(S.brief)) - (Date.now() - S.searchStartedAt);
  if (left <= 0) return;
  const token = S.searchToken;
  OP.slowTimer = setTimeout(() => {
    OP.slowTimer = null;
    if (token !== S.searchToken || S.searchState !== 'running') return;
    const line = opById('opSearchHint');
    if (line && line.firstChild && line.firstChild.nodeType === 3) line.firstChild.textContent = `${opSearchHint()} `;
    opProgressChat(); // the chat says the same slow line in place of its searching line (one voice)
  }, left + 50);
}

function opStop() {
  S.searchToken += 1; // ignore whatever the stopped search still sends
  S.searchState = 'idle';
  OP.autoKey = '';
  OP.ready = false; // a reload after Stop doesn't search again; their go-ahead does
  opSaveDraft();
  opDraw();
  askProgressEnd(OP_COPY.stopped);
  const c = opById('askIn');
  if (c) c.focus({ preventScroll: true });
}

/** The plans section (created once; its body replaced as the state moves on). */
function opPlansSection(html) {
  let el = opSecEl('plans');
  if (!el) {
    el = document.createElement('section');
    el.className = 'opsec';
    el.id = 'sec-plans';
    el.dataset.sec = 'plans';
    opById('opSecs').prepend(el);
    opReveal(el);
  }
  el.innerHTML = html;
  return el;
}

/** New sections and fill-ins rise into place: from .6 and 8 px lower (backlog 3: 220 ms, ease-out; none with reduced motion, §7). */
function opReveal(el) {
  calmRise(el, { from: 0.6 });
}

function opDropPlanSections() {
  const box = opById('opSecs');
  if (!box) return;
  for (const el of [...box.children]) if (el.dataset.sec !== 'plans') el.remove();
  const book = opById('opBook');
  if (book) { book.hidden = true; book.innerHTML = ''; }
  document.body.classList.remove('opbooked');
  if (!S.result) opShowProgress();
}

// ---- Results and the chosen plan ---------------------------------------------------------------

/** The three plans as one table; the column heads are one radio group (arrows move, Enter or a tap chooses, AC-N8). */
function opPlansTableHtml(chosen) {
  const r = S.result;
  // UX-2 follow-up: a provider failed and there is no plan: the search couldn't run as asked (never "nothing fits").
  const failed = !r.plans.length ? searchFailedOf(r) : '';
  if (failed) {
    // NOAIR-3: a flight search that timed out names the airport, and offers the nearest big one beside Try again.
    const fx = flightSearchFailedText(r.search_failed, S.brief);
    const alt = fx && Array.isArray(r.search_failed.options) ? r.search_failed.options[0] : null;
    // STUCK-2: once the question is answered (any path), its notice and buttons are gone; the chat keeps the history.
    if (OP.stuckDone === r) return `<h2 class="oph" tabindex="-1">We couldn't finish this search</h2>${OP_STUCK_DONE_HTML}`;
    return `<h2 class="oph" tabindex="-1">We couldn't finish this search</h2>
      <div class="opstuckblk" data-stuck="2"><p class="ash opsub">${esc(fx || `${failed[0].toUpperCase()}${failed.slice(1)}, so there was nothing to plan with.`)}</p>
      <p class="mnext"><button class="btn sm" type="button" data-opretry="1" data-paid="the search">Try again →</button>${alt ? ` <button class="btn sm ghost" type="button" data-opalt="${esc(alt.airport)}" data-paid="the search">Search flights to ${esc(alt.city)} →</button>` : ''}</p></div>`;
  }
  if (!r.plans.length) {
    const rows = relaxationRows(r.relaxations);
    const dead = deadEndLine(r);
    return `<h2 class="oph" tabindex="-1">${esc(titleFor(0))}</h2>
      <p class="ash opsub">${esc(blockingSentence(r.blocking))}</p>${opStuckNotice(r)}
      ${rows.length ? `<table class="tbl stack opdead"><caption class="sr">Changes that would find plans</caption>
        <thead><tr><th scope="col">Try</th><th scope="col" class="r">Plans</th><th scope="col" class="r">From</th></tr></thead>
        <tbody>${rows.map((x) => `<tr><td class="head">${esc(x.try)}</td><td class="r num" data-l="Plans">${esc(x.plans)}</td><td class="r num" data-l="From">${esc(x.from)}</td></tr>`).join('')}</tbody>
      </table>` : `<p class="note">${esc(dead || "Nothing we found fits every check. Change the dates, the airport or a preference and we'll search again.")}</p>`}`;
  }
  const c = ctx();
  const cmp = r.multi ? multiComparisonTable(r.plans, { ...c, places: DATA.places, result: r }) : comparisonTable(r.plans, c);
  const keys = r.plans.map((p) => p.key);
  const laid = layoutRows(cmp.rows, r.layout || null, keys);
  const pc = plansCovers(r.plans);
  const rowHtml = (row) => `<tr><th scope="row"${row.emph ? ' class="strong"' : ''}>${esc(row.label)}</th>${row.cells.map((cell, i) => cmpCell(row, row.id === 'total' && pc.covs[i] ? { ...cell, cov: pc.covs[i] } : cell, r.plans[0].label)).join('')}</tr>`;
  const head = cmp.columns.map((col, i) => `<th scope="col" class="pc${col.key === 'cheapest' ? ' cg' : ''}"><label class="oppick"><input type="radio" class="opradio" name="opplan" value="${esc(col.key)}"${chosen === col.key ? ' checked' : ''}${!chosen && i > 0 ? ' tabindex="-1"' : ''}><span class="oppl">${esc(col.label)}</span></label>${col.sub ? `<small class="differs">${esc(col.sub)}</small>` : ''}</th>`).join('');
  const keyLine = r.multi
    ? priceKeyLine(r.plans.flatMap((p) => [...p.flights, ...p.stays]).map((o) => keyTypeOf(priceLabel(o, c.now, c.config))))
    : comparisonKeyLine(r.plans, c);
  return `<h2 class="oph" tabindex="-1">${esc(titleFor(r.plans.length, r.plans.some((p) => p.closest)))}</h2>
    <p class="ash opsub">${esc(plansContext(r))} Choose one to see it in full.</p>
    <div class="opscroll"><table class="tbl cmp opcmp"><caption class="sr">The plans, one column each</caption>
      <thead><tr><th scope="col"><span class="sr">Plan</span></th>${head}</tr></thead>
      <tbody>${laid.rows.map(rowHtml).join('')}</tbody>
    </table></div>
    <p class="fine pricekey">${keyLine ? `${esc(keyLine)} ` : ''}${esc(pc.note)}${S.sample ? ' Sample data, not real prices.' : ''}</p>`;
}

/** The plans table folded to one line once a plan is chosen ("Best value · $3,940 · 2 other plans"), with its why line. */
function opPlansFoldHtml(plan, whyHtml) {
  const others = S.result.plans.length - 1;
  return `<h2 class="oph opfoldh" tabindex="-1"><span class="strong">${esc(plan.label)}</span> · <span class="num">${esc(fmtMoney(plan.total))}</span>${others > 0 ? ` <span class="ash">· ${others} other plan${others === 1 ? '' : 's'}</span>` : ''}</h2>${whyHtml || ''}`;
}

function opWirePlanChoice(el) {
  const radios = [...el.querySelectorAll('.opradio')];
  radios.forEach((rd, i) => {
    rd.addEventListener('click', () => opChoose(rd.value));
    rd.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) {
        e.preventDefault(); // arrows move; Enter or Space chooses (§4 results)
        const next = radios[(i + step + radios.length) % radios.length];
        radios.forEach((x) => x.setAttribute('tabindex', x === next ? '0' : '-1'));
        next.focus();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opChoose(rd.value); }
    });
  });
}

// fake-dom (the tests) sets the hash without firing hashchange; a browser fires it and opRoute runs from there.
const opFiresHashchange = () => !(typeof navigator !== 'undefined' && navigator.userAgent === 'fake-dom');

/** Choose a plan (a tap, Enter, or the chat's choose_option): the plan builds below; Back un-chooses (AC-N8). */
function opChoose(key) {
  if (!S.result || !S.result.plans.some((p) => p.key === key)) return;
  OP.chosen = key;
  pfNotePick(S.result.plans.find((p) => p.key === key));
  if (S.runId) {
    const h = planHash(S.runId, key);
    if (location.hash !== h) { location.hash = h; if (opFiresHashchange()) return; }
  }
  opDrawPlan(key);
}

/** "Prices checked Nov 22, 8:01 am, may have changed." (with the age first when they are old): the status line's first part. */
function opPricesLine(checkedAt) {
  const stale = staleHead(checkedAt, Date.now());
  return `${stale ? `${stale} ` : ''}${pricesCheckedLine(checkedAt, Date.now())}${stale && !opVisitor() ? ' Say "check prices again" to search them once more.' : ''}`;
}

function opStatusLine() {
  const parts = [];
  // Compare plans (#97): after switching versions, what was kept, said once.
  if (VS.kept && VS.kept.run === S.runId && VS.kept.text) parts.push(VS.kept.text);
  if (S.result && S.checkedAt && (S.reopened || S.priceChange)) parts.push(opPricesLine(S.checkedAt));
  if (S.relaxed.length) parts.push(relaxedNote(S.relaxed, S.brief));
  const hid = OP.arr ? OP.arr.hidden.filter((id) => opSecEl(id)) : [];
  if (hid.length) parts.push(OP_COPY.hidden(hid.map((id) => sectionName(id, opCityNames())).join(', ')));
  return parts.map((p) => `<p class="opline">${esc(p)}</p>`).join('') + (OP.chosen ? opSuggestedHtml() : '');
}

function opCityNames() {
  const out = {};
  for (const [k, v] of Object.entries(DATA.places.cities || {})) out[k] = v.name;
  return out;
}

// ---- The picks, one step at a time (Kamal, round 2) ------------------------------------------------
// After the search the traveler picks step by step: the flights, then the hotel in the first city,
// then the next city's, then the plan. Each step is today's option cards (src/ui/app.js mixHtml: the
// flight cards, the hotel categories); a later step appears only after the one before. A slim
// progress bar on top names the steps, the current one marked, the finished ones with their pick.
// The chat can move between steps too (go_to_step): picks are kept, and a later one that no longer
// fits (a hotel for other dates than the new flight) shows as "Choose a hotel" again.

// ---- STAR-1: starred hotels (Kamal: "star a hotel in a city and later searches show a category for starred hotels") --
// Kept per signed-in traveler (/api/stars; the local prototype: this browser). A star is free and instant (the page
// changes at once, the store a moment later) and undone by the same tap or the chat's undo.
const STARS = { list: [], loaded: false };
/** The source's own hotel id (LiteAPI's), else the stay's id: what a star is kept by. */
const starKnown = (v) => v !== undefined && v !== null && v !== 'missing' && v !== '';
/**
 * HOTEL-1 (where to stay, as the AI read it): one quiet line on the hotel step that says where these hotels were
 * searched ("Suburbs of Barcelona · 4–15 km from the centre · as the AI read it"), and honestly when the source had none
 * there. The chat changes it ("closer to the centre").
 */
function styleNoneHtml() {
  const said = S.result && Array.isArray(S.result.notes) ? S.result.notes.filter((x) => x.code === 'style_none' || x.code === 'stays_closest') : [];
  return said.map((x) => `<p class="small mstylenone">${esc(noteText(x, S.brief))}</p>`).join('');
}
function stayAreaLineHtml(brief, n) {
  const a = brief && brief.prefs && brief.prefs.area;
  // RESORT-1: the kind of stay without stay areas of its own still says itself (and that it is our guess).
  if ((!a || !a.ai) && styleWant(brief)) return `<p class="small ash mstayarea">${esc(styleChipText(styleWant(brief), cityName(brief.destination.value)))}</p>`;
  if (!a || !a.ai) return '';
  const c = DATA.places.cities[brief.destination && brief.destination.value] || {};
  const where = esc(stayAreaText(a, c.anchor || 'the centre'));
  const t = styleWant(brief);
  if (a.spread && t) {
    const many = esc(stylePlural(t.kind));
    const what = styleFirm(brief) ? t.kind === 'beach_resort' ? 'Only resorts, beachfront first' : `Only ${many}` : `${many.charAt(0).toUpperCase()}${many.slice(1)} first`;
    return `<p class="small ash mstayarea">${n ? `${what}, searched along ${where}` : `No hotels came back along ${where}; ask the chat to look elsewhere on ${esc(c.name || 'the island')}`} <span class="ash">· ${t.lean ? `our guess for ${esc(c.name || 'this place')}; say so in the chat if you want other stays` : t.mark === 'set' ? 'as you set it' : `as the AI read “${esc(t.said || a.name)}”`}</span></p>`;
  }
  return `<p class="small ash mstayarea">${n ? `Hotels searched: ${where}` : `No hotels came back for ${where}; ask the chat to widen it or stay nearer the centre`} <span class="ash">· as the AI read “${esc(a.said || a.name)}”</span></p>`;
}

/** HOTEL-1: a hotel's own city key: the city whose centre it is nearest (≤ 40 km, places.json), else `fallback`. */
function hotelCityKey(h, fallback = '') {
  if (!h || !Number.isFinite(h.lat) || !Number.isFinite(h.lng) || !DATA || !DATA.places) return fallback;
  let best = null;
  for (const [k, c] of Object.entries(DATA.places.cities || {})) {
    if (!Number.isFinite(c.anchor_lat) || !Number.isFinite(c.anchor_lng)) continue;
    const d = kmBetween(h.lat, h.lng, c.anchor_lat, c.anchor_lng);
    if (d <= 40 && (!best || d < best.d)) best = { k, d };
  }
  return best ? best.k : fallback;
}
function kmBetween(aLat, aLng, bLat, bLng) {
  const r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
function starKeyOf(s) { return s && starKnown(s.hotel_id) ? String(s.hotel_id) : s ? String(s.id) : ''; }
function starredFor(city) { return STARS.list.filter((x) => x.city === city); }
const isStarred = (city, key) => STARS.list.some((x) => x.city === city && x.hotel_id === key);
/** The quiet star toggle: on a hotel card, in its details and in Your trips (a stable ref for the chat's act). */
function starBtnHtml(card, where = '') {
  if (!card || !card.city_key || !card.hotel_key) return '';
  const on = isStarred(card.city_key, card.hotel_key);
  const corner = where === 'corner';
  // UX-3 (M15): the tooltip says what a star does; (M16) on a card of the one page it is a small icon in the corner.
  return `<button class="ul hstar${corner ? ' hstarc' : ''}${on ? ' on' : ''}" type="button" data-star="${esc(`${card.city_key}|${card.hotel_key}`)}" aria-pressed="${on}" aria-label="${esc(`${on ? 'Starred' : 'Star'}: ${card.name}`)}" title="${esc(starTip(card.city_key, on))}">${starInner(on, corner)}</button>`;
}
/** UX-3 (M15): what a star does, in its tooltip: "Star it to see it first when you search Lisbon again". */
// GRID-1 (Kamal: "how can I star a hotel for future searches in that city?"): the tooltip says it in his words.
const starTip = (city, on) => (on ? `Starred: it comes first next time you search ${cityName(city) || 'this city'}. Tap to unstar.` : `Star to see it first next time you search ${cityName(city) || 'this city'}`);
/**
 * GRID-1: on a card's photo the star is a light chip (the same on every photo, light or dark theme): a drawn star, an
 * outline until it is starred, filled in the theme's colour after; the word ("Star", "Starred") opens beside it on hover
 * or focus. Its name is the button's label, so the chip itself is hidden from screen readers.
 */
const STAR_PATH = 'M12 3.6l2.55 5.2 5.73.83-4.14 4.04.98 5.7L12 16.68l-5.12 2.69.98-5.7-4.14-4.04 5.73-.83z';
const starIcon = (on) => `<svg class="hsti" viewBox="0 0 24 24" width="32" height="18" focusable="false"><path d="${STAR_PATH}" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const starInner = (on, corner) => (corner ? `<span class="hstv" aria-hidden="true"><span class="hstl">${on ? 'Starred' : 'Star'}</span>${starIcon(on)}</span>` : `<span aria-hidden="true">${on ? '★' : '☆'}</span> ${on ? 'Starred' : 'Star'}`);
/** Star or unstar one hotel of a city. → the undo (the same change the other way). */
function opToggleStar(city, key, info = {}) {
  const on = isStarred(city, key);
  STARS.loaded = true; // the list on the page is now theirs (a star given here never switches the category)
  const was = STARS.list.slice();
  if (on) STARS.list = STARS.list.filter((x) => !(x.city === city && x.hotel_id === key));
  else STARS.list = [{ city, hotel_id: key, name: info.name || key, ...(Number.isInteger(info.stars) ? { stars: info.stars } : {}), ...(info.area ? { area: info.area } : {}), at: Date.now() }, ...STARS.list];
  opStarsChanged();
  const change = on ? { unstar: { city, hotel_id: key } } : { star: STARS.list[0] };
  if (BACKEND && typeof BACKEND.saveStar === 'function') Promise.resolve().then(() => BACKEND.saveStar(change)).then((list) => { if (Array.isArray(list)) { STARS.list = list; opStarsChanged(true); } }).catch(() => {});
  announce(`${info.name || 'The hotel'} ${on ? 'unstarred' : 'starred'}.`);
  return () => { const back = was.find((x) => x.city === city && x.hotel_id === key); if (Boolean(back) !== isStarred(city, key)) opToggleStar(city, key, back || info); };
}
/** Every star on the page follows (cards, details, Your trips); the hotel step's category comes or goes. */
function opStarsChanged(quiet = false) {
  for (const b of document.querySelectorAll('[data-star]')) {
    const [city, key] = String(b.dataset.star).split('|');
    const on = isStarred(city, key);
    if ((b.getAttribute('aria-pressed') === 'true') === on) continue;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
    const name = String(b.getAttribute('aria-label') || '').replace(/^(Starred|Star): /, '');
    b.setAttribute('aria-label', `${on ? 'Starred' : 'Star'}: ${name}`);
    b.setAttribute('title', starTip(city, on));
    b.innerHTML = starInner(on, b.classList.contains('hstarc'));
  }
  if (!quiet && S.result && opState() === 'results' && opStepNow().startsWith('hotel:')) redrawMix(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.star ? `[data-star="${CSS.escape(document.activeElement.dataset.star)}"]` : null);
  if (parseRoute(location.hash || '#/').name === 'trips') renderTrips();
}
function opOnStar(e) {
  const b = e && e.target && e.target.closest ? e.target.closest('[data-star]') : null;
  if (!b) return;
  e.preventDefault();
  const [city, key] = String(b.dataset.star).split('|');
  const row = [...PHOTO_ROWS.values()].find((x) => x.city_key === city && x.hotel_key === key);
  const kept = STARS.list.find((x) => x.city === city && x.hotel_id === key);
  const was = isStarred(city, key);
  opToggleStar(city, key, row ? { name: row.name, stars: row.stars_n, area: row.area_text || row.district } : kept || {});
  // UX-3 (M15): the first star of the visit says once what it does (in the chat: nothing on the page moves).
  if (ONE && !was && !STARS.told) { STARS.told = true; askSay(`Starred. Next time you search ${cityName(city) || 'this city'}, it comes first; your starred hotels are in Your trips.`); }
}
/** The stars as they were (an undo): each one given since is taken back, each one taken back is given again. */
function opStarsBack(was) {
  const same = (a, b) => a.city === b.city && a.hotel_id === b.hotel_id;
  for (const x of STARS.list.filter((n) => !was.some((w) => same(w, n)))) opToggleStar(x.city, x.hotel_id, x);
  for (const w of was.filter((o) => !STARS.list.some((n) => same(n, o)))) opToggleStar(w.city, w.hotel_id, w);
}
/** The traveler's stars, read once (signed in: the store; the prototype: this browser). */
function opLoadStars() {
  if (!BACKEND || typeof BACKEND.stars !== 'function') return;
  Promise.resolve().then(() => BACKEND.stars()).then((list) => {
    if (!Array.isArray(list)) return;
    STARS.list = list;
    STARS.loaded = true;
    if (list.length && S.result && opState() === 'results' && opStepNow().startsWith('hotel:')) opDrawSteps({ hold: true });
    if (list.length && parseRoute(location.hash || '#/').name === 'trips') renderTrips();
  }).catch(() => {});
}
/** STAR-1, for the chat: the traveler's starred hotels in this trip's cities, and whether each came back (its price). */
function opStarredView() {
  const cities = S.brief ? (isMultiCity(S.brief) ? S.brief.cities.map((c) => c.value) : [S.brief.destination && S.brief.destination.value]) : [];
  const st = S.result && S.mix && S.mix.for === S.result ? S.mix : null;
  return STARS.list.filter((x) => cities.includes(x.city)).slice(0, 10).map((x) => {
    let price = null;
    try {
      const pool = st ? [...(S.result.multi ? st.m.cities.flatMap((c) => c.stays) : [...st.m.hotels, ...(S.result.stays || []), ...Object.values(S.result.stays_by_window || {}).flat()])] : [];
      const s = pool.find((o) => starKeyOf(o) === x.hotel_id && Number.isFinite(o.total));
      price = s ? Math.round(s.total) : null;
    } catch { price = null; }
    return { name: x.name, city: cityName(x.city), in_results: price !== null, ...(price !== null ? { price } : {}) };
  });
}

/** The steps of this trip: flights, one hotel step per city, your plan. */
function opSteps() {
  const r = S.result;
  const cities = r && r.multi ? (S.brief.cities || []).map((c) => c.value) : [S.brief.destination.value];
  return [{ id: 'flights', name: 'Flights' }, ...cities.map((k, i) => ({ id: `hotel:${k}`, name: `${cityName(k) || k} hotel`, city: i })), { id: 'plan', name: 'Your plan' }];
}

/** Where the traveler is now: a step id of opSteps(). */
function opStepNow() {
  if (OP.chosen) return 'plan';
  const st = S.mix && S.result && S.mix.for === S.result ? S.mix : null;
  if (!st || st.step !== 'hotel') return 'flights';
  return opSteps().filter((x) => x.id.startsWith('hotel:'))[st.city || 0].id;
}

/**
 * The one page's words on today's step markup: each Continue names the next step ("Continue to the
 * Porto hotel"). UX-1 (H2): the pinned bar's button is always the real next step: "Continue to the Lisbon
 * hotel →", then "Continue to the Porto hotel →", then "See your plan →". It is never greyed out without a
 * reason: when the plan can't be shown yet, the line beside it says why (#mixWhy).
 */
function opMixWords(html, st) {
  const cities = S.result.multi ? st.m.cities.map((c) => cityName(c.city)) : [cityName(S.brief.destination.value)];
  const next = opNextStep(st);
  let out = html
    .replace(/<div class="mdivide"[^>]*>[\s\S]*?<\/span><\/div>/g, '') // the progress bar separates the steps
    .replace('data-step="hotel">Continue to hotels</button>', `data-step="hotel0">Continue to the ${esc(cities[0] || '')} hotel</button>`)
    .replace('data-step="hotel">Continue to hotel</button>', `data-step="hotel">Continue to the ${esc(cities[0] || '')} hotel</button>`)
    .replace(/(id="mixReview")( disabled)?>Review plan →</, (m0, id, dis) => (next
      ? `${id} data-opnext="${esc(next.step)}">${esc(next.label)} →<`
      : `${id}${dis ? ' disabled aria-describedby="mixWhy"' : ''}>See your plan →<`));
  return out;
}

/**
 * UX-1 (H2), UX-2 (H10): the bar's button: { step, label } for a hotel step, or null for "See your plan". It goes to
 * each hotel step the traveler hasn't opened yet (a pick made for them is never the reason to skip one: one tap on a
 * flight used to turn it into "See your plan"); once every step was seen, to the plan whenever the picks make one.
 * The steps bar still opens Your plan early; the plan then says which picks were made for them (opSuggestedHtml).
 */
function opNextStep(st) {
  const cities = S.result.multi ? st.m.cities.map((c) => cityName(c.city)) : [cityName(S.brief.destination.value)];
  const ids = opSteps().filter((x) => x.id.startsWith('hotel:')).map((x) => x.id);
  const hs = cities.map((name, i) => ({ i, id: ids[i], step: S.result.multi ? `hotel${i}` : 'hotel', label: `Continue to the ${name} hotel` }));
  const cur = st.step === 'hotel' ? (st.city || 0) : -1;
  const seen = opSeenSteps();
  const unseen = hs.filter((h) => h.i !== cur && !seen.has(h.id));
  const next = unseen.find((h) => h.i > cur) || unseen[0];
  if (next) return { step: next.step, label: next.label };
  if (cur >= hs.length - 1) return null;
  let ready = false;
  try { ready = mixPicksReady(st); } catch { ready = false; }
  return ready ? null : { step: hs[cur + 1].step, label: hs[cur + 1].label };
}

/**
 * UX-2 (H10): the steps the traveler has opened on this trip (Flights is where it starts). Kept across its versions and
 * across a new search that kept their picks (M1); a saved trip reopened was walked through before (all of them).
 */
function opSeenSteps() {
  // UX-3 (H13): kept per run, never carried from one trip to the next (live: the Porto hotel step was skipped on a
  // later trip in the same tab, because the steps seen on earlier trips came along). A search seeds its run (Flights,
  // plus the hotel steps whose hotel a new search of the same trip kept, M1); a version switched to, the steps whose
  // picks the switch kept; anything else opened from the store (a reload, a link, Your trips) was walked before.
  const key = S.runId || '';
  let set = OP.seenBy.get(key);
  if (!set) {
    set = new Set(['flights']);
    const seed = OP.seenSeed && OP.seenSeed.run === key ? OP.seenSeed.steps : null;
    if (seed) for (const x of seed) set.add(x);
    else if (S.reopened && S.result) for (const x of opSteps()) set.add(x.id);
    if (key) OP.seenBy.set(key, set);
  }
  if (OP.seenSeed && OP.seenSeed.run === key) OP.seenSeed = null;
  return set;
}
/** UX-3 (H13): the run that lands next starts with Flights and these steps seen (it replaces what that run had). */
function opSeedSeen(run, steps = []) {
  if (!run) return;
  OP.seenBy.delete(run);
  OP.seenSeed = { run, steps: [...steps] };
}

/**
 * UX-2 (H10): on Your plan, a hotel the traveler never looked at is said to be ours, with the way to it: "Suggested
 * for you: Pensão Rossio (Lisbon hotel). Change". Only for a step they haven't opened (the steps bar opens the plan early).
 */
function opSuggestedHtml() {
  const p = OP.chosen ? currentPlan(OP.chosen) : null;
  if (!p || !S.result) return '';
  const seen = opSeenSteps();
  const stays = (Array.isArray(p.stays) ? p.stays : [p.stay]).filter(Boolean);
  return opSteps().filter((x) => x.id.startsWith('hotel:')).map((x, i) => {
    const s = stays[i];
    if (!s || seen.has(x.id)) return '';
    return `<p class="opline opsugg">Suggested for you: <span class="strong">${esc(s.name)}</span> (${esc(x.name)}), our Recommended pick. <button type="button" class="ul" data-opsugg="${esc(x.id)}" aria-label="${esc(`Change the ${x.name}`)}">Change</button></p>`;
  }).join('');
}

/** True at the last hotel step (the plan can be seen). */
function opLastStep(st) {
  if (st.step !== 'hotel') return false;
  return !S.result.multi || (st.city || 0) >= (S.result.multi ? st.m.cities.length - 1 : 0);
}

/** One finished step's pick, in one line. */
function opStepPick(step) {
  const st = mixState();
  const c = ctx();
  try {
    if (step.id === 'flights') {
      if (S.result.multi) { const fl = st.m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i])).filter(Boolean); return `${fmtMoney(fl.reduce((t, f) => t + f.total, 0))} · ${flightsWord(fl)}`; }
      const f = cabinAll(st).find((x) => x.id === st.f);
      if (!f) return '';
      const fc = flightCard(f, c);
      return `${fc.price} · ${fc.airline} · ${fc.stops.toLowerCase()}`; // UX-1 (L5): the price first, so a narrow tab cuts the airline, never the price
    }
    if (step.id.startsWith('hotel:')) {
      const h = stayById(st, S.result.multi ? st.s[step.city] : st.s);
      return h ? h.name : '';
    }
  } catch { return ''; }
  return '';
}

/**
 * The slim progress bar: Flights · Lisbon hotel · Porto hotel · Your plan; a finished step reopens on a tap.
 * UX-1 (H2): a later step opens on a tap too when it can be reached with the picks on screen (every hotel step;
 * Your plan once every part has a priced pick). One that can't says why in its tooltip.
 */
function opProgressHtml() {
  const steps = opSteps();
  const now = opStepNow();
  const at = steps.findIndex((x) => x.id === now);
  let ready = null;
  const planReady = () => { if (ready === null) { try { ready = mixPicksReady(); } catch { ready = false; } } return ready; };
  return `<ol class="opprog" aria-label="Your picks, step by step">${steps.map((x, i) => {
    const done = i < at;
    const later = i > at;
    const reach = later && (x.id !== 'plan' || planReady());
    const pick = done ? opStepPick(x) : '';
    // Roadmap 13: the button's name is its own words (WCAG 2.5.3, label in name), with what it does after them.
    const tail = done ? (pick ? '' : ': done') + '. Change' : x.id === 'plan' ? ': see it with these picks' : ': go to this step';
    const inner = `<span class="opps num" aria-hidden="true">${i + 1}</span><span class="oppn">${esc(x.name)}</span>${pick ? `<span class="sr">: </span><span class="oppk">${esc(pick)}</span>` : ''}<span class="sr">${esc(tail)}</span>`;
    const why = later && !reach ? ' title="Choose a hotel priced for these dates first" aria-disabled="true"' : '';
    return `<li class="oppi${done ? ' done' : ''}${reach ? ' reach' : ''}${i === at ? ' now' : ''}"${i === at ? ' aria-current="step"' : ''}>${done || reach ? `<button type="button" class="oppb" data-opstep="${esc(x.id)}">${inner}</button>` : `<span class="oppb"${why}>${inner}</span>`}</li>`;
  }).join('')}</ol>`;
}

/** UX-1 (H2): every part has a priced pick, so the plan can be shown (reviewMix's checks, nothing opened). */
function mixPicksReady(st = mixState()) {
  const r = S.result;
  if (!r || !r.plans.length) return false;
  if (!r.multi) {
    const f = cabinAll(st).find((x) => x.id === st.f);
    return Boolean(f) && !hotelPrice(stayById(st, st.s) || { id: st.s }, st.m.staysFor(f) || [], ctx()).unpriced;
  }
  const dates = multiCityDates(S.brief);
  const flights = st.m.legs.map((l, i) => legAll(l).find((x) => x.id === st.f[i]));
  if (!dates || flights.some((x) => !x)) return false;
  return st.m.cities.every((city, i) => Boolean(hotelPrice(stayById(st, st.s[i]) || { id: st.s[i] }, cityPool(city, cityWindowFor(i, flights, dates, st.m.between)), ctx()).offer));
}

function opWireProgress(el) {
  el.querySelectorAll('[data-opstep]').forEach((b) => b.addEventListener('click', () => opGoToStep(b.dataset.opstep)));
}

/**
 * Go to a step (a tap on the progress bar, a Continue, or the chat's go_to_step). Accepts the mix's own
 * names too ('flight', 'hotel', 'hotel1'). Picks are kept; nothing is searched. Returns the step it left.
 */
function opGoToStep(step) {
  if (VS.kept && !VS.kept.hold) VS.kept = null; // compare plans: what a switch kept is said once, until the traveler moves on
  VS.closed = null; // SMALL-1: a closed version's Undo stays until the traveler moves on
  const r = S.result;
  if (!r || !r.plans.length) return null;
  const was = opStepNow();
  OP.visit = (OP.visit || 0) + 1; // GRID-1: a step opened again leads its tabs with the hotel chosen meanwhile
  const st = mixState();
  const steps = opSteps();
  let id = String(step || '');
  if (id === 'flight') id = 'flights';
  const m = /^hotel(\d*)$/.exec(id);
  if (m) id = steps.filter((x) => x.id.startsWith('hotel:'))[Number(m[1] || 0)]?.id || '';
  const target = steps.find((x) => x.id === id);
  if (!target) return null;
  if (target.id === 'plan') {
    if (reviewMix()) return was;
    // A pick is missing (a hotel not priced for the chosen flight's dates): that hotel's step instead.
    const hs = steps.filter((x) => x.id.startsWith('hotel:'));
    return hs.length && hs[hs.length - 1].id !== was ? opGoToStep(hs[hs.length - 1].id) && was : null;
  }
  st.step = target.id === 'flights' ? 'flight' : 'hotel';
  st.city = target.id === 'flights' ? 0 : target.city;
  opSeenSteps().add(target.id); // UX-2 (H10)
  if (OP.chosen) {
    OP.chosen = null;
    // UX-2 (M9): from the plan the steps are drawn by the route; a hotel step then lands with its prices in view.
    if (target.id.startsWith('hotel:')) OP.landHotel = target.id;
    if (S.runId) { const h = plansHash(S.runId); if (location.hash !== h) { location.hash = h; if (opFiresHashchange()) return was; } }
    opDrawResults();
  } else opDrawSteps({ moved: true });
  const head = document.querySelector('#mixWrap .mstep .mixh');
  if (head && !opChatFocused()) head.focus({ preventScroll: true });
  // Backlog 3: the one scroll of a move to a step, calm. Forward: the step just finished, now its row, lands
  // under the pinned strip with the next step right below it; back: the step that opened again.
  const forward = steps.findIndex((x) => x.id === target.id) > steps.findIndex((x) => x.id === was);
  const rows = [...document.querySelectorAll('#sec-plans .opfold')];
  const part = forward && rows.length ? rows[rows.length - 1] : document.querySelector('#mixWrap .mstep') || opSecEl('plans');
  // UX-2 (M9): a hotel step lands with its first row's prices above the pinned bar, however it was opened.
  if (target.id.startsWith('hotel:')) opLandHotelStep(part); else opScrollToPart(part);
  return was;
}

/**
 * UX-2 (M9): every way into a hotel step (the bar, the steps bar, the chat, a reopened trip) lands it as Continue does:
 * the first row's prices above the pinned bar, never scrolled past the step's own heading. One calm scroll.
 * part: what the move would bring under the pinned strip (the row of the step just finished, or the step); null: no move.
 */
function opLandHotelStep(part, o = {}) {
  const cur = window.scrollY || 0;
  let base = o.from ?? cur;
  if (part && part.getBoundingClientRect) {
    const off = opPinned() + MOTION.gap;
    const rc = part.getBoundingClientRect();
    if (!(rc.top >= off - 1 && rc.top <= off + (window.innerHeight || 0) / 4)) base = Math.round(rc.top + cur - off);
  }
  const y = opFirstPricesY(base);
  if (Math.abs(y - cur) >= 1) calmScrollTo(y);
}
/** The scroll (from `base` on) that shows the open hotel step's first prices above the pinned bar, up to its heading. */
function opFirstPricesY(base) {
  const step = document.querySelector('#mixWrap .mstep');
  const price = document.querySelector('#mixWrap .mstep .mcard .mprice');
  if (!step || !price || !price.getBoundingClientRect) return base;
  const cur = window.scrollY || 0;
  const vh = window.innerHeight || 0;
  const bar = document.querySelector('.mixbar');
  const br = bar && bar.getBoundingClientRect ? bar.getBoundingClientRect() : null;
  const barTop = br && br.height ? Math.min(br.top, vh) : vh;
  const pr = price.getBoundingClientRect();
  if (!pr.height && !pr.top) return base; // no layout (tests): as before
  const need = Math.round(pr.bottom + cur + 16 - barTop);
  const most = Math.round(step.getBoundingClientRect().top + cur - (opPinned() + MOTION.gap));
  return Math.max(base, Math.min(need, most));
}

/** What a step change replaces: the finished-step rows and the open step (backlog 3). */
function opStepParts(el) {
  if (!el) return null;
  const head = el.querySelector('#mixWrap .mstep .mixh');
  return { rows: new Set([...el.querySelectorAll('.opfold')].map((b) => b.dataset.opfold)), step: head ? head.id : '' };
}

/**
 * The plans section as the current step: the progress bar, then the step's cards (today's mix).
 * o.moved (backlog 3: a step finished or opened again): the step just finished settles into its row, then the
 * next step rises into place below it (220 ms, ease-out; transform and opacity only). A redraw of the same
 * step (a pick, a list, a view) moves nothing: it is held where it was (o.hold, or redrawMix's own keep).
 */
function opDrawSteps(o = {}) {
  const r = S.result;
  if (!r.plans.length) { opPlansSection(opPlansTableHtml(null)); return; }
  opPicksKeep(); // UX-4: every draw of the steps follows the picks; they go with the run (deduped)
  const before = o.moved ? opStepParts(opSecEl('plans')) : null;
  const held = o.hold ? calmAnchor(opById('opSecs'), OP_ANCHORS, opPinned()) : null;
  const el = opPlansSection(`<h2 class="oph sr" tabindex="-1">Your picks</h2>${opFoldsHtml()}<div id="mixWrap">${mixHtml()}</div>`);
  wireMix();
  el.querySelectorAll('[data-opfold]').forEach((b) => b.addEventListener('click', () => opGoToStep(b.dataset.opfold)));
  opShowProgress();
  if (held) calmHold(held);
  if (!before) return;
  const fresh = [...el.querySelectorAll('.opfold')].filter((b) => !before.rows.has(b.dataset.opfold));
  for (const b of fresh) calmRise(b, { y: 4, ms: MOTION.fade });
  const head = el.querySelector('#mixWrap .mstep .mixh');
  if (head && head.id !== before.step) calmRise(el.querySelector('#mix') || el, { delay: fresh.length ? MOTION.delay : 0 });
}

/** What the traveler may be looking at on the steps and the plan: options, rows, headings, sections (backlog 3). */
const OP_ANCHORS = '[data-ref], [data-opfold], .mixh[id], #opSecs > [data-sec]';
/** The bottom of the strip pinned at the top (the steps, and the summary where it is pinned). */
const opPinned = () => pinnedBottom([opById('sec-summary'), opById('opProg')]);

/**
 * Backlog 3: scroll calmly so a part lands just under the pinned strip, unless it is already in a good place
 * (its top within the first quarter of the window below the strip). At most one scroll; reduced motion: at once.
 */
function opScrollToPart(el, o = {}) {
  if (!el || !el.getBoundingClientRect) return;
  const off = opPinned() + MOTION.gap;
  const rc = el.getBoundingClientRect();
  const vh = window.innerHeight || 0;
  if (!o.always && rc.top >= off - 1 && rc.top <= off + vh / 4) return;
  calmScrollTo(Math.round(rc.top + (window.scrollY || 0) - off));
}

/**
 * Backlog 3 (b): the AI layout lands after the plans, often once the traveler is picking. On the one page it
 * never moves them: the trip on screen stays as it is (its plans, the current step, the picks, the open lists
 * and folds, the scroll), and nothing in view is drawn again. Its words are kept with the trip (area notes,
 * stories, transfer notes; the why and caveat lines only for a plan that is the same pair) and its order and
 * emphasis show where a part is drawn next. Its own choice of plans is not taken: the steps' cards and picks
 * come from the plans already on screen (the server keeps those too, lib/orchestrator.ts).
 */
const opPlanIds = (p) => (p ? [...(p.flights || [p.flight]), ...(p.stays || [p.stay])].map((x) => (x ? x.id : '')).join('|') : '');
function opLateLayout(ev) {
  const r = S.result;
  const next = ev && ev.result;
  const L = next && next.layout;
  // Approved item 6: the AI's arrangement of the grids (and the plan) is kept too; a grid on screen keeps the
  // arrangement it was drawn with (opArrFor), so nothing moves now: it shows the next time a grid is drawn.
  const A = next && next.arrange;
  if (r && A && typeof A === 'object') {
    const cur = r.arrange || { steps: {} };
    r.arrange = { steps: { ...(cur.steps || {}), ...(A.steps || {}) }, ...(cur.plan || A.plan ? { plan: cur.plan || A.plan } : {}) };
  }
  if (r && A && L && typeof L === 'object' && !Object.keys(L).length) return true; // the arrangement alone
  if (!r || !L || typeof L !== 'object') return false;
  const same = (k) => { const a = r.plans.find((p) => p.key === k); const b = (next.plans || []).find((p) => p.key === k); return Boolean(a && b && opPlanIds(a) === opPlanIds(b)); };
  const forSame = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k]) => same(k)));
  r.layout = { ...(r.layout || {}), ...L, why_lines: forSame(L.why_lines), caveat_lines: forSame(L.caveat_lines), alternatives: [] };
  for (const p of r.plans) { const line = r.layout.caveat_lines[p.key]; if (line && p.caveats && p.caveats.length) p.caveat_line = line; }
  // NOPLAN-1: the AI's note above closest plans replaces the code line in place (words only; nothing moves).
  const noteEl = (r.closest || r.cabin_fallback || r.airport_switch) && r.layout.closest_note && typeof document !== 'undefined' ? document.querySelector('.mclosest') : null;
  if (noteEl) noteEl.textContent = r.layout.closest_note;
  return true;
}

/**
 * Kamal, round 3 (1): a redraw of the step never moves the page. Before: the box's height and the
 * clicked control's place on screen; after: the box holds that height for a moment (photos lay out)
 * and the page scrolls by the control's drift, if any. Returns the "after" step.
 */
function opKeepPlace(box, focusSel) {
  const y = window.scrollY || 0;
  const h = box.offsetHeight || 0;
  const was = focusSel ? box.querySelector(focusSel) : null;
  const top = was && was.getBoundingClientRect ? was.getBoundingClientRect().top : null;
  if (h) box.style.minHeight = `${h}px`;
  return () => {
    if ((window.scrollY || 0) !== y) window.scrollTo(0, y);
    const now = focusSel ? box.querySelector(focusSel) : null;
    if (now && top !== null) { const d = now.getBoundingClientRect().top - top; if (Math.abs(d) >= 1) window.scrollBy(0, d); }
    clearTimeout(box.opHold);
    box.opHold = setTimeout(() => { box.style.minHeight = ''; }, 1500);
  };
}

/**
 * Kamal, round 3 (2): each finished step as one calm row above the open one ("Flights · TAP · Sat Feb 20
 * SEA 1:05 pm → LIS · nonstop out, 1 stop back · $1,840"; "Lisbon · Memmo Alfama · 3 nights · $1,120").
 * A row is a button (aria-expanded): it opens that step again; only the current step is open.
 */
function opFoldsHtml() {
  const steps = opSteps();
  const at = steps.findIndex((x) => x.id === opStepNow());
  const rows = steps.slice(0, Math.max(0, at)).map((x) => {
    const t = opFoldText(x);
    return `<button type="button" class="opfold" data-opfold="${esc(x.id)}" aria-expanded="false" aria-label="${esc(`${x.name}: ${t}. Change`)}"><span class="opfoldn">${esc(x.id === 'flights' ? 'Flights' : x.name.replace(/ hotel$/, ''))}</span><span class="opfoldt">${esc(t)}</span><span class="opfoldc ul">Change</span></button>`;
  });
  return rows.length ? `<div class="opfolds">${rows.join('')}</div>` : '';
}

function opFoldText(step) {
  const st = mixState();
  const c = ctx();
  try {
    if (step.id === 'flights') {
      const fl = S.result.multi ? st.m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i])).filter(Boolean) : [cabinAll(st).find((x) => x.id === st.f)].filter(Boolean);
      if (!fl.length) return '';
      const cards = fl.map((f) => flightCard(f, c));
      const d0 = cards[0].dirs[0];
      const stops = S.result.multi ? flightsWord(fl) : cards[0].dirs.map((d, i) => `${d.stops.replace(/ via .*/, '')} ${i === 0 ? 'out' : 'back'}`).join(', ');
      const airlines = [...new Set(cards.map((x) => x.airline))].join(', ');
      const cabins = [...new Set(cards.map((x) => x.cabin).filter(Boolean))].join(', '); // Kamal round 6
      return [airlines, cabins, `${d0.day} ${d0.from} ${d0.dep} → ${d0.to}`, stops, fmtMoney(fl.reduce((t, f) => t + f.total, 0))].filter(Boolean).join(' · ');
    }
    if (step.id.startsWith('hotel:')) {
      const i = step.city || 0;
      const sel = stayById(st, S.result.multi ? st.s[i] : st.s);
      if (!sel) return 'Choose a hotel';
      let pr;
      if (S.result.multi) {
        const flights = st.m.legs.map((l, k) => legAll(l).find((f) => f.id === st.f[k]) || l.flights[0]);
        pr = hotelPrice(sel, cityPool(st.m.cities[i], cityWindowFor(i, flights, multiCityDates(S.brief), st.m.between)), c);
      } else {
        const f = cabinAll(st).find((x) => x.id === st.f);
        pr = hotelPrice(sel, (f && st.m.staysFor(f)) || [], c);
      }
      return [sel.name, pr && !pr.unpriced ? `${pr.nights} night${pr.nights === 1 ? '' : 's'}` : '', pr && !pr.unpriced ? pr.price : ''].filter(Boolean).join(' · ');
    }
  } catch { return ''; }
  return '';
}

/**
 * Kamal, round 3 (3): the clear way to pick: a full-width "Choose …" button on every card. It picks
 * that option (the card's own radio, so everything else follows as before) and moves to the next step
 * (on a 2-city flight step, where each leg is picked, the Continue button moves on).
 */
function opChooseHtml(name, id, label, chosen) {
  // Kamal, round 5 (4): a long name never spills out of the button: the verb stays, the name takes one line
  // and ends in "…" (CSS), the full words are the button's name and its tooltip.
  const full = chosen ? `Chosen: ${label}` : `Choose ${label}`;
  return `<button type="button" class="btn opchoose${chosen ? ' ghost' : ''}" data-opchoose="${esc(`${name}|${id}`)}" aria-label="${esc(full)}" title="${esc(label)}"${chosen ? ' aria-pressed="true"' : ''}><span class="opchv">${chosen ? 'Chosen:' : 'Choose'}</span> <span class="opchn">${esc(label)}</span></button>`;
}
function opOnChoose(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-opchoose]') : null;
  if (!b) return;
  const [name, ...rest] = b.dataset.opchoose.split('|');
  const id = rest.join('|');
  const box = document.getElementById('mixWrap');
  const radio = box && [...box.querySelectorAll('.mradio')].find((x) => x.getAttribute('name') === name && x.value === id);
  const st = S.mix;
  const at = opStepNow();
  OP.pickedRefs.add(id); // approved item 6: their own pick is never folded
  if (radio && !radio.checked) {
    if (st) st.ptr = 0; // the button decides where to go next, not the flight card's own shortcut
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (/^mixf\d$/.test(name)) return; // a 2-city leg: the Continue button moves on
  if (opStepNow() !== at) return;
  const steps = opSteps();
  const next = steps[steps.findIndex((x) => x.id === at) + 1];
  if (next) opGoToStep(next.id);
}

/**
 * Kamal, round 2 (B): the steps bar is its own strip at the top of the page column, sticky the whole
 * time (under the summary line where that is pinned), outside the sections, so neither scrolling nor
 * the AI's arrangement moves it; it never covers the chat (the chat has its own column or bar).
 */
function opShowProgress(st = opState()) {
  const bar = opById('opProg');
  if (!bar) return;
  // Kamal (Home): the strip is there in every state past the start page, with Home at its left edge;
  // the steps join it once there are plans.
  const on = st !== 'empty' && st !== 'page';
  const steps = on && Boolean(S.result && S.result.plans.length) && (st === 'results' || st === 'plan');
  bar.hidden = !on;
  let mini = '';
  try { mini = on && S.brief ? summaryItems(briefChips(S.brief), []).map((x) => x.text).join(' · ') : ''; } catch { mini = ''; }
  let stepsHtml = '';
  try { stepsHtml = steps ? opProgressHtml() : ''; } catch { stepsHtml = ''; }
  bar.innerHTML = on ? `<div class="opprogrow">${opHomeHtml()}${stepsHtml}<p class="opmini" title="${esc(mini)}">${esc(mini)}</p></div>` : '';
  if (stepsHtml) opWireProgress(bar);
  opPinOffset();
  opTrail();
  vsDraw(); // compare plans (#97): the versions strip (or the board) beside the steps
}

/**
 * Kamal (2026-11-22): "keep a home button all the way in user journey". A quiet Home at the left of the
 * pinned strip: the same fresh start as the Itinera mark and the chat's go_to start (opStartOver), so
 * it has one code path; data-ref="go:start" names it for the chat.
 */
const OP_HOME_ICON = '<svg class="ophomeic" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="M3.6 9.1 10 3.9l6.4 5.2V16a.9.9 0 0 1-.9.9h-3.4v-4.6H7.9v4.6H4.5a.9.9 0 0 1-.9-.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
function opHomeHtml() {
  return `<a class="ophome" id="opHome" href="#/" data-ref="go:start" title="Back to the first page: a new trip">${OP_HOME_ICON}<span>Home</span></a>`;
}

/** The Itinera mark and Home, in every state: a fresh start (a modified click opens the start page elsewhere, as a link does). */
function opOnHome(e) {
  const a = e && e.target && e.target.closest ? e.target.closest('#opHome, #vbHome, header.site .mark') : null;
  if (!a || e.defaultPrevented || (e.button && e.button !== 0) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (opVisitor() && a.matches('header.site .mark')) return; // roadmap 8: a visitor's mark goes back to the front door
  e.preventDefault();
  dsClear(); // a fresh start: the ideas stay in Your trips
  opStartOver({ quiet: true });
  dsDraw();
}
/** Where the steps bar pins: right under the summary line when the summary is pinned (wide screens), else at the top. */
function opPinOffset() {
  const sum = opById('sec-summary');
  let h = 0;
  try { h = sum && !sum.hidden && getComputedStyle(sum).position === 'sticky' ? Math.round(sum.getBoundingClientRect().height) : 0; } catch { h = 0; }
  document.documentElement.style.setProperty('--op-sum-h', `${h}px`);
}

/**
 * The steps, drawn whole: when the plans land, a saved trip opens, or the traveler comes back to the steps
 * (Back from the plan, a step of the plan's rows, go back to my results). Backlog 3: the plans land where the
 * traveler is (a flight they were reading stays where it is); otherwise the steps are a new page: it rises
 * in and the window goes calmly to its top. A saved trip's outline fades into its steps in place.
 */
function opDrawResults() {
  clearTimers();
  OP.chosen = null;
  const land = OP.landing;
  const had = Boolean(opSecEl('plans'));
  opSetState('results');
  opDrawSummary();
  opDropPlanSections();
  opDrawSteps();
  OP.present = ['plans'];
  opLoadArrangement();
  opApplyArrangement({ still: true });
  opStatus(opStatusLine());
  const sec = opSecEl('plans');
  if (land) {
    // Arranged audit: the search's progress (5–7 rows, 400–750 px) gives way to the steps: what stays (the steps
    // strip, the sections' box, the footer) re-forms in one fade from 0, so the swap is never a jump (it was
    // 0.19–0.35 of layout shift on a first live search); the new section rises in by itself (opPlansSection).
    for (const el of [opById('opProg'), opById('opSecs'), document.querySelector('.opfoot')]) calmFade(el, { from: 0, ms: MOTION.ms });
    if (window.scrollY > 0) calmScrollTo(0); // the steps from their top
    return;
  }
  if (had && sec) calmFade(sec, { from: 0.4 }); // the outline (or the steps before) fades into the steps
  calmScrollTo(0);
  // UX-2 (M9): a hotel step opened from the plan ("Change", the steps bar) lands with its first prices above the bar.
  const landH = OP.landHotel;
  OP.landHotel = null;
  if (landH && opStepNow() === landH) opLandHotelStep(null, { from: 0 });
}

/** A section wrapper for one part of the plan. */
function opSection(id, inner, title) {
  const el = document.createElement('section');
  el.className = 'opsec';
  el.id = `sec-${id}`;
  el.dataset.sec = id;
  el.innerHTML = `${title ? `<h3 class="oph3">${esc(title)}</h3>` : ''}${inner}`;
  return el;
}

/**
 * The plan, when every pick is made: the Plan page whole (Kamal, round 2: "the old Your plan page is
 * great"), its parts in sections the AI can arrange: the head (title, trip bar, the trip at a glance,
 * share and print, the why and price-change lines) under the progress bar, then day by day, the city
 * guide, flights, stays, the price breakdown, before you go; the total bar and Book pinned at the end.
 * Nothing is trimmed; every part keeps the Plan page's own wiring (it is moved, not redrawn).
 */
function opDrawPlan(key) {
  const r = S.result;
  if (!r || !r.plans.some((p) => p.key === key)) { opDrawResults(); return; }
  clearTimers();
  OP.chosen = key;
  opSetState('plan');
  opDrawSummary();
  const scratch = opById('opmain');
  // AI-6 live check: the plan drawn again (its hotels' details landing) wired Book to the old button: the old Book
  // bar comes before the scratch box, so getElementById found it, and the new Book did nothing. The old parts go
  // first (same task: nothing is painted in between), so every id the plan wires is the new one.
  opDropPlanSections();
  const oldHead = opSecEl('plans');
  if (oldHead) oldHead.innerHTML = '';
  OP.harvesting = true;
  // PLAN-1: the parts guard themselves (planPart); anything else that throws still leaves the page its note and the summary.
  let broke = false;
  try { renderPlan(key); } catch (e) { broke = true; reportClientError('plan:page', e); } finally { OP.harvesting = false; }
  const body = scratch.querySelector('.pbody');
  const panel = scratch.querySelector('.panel');
  const ph = scratch.querySelector('.ph');
  // Round 4: the plan's one flourish: the theme's emoji and a short rule in its colour (decorative).
  const plans = opPlansSection(`<h2 class="oph sr" tabindex="-1">Your plan</h2>${OP.theme && OP.theme !== 'classic' ? `<p class="opflourish" aria-hidden="true">${esc(themeOf(OP.theme).emoji)}</p>` : ''}`);
  opShowProgress();
  if (ph) plans.appendChild(ph);
  if (broke || !body) plans.insertAdjacentHTML('beforeend', planErrHtml());
  const box = opById('opSecs');
  OP.present = ['plans'];
  const add = (id, node) => { if (!node) return; const el = opSection(id, ''); el.appendChild(node); box.appendChild(el); OP.present.push(id); opReveal(el); };
  const kids = body ? [...body.children] : [];
  const sectOf = (el) => {
    if (el.matches('.tdsect')) return 'journey';
    if (el.matches('.cgs')) return 'guides';
    if (el.matches('#pFlight') || el.querySelector('.tl, [id^="pLeg-"]')) return 'flight';
    if (el.matches('#pStay') || el.querySelector('.mstay')) return 'stay';
    if (el.matches('details.brk, .brk')) return 'costs';
    if (el.matches('#byg, .byg')) return 'before-you-go';
    return null;
  };
  // Approved item 6: on 2 cities each city's stay is a part of its own (stay-lisbon, stay-porto), so the AI and the
  // chat can place it ("move the Porto hotel above the flights"); the same markup, moved, not redrawn.
  const cityKeys = r.multi ? (S.brief.cities || []).map((x) => x.value) : [];
  const splitStays = (el) => {
    const blocks = [...el.querySelectorAll('.mstay')];
    if (!r.multi || blocks.length < 2 || blocks.length !== cityKeys.length) return false;
    blocks.forEach((b, i) => {
      const part = document.createElement('div');
      part.className = 'sect';
      part.innerHTML = `<div class="sect-h"><h4>${esc(`Stay in ${cityName(cityKeys[i]) || cityKeys[i]}`)}</h4></div>`;
      const h = b.querySelector('.mcity');
      if (h) h.remove(); // the part's own heading names the city now
      part.appendChild(b);
      add(`stay-${cityKeys[i]}`, part);
    });
    return true;
  };
  let seen = false;
  for (const el of kids) {
    const id = sectOf(el);
    if (id === 'stay' && splitStays(el)) { seen = true; continue; }
    if (id && !opSecEl(id)) { add(id, el); seen = true; } else if (id) opSecEl(id).appendChild(el);
    else if (!seen) plans.appendChild(el); // the head: title, trip bar, at a glance, why, notes, price lines
    else box.lastElementChild.appendChild(el);
  }
  // The total bar and Book: the Plan page's own (wired by renderPlan), pinned at the bottom.
  const bookSlot = opById('opBook');
  if (panel) {
    for (const ch of [...panel.children]) if (!(ch.id === 'book' || ch.classList.contains('pbar'))) ch.remove();
    panel.classList.add('opbookp');
    bookSlot.innerHTML = '';
    bookSlot.appendChild(panel);
    bookSlot.hidden = false;
    document.body.classList.add('opbooked');
  }
  scratch.innerHTML = '';
  planTry('arrangement', () => { opLoadArrangement(); opApplyArrangement(); });
  planTry('status', () => opStatus(opStatusLine()));
  const t = plans.querySelector('h3, h2');
  if (t && !opChatFocused()) t.focus({ preventScroll: true });
  // Backlog 3: the plan is a new page: its parts rise in together and the window goes calmly to its top.
  calmScrollTo(0);
}

const opChatFocused = () => Boolean(document.activeElement && document.activeElement.closest && document.activeElement.closest('#askPanel, .opcompose'));

// ---- On-demand sections (built from what the search found; no call) -----------------------------

function opChosenPlan() {
  const r = S.result;
  if (!r || !r.plans.length) return null;
  return OP.chosen ? currentPlan(OP.chosen) : r.plans[0];
}

const opStaysOf = (c) => (Array.isArray(c && c.stays) ? c.stays : Object.values((c && c.stays) || {}).flat());

/** The on-demand sections this page can build now (§6). */
function opAvailable() {
  const r = S.result;
  if (!r) return [];
  const out = [];
  if (r.multi) {
    (r.legs || []).forEach((l, i) => { if ((l.flights || []).length) out.push(`flights-all-${i + 1}`); });
    (r.cities || []).forEach((c, i) => { const k = ((S.brief.cities || [])[i] || {}).value; if (k && opStaysOf(c).length) out.push(`hotels-all-${k}`); });
  } else {
    if ((r.flights || []).length) out.push('flights-all');
    if ((r.stays || []).length || Object.keys(r.stays_by_window || {}).length) out.push('hotels-all');
    if (S.nearby && nearbyLines(S.nearby, S.brief).length) out.push('nearby-dates');
  }
  out.push('checks');
  // The city guide is part of the plan itself now (round 2: the whole Plan page).
  return out;
}

const opOk = (o) => Number.isFinite(o.total) && !(o.failures || []).length;

function opFlightRows(list) {
  const c = ctx();
  return `<ul class="oplist">${list.map((f) => { const card = flightCard(f, c); return `<li class="oprow"><span class="strong">${esc(card.airline)}</span>${alsoSoldHtml(card)} <span class="ash">· ${esc(card.stops)}</span><span class="opdirs">${card.dirs.map((d) => `<span class="num">${esc(d.label ? `${d.label} ` : '')}${esc(d.times)}${d.arrPlus ? ` +${d.arrPlus}` : ''} · ${esc(d.journey)}</span>`).join('')}</span><span class="opprice num">${esc(card.price)}</span></li>`; }).join('')}</ul>`;
}

function opHotelRows(list) {
  const anchor = S.brief.anchor && S.brief.anchor.value;
  return `<ul class="oplist">${list.map((s) => { const card = hotelCard(s, anchor, '', areaNotes()); return `<li class="oprow"><span class="strong">${esc(card.name)}</span> <span class="ash">· ${esc(card.stars)} · ${esc(card.rating)}${card.walk ? ` · ${esc(card.walk)}` : ''}</span><span class="opprice num">${esc(fmtMoney(s.total))}</span></li>`; }).join('')}</ul>`;
}

function opFilterWords(v) {
  if (!v) return '';
  return [
    ...(v.flight_filters || []).map((k) => ({ nonstop: 'Nonstop only', max1: 'At most 1 stop', morning: 'Morning departures', noredeye: 'No red-eyes' }[k])),
    ...(v.hotel_filters || []).map((k) => ({ five: '5★ only', four: '4★ or more', freecancel: 'Free cancellation', walk: 'Within your walk' }[k])),
    ...(v.hotel_sort && v.hotel_sort !== 'rec' ? [`By ${{ price: 'price', rating: 'rating', walk: 'walk' }[v.hotel_sort]}`] : []),
    ...(v.max_total_usd > 0 ? [`Up to ${fmtMoney(v.max_total_usd)} in all`] : []),
  ].filter(Boolean).join(', ');
}

const OP_LIST_MAX = 12;
const opMore = (n) => (n > OP_LIST_MAX ? `<p class="small ash">${n - OP_LIST_MAX} more · ask for them by what matters to you</p>` : '');

/** One on-demand section's body, from the pool (code-built, read-only; choosing is said in the chat). */
function opBuild(id) {
  const r = S.result;
  const base = sectionBase(id);
  const rest = String(id).slice(base.length + 1);
  const v = OP.filters || { flight_filters: [], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 };
  if (base === 'flights-all') {
    const all = r.multi ? ((r.legs[Number(rest) - 1] || {}).flights || []) : (r.flights || []);
    const list = sortFlights(filterFlights(all.filter(opOk), r.multi ? [] : v.flight_filters), 'price');
    return { title: sectionName(id), html: list.length ? `${opFlightRows(list.slice(0, OP_LIST_MAX))}${opMore(list.length)}` : '<p class="small ash">No flight we found matches.</p>', filtered: !r.multi && (v.flight_filters || []).length > 0 };
  }
  if (base === 'hotels-all') {
    let all;
    if (r.multi) {
      const i = (S.brief.cities || []).findIndex((x) => x.value === rest);
      all = opStaysOf(r.cities[i]);
    } else {
      const p = opChosenPlan();
      const k = p && p.flight && p.flight.stay_window && p.flight.stay_window.key;
      all = (k && r.stays_by_window && r.stays_by_window[k]) || r.stays || [];
    }
    let walkMax = 15;
    try { walkMax = walkLimit(S.brief, S.config, r.suspended_toggles || []) || 15; } catch { /* the usual */ }
    const hf = r.multi ? [] : v.hotel_filters || [];
    const sort = !r.multi && v.hotel_sort && v.hotel_sort !== 'rec' ? v.hotel_sort : 'price';
    const list = sortHotels(filterHotels(onePerHotel(all.filter(opOk)), hf, walkMax), sort);
    return { title: sectionName(id, opCityNames()), html: list.length ? `${opHotelRows(list.slice(0, OP_LIST_MAX))}${opMore(list.length)}` : '<p class="small ash">No hotel we found matches.</p>', filtered: !r.multi && (hf.length > 0 || (v.hotel_sort && v.hotel_sort !== 'rec')) };
  }
  if (base === 'checks') {
    const h = howWePicked(r, S.brief);
    return { title: 'What we checked', html: `<p class="small ash">${h.summary.map(esc).join('<br>')}</p><table class="tbl stack"><caption class="sr">Offers dropped per check</caption><thead><tr><th scope="col">Check</th><th scope="col" class="r">Dropped</th></tr></thead><tbody>${h.rows.map((x) => `<tr><td class="head">${esc(x.check)}</td><td class="r num" data-l="Dropped">${x.dropped}</td></tr>`).join('')}</tbody></table><p class="small ash">${esc(h.rules)}</p>` };
  }
  if (base === 'nearby-dates') {
    const lines = nearbyLines(S.nearby, S.brief);
    return { title: 'Nearby dates', html: `<ul class="oplist">${lines.map((l) => `<li class="oprow"><span>${esc(l.text)}</span><small class="ash">${esc(l.sub)}</small></li>`).join('')}</ul><p class="small ash">Say which dates to try: we'll add them beside this trip and ask before searching.</p>` };
  }
  if (base === 'guide') {
    const city = rest;
    if (!GUIDES.get(guideKey(city))) loadGuide(city).then(() => { const el = opSecEl(id); const body = el && el.querySelector('.opbody'); if (body) body.innerHTML = guideStateHtml(city); });
    return { title: sectionName(id, opCityNames()), html: guideStateHtml(city) };
  }
  if (base === 'compare') {
    const refs = (OP.arr && OP.arr.compare) || [];
    const kind = (refs[0] || '').split(':')[0];
    const ids = refs.map((x) => x.split(':').slice(1).join(':'));
    const c = ctx();
    let models = [];
    try {
      if (kind === 'flight') {
        const pool = [...(r.flights || []), ...(r.upgrade_flights || []), ...(r.legs || []).flatMap((l) => l.flights || [])];
        const fs = ids.map((x) => pool.find((f) => String(f.id) === x)).filter(Boolean);
        models = fs.slice(1).map((f) => compareFlights(fs[0], f, c));
      } else {
        const pool = [...(r.stays || []), ...Object.values(r.stays_by_window || {}).flat(), ...(r.cities || []).flatMap(opStaysOf)];
        const hs = ids.map((x) => pool.find((s) => String(s.id) === x)).filter(Boolean);
        models = hs.slice(1).map((s) => compareHotels(hs[0], s, { anchor: S.brief.anchor && S.brief.anchor.value, notes: areaNotes(), priced: [{ total: hs[0].total }, { total: s.total }] }));
      }
    } catch { models = []; }
    const table = (m) => `<p class="mcmpd num">${esc(m.diff)}.</p><table class="mcmpt"><caption class="sr">Side by side</caption><thead><tr><th scope="col"><span class="sr">Fact</span></th>${m.cols.map((col) => `<th scope="col">${esc(col.name)}</th>`).join('')}</tr></thead><tbody>${m.rows.map((row) => `<tr${row.marked ? ' class="dif"' : ''}><th scope="row">${row.marked ? '<span class="dotnote" aria-hidden="true"></span>' : ''}${esc(row.label)}</th>${row.values.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return { title: kind === 'flight' ? 'Flights side by side' : 'Hotels side by side', html: models.length ? models.map(table).join('') : '<p class="small ash">These can\'t be compared here.</p>' };
  }
  return { title: sectionName(id), html: '' };
}

// ---- The arrangement: `show` applied on the page (§6, §7) ----------------------------------------

function opPageCtx() {
  const r = S.result;
  const pool = new Set();
  if (r) {
    for (const f of [...(r.flights || []), ...(r.upgrade_flights || []), ...(r.legs || []).flatMap((l) => l.flights || [])]) pool.add(`flight:${f.id}`);
    for (const s of [...(r.stays || []), ...Object.values(r.stays_by_window || {}).flat(), ...(r.cities || []).flatMap(opStaysOf)]) pool.add(`hotel:${s.id}`);
    for (const p of r.plans) { pool.add(`plan:${p.key}`); for (const f of p.flights || [p.flight]) if (f) pool.add(`flight:${f.id}`); for (const s of p.stays || [p.stay]) if (s) pool.add(`hotel:${s.id}`); }
  }
  return { present: OP.present, available: opAvailable(), refOk: (ref) => pool.has(ref), cities: opCityNames(), canBook: Boolean(OP.chosen && opById('bookBtn')) };
}

/** The tab's arrangement for this trip and state, if it still fits the page; else the default (a share link opens the default). */
function opLoadArrangement() {
  const key = `${S.runId || 'home'}|${OP.chosen || ''}`;
  const fresh = opDefaultArr(); // approved item 6: the AI's order and folds for this trip, over the usual order
  if (OP.arr && OP.arrKey === key) {
    const keep = OP.arr.order.filter((id) => !fresh.order.includes(id) && OP.arr.open.includes(id));
    OP.arr.order = [...OP.arr.order.filter((id) => fresh.order.includes(id) || keep.includes(id)), ...fresh.order.filter((id) => !OP.arr.order.includes(id))];
    return;
  }
  OP.arrKey = key;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(OP_ARR_KEY(key)) || 'null'); } catch { saved = null; }
  if (saved && Array.isArray(saved.order) && OP.present.every((id) => saved.order.includes(id))) {
    const avail = opAvailable();
    const open = (saved.open || []).filter((id) => avail.includes(id) || id === 'compare');
    const fits = (id) => OP.present.includes(id) || open.includes(id);
    // SMALL-1: a kept order the traveler never moved is the AI's (or the default): its flights go back to the top.
    const kept = saved.order.filter(fits);
    OP.arr = { order: OP.chosen && !(saved.moved || []).length ? flightsFirst(kept) : kept, hidden: (saved.hidden || []).filter(fits), open, collapsed: (saved.collapsed || []).filter(fits), compare: saved.compare || [], moved: saved.moved || [] };
  } else OP.arr = fresh;
}

function opSaveArrangement() {
  try { sessionStorage.setItem(OP_ARR_KEY(OP.arrKey), JSON.stringify(OP.arr)); } catch { /* the arrangement is a nicety */ }
}

/**
 * Draw OP.arr: build the open on-demand sections, drop the closed ones, put the sections in order
 * (FLIP glide, §7), hide and fold, add the "· from the chat" lines, and name the hidden ones in the
 * status. Then at most one scroll: to the section the reply is about (AC-N13); otherwise, content
 * inserted above the reader keeps their line where it was.
 */
function opApplyArrangement(o = {}) {
  const box = opById('opSecs');
  if (!box || !OP.arr) return;
  const reduce = reducedMotion();
  const kids = () => [...box.children];
  const anchorEl = kids().find((el) => !el.hidden && el.getBoundingClientRect().bottom > 0);
  const anchorTop = anchorEl ? anchorEl.getBoundingClientRect().top : 0;
  const first = new Map(kids().map((el) => [el, el.getBoundingClientRect().top]));
  for (const el of kids()) if (isOnDemand(el.dataset.sec) && !OP.arr.open.includes(el.dataset.sec)) el.remove();
  for (const id of OP.arr.open) {
    let el = opSecEl(id);
    const built = opBuild(id);
    if (!el) { el = opSection(id, ''); el.classList.add('opdemand'); box.appendChild(el); opReveal(el); }
    el.innerHTML = `<h3 class="oph3">${esc(built.title)}</h3><div class="opbody">${built.html}</div>`;
    el.dataset.filtered = built.filtered ? '1' : '';
  }
  for (const id of OP.arr.order) { const el = opSecEl(id); if (el) box.appendChild(el); }
  const def = opDefaultArr().order;
  for (const el of kids()) {
    const id = el.dataset.sec;
    el.hidden = OP.arr.hidden.includes(id);
    const folded = OP.arr.collapsed.includes(id);
    el.classList.toggle('opcollapsed', folded);
    // Approved item 6: a folded part is one quiet row that says what it is and opens it (never hidden).
    let bar = [...el.children].find((x) => x.classList && x.classList.contains('opsecfold'));
    if (folded && !bar) {
      bar = document.createElement('button');
      bar.setAttribute('type', 'button');
      bar.className = 'opsecfold';
      bar.dataset.secfold = id;
      bar.innerHTML = `<span class="opsecfn">${esc(sectionName(id, opCityNames()))}</span><span class="opsecfs ul">Show</span>`;
      bar.addEventListener('click', () => opUnfoldPart(id));
      el.prepend(bar);
    }
    if (bar) { bar.hidden = !folded; bar.setAttribute('aria-expanded', folded ? 'false' : 'true'); }
    const words = [];
    if (el.dataset.filtered === '1') words.push(opFilterWords(OP.filters));
    if (OP.arr.moved.includes(id) && def.includes(id) && OP.arr.order.indexOf(id) !== def.indexOf(id)) words.push(OP.arr.order.indexOf(id) > def.indexOf(id) ? 'Moved down' : 'Moved up');
    let from = el.querySelector('.opfrom');
    // Arranged audit: a part with no heading of its own (the price breakdown is one "Price breakdown" line) says it
    // moved on that line, after its name; on top of it, the mark stood alone 40 px above what it named.
    const head = el.querySelector('h2, h3, h4');
    const det = head || folded ? null : [...el.children].find((c) => c.localName === 'details');
    const sum = det ? det.querySelector('summary') : null;
    if (!from && words.length) { from = document.createElement(sum ? 'span' : 'p'); from.className = 'opfrom'; if (head) head.parentNode.insertBefore(from, head.nextElementSibling); else if (sum) sum.appendChild(from); else el.prepend(from); }
    if (from) { from.hidden = !words.length; from.textContent = words.length ? OP_COPY.arranged(words.join(' · ')) : ''; }
  }
  // FLIP: the sections that moved glide to their new place (backlog 3: 220 ms, ease-out); others hold still.
  // None with reduced motion, and none on a page drawn whole (o.still: nothing was where it is now).
  if (!reduce && !o.still) calmGlide(kids(), first);
  opStatus(opStatusLine());
  const target = o.focus || o.scroll;
  if (target) { opScrollTo(target, Boolean(o.focus)); return; }
  // Nothing to show: keep the reader's line (scroll anchoring's fallback, AC-N13).
  if (anchorEl && anchorEl.isConnected && !anchorEl.hidden) {
    const d = anchorEl.getBoundingClientRect().top - anchorTop;
    if (Math.abs(d) >= 1) window.scrollBy(0, d);
  }
}

/**
 * Where a part is laid out on screen, without the glide it may be in (a FLIP glide starts at its old place). Arranged
 * audit: a part the chat moved up was measured mid-glide, at the bottom of the plan, and the page went there.
 */
function opLayoutRect(el) {
  const rc = el.getBoundingClientRect();
  let dy = 0;
  try { const m = /matrix\(([^)]+)\)/.exec(String(getComputedStyle(el).transform || '')); if (m) dy = Number(m[1].split(',')[5]) || 0; } catch { dy = 0; }
  return dy ? { top: rc.top - dy, bottom: rc.bottom - dy, height: rc.height } : rc;
}

/** The one scroll of a reply: the section 96 px under the top, highlighted when focused (§6, §7). */
function opScrollTo(target, highlight) {
  let el;
  const t = String(target);
  if (target && target.nodeType === 1) el = target; // a card or row the chat named (go_to flight:<id>)
  else if (t.includes(':')) {
    const kind = t.split(':')[0];
    el = kind === 'plan' ? opSecEl('plans')
      : kind === 'flight' ? opSecEl('flights-all') || opSecEl('flight') || document.querySelector('[data-sec^="flight-"]') || opSecEl('plans')
        : opSecEl('hotels-all') || opSecEl('stay') || document.querySelector('[data-sec^="stay-"]') || opSecEl('plans');
  } else el = opSecEl(t);
  if (!el) return;
  OP.lastShown = el;
  const reduce = reducedMotion();
  const rc = opLayoutRect(el);
  const off = Math.max(opPinned() + MOTION.gap, 64);
  const inView = rc.top >= off - 1 && rc.bottom <= (window.innerHeight || 0) && (rc.top || rc.bottom);
  // Backlog 3: one calm scroll (a short ease-out glide), landing just under the pinned strip; at once with reduced motion.
  if (!(inView && !highlight)) calmScrollTo(Math.max(0, Math.round(rc.top + (window.scrollY || 0) - off)));
  if (!highlight) return;
  for (const x of document.querySelectorAll('.ophl, .ophls')) x.classList.remove('ophl', 'ophls');
  clearTimeout(OP.highlight);
  if (reduce) { el.classList.add('ophls'); return; } // static: kept until the next message
  el.classList.add('ophl');
  OP.highlight = setTimeout(() => el.classList.remove('ophl'), 2100);
}

/** `show` from the chat: the same checks as the server, applied here; returns its undo (the change list's). */
function opShow(steps) {
  if (!OP.arr) return () => {};
  const before = JSON.parse(JSON.stringify(OP.arr));
  const r = showApply(OP.arr, steps, opPageCtx());
  if (!r.ok) return () => {};
  OP.arr = r.arr;
  opApplyArrangement({ focus: r.focus, scroll: r.scroll });
  // "Open the price breakdown": expanding or focusing a section also opens its own fold (the <details> it is).
  const opened = [];
  for (const x of steps || []) {
    if (!x || (x.do !== 'expand' && x.do !== 'focus') || !x.section) continue;
    const el = opSecEl(x.section);
    for (const d of el ? [...el.children].filter((c) => c.localName === 'details' && !c.open) : []) { d.open = true; opened.push(d); }
  }
  const b = opById('bookBtn');
  const bookOpen = () => Boolean(b && b.getAttribute('aria-expanded') === 'true');
  const wasBook = bookOpen();
  if (r.book === 'open' && b && !wasBook) b.click();
  if (r.book === 'close' && wasBook) { const x = document.querySelector('#opBook [data-bookclose]'); if (x) x.click(); }
  opSaveArrangement();
  return () => { OP.arr = before; for (const d of opened) d.open = false; opApplyArrangement(); if (b && b.isConnected && bookOpen() !== wasBook) b.click(); opSaveArrangement(); };
}

// ---- The AI owns the page, phase 1 (approved item 6, docs/design/ai-owned-page.md) ----------------
// Each card grid (a step's flights, each leg's, each city's hotels) draws its arrangement: the traveler's (asked
// in the chat) over the AI's (the layout call) over the default. The model chose it; src/curation/arrange.js
// checks it every time it is drawn (real cards only, each group's basis per card, numbers from the facts, every
// labelled pick reachable, the chosen card and the ones asked for never folded). CALM-3: a grid kept on screen
// keeps the arrangement it was drawn with; a late AI arrangement shows the next time the grid is drawn.

const OP_STEP_KEY = (run) => `itinera.op.steparr.${run || 'home'}`;
const opCities = () => (S.result && S.result.multi ? (S.brief.cities || []).map((c) => c.value) : [S.brief && S.brief.destination && S.brief.destination.value]).filter(Boolean);

/** The grid of a radio name: mixf → flights, mixf1 → flights-2, mixh / mixh1 → hotels-<city>. */
function opScopeOf(name) {
  const m = /^mix([fh])(\d*)$/.exec(String(name || ''));
  if (!m) return '';
  if (m[1] === 'f') return m[2] === '' ? 'flights' : `flights-${Number(m[2]) + 1}`;
  const k = opCities()[Number(m[2] || 0)];
  return k ? `hotels-${k}` : '';
}
/** The radio name of a grid (the reverse). */
function opNameOf(scope) {
  const multi = Boolean(S.result && S.result.multi);
  if (scope === 'flights') return multi ? '' : 'mixf';
  const f = /^flights-(\d)$/.exec(scope);
  if (f) return multi ? `mixf${Number(f[1]) - 1}` : '';
  const i = opCities().indexOf(String(scope).replace(/^hotels-/, ''));
  return i < 0 ? '' : multi ? `mixh${i}` : 'mixh';
}

/** The traveler's arrangements of this trip's grids (asked in the chat; the tab keeps them per trip). */
function opStepChat() {
  const run = S.runId || 'home';
  // Another trip, or this trip opened again (from the store, a reload): its grids draw fresh (the AI's
  // arrangement, or the traveler's from the chat); the same trip kept on screen keeps what it drew.
  if (OP.stepRun !== run || OP.stepResult !== S.result) {
    OP.stepRun = run;
    OP.stepResult = S.result;
    OP.stepUsed = {};
    OP.stepGroups = {};
    OP.stepMissed = {};
    OP.stepNow = new Set();
    OP.stepPrev = new Set();
    OP.gopen = new Set();
    OP.askedRefs = new Set();
    OP.pickedRefs = new Set(OP.keepRefs); // UX-1 (M1): picks a new search kept stay the traveler's own
    OP.keepRefs = new Set();
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(OP_STEP_KEY(run)) || 'null'); } catch { saved = null; }
    OP.stepChatMap = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }
  return OP.stepChatMap;
}
function opSaveStepChat() {
  try { sessionStorage.setItem(OP_STEP_KEY(OP.stepRun), JSON.stringify(OP.stepChatMap || {})); } catch { /* the arrangement is a nicety */ }
}

/** A draw of the step begins: the grids drawn last time are the ones still on screen (CALM-3). */
function opStepsBegin() {
  opStepChat();
  OP.stepPrev = OP.stepNow;
  OP.stepNow = new Set();
}

/** The arrangement a grid draws now: the traveler's > the one it was drawn with while it stays on screen > the AI's > none. */
function opArrFor(scope) {
  const kind = scopeKind(scope);
  const chat = opStepChat()[scope];
  let arr = null;
  if (chat) arr = { ...(normStep(chat, kind) || {}), by: 'chat' };
  else if (OP.stepPrev.has(scope) && Object.prototype.hasOwnProperty.call(OP.stepUsed, scope)) arr = OP.stepUsed[scope];
  else {
    const ai = S.result && S.result.arrange && S.result.arrange.steps ? S.result.arrange.steps[scope] : null;
    const n = ai ? normStep(ai, kind) : null;
    arr = n ? { ...n, by: 'ai' } : null;
  }
  if (arr && !arr.groups) arr = null; // a stored arrangement that no longer reads
  OP.stepUsed[scope] = arr;
  OP.stepNow.add(scope);
  return arr;
}

const opUniq = (list) => list.filter((x, i, a) => x && a.findIndex((y) => y && y.id === x.id) === i);
const opOkOffer = (o) => Number.isFinite(o && o.total) && !((o && o.failures) || []).length;

/** One flight grid as drawn (null: the default, drawn exactly as before). all: the grid's flights; picks: code's cards. */
function opDrawFlights(name, all, picks, fp, sel, c) {
  const scope = opScopeOf(name);
  if (!scope) return null;
  const arr = opArrFor(scope);
  OP.stepGroups[scope] = [];
  OP.stepMissed[scope] = [];
  if (!arr) return null;
  const labels = new Map(picks.map((p) => [p.offer.id, p.labels || []]));
  const pool = opUniq([...picks.map((p) => p.offer), ...all.filter(opOkOffer)]);
  const sc = typeof fp.score === 'function' ? fp.score : (f) => f.total;
  const sorted = [...pool].sort((a, b) => (labels.has(b.id) ? 1 : 0) - (labels.has(a.id) ? 1 : 0) || sc(a) - sc(b) || a.total - b.total);
  const cards = sorted.map((f) => ({ id: f.id, offer: f, labels: labels.get(f.id) || [], ...arrFlightFacts(f, flightCard(f, c).airline) }));
  // G6 (review 5): the flight in the plan never folds (its group stays open), picked by the traveler or not.
  const d = drawStep(arr, { kind: 'flight', scope, cards, picks: picks.map((p) => p.offer.id), sel: sel ? sel.id : null, asked: [...OP.askedRefs], test: (b) => flightTest(b), words: S.brief.text || '' });
  OP.stepMissed[scope] = d.missed || [];
  if (isDefaultDraw(d)) return null;
  OP.stepGroups[scope] = d.groups.map((g) => ({ title: g.title, cards: g.count, ...(g.fold && !OP.gopen.has(`${scope}|${g.key}`) ? { folded: true } : {}) }));
  return d;
}

/**
 * HOTEL-1 (Kamal: "Recommended · 8" showed 2 cards): every hotel the tab counts is a card on screen or in a fold row
 * that says how many it holds. While the AI's open groups fill less than one row (3 cards), its folded groups open, so
 * a tab never looks like it holds 2 when it holds 8 (a fold the traveler asked for stays). Counts are the cards drawn.
 */
export function hotelGroupsReachable(d) {
  if (!d || !Array.isArray(d.groups)) return d;
  if (d.source === 'chat') return d; // the traveler's own arrangement ("the rest folded") is theirs
  const open = d.groups.filter((g) => !g.fold).reduce((t, g) => t + g.cards.length, 0);
  // COUNT-1 (Kamal: "Recommended shows 6 hotels, but shows 4"): a tab that holds no more than one page of cards (6, as
  // every other tab shows first) shows them all; a fold is kept only past that, and its row says "Show N more".
  const total = d.groups.reduce((t, g) => t + g.cards.length, 0);
  const groups = d.groups.map((g) => ({ ...g, count: g.cards.length, ...((open < 3 || total <= CATEGORY_STEP) && g.fold ? { fold: false } : {}) }));
  return { ...d, groups };
}

/** One city's Recommended hotels as drawn (null: the default). all: the window's hotels (one per hotel); so: the categories' opts. */
function opDrawHotels(name, all, recPicks, hp, sel, so, st) {
  const scope = opScopeOf(name);
  if (!scope) return null;
  const arr = opArrFor(scope);
  OP.stepGroups[scope] = [];
  if (!arr) return null;
  const labels = new Map(recPicks.map((p) => [p.offer.id, p.labels || []]));
  const pool = opUniq([...recPicks.map((p) => p.offer), ...all.filter(opOkOffer)]);
  const sc = typeof hp.score === 'function' ? hp.score : (s) => s.total;
  const sorted = [...pool].sort((a, b) => (labels.has(b.id) ? 1 : 0) - (labels.has(a.id) ? 1 : 0) || sc(a) - sc(b) || a.total - b.total);
  const cards = sorted.map((s) => ({ id: s.id, offer: s, labels: labels.get(s.id) || [], ...arrHotelFacts(s) }));
  // A ref to the same hotel at another rate or for other dates is this grid's card.
  const resolve = (id) => { const s = stayById(st, id); const hit = s && pool.find((x) => sameHotel(x, s)); return hit ? hit.id : null; };
  // The traveler's own pick never folds (a pre-selected card may: the fold names its label).
  const mine = sel && [...OP.pickedRefs].some((id) => { const s = stayById(st, id); return s && sameHotel(s, sel); });
  const selId = mine ? ((pool.find((x) => sameHotel(x, sel)) || {}).id || null) : null;
  const d0 = drawStep(arr, { kind: 'hotel', scope, cards, picks: recPicks.map((p) => p.offer.id), sel: selId, asked: [...OP.askedRefs], test: hotelTester(all, so), resolve, words: S.brief.text || '' });
  if (isDefaultDraw(d0)) return null;
  const d = hotelGroupsReachable(d0);
  OP.stepGroups[scope] = d.groups.map((g) => ({ title: g.title, cards: g.count, ...(g.fold && !OP.gopen.has(`${scope}|${g.key}`) ? { folded: true } : {}) }));
  return d;
}

/**
 * The groups of a grid as HTML: each group a titled radio group of cards (all the standard card, #99), a folded one a
 * single quiet row that says how many and which labels it holds ("More flights · 2 · Cheapest, Fastest · Show").
 * Every group carries a stable ref (group:<scope>:<key>) the chat can name. cardHtml(card, group) draws one card.
 */
function opGroupsHtml(scope, d, kind, hid, cardHtml) {
  const cls = kind === 'flight' ? 'mflights' : 'mhotels';
  return `<div class="mgroups">${d.groups.map((g, i) => {
    const gid = `${hid}_g${i}`;
    const key = `${scope}|${g.key}`;
    const open = !g.fold || OP.gopen.has(key);
    const lab = g.title ? gid : hid;
    const grid = `<div class="mgrid ${cls}" id="${gid}_p" role="radiogroup" aria-labelledby="${lab}"${open ? '' : ' hidden'}>${g.cards.map((x) => cardHtml(x, g)).join('')}</div>`;
    const what = `${g.count}${g.labels.length ? ` · ${g.labels.join(', ')}` : ''}`;
    const head = g.fold
      ? `<button type="button" class="mgfold" id="${gid}" data-gfold="${esc(key)}" aria-expanded="${open}" aria-controls="${gid}_p"><span class="mgft">${esc(g.title || (kind === 'flight' ? 'More flights' : 'More hotels'))}</span><span class="mgfn">${esc(what)}</span><span class="mgfs ul">${open ? 'Fold' : kind === 'hotel' ? `Show ${g.count} more` : 'Show'}</span></button>`
      : g.title ? `<h4 class="mgh" id="${gid}">${esc(g.title)}</h4>` : '';
    return `<div class="mgroup${open ? '' : ' mgfolded'}" data-group="${esc(key)}" data-ref="group:${esc(scope)}:${esc(g.key)}">${head}${grid}</div>`;
  }).join('')}</div>`;
}

/**
 * The chat's `arrange`: a grid arranged as the traveler asked (it wins over the AI's), back to the AI's with reset,
 * or the plan's parts moved or folded. View only: no data, price or pick changes. Drawn at once, the cards gliding
 * to their new places (220 ms; none with reduced motion). Returns its undo.
 */
/** HOTEL-2: the chat set the facts every hotel card shows ("show breakfast and distance to the beach on cards"); → undo. */
function opCardFacts(a) {
  const keys = cleanFactKeys(a.card_facts && a.card_facts.keys);
  const city = String(a.scope || '').replace(/^hotels-/, '');
  if (!S.result || !keys.length || !/^[a-z0-9_]{2,40}$/.test(city)) return () => {};
  const place = cleanFactPlace(a.card_facts.place);
  const undo = cfApply(keys, place ? { ...place, city } : undefined, city);
  if (opStepNow() !== `hotel:${city}` && !OP.chosen) opGoToStep(`hotel:${city}`); else if (document.getElementById('mixWrap')) redrawMix();
  return undo;
}

function opArrange(a) {
  if (a && a.card_facts) return opCardFacts(a);
  if (!S.result || !a || !isScope(a.scope)) return () => {};
  if (a.scope === 'plan') return opArrangePlan(a.plan || {});
  const scope = a.scope;
  const kind = scopeKind(scope);
  if (!opNameOf(scope)) return () => {};
  const chat = opStepChat();
  const before = { chat: chat[scope], used: OP.stepUsed[scope], had: Object.prototype.hasOwnProperty.call(OP.stepUsed, scope), gopen: [...OP.gopen] };
  const next = a.reset ? null : normStep(a.arrange, kind);
  if (!a.reset && !next) return () => {};
  if (next) chat[scope] = next; else delete chat[scope];
  if (a.reset) delete OP.stepUsed[scope]; // back to the AI's arrangement (or the default)
  for (const k of [...OP.gopen]) if (k.startsWith(`${scope}|`)) OP.gopen.delete(k);
  opSaveStepChat();
  opShowGrid(scope);
  return () => {
    const ch = opStepChat();
    if (before.chat) ch[scope] = before.chat; else delete ch[scope];
    if (before.had) OP.stepUsed[scope] = before.used; else delete OP.stepUsed[scope];
    OP.gopen = new Set(before.gopen);
    opSaveStepChat();
    opShowGrid(scope);
  };
}

/** Draw a grid again after the chat arranged it: on screen, the cards glide; on another step, the page goes there. */
function opShowGrid(scope) {
  const kind = scopeKind(scope);
  const step = kind === 'flight' ? 'flights' : `hotel:${scope.replace(/^hotels-/, '')}`;
  const st = mixState();
  const name = opNameOf(scope);
  if (kind === 'hotel' && name) catState(st, name).key = 'rec'; // the arranged view is the city's Recommended
  if (OP.chosen || opStepNow() !== step) { opGoToStep(step); return; }
  const box = opById('mixWrap');
  if (!box) return;
  const first = calmRects(box, '.mcard');
  redrawMix();
  calmGlideKeys(box, '.mcard', first);
  const g = [...box.querySelectorAll('[data-group]')].find((x) => x.dataset.group.startsWith(`${scope}|`));
  opScrollToPart(g || box.querySelector('.mstep .mixh'));
}

/** The plan's parts as the chat asked: one moved just before another, some folded or opened. Returns its undo. */
function opArrangePlan(p) {
  if (!OP.chosen || !OP.arr) return () => {};
  const before = JSON.parse(JSON.stringify(OP.arr));
  let order = [...OP.arr.order];
  const moved = [];
  if (p.move) {
    const next = planMove(order, String(p.move), String(p.before || ''));
    if (next) { moved.push(...movedParts(order, next)); order = next; }
  }
  const unfold = (p.unfold || []).map(String);
  let collapsed = OP.arr.collapsed.filter((x) => !unfold.includes(x));
  for (const id of (p.fold || []).map(String)) if (order.includes(id) && id !== 'plans' && !collapsed.includes(id)) collapsed.push(id);
  if (order.join() === OP.arr.order.join() && collapsed.join() === OP.arr.collapsed.join()) return () => {};
  OP.arr = { ...OP.arr, order, collapsed, hidden: OP.arr.hidden.filter((x) => !unfold.includes(x)), moved: [...new Set([...OP.arr.moved, ...moved])] };
  opApplyArrangement({ scroll: moved[0] || unfold[0] || null });
  opSaveArrangement();
  return () => { OP.arr = before; opApplyArrangement(); opSaveArrangement(); };
}

/** The grids for the chat: each one's id, whether it is on screen, who arranged it and its groups (titles, counts, folds). */
function opGridsDigest() {
  if (!S.result || !(S.result.plans || []).length) return [];
  opStepChat();
  const scopes = [...(S.result.multi ? (S.result.legs || []).map((_, i) => `flights-${i + 1}`) : ['flights']), ...opCities().map((k) => `hotels-${k}`)];
  return scopes.map((id) => {
    const used = OP.stepUsed[id];
    const by = OP.stepChatMap[id] ? 'chat' : used ? used.by || 'ai' : 'default';
    return { id, ...(!OP.chosen && OP.stepNow.has(id) ? { shown: true } : {}), arranged: by, groups: (OP.stepGroups[id] || []).slice(0, 6) };
  });
}

/** A folded part of the plan opened by its row (the traveler's own ask: kept in the tab with the arrangement). */
function opUnfoldPart(id) {
  if (!OP.arr || !OP.arr.collapsed.includes(id)) return;
  OP.arr.collapsed = OP.arr.collapsed.filter((x) => x !== id);
  opApplyArrangement();
  opSaveArrangement();
  const el = opSecEl(id);
  if (el) calmFade(el);
}

/** The plan's default: the AI's order and folds for this trip (#57), over the page's usual order; else the usual. */
function opDefaultArr() {
  const d = defaultArrangement(OP.present); // SMALL-1: the flights right under the head (OP_BUILT_IN)
  const plan = OP.chosen && S.result && S.result.arrange ? normPlan(S.result.arrange.plan) : null;
  if (!plan) return d;
  const p = planOrder(plan, d.order);
  return { ...d, order: p.order, collapsed: p.collapsed };
}

/** "Share this": the link copied (desktop) or shown to copy, and the phone's share sheet. Returns the chat's line. */
function opShare() {
  if (!S.runId) return '';
  const url = shareUrl(location.href, OP.chosen ? planHash(S.runId, OP.chosen) : plansHash(S.runId), DATA.publicUrl);
  const phone = (window.innerWidth || 0) < 1100;
  if (phone && navigator.share) { try { Promise.resolve(navigator.share({ url })).catch(() => {}); } catch { /* the link below still works */ } return OP_COPY.shareText(url); }
  try { if (navigator.clipboard && navigator.clipboard.writeText) { Promise.resolve(navigator.clipboard.writeText(url)).catch(() => {}); return phone ? OP_COPY.shareText(url) : OP_COPY.shareCopied; } } catch { /* the link below */ }
  return OP_COPY.shareText(url);
}

// ---- Routes (§10) --------------------------------------------------------------------------------

function opRoute() {
  return opReform(opRouteNow);
}
function opRouteNow() {
  const h0 = location.hash || '#/';
  const red = opRedirect(h0, S.runId);
  if (red !== null && red !== h0) opReplace(red);
  const h = location.hash || '#/';
  const r = parseRoute(h);
  OP.routed = { hash: h, at: Date.now() };
  S.prevRouteName = S.routeName;
  S.routeName = `one:${r.name}`;
  S.bookOpen = false;
  // PROFILE-2: the header's Preferences link says when it is the page on screen.
  for (const a of document.querySelectorAll('.opprefs')) { if (r.name === 'profile') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (r.name === 'trips' || r.name === 'how' || r.name === 'about' || r.name === 'profile') {
    opTeardown();
    if (r.name === 'trips') renderTrips(); else if (r.name === 'how') renderHow(); else if (r.name === 'profile') renderProfile(); else renderAbout();
    document.body.dataset.opState = 'page';
    if (opById('opThemeSw')) opById('opThemeSw').hidden = true;
    calmStop();
    window.scrollTo(0, 0);
    opTrail(); askRouteOne();
    return;
  }
  opShell();
  if (r.name === 'trip_missing') { const m = tripUnavailable('missing'); opSetState('asking'); opStatus(`<p class="opline">${esc(m.title)} ${esc(m.message)}</p>`); opTrail(); askRouteOne(); return; }
  if (r.runId) {
    // Compare plans (#97): Back and Forward between versions come from memory (0 calls); the board is #/trip/<run>/compare.
    if (!(S.runId === r.runId && S.result) && VS.list.some((v) => v.run === r.runId)) vsShowRun(r.runId);
    if (S.runId === r.runId && S.result) {
      if (r.compare) vsSync(); // a reload on the board: the versions read with the trip (vsPreload)
      if (r.compare && VS.list.length >= 2) { VS.board = true; opSetState(OP.chosen ? 'plan' : 'results'); opDrawSummary(); opShowProgress(); opTrail(); askRouteOne(); return; }
      if (r.compare) { opReplace(plansHash(r.runId)); return opRouteNow(); }
      if (VS.board) { VS.board = false; VS.boardPushed = false; }
    }
    // The trip a fresh start left, still in this tab (Back, or a link to it): as it was, no store read.
    if (!(S.runId === r.runId && S.result) && OP.prev && OP.prev.runId === r.runId && OP.prev.s) { opRestoreState(); askThreadFor(r.runId, false); }
    if (!(S.runId === r.runId && S.result)) { opOpenTrip(r.runId, h); return; }
    if (r.name === 'plan') opDrawPlan(r.key); else opDrawResults();
    opTrail(); askRouteOne();
    return;
  }
  if (S.result && !S.runId) { if (OP.chosen) opDrawPlan(OP.chosen); else opDrawResults(); opTrail(); askRouteOne(); return; }
  // The mark (or Back) to the first page while a trip is on it: a fresh start; the trip is kept to come back to.
  if (S.result && S.runId && (h === '#/' || h === '')) { opStartOver({ quiet: true }); return; }
  opDraw();
  opTrail(); askRouteOne();
}

/** A saved trip or share link: results or the chosen plan from the store, no search, the default arrangement (AC-N16). */
/**
 * UX-4 (Kamal, live: "reopening a saved trip from Your trips changed my hotel selections"): the picks go with the run to
 * the store (owner-only, lib/picks.ts), so Your trips, a link, a reload or another device opens with exactly them.
 */
const PICKS = { last: new Map(), ready: new Set() };
function picksSave(run, pick) {
  if (!BACKEND || typeof BACKEND.savePicks !== 'function' || S.sample) return;
  const body = { f: pick.f, s: pick.s, cabin: pick.cabin || null, ...(pick.n ? { n: pick.n } : {}) };
  const key = JSON.stringify(body);
  if (PICKS.last.get(run) === key) return;
  PICKS.last.set(run, key);
  Promise.resolve().then(() => BACKEND.savePicks(run, body)).catch(() => null); // one write per change of picks (deduped above)
}
/** UX-4: the picks on screen, kept with the run (a link's note pending or a sample trip: not kept). */
function opPicksKeep() {
  // A trip from the store whose kept picks weren't read (offline, slow): only the traveler's own taps are kept, so ours
  // never overwrite theirs.
  if (S.reopened && S.runId && !PICKS.ready.has(S.runId) && !OP.pickedRefs.size) return;
  try { if (S.runId && S.result && S.mix && S.mix.for === S.result && !S.mix.note) picksSave(S.runId, { ...pickOf(S.mix), cabin: S.mix.cabin || null }); } catch { /* a convenience */ }
}
/** A trip opening from the store: its kept picks (at most 1.5 s), put where restorePlace finds them (a link's pick wins). */
async function picksPreload(run, hash) {
  if (!run || !BACKEND || typeof BACKEND.loadPicks !== 'function' || parseRoute(hash || '').pick) return;
  let t = 0;
  let r = null;
  try { r = await Promise.race([Promise.resolve().then(() => BACKEND.loadPicks(run)), new Promise((res) => { t = setTimeout(() => res(null), 1500); })]); } catch { r = null; }
  clearTimeout(t);
  if (r && r.ok) PICKS.ready.add(run);
  const p = r && r.ok ? r.picks : null;
  if (!p || !p.f || !p.s) return;
  PICKS.last.set(run, JSON.stringify({ f: p.f, s: p.s, cabin: p.cabin || null, ...(p.n ? { n: p.n } : {}) }));
  const was = readPlace(sessionStore(), run) || {};
  writePlace(sessionStore(), run, { ...was, f: p.f, s: p.s, cabin: p.cabin || was.cabin });
}

function opOpenTrip(runId, hash) {
  const token = ++S.tripToken;
  clearTimers();
  const fonts = opFontsReady(OP_FONT_WAIT_MS); // AI-6c: asked now, beside the store
  opSetState('searching');
  // AI-6c: a trip this browser has drawn before (Your trips keeps its summary line and when its prices were checked)
  // opens with its summary and status lines whole, before the store answers: nothing is added under them when it lands.
  const kept = opKeptTrip(runId);
  opStatus(kept && kept.checked_at
    ? `<p class="opline" role="status"><span class="sr">Opening your trip… </span>${esc(opPricesLine(kept.checked_at))}</p>`
    : '<p class="opline" role="status">Opening your trip…</p>');
  // Polish #10: the summary line and the steps strip hold their places while the trip loads (no jump when it lands).
  const sum = opById('sec-summary');
  if (sum) { sum.hidden = false; opById('opSumLine').innerHTML = kept && kept.sum ? summaryHtml(kept.sum.map((x) => ({ text: x.t, state: x.s }))) : '<span class="opsi op-open">Opening your trip…</span>'; }
  const prog = opById('opProg');
  if (prog) { prog.hidden = false; prog.innerHTML = `<div class="opprogrow">${opHomeHtml()}<ol class="opprog" aria-hidden="true"><li class="oppi"><span class="oppb"><span class="oppn">&nbsp;</span></span></li></ol></div>`; }
  // Round 5 (2): the outline holds the page's height while the trip loads (a blank line where a heading sits, so
  // nothing jumps), with no "The plans" heading before there are plans.
  opPlansSection(`<div class="oph" aria-hidden="true">&nbsp;</div>${plansSkeleton()}`);
  const load = BACKEND.loadRun ? Promise.resolve().then(() => BACKEND.loadRun(runId)) : Promise.resolve({ ok: false, reason: 'missing' });
  const chat = askPull(runId); // north-star #7: the traveler's own conversation about it, read from the store beside it
  OP.opening = Promise.all([load.catch(() => ({ ok: false, reason: 'offline' })), chat, fonts]).then(async ([res]) => {
    if (token !== S.tripToken || location.hash !== hash) return;
    // Compare plans (#97): a version of a trip shares the trip's one conversation (#95), kept with its first run.
    const thread = res.ok && res.run && typeof res.run.version_of === 'string' ? res.run.version_of : runId;
    // Compare plans (#97): the trip's thread and its versions record, read before the trip is drawn (no shift when they come).
    if (res.ok) { await Promise.all([thread !== runId ? askPull(thread) : null, vsPreload(thread), picksPreload(runId, hash)]); if (token !== S.tripToken || location.hash !== hash) return; }
    if (!res.ok) { const m = tripUnavailable(res.reason); const p = opSecEl('plans'); if (p) p.remove(); if (prog) { prog.hidden = true; prog.innerHTML = ''; } if (sum) sum.hidden = true; opSetState('asking'); opStatus(`<p class="opline" role="alert">${esc(m.title)} ${esc(m.message)}</p>`); return; }
    useStoredRun(res.run);
    OP.arr = null; OP.arrKey = ''; OP.filters = null; OP.chosen = null;
    noteTrip();
    const had = askOpenThread(thread); // the trip's thread as it was (this tab's, or the store's when newer)
    VS.kept = null; // UX-2 (L11): "Kept your …" is said right after a switch, not when the trip opens again
    opRoute();
    if (opState() === 'results' && opStepNow().startsWith('hotel:')) opLandHotelStep(null, { from: 0 }); // UX-2 (M9)
    // Roadmap 8: a visitor's chat is off (src/ui/backend-visitor.js), so its opener says so and offers no questions.
    if (!had && opVisitor()) askSay(OP_VISITOR_OPENER, { opener: true });
    else if (!had) askSay(opOpenerLine(res.run), { opener: true, ...(S.readNote ? { choices: OP_SAMPLE_ASKS } : {}) }); // G5: a sample invites the demo
  });
  return OP.opening;
}

/** This browser's Your trips row for a run (its summary line as last drawn, when its prices were checked), or null. */
function opKeptTrip(runId) {
  try { return readTrips(myTripsStore()).find((t) => t.run_id === runId || (t.versions && t.versions.open === runId)) || null; } catch { return null; }
}

/**
 * AI-6c: the page's type (the web font's weights), loaded or given up on after `ms`. A saved trip lands after it,
 * so its lines are never drawn in the stand-in font and wrapped again when the web font swaps in (that moved the
 * whole page down or up a line on a cold open). Never rejects; nothing to wait for without the Font Loading API.
 */
const OP_FONT_WAIT_MS = 1200;
function opFontsReady(ms) {
  try {
    const f = typeof document !== 'undefined' ? document.fonts : null;
    if (!f || typeof f.load !== 'function') return Promise.resolve();
    const fam = (getComputedStyle(document.documentElement).getPropertyValue('--f') || '').split(',')[0].trim() || '"Hanken Grotesk"';
    const all = Promise.all([300, 400, 500, 600].map((w) => f.load(`${w} 16px ${fam}`).catch(() => null)));
    let t = 0;
    return Promise.race([all, new Promise((r) => { t = setTimeout(r, ms); })]).then(() => clearTimeout(t));
  } catch { return Promise.resolve(); }
}

/** G5 (review 5): on a sample, three questions to tap under the opener, answered by the same chat. */
const OP_SAMPLE_ASKS = ['Why this hotel?', 'Compare with Barcelona', 'What would premium economy cost?'];

/** "Your Lisbon trip from Nov 20. Prices checked 1 day ago. Ask anything, or say what to change." (§10) */
function opOpenerLine(run) {
  const b = S.brief;
  const name = isMultiCity(b) ? (b.cities || []).map((c) => cityName(c.value)).join(' and ') : cityName(b.destination.value);
  const t = Date.parse(run.checked_at || S.checkedAt);
  const day = Number.isFinite(t) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(t) : '';
  const h = Number.isFinite(t) ? Math.max(0, (Date.now() - t) / 3600000) : NaN;
  const ago = !Number.isFinite(h) ? '' : h < 1 ? 'less than an hour ago' : h < 24 ? `${Math.floor(h)} h ago` : `${Math.floor(h / 24)} day${Math.floor(h / 24) === 1 ? '' : 's'} ago`;
  return `Your ${name || ''} trip${day ? ` from ${day}` : ''}.${ago ? ` Prices checked ${ago}.` : ''} Ask anything, or say what to change.`.replace(/\s+/g, ' ');
}

// ---- The chat's actions on the page (decision #93) ----------------------------------------------
// Everything the page does by a click, the chat can do through a few generic tools (go_to, plan_trip,
// choose_option, show, share_link, the trip change and its search): each is data the server checked,
// applied here with the page's own code, and each returns its undo (a function, and plain data where a
// reload must still undo it). Cards and sections are addressed by stable refs (flight:<id>, hotel:<id>,
// plan:<key>, section ids), never by position.

const OP_PREV_KEY = 'itinera.op.prev';

/** "Your Lisbon and Porto trip" → "Lisbon and Porto trip": the trip's name in the chat. */
function opTripName(b = S.brief) {
  if (!b) return 'trip';
  const name = isMultiCity(b) ? (b.cities || []).map((c) => cityName(c.value)).join(' and ') : cityName(b.destination && b.destination.value);
  return `${name || 'your'} trip`;
}

/** The trip on the page now, as it is (picks, step, arrangement), to come back to; null without results. */
function opTripMemo() {
  if (!S.result || !S.runId) return null;
  const keys = ['brief', 'result', 'runId', 'checkedAt', 'sample', 'now', 'mix', 'swaps', 'nearby', 'priceChange', 'reopened', 'relaxed', 'config', 'text', 'readText', 'readNote', 'intakeNote', 'ratingOpen', 'rate', 'plansTouched'];
  return {
    runId: S.runId, hash: OP.chosen ? planHash(S.runId, OP.chosen) : plansHash(S.runId), title: opTripName(),
    s: Object.fromEntries(keys.map((k) => [k, S[k]])),
    op: { chosen: OP.chosen, arr: OP.arr, arrKey: OP.arrKey, filters: OP.filters, present: OP.present },
  };
}

/** The trip to come back to, also in the tab (a reload then reopens it from the store). */
function opKeepPrev() {
  try {
    if (OP.prev) sessionStorage.setItem(OP_PREV_KEY, JSON.stringify({ run_id: OP.prev.runId, hash: OP.prev.hash, title: OP.prev.title }));
    else sessionStorage.removeItem(OP_PREV_KEY);
  } catch { /* the way back works in memory */ }
}
function opLoadPrev() {
  try {
    const p = JSON.parse(sessionStorage.getItem(OP_PREV_KEY) || 'null');
    if (p && /^[0-9a-f-]{36}$/.test(p.run_id) && typeof p.hash === 'string' && p.hash.startsWith(`#/trip/${p.run_id}`)) OP.prev = { runId: p.run_id, hash: p.hash, title: String(p.title || 'trip').slice(0, 80) };
  } catch { /* none */ }
}

/** Leaving a trip with results (start over, a new trip, another saved trip): it is kept to come back to. */
function opLeaveTrip() {
  const memo = opTripMemo();
  if (memo) { OP.prev = memo; opKeepPrev(); }
  return memo;
}

/** The kept trip back on the page as it was (no store read, no search); the trip on the page now is kept in turn. */
function opRestoreState() {
  const p = OP.prev;
  if (!p || !p.s) return false;
  const cur = opTripMemo();
  S.searchToken += 1;
  S.tripToken += 1;
  Object.assign(S, p.s, { searchState: 'idle', bookOpen: false });
  Object.assign(OP, p.op, { reading: false, asking: null, ready: true, offered: '' });
  OP.prev = cur && cur.runId !== p.runId ? cur : null;
  opKeepPrev();
  return true;
}

/** "Go back to my results" (and undo of a fresh start): the kept trip and its own conversation come back. */
function opRestorePrev() {
  const p = OP.prev;
  if (!p) return false;
  if (p.s) opRestoreState(); else { const cur = opTripMemo(); OP.prev = cur && cur.runId !== p.runId ? cur : null; opKeepPrev(); }
  askThreadFor(p.runId);
  location.hash = p.hash;
  opRoute(); // in memory: drawn at once (the hashchange draws the same again); from the store: opened as a saved trip
  return true;
}

/**
 * "Take me to the first search page" / "start over" / "new trip" (go_to start), and the mark: the results
 * leave the page and the first box is back, centred and focused, as on a first visit. The trip stays in
 * Your trips and in this tab; "go back to my results", undo or Back restore it as it was. The conversation
 * starts fresh with only this exchange (quiet: none); the trip's own thread stays kept with its run.
 */
function opStartOver(o = {}) {
  return opReform(() => opStartOverNow(o));
}
function opStartOverNow(o) {
  const left = opLeaveTrip();
  // Home during a search: the run goes on on the server either way (its paid calls are made), so it is
  // not wasted: when it finishes it joins Your trips, and "go back to my results" opens it.
  const running = S.searchState === 'running' && S.brief ? { token: S.searchToken, title: opTripName() } : null;
  OP.left = running ? { token: running.token } : null;
  S.searchToken += 1; // the page stops listening to a search still running
  S.tripToken += 1;
  OP.gen += 1; // a reading still on its way belongs to the trip left
  OP.carry = null; // UX-1 (M1): picks go only with a new search of the same trip
  clearTimers();
  if (OP.slowTimer) { clearTimeout(OP.slowTimer); OP.slowTimer = null; }
  Object.assign(S, { brief: null, result: null, runId: null, text: '', readText: null, intakeNote: '', searchState: 'idle', searchFail: null, searchMessage: '', relaxed: [], undo: [], swaps: {}, mix: null, nearby: null, priceChange: null, reopened: false, bookOpen: false, checkedAt: null });
  Object.assign(OP, { reading: false, asking: null, asked: [], aiDone: [], answers: [], autoKey: '', chosen: null, arr: null, arrKey: '', present: [], filters: null, lastShown: null, answered: [], ready: false, offered: '', promise: false, seenSeed: null, keepRefs: new Set() });
  VS.kept = null; // UX-2 (L11)
  // UX-2 (M5): the first page says once, calmly, where the trip just left is kept.
  OP.homeNote = left ? (running ? '' : left.title) : '';
  opSaveDraft(); // no trip: the tab's draft goes
  const said = askFreshThread(!o.quiet);
  if (OP.left) OP.left.chat = said; // north-star #7: the search left running keeps the conversation that led to it
  if (running) askSay(`The search for your ${running.title} keeps going; it will be in Your trips when it's done.`);
  askWaiting(''); // no "Reading your trip…" left from the trip left
  if ((location.hash || '#/') !== '#/') location.hash = '#/';
  opRoute();
  const box = opById('askIn');
  if (box) box.focus({ preventScroll: true });
  calmStop(); // a new page: at once (its content is all new)
  window.scrollTo(0, 0);
  return left ? { undo: () => opRestorePrev(), revert: { hash: left.hash } } : {};
}

/** A hotel step's radio name and its city index ('mixh' on 1 city, 'mixh0'… on 2). */
function opHotelName(step) {
  const i = opSteps().filter((x) => x.id.startsWith('hotel:')).findIndex((x) => x.id === step);
  return { i, name: S.result && S.result.multi ? `mixh${Math.max(0, i)}` : 'mixh' };
}

/** A hotel step's view: map or grid (the Grid · Map toggle), or one of its categories (the chips). Returns its undo. */
function opHotelView(step, view) {
  const st = mixState();
  const { name } = opHotelName(step);
  const cs = catState(st, name);
  const was = { view: hotelView(st, name), cat: cs.key };
  if (view === 'map' || view === 'grid') { if (!st.views) st.views = {}; st.views[name] = view; } else { cs.key = view; cs.shown = CATEGORY_STEP; }
  opDrawSteps({ hold: true });
  return () => { if (!st.views) st.views = {}; st.views[name] = was.view; catState(st, name).key = was.cat; if (opStepNow() === step) opDrawSteps({ hold: true }); };
}

/** The card (or row, or the plan's part) that shows an option now, or null. */
function opItemEl(kind, id) {
  const box = opById('opSecs');
  if (!box) return null;
  const ref = `${kind}:${id}`;
  const card = [...box.querySelectorAll('[data-ref]')].find((el) => el.getAttribute('data-ref') === ref);
  if (card) return card;
  const radio = [...box.querySelectorAll('.mradio')].find((r) => String(r.value) === String(id));
  if (radio) return radio.closest('.mcard, .mrow, [data-hmrow], li') || radio;
  return [...box.querySelectorAll('[data-photo], [data-choose], [data-hmrow]')].find((el) => {
    const v = el.dataset.photo || el.dataset.hmrow || el.dataset.choose || '';
    return v === String(id) || v === `${kind === 'hotel' ? 'stay' : 'flight'}:${id}`;
  }) || null;
}

/** go_to flight:<id> / hotel:<id>: bring that option into view where it is now, else open the step that lists it (its full list if need be); details opens a hotel's photos and details. */
function opGoToItem(kind, id, view) {
  const was = S.result ? opStepNow() : null;
  // Approved item 6: a card the traveler asked to see is never folded (its group opens).
  if (S.result) {
    opStepChat(); // the arrangement state is this trip's
    if (!OP.askedRefs.has(String(id))) { OP.askedRefs.add(String(id)); const g = opItemEl(kind, id); if (g && g.closest && g.closest('.mgfolded')) redrawMix(); }
  }
  let el = opItemEl(kind, id);
  if (!el && S.result) {
    let step = 'flights';
    if (kind === 'hotel') {
      const hs = opSteps().filter((x) => x.id.startsWith('hotel:'));
      step = hs[0] ? hs[0].id : 'flights';
      if (S.result.multi) {
        const st = mixState();
        const i = st.m.cities.findIndex((c) => [...(c.hotels || []), ...(c.stays || [])].some((x) => String(x.id) === String(id)));
        if (i >= 0 && hs[i]) step = hs[i].id;
      }
    }
    if (opStepNow() !== step) opGoToStep(step);
    el = opItemEl(kind, id);
    if (!el) {
      // Not among the step's cards: its full list ("See all"), as the page's own button opens it.
      const st = mixState();
      const name = kind === 'hotel' ? opHotelName(step).name : S.result.multi ? `mixf${Math.max(0, st.m.legs.findIndex((l) => legAll(l).some((x) => String(x.id) === String(id))))}` : 'mixf';
      listState(st, name).open = true;
      opDrawSteps({ hold: true });
      el = opItemEl(kind, id);
    }
  }
  if (el) opScrollTo(el, true);
  if (view === 'details' && kind === 'hotel') {
    const btn = [...document.querySelectorAll('#opSecs [data-photo]')].find((b) => b.dataset.photo === String(id));
    if (btn) btn.click();
  }
  return was && opStepNow() !== was ? { undo: () => opGoToStep(was) } : {};
}

/** After the chat chose a flight or hotel: the plan rebuilds from the picks, or the step shows the new pick. */
function opAfterPick(kind, id) {
  if (VS.kept && !VS.kept.hold) VS.kept = null;
  if (OP.chosen) {
    const h = location.hash;
    if (!reviewMix()) {
      // The picks no longer make a plan (a hotel for other dates than the new flight): that hotel's step, open again.
      const hs = opSteps().filter((x) => x.id.startsWith('hotel:'));
      if (hs.length) opGoToStep(hs[hs.length - 1].id);
      return;
    }
    if (location.hash === h && opFiresHashchange()) opDrawPlan(OP.chosen);
    return;
  }
  opDrawSteps({ hold: true });
  const el = id ? opItemEl(kind, id) : null;
  if (el) opScrollTo(el, true);
}

/** The saved trips go_to can open (Your trips, this browser), the trip on the page left out. */
function opSavedTrips() {
  const day = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(t) : ''; };
  try { return readTrips(myTripsStore()).filter((t) => !t.ideas && t.run_id !== S.runId && !(t.versions && t.versions.open === S.runId)).slice(0, 6).map((t) => ({ id: (t.versions && t.versions.open) || t.run_id, title: t.title, ...(day(t.checked_at) ? { when: `searched ${day(t.checked_at)}` } : {}) })); } catch { return []; }
}

/** Where the traveler is now, in go_to's words (null while reading, asking or searching). */
function opPlaceNow() {
  const st = opState();
  if (st === 'page') {
    const p = { trips: 'your_trips', how: 'how_we_pick', about: 'about', profile: 'profile' }[parseRoute(location.hash || '#/').name];
    return p ? { place: p, label: { your_trips: 'Your trips', how_we_pick: 'How we pick', about: 'About', profile: PROFILE_COPY.title }[p] } : null;
  }
  if (st === 'empty') return { place: 'start', label: 'the first page' };
  if ((st === 'results' || st === 'plan') && S.result && S.result.plans.length) {
    const step = opStepNow();
    return { place: step === 'plan' ? 'plan' : step.replace(':', '_'), label: step === 'plan' ? 'your plan' : step === 'flights' ? 'the flights' : `the ${cityName(step.slice(6))} hotel`, run: S.runId || '', trip: opTripName() };
  }
  return null;
}

/** Note where the traveler is, once per place (the chat's "go back", "go back two steps"). */
function opTrail() {
  const p = opPlaceNow();
  if (!p) return;
  const last = OP.trail[OP.trail.length - 1];
  if (last && last.place === p.place && (last.run || '') === (p.run || '')) return;
  OP.trail = [...OP.trail, p].slice(-8);
}

/** UX-4: the total the pinned bar shows (the plan's, on Your plan), per person, what it covers, and each part's price. */
function opTotalView() {
  try {
    const p = OP.chosen ? currentPlan(OP.chosen) : null;
    const picks = p ? { flights: (Array.isArray(p.flights) ? p.flights : [p.flight]).filter(Boolean), stays: (Array.isArray(p.stays) ? p.stays : [p.stay]).filter(Boolean) } : vsPicksNow();
    if (!picks || !picks.flights.length || !picks.stays.length || [...picks.flights, ...picks.stays].some((x) => !Number.isFinite(x.total))) return null;
    const total = p && Number.isFinite(p.total) ? p.total : [...picks.flights, ...picks.stays].reduce((t, x) => t + x.total, 0);
    const party = partyCount(S.brief);
    const legs = S.result.multi ? mixState().m.legs : null;
    const nn = nightsNow(S.brief);
    const nights = nn && nn.one ? [nn.one.nights] : nn && nn.two ? nn.two.cities.map((c) => c.nights) : [];
    const n = nights.reduce((t, x) => t + (x || 0), 0);
    const parts = [
      ...picks.flights.map((f, i) => ({ what: legs && legs[i] ? `Flight ${cityName(legs[i].from)} → ${cityName(legs[i].to)}` : 'Flights', price: f.total })),
      ...picks.stays.map((s, i) => ({ what: `${s.name}${nights[i] ? ` (${nights[i]} nights)` : ''}`, price: s.total })),
    ];
    return { total: Math.round(total), total_per_person: party > 1 ? Math.round(total / party) : null, party, covers: `flights + ${n ? `${n} nights ` : ''}hotel${picks.stays.length > 1 ? 's' : ''}, incl. taxes`, parts };
  } catch { return null; }
}

/** Where the page is, for the chat (lib/ask/snapshot.ts cleanView → now.where, now.you_can). */
function opViewInfo() {
  const st = opState();
  const r = parseRoute(location.hash || '#/');
  const out = { state: st, trips: opSavedTrips(), categories: [] };
  // DISCOVER-1: where their last trip flew from (assumed by the next discovery, and asked), and the ideas shown.
  const home = dsHome();
  if (home) out.home = home;
  if (st === 'empty' && DS.ideas) out.ideas = ideasView(DS.ideas);
  if (st === 'page') out.page = { trips: 'your_trips', how: 'how_we_pick', about: 'about', profile: 'profile' }[r.name] || r.name;
  if (OP.prev && OP.prev.runId !== S.runId) out.back_to = { run_id: OP.prev.runId, title: OP.prev.title };
  for (const b of document.querySelectorAll('#mixWrap [data-cat]')) {
    const key = String(b.dataset.cat || '').split('|')[1] || '';
    if (key && !out.categories.some((c) => c.key === key)) out.categories.push({ key, label: b.textContent.replace(/\s*·\s*\d+\s*$/, '').trim() });
  }
  if (document.querySelector('#mixWrap [data-hview]')) out.hotel_map = true;
  // Where they have been: a place of another trip goes back through that trip (trip_<id>).
  const other = (x) => x.run && x.run !== S.runId;
  out.trail = OP.trail.map((x) => (other(x) ? { place: `trip_${x.run}`, label: `${x.label} of your ${x.trip}` } : { place: x.place, label: x.label }));
  // UX-4 (Kamal, live: "what's the total?" wasn't answered): the bar's total for the picks on screen, and its parts.
  const total = st === 'results' || st === 'plan' ? opTotalView() : null;
  if (total) out.total = total;
  const versions = st === 'results' || st === 'plan' ? vsView() : null; // compare plans (#97)
  if (versions) out.versions = versions;
  // STAR-1: their starred hotels in this trip's cities, and whether each came back priced (so "is my starred hotel available?").
  const starred = st === 'results' || st === 'plan' ? opStarredView() : [];
  if (starred.length) out.starred = starred;
  // UX-2 (H7, #100/#101): the nights at each hotel as the page shows them, so the chat says the page's numbers.
  const nn = st === 'results' || st === 'plan' ? nightsNow(S.brief) : null;
  if (nn && nn.one) out.stays = [{ city: cityName(S.brief.destination.value), nights: nn.one.nights, check_in: nn.one.check_in, check_out: nn.one.check_out }];
  else if (nn && nn.two) out.stays = nn.two.cities.map((c, i) => ({ city: cityName(S.brief.cities[i].value), nights: c.nights, check_in: c.check_in, check_out: c.check_out }));
  return out;
}

/** go_to: one place the server checked; the page's own code moves there. → { undo?, revert?, back?, note? } */
function opGo(place, view, o = {}) {
  const p = String(place || '');
  if (Number.isInteger(o.back) && o.back > 0) OP.trail = OP.trail.slice(0, Math.max(1, OP.trail.length - o.back));
  const before = location.hash || '#/';
  const away = () => ({ undo: () => { location.hash = before; opRoute(); }, revert: { hash: before } });
  if (p === 'start') return opStartOver();
  // From another page (Your trips, How we pick, About), a place of the trip first brings the trip back.
  const home = () => { if (opState() === 'page' && S.result && S.runId) { location.hash = OP.chosen ? planHash(S.runId, OP.chosen) : plansHash(S.runId); opRoute(); return true; } return false; };
  if (p === 'results') {
    if (OP.prev && !S.result) { opRestorePrev(); return { back: true }; }
    if (!S.result) return {};
    if (home()) return away();
    const was = opGoToStep('flights');
    return was ? { undo: () => opGoToStep(was) } : {};
  }
  if (p === 'trip_check') { if (S.searchState === 'running') opStop(); return {}; }
  if (p === 'your_trips' || p === 'how_we_pick' || p === 'about' || p === 'profile') {
    location.hash = { your_trips: '#/trips', how_we_pick: '#/how', about: '#/about', profile: '#/profile' }[p];
    opRoute();
    return away();
  }
  if (p === 'sign_out') {
    const f = document.querySelector('form.signout');
    if (f) { try { if (f.requestSubmit) f.requestSubmit(); else f.submit(); } catch { /* the footer's button still works */ } }
    return {};
  }
  if (p === 'theme') {
    if (!view) { askEndWidget('theme'); askSay('Pick a look you like:', { widget: 'theme' }); return {}; }
    const was = OP.theme;
    opSetTheme(view);
    return { undo: () => opSetTheme(was) };
  }
  if (/^trip_[0-9a-f-]{36}$/.test(p)) {
    const id = p.slice(5);
    const left = opLeaveTrip();
    askThreadFor(id);
    location.hash = plansHash(id);
    opRoute();
    // The next move of the same reply ("… and show the hotel") waits until the trip is on the page.
    const ready = S.runId === id && S.result ? null : OP.opening;
    return { ...(left ? { undo: () => opRestorePrev(), revert: { hash: left.hash } } : away()), ...(ready ? { ready } : {}) };
  }
  if (!S.result) return {};
  const wasAway = home();
  const ref = /^(flight|hotel):(.+)$/.exec(p);
  if (ref) { const r = opGoToItem(ref[1], ref[2], view); return wasAway ? away() : r; }
  const step = p.replace(/^hotel_/, 'hotel:');
  if (!opSteps().some((x) => x.id === step)) return {};
  const was = opStepNow();
  const moved = step === was ? null : opGoToStep(step);
  const undoView = view && step.startsWith('hotel:') && opStepNow() === step ? opHotelView(step, view) : null;
  if (!moved && !undoView) return {};
  return { undo: () => { if (undoView) undoView(); if (moved) opGoToStep(was); } };
}

/**
 * plan_trip (Kamal, 2026-11-22): the model judged that the traveler wants a trip planned. The page reads
 * their own words of this conversation (the intake), plus what they agreed to in it; it searches once
 * nothing is left to settle and they asked to (ready). On a trip being checked, ready is their go-ahead.
 */
function opPlanFromChat(agreed, ready, idea = '', o = {}) {
  ACT_GATE.until = 0; // their go-ahead to plan (and search) is not a press of the chat's
  // Live fix (rev 00218): an idea named in the chat is a pick: that one place is read (the others stay ideas).
  const card = idea && DS.ideas ? DS.ideas.cards.find((c) => c.name.toLowerCase() === String(idea).toLowerCase()) : null;
  if (card && opState() === 'empty') { dsPick(card.id, { quiet: true }); return; }
  const st = opState();
  // GUARD-1: the places the model understood (keys code checked) are the trip's; new_trip starts a trip being checked over.
  const places = (o.places || []).filter((k) => DATA.places.cities[k]).slice(0, 2);
  if (st === 'asking' && !o.fresh && !places.length) {
    if (!ready) return;
    OP.ready = true;
    opSaveDraft();
    // PL follow-up to AI-6 (c): their go-ahead while a question is still open that the chat's tools didn't settle
    // (live: "fly between the cities, you pick anything else" → "searching now", and the same question again):
    // their words are read with the trip once, so what they said is taken and nothing is asked twice.
    const latest = askTravelerWords().slice(-1)[0] || '';
    if (opOpenQuestions(S.brief).length && latest && OP.reread !== latest) { OP.reread = latest; opFallbackAnswer(latest); return; }
    opAfterBrief();
    return;
  }
  if (st === 'reading') return;
  if (S.result || st === 'searching') opStartOver(); // a new trip: the one on the page stays in Your trips
  // Their latest words, and what earlier turns of the chat add, as the model judged it (live: the raw earlier
  // turns made a question, "where should I visit in Portugal?", read as a destination of its own).
  const words = askTravelerWords();
  const latest = (words[words.length - 1] || '').slice(0, 700);
  const text = agreed ? `${latest}\n(Earlier in this chat: ${agreed})` : latest;
  if (st === 'asking') opStartOver({ quiet: true }); // a different trip: the one being checked is left
  opStartTrip(text.slice(0, 1000).trim(), ready, places, o.booking || null);
}

// ---- The chat's ways into the one page ---------------------------------------------------------

// ---- act: anything on the page, by the ref of a control (src/ui/act.js) -------------------------
// Code checks again here, on the page as it is now: the ref still names a visible, enabled control; a
// {paid} control only with the traveler's typed yes (run_search), a {confirm} one only after their yes, a
// link to another site only as the server allowed. While the chat presses a free control, a paid call it
// would start is stopped (ACT_GATE) and the page is put back, so a button added later and not marked
// {paid} still can't spend money without a yes.

// The gate is up while the chat presses a free control and for a short grace after it (a call the press
// starts a moment later is still the press's). A time, not a timer: nothing can leave it up.
const ACT_GATE = { on: false, until: 0, hit: '', restore: null };
const ACT_GRACE_MS = 40;
const OP_PAID = ['search', 'searchCabin', 'shiftSplit'];
const actGateUp = () => ACT_GATE.on || Date.now() < ACT_GATE.until;

/** Wrap the backend's paid calls once: refused while the chat presses a free control. */
const OP_RAW = {}; // compare plans (#97): the ungated calls (a version's search runs after the traveler's typed yes)
function opGateBackend() {
  if (!BACKEND) return;
  for (const k of OP_PAID) {
    const f = BACKEND[k];
    if (typeof f !== 'function' || f.actGated) continue;
    OP_RAW[k] = f;
    const g = function gated(...a) {
      if (actGateUp()) {
        ACT_GATE.hit = k;
        // Started after the press returned: put the page back here (the press's own check has passed).
        if (!ACT_GATE.on && ACT_GATE.restore) { const back = ACT_GATE.restore; ACT_GATE.restore = null; Promise.resolve().then(back); }
        return new Promise(() => {});
      }
      return f.apply(this, a);
    };
    g.actGated = true;
    BACKEND[k] = g;
  }
}

const opLayout = () => Boolean(document.documentElement.getClientRects && document.documentElement.getClientRects().length);
/** A copy to put back later (Sets and Maps kept); what can't be copied (a pending call) is kept as it is. */
const opClone = (v) => { try { return v === undefined ? undefined : structuredClone(v); } catch { return v; } };

/** The page as it is (route, picks, step, arrangement, look, the trip list's ticks), to put back. */
function opActMemo() {
  const st = S.result && S.mix && S.mix.for === S.result ? S.mix : null;
  const mix = st ? Object.fromEntries(Object.entries(st).filter(([k]) => k !== 'for' && k !== 'm').map(([k, v]) => [k, opClone(v)])) : undefined;
  const keys = ['brief', 'result', 'runId', 'checkedAt', 'sample', 'now', 'mix', 'swaps', 'searchState', 'searchFail', 'searchMessage', 'relaxed', 'priceChange', 'reopened', 'bookOpen'];
  return { hash: location.hash || '#/', s: Object.fromEntries(keys.map((k) => [k, S[k]])), op: { chosen: OP.chosen, arr: opClone(OP.arr), filters: opClone(OP.filters), theme: OP.theme }, mixFor: st ? st.for : null, mix, sel: [...TRIPS_UI.sel], token: S.searchToken, stars: STARS.list.map((x) => ({ ...x })) };
}

/** Put the page back as the memo has it, and draw it. */
function opActRestore(m) {
  S.searchToken += 1; // anything the press started is dropped
  Object.assign(S, m.s);
  Object.assign(OP, { chosen: m.op.chosen, arr: m.op.arr, filters: m.op.filters });
  if (m.mix && S.mix && S.mix.for === m.mixFor) Object.assign(S.mix, Object.fromEntries(Object.entries(m.mix).map(([k, v]) => [k, opClone(v)])));
  TRIPS_UI.sel = m.sel;
  if (OP.theme !== m.op.theme) opSetTheme(m.op.theme);
  if (m.stars) opStarsBack(m.stars); // STAR-1: the chat's undo of a star unstars it (and the store follows)
  if ((location.hash || '#/') !== m.hash) location.hash = m.hash;
  opRoute();
}

/** An internal link (#/…), followed as the page's own router does. */
function opActRoute(href) {
  location.hash = href;
  opRoute(); // drawn at once (a browser's hashchange draws the same again)
}

/**
 * The chat's act: steps [{ ref, op, value, label }] the server checked against the controls this page
 * sent. → { undo?, note?, notes[] }. o.paid: the traveler's typed yes to the search; o.confirmed: their yes
 * to the question; o.external: a link to another site they asked for.
 */
function opAct(steps, o = {}) {
  const before = opActMemo();
  const notes = [];
  const folds = [];
  let did = 0;
  for (const s of steps || []) {
    const el = findControl(document, s.ref, { layout: opLayout() });
    if (!el) { notes.push(`"${s.label}" is no longer on the page, so I left it.`); continue; }
    const eff = actEffect(el);
    if ((eff === 'paid' && !o.paid) || (eff === 'confirm' && !o.confirmed) || (eff === 'external' && !o.external)) { notes.push(`"${s.label}" needs your yes first, so I left it.`); continue; }
    const kind = actKind(el);
    if (kind === 'disclosure' && el.parentNode) folds.push({ ref: s.ref, open: el.parentNode.hasAttribute('open') });
    // The traveler's typed yes to this press (paid) lets its search through; any other press is gated.
    const gated = o.paid !== true;
    ACT_GATE.hit = '';
    ACT_GATE.until = 0;
    ACT_GATE.on = gated;
    let r = { ok: false };
    try { r = actPerform(el, s.op, s.value || '', { confirmed: o.confirmed === true, external: eff === 'external', route: opActRoute }); } catch { r = { ok: false }; }
    ACT_GATE.on = false;
    ACT_GATE.until = gated ? Date.now() + ACT_GRACE_MS : 0;
    ACT_GATE.restore = gated ? () => opActRestore(before) : null;
    if (ACT_GATE.hit) {
      ACT_GATE.until = 0;
      ACT_GATE.restore = null;
      opActRestore(before);
      notes.push(`"${s.label}" would start a new search, so I stopped it. Say yes if you want that search.`);
      return { notes };
    }
    if (r.ok) did += 1; else if (r.error) notes.push(`"${s.label}": ${r.error}.`);
    if (eff === 'external' && r.ok && !r.opened && r.href) notes.push({ link: r.href, text: `Open ${s.label}` });
  }
  if (!did) return { notes };
  // A paid press is undone by reopening the run before it (the chat's change list); a removal can't be undone here.
  if (o.paid || o.confirmed || o.external) return { notes };
  return {
    notes,
    undo: () => {
      opActRestore(before);
      // A fold the chat opened or closed goes back as it was.
      for (const f of folds) { const el = findControl(document, f.ref, { layout: opLayout() }); if (el && el.parentNode && el.parentNode.hasAttribute('open') !== f.open) el.parentNode.open = f.open; }
    },
    revert: { hash: before.hash },
  };
}

/** askHooks() for the one page: the same changes, made on the one page, plus show, go_to, plan_trip, share and the state. */
export function opAskHooks() {
  const withOps = (ops) => (ops || []).reduce((b, o) => setBriefField(b, o.field, o.value, DATA.places), S.brief);
  const GUESS = { dates: 'dates', travelers: 'travelers', origin: 'origin', destination: 'destination', cabin: 'cabin' };
  const redraw = () => { if (!S.result) return; if (OP.chosen) opDrawPlan(OP.chosen); else opDrawSteps({ hold: true }); };
  return {
    state: opState,
    popup: opAskPopup, // ASK-1: a chat reply the AI marked as big
    stuckDone: opStuckDone, // STUCK-2: a reply that proposes or searches answers the stuck question
    ctx() {
      const st = opState();
      const screen = st === 'plan' ? 'plan' : st === 'results' ? 'plans' : st === 'page' ? (S.result ? 'plans' : 'home') : st === 'empty' || st === 'reading' ? 'home' : 'trip';
      const picked = {};
      const p = st === 'plan' ? currentPlan(OP.chosen) : null;
      if (p) { picked.plan_key = OP.chosen; if (p.flight) picked.flight_id = p.flight.id; if (p.stay) picked.hotel_id = p.stay.id; }
      // The step the traveler is on (round 2), and the picks made so far.
      if (st === 'results' || st === 'plan') {
        picked.open_step = opStepNow().replace(':', '_');
        try { const mx = mixState(); if (!S.result.multi && st === 'results') { picked.flight_id = mx.f; picked.hotel_id = mx.s; } } catch { /* the snapshot goes without the picks */ }
      }
      if (OP.filters) Object.assign(picked, { flight_filters: OP.filters.flight_filters, hotel_filters: OP.filters.hotel_filters, hotel_sort: OP.filters.hotel_sort });
      // The trip check as it stands, so the model sees what is answered and never asks it again, and whether they asked to search.
      const tripCheck = !S.result && S.brief ? { open: opOpenQuestions(S.brief).map((q) => ({ id: q.id, text: opQuestionText(q) })), answered: [...OP.answered], ready_to_search: OP.ready, ...(OP.promise && !OP.ready ? { answer_starts_search: true } : {}) } : null;
      // Round 2 (A): while the first search runs, the chat stays live; a trip change there is a
      // proposal, and the typed yes restarts the search (the running one is cancelled cleanly).
      const searching = st === 'searching';
      // Compare plans (#97): a version's conversation is the trip's (one thread per trip, keyed by its first run).
      const thread = S.result && S.runId && vsOnScreen() && VS.trip ? VS.trip : (S.result && S.versionOf) || null;
      return { screen, runId: S.result ? S.runId || null : null, ...(thread && thread !== S.runId ? { thread } : {}), brief: S.brief, picked, view: opViewInfo(), ...(tripCheck && !searching ? { tripCheck } : {}), ...(searching ? { searching: true } : {}) };
    },
    arrangement() {
      if (!OP.arr || !S.result) return null;
      const grids = opGridsDigest(); // approved item 6: the card grids, who arranged them, their groups
      return { ...arrangementDigest(OP.arr, { available: opAvailable().filter((x) => !OP.arr.order.includes(x)), canBook: Boolean(OP.chosen && opById('bookBtn')) }), ...(grids.length ? { grids } : {}) };
    },
    /** Without Ask, the first words are the trip: the page reads them (the intake). With Ask, the model decides (plan_trip). */
    intercept(message, live) {
      if (live || S.brief || OP.reading) return false;
      opStartTrip(message);
      return true;
    },
    fallback(message, words = '') { if (!S.result && S.searchState !== 'running') { opFallbackAnswer(message, words); return true; } return false; },
    waitLine() { return opState() === 'empty' ? OP_COPY.thinking : ''; },
    afterReply: opAfterReply,
    applyView(v) {
      if (!S.result || !OP.arr) return () => {};
      const before = { filters: OP.filters, arr: JSON.parse(JSON.stringify(OP.arr)) };
      OP.filters = v;
      const steps = [];
      const byPrice = v.max_total_usd > 0;
      if (!S.result.multi && (v.flight_filters.length || byPrice)) steps.push({ do: 'expand', section: 'flights-all', items: [], order: [] });
      if (!S.result.multi && (v.hotel_filters.length || v.hotel_sort !== 'rec' || byPrice)) steps.push({ do: 'expand', section: 'hotels-all', items: [], order: [] });
      const res = steps.length ? showApply(OP.arr, steps, opPageCtx()) : { ok: true, arr: OP.arr, scroll: null };
      if (res.ok) OP.arr = res.arr;
      opApplyArrangement({ scroll: res.ok ? res.scroll : null });
      opSaveArrangement();
      return () => { OP.filters = before.filters; OP.arr = before.arr; opApplyArrangement(); opSaveArrangement(); };
    },
    /** A plan by words, or another flight or hotel (1 or 2 cities, any leg or city): the picks change as a tap does. */
    choose(kind, id) {
      if (!S.result) return () => {};
      if (kind === 'plan') {
        const was = OP.chosen;
        opChoose(id);
        return () => { if (was) opChoose(was); else if (S.runId) location.hash = plansHash(S.runId); else { OP.chosen = null; opDrawResults(); } };
      }
      const st = mixState();
      const before = JSON.parse(JSON.stringify({ f: st.f, s: st.s }));
      if (S.result.multi) {
        const i = kind === 'flight'
          ? st.m.legs.findIndex((l) => legAll(l).some((x) => String(x.id) === String(id)))
          : st.m.cities.findIndex((c) => [...(c.hotels || []), ...(c.stays || [])].some((x) => String(x.id) === String(id)));
        if (i < 0) return () => {};
        (kind === 'flight' ? st.f : st.s)[i] = id;
      } else st[kind === 'flight' ? 'f' : 's'] = id;
      st.note = null;
      OP.pickedRefs.add(String(id)); // approved item 6: chosen in words, never folded
      releaseHotelHold(); // GRID-1, SMALL-1: a hotel or flight chosen in words leads every tab and group at once
      opAfterPick(kind, id);
      return () => { st.f = before.f; st.s = before.s; opAfterPick(kind, null); };
    },
    applyOps(ops, guessed) {
      const before = S.brief;
      const answeredBefore = [...OP.answered];
      let b = withOps(ops);
      opMarkAnswered((ops || []).map((o) => o.field));
      if (guessed) for (const o of ops) { const k = GUESS[o.field]; if (k && b[k]) b = { ...b, [k]: { ...b[k], mark: 'inferred' } }; }
      S.brief = b;
      opSaveDraft();
      opDrawSummary(); // within a frame of the change (AC-N7)
      redraw(); // after the search, a change of what the page shows (seats) redraws the step or the plan
      return () => { S.brief = before; OP.answered = answeredBefore; opSaveDraft(); opDrawSummary(); redraw(); };
    },
    searchWith(ops, what, recheck) {
      ACT_GATE.until = 0; // the traveler's typed yes: a press just before in this reply doesn't hold it back
      // The typed yes to the previous reply's proposal (G1, checked on the server): the confirmed brief, then the search.
      // "Check the prices again": the same trip, compared with the run on screen (the page's own re-check).
      const opts = recheck ? recheckOpts() : {};
      if (recheck) S.undo = [];
      opCarryPicks(); // UX-1 (M1): the traveler's picks go with the new search
      S.brief = withOps(ops);
      S.relaxed = [];
      S.undo = [];
      S.config = DATA.config;
      OP.chosen = null; OP.arr = null; OP.filters = null; OP.ready = true;
      S.result = null;
      if (S.runId) opReplace('#/');
      if (BACKEND.canSearch(S.brief).ok && !opOpenQuestions(S.brief).length) startSearch(opts); else opAfterBrief();
    },
    reopenRun(runId) { if (runId) location.hash = plansHash(runId); },
    /** CABIN-2: another cabin on the flights named (one fare check each not priced yet, after their yes). */
    cabin: (a) => cabinFromChat(a, () => opAfterPick('flight', null)),
    /** UX-4 (M19): a tapped yes in the chat is the traveler's own: the free-press gate never holds what it starts. */
    tapYes: () => { ACT_GATE.until = 0; },
    /** Undo after a reload (the tab's change list as data): a move goes back to where it was, from the store if need be. */
    revert(change) {
      const r = change && change.revert;
      if (!r || typeof r.hash !== 'string' || !r.hash.startsWith('#/')) return false;
      const run = parseRoute(r.hash).runId;
      if (run) askThreadFor(run);
      location.hash = r.hash;
      opRoute();
      return true;
    },
    show: opShow,
    versions: vsHook, // compare plans (#97): add, side by side, close, choose, drop
    reserve: vsReserve, // the answer to a versions proposal: its tiles drawn at the typed answer
    unreserve: vsUnreserve,
    arrange: opArrange, // approved item 6: a grid or the plan arranged as the traveler asked
    go: opGo,
    act: opAct,
    plan: opPlanFromChat,
    discover: dsTake, // DISCOVER-1: ideas for their words, on the board
    home: (a) => opSetHome(a, false), // DEMO-1: the home they confirmed or said (the server kept it)
    profile: pfReload, // PROFILE-1: a profile change they said yes to (the server kept it)
    share(as) {
      if (as === 'print') { if (OP.chosen) { try { window.print(); } catch { /* the Share menu still prints */ } } return ''; }
      if (as === 'calendar') { if (OP.chosen) takeAway({ dataset: { ics: OP.chosen } }); return ''; }
      return opShare();
    },
    mountWidget: opMountWidget,
    lastShown: () => OP.lastShown,
  };
}

// ---- DISCOVER-1: "where should I go?" (docs/specs/discover.md) -------------------------------------
// The chat's discover tool sends ideas (places checked by code, every number code's). They sit on the first page
// as versions: tiles, then Side by side. A tile or "Plan this →" is the pick: the page reads the trip with that
// place, and today's flow goes on (the trip check, then one yes before the paid search). Kept in Your trips.
const DS = { ideas: null, board: false, closed: null }; // closed (COMPARE-2): the idea a × let go, for Undo
const DS_TAB_KEY = 'itinera.ideas.on';

/** DEMO-1: their home, from the store or the chat (home_city); kept in this browser too. keep: also saved (the server already did for the chat). */
const OP_HOME_KEY = 'itinera.home';
function opSetHome(h, keep) {
  if (!h || typeof h !== 'object' || !/^[a-z0-9_]{2,40}$/.test(String(h.city || ''))) return;
  OP.home = { city: h.city, name: typeof h.name === 'string' && h.name ? h.name.slice(0, 60) : cityName(h.city) };
  try { localStorage.setItem(OP_HOME_KEY, JSON.stringify(OP.home)); } catch { /* the tab keeps it */ }
  if (keep && BACKEND.savePrefs) Promise.resolve().then(() => BACKEND.savePrefs({ home: OP.home })).catch(() => {});
  if (DS.ideas && DS.ideas.from && DS.ideas.from.key === OP.home.city && !DS.ideas.from.said) { DS.ideas = { ...DS.ideas, from: { ...DS.ideas.from, said: true } }; dsKeep(); dsDraw(); }
}
function opForgetHome() { OP.home = null; try { localStorage.removeItem(OP_HOME_KEY); } catch { /* nothing kept */ } }
function opHomeKept() {
  if (OP.home) return OP.home;
  try { const h = JSON.parse(localStorage.getItem(OP_HOME_KEY) || 'null'); if (h && /^[a-z0-9_]{2,40}$/.test(String(h.city || ''))) OP.home = { city: h.city, name: String(h.name || h.city).slice(0, 60) }; } catch { /* none kept */ }
  return OP.home;
}

// ---- PROFILE-1: "What Itinera knows about you" (docs/specs/profile.md) --------------------------------
// Owner-only, kept in prefs_<user> (lib/prefs.ts). Asked once in the chat after the first trip's plans (≤ 3 questions,
// each with Skip); learned with a yes (≤ 1 "Remember …?" a trip); never saved without a tap or a typed yes. The trip's
// words always win; the profile ranks Recommended (rank.js) and answers what the trip's words left open.
const PF = { profile: null, loaded: false, settled: false, used: [], q: null, offer: null, editing: '', asking: false, note: '', rankRun: undefined, rankWith: null };
const pfToday = () => new Date().toISOString().slice(0, 10);
/** Is the profile page on screen (a store answer may land after the page is gone: tests restore the DOM). */
const pfOnPage = () => typeof location !== 'undefined' && parseRoute(location.hash || '#/').name === 'profile';

/** The prefs the store sent (or null when there is no signed-in traveler: no profile then). */
function pfTake(saved) {
  PF.settled = true;
  PF.loaded = Boolean(saved) && Boolean(BACKEND.saveProfile);
  PF.profile = saved ? cleanProfile(saved.profile) : null;
  if (pfOnPage()) renderProfile();
}
/** After a chat change they said yes to: read it again (the server already kept it). */
function pfReload() {
  if (!BACKEND.prefs) return;
  Promise.resolve(BACKEND.prefs()).then((p) => {
    if (!p) return;
    if (p.home) opSetHome(p.home, false); else opForgetHome();
    pfTake(p);
  }).catch(() => {});
}
/** One tap: applied here at once (the same pure code), then kept by the server (its answer wins). */
function pfSaveOp(op) {
  if (!PF.loaded) return;
  PF.profile = profileOp(PF.profile, op, pfToday());
  Promise.resolve(BACKEND.saveProfile(op)).then((r) => { if (r && r.profile !== undefined) { PF.profile = cleanProfile(r.profile); if (pfOnPage()) renderProfile(); } }).catch(() => {});
}
/** The profile this trip ranks with: taken when its results are first drawn, so answers given now apply from the next search. */
function pfRankWith() {
  // Until the store has answered (a trip link opened cold, usually slower than this one read), nothing is taken yet.
  if (!PF.settled && BACKEND && BACKEND.saveProfile) return null;
  if (PF.rankRun !== S.runId) { PF.rankRun = S.runId; PF.rankWith = PF.profile; }
  return PF.rankWith && profileRank(PF.rankWith) ? PF.rankWith : null;
}
/** "Ranked for you: rating, then location · change", once above the step's cards. */
function pfRankedNote(kind) {
  const t = rankedForText(profileRank(pfRankWith()), kind);
  return t ? `<p class="small ash mrankfor">${esc(t)} · <a class="ul" href="#/profile">change</a></p>` : '';
}
/** The trip's words left these open: the saved profile answers them, shown "from your profile" (AC6). */
function pfApplyToTrip() {
  PF.used = [];
  if (!S.brief || !PF.profile) return;
  const r = applyProfile(S.brief, PF.profile, { setBriefField, answerAiQuestion, places: DATA.places });
  S.brief = r.brief;
  PF.used = r.used;
  if (r.used.includes('stops')) OP.aiDone.push('stops');
  if (r.used.includes('party')) opMarkAnswered(['travelers']);
  if (r.used.includes('home')) opMarkAnswered(['origin']);
}
const PF_CHIP = { home: 'route', party: 'travelers' };
/** The summary with the profile's answers marked, and the trip's own words over the profile said once (AC5). */
function pfSummary(items) {
  if (!PF.profile) return items;
  const out = items.map((x) => (PF.used.some((k) => PF_CHIP[k] === x.id) ? { ...x, text: `${x.text} · from your profile` } : x));
  for (const k of PF.used) if (!PF_CHIP[k]) out.push({ id: `profile:${k}`, text: `${fieldText(k, profileValue(PF.profile, k), DATA.places)} · from your profile`, state: 'set' });
  profileOverrides(S.brief, PF.profile).forEach((t, i) => out.push({ id: `profile:over${i}`, text: t, state: 'set' }));
  return out;
}
/** The traveler chose a plan: its flight's stops and cabin count toward "Remember …?" (code counts the last 3 trips). */
function pfNotePick(plan) {
  if (!PF.loaded || !plan || !S.runId) return;
  const fl = (Array.isArray(plan.flights) ? plan.flights : [plan.flight]).filter(Boolean);
  if (!fl.length) return;
  const tg = S.brief && S.brief.toggles && S.brief.toggles.nonstop_only;
  const answeredNonstop = Boolean(tg && tg.on && tg.mark === 'set' && tg.strength !== 'soft');
  const stops = answeredNonstop ? 0 : Math.max(...fl.map((f) => (Number.isInteger(f.stops_max) ? f.stops_max : 0)));
  pfSaveOp({ pick: { run: S.runId, stops, cabin: fl[0].cabin || baseCabin(S.brief) } });
}
/** After the plans land: the first trip's ≤ 3 questions, else at most one "Remember …?". No model call (AC10). */
function opProfileAfterPlans() {
  if (!ONE || !PF.loaded || !S.result || !S.runId || !(S.result.plans || []).length || !S.brief) return;
  const b = S.brief;
  const t = b.travelers || {};
  const party = Number.isInteger(t.adults) && !(t.children || []).some((a) => a === null) ? { adults: t.adults, children: t.children || [] } : null;
  const home = !opHomeKept() && b.origin && b.origin.value ? { city: b.origin.value, name: cityName(b.origin.value) } : null;
  const qs = profileQuestions(PF.profile, { party, home }, DATA.places);
  if (qs.length) {
    // PROFILE-2: a calm dialog once, right after the first plans land (never again: asked is kept at once).
    PF.q = { qs, i: 0, answers: {}, opener: typeof document !== 'undefined' ? document.activeElement : null };
    pfSaveOp({ asked: true });
    opProfileDialog();
    return;
  }
  const prop = learnProposal(PF.profile, S.runId);
  if (!prop) return;
  pfSaveOp({ offered: S.runId });
  PF.offer = prop;
  // Kept for a typed yes too: the turn carries its confirmation, so "yes" in words reaches the chat's profile tool.
  Promise.resolve(BACKEND.saveProfile({ offer: { key: prop.key, value: prop.value } })).catch(() => null)
    .then((r) => askSay(prop.text, { widget: 'remember', ...(r && r.confirm ? { confirm: r.confirm } : {}) }));
}
/** PROFILE-1's questions in the chat (a thread kept from before PROFILE-2 may still name the widget): now the dialog. */
function opProfileQWidget(box) {
  if (box) box.remove();
}

/**
 * PROFILE-2 (Kamal: "the profile question is silently in the chat. What about a pop-up?"): the first-time questions
 * (priorities, usual party, home airport) as one modal dialog: one question a step with "1 of 3", Next, Done saves
 * (one set and one skip, after the tap), Skip leaves a question, Close or Esc skips the rest. Focus stays inside
 * (a modal dialog, and Tab wraps), and goes back where it was. The chat says one line after.
 */
function opProfileDialog() {
  const st = PF.q;
  if (!st || !st.qs[st.i] || typeof document === 'undefined') return;
  let dlg = opById('pfDlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'pfDlg';
    dlg.className = 'pdlg pfdlg';
    dlg.setAttribute('aria-labelledby', 'pfDlgTitle');
    dlg.setAttribute('aria-describedby', 'pfDlgQ');
    document.body.appendChild(dlg);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); pfDialogEnd(false); });
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); pfDialogEnd(false); return; }
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((x) => !(x.type === 'radio' && !x.checked && dlg.querySelector(`input[name="${x.name}"]:checked`)));
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    dlg.addEventListener('click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('[data-pfd], [data-pfdrank], [data-pfdyes]') : null;
      if (!t || !PF.q) return;
      const s = PF.q;
      const q = s.qs[s.i];
      if (t.hasAttribute('data-pfdrank')) {
        const v = t.getAttribute('data-pfdrank');
        const now = Array.isArray(s.answers[q.key]) ? s.answers[q.key] : [];
        s.answers[q.key] = now.includes(v) ? now.filter((x) => x !== v) : [...now, v];
        pfDialogDraw(`[data-pfdrank="${v}"]`);
      } else if (t.hasAttribute('data-pfdyes')) {
        s.answers[q.key] = t.getAttribute('data-pfdyes');
        pfDialogDraw(`[data-pfdyes="${s.answers[q.key]}"]`);
      } else {
        const a = t.getAttribute('data-pfd');
        if (a === 'close') pfDialogEnd(false);
        else if (a === 'skip') { delete s.answers[q.key]; pfDialogStep(); }
        else if (a === 'next' && !t.disabled) pfDialogStep();
      }
    });
  }
  pfDialogDraw();
  if (!dlg.open) dlg.showModal();
  const first = dlg.querySelector('[data-pfdrank], [data-pfdyes]');
  if (first) first.focus();
}
/** Draw the step on screen; focus back on the control just used (it is drawn again). */
function pfDialogDraw(focusSel) {
  const dlg = opById('pfDlg');
  const st = PF.q;
  if (!dlg || !st) return;
  const q = st.qs[st.i];
  dlg.innerHTML = profileDialogHtml({ i: st.i, n: st.qs.length, intro: PROFILE_INTRO[st.qs.length], q, answer: st.answers[q.key] });
  const f = focusSel && dlg.querySelector(focusSel);
  if (f) f.focus();
}
/** The next question, or Done on the last. */
function pfDialogStep() {
  const st = PF.q;
  if (!st) return;
  st.i += 1;
  if (st.qs[st.i]) { pfDialogDraw(); const f = opById('pfDlg').querySelector('[data-pfdrank], [data-pfdyes]'); if (f) f.focus(); return; }
  pfDialogEnd(true);
}
/** Done (save the answers, skip the rest) or closed (skip them all): the dialog goes, the chat says one line. */
function pfDialogEnd(done) {
  const st = PF.q;
  if (!st) return;
  PF.q = null;
  const set = {};
  const skip = [];
  for (const q of st.qs) {
    const a = done ? st.answers[q.key] : undefined;
    if (q.kind === 'order' && Array.isArray(a) && a.length) set[q.key] = a;
    else if (q.kind !== 'order' && a === 'yes') set[q.key] = q.value;
    else skip.push(q.key);
  }
  // One write (two at once could race on the server's read-modify-write).
  pfSaveOp({ ...(Object.keys(set).length ? { set, src: 'asked' } : {}), ...(skip.length ? { skip } : {}) });
  if (set.home && set.home[0]) opSetHome(set.home[0], false); // the server keeps it as the stored home too
  const dlg = opById('pfDlg');
  if (dlg) { try { dlg.close(); } catch { /* gone */ } dlg.remove(); }
  const back = st.opener && st.opener.isConnected !== false && st.opener.focus ? st.opener : null;
  if (back) back.focus();
  askSay(Object.keys(set).length ? PROFILE_COPY.saved : PROFILE_COPY.skipped);
}
function opRememberWidget(box) {
  const p = PF.offer;
  if (!box) return;
  if (!p) { box.remove(); return; }
  box.innerHTML = rememberHtml();
  const said = { yes: 'Remember', later: 'Not now', never: "Don't ask" };
  box.querySelectorAll('[data-pfrem]').forEach((el) => el.addEventListener('click', () => {
    const a = el.getAttribute('data-pfrem');
    if (a === 'yes') pfSaveOp({ set: { [p.key]: p.value }, src: 'confirmed' });
    else if (a === 'later') pfSaveOp({ later: p.key });
    else pfSaveOp({ no_ask: p.key });
    PF.offer = null;
    askEndWidget('remember');
    askEcho(said[a]);
    if (a === 'yes') askSay(PROFILE_COPY.saved);
  }));
}

/** The one calm page: see, change, forget, download, forget everything (AC7, AC9). */
function renderProfile() {
  const el = app();
  if (!el) return;
  if (!PF.loaded) { el.innerHTML = `<div class="static profile"><h2 tabindex="-1">${esc(PROFILE_COPY.title)}</h2><p class="lede">${esc(PROFILE_COPY.signedOut)}</p></div>`; return; }
  el.innerHTML = profilePageHtml(PF.profile, { home: opHomeKept(), places: DATA.places, editing: PF.editing, asking: PF.asking, note: PF.note });
  const on = (sel, fn) => el.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b)));
  const again = (focus) => { renderProfile(); const f = focus && el.querySelector(focus); if (f) f.focus(); };
  on('[data-pfchange]', (b) => { PF.editing = b.getAttribute('data-pfchange'); PF.note = ''; PF.asking = false; again(`[data-pfrow="${PF.editing}"] .pfedit input, [data-pfrow="${PF.editing}"] .pfedit select, [data-pfrow="${PF.editing}"] .pfedit textarea, [data-pfrow="${PF.editing}"] .pfedit button`); });
  on('[data-pfcancel]', () => { const k = PF.editing; PF.editing = ''; again(`[data-pfchange="${k}"]`); });
  on('[data-pfrank]', (b) => {
    const box = b.closest('.pforder');
    const v = b.getAttribute('data-pfrank');
    const order = (box.getAttribute('data-order') || '').split(',').filter(Boolean);
    const next = order.includes(v) ? order.filter((x) => x !== v) : [...order, v];
    box.setAttribute('data-order', next.join(','));
    box.querySelectorAll('[data-pfrank]').forEach((x) => { const i = next.indexOf(x.getAttribute('data-pfrank')); x.classList.toggle('on', i >= 0); x.setAttribute('aria-pressed', String(i >= 0)); x.querySelector('.pfnum').textContent = i >= 0 ? String(i + 1) : ''; });
  });
  on('[data-pfsave]', (b) => {
    const key = b.getAttribute('data-pfsave');
    const f = profileField(key);
    const row = el.querySelector(`[data-pfrow="${key}"]`);
    const v = f && row ? readEditor(f, row, DATA.places) : null;
    if (v === null) { pfSaveOp({ forget: [key] }); if (key === 'home') opForgetHome(); } else {
      pfSaveOp({ set: { [key]: v }, src: 'confirmed' });
      if (key === 'home') opSetHome(v[0], false); // the server keeps field 1's first airport as the stored home
    }
    PF.editing = ''; PF.note = `${f ? f.label : 'It'} saved.`;
    again(`[data-pfchange="${key}"]`);
  });
  on('[data-pfforget]', (b) => {
    const key = b.getAttribute('data-pfforget');
    pfSaveOp({ forget: [key] });
    if (key === 'home') opForgetHome();
    PF.note = `${(profileField(key) || {}).label || 'It'}: forgotten.`;
    again(`[data-pfchange="${key}"]`);
  });
  on('[data-pfall]', (b) => {
    const a = b.getAttribute('data-pfall');
    if (a === 'ask') { PF.asking = true; again('[data-pfall="keep"]'); return; }
    if (a === 'keep') { PF.asking = false; again('[data-pfall="ask"]'); return; }
    Promise.resolve(BACKEND.saveProfile({ forget_all: true })).catch(() => null);
    PF.profile = null; PF.asking = false; PF.note = PROFILE_COPY.forgotten;
    opForgetHome();
    again('h2');
  });
}

/** Where they fly from: their stored home (never asked), else their last trip's (the next discovery assumes it, and asks "From Seattle?"). */
function dsHome() {
  const kept = opHomeKept();
  if (kept) return { city: kept.city, name: kept.name, saved: true };
  try {
    for (const t of readTrips(myTripsStore())) {
      if (t.ideas) continue;
      if (t.from && DATA.places.cities[t.from]) return { city: t.from, name: cityName(t.from) };
      const m = /^(.+?) → /.exec(t.title || '');
      const hit = m ? Object.entries(DATA.places.cities).find(([, c]) => c.name === m[1]) : null;
      if (hit) return { city: hit[0], name: hit[1].name };
    }
  } catch { /* no saved trips: the chat asks where from */ }
  return null;
}
function dsTabSet(id) { try { if (id) sessionStorage.setItem(DS_TAB_KEY, id); else sessionStorage.removeItem(DS_TAB_KEY); } catch { /* blocked storage */ } }
function dsClear() { DS.ideas = null; DS.board = false; DS.closed = null; dsTabSet(''); }
function dsKeep() {
  if (!DS.ideas) return;
  try { recordTrip(myTripsStore(), ideasEntry(DS.ideas)); } catch { /* a convenience */ }
  dsTabSet(DS.ideas.id);
}
function dsOpenKept(id) {
  try { const t = readTrips(myTripsStore()).find((x) => x.run_id === id && x.ideas); if (t) { DS.ideas = t.ideas; DS.board = false; dsTabSet(id); return true; } } catch { /* blocked storage */ }
  return false;
}
function dsRestore() {
  const h = location.hash || '#/';
  if (h !== '#/' && h !== '') return;
  let id = '';
  try { id = sessionStorage.getItem(DS_TAB_KEY) || ''; } catch { id = ''; }
  if (id) dsOpenKept(id);
}

function dsDraw() {
  const box = opById('sec-ideas');
  if (!box) return;
  const empty = opState() === 'empty';
  if (!empty || !DS.ideas) { box.hidden = true; box.innerHTML = ''; document.body.classList.remove('opideas'); return; }
  const focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : '';
  box.hidden = false;
  box.className = DS.board ? 'opvers opideas vsboard' : 'opvers opideas';
  box.innerHTML = (DS.board ? ideasBoardHtml(DS.ideas, esc) : ideasStripHtml(DS.ideas, esc)) + ideasClosedHtml(DS.closed, esc);
  document.body.classList.add('opideas');
  if (focus) { const el = opById(focus === 'dsBoard' ? 'dsClose' : focus === 'dsClose' ? 'dsBoard' : focus); if (el) el.focus({ preventScroll: true }); }
}

/** COMPARE-2: an idea's × (free, 0 calls): it leaves the board, the board folds at one, focus lands on Undo. */
function dsCloseOne(id) {
  const r = closeIdea(DS.ideas, id);
  if (!r) return;
  DS.ideas = r.ideas;
  if (DS.ideas.cards.length < 2) DS.board = false;
  DS.closed = { name: r.card.name, card: r.card, i: r.i, id: DS.ideas.id };
  dsKeep();
  dsDraw();
  announce(`${IDEAS_COPY.closed(r.card.name)}. ${IDEAS_COPY.undo} is next to it.`);
  const u = opById('dsUndo');
  if (u) u.focus({ preventScroll: true });
}
/** Undo: the idea back in its place (its tile focused). */
function dsUndoClose() {
  const c = DS.closed;
  DS.closed = null;
  if (!c || !DS.ideas || DS.ideas.id !== c.id || DS.ideas.cards.some((x) => x.id === c.card.id)) { dsDraw(); return; }
  const cards = [...DS.ideas.cards];
  cards.splice(Math.min(c.i, cards.length), 0, c.card);
  DS.ideas = { ...DS.ideas, cards };
  dsKeep();
  dsDraw();
  announce(`${c.name} is back.`);
  const t = document.querySelector(`#sec-ideas [data-dpick="${CSS.escape(c.card.id)}"]`);
  if (t) t.focus({ preventScroll: true });
}

/** The tool's ideas: a first round replaces what was shown, "others?" joins it (the dropped ones go). */
function dsTake(raw) {
  // Live fix (rev 00218): "yes, from seattle" only updates the ideas (the home, and code's travel lines for another one).
  if (raw && raw.from_only) { const was = DS.ideas; const n = homeIdeas(was, raw); if (!n) return {}; DS.ideas = n; dsKeep(); dsDraw(); return { undo: () => { DS.ideas = was; dsKeep(); dsDraw(); } }; }
  const next = cleanIdeas(raw);
  if (!next) return {};
  const ideas = raw.more ? mergeIdeas(DS.ideas, { ...next, drop: Array.isArray(raw.drop) ? raw.drop : [] }) : next;
  const was = DS.ideas;
  if (opState() !== 'empty') opStartOver({ quiet: true }); // a trip on the page stays in Your trips (COMPARE-2: only a new trip they asked for comes here)
  DS.ideas = ideas;
  DS.closed = null;
  if (ideas.cards.length < 2) DS.board = false;
  dsKeep();
  dsDraw();
  announce(`${ideas.cards.length} ideas: ${ideas.cards.map((c) => c.name).join(', ')}.`);
  return { undo: () => { DS.ideas = was; dsKeep(); if (!was) dsTabSet(''); dsDraw(); } };
}

/** The pick: the brief is read from their words with the place filled in; the search waits for their yes. */
function dsPick(id, o = {}) {
  const ideas = DS.ideas;
  const card = ideas && ideas.cards.find((c) => c.id === id);
  if (!card) return;
  const text = pickText(ideas, card);
  dsClear();
  if (opState() !== 'empty') opStartOver({ quiet: true }); // the trip check's where-to: the idea is the trip now
  if (!o.quiet) askSay(`Planning ${card.name}, ${card.country_name || card.country}. I'll check the trip with you; nothing is searched until you say yes.`);
  opStartTrip(text, false, DATA.places.cities[card.key] ? [card.key] : []);
}

function dsOnClick(e) {
  const el = e.target && e.target.closest ? e.target.closest('[data-dclose], #dsUndo, [data-dpick], #dsBoard, #dsClose, #dsFrom, [data-dopen], #dsSample') : null;
  if (!el) return;
  e.preventDefault();
  // COMPARE-2: an idea's × and its Undo (free).
  if (el.dataset.dclose) { dsCloseOne(el.dataset.dclose); return; }
  if (el.id === 'dsUndo') { dsUndoClose(); return; }
  if (DS.closed) DS.closed = null; // anything else on the board: the close is behind them
  // DEMO-1: the sample board (a recorded discovery), side by side, 0 calls.
  if (el.id === 'dsSample') { const d = guestDemo(); const ideas = d && d.ideas ? cleanIdeas(d.ideas) : null; if (!ideas) return; opStartOver({ quiet: true }); DS.ideas = ideas; DS.board = ideas.cards.length > 1; dsKeep(); dsDraw(); announce(`Sample ideas: ${ideas.cards.map((c) => c.name).join(', ')}.`); return; }
  // Your trips: the ideas open on a fresh first page (a trip being planned stays in Your trips), 0 calls.
  if (el.dataset.dopen) { const id = el.dataset.dopen; opStartOver({ quiet: true }); if (dsOpenKept(id)) dsDraw(); return; }
  if (el.dataset.dpick) { dsPick(el.dataset.dpick); return; }
  if (el.id === 'dsBoard' || el.id === 'dsClose') { DS.board = el.id === 'dsBoard'; dsDraw(); return; }
  const box = opById('askIn');
  if (!box || el.id !== 'dsFrom') return;
  box.value = IDEAS_COPY.changeWords; box.focus(); try { box.setSelectionRange(box.value.length, box.value.length); } catch { /* not a text box */ }
}

function startOnePage() {
  document.documentElement.dataset.onePage = 'true';
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', updateSwipeHint);
  window.addEventListener('resize', opPinOffset);
  wireShare(); // the Plan page's Share menu (copy link, calendar, print) works on the one page's plan too
  document.addEventListener('click', opOnChoose); // Kamal, round 3: the "Choose …" buttons on the cards
  document.addEventListener('click', opOnHome); // Kamal (Home): the mark and Home, one fresh start in every state
  document.addEventListener('click', opOnStar); // STAR-1: a star on a card, in its details or in Your trips
  document.addEventListener('click', dsOnClick); // DISCOVER-1: the ideas board, its pick, and its row in Your trips
  dsRestore(); // a reload on the first page: the ideas on it come back from the tab (0 calls)
  // UX-2 follow-up: "Try again →" when a provider failed: the same trip searched once more (the traveler's own tap).
  document.addEventListener('click', (e) => { const b = e.target && e.target.closest ? e.target.closest('[data-opretry]') : null; if (b && S.result && S.brief) { e.preventDefault(); opAskHooks().searchWith([], 'Try again', true); } });
  document.addEventListener('click', limitAct); // roadmap #6: a designed state's one action
  // NOAIR-3: after a flight search that failed, the nearest big airport instead (flights only; hotels stay in the place).
  document.addEventListener('click', (e) => { const b = e.target && e.target.closest ? e.target.closest('[data-opalt]') : null; if (b && S.result && S.brief) { e.preventDefault(); opSearchAltAirport(b.getAttribute('data-opalt')); } });
  // Compare plans (#97): Esc folds the board back to the version on screen (not while typing in the chat).
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && VS.board && !e.defaultPrevented && !(e.target && e.target.closest && e.target.closest('#askPanel, .opcompose'))) { e.preventDefault(); vsCloseBoard(); } });
  wireShareMenu();
  opShell();
  opThemeSwitch(); // Kamal, round 6 (5)
  // A reload before the first search: the draft trip (its answers included) comes back from the tab.
  const h = location.hash || '#/';
  const draft = (h === '#/' || h === '#/trip' || h === '') && !S.brief && opLoadDraft();
  opLoadPrev(); // a trip "start over" left: "go back to my results" still works after a reload (from the store)
  opGateBackend(); // the chat's presses never start a paid call without the traveler's yes
  hpLoad(); // Roadmap Now #2: Home's "where to" picks for the month (cached on the server: no call per page load)
  startAskOnePage({ backend: BACKEND, hooks: opAskHooks() });
  route();
  // Roadmap 8: /sample#/ideas (the front door's second sample) opens the sample ideas, as "Or try a sample" does.
  if (opVisitor() && /^#\/ideas\/?$/.test(location.hash)) { const b = opById('dsSample'); if (b) b.click(); }
  if (draft && draft.searching) opAfterReload(draft.run);
  else if (draft) {
    const q = opOpenQuestions(S.brief)[0] || null;
    OP.asking = q;
    if (q) opAskQuestion(q, q.text); else opAfterBrief();
  }
  opLoadTheme();
  opLoadStars(); // STAR-1
}

/** Tests only: start the one page in the `document` the test installed (state merged into S). */
export function onePageTestStart(env, hash, state = {}) {
  DATA = env.data;
  BACKEND = env.backend;
  ONE = true;
  Object.assign(HP, { places: null, loading: null });
  S.config = DATA.config;
  S.sample = BACKEND.sample;
  Object.assign(OP, { harvesting: false, reading: false, asking: null, asked: [], aiDone: [], answers: [], autoKey: '', chosen: null, arr: null, arrKey: '', present: [], filters: null, lastShown: null, answered: [], theme: 'classic', ready: false, offered: '', prev: null, left: null, trail: [], opening: null, landing: null, was: '', routed: null, carry: null, keepRefs: new Set(), promise: false, seenBy: new Map(), seenSeed: null, homeNote: '' });
  Object.assign(TRIPS_UI, { sel: [], token: 0, confirmClear: false });
  vsReset(null); Object.assign(VS, { running: 0, asked: new Set(), flips: 0 }); // compare plans: a fresh page has no versions
  Object.assign(STARS, { list: [], loaded: false }); // STAR-1: a fresh page reads the traveler's stars again
  Object.assign(PF, { profile: null, loaded: false, settled: false, used: [], q: null, offer: null, editing: '', asking: false, note: '', rankRun: undefined, rankWith: null }); // PROFILE-1: read again
  Object.assign(S, { swaps: {}, bookOpen: false, routeName: null, result: null, brief: null, runId: null, searchState: 'idle', text: '', relaxed: [], undo: [], progress: {} }, state);
  location.hash = hash;
  startOnePage();
  return { S, OP };
}

// ---- Compare plans, phase 1: versions of a trip (decision #97, docs/specs/compare-plans.md) ------------
// The one-trip steps stay the default view. With 2+ versions the page gains exactly two controls: the tiles
// (one radio group: arrows move, Enter or a click chooses) and one text control, Side by side / Close. The
// board is the tiles unfolded: one column per version, aligned rows, code's figures (src/ui/versions.js).
// Versions start in the chat (a proposal, then a typed yes: each is a normal search, at most 2 at once);
// switching is from memory or the store (0 provider calls) and keeps the picks that still fit.

const VS = { trip: null, list: [], runs: new Map(), on: null, board: false, rows: null, queue: [], running: 0, kept: null, n: 0, boardFrom: '', boardPushed: false, loaded: '', asked: new Set(), saveTimer: 0 };
const VS_STAGE = { flights: 'Checking flights…', stays: 'Checking hotels…', plans: 'Building plans…', live_check: 'Checking flights…' };
const vsRun0 = (v) => v && v.run && VS.runs.get(v.run);
const vsById = (id) => VS.list.find((v) => v.id === id) || null;
// CABIN-2: a cabin version shares its trip's run (same dates and hotels), so it is never the one on screen.
const vsOnScreen = () => VS.list.find((v) => v.run && v.run === S.runId && !v.cabin) || null;

function vsReset(trip) {
  if (VS.saveTimer) clearTimeout(VS.saveTimer);
  Object.assign(VS, { trip, list: [], runs: new Map(), on: null, board: false, rows: null, queue: [], kept: null, n: 0, p: 0, saved: false, boardFrom: '', boardPushed: false, loaded: '', saveTimer: 0, closed: null });
}

/** The trip on screen, kept in memory (its picks and place too), so switching back is instant and free. */
function vsKeep() {
  if (!S.runId || !S.result) return;
  const was = VS.runs.get(S.runId) || {};
  VS.runs.set(S.runId, { ...was, result: S.result, brief: S.brief, checkedAt: S.checkedAt, sample: S.sample, relaxations: S.relaxed || [], text: S.text, priceChange: S.priceChange, nearby: S.nearby, reopened: S.reopened, ratingOpen: S.ratingOpen, mix: S.mix && S.mix.for === S.result ? S.mix : was.mix || null, lazy: was.lazy ?? (S.lazyLayout === true) });
}

/** Which trip the run on screen belongs to; a new trip (another search, start over) starts its own versions. */
function vsSync() {
  if (!S.runId || !S.result) return;
  const mine = vsOnScreen();
  if (mine) { VS.on = mine.id; vsKeep(); return; }
  const trip = S.versionOf || S.runId;
  if (VS.trip !== trip) { vsReset(trip); vsKeep(); vsLoad(trip); return; }
  vsKeep();
}

/** The trip's versions from the store (its owner only): a reopened trip draws its strip; a shared link has none. */
function vsLoad(trip) {
  if (!BACKEND || typeof BACKEND.loadVersions !== 'function' || VS.loaded === trip) return;
  VS.loaded = trip;
  // A reopened trip read its versions beside its run (vsPreload): drawn with the trip, so nothing shifts when they come.
  const pre = VS.pre && VS.pre.trip === trip ? VS.pre.r : null;
  VS.pre = null;
  if (pre) { vsTake(trip, pre); return; }
  Promise.resolve().then(() => BACKEND.loadVersions(trip)).then((r) => vsTake(trip, r)).catch(() => {});
}

/** A trip opening from the store: its versions record is read before the trip is drawn (at most 1.5 s). */
async function vsPreload(trip) {
  if (!trip || !BACKEND || typeof BACKEND.loadVersions !== 'function' || (VS.trip === trip && VS.list.length)) return;
  let t = 0;
  let r = null;
  try { r = await Promise.race([Promise.resolve().then(() => BACKEND.loadVersions(trip)), new Promise((res) => { t = setTimeout(() => res(null), 1500); })]); } catch { r = null; }
  clearTimeout(t);
  if (r) VS.pre = { trip, r };
}

/** The record read: the trip's versions (a version still searching after a reload is picked up by its run). */
function vsTake(trip, r) {
  if (VS.trip !== trip || !r || !r.ok || !Array.isArray(r.versions) || r.versions.length < 2 || VS.list.length) return;
  VS.list = r.versions.map((v) => ({ ...v, brief: null }));
  VS.saved = true;
  VS.n = Math.max(0, ...VS.list.map((v) => Number(String(v.id).slice(1)) || 0));
  const on = vsOnScreen();
  VS.on = on ? on.id : null;
  for (const v of VS.list) if (v.state === 'searching') { if (v.run && BACKEND.resume) vsResume(v); else v.state = 'failed'; }
  if (parseRoute(location.hash || '#/').compare && VS.list.length > 1 && on) VS.board = true;
  vsDraw();
  vsWarmCabins(); // CABIN-2: a cabin version's fares from the 3 h copy, never a new call
  vsFetchRuns();
}

/** The other versions' saved results (store reads only), for their figures and the board. */
function vsFetchRuns() {
  for (const v of VS.list) {
    if (!v.run || VS.runs.has(v.run) || v.state !== 'landed' || !BACKEND.loadRun) continue;
    const trip = VS.trip;
    Promise.resolve().then(() => BACKEND.loadRun(v.run)).then((r) => {
      if (VS.trip !== trip || !r || !r.ok || VS.runs.has(v.run)) return;
      VS.runs.set(v.run, vsFromRun(r.run));
      v.brief = r.run.brief;
      vsDraw();
    }).catch(() => {});
  }
}
const vsFromRun = (run) => ({ result: run.result, brief: run.brief, checkedAt: run.checked_at, sample: run.sample, relaxations: run.relaxations || [], text: run.text || '', priceChange: run.price_change || null, reopened: true, ratingOpen: run.rating_open === true, lazy: run.lazy_layout === true, mix: null });

/** The picks on screen: the chosen plan's parts, else the step's picks. */
function vsPicksNow() {
  const r = S.result;
  if (!r || !(r.plans || []).length) return null;
  try {
    if (OP.chosen) {
      const p = currentPlan(OP.chosen);
      if (p) return { flights: (Array.isArray(p.flights) ? p.flights : [p.flight]).filter(Boolean), stays: (Array.isArray(p.stays) ? p.stays : [p.stay]).filter(Boolean) };
    }
    const st = mixState();
    if (r.multi) return { flights: st.m.legs.map((l, i) => legAll(l).find((f) => f.id === st.f[i])).filter(Boolean), stays: st.s.map((id) => stayById(st, id)).filter(Boolean) };
    return { flights: [cabinAll(st).find((f) => f.id === st.f)].filter(Boolean), stays: [stayById(st, st.s)].filter(Boolean) };
  } catch { return null; }
}

/** Each version with its plan for the picks on screen (the one on screen: its own picks). */
function vsModels() {
  const picks = vsPicksNow();
  return VS.list.map((v) => {
    const d = vsRun0(v);
    // CABIN-2: a cabin version is its trip with that cabin's flights (its hotels kept), while its trip is on screen.
    // UX-3 (H11): built from the picks on screen flight by flight; a flight with none in that cabin keeps its own.
    if (v.cabin) {
      const cp = v.run === S.runId && v.state === 'landed' ? cabinPlanOf(v.cabin, picks) : null;
      return { ...v, on: false, plan: cp, brief: S.brief || v.brief, checkedAt: cp ? cp.checkedAt || S.checkedAt : null };
    }
    const on = v.run === S.runId;
    // UX-3 (H11): the version on screen is exactly the page's picks (its cabins and the bar's total).
    const plan = d && d.result && v.state === 'landed' ? versionPlan(on ? S.result : d.result, on ? S.brief : d.brief, picks, { exact: on, onBrief: S.brief }) : null;
    return { ...v, on, plan, brief: (on ? S.brief : d && d.brief) || v.brief || vsBriefOf(v), checkedAt: on ? S.checkedAt : d && d.checkedAt };
  });
}
/** A version whose run isn't loaded yet: its dates and place from the record. */
function vsBriefOf(v) {
  const b = S.brief ? JSON.parse(JSON.stringify(S.brief)) : null;
  if (!b) return null;
  if (v.start && v.end) b.dates = { ...(b.dates || {}), start: v.start, end: v.end, nights: nightsBetween(v.start, v.end) };
  if (v.dest && /^[a-z0-9_]+$/.test(v.dest) && b.destination) b.destination = { ...b.destination, value: v.dest };
  return b;
}

const vsShown = () => VS.list.length >= 2 && Boolean(vsOnScreen()) && Boolean(S.result) && ['results', 'plan'].includes(opState());

/** The strip (folded) or the board (unfolded), drawn in place; a tile never changes size once drawn. */
function vsDraw() {
  vsSync();
  const box = opById('sec-versions');
  if (!box) return;
  const show = vsShown();
  if (!show) VS.board = false;
  const board = show && VS.board;
  document.body.classList.toggle('opboard', board);
  // While the board is open the steps, the plan and the total bar step aside (one decision at a time); Home stays.
  for (const id of ['opSecs', 'opBook']) { const el = opById(id); if (el) { if (board) el.setAttribute('data-vsaside', ''); else el.removeAttribute('data-vsaside'); } }
  const prog = opById('opProg');
  if (prog) { if (board) prog.hidden = true; else if (prog.hasAttribute('data-vsaside')) prog.hidden = false; if (board) prog.setAttribute('data-vsaside', ''); else prog.removeAttribute('data-vsaside'); }
  const book = opById('opBook');
  if (book && board) book.hidden = true;
  const secs = opById('opSecs');
  if (secs) secs.hidden = board;
  const closed = VS.closed && S.result && ['results', 'plan'].includes(opState()) ? vsClosedHtml() : '';
  if (!show && !closed) { box.hidden = true; box.innerHTML = ''; box.className = 'opvers'; return; }
  const focus = document.activeElement && box.contains(document.activeElement) ? (document.activeElement.dataset && document.activeElement.dataset.vtile) || document.activeElement.id : '';
  box.hidden = false;
  box.className = board ? 'opvers vsboard' : 'opvers';
  box.innerHTML = (show ? (board ? vsBoardHtml(vsModels()) : vsStripHtml(vsModels())) : '') + closed;
  vsWire(box);
  if (focus) { const el = box.querySelector(`[data-vtile="${focus}"]`) || opById(focus); if (el) el.focus({ preventScroll: true }); }
}

function vsTileAria(t) {
  return [t.label, t.sub, t.main, t.d ? `${t.d.replace('−', 'minus ').replace('+', 'plus ')}` : '', t.line, t.cabins && t.cabins !== t.line ? t.cabins : ''].filter(Boolean).join(', ');
}

/** UX-2 (L9): versions in date order (then by place), however they were added; the one on screen is marked, not moved. */
function vsInOrder(models) {
  const key = (m) => `${m.start || (m.brief && m.brief.dates && m.brief.dates.start) || '9999'}|${m.dest || ''}|${m.id}`;
  return [...models].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

function vsStripHtml(models) {
  models = vsInOrder(models);
  const onPlan = (models.find((m) => m.on) || {}).plan || null;
  const tiles = models.map((m) => {
    const t = tileModel({ ...m, total: m.total }, onPlan, { onBrief: S.brief, places: DATA.places });
    const off = m.state !== 'landed' && m.state !== 'failed';
    const retry = m.state === 'failed' && Boolean(m.brief);
    return `<div class="vtw">${vsCloseBtn(m, t.label)}<button type="button" role="radio" class="vtile${m.on ? ' on' : ''}${t.busy ? ' busy' : ''}${t.quiet ? ' quiet' : ''}" data-vtile="${esc(m.id)}" aria-checked="${m.on}" tabindex="${m.on ? 0 : -1}"${off || (m.state === 'failed' && !retry) ? ' aria-disabled="true"' : ''}${retry ? ' data-paid="a new search"' : ''}${t.cabins ? ` title="${esc(t.cabins)}"` : ''} aria-label="${esc(vsTileAria(t))}">`
      + `<span class="vlab">${esc(t.label)}</span><span class="vsub">${esc(t.sub || '')}</span>`
      + `<span class="vtot num${t.busy || t.quiet ? ' vtq' : ''}">${esc(t.main || '')}${t.d ? `<span class="vd${t.up ? ' up' : ''}">${esc(t.d)}</span>` : ''}</span>`
      + (t.busy ? '<span class="vprog" aria-hidden="true"></span>' : `<span class="vline">${esc(t.line || '')}</span>`)
      + '</button></div>';
  }).join('');
  return `<div class="vstrip"><div class="vtiles" role="radiogroup" aria-label="Versions of this trip">${tiles}</div><button type="button" class="vbtn" id="vsBoard" aria-expanded="false">${esc(VERSION_COPY.board)}</button></div>`;
}

function vsBoardHtml(models) {
  models = vsInOrder(models);
  const m = boardModel(models.map((x) => ({ id: x.id, label: x.label, sub: x.sub, on: x.on, state: x.state, plan: x.plan, brief: x.brief, checkedAt: x.checkedAt, ...(x.cabin ? { cabin: x.cabin } : {}) })), { places: DATA.places, now: Date.now(), order: VS.rows || [] });
  const n = m.cols.length;
  const heads = m.cols.map((c) => {
    const off = c.state !== 'landed';
    return `<div class="vhw">${vsCloseBtn(c, c.label)}<button type="button" role="radio" class="vhead${c.on ? ' on' : ''}" data-vtile="${esc(c.id)}" aria-checked="${c.on}" tabindex="${c.on ? 0 : -1}"${off ? ' aria-disabled="true"' : ''} aria-label="${esc([c.label, c.sub, c.basis].filter(Boolean).join(', '))}"><span class="vradio" aria-hidden="true"></span><span class="vlab">${esc(c.label)}</span><span class="vsub">${esc(c.sub || '')}</span><span class="vbasis">${esc(c.basis || '')}</span></button></div>`;
  }).join('');
  const rows = m.rows.map((r) => `<p class="vrl" id="vr-${esc(r.key)}">${esc(r.name)}</p>${r.cells.map((c, i) => `<div class="vc${c.same ? ' same' : ''}${c.none ? ' none' : ''}${r.key === 'total' ? ' vct' : ''}"><span class="sr">${esc(m.cols[i].label)}: </span><span class="vm num">${esc(c.main)}</span>${c.d ? `<span class="vd${c.up ? ' up' : ''} num">${esc(c.d)}</span>` : ''}${c.sub ? `<small class="num">${esc(c.sub)}</small>` : ''}${(c.best || []).length ? `<span class="vbest">${esc(c.best.join(' · '))}</span>` : ''}</div>`).join('')}`).join('');
  return `<div class="vbhead"><a class="ophome" id="vbHome" href="#/" data-ref="go:start" title="Back to the first page: a new trip">${OP_HOME_ICON}<span>Home</span></a><span class="vbvr" aria-hidden="true"></span><h2 class="vbttl" id="vbTitle" tabindex="-1">${esc(VERSION_COPY.board)} <span class="ash">· ${n} versions of this trip</span></h2><button type="button" class="vbtn" id="vsClose">${esc(VERSION_COPY.close)}</button></div>`
    + `<div class="vgrid vc${n}"><div class="vheads" role="radiogroup" aria-labelledby="vbTitle">${heads}</div>${rows}</div>`
    + (m.same.length ? `<p class="vsame">${esc(VERSION_COPY.sameIn)}: ${esc(m.same.join(' · '))}</p>` : '');
}

/**
 * SMALL-1 (Kamal: "a close (×) on each compared version to drop it, free, undoable"): one quiet × on each tile and
 * board column, a button of its own (Tab reaches it, Enter or Space presses it). The last version has none.
 */
// COMPARE-2: the last real version has none (a tile reserved at their yes is not one: it becomes a search a moment
// later, and has no × of its own while it waits).
const vsReal = () => VS.list.filter((v) => v.state !== 'proposed');
function vsCloseBtn(m, label) {
  if (vsReal().length < 2 || m.state === 'proposed') return '';
  const what = `${VERSION_COPY.closeOne}: ${label}${m.sub ? `, ${m.sub}` : ''}`;
  return `<button type="button" class="vx" data-vclose="${esc(m.id)}" aria-label="${esc(what)}" title="${esc(VERSION_COPY.closeOne)}"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>`;
}
/** The line a × leaves: what was closed, and Undo (the same version back in its place, 0 calls). */
function vsClosedHtml() {
  return `<p class="vclosed small" role="status"><span>${esc(VERSION_COPY.closed(VS.closed.label))}.</span> <button type="button" class="ul" id="vsUndo">${esc(VERSION_COPY.undo)}</button></p>`;
}
/** The × pressed: the version goes (vsDrop, free); the board folds when one is left; focus lands on Undo. */
function vsCloseOne(id) {
  const v = vsById(id);
  if (!v || v.state === 'proposed' || vsReal().length < 2) return null;
  const wasBoard = VS.board;
  const r = vsDrop([id]);
  if (!r) return null;
  if (wasBoard && !VS.board && /\/compare/.test(location.hash || '')) { VS.boardPushed = false; opReplace(OP.chosen ? planHash(S.runId, OP.chosen) : plansHash(S.runId)); }
  VS.closed = { id, label: [v.label, v.sub].filter(Boolean).join(', '), undo: r.undo };
  vsDraw();
  announce(`${VERSION_COPY.closed(VS.closed.label)}. ${VERSION_COPY.undo} is next to it.`);
  const u = opById('vsUndo');
  if (u) u.focus({ preventScroll: true });
  return r;
}
/** Undo: the closed version is back in its place (its tile focused); nothing is searched. */
function vsUndoClose() {
  const c = VS.closed;
  if (!c) return;
  VS.closed = null;
  c.undo();
  announce(`${c.label} is back.`);
  const t = document.querySelector(`#sec-versions [data-vtile="${CSS.escape(c.id)}"]`);
  if (t) { for (const x of document.querySelectorAll('#sec-versions [data-vtile]')) x.tabIndex = x === t ? 0 : -1; t.focus({ preventScroll: true }); }
}

function vsWire(box) {
  box.querySelectorAll('[data-vclose]').forEach((b) => b.addEventListener('click', (e) => { if (e && e.stopPropagation) e.stopPropagation(); vsCloseOne(b.dataset.vclose); }));
  const undo = opById('vsUndo');
  if (undo) undo.addEventListener('click', () => vsUndoClose());
  box.querySelectorAll('[data-vtile]').forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-disabled') === 'true') return;
    VS.closed = null; // a version chosen: the close is behind them
    const id = b.dataset.vtile;
    const fv = vsById(id);
    if (fv && fv.state === 'failed') { vsRetry(fv); return; } // UX-2 follow-up: "Try again" on the failed tile, the traveler's own tap
    if (id === VS.on && !VS.board) return;
    if (id === VS.on && VS.board) { vsCloseBoard(); return; }
    vsChoose(id);
  }));
  const group = box.querySelector('[role="radiogroup"]');
  if (group) group.addEventListener('keydown', (e) => {
    const items = [...group.querySelectorAll('[data-vtile]')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = items[(to + items.length) % items.length];
    for (const x of items) x.tabIndex = x === next ? 0 : -1;
    next.focus();
  });
  const open = opById('vsBoard');
  if (open) open.addEventListener('click', () => vsOpenBoard());
  const close = opById('vsClose');
  if (close) close.addEventListener('click', () => vsCloseBoard());
}

/** Side by side: the tiles unfold into the board's column heads (FLIP, 320 ms; none with reduced motion). Back closes it. */
function vsOpenBoard() {
  if (!vsShown() || VS.board) return VS.board ? {} : null;
  const before = new Map();
  const motion = !reducedMotion();
  if (motion) for (const t of document.querySelectorAll('#sec-versions [data-vtile]')) before.set(t.dataset.vtile, t.getBoundingClientRect());
  VS.board = true;
  VS.boardFrom = location.hash || plansHash(S.runId);
  VS.boardPushed = true;
  const h = `#/trip/${S.runId}/compare`;
  OP.routed = { hash: h, at: Date.now() };
  location.hash = h;
  vsDraw();
  if (motion) vsFlip(before);
  const focusIt = !opChatFocused();
  const on = document.querySelector('#sec-versions .vhead.on');
  if (focusIt && on) on.focus({ preventScroll: true });
  calmScrollTo(0);
  return { undo: () => vsCloseBoard() };
}
function vsFlip(before) {
  VS.flips = (VS.flips || 0) + 1;
  for (const head of document.querySelectorAll('#sec-versions .vhead')) {
    const a = before.get(head.dataset.vtile);
    if (!a || typeof head.animate !== 'function') continue;
    const b = head.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    head.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: 'top left' }, { transform: 'none', transformOrigin: 'top left' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  for (const el of document.querySelectorAll('#sec-versions .vrl, #sec-versions .vc, #sec-versions .vsame')) {
    if (typeof el.animate === 'function') el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 120, easing: 'ease-out', fill: 'backwards' });
  }
}

/** Close (or Esc, Back, "close"): the board folds back to the version on screen, as it was. */
function vsCloseBoard() {
  if (!VS.board) return null;
  VS.board = false;
  const back = VS.boardPushed && opFiresHashchange();
  VS.boardPushed = false;
  const to = VS.boardFrom && VS.boardFrom.startsWith(`#/trip/${S.runId}`) && !/\/compare/.test(VS.boardFrom) ? VS.boardFrom : (OP.chosen ? planHash(S.runId, OP.chosen) : plansHash(S.runId));
  vsDraw();
  if (back && history.length > 1) history.back();
  else { opReplace(to); opRoute(); }
  const on = document.querySelector('#sec-versions .vtile.on');
  if (on && !opChatFocused()) on.focus({ preventScroll: true });
  return { undo: () => vsOpenBoard() };
}

/**
 * Choose a version (a tile, a column head, arrows and Enter, or the chat's words): the page becomes that version,
 * from memory or the store (0 provider calls), with the picks that still fit (the same hotel, the same flight
 * numbers); the steps resume at the first one that changed, else Your plan. Back returns to the one before.
 */
async function vsChoose(id, o = {}) {
  const v = vsById(id);
  if (!v || !v.run || v.state !== 'landed') return null;
  if (v.cabin) return vsChooseCabin(v);
  const fromBoard = VS.board;
  if (v.run === S.runId && !fromBoard) return null;
  const was = { id: VS.on, hash: location.hash || '' };
  const picks = vsPicksNow();
  vsKeep();
  let d = VS.runs.get(v.run);
  if (!d || !d.result) {
    let r = null;
    try { r = await BACKEND.loadRun(v.run); } catch { r = null; }
    if (!r || !r.ok) { askSay(`${v.label} couldn't be opened just now. Try again in a moment.`); return null; }
    d = vsFromRun(r.run);
    VS.runs.set(v.run, d);
  }
  if (v.run === S.runId) { vsCloseBoard(); return { undo: () => {} }; }
  const plan = versionPlan(d.result, d.brief, picks, { onBrief: S.brief });
  const seenWas = new Set(opSeenSteps());
  vsUse(v, d);
  // UX-3 (H13): a version opened for the first time: Flights, and the hotel steps seen on the version before whose
  // hotel the switch kept; a hotel picked for them there is a step still to see.
  if (!OP.seenBy.has(v.run)) opSeedSeen(v.run, plan && plan.kept.hotel ? opSteps().filter((x) => x.id.startsWith('hotel:') && seenWas.has(x.id)).map((x) => x.id) : []);
  VS.kept = { run: v.run, text: keptLine(plan), hold: true };
  const pick = plan ? (S.result.multi ? { f: plan.flights.map((f) => f.id), s: plan.stays.map((s) => s.id) } : { f: plan.flights[0].id, s: plan.stays[0].id }) : null;
  const replace = fromBoard || o.replace === true;
  const h = plansHash(v.run, pick || undefined);
  if (replace) opReplace(h); else { OP.routed = { hash: h, at: Date.now() }; location.hash = h; }
  opRoute();
  const both = plan && plan.kept.flight && plan.kept.hotel;
  if (both) { S.hashReplace = true; if (!reviewMix()) S.hashReplace = false; }
  else if (plan && plan.kept.flight) { const hs = opSteps().filter((x) => x.id.startsWith('hotel:')); if (hs.length) opGoToStep(hs[0].id); }
  S.hashReplace = false;
  if (VS.kept) VS.kept.hold = false;
  vsSave();
  vsNoteTrip();
  vsLayout(v.run);
  return { undo: () => { const w = vsById(was.id); if (w) vsChoose(w.id); }, revert: { hash: was.hash } };
}

/** The page takes a version's run (the run's own state, as a reopened trip does). */
function vsUse(v, d) {
  VS.board = false;
  VS.boardPushed = false;
  VS.on = v.id;
  Object.assign(S, { text: d.text || S.text, readText: d.text || S.text, brief: d.brief, result: d.result, sample: d.sample, now: Date.now(), runId: v.run, checkedAt: d.checkedAt, priceChange: d.priceChange || null, relaxed: (d.relaxations || []).slice(), nearby: d.nearby || null, reopened: d.reopened === true, ratingOpen: d.ratingOpen === true, swaps: {}, undo: [], bookOpen: false, plansTouched: true, searchState: 'idle', versionOf: v.id === 'v0' ? null : VS.trip, lazyLayout: d.lazy === true });
  S.config = configWithRelaxations(DATA.config, S.relaxed);
  S.mix = d.mix && d.mix.for === d.result ? d.mix : null;
  Object.assign(OP, { chosen: null, arr: null, arrKey: '', filters: null });
}

/** Back and Forward between versions: the version as it was left (memory, 0 calls). */
function vsShowRun(runId) {
  const v = VS.list.find((x) => x.run === runId);
  const d = v && VS.runs.get(runId);
  if (!v || !d || !d.result) return false;
  vsKeep();
  vsUse(v, d);
  vsSave(); // the trip opens on this version next time (Your trips, another device)
  vsNoteTrip();
  return true;
}

/** A version's AI layout and arrangement, asked for once, when it is first opened (#97, AC-V12). */
function vsLayout(runId) {
  const d = VS.runs.get(runId);
  if (!d || !d.lazy || VS.asked.has(runId) || !BACKEND.layoutLater) return;
  VS.asked.add(runId);
  Promise.resolve().then(() => BACKEND.layoutLater(runId)).then((r) => {
    if (!r || !r.ok || !r.layout) return;
    d.lazy = false;
    if (S.runId === runId && S.result) opLateLayout({ layout: r.layout, result: r.result || { ...S.result, layout: r.layout } });
  }).catch(() => {});
}

/** UX-2 (compare places): a version's places: the one destination, or the 2-city pair ("lisbon+porto"), and where from. */
const vsDestOf = (b) => `${Array.isArray(b && b.cities) && b.cities.length > 1 ? b.cities.map((c) => c.value).join('+') : (b && b.destination && b.destination.value) || ''}${b && b.origin && b.origin.value ? `@${b.origin.value}` : ''}`;

/** The chat's yes: each version is a normal search of its own brief, beside the trip on screen (≤ 2 at once). */
/** The trip's first search is the first version (v0), once there are versions. */
function vsEnsureFirst() {
  if (VS.list.some((v) => v.id === 'v0')) return;
  const first = S.runId === VS.trip ? S : VS.runs.get(VS.trip);
  const b = (first && first.brief) || S.brief;
  const l = versionLabel(b, b, DATA.places);
  VS.list.unshift({ id: 'v0', run: VS.trip, label: l.label, sub: VERSION_COPY.first, state: 'landed', start: b.dates && b.dates.start, end: b.dates && b.dates.end, dest: vsDestOf(b), brief: b });
  if (S.runId === VS.trip) VS.on = 'v0';
}

/**
 * The traveler answers a versions proposal: its tiles are drawn now, at the typed answer (input: nothing on the
 * page shifts later, AC-V2). A yes turns them into searches (vsAdd); any other reply takes them away (vsUnreserve).
 */
function vsReserve(p) {
  if (!S.result || !S.runId || !p || !Array.isArray(p.chips) || !p.chips.length) return;
  vsSync();
  if (!VS.trip) return;
  vsEnsureFirst();
  for (const chip of p.chips.slice(0, 3)) {
    if (VS.list.length >= VERSIONS_MAX) break;
    const t = String(chip);
    const i = t.indexOf(', ');
    const sub = i > 0 ? t.slice(i + 2) : '';
    VS.list.push({ id: `p${(VS.p = (VS.p || 0) + 1)}`, run: null, label: i > 0 ? t.slice(0, i) : t, sub: sub ? sub[0].toUpperCase() + sub.slice(1) : '', state: 'proposed' });
  }
  vsDraw();
}
function vsUnreserve() {
  if (!VS.list.some((v) => v.state === 'proposed')) return;
  VS.list = VS.list.filter((v) => v.state !== 'proposed');
  vsDraw();
}

function vsAdd(adds) {
  if (!S.result || !S.runId || !Array.isArray(adds) || !adds.length) return null;
  VS.closed = null;
  vsSync();
  if (!VS.trip) return null;
  VS.list = VS.list.filter((v) => v.state !== 'proposed'); // the tiles drawn at the yes become the searches
  vsEnsureFirst();
  const v0 = vsById('v0');
  const base = (vsRun0(v0) && vsRun0(v0).brief) || (v0 && v0.brief) || S.brief;
  const added = [];
  for (const a of adds.slice(0, 3)) {
    let brief = S.brief;
    try { for (const o of a.ops || []) brief = setBriefField(brief, o.field, o.value, DATA.places); } catch { continue; }
    const t = { start: brief.dates && brief.dates.start, end: brief.dates && brief.dates.end, dest: vsDestOf(brief) };
    const again = VS.list.find((x) => x.state === 'failed' && x.start === t.start && x.end === t.end && x.dest === t.dest);
    if (!again && VS.list.length >= VERSIONS_MAX) break;
    if (!again && VS.list.some((x) => x.start === t.start && x.end === t.end && x.dest === t.dest)) continue;
    const l = versionLabel(base, brief, DATA.places);
    const v = again || { id: `v${++VS.n}` };
    Object.assign(v, { run: null, label: l.label, sub: l.sub, state: 'searching', stage: VERSION_COPY.searching, brief, ...t });
    if (!again) VS.list.push(v);
    VS.queue.push(v.id);
    added.push(v);
  }
  if (!added.length) return null;
  vsDraw();
  // The record first, so the server's per-trip limit counts these; then the searches (at most 2 at once).
  Promise.resolve(vsSave(true)).catch(() => {}).then(() => vsPump());
  vsNoteTrip();
  return { undo: () => vsDrop(added.map((v) => v.id)) };
}

// ---- CABIN-2: a cabin as a version beside the trip (Kamal: "compare my trip in economy vs premium economy") ----
// Same dates and hotels (the hotel results the trip has: no hotel call), that cabin's flights (one fare check per
// flight not priced yet, after the chat's yes). Its run is the trip's; the row keeps `cabin`. The board's columns
// both come from the picks on screen by their flight numbers: the trip's in its cabin, this one in the other.

/**
 * UX-3 (H11): a cabin version's plan: the picks on screen with each flight in `cabin` (the same flight numbers, else
 * that cabin's cheapest on the leg); a flight with none in that cabin keeps its own (and its own cabin). The hotels
 * are the picks'. null when no flight is priced in that cabin yet.
 */
function cabinPlanOf(cabin, picks) {
  const r = S.result;
  const st = S.mix && S.mix.for === r ? S.mix : null;
  if (!r || !st || !(r.plans || []).length || !picks || !picks.flights.length || !picks.stays.length) return null;
  const twin = (list, f) => list.find((x) => versionFlightKey(x) && versionFlightKey(x) === versionFlightKey(f) && Number.isFinite(x.total));
  const low = (list) => list.filter((x) => Number.isFinite(x.total)).sort((x, y) => x.total - y.total)[0];
  const times = [];
  let any = false;
  const flights = picks.flights.map((f, k) => {
    const i = r.multi ? k : -1;
    const list = cabinFlightsFor(st, i, cabin);
    const t = list && list.length ? twin(list, f) || low(list) : null;
    if (!t) return f;
    any = true;
    const e = i >= 0 ? legCabinEntry(st, i, cabin) : cabinEntry(st, cabin);
    if (e && e.checked_at) times.push(e.checked_at);
    return t;
  });
  if (!any) return null;
  const stays = picks.stays;
  const total = flights.reduce((t, f) => t + f.total, 0) + stays.reduce((t, s) => t + s.total, 0);
  return { flights, stays, total, per: Math.round(total / partyCount(S.brief)), kept: { flight: true, hotel: true }, basis: '', checkedAt: times.sort()[0] || null };
}

/** The chat's cabin version: added beside the trip (once per cabin), the board opened. → the version, { full }, or null. */
function vsAddCabin(cabin) {
  if (!S.result || !S.runId || !CABIN_TEXT[cabin]) return null;
  vsSync();
  if (!VS.trip) return null;
  vsEnsureFirst();
  let v = VS.list.find((x) => x.cabin === cabin && x.run === S.runId);
  if (!v) {
    if (VS.list.filter((x) => x.state !== 'proposed').length >= VERSIONS_MAX) return { full: true };
    const b = S.brief;
    v = { id: `v${++VS.n}`, run: S.runId, cabin, label: CABIN_TEXT[cabin], sub: 'Same dates and hotels', state: 'landed', start: b.dates && b.dates.start, end: b.dates && b.dates.end, dest: b.destination && b.destination.value };
    VS.list.push(v);
  }
  vsFigures(v);
  vsSave(true);
  vsDraw();
  vsOpenBoard();
  vsNoteTrip();
  return v;
}

/** Choosing a cabin version: the trip on screen takes that cabin on every flight priced in it (free), the board closes. */
async function vsChooseCabin(v) {
  if (v.run !== S.runId || !S.result) return null;
  const st = mixState();
  const before = S.result.multi ? [...st.cabins] : st.cabin;
  vsCloseBoard();
  if (S.result.multi) {
    const ready = st.m.legs.map((_, i) => i).filter((i) => { const l = cabinFlightsFor(st, i, v.cabin); return l && l.length; });
    if (ready.length) await setLegCabins(v.cabin, ready);
  } else if (cabinFlightsFor(st, -1, v.cabin)) await chooseCabin(st, v.cabin);
  opAfterPick('flight', null);
  return { undo: () => { if (S.result && S.result.multi) setLegCabins(baseCabin(S.brief), before.map((c, i) => (c === baseCabin(S.brief) ? i : -1)).filter((i) => i >= 0)); else if (S.result) chooseCabin(mixState(), before); } };
}

/** A reopened trip with a cabin version: its fares from the server's 3 h copy only (never a call); else its saved figures. */
function vsWarmCabins() {
  if (!S.result || !S.runId || !canLoadCabin()) return;
  const st = mixState();
  for (const v of VS.list) {
    if (!v.cabin || v.run !== S.runId) continue;
    const idx = S.result.multi ? st.m.legs.map((_, i) => i) : [-1];
    Promise.all(idx.map((i) => (cabinFlightsFor(st, i, v.cabin) ? null : loadCabin(S.runId, v.cabin, i >= 0 ? st.m.legs[i] : null, null, { cachedOnly: true }))))
      .then(() => vsDraw()).catch(() => {});
  }
}

function vsPump() {
  while (VS.running < 2 && VS.queue.length) {
    const v = vsById(VS.queue.shift());
    if (v && v.state === 'searching' && !v.run) vsSearch(v);
  }
}

/** One version's search: its progress in its tile (never over the page); its result kept beside the trip. */
function vsSearch(v) {
  VS.running += 1;
  const trip = VS.trip;
  const search = OP_RAW.search || BACKEND.search;
  const onProgress = (ev) => {
    if (VS.trip !== trip || !vsById(v.id)) return;
    const k = ev && ev.step === 'part' ? (String(ev.part || '').startsWith('city:') ? 'stays' : 'flights') : ev && ev.step;
    const stage = ev && ev.status === 'running' ? VS_STAGE[k] : '';
    if (stage && stage !== v.stage) { v.stage = stage; vsTileStage(v); }
  };
  Promise.resolve().then(() => search.call(BACKEND, v.brief, { config: DATA.config, relaxations: [], version: { trip, id: v.id }, onRun: (id) => { if (VS.trip === trip && vsById(v.id)) { v.run = id; vsSave(); } } }, onProgress))
    .then((res) => {
      if (VS.trip !== trip || !vsById(v.id)) return;
      if (!res || res.blocked) { v.state = 'failed'; v.run = null; askSay(`${v.label}: ${vsBlockedText(res)}`); return; }
      v.run = res.runId || v.run;
      if (!v.run) { v.state = 'failed'; return; }
      const d = { result: res.result, brief: v.brief, checkedAt: res.cached ? res.cached.checked_at : res.pricesAt || new Date(res.now || Date.now()).toISOString(), sample: res.sample, relaxations: [], text: v.brief.text || S.text, priceChange: null, reopened: Boolean(res.cached), lazy: !res.cached, mix: null, nearby: null };
      VS.runs.set(v.run, d);
      // UX-2 follow-up: no plan because a provider failed (Ignav or LiteAPI) is a search that couldn't run, never "No plans fit".
      const failed = searchFailedOf(res.result);
      v.state = res.result && (res.result.plans || []).length ? 'landed' : failed ? 'failed' : 'empty';
      if (failed) { askSay(`${v.label} couldn't be searched just now: ${failed}. Tap its tile or ask me to try it again.`); return; }
      vsFigures(v);
      vsSayLanded(v);
    })
    .catch(() => { if (VS.trip === trip && vsById(v.id)) { v.state = 'failed'; v.run = null; askSay(`${v.label} couldn't be searched just now. Tap its tile or ask me to try it again.`); } })
    .finally(() => { VS.running = Math.max(0, VS.running - 1); if (VS.trip === trip) { vsSave(); vsDraw(); vsNoteTrip(); vsPump(); } });
}

/** UX-2 follow-up: a version that couldn't search, searched once more (the traveler's tap, or their yes in the chat). */
function vsRetry(v) {
  if (!v || v.state !== 'failed' || !v.brief || !S.result) return null;
  ACT_GATE.until = 0;
  Object.assign(v, { run: null, state: 'searching', stage: VERSION_COPY.searching });
  if (!VS.queue.includes(v.id)) VS.queue.push(v.id);
  vsDraw();
  Promise.resolve(vsSave(true)).catch(() => {}).then(() => vsPump());
  return { undo: () => {} };
}

/** A reload while a version searched: its run is read from the store until it is done (reads only, never a new search). */
function vsResume(v) {
  const trip = VS.trip;
  VS.running += 1;
  Promise.resolve().then(() => BACKEND.resume(v.run)).then((res) => {
    if (VS.trip !== trip || !vsById(v.id) || !res || !res.result) return;
    VS.runs.set(v.run, { result: res.result, brief: v.brief || vsBriefOf(v), checkedAt: new Date(res.now || Date.now()).toISOString(), sample: res.sample, relaxations: [], text: S.text, lazy: true, mix: null });
    v.state = (res.result.plans || []).length ? 'landed' : 'empty';
    vsFigures(v);
  }).catch(() => { if (vsById(v.id)) v.state = 'failed'; }).finally(() => { VS.running = Math.max(0, VS.running - 1); if (VS.trip === trip) { vsSave(); vsDraw(); vsPump(); } });
}

/** Only the tile's stage words change while it searches (same size: nothing moves). */
function vsTileStage(v) {
  const el = document.querySelector(`#sec-versions .vtile[data-vtile="${v.id}"] .vtot`);
  if (el) el.textContent = v.stage; else if (VS.board) vsDraw();
}

/** A version's figures for the record (Your trips and a reopened strip draw them before the runs load). */
function vsFigures(v) {
  const d = vsRun0(v);
  const on = v.run === S.runId && !v.cabin;
  const p = v.cabin ? (v.run === S.runId ? cabinPlanOf(v.cabin, vsPicksNow()) : null) : d && d.result && v.state === 'landed' ? versionPlan(on ? S.result : d.result, on ? S.brief : d.brief, vsPicksNow(), { exact: on, onBrief: S.brief }) : null;
  if (!p) return;
  v.total = Math.round(p.total);
  v.per = p.per;
  v.air = [...new Set(p.flights.map((f) => f.airline).filter(Boolean))].join(' + ');
  v.hotel = p.stays.map((s) => s.name).join(' + ');
}

/** One quiet line in the chat when a version lands (code-made figures). */
function vsSayLanded(v) {
  const on = vsOnScreen();
  const m = vsModels();
  const mine = m.find((x) => x.id === v.id);
  const onM = m.find((x) => x.on);
  if (v.state === 'empty') { askSay(`No plans fit ${v.label}${v.sub ? ` (${v.sub.toLowerCase()})` : ''}. Ask me what would, or say "drop it".`); return; }
  if (!mine || !mine.plan) return;
  const n = partyCount(S.brief);
  const d = onM && onM.plan ? mine.plan.total - onM.plan.total : 0;
  const vs = on && on.id !== v.id && Math.round(d) ? `, ${fmtMoney(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than ${on.label}` : '';
  const left = VS.list.filter((x) => x.state === 'searching').length;
  const tail = !left && VS.list.filter((x) => x.state === 'landed').length > 1 ? ' Say "side by side" to see them together.' : '';
  askSay(`${v.label}${v.sub ? ` (${v.sub.toLowerCase()})` : ''}: ${fmtMoney(mine.plan.total)} for ${n === 1 ? 'one' : n === 2 ? 'two' : `${n}`}${vs}.${tail}`);
}

/** Drop versions (the chat's "drop the week after"); one always stays; undo puts them back. */
function vsDrop(ids) {
  const gone = [];
  for (const id of ids || []) {
    if (VS.list.length <= 1) break;
    const i = VS.list.findIndex((v) => v.id === id);
    if (i < 0) continue;
    const [v] = VS.list.splice(i, 1);
    VS.queue = VS.queue.filter((x) => x !== id);
    gone.push({ v, i });
  }
  if (!gone.length) return null;
  const left = gone.some((g) => g.v.run && g.v.run === S.runId) ? VS.list.find((v) => v.state === 'landed') : null;
  if (left) {
    const g = gone.find((x) => x.v.run === S.runId);
    VS.list.splice(g.i, 0, g.v); // still on screen while the page moves
    VS.board = false;
    Promise.resolve(vsChoose(left.id, { replace: true })).then(() => { VS.list = VS.list.filter((v) => v !== g.v); vsSave(); vsDraw(); vsNoteTrip(); });
  }
  if (VS.list.length < 2) VS.board = false;
  vsSave(); vsDraw(); vsNoteTrip();
  return { undo: () => { for (const g of [...gone].reverse()) if (!VS.list.includes(g.v)) VS.list.splice(Math.min(g.i, VS.list.length), 0, g.v); vsSave(); vsDraw(); vsNoteTrip(); } };
}

/** The trip's versions, kept with the trip (its owner only): Your trips and another device see them. */
function vsSave(now = false) {
  const real = VS.list.filter((v) => v.state !== 'proposed');
  if (!VS.trip || !BACKEND || typeof BACKEND.saveVersions !== 'function' || !real.length || (real.length < 2 && !VS.saved)) return Promise.resolve();
  if (VS.saveTimer) { clearTimeout(VS.saveTimer); VS.saveTimer = 0; }
  VS.saved = true;
  const trip = VS.trip;
  const body = () => ({ at: Date.now(), chosen: (vsOnScreen() || {}).run || null, versions: VS.list.filter((v) => v.state !== 'proposed').map((v) => { const o = { id: v.id, run: v.run || null, label: v.label, sub: v.sub, state: v.state }; for (const k of ['start', 'end', 'dest', 'total', 'per', 'air', 'hotel', 'cabin']) if (v[k] !== undefined && v[k] !== null && v[k] !== '') o[k] = v[k]; return o; }) });
  if (now) return Promise.resolve().then(() => BACKEND.saveVersions(trip, body())).catch(() => null);
  return new Promise((res) => { VS.saveTimer = setTimeout(() => { VS.saveTimer = 0; Promise.resolve().then(() => (VS.trip === trip ? BACKEND.saveVersions(trip, body()) : null)).catch(() => null).then(res); }, 400); });
}

/** Your trips: one row per trip ("3 versions · Sep 28 – Oct 5 chosen · $2,286"), opening the chosen version. */
function vsNoteTrip() {
  const on = vsOnScreen();
  // Back to one version (the others dropped): the trip's row is a plain row again.
  if (VS.trip && VS.list.filter((v) => v.state !== 'proposed').length < 2) { try { updateTrip(myTripsStore(), VS.trip, { versions: null }); } catch { /* a convenience */ } return; }
  if (!VS.trip || !on || !S.result) return;
  try {
    const m = vsModels().find((x) => x.on);
    const e = tripEntry({ runId: S.runId, brief: S.brief, result: S.result, checkedAt: S.checkedAt, places: DATA.places, now: Date.now(), summary: opSummaryItems() });
    recordTrip(myTripsStore(), { ...e, run_id: VS.trip, versions: { n: VS.list.length, open: S.runId, label: on.label, ...(m && m.plan ? { total: Math.round(m.plan.total) } : {}) }, replaces: S.runId !== VS.trip ? S.runId : undefined });
  } catch { /* the list is a convenience */ }
}

/** The versions as the chat sees them (code's figures), with whether the board is open. */
function vsView() {
  if (!vsShown() && !(VS.list.length >= 2 && vsOnScreen())) return null;
  return { board: VS.board, list: versionsDigest(vsModels().filter((v) => v.state !== 'proposed'), VS.on, { places: DATA.places }) };
}

/** Tests only: the versions state. */
export function versionsTestState() { return VS; }
/** Tests only: versions of the trip on screen, drawn at once (rows as the record keeps them, their runs as kept in memory). */
export function versionsTestSeed(rows, runs = {}) {
  vsSync();
  VS.list = rows.map((r) => ({ ...r }));
  for (const [id, d] of Object.entries(runs)) VS.runs.set(id, { relaxations: [], reopened: false, mix: null, ...d });
  VS.n = rows.length;
  VS.loaded = VS.trip;
  vsDraw();
  return VS;
}

/** The chat's versions tool, applied with the page's own code. */
function vsHook(a) {
  if (!a) return null;
  if (a.do === 'add') { ACT_GATE.until = 0; return vsAdd(a.add || []); }
  if (a.do === 'board') { VS.rows = Array.isArray(a.rows) && a.rows.length ? a.rows : VS.rows; return vsOpenBoard(); }
  if (a.do === 'close') return vsCloseBoard();
  if (a.do === 'choose') return vsChoose(String(a.version || ''));
  if (a.do === 'remove') return vsDrop([String(a.version || '')]);
  return null;
}

// ---- Router ------------------------------------------------------------------------------

function route(e) {
  if (ONE) {
    // Backlog 3: the page already drew this address itself (a move by the page or the chat sets the hash, then
    // draws): the browser's hashchange for it a moment later doesn't draw it a second time (no flicker, no re-fade).
    if (e && e.type === 'hashchange' && OP.routed && OP.routed.hash === (location.hash || '#/') && Date.now() - OP.routed.at < 400) return;
    opRoute();
    return;
  }
  const h = location.hash || '#/';
  document.getElementById('announce').textContent = ''; // D-14: no stale announcements across screens
  const focusTitle = () => { const t = app().querySelector('h1, h2, h3'); if (t) t.focus({ preventScroll: true }); };
  const r = parseRoute(h);
  // Roadmap #18: leaving Plans keeps its place (the old page is still drawn, so this is its scroll).
  if (S.routeName === 'plans' && r.name !== 'plans') savePlace({ scroll: true, leaving: true });
  if (S.routeName === 'plans' && r.name !== 'plans') noteTripChoice(); // roadmap #10: the pair goes with the trip's row
  S.prevRouteName = S.routeName;
  S.routeName = r.name;
  S.bookOpen = false; // Designer audit: a route change or reload never reopens the Book drawer
  // Share link: a trip that isn't the one on the page is read from the store first.
  if (r.runId && !(S.runId === r.runId && S.result)) { openTrip(r.runId, h, r.name); window.scrollTo(0, 0); return; }
  if (r.name === 'plans') {
    renderPlans();
    // Roadmap #18: Back and refresh land where the traveler was (0 on a first visit). Again after
    // a frame, once the photos' boxes have their size.
    const y = keptScroll();
    window.scrollTo(0, y);
    if (y) requestAnimationFrame(() => { if (onPlansRoute() && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); });
    routeIn();
    if (h !== '#/' && h !== '') focusTitle();
    return;
  }
  if (r.name === 'plan') renderPlan(r.key);
  else if (r.name === 'plans') renderPlans();
  else if (r.name === 'trip_missing') renderTripUnavailable('missing');
  else if (r.name === 'search') renderSearch();
  else if (r.name === 'trip') renderTrip();
  else if (r.name === 'how') renderHow();
  else if (r.name === 'about') renderAbout();
  else if (r.name === 'profile') renderProfile();
  else if (r.name === 'trips') renderTrips();
  else renderHome();
  window.scrollTo(0, 0);
  routeIn();
  if (h !== '#/' && h !== '') focusTitle();
}

/**
 * Designer audit: a route change fades in only the new main section, from opacity .6 and
 * 8 px lower, over --dur-reveal (CSS .routein); none with reduced motion. Never from 0.
 */
function routeIn() {
  const el = app().firstElementChild;
  if (!el || reducedMotion()) return;
  el.classList.remove('routein');
  void el.offsetWidth; // restart the animation on a redraw of the same screen
  el.classList.add('routein');
  el.addEventListener('animationend', () => el.classList.remove('routein'), { once: true });
}

function initTheme() {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const set = () => { document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light'; };
  set();
  mq.addEventListener('change', set);
}

// ---- Ask Itinera hooks (docs/specs/ask-itinera.md) ------------------------------------------
// The chat lives in src/ui/chat.js. These are its only ways into the page: what is on screen,
// and the changes the traveler asks for in the chat. Every change is the page's own code
// (applyView for the list filters, the Choose state, setBriefField for the trip, startSearch for a
// search the traveler said yes to, and the share-link reopen for "go back"). Each free change
// returns what was there before, as plain data the chat keeps in the tab (its undo stack), so
// revert() can put it back on this run's page, also after a reload.

export function askHooks() {
  // As a tap does: on Plans the mix redraws in place and the link takes the new pair (a full
  // render would re-read the old pair from the link); elsewhere Plans opens with it.
  const redrawPlans = () => {
    const st = S.mix;
    if (parseRoute(location.hash).name === 'plans' && document.getElementById('mixWrap')) { if (st) st.note = null; redrawMix(null); }
    else location.hash = st ? plansHash(S.runId, pickOf(st)) : plansHash(S.runId);
  };
  const withOps = (ops) => (ops || []).reduce((b, o) => setBriefField(b, o.field, o.value, DATA.places), S.brief);
  const copy = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
  // Every list of the Plans page: one flight list and one hotel list, or (2-city) one per leg and per city.
  const listNames = (st) => (S.result && S.result.multi && st.m
    ? { flights: st.m.legs.map((x, i) => `mixf${i}`), hotels: st.m.cities.map((x, i) => `mixh${i}`) }
    : { flights: ['mixf'], hotels: ['mixh'] });
  return {
    ctx() {
      const r = parseRoute(location.hash || '#/');
      const onResult = r.name === 'plans' || r.name === 'plan';
      const picked = {};
      try {
        if (onResult && S.result && S.mix && S.mix.for === S.result) {
          const ls = (n) => (S.mix.lists && S.mix.lists[n]) || {};
          const names = listNames(S.mix);
          if (!S.result.multi) Object.assign(picked, { flight_id: S.mix.f, hotel_id: S.mix.s });
          Object.assign(picked, { open_step: S.mix.step, flight_filters: ls(names.flights[0]).filters, hotel_filters: ls(names.hotels[0]).filters, hotel_sort: ls(names.hotels[0]).sort });
        }
        if (r.name === 'plan' && r.key) picked.plan_key = r.key;
      } catch { /* the snapshot goes without the pick */ }
      return { screen: r.name, runId: onResult ? S.runId || null : null, brief: S.brief, picked };
    },
    applyView(v) {
      const st = S.mix;
      if (!st || !S.result) return null;
      const before = { lists: copy(st.lists || {}) };
      const byPrice = v.max_total_usd > 0;
      const names = listNames(st);
      const lists = {};
      for (const n of names.flights) lists[n] = { open: v.flight_filters.length > 0 || byPrice, sort: byPrice ? 'price' : 'rec', filters: v.flight_filters };
      for (const n of names.hotels) lists[n] = { open: v.hotel_filters.length > 0 || v.hotel_sort !== 'rec' || byPrice, sort: byPrice ? 'price' : v.hotel_sort, filters: v.hotel_filters };
      applyView(st, { lists });
      redrawPlans();
      return before;
    },
    choose(kind, id) {
      const st = S.mix;
      if (!st || !S.result) return null;
      const before = copy({ f: st.f, s: st.s });
      if (S.result.multi) {
        const i = kind === 'flight' ? st.m.legs.findIndex((l) => legAll(l).some((x) => x.id === id)) : st.m.cities.findIndex((c) => [...c.hotels, ...c.stays].some((x) => x.id === id));
        if (i < 0) return null;
        (kind === 'flight' ? st.f : st.s)[i] = id;
      } else st[kind === 'flight' ? 'f' : 's'] = id;
      redrawPlans();
      return before;
    },
    applyOps(ops) {
      const before = { brief: copy(S.brief) };
      S.brief = withOps(ops);
      if (location.hash === '#/trip') renderTrip(); else location.hash = '#/trip';
      return before;
    },
    /**
     * Undo one change from the chat's stack: put back what was there before it, on this run only.
     * -> true when the page changed back.
     */
    revert(change) {
      const was = change && change.revert;
      if (!was) return false;
      if (change.kind === 'trip') {
        if (!was.brief) return false;
        S.brief = was.brief;
        if (location.hash === '#/trip') renderTrip(); else location.hash = '#/trip';
        return true;
      }
      const st = S.mix;
      if (!st || !S.result || (change.run_id && change.run_id !== S.runId)) return false;
      if (change.kind === 'swap') {
        if (Array.isArray(st.f) !== Array.isArray(was.f)) return false;
        st.f = was.f; st.s = was.s;
      } else if (change.kind === 'filter') {
        st.lists = was.lists || {};
      } else return false;
      redrawPlans();
      return true;
    },
    searchWith(ops) {
      // The confirmed brief first: the Searching screen's chips show it before the search runs.
      S.brief = withOps(ops);
      S.relaxed = [];
      S.undo = [];
      if (BACKEND.canSearch(S.brief).ok && !S.brief.questions.length) startSearch(); else location.hash = '#/trip';
    },
    reopenRun(runId) {
      // A run kept in the store reopens through its share link: no new search.
      if (runId) location.hash = plansHash(runId);
    },
    /** CABIN-2: another cabin on the flights named, as a tap on Plans does. */
    cabin: (a) => cabinFromChat(a, redrawPlans),
  };
}

/**
 * Start the page. env = { data: { config, places, airports }, backend }.
 * backend = {
 *   sample: boolean,                         prices are sample data
 *   read(text, today) → Promise<{ brief, note }>,
 *   canSearch(brief) → { ok, why, note },
 *   search(brief, { config, relaxations }, onProgress) →
 *     Promise<{ result, sample, now, runId } | { blocked: true, message }>   (result.staysFor attached)
 *   loadRun(id) → Promise<{ ok: true, run } | { ok: false, reason }>   share link: reopen, no search
 * }
 */
export function startApp(env) {
  DATA = env.data;
  BACKEND = env.backend;
  S.config = DATA.config;
  S.sample = BACKEND.sample;
  ONE = env.onePage === true;
  initTheme();
  if (BACKEND.funnel && typeof document !== 'undefined') watchBookClicks(document, { send: (b) => BACKEND.funnel(b) }); // roadmap 12: a count, no ID
  if (ONE) { startOnePage(); return; }
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', updateSwipeHint);
  watchPlansReading();
  watchPlace();
  wireShare();
  wireShareMenu();
  route();
  startAsk({ backend: BACKEND, hooks: askHooks() }); // Ask Itinera hook
}
