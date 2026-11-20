// P0 (Kamal, live rev 00019): "the Find plans button doesn't work". After an
// edit, Find plans re-read the trip (R34) and, when the re-read came back with
// a question or a guess, silently stayed on Check your trip. Now:
//   1. what the traveler set by hand survives, and nothing already answered is asked again;
//   2. only a genuinely new question stops the search, and the page points at it;
//   3. a failed or slow (> 3 s) re-read searches with the current brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrip, setBriefField } from '../src/intake/parse.js';
import { briefForSearch, keepAnswered, REREAD_TIMEOUT_MS, ONE_MORE_TEXT } from '../src/ui/app.js';
import { places, TODAY } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(ROOT, 'src/ui/app.js'), 'utf8');

/** A backend whose reader is the keyword parser (what live does while the Claude intake fails). */
const keywordBackend = () => {
  const b = { calls: 0, async read(text, today) { b.calls += 1; return { brief: parseTrip(text, places, today), note: 'Read by keywords (our AI reader was unavailable)' }; } };
  return b;
};
const ok = (b) => !b.unsupported && b.questions.length === 0;

const ROUGH = 'From Seattle, a week in Lisbon in early October with my wife. Around $4k all in.';

test('P0-1: dates picked on Check your trip, a hand-set budget and toggles survive the re-read; no question comes back', async () => {
  let brief = parseTrip(ROUGH, places, TODAY);
  assert.deepEqual(brief.questions.map((q) => q.id), ['dates']);
  const picked = brief.questions[0].options[1].value; // the second week offered (Oct 5 – 12 since dates-fix §2)
  brief = setBriefField(brief, 'dates', picked, places);
  brief = setBriefField(brief, 'budget', 3500, places);
  brief = setBriefField(brief, 'toggle:free_cancellation_only', { on: true }, places);
  const text = `${ROUGH} Quiet room please.`; // an edit
  const backend = keywordBackend();
  const r = await briefForSearch({ text, lastRead: ROUGH, brief, backend, places, today: TODAY });
  assert.equal(backend.calls, 1);
  assert.ok(ok(r.brief), JSON.stringify(r.brief.questions));
  assert.deepEqual([r.brief.dates.start, r.brief.dates.end, r.brief.dates.mark], [picked.start, picked.end, 'set']);
  assert.deepEqual([r.brief.budget.amount, r.brief.budget.mark], [3500, 'set']);
  assert.equal(r.brief.toggles.free_cancellation_only.on, true);
  assert.equal(r.note, 'Read by keywords (our AI reader was unavailable)'); // rendered as given
});

test('P0-1: dates the first (Claude) reading had, which the keyword re-read can\'t parse, are not asked again', async () => {
  // As if Claude read exact dates from "early October"; the keyword fallback only sees a window.
  const first = parseTrip(ROUGH, places, TODAY);
  const claude = { ...first, questions: [], dates: { start: '2027-10-02', end: '2027-10-09', nights: 7, mark: 'inferred' } };
  const brief = keepAnswered(first, claude, places); // what keepAnswered does with a fresh dates question
  assert.ok(ok(brief));
  assert.equal(brief.dates.start, '2027-10-02');
  // Travelers Claude read ("for the two of us") that keywords miss are kept too.
  const noWho = parseTrip('From Seattle, a week in Lisbon, Oct 4 – 11, around $4k.', places, TODAY);
  assert.deepEqual(noWho.questions.map((q) => q.id), ['travelers']);
  const had = { ...noWho, questions: [], travelers: { adults: 2, children: [], mark: 'read', ages_missing: false } };
  assert.equal(keepAnswered(noWho, had, places).travelers.adults, 2);
  assert.ok(ok(keepAnswered(noWho, had, places)));
});

test('P0-2: a genuinely new question still stops the search: another month, an ambiguous place, a second destination', () => {
  const old = setBriefField(parseTrip(ROUGH, places, TODAY), 'dates', { start: '2027-10-04', end: '2027-10-11' }, places);
  // The traveler rewrote the dates: "mid March". The old October dates must not be kept.
  const march = parseTrip(ROUGH.replace('early October', 'mid March'), places, TODAY);
  assert.deepEqual(keepAnswered(march, { ...old, dates: { ...old.dates, mark: 'read' } }, places).questions.map((q) => q.id), ['dates']);
  // A new destination we must ask about.
  const portland = parseTrip('From Seattle, a week in Portland, Oct 4 – 11, 2 adults', places, TODAY);
  assert.equal(keepAnswered(portland, old, places).questions[0].id, 'destination');
  // A second destination is "not supported yet", not silently Lisbon.
  const two = parseTrip('From Seattle, a week in Lisbon and Rome, Oct 4 – 11, 2 adults', places, TODAY);
  assert.equal(keepAnswered(two, old, places).unsupported, 'destinations');
  // The page then points at it: a lead line, scroll, focus, announcement. Never silent.
  assert.equal(ONE_MORE_TEXT, 'One more thing before we search:');
  const handler = app.slice(app.indexOf('async function readThenSearch()'), app.indexOf('export const ONE_MORE_TEXT'));
  assert.match(handler, /renderTrip\(\);\s*showOneMore\(\);/);
  assert.match(handler, /q\.insertAdjacentHTML\('afterbegin', `<p class="onemore">/);
  assert.match(handler, /scrollIntoView\(/);
  assert.match(handler, /\.focus\(\{ preventScroll: true \}\)/);
  assert.match(handler, /announce\(/);
  // A new unchecked wish alone no longer holds the search back.
  assert.doesNotMatch(handler, /newWish/);
});

test('P0-3: a failed or slow re-read searches with the current brief', async () => {
  const brief = setBriefField(parseTrip(ROUGH, places, TODAY), 'dates', { start: '2027-10-04', end: '2027-10-11' }, places);
  const failing = { async read() { throw new Error('http_400'); } };
  const f = await briefForSearch({ text: `${ROUGH} edit`, lastRead: ROUGH, brief, backend: failing, places, today: TODAY });
  assert.deepEqual([f.brief, f.read, f.fallback], [brief, false, 'failed']);
  const never = { read: () => new Promise(() => {}) };
  const t0 = Date.now();
  const s = await briefForSearch({ text: `${ROUGH} edit`, lastRead: ROUGH, brief, backend: never, places, today: TODAY, timeoutMs: 50 });
  assert.deepEqual([s.brief, s.fallback], [brief, 'slow']);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(REREAD_TIMEOUT_MS, 3000);
  // No edit: no read at all.
  const backend = keywordBackend();
  const same = await briefForSearch({ text: ROUGH, lastRead: ROUGH, brief, backend, places, today: TODAY });
  assert.deepEqual([same.read, backend.calls, same.brief], [false, 0, brief]);
});
