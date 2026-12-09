// The live model (day 2): a real Haiku call per round. Today a stub that refuses, so no eval can spend money.

import type { ModelAdapter } from '../harness/chat.ts';

// Fill this in on day 2: forward the loop's request unchanged to the real Anthropic API (real Haiku,
// key from the environment, never printed), push req/response into reqs/responses, and return
// { status, body }. Every provider stays stubbed (the harness only routes the Anthropic URL; any other
// URL throws). Gate it behind an explicit flag and a per-run $ cap before enabling.
export const live: ModelAdapter = {
  mode: 'live',
  disabled: 'live mode is not enabled (day 2: real Haiku call, every provider stubbed)',
  session() { throw new Error(live.disabled); },
};
