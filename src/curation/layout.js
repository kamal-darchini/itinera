// AI-composed pages, phase 1 (decision #59, docs/specs/ai-pages.md).
//
// One Claude Haiku call (lib/layout.ts) returns a short layout plan: which of
// our tested blocks to show, in what order, what to highlight, and one short
// "why" line per plan. This module is the plain-code half, shared by the
// server (validation) and the page (ordering):
//   - checkLayout()  drops unknown ids, adds required blocks back in their
//                    default places, drops any why line with a number that is
//                    not in the plan summary (we never show AI-made numbers);
//   - layoutRows()   orders the compare-table rows; unlisted rows go under
//                    "More details";
//   - layoutSections() orders the page sections.
// With no layout the pages are exactly as before (AP1).

/** The block library. Phase 1 renders every id here except `cards` and `found_flights` (see LAYOUT_DROPPED). */
export const LAYOUT_LIBRARY = {
  plans_page: ['lead', 'compare_table', 'cards', 'notes', 'found_flights', 'how_we_picked'],
  // Row ids of comparisonTable and multiComparisonTable ("flight" covers "flight:0", "flight:1"…).
  compare_rows: ['total', 'why', 'flight', 'between', 'bags', 'stay', 'class', 'reviews', 'cancel', 'warnings', 'prices'],
  plan_page: ['why', 'journey', 'flight_timeline', 'stays', 'breakdown', 'book'],
  emphasis: ['total', 'flight', 'stops', 'layover', 'bags', 'stay', 'walk', 'class', 'reviews', 'cancel', 'story'],
};

// Phase 1: `cards` waits for phase 2; `found_flights` only exists on the
// no-plan page, which keeps its fixed layout.
const LAYOUT_DROPPED = { plans_page: ['cards', 'found_flights'] };

// Today's order of each list, and the items that are always shown.
const DEFAULTS = {
  plans_page: ['lead', 'notes', 'compare_table', 'how_we_picked'],
  compare_rows: LAYOUT_LIBRARY.compare_rows,
  plan_page: LAYOUT_LIBRARY.plan_page,
};
const REQUIRED = {
  // compare_table carries Total and Prices checked; the honesty note sits under it; notes carry warnings.
  plans_page: ['notes', 'compare_table', 'how_we_picked'],
  compare_rows: ['total', 'prices'],
  // The Plan page never hides a part of the trip: other unlisted sections follow the listed ones.
  plan_page: ['breakdown', 'book'],
};
// Emphasis id → the compare row it highlights.
const EMPHASIS_ROW = { walk: 'stay', stops: 'flight', layover: 'flight', story: 'stay' };

const WHY_MAX_CHARS = 140;

/**
 * Put each missing required id back in its default place: just before the
 * first listed item that comes after it in the default order, else at the end
 * (so Total goes first and Prices checked last).
 */
function withRequired(list, defaults, required) {
  const out = [...list];
  for (const id of required) {
    if (out.includes(id)) continue;
    const at = out.findIndex((d) => defaults.indexOf(d) > defaults.indexOf(id));
    out.splice(at < 0 ? out.length : at, 0, id);
  }
  return out;
}

function cleanList(raw, name, dropped) {
  const lib = LAYOUT_LIBRARY[name];
  const skip = LAYOUT_DROPPED[name] || [];
  const out = [];
  for (const id of Array.isArray(raw) ? raw : []) {
    if (typeof id !== 'string' || !lib.includes(id) || skip.includes(id)) { dropped.push(`${name}:${String(id).slice(0, 30)}`); continue; }
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Roadmap #2 (c): may an AI why line stand beside the code-built trade-off?
 * No when it says the price goes the other way, calls a changed part "same" (or a
 * same part changed), or has a number the trade-off line doesn't. The code line wins.
 */
export function aiAgrees(line, t) {
  if (!line || !t) return false;
  const l = String(line).toLowerCase();
  if (t.delta > 0 && /\b(cheaper|saves?|saving|less expensive|costs? less|lower (price|total))\b/.test(l)) return false;
  if (t.delta < 0 && /\b(pricier|more expensive|costs? more|extra cost|higher (price|total))\b/.test(l)) return false;
  if (t.delta === 0 && /\b(cheaper|pricier|more expensive|costs? (more|less)|saves?)\b/.test(l)) return false;
  const sameFlight = t.same === 'flight' || t.same === 'flights';
  const sameStay = t.same === 'stay' || t.same === 'stays';
  if (!sameFlight && /\bsame flights?\b/.test(l)) return false;
  if (!sameStay && /\bsame (stays?|hotels?)\b/.test(l)) return false;
  if (sameFlight && /\b(another|different|other|faster|shorter|nonstop) flights?\b/.test(l)) return false;
  if (sameStay && /\b(another|different|other|better|closer|nicer) (stays?|hotels?)\b/.test(l)) return false;
  const ok = new Set(numbersIn(t.line));
  return numbersIn(line).every((n) => ok.has(n));
}

/** Numbers as written in a text ("$3,008" → 3008, "8.7" → 8.7, "9 min" → 9). */
export function numbersIn(text) {
  return (String(text).match(/\d+(?:[.,]\d+)*/g) || []).map((s) => Number(s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.')));
}

/** Every number in the plan summary, from number values and from numbers inside its strings. */
function summaryNumbers(summary) {
  const nums = new Set();
  const walk = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) nums.add(v);
    else if (typeof v === 'string') numbersIn(v).forEach((n) => nums.add(n));
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(summary);
  return nums;
}

/**
 * Check a layout plan from the model against the library and the plan summary.
 * summary = { plans: [{ key, ... }] } (the same summary the model was given).
 * Returns { layout, dropped }; layout is null when the input is not an object.
 */
export const AREA_MAX_CHARS = 60;
/** "Stays with a story": the AI's short phrase on what makes a hotel notable ("former royal palace"). */
export const STORY_MAX_CHARS = 50;

export function checkLayout(raw, summary) {
  const dropped = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { layout: null, dropped: ['not_an_object'] };
  const keys = new Set(((summary && summary.plans) || []).map((p) => p.key));
  const allowed = summaryNumbers(summary);
  const why = {};
  for (const w of Array.isArray(raw.why_lines) ? raw.why_lines : []) {
    const key = w && w.plan;
    const line = w && typeof w.line === 'string' ? w.line.trim().replace(/\s+/g, ' ') : '';
    if (!keys.has(key) || !line || key in why) { dropped.push(`why_lines:${String(key).slice(0, 30)}`); continue; }
    if (line.length > WHY_MAX_CHARS || numbersIn(line).some((n) => !allowed.has(n))) { dropped.push(`why_lines:${key}`); continue; }
    why[key] = line;
  }
  // Decision #65: the 2 alternatives, only keys of options in the summary; caveat lines checked like why lines.
  const alternatives = [];
  for (const k of Array.isArray(raw.alternatives) ? raw.alternatives : []) {
    if (k === 'cheapest' || !keys.has(k) || alternatives.includes(k)) { dropped.push(`alternatives:${String(k).slice(0, 30)}`); continue; }
    if (alternatives.length < 2) alternatives.push(k);
  }
  const caveats = {};
  for (const w of Array.isArray(raw.why_lines) ? raw.why_lines : []) {
    const key = w && w.plan;
    const line = w && typeof w.caveat === 'string' ? w.caveat.trim().replace(/\s+/g, ' ') : '';
    if (!line || !keys.has(key) || key in caveats) continue;
    if (line.length > WHY_MAX_CHARS || numbersIn(line).some((n) => !allowed.has(n))) { dropped.push(`caveat:${key}`); continue; }
    caveats[key] = line;
  }
  // Roadmap #9: area notes, only for hotels in the summary; any number, or a long line, is dropped.
  const names = new Set(((summary && summary.hotels) || []).map((h) => h.name));
  // One item per hotel carries its area words, its transfer words (roadmap #24) and its story ("Stays with a
  // story"); each part is checked on its own (no digits, a length cap), so one bad part never drops the others.
  const area = {};
  const transfer = {};
  const stories = {};
  const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '') : '');
  for (const a of Array.isArray(raw.area_notes) ? raw.area_notes : []) {
    const name = a && a.hotel;
    if (!names.has(name)) continue;
    const tag = String(name).slice(0, 30);
    const words = clean(a.words);
    if (words && !(name in area)) {
      if (words.length > AREA_MAX_CHARS || /\d/.test(words)) dropped.push(`area:${tag}`);
      else area[name] = words.charAt(0).toUpperCase() + words.slice(1);
    }
    // The page writes "most visitors take …", so a repeated lead-in is trimmed; the distance is ours, never the AI's.
    const xfer = clean(a.transfer).replace(/^most visitors (take|use)\s+/i, '');
    if (xfer && !(name in transfer)) {
      if (xfer.length > AREA_MAX_CHARS || /\d/.test(xfer)) dropped.push(`transfer:${tag}`);
      else transfer[name] = xfer.replace(/^(The|A|An) /, (m) => m.toLowerCase()); // it follows "most visitors take"
    }
    const story = clean(a.story);
    if (story && !(name in stories)) {
      if (story.length > STORY_MAX_CHARS || /\d/.test(story)) dropped.push(`story:${tag}`);
      else stories[name] = story;
    }
  }
  const lists = {};
  for (const name of ['plans_page', 'compare_rows', 'plan_page']) {
    lists[name] = withRequired(cleanList(raw[name], name, dropped), DEFAULTS[name], REQUIRED[name]);
  }
  return {
    layout: { ...lists, emphasis: cleanList(raw.emphasis, 'emphasis', dropped).slice(0, 3), why_lines: why, alternatives, caveat_lines: caveats, area_notes: area, transfer_notes: transfer, stories },
    dropped,
  };
}

const baseId = (id) => String(id).split(':')[0];

/**
 * Order compare-table rows by the layout. Returns { rows, more }: `rows` in the
 * plan's order (Total and Prices checked always among them), `more` the rows it
 * didn't list, in their usual order, for "More details". Emphasized rows get
 * `emph: true`; the Why row uses the checked why lines where there is one.
 * With no layout: { rows, more: [] }, unchanged.
 */
export function layoutRows(rows, layout, planKeys = []) {
  if (!layout) return { rows, more: [] };
  // Only rows this trip actually has (live: the model listed 'between' on a one-city trip).
  const has = new Set(rows.map((r) => String(r.id).split(':')[0]));
  const order = withRequired((layout.compare_rows || []).filter((id) => LAYOUT_LIBRARY.compare_rows.includes(id) && (has.size === 0 || has.has(id))), DEFAULTS.compare_rows, REQUIRED.compare_rows);
  const emph = new Set((layout.emphasis || []).map((e) => EMPHASIS_ROW[e] || e));
  const why = layout.why_lines || {};
  const dress = (row) => {
    let out = emph.has(baseId(row.id)) ? { ...row, emph: true } : row;
    if (row.id === 'why' && planKeys.some((k) => why[k])) {
      // Roadmap #2 (c): an alternative keeps its code-built trade-off; the AI line joins it only when it agrees.
      out = { ...out, cells: row.cells.map((c, i) => {
        const w = why[planKeys[i]];
        if (!w) return c;
        if (c.tradeoff) return aiAgrees(w, c.tradeoff) ? { ...c, sub: w } : c;
        return { ...c, main: w };
      }) };
    }
    return out;
  };
  // Decision #68 (P4-3): the AI orders every row but the anchor: Total stays first.
  if (order.includes('total')) order.splice(order.indexOf('total'), 1), order.unshift('total');
  const listed = order.flatMap((id) => rows.filter((r) => baseId(r.id) === id));
  const more = rows.filter((r) => !order.includes(baseId(r.id)));
  return { rows: listed.map(dress), more: more.map(dress) };
}

/** The section order for 'plans_page' or 'plan_page'; with no layout, today's order. */
export function layoutSections(layout, page) {
  if (!layout || !Array.isArray(layout[page])) return page === 'plans_page' ? DEFAULTS.plans_page.filter((id) => id !== 'lead') : DEFAULTS[page];
  const listed = layout[page].filter((id) => LAYOUT_LIBRARY[page].includes(id) && !(LAYOUT_DROPPED[page] || []).includes(id));
  const order = withRequired(listed, DEFAULTS[page], REQUIRED[page]);
  if (page !== 'plan_page') return order;
  // Plan page: unlisted sections keep their usual place after the listed ones.
  const all = [...order, ...DEFAULTS.plan_page.filter((id) => !order.includes(id))];
  // Decision #68 (P4-3): the journey is the plan's spine, so it leads (after the why line under the title).
  const pinned = ['why', 'journey'].filter((id) => all.includes(id));
  return [...pinned, ...all.filter((id) => !pinned.includes(id))];
}
