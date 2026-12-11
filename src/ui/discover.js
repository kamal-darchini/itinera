// Discover, phase 1 (docs/specs/discover.md, decision #109): the page's pure parts of "where should I go?".
//
// The chat's discover tool sends ideas: places checked by code (lib/discover.ts), each with code's numbers
// (getting there, door to door, flights "about … cached" or "Fare on search") and the AI's words (why it
// fits, best time). They are drawn as versions on the compare board's own parts: tiles, then Side by side
// with aligned rows. A tile (or "Plan this →") is the pick: the page reads the trip with that place filled
// in, and today's flow goes on (the trip check, then one yes before the paid search).
// Kept in Your trips as one row (no new call to reopen it).

/** The board's version limit (versions.js VERSIONS_MAX; no import, so Your trips can keep a discovery). */
export const IDEAS_MAX = 4;
export const IDEAS_COPY = {
  title: 'Ideas',
  board: 'Side by side',
  close: 'Close',
  plan: 'Plan this →',
  change: 'Change',
  changeWords: 'Fly from ',
  group: 'Ideas for your trip',
  closeOne: 'Close this idea', // COMPARE-2: the × on an idea's tile or board column (free, undoable; the last one has none)
  closed: (name) => `Closed ${name}`,
  undo: 'Undo',
};
export const IDEA_ROWS = [
  ['place', 'Place'], ['why', 'Why it fits'], ['best', 'Best time'], ['there', 'Getting there'],
  ['door', 'Door to door'], ['flights', 'Flights'], ['stay', 'Stay'],
];

const DS_ID_RE = /^[0-9a-f-]{36}$/;
const DS_CARD_RE = /^d[0-9a-z]{1,12}$/;
const DS_KEY_RE = /^[a-z0-9_]{2,40}$/;
const dsT = (v, max) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const dsFin = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e7;

/** One card as kept or received: checked field by field (null when it can't be one). */
export function cleanCard(c) {
  if (!c || typeof c !== 'object' || !DS_CARD_RE.test(String(c.id || '')) || !DS_KEY_RE.test(String(c.key || ''))) return null;
  const name = dsT(c.name, 60);
  if (!name) return null;
  const out = { id: c.id, key: c.key, name, area: dsT(c.area, 60), country: /^[A-Z]{2}$/.test(String(c.country || '')) ? c.country : '', country_name: dsT(c.country_name, 60), kind_word: dsT(c.kind_word, 20) || 'Town',
    why: dsT(c.why, 240), best_time: dsT(c.best_time, 120), month: /^\d{4}-\d{2}$/.test(String(c.month || '')) ? c.month : '', airport: /^[A-Z]{3}$/.test(String(c.airport || '')) ? c.airport : '',
    getting_there: dsT(c.getting_there, 80), door: dsT(c.door, 80), door_estimate: c.door_estimate === true, flights: dsT(c.flights, 60) || 'Fare on search', stay: dsT(c.stay, 60) };
  if (dsFin(c.fare_party)) out.fare_party = Math.round(c.fare_party);
  return out;
}

/** A whole discovery (from the tool, or kept in Your trips): null when it can't be one. */
export function cleanIdeas(raw) {
  if (!raw || typeof raw !== 'object' || !DS_ID_RE.test(String(raw.id || ''))) return null;
  const cards = (Array.isArray(raw.cards) ? raw.cards : []).map(cleanCard).filter(Boolean).slice(0, IDEAS_MAX);
  if (!cards.length) return null;
  const from = raw.from && typeof raw.from === 'object' && DS_KEY_RE.test(String(raw.from.key || '')) ? { key: raw.from.key, name: dsT(raw.from.name, 60) || raw.from.key, said: raw.from.said === true } : null;
  if (!from) return null;
  const int = (n, lo, hi) => (Number.isInteger(n) && n >= lo && n <= hi ? n : -1);
  return { id: raw.id, words: dsT(raw.words, 600), from, month: /^\d{4}-\d{2}$/.test(String(raw.month || '')) ? raw.month : '', start: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.start || '')) ? raw.start : '', end: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.end || '')) ? raw.end : '',
    nights: int(raw.nights, 1, 60), adults: int(raw.adults, 1, 9), children: (Array.isArray(raw.children) ? raw.children : []).filter((a) => Number.isInteger(a) && a >= 0 && a < 18).slice(0, 8), cards };
}

/** "others?": the round's fresh cards join the ones kept (the dropped ones go); never more than the board holds. */
export function mergeIdeas(was, next) {
  if (!was || !next || was.id !== next.id) return next;
  const drop = new Set((next.drop || []).map((x) => String(x).toLowerCase()));
  const kept = was.cards.filter((c) => !drop.has(c.name.toLowerCase()) && !next.cards.some((n) => n.key === c.key));
  return { ...was, cards: [...kept, ...next.cards].slice(0, IDEAS_MAX) };
}

/** The line under the title: where from, confirmed or assumed ("From Seattle?" with Change). */
export const fromLine = (ideas) => `From ${ideas.from.name}${ideas.from.said ? '' : '?'}`;
export const placeSub = (c) => [c.area, c.country_name].filter(Boolean).join(', ');

/** The board's rows: every cell from the card (code's numbers, the AI's words labelled as its read). */
export function ideasBoardModel(ideas) {
  const cols = ideas.cards;
  const cell = { place: (c) => ({ main: c.name, sub: [placeSub(c), c.kind_word].filter(Boolean).join(' · ') }), why: (c) => ({ main: c.why }), best: (c) => ({ main: c.best_time || '—' }),
    there: (c) => ({ main: c.getting_there || '—' }), door: (c) => ({ main: c.door || '—' }), flights: (c) => ({ main: c.flights }), stay: (c) => ({ main: c.stay || '—' }) };
  return { cols, rows: IDEA_ROWS.map(([key, name]) => ({ key, name, cells: cols.map((c) => cell[key](c)) })) };
}

/**
 * The words the page reads as the trip when one is picked: the traveler's own words, then the place and where
 * from as plain words (the reading fills the brief; the place is already known, so no new lookup).
 */
export function pickText(ideas, card) {
  // Live: the words alone lost "5 nights in March, 2 of us" (the chat had them over two turns), so the AI's reading
  // of when, how long and who goes with them; no airport code (the reading looked it up as a city of its own).
  const place = `Going to ${card.name}, ${card.country_name || card.country}.`;
  const when = ideas.start && ideas.end ? `${ideas.start} to ${ideas.end}` : monthWord(ideas.month || card.month);
  const len = ideas.nights > 0 && !(ideas.start && ideas.end) ? `${ideas.nights} nights` : '';
  const kids = ideas.children.length ? ` and ${ideas.children.length === 1 ? 'a child' : `${ideas.children.length} children`} (${ideas.children.join(', ')})` : '';
  const who = ideas.adults > 0 ? `${ideas.adults} adult${ideas.adults === 1 ? '' : 's'}${kids}` : '';
  const trip = [len, when ? `${ideas.start ? '' : 'in '}${when}` : '', who].filter(Boolean).join(', ');
  return `${ideas.words.replace(/[.\s]+$/, '')}. ${place} Flying from ${ideas.from.name}.${trip ? ` ${trip.charAt(0).toUpperCase()}${trip.slice(1)}.` : ''}`.slice(0, 1000);
}
const DS_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthWord = (ym) => { const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); return m ? `${DS_MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };

/** One row in Your trips (the whole discovery kept with it: reopening draws the same cards, 0 calls). */
export function ideasEntry(ideas, now = Date.now()) {
  const words = ideas.words.length > 48 ? `${ideas.words.slice(0, 46).replace(/\s+\S*$/, '')}…` : ideas.words;
  return { run_id: ideas.id, title: `Ideas: ${words}`, seen_at: new Date(now).toISOString(), checked_at: new Date(now).toISOString(), ideas };
}

/** The ideas as the chat's snapshot sees them (names only; the page's own figures stay on the page). */
export const ideasView = (ideas) => (ideas ? { id: ideas.id, names: ideas.cards.map((c) => c.name), keys: ideas.cards.map((c) => c.key), from: ideas.from.key } : null);

/**
 * Live fix (rev 00218): the home confirmed or changed: the same ideas, from there (said), with code's new travel
 * lines where the server sent them (by place). null when it isn't this discovery.
 */
export function homeIdeas(was, raw) {
  if (!was || !raw || raw.id !== was.id || !raw.from || !DS_KEY_RE.test(String(raw.from.key || ''))) return null;
  const from = { key: raw.from.key, name: dsT(raw.from.name, 60) || raw.from.key, said: true };
  const upd = new Map((Array.isArray(raw.cards) ? raw.cards : []).filter((c) => c && DS_KEY_RE.test(String(c.key || ''))).map((c) => [c.key, c]));
  const cards = was.cards.map((c) => {
    const u = upd.get(c.key);
    if (!u) return c;
    const n = { ...c, getting_there: dsT(u.getting_there, 80) || c.getting_there, door: dsT(u.door, 80) || c.door, door_estimate: u.door_estimate === true, flights: dsT(u.flights, 60) || 'Fare on search' };
    if (dsFin(u.fare_party)) n.fare_party = Math.round(u.fare_party); else delete n.fare_party;
    return n;
  });
  return { ...was, from, cards };
}

// ---- HTML (esc from the page) ----------------------------------------------------------------------
function dsHeadHtml(ideas, esc, board) {
  return `<div class="vbhead dshead"><h2 class="vbttl" id="dsTitle" tabindex="-1">${esc(IDEAS_COPY.title)} <span class="ash">· ${esc(ideas.words)}</span></h2>`
    + `<p class="dsfrom small">${esc(fromLine(ideas))} · <button type="button" class="ul" id="dsFrom">${esc(IDEAS_COPY.change)}</button></p>`
    + `<button type="button" class="vbtn" id="${board ? 'dsClose' : 'dsBoard'}" aria-expanded="${board}">${esc(board ? IDEAS_COPY.close : IDEAS_COPY.board)}</button></div>`;
}

/**
 * COMPARE-2 (Kamal: a × on each compare card): an idea's own close button, as on a version (Tab reaches it, Enter or
 * Space presses it, Undo brings it back). The last idea has none.
 */
function dsCloseHtml(c, n, esc) {
  if (n < 2) return '';
  return `<button type="button" class="vx" data-dclose="${esc(c.id)}" aria-label="${esc(`${IDEAS_COPY.closeOne}: ${c.name}`)}" title="${esc(IDEAS_COPY.closeOne)}"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>`;
}
/** The line a × leaves: what was closed, and Undo (0 calls). */
export const ideasClosedHtml = (closed, esc) => (closed ? `<p class="vclosed small" role="status"><span>${esc(IDEAS_COPY.closed(closed.name))}.</span> <button type="button" class="ul" id="dsUndo">${esc(IDEAS_COPY.undo)}</button></p>` : '');
/** An idea closed: the board without it (null when it is the last one, or not there). */
export function closeIdea(ideas, id) {
  const i = ideas ? ideas.cards.findIndex((c) => c.id === id) : -1;
  if (i < 0 || ideas.cards.length < 2) return null;
  return { ideas: { ...ideas, cards: ideas.cards.filter((c) => c.id !== id) }, card: ideas.cards[i], i };
}

export function ideasStripHtml(ideas, esc) {
  const tiles = ideas.cards.map((c) => {
    // Roadmap 13: the tile's name is the words on it (WCAG 2.5.3), read with pauses, then what a tap does.
    const sep = '<span class="sr">, </span>';
    return `<div class="vtw">${dsCloseHtml(c, ideas.cards.length, esc)}<button type="button" class="vtile dstile" data-dpick="${esc(c.id)}">`
      + `<span class="vlab">${esc(c.name)}</span>${sep}<span class="vsub">${esc([placeSub(c), c.kind_word].filter(Boolean).join(' · '))}</span>`
      + `${sep}<span class="vtot num vtq">${esc(c.flights)}</span>${sep}<span class="vline">${esc(c.door)}</span><span class="sr">, ${esc(IDEAS_COPY.plan.replace(' →', ''))}</span></button></div>`;
  }).join('');
  return dsHeadHtml(ideas, esc, false) + `<div class="vstrip"><div class="vtiles" role="group" aria-label="${esc(IDEAS_COPY.group)}">${tiles}</div></div>`;
}

export function ideasBoardHtml(ideas, esc) {
  const m = ideasBoardModel(ideas);
  const n = m.cols.length;
  const heads = m.cols.map((c) => `<div class="vhw">${dsCloseHtml(c, n, esc)}<div class="vhead dshd"><span class="vlab">${esc(c.name)}</span><span class="vsub">${esc(placeSub(c))}</span><span class="vbasis">${esc(c.kind_word)}</span></div></div>`).join('');
  const rows = m.rows.map((r) => `<p class="vrl">${esc(r.name)}</p>${r.cells.map((x, i) => `<div class="vc${r.key === 'why' ? ' dswhy' : ''}"><span class="sr">${esc(m.cols[i].name)}: </span><span class="vm${['door', 'flights'].includes(r.key) ? ' num' : ''}">${esc(x.main)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div>`).join('')}`).join('');
  const picks = m.cols.map((c) => `<div class="vc dsgo"><button type="button" class="btn sm" data-dpick="${esc(c.id)}">${esc(IDEAS_COPY.plan.replace(' →', ''))}<span aria-hidden="true"> →</span><span class="sr">: ${esc(c.name)}</span></button></div>`).join('');
  return dsHeadHtml(ideas, esc, true) + `<div class="vgrid vc${n}">${heads}${rows}<p class="vrl" aria-hidden="true"></p>${picks}</div>`;
}
