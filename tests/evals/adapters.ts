// Model adapters for the Ask evals: what answers the loop's Anthropic call.
// An adapter makes one session per askItinera call; the session is a fakeFetch route
// (tests/phase1/helpers.ts) for the Anthropic URL, so every other URL still fails the run.

export const ANTHROPIC = 'https://api.anthropic.com/v1/messages';

export type Session = {
  match: (url: string, init: any) => boolean;
  respond: (url: string, init: any) => Promise<{ status?: number; body?: any }>;
  /** Every request the loop sent and every response it got, in order. */
  reqs: any[];
  responses: any[];
};
/** disabled: why this mode can't run yet (the runner stops before any case). */
export type ModelAdapter = { mode: string; disabled?: string; session: (script: any[]) => Session };

/** Tool inputs in the fixtures list only the fields set; strict tool use would fill the rest with "not said". */
const schemaDefaults: Record<string, any> = {
  filter_current_results: { flight_filters: [], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 },
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [] },
};
/** Scripted rounds cost nothing: usage is present (so cost is computed, not estimated) and zero. */
const ZERO_USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const sentSnapshot = (req: any) => JSON.parse(req.messages[0].content[0].text.replace(/^[^\n]*\n/, ''));
const textBody = (reply: any) => ({ content: [{ type: 'text', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }], stop_reason: 'end_turn', usage: ZERO_USAGE });

/** `scripted`: plays the case's script, one entry per round ($0, no network). Same rules as tests/phase1/ask.test.ts. */
export const scripted: ModelAdapter = {
  mode: 'scripted',
  session(script) {
    const reqs: any[] = [];
    const responses: any[] = [];
    let i = 0;
    let k = 0;
    const answer = async (req: any, init: any) => {
      const step = script[Math.min(i++, script.length - 1)];
      if (step.status) return { status: step.status, body: { error: { type: 'x', message: 'stub' } } };
      if (step.wait) {
        await new Promise((res, rej) => {
          const t = setTimeout(res, step.wait);
          init.signal?.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
        });
      }
      if (step.raw) return { body: textBody(step.raw) };
      if (step.tools) {
        const pending = sentSnapshot(req).pending_proposal || '';
        const content = step.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: JSON.parse(JSON.stringify({ ...(schemaDefaults[t.name] || {}), ...t.input }).replace(/"\$pending"/g, JSON.stringify(pending))) }));
        return { body: { content, stop_reason: 'tool_use', usage: ZERO_USAGE } };
      }
      return { body: textBody(step.reply) };
    };
    return {
      reqs, responses,
      match: (u) => u === ANTHROPIC,
      respond: async (_u, init) => {
        const req = JSON.parse(init.body);
        reqs.push(req);
        const out = await answer(req, init);
        responses.push(out.body);
        return out;
      },
    };
  },
};

// ---- LIVE (day 2) -----------------------------------------------------------------------------------
// Fill this in on day 2: forward the loop's request unchanged to the real Anthropic API (real Haiku,
// key from the environment, never printed), push req/response into reqs/responses, and return
// { status, body }. Every provider stays stubbed (the harness only routes the Anthropic URL; any other
// URL throws). Gate it behind an explicit flag and a per-run $ cap before enabling.
export const live: ModelAdapter = {
  mode: 'live',
  disabled: 'live mode is not enabled (day 2: real Haiku call, every provider stubbed)',
  session() { throw new Error(live.disabled); },
};

export const ADAPTERS: Record<string, ModelAdapter> = { scripted, live };
