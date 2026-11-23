// Ask Itinera, guardrail G3 (docs/specs/ask-itinera.md): the facts check on the reply's text.
// A part with a price, clock time, duration, rating, temperature, phone number or URL keeps it only
// when that figure appears, normalised, in the snapshot or in this message's tool results.
// Same patterns as the city guide's hasUnvouchedFact (lib/city-guide.ts), plus durations and °C/°F.
// This is a check on facts, not a reading of the traveler's words (#57): no meaning is inferred here.

import { hasUnvouchedFact } from '../city-guide.ts';
import { tripShape } from './snapshot.ts';

export const LEFT_OUT_TEXT = "We left out a figure we couldn't check. Prices and times on this page come from the offers.";

export type Evidence = { money: Set<number>; minutes: Set<number>; clocks: Set<string>; ratings: Set<number>; temps: Set<number>; text: string };

const PRICE_KEY = /total|price|fare|nightly|amount|budget|usd|delta|fee|cost|saving|adult|child/i;
const MIN_KEY = /min|minutes/i;
const RATING_KEY = /rating|score|stars|review/i;
const round2 = (n: number) => Math.round(n * 100) / 100;

const CLOCK_RE = /\b(\d{1,2}):(\d{2})\s*(am|pm|a\.m\.|p\.m\.)?|\b(\d{1,2})\s?(am|pm|a\.m\.|p\.m\.)/gi;
const MONEY_RE = /[$€£]\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:usd|dollars?|eur|euros?|€)/gi;
const DUR_RE = /\b(\d{1,3})\s?h(?:ours?|rs?)?\b(?:\s?(\d{1,2})\s?m(?:in(?:utes?)?)?\b)?|\b(\d{1,4})\s?(?:m|min|mins|minutes)\b/gi;
const RATING_RE = /\b(\d{1,2}(?:[.,]\d)?)\s?\/\s?(?:5|10)\b|\b(\d(?:[.,]\d)?)\s?(?:-?stars?|★)/gi;
const TEMP_RE = /(-?\d{1,3})\s?°\s?[CF]?|(-?\d{1,3})\s?(?:degrees|deg)\b/gi;
const URL_RE = /https?:\/\/[^\s)]+|www\.[^\s)]+|\b[a-z0-9-]+\.(?:com|org|net|pt|es|fr|it|de|uk|io|co|travel|info)\b[^\s)]*/gi;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/g;

const num = (s: string) => Number(String(s).replace(/,/g, '').replace(/(\d),(\d)$/, '$1.$2'));
function clock24(h: number, m: number, ap?: string): string | null {
  if (!Number.isFinite(h) || !Number.isFinite(m) || m > 59) return null;
  const p = (ap || '').toLowerCase().replace(/\./g, '');
  if (p === 'pm' && h < 12) h += 12;
  if (p === 'am' && h === 12) h = 0;
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Every figure in what we sent the model (snapshot) and what our tools returned this message. */
export function buildEvidence(...sources: unknown[]): Evidence {
  const ev: Evidence = { money: new Set(), minutes: new Set(), clocks: new Set(), ratings: new Set(), temps: new Set(), text: '' };
  const texts: string[] = [];
  const addNumber = (n: number, key: string) => {
    if (!Number.isFinite(n)) return;
    if (RATING_KEY.test(key)) ev.ratings.add(round2(n));
    if (PRICE_KEY.test(key)) { ev.money.add(Math.round(n)); ev.money.add(round2(n)); }
    if (MIN_KEY.test(key)) ev.minutes.add(Math.round(n));
  };
  const addText = (s: string) => {
    texts.push(s);
    for (const m of s.matchAll(/\b(\d{4})-\d{2}-\d{2}T(\d{2}):(\d{2})/g)) ev.clocks.add(`${m[2]}:${m[3]}`);
    for (const m of s.matchAll(CLOCK_RE)) {
      const c = m[4] ? clock24(Number(m[4]), 0, m[5]) : clock24(Number(m[1]), Number(m[2]), m[3]);
      if (c) ev.clocks.add(c);
    }
    for (const m of s.matchAll(MONEY_RE)) { const n = num(m[1] || m[2]); ev.money.add(Math.round(n)); ev.money.add(round2(n)); }
    for (const m of s.matchAll(DUR_RE)) ev.minutes.add(m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] || 0));
    for (const m of s.matchAll(RATING_RE)) ev.ratings.add(round2(num(m[1] || m[2])));
    for (const m of s.matchAll(TEMP_RE)) ev.temps.add(round2(num(m[1] || m[2])));
  };
  const walk = (v: any, key: string, depth: number) => {
    if (depth > 12 || v === null || v === undefined) return;
    if (typeof v === 'number') addNumber(v, key);
    else if (typeof v === 'string') addText(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key, depth + 1));
    else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  for (const s of sources) walk(s, '', 0);
  ev.text = texts.join('\n').toLowerCase();
  return ev;
}

/** The figures in one text that we could not find in the evidence ([] = the text is fine). */
export function unvouched(text: string, ev: Evidence): string[] {
  const bad: string[] = [];
  const t = String(text || '');
  for (const m of t.matchAll(MONEY_RE)) { const n = num(m[1] || m[2]); if (!ev.money.has(Math.round(n)) && !ev.money.has(round2(n))) bad.push(m[0]); }
  for (const m of t.matchAll(CLOCK_RE)) {
    const c = m[4] ? clock24(Number(m[4]), 0, m[5]) : clock24(Number(m[1]), Number(m[2]), m[3]);
    if (!c || !ev.clocks.has(c)) bad.push(m[0]);
  }
  for (const m of t.matchAll(DUR_RE)) {
    const mins = m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] || 0);
    if (!ev.minutes.has(mins)) bad.push(m[0]);
  }
  for (const m of t.matchAll(RATING_RE)) { const n = round2(num(m[1] || m[2])); if (!ev.ratings.has(n)) bad.push(m[0]); }
  for (const m of t.matchAll(TEMP_RE)) { const n = round2(num(m[1] || m[2])); if (!ev.temps.has(n)) bad.push(m[0]); }
  for (const m of t.matchAll(URL_RE)) { const u = m[0].toLowerCase().replace(/^https?:\/\//, '').replace(/[.,;]+$/, ''); if (!ev.text.includes(u)) bad.push(m[0]); }
  for (const m of t.matchAll(PHONE_RE)) {
    const digits = m[0].replace(/\D/g, '');
    // A phone-like run of digits that is really a price, a date or a list of numbers we sent is not a phone.
    if (digits.length >= 7 && !ev.text.replace(/\D/g, ' ').includes(digits) && !/^\d{4}-\d{2}-\d{2}$/.test(m[0].trim())) bad.push(m[0]);
  }
  // Anything the city guide's own check catches that the patterns above missed (e.g. "9.1 stars").
  if (!bad.length && hasUnvouchedFact(t)) {
    const rest = [MONEY_RE, CLOCK_RE, DUR_RE, RATING_RE, TEMP_RE, URL_RE, PHONE_RE, /\b\d{4}-\d{2}-\d{2}\b/g].reduce((x, re) => x.replace(re, ' '), t);
    if (hasUnvouchedFact(rest)) bad.push('figure');
  }
  return bad;
}

export type Part = { text: string; source: string };

/** A price, clock time, duration or rating in the text: a fact from the offers (hotfix: only such parts say "From the offers"). */
export function hasOfferFigure(text: string): boolean {
  const t = String(text || '');
  return [MONEY_RE, CLOCK_RE, DUR_RE, RATING_RE].some((re) => { re.lastIndex = 0; const hit = re.test(t); re.lastIndex = 0; return hit; });
}

/** G3 over the reply's parts: a part with an unvouched figure is dropped and the "We left out" line added once. */
export function checkParts(parts: Part[], ev: Evidence): { parts: Part[]; dropped: number } {
  const kept: Part[] = [];
  let dropped = 0;
  for (const p of parts) {
    if (unvouched(p.text, ev).length) dropped += 1; else kept.push(p);
  }
  if (dropped) kept.push({ text: LEFT_OUT_TEXT, source: 'missing' });
  return { parts: kept, dropped };
}

// ---- SWAP-1 (Kamal, live: asked to put Porto first on a Lisbon + Porto trip, the search ran Porto only, and the reply
// insisted the page showed the plan he asked for) ----
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * A reply that claims a trip shape the page doesn't have: two cities ("both cities") when the trip is one city, or two
 * cities in an order ("Porto then Lisbon", "Porto → Lisbon", "Porto first") the trip doesn't have. A check of what the
 * reply asserts against the brief, not a reading of the traveler's words. → '' or the trip actually on the page.
 */
export function tripClaimGap(text: string, brief: any, places: any): string {
  if (!brief || !text) return '';
  const t = String(text).toLowerCase();
  const multi = Array.isArray(brief.cities) && brief.cities.length > 1;
  const trip: string[] = multi ? brief.cities.map((c: any) => c.value) : [brief.destination && brief.destination.value].filter(Boolean);
  const home = brief.origin && brief.origin.value;
  const shape = tripShape(brief, places);
  if (!multi && /\b(both|two|2) cities\b/.test(t)) return shape;
  const named = Object.entries(places?.cities || {}).map(([k, c]: any) => [k, String(c.name || k).toLowerCase()] as [string, string])
    .filter(([k, nm]) => k !== home && nm.length > 2 && t.includes(nm));
  for (const [ka, a] of named) for (const [kb, b] of named) {
    if (ka === kb) continue;
    if (!new RegExp(`\\b${escRe(a)}\\s*(?:,?\\s*(?:and )?then|→|->|,? followed by|first,? then)\\s*${escRe(b)}\\b`).test(t)) continue;
    if (!(multi && trip[0] === ka && trip[1] === kb)) return shape;
  }
  for (const [k, nm] of named) if (new RegExp(`\\b${escRe(nm)} first\\b`).test(t) && !(multi && trip[0] === k)) return shape;
  return '';
}
