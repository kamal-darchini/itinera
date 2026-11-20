// Intake agent: Claude Haiku reads the traveler's words into a brief.
//
// Every call goes through the cost guard: reserve the worst case (prompt
// estimate + max_tokens), call, then settle to the real cost from `usage`.
// One retry at most, only on a timeout or a 5xx; never on 429 (rate limit).
// Whatever goes wrong, the caller falls back to the keyword parser.

import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import { llmUsd, llmWorstCaseUsd } from '../cost.ts';
import type { FetchLike } from '../http.ts';
import { HttpError, fetchJson } from '../http.ts';
import { readingSchema, systemPrompt } from './schema.ts';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2026-10-21';

export type LlmReading = any;
export type LlmResult =
  | { ok: true; reading: LlmReading; usd: number; tokens: { input: number; output: number }; ms: number }
  | { ok: false; reason: string; usd: number; ms: number };

export function buildRequest(text: string, today: string, places: any, s: Settings) {
  return {
    model: s.llm.model,
    max_tokens: s.llm.maxTokens,
    system: systemPrompt(places, today),
    messages: [{ role: 'user', content: text.slice(0, 1000) }],
    // Structured outputs: the reply is JSON matching this schema, in the text block.
    output_config: { format: { type: 'json_schema', schema: readingSchema(places) } },
  };
}

export async function readWithHaiku(text: string, today: string, places: any, deps: { settings: Settings; budget: Budget; fetch: FetchLike }): Promise<LlmResult> {
  const { settings: s, budget } = deps;
  const started = Date.now();
  const req = buildRequest(text, today, places, s);
  // Rough token estimate: ~3 characters per token on the current tokenizer.
  const estIn = Math.ceil(JSON.stringify(req).length / 3);
  let spent = 0;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await budget.reserveLlm(llmWorstCaseUsd(estIn, s));
    if (!res.ok) return { ok: false, reason: res.reason!, usd: spent, ms: Date.now() - started };
    try {
      const body = await fetchJson(deps.fetch, ANTHROPIC_URL, {
        method: 'POST',
        headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(req),
      }, s.timeouts.llmMs);
      const usd = body.usage ? llmUsd(body.usage, s) : llmWorstCaseUsd(estIn, s);
      await budget.settleLlm(res.reserved!, usd);
      spent += usd;
      const textBlock = (body.content || []).find((b: any) => b.type === 'text');
      if (body.stop_reason === 'max_tokens' || !textBlock) return { ok: false, reason: 'incomplete_output', usd: spent, ms: Date.now() - started };
      let reading;
      try { reading = JSON.parse(textBlock.text); } catch { return { ok: false, reason: 'invalid_json', usd: spent, ms: Date.now() - started }; }
      return { ok: true, reading, usd: spent, tokens: { input: body.usage?.input_tokens || 0, output: body.usage?.output_tokens || 0 }, ms: Date.now() - started };
    } catch (e: any) {
      // A failed request isn't billed; release the reservation.
      await budget.settleLlm(res.reserved!, 0);
      // P0: say why in the server log: the API's error type and message, never headers or keys.
      if (e instanceof HttpError) console.warn(`[intake] Anthropic HTTP ${e.status}${e.detail ? `: ${e.detail.type || ''} ${e.detail.message || ''}` : ''}`.trim());
      const retryable = e instanceof HttpError && (e.status === 0 || e.status >= 500);
      if (!retryable || attempt === 2) {
        const reason = e instanceof HttpError ? (e.status === 429 ? 'rate_limited' : e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
        return { ok: false, reason, usd: spent, ms: Date.now() - started };
      }
    }
  }
  return { ok: false, reason: 'error', usd: spent, ms: Date.now() - started };
}
