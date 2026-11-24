// One page, one conversation (docs/design/one-page.md, north-star 1-4). Behind ITINERA_ONE_PAGE.
//
// The pure parts of the one page, shared by the page (src/ui/app.js) and the server's `show` tool
// (lib/ask/tools.ts), so both apply an arrangement the same way:
//   - the sections and their ids (§6), the default order, and where an on-demand section goes;
//   - showApply(): one `show` call, checked against what the page has, applied to an arrangement
//     (view only: it never touches the brief, the filters, the picks or a price);
//   - the read-only summary line (§4), with "to settle" items for open questions;
//   - the old routes and where they now go (§10);
//   - the visible-controls count of §1 (used by the tests and the AC-N3 check).
// Nothing here reads the DOM except countControls(), which walks the tree it is given.

export const OP_COPY = {
  headline: 'Where to next?',
  headlineSub: 'Just describe it.',
  // DEMO-1: one line that says what Itinera is, for someone who has never heard of it.
  lede: 'Itinera is an AI travel planner. Tell it your trip; it checks real flights and hotels and shows you the best few.',
  sampleLead: 'Or try a sample:',
  sampleTrip: 'Lisbon + Porto in late February',
  sampleIdeas: 'Somewhere warm in February',
  heroPlaceholder: 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in…',
  placeholder: 'Say it in your words…',
  reading: 'Reading your trip…',
  searching: 'Searching now.', // round 5: the time is in the status line beside Stop (it says so when a search runs long)
  stopped: 'Stopped. Nothing was booked or charged.',
  // Kamal (2026-11-22): a complete trip is searched only once the traveler asks; until then the page offers it.
  // UX-2 (H9): never a phrase to type: the offer carries its own button (findPlans), the traveler's go-ahead.
  readyOffer: 'That is everything we need for this trip. Find plans whenever you are ready.',
  findPlans: 'Find plans',
  thinking: 'One moment…',
  toSettle: 'to settle',
  hidden: (names) => `Hidden at your request: ${names}.`,
  arranged: (what) => `${what} · from the chat`,
  shareCopied: 'Link copied. Anyone signed in to Itinera can open it.',
  shareText: (url) => `Here is the link: ${url}`,
  composer: 'Your trip, in your words',
  conversation: 'The conversation',
  openChat: 'Open the conversation',
  guessed: 'our guess',
};

// ---- Sections (§4, §6) --------------------------------------------------------------------------

export const OP_FIXED = ['summary', 'status'];
/**
 * The built-in sections, in their default order. `flight` / `stay` have one member per leg / city on a 2-city trip.
 * SMALL-1 (Kamal): the flights stay at the top of Your plan, right under the head (the AI orders only the rest: planOrder).
 */
export const OP_BUILT_IN = ['plans', 'flight', 'journey', 'guides', 'stay', 'costs', 'before-you-go'];
/** Built on first expand, from what the search already found (no call), and gone again on collapse. */
export const OP_ON_DEMAND = ['flights-all', 'hotels-all', 'compare', 'nearby-dates', 'checks', 'guide'];
export const OP_DO = ['focus', 'scroll_to', 'expand', 'collapse', 'hide', 'unhide', 'reorder', 'compare', 'reset'];
export const OP_MAX_STEPS = 3;

const NAMES = {
  summary: 'the trip summary', status: 'the status line', plans: 'Your picks', journey: 'Day by day', guides: 'City guide', flight: 'Flight', stay: 'Stay',
  costs: 'Price breakdown', 'before-you-go': 'Before you go', 'flights-all': 'All flights', 'hotels-all': 'All hotels',
  compare: 'Compare', 'nearby-dates': 'Nearby dates', checks: 'What we checked', guide: 'City guide', book: 'Book',
};

/** "stay-porto" → "stay"; "flights-all-2" → "flights-all"; "guide-lisbon" → "guide". */
export function sectionBase(id) {
  const s = String(id || '');
  for (const b of ['flights-all', 'hotels-all', 'before-you-go', 'nearby-dates']) if (s === b || s.startsWith(`${b}-`)) return b;
  const i = s.indexOf('-');
  return i > 0 ? s.slice(0, i) : s;
}

/** A section's name as the page and the chat say it ("Stay in Porto", "Before you go"). cities: key → name. */
export function sectionName(id, cities = {}) {
  const base = sectionBase(id);
  const rest = String(id).slice(base.length + 1);
  const name = NAMES[base] || id;
  if (!rest) return name;
  if (base === 'flight' || base === 'flights-all') return `${name} ${rest}`;
  const city = cities[rest] || rest.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return base === 'guide' ? `About ${city}` : `${name} in ${city}`;
}

export const isOnDemand = (id) => OP_ON_DEMAND.includes(sectionBase(id));
const isFixed = (id) => OP_FIXED.includes(id);

/** Where an on-demand section is placed on first expand: after the section it belongs to. */
function anchorFor(id, order) {
  const base = sectionBase(id);
  const rest = String(id).slice(base.length + 1);
  const last = (pred) => { for (let i = order.length - 1; i >= 0; i--) if (pred(order[i])) return i; return -1; };
  let at = -1;
  if (base === 'flights-all' || base === 'nearby-dates') at = last((x) => sectionBase(x) === 'flight');
  else if (base === 'hotels-all' || base === 'guide') at = rest ? order.indexOf(`stay-${rest}`) : -1;
  if (at < 0 && (base === 'hotels-all' || base === 'guide')) at = last((x) => sectionBase(x) === 'stay');
  if (at < 0) at = order.indexOf('plans');
  return at;
}

function insertAfterAnchor(order, id, anchorIdx) {
  const out = order.filter((x) => x !== id);
  const at = anchorIdx < 0 ? out.length : Math.min(out.length, anchorIdx + 1);
  out.splice(at, 0, id);
  return out;
}

/**
 * The default arrangement for the sections a page has (built-ins in their default order).
 * present: the movable built-in ids drawn now, e.g. ['plans', 'journey', 'flight-1', 'stay-lisbon', …].
 */
export function defaultArrangement(present) {
  const rank = (id) => { const i = OP_BUILT_IN.indexOf(sectionBase(id)); return i < 0 ? 99 : i; };
  const order = [...present].map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
  return { order, hidden: [], open: [], collapsed: [], compare: [], moved: [] };
}

const clone = (a) => ({ order: [...a.order], hidden: [...a.hidden], open: [...a.open], collapsed: [...a.collapsed], compare: [...(a.compare || [])], moved: [...(a.moved || [])] });

/**
 * One `show` call (§6): every step is checked against the page, then applied in order to a copy.
 * page = { present: [built-in ids drawn], available: [on-demand ids that can be built], refOk(ref) → boolean, cities }.
 * Returns { ok: true, arr, focus, scroll, book, said[] } or { ok: false, error } (and nothing changes).
 */
export function showApply(arr0, steps, page) {
  const bad = (error) => ({ ok: false, error });
  if (!Array.isArray(steps) || steps.length < 1) return bad('Say at least one step.');
  if (steps.length > OP_MAX_STEPS) return bad(`At most ${OP_MAX_STEPS} steps in one change.`);
  const cities = page.cities || {};
  const present = new Set(page.present || []);
  const available = new Set(page.available || []);
  const arr = clone(arr0);
  const out = { ok: true, arr, focus: null, scroll: null, book: false, said: [] };
  const name = (id) => sectionName(id, cities);
  const onPage = (id) => present.has(id) || arr.open.includes(id);
  const known = (id) => onPage(id) || available.has(id);
  const nope = (id) => (isFixed(id)
    ? `${name(id)[0].toUpperCase()}${name(id).slice(1)} always stays where it is.`
    : `There is no ${name(id)} on this page.`);
  let focuses = 0;
  for (const st of steps) {
    const op = st && st.do;
    const id = String((st && st.section) || '');
    const items = Array.isArray(st && st.items) ? st.items.map(String) : [];
    const order = Array.isArray(st && st.order) ? st.order.map(String) : [];
    if (!OP_DO.includes(op)) return bad(`"${op}" is not something the page can do.`);
    if (op === 'reset') {
      const d = defaultArrangement([...present]);
      Object.assign(arr, d);
      out.said.push('Put the page back to its usual order');
      continue;
    }
    if (op === 'compare') {
      if (items.length < 2 || items.length > 3) return bad('Compare takes 2 or 3 options.');
      const kinds = new Set(items.map((r) => r.split(':')[0]));
      if (kinds.size !== 1 || !['flight', 'hotel'].includes([...kinds][0])) return bad('Compare takes options of one kind: all flights or all hotels.');
      for (const r of items) if (!page.refOk(r)) return bad(`There is no ${r.replace(':', ' ')} in these results.`);
      arr.compare = items;
      const kind = [...kinds][0];
      if (!arr.open.includes('compare')) {
        arr.open.push('compare');
        const at = (() => { for (let i = arr.order.length - 1; i >= 0; i--) if (sectionBase(arr.order[i]) === (kind === 'flight' ? 'flight' : 'stay') || sectionBase(arr.order[i]) === (kind === 'flight' ? 'flights-all' : 'hotels-all')) return i; return arr.order.indexOf('plans'); })();
        arr.order = insertAfterAnchor(arr.order, 'compare', at);
      }
      out.focus = 'compare';
      focuses += 1;
      out.said.push(`Put ${items.length} ${kind === 'flight' ? 'flights' : 'hotels'} side by side`);
      continue;
    }
    if (op === 'reorder') {
      // The summary and status lines always lead (§6), so naming them in the order changes nothing
      // (live: the model listed the whole page, fixed lines included).
      const movable = order.filter((x) => !isFixed(x) && x !== 'book');
      if (!movable.length) return bad('Say the new order of the sections that can move.');
      for (const x of movable) if (!onPage(x)) return bad(nope(x));
      order.splice(0, order.length, ...movable);
      const rest = arr.order.filter((x) => !order.includes(x));
      const next = [...order.filter((x, i) => order.indexOf(x) === i), ...rest];
      const moved = next.filter((x, i) => arr.order.indexOf(x) !== i);
      arr.order = next;
      arr.moved = [...new Set([...arr.moved, ...moved.filter((x) => order.includes(x))])];
      out.said.push(`Moved ${order.map(name).join(', ')} up`);
      continue;
    }
    if (op === 'focus' && !id && items.length) {
      const ref = items[0];
      if (!page.refOk(ref)) return bad(`There is no ${ref.replace(':', ' ')} on this page.`);
      out.focus = ref;
      focuses += 1;
      continue;
    }
    if (id === 'book') {
      // Book and the total always stay on the page: the drawer opens or closes, it is never hidden or moved.
      if (op !== 'expand' && op !== 'focus' && op !== 'scroll_to' && op !== 'collapse') return bad('Book can only be opened or closed.');
      if (!page.canBook) return bad('Book opens once a plan is chosen.');
      out.book = op === 'collapse' ? 'close' : 'open';
      out.said.push(op === 'collapse' ? 'Closed Book' : 'Opened Book');
      continue;
    }
    if (isFixed(id)) return bad(nope(id));
    if (!known(id)) return bad(nope(id));
    if (op === 'focus' || op === 'scroll_to') {
      if (!onPage(id)) {
        if (!available.has(id)) return bad(nope(id));
        arr.open.push(id);
        arr.order = insertAfterAnchor(arr.order, id, anchorFor(id, arr.order));
      }
      arr.hidden = arr.hidden.filter((x) => x !== id);
      arr.collapsed = arr.collapsed.filter((x) => x !== id);
      if (op === 'focus') { out.focus = id; focuses += 1; } else out.scroll = id;
      continue;
    }
    if (op === 'expand') {
      if (!onPage(id)) {
        arr.open.push(id);
        arr.order = insertAfterAnchor(arr.order, id, anchorFor(id, arr.order));
        out.said.push(`Opened ${name(id)}`);
      } else out.said.push(`Opened ${name(id)}`);
      arr.collapsed = arr.collapsed.filter((x) => x !== id);
      arr.hidden = arr.hidden.filter((x) => x !== id);
      out.scroll = out.scroll || id;
      continue;
    }
    if (!onPage(id)) return bad(nope(id));
    if (op === 'collapse') {
      if (arr.open.includes(id)) { arr.open = arr.open.filter((x) => x !== id); arr.order = arr.order.filter((x) => x !== id); if (id === 'compare') arr.compare = []; }
      else if (!arr.collapsed.includes(id)) arr.collapsed.push(id);
      out.said.push(`Folded ${name(id)}`);
    } else if (op === 'hide') {
      if (!arr.hidden.includes(id)) arr.hidden.push(id);
      out.said.push(`Hid ${name(id)}`);
    } else if (op === 'unhide') {
      arr.hidden = arr.hidden.filter((x) => x !== id);
      out.said.push(`Showed ${name(id)} again`);
    }
  }
  if (focuses > 1) return bad('One focus per reply.');
  return out;
}

/** The page's sections as the digest sends them (§6): in page order, with their flags. */
export function arrangementDigest(arr, page) {
  const fixed = OP_FIXED.map((id) => ({ id }));
  const rows = arr.order.map((id) => ({ id, ...(arr.hidden.includes(id) ? { hidden: true } : {}), ...(arr.collapsed.includes(id) ? { folded: true } : {}), ...(arr.open.includes(id) ? { open: true } : {}) }));
  const extra = (page.available || []).filter((id) => !arr.order.includes(id));
  return { sections: [...fixed, ...rows], on_demand: extra, ...(page.canBook ? { book: true } : {}) };
}

// ---- The summary line (§4, AC-N7) ----------------------------------------------------------------

const Q_WORDS = { origin: 'from', destination: 'to', dates: 'dates', travelers: 'who', city_nights: 'nights per city', between: 'between the cities', child_ages: "children's ages", ages: "children's ages" };

/**
 * The read-only summary: the chips the brief gives (said / guessed), then one "to settle" item per
 * open question. chips: [{ id, text, mark }] from the page's own briefChips(); questions: brief.questions.
 */
export function summaryItems(chips, questions = []) {
  const open = new Set((questions || []).map((q) => q.id));
  // Polish #6: only what the traveler said, our guesses and the open items; a default never shows here.
  const items = (chips || []).filter((c) => !c.static && c.mark !== 'default' && !(c.id === 'route' && open.has('destination') && /To\?/.test(c.text)) && !(c.id === 'dates' && open.has('dates')))
    .map((c) => ({ id: c.id, text: c.text, state: c.mark === 'inferred' ? 'guess' : 'set' }));
  for (const q of questions || []) {
    // Never a raw field id: the question's own words when we have no short name (polish #6).
    const w = Q_WORDS[q.id] || (q.ai ? '' : String(q.text || '').replace(/[?.]\s*$/, '').toLowerCase());
    if (!w) continue;
    if (items.some((x) => x.id === `settle:${q.id}`)) continue;
    items.push({ id: `settle:${q.id}`, text: `${w}: ${OP_COPY.toSettle}`, state: 'open' });
  }
  return items;
}

const escHtml = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The summary's markup: plain text, no tab stop (AC-N7). A guess has an outline, an open item an outline dot in ash. */
export function summaryHtml(items) {
  return items.map((x) => `<span class="opsi op-${x.state}">${x.state === 'open' ? '<span class="opdot" aria-hidden="true"></span>' : ''}${escHtml(x.text)}${x.state === 'guess' ? `<span class="sr"> (${OP_COPY.guessed})</span>` : ''}</span>`).join('<span class="opsep" aria-hidden="true">·</span>');
}

// ---- Routes (§10, AC-N17) ------------------------------------------------------------------------

/** The new place of an old route, or null when the hash is already a one-page route. */
export function opRedirect(hash, runId) {
  const h = hash || '#/';
  if (h === '#/trip' || h === '#/search' || h === '') return '#/';
  if (h === '#/plans') return runId ? `#/trip/${runId}` : '#/';
  if (h.startsWith('#/plan/')) return runId ? `#/trip/${runId}/plan/${h.slice(7)}` : '#/';
  return null;
}

// ---- The controls count (§1, AC-N3) --------------------------------------------------------------

const hiddenUp = (el) => {
  for (let e = el; e && e.nodeType === 1; e = e.parentNode) {
    if (e.hasAttribute('hidden') || e.hasAttribute('inert') || e.getAttribute('aria-hidden') === 'true') return true;
    if (e.localName === 'footer' || e.localName === 'dialog' && !e.hasAttribute('open')) return true;
  }
  return false;
};

/**
 * Visible controls under `root`, by the design's rule: one tappable thing or Tab stop each; a radio
 * group counts once; the composer (its box, its Send and its last-reply strip) counts once; links that
 * leave Itinera are content, not counted; the footer is not counted. Returns { count, list }.
 */
export function countControls(root) {
  const list = [];
  const groups = new Set();
  let composer = false;
  for (const el of root.querySelectorAll('a, button, input, select, textarea, summary, [tabindex]')) {
    if (hiddenUp(el)) continue;
    if (el.closest && el.closest('.opcompose')) { if (!composer) { composer = true; list.push('composer'); } continue; }
    const tag = el.localName;
    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      if (!href || /^(https?:|mailto:|tel:)/.test(href) || el.getAttribute('target') === '_blank') continue;
      list.push(`a ${href}`);
      continue;
    }
    if (tag === 'input') {
      const type = el.getAttribute('type') || 'text';
      if (type === 'hidden') continue;
      if (type === 'radio') { const g = el.getAttribute('name') || ''; if (groups.has(g)) continue; groups.add(g); list.push(`radios ${g}`); continue; }
      list.push(`input ${type}`);
      continue;
    }
    if (['button', 'select', 'textarea', 'summary'].includes(tag)) { if (!el.hasAttribute('disabled')) list.push(`${tag}${el.id ? `#${el.id}` : ''}`); continue; }
    const ti = el.getAttribute('tabindex');
    if (ti !== null && Number(ti) >= 0) list.push(`tabstop ${el.localName}${el.id ? `#${el.id}` : ''}`);
  }
  return { count: list.length, list };
}

// ---- Themes (Kamal, round 2) ----------------------------------------------------------------------
// A small token set each in styles.css ([data-op-theme]: an accent for decoration only, a very light
// tint behind the conversation), an avatar beside the AI's turns and a matching loading line. Text
// stays ink and ash, so contrast (#81) holds in every theme, light and dark.
export const OP_THEMES = [
  { id: 'classic', name: 'Classic', emoji: '🧭', feel: 'Quiet ink and paper.', loading: 'Reading your trip…', searching: 'Searching now.' },
  { id: 'coastal', name: 'Coastal', emoji: '🌊', feel: 'Sea air and soft blues.', loading: 'Reading the tides of your trip…', searching: 'Searching now, while the tide comes in.' },
  { id: 'alpine', name: 'Alpine', emoji: '⛰️', feel: 'Crisp light, pine green.', loading: 'Charting the trail…', searching: 'Searching now, on the way to the top.' },
  { id: 'desert', name: 'Desert', emoji: '🌵', feel: 'Warm sand, slow afternoons.', loading: 'Following the dunes…', searching: 'Searching now, slow and steady.' },
  { id: 'city', name: 'City lights', emoji: '🌃', feel: 'Late evenings, a touch of violet.', loading: 'Checking the city lights…', searching: 'Searching now, as the lights come on.' },
];
export const themeOf = (id) => OP_THEMES.find((t) => t.id === id) || OP_THEMES[0];
