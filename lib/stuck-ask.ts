// STUCK-1 (Kamal, 2026-12-07, "Yes, both"): right after a search ends with no flights (result.no_flights) or a flight
// search that failed (result.search_failed), one tiny Haiku call reads the moment and writes the question line, and
// picks ask_as (popup or chat). No code rule like "no flights → always popup" (#57): the AI decides from the moment.
//
//   askStuck(kind, fact, brief, deps) → { line, ask_as } | null      (null: no key, cap, timeout, bad reply)
//
// Template per #58: a JSON schema whose descriptions carry the meaning; the cached system prompt; reserve the worst
// case, settle the real usage. Checked in code for type and size only, and that every number in the line is one the
// facts hold (a time or a price is a fact, never the AI's). When it fails the page asks in the chat and shows a notice.
// About $0.0003 per occurrence.

import type { Settings } from './settings.ts';
import type { Budget } from './cost.ts';
import { llmUsd, llmUsdCached } from './cost.ts';
import { llmLogLine, tokensOf } from './llm-log.ts';
import type { FetchLike } from './http.ts';
import { HttpError } from './http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from './intake/haiku.ts';
import { ASK_AS, ASK_AS_DESC, askAsOf } from '../src/curation/ask-as.js';

export const STUCK_MAX_TOKENS = 300;
export const STUCK_TIMEOUT_MS = 6000;
export const STUCK_LINE_MAX = 260;

export type StuckDeps = { settings?: Settings | null; budget: Budget; fetch: FetchLike; runId?: string };
export type StuckAsk = { line: string; ask_as: 'popup' | 'chat' };

export function stuckSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['line', 'ask_as'],
    properties: {
      line: { type: 'string', description: 'What the planner says now, in one or two short sentences: what happened (the search found no flights to that airport, or the flight search did not finish, so it is not known yet) and the one question that lets the trip go on (which of the airports listed to search instead, best first, or whether to try again). Plain words, as to a friend. Name airports as "City (CODE)". No number, time, date or price that is not in the facts.' },
      ask_as: { type: 'string', enum: ASK_AS, description: `${ASK_AS_DESC} Judge from the moment described in the facts.` },
    },
  };
}

export function stuckSystemPrompt(): string {
  return [
    'You are the trip planner speaking to a traveler at one moment: their search just ended without a usable flight.',
    'You get the facts of that moment. Write the line to say and choose how to ask it. Never invent a flight, a price or a ride time.',
  ].join('\n');
}

const label = (o: any) => (o && o.airport ? `${o.city || o.airport} (${o.airport})` : '');
const ride = (o: any) => (o && Number.isInteger(o.minutes) && o.minutes > 0 ? `about ${Math.floor(o.minutes / 60) ? `${Math.floor(o.minutes / 60)}h ` : ''}${o.minutes % 60 ? `${o.minutes % 60} min` : ''}`.trim() + (o.mode ? ` by ${o.mode}` : '') + ` (${o.minutes} min)` : '');

/** The facts of the moment, as plain lines (only what the code knows). */
export function stuckFacts(kind: 'no_flights' | 'search_failed', fact: any, brief: any): string {
  const d = brief && brief.dates ? brief.dates : {};
  const opts = Array.isArray(fact && fact.options) ? fact.options : [];
  const tried = kind === 'no_flights' ? (Array.isArray(fact.tried) ? fact.tried : []) : (fact && fact.airport ? [fact.airport] : []);
  return [
    `Outcome: ${kind === 'no_flights' ? 'the flight search answered and found no usable flight' : `the flight search did not finish (${fact && fact.reason === 'timeout' ? 'it timed out' : 'an error'}), so it is not known whether flights go there`}.`,
    `Place: ${(fact && fact.place) || (brief && brief.destination && brief.destination.value) || ''}.`,
    d.start ? `Dates: ${d.start} to ${d.end || d.start}.` : '',
    tried.length ? `Flights searched to: ${tried.map(label).join(', ')}.` : '',
    opts.length ? `Other airports, best first (the planner's ranking): ${opts.map((o: any) => [label(o), ride(o), o.why].filter(Boolean).join(', ')).join('; ')}.` : 'No other airport is known for this place.',
    kind === 'search_failed' ? 'The traveler can try the same search again.' : '',
    'Moment: the traveler started this search and has been waiting on the results page, which now shows no plans. The chat is a side panel. The trip cannot go on until they choose.',
  ].filter(Boolean).join('\n');
}

export function buildStuckRequest(facts: string, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: STUCK_MAX_TOKENS,
    system: [{ type: 'text', text: stuckSystemPrompt(), cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: facts }],
    thinking: { type: 'disabled' }, // one short line from given facts
    output_config: { format: { type: 'json_schema', schema: stuckSchema() } },
  };
}

/** The reply checked: types, size, and no number the facts don't hold. null when it fails. */
export function checkStuck(raw: any, facts: string): StuckAsk | null {
  if (!raw || typeof raw !== 'object' || typeof raw.line !== 'string') return null;
  const line = raw.line.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!line || line.length > STUCK_LINE_MAX) return null;
  const have = new Set(facts.match(/\d+/g) || []);
  if ((line.match(/\d+/g) || []).some((n: string) => !have.has(n))) return null;
  return { line, ask_as: askAsOf(raw.ask_as) as 'popup' | 'chat' };
}

/** One call; never throws. */
export async function askStuck(kind: 'no_flights' | 'search_failed', fact: any, brief: any, deps: StuckDeps): Promise<StuckAsk | null> {
  const s = deps.settings;
  if (!s || !s.keys || !s.keys.anthropic || !s.searchEnabled) return null;
  const facts = stuckFacts(kind, fact, brief);
  const req = buildStuckRequest(facts, s);
  const worst = llmUsd({ input_tokens: Math.ceil(JSON.stringify(req).length / 3), output_tokens: STUCK_MAX_TOKENS }, s);
  const res = await deps.budget.reserveLlm(worst);
  if (!res.ok) { console.log(llmLogLine('stuck', kind, 0, undefined, 0, res.reason || 'llm_cap')); return null; }
  const started = Date.now();
  let body: any;
  try {
    body = await fetchAnthropic(deps.fetch, {
      method: 'POST',
      headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body: JSON.stringify(req),
    }, STUCK_TIMEOUT_MS, 'stuck');
  } catch (e: any) {
    await deps.budget.settleLlm(res.reserved!, 0);
    logAnthropicError('stuck', e);
    console.log(llmLogLine('stuck', kind, Date.now() - started, undefined, 0, e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error'));
    return null;
  }
  const usd = body && body.usage ? llmUsdCached(body.usage, s) : worst;
  await deps.budget.settleLlm(res.reserved!, usd);
  const text = (body && body.content || []).find((b: any) => b.type === 'text');
  let raw: any = null;
  if (body && body.stop_reason !== 'max_tokens' && text) { try { raw = JSON.parse(text.text); } catch { raw = null; } }
  const out = checkStuck(raw, facts);
  console.log(llmLogLine('stuck', `${deps.runId || ''} ${kind}`.trim(), Date.now() - started, tokensOf(body && body.usage), usd, out ? `ok ask_as=${out.ask_as}` : 'invalid_output'));
  return out;
}
