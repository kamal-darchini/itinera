// One timing line per Claude call (READ-1, like the layout's in lib/layout.ts): how long it took, the
// tokens in and out (cache read and write), what it cost and whether it was used. Cloud Run logs only;
// never the request, the reply or any key.
//
//   [intake] 2154 ms in=95 cache_read=6326 cache_write=0 out=467 usd=0.000354 ok
//   [places] Istanbul 1650 ms in=310 cache_read=0 cache_write=0 out=402 usd=0.000232 ok
//   [entry] TR 4012 ms usd=0 timeout

export type LlmTokens = { in: number; out: number; cache_read: number; cache_write: number };

/** The API's usage block → our token counts (undefined when the reply had none). */
export function tokensOf(u: any): LlmTokens | undefined {
  if (!u || typeof u !== 'object') return undefined;
  return { in: u.input_tokens || 0, out: u.output_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0 };
}

/** `[tag] <what> <ms> ms in=… cache_read=… cache_write=… out=… usd=… <outcome>`; outcome is "ok" or the reason. */
export function llmLogLine(tag: string, what: string, ms: number, tokens: LlmTokens | undefined, usd: number, outcome: string): string {
  const tok = tokens ? ` in=${tokens.in} cache_read=${tokens.cache_read} cache_write=${tokens.cache_write} out=${tokens.out}` : '';
  return `[${tag}]${what ? ` ${what}` : ''} ${Math.round(ms)} ms${tok} usd=${Math.round(usd * 1e6) / 1e6} ${outcome || 'ok'}`;
}
