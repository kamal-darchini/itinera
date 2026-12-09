// The scripted model: plays a case's script, one entry per model round ($0, no network).
// Used by the eval runner (`scripted` mode) and by tests/phase1/ask.test.ts.

import { ANTHROPIC, type ModelAdapter, type Session } from '../harness/chat.ts';

/** Tool inputs in the dataset list only the fields set; strict tool use would fill the rest with "not said". */
const schemaDefaults: Record<string, any> = {
  filter_current_results: { flight_filters: [], hotel_filters: [], hotel_sort: 'rec', max_total_usd: -1 },
  propose_brief_change: { nights: -1, start: '', end: '', adults: -1, children_ages: [], children_mode: 'unchanged', origin_city: '', destination_city: '', city_nights: [], cabin: 'unchanged', budget_usd: -1, area: '', toggles: [], hotel_min_stars: -1, prefs: [] },
};
/** Scripted rounds cost nothing by default: usage is present (so cost is computed, not estimated) and zero. */
const zeroUsage = (_req: any) => ({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
/** The snapshot the model was sent (the first user message's first block). */
const sentSnapshot = (req: any) => JSON.parse(req.messages[0].content[0].text.replace(/^[^\n]*\n/, ''));

/**
 * A model session that plays `script`. Each step is one of: { status } (an API error), { wait } (delay, honours abort),
 * { raw } (a text reply as is), { tools: [{ name, input }] } (tool calls; "$pending" becomes the pending proposal id)
 * or { reply } (the final reply). `usage(req)` sets the usage each response reports.
 */
export function scriptedSession(script: any[], usage: (req: any) => any = zeroUsage): Session {
  const reqs: any[] = [];
  const responses: any[] = [];
  let i = 0;
  let k = 0;
  const textBody = (reply: any, req: any) => ({ content: [{ type: 'text', text: typeof reply === 'string' ? reply : JSON.stringify(reply) }], stop_reason: 'end_turn', usage: usage(req) });
  const answer = async (req: any, init: any) => {
    const step = script[Math.min(i++, script.length - 1)];
    if (step.status) return { status: step.status, body: { error: { type: 'x', message: 'stub' } } };
    if (step.wait) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, step.wait);
        init.signal?.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
      });
    }
    if (step.raw) return { body: textBody(step.raw, req) };
    if (step.tools) {
      const pending = sentSnapshot(req).pending_proposal || '';
      const content = step.tools.map((t: any) => ({ type: 'tool_use', id: `tu_${++k}`, name: t.name, input: JSON.parse(JSON.stringify({ ...(schemaDefaults[t.name] || {}), ...t.input }).replace(/"\$pending"/g, JSON.stringify(pending))) }));
      return { body: { content, stop_reason: 'tool_use', usage: usage(req) } };
    }
    return { body: textBody(step.reply, req) };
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
}

export const scripted: ModelAdapter = { mode: 'scripted', session: (script) => scriptedSession(script) };
