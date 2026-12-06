// Intake agent: Claude Haiku reads the traveler's words into a brief.
//
// Every call goes through the cost guard: reserve the worst case (prompt
// estimate + max_tokens), call, then settle to the real cost from `usage`.
// One retry at most, only on a timeout or a 5xx; never on 429 (rate limit).
// Whatever goes wrong, the caller falls back to the keyword parser.
//
// Speed (2026-11-22, loop-log READ-1): Claude Haiku 5.5 thinks before it answers unless told not to; on the
// reading that was ~1,000–1,400 of ~1,500 output tokens and ~6 s of a ~7.5 s call (prod p50 8.0 s). The
// reading fills a template, so it runs without thinking (~480 output tokens, ~2.2 s). Measured on 10 texts × 2:
// without thinking Haiku wrote a past year for ~1 reading in 4, so the system prompt now carries the calendar
// fact (the next time each month comes, lib/intake/schema.ts calendarLine); with it 0 of 20. The fixed part
// (the schema the API puts in front, and the system prompt) is cached: ~6,300 tokens read at 0.1×.

import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import { llmUsd, llmUsdCached } from '../cost.ts';
import type { FetchLike } from '../http.ts';
import { HttpError, describeHttpError, fetchJsonEdgeRetry } from '../http.ts';
import { llmLogLine, tokensOf, type LlmTokens } from '../llm-log.ts';
import { readingSchema, systemPrompt } from './schema.ts';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2026-10-21';

/**
 * HF-403 (live, rev 00194: every call from Cloud Run got a 403 with no API error in it): a failed call, in
 * one server log line: `[tag] Anthropic HTTP 403 (text/html; request-id …; cf-ray …): body "…"`. A timeout
 * says so. Never the request headers, never a key.
 */
export function logAnthropicError(tag: string, e: unknown, note = ''): void {
  if (e instanceof HttpError) console.warn(`[${tag}] Anthropic ${describeHttpError(e)}${note}`);
}

/**
 * Every Anthropic call: fetchJson to the Messages API with one more try after an edge 403 (a 403 with no
 * JSON error body), logged as it happens. A JSON 4xx is never tried again.
 */
export function fetchAnthropic(fetchFn: FetchLike, init: any, timeoutMs: number, tag: string): Promise<any> {
  return fetchJsonEdgeRetry(fetchFn, ANTHROPIC_URL, init, timeoutMs, (e) => logAnthropicError(tag, e, '; one more try'));
}
/** The reading alone, with no thinking: 410–620 tokens on 20 measured readings; a long 2-city text with 3 questions ≈ 900. */
export const INTAKE_MAX_TOKENS = 1500;

export type LlmReading = any;
export type LlmResult =
  | { ok: true; reading: LlmReading; usd: number; tokens: { input: number; output: number; cache_read: number; cache_write: number }; ms: number }
  | { ok: false; reason: string; usd: number; ms: number };

export function buildRequest(text: string, today: string, places: any, s: Settings, profile = '') {
  return {
    model: s.llm.model,
    max_tokens: INTAKE_MAX_TOKENS,
    // The fixed part is cached (5 min): the schema the API puts in front of the system prompt, and the prompt
    // (it changes once a day, with today's date).
    system: [{ type: 'text', text: systemPrompt(places, today), cache_control: { type: 'ephemeral' } }],
    // PROFILE-1: their saved profile beside their words (facts; the words win), never inside the cached prefix.
    messages: [{ role: 'user', content: profile ? [{ type: 'text', text: text.slice(0, 1000) }, { type: 'text', text: profile.slice(0, 400) }] : text.slice(0, 1000) }],
    // A template to fill: no thinking (it was ~6 s of the reading).
    thinking: { type: 'disabled' },
    // Structured outputs: the reply is JSON matching this schema, in the text block.
    output_config: { format: { type: 'json_schema', schema: readingSchema(places) } },
  };
}

export async function readWithHaiku(text: string, today: string, places: any, deps: { settings: Settings; budget: Budget; fetch: FetchLike; profile?: string }): Promise<LlmResult> {
  const { settings: s, budget } = deps;
  const started = Date.now();
  const req = buildRequest(text, today, places, s, deps.profile || '');
  // Rough token estimate: ~3 characters per token on the current tokenizer.
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  const worst = llmUsd({ input_tokens: estIn, output_tokens: INTAKE_MAX_TOKENS }, s);
  let spent = 0;
  let tokens: LlmTokens | undefined;
  // One timing line per reading (all tries): ms, tokens, usd, ok or why not.
  const done = <T extends LlmResult>(r: T): T => {
    console.log(llmLogLine('intake', 'reading', r.ms, tokens, r.usd, r.ok ? 'ok' : r.reason));
    return r;
  };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await budget.reserveLlm(worst);
    if (!res.ok) return done({ ok: false, reason: res.reason!, usd: spent, ms: Date.now() - started });
    try {
      const body = await fetchAnthropic(deps.fetch, {
        method: 'POST',
        headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(req),
      }, s.timeouts.llmMs, 'intake');
      const usd = body.usage ? llmUsdCached(body.usage, s) : worst;
      await budget.settleLlm(res.reserved!, usd);
      spent += usd;
      tokens = tokensOf(body.usage);
      const textBlock = (body.content || []).find((b: any) => b.type === 'text');
      if (body.stop_reason === 'max_tokens' || !textBlock) return done({ ok: false, reason: 'incomplete_output', usd: spent, ms: Date.now() - started });
      let reading;
      try { reading = JSON.parse(textBlock.text); } catch { return done({ ok: false, reason: 'invalid_json', usd: spent, ms: Date.now() - started }); }
      const t = tokens || { in: 0, out: 0, cache_read: 0, cache_write: 0 };
      return done({ ok: true, reading, usd: spent, tokens: { input: t.in, output: t.out, cache_read: t.cache_read, cache_write: t.cache_write }, ms: Date.now() - started });
    } catch (e: any) {
      // A failed request isn't billed; release the reservation.
      await budget.settleLlm(res.reserved!, 0);
      // P0: say why in the server log: the API's error type and message, never headers or keys.
      logAnthropicError('intake', e);
      const retryable = e instanceof HttpError && (e.status === 0 || e.status >= 500);
      if (!retryable || attempt === 2) {
        const reason = e instanceof HttpError ? (e.status === 429 ? 'rate_limited' : e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
        return done({ ok: false, reason, usd: spent, ms: Date.now() - started });
      }
    }
  }
  return done({ ok: false, reason: 'error', usd: spent, ms: Date.now() - started });
}
