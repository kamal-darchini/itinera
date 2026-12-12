// Ask Itinera: one model-led loop per message (docs/specs/ask-itinera.md, roadmap #29).
//
// POST /api/ask { screen, run_id?, brief?, picked?, page?, changes?, turns?, last_proposal_id?, message, today? }
//   → 200 { parts[], cites[], actions[], proposal: { id, chips } | null, tools[] }
//   → 4xx/5xx { reason }   paused | unavailable | ask_limit | llm_cap | bad_request | llm
//
// The model gets (a) the snapshot (with the page as drawn), (b) the tools, (c) the principles
// prompt and (d) the reply template, and decides what the traveler means and what to look up,
// change or propose (#57). The chat is plain text (Kamal): free changes come back as code-made
// `actions` the page applies; a new search waits for the traveler's typed yes. Code holds only
// the guardrails:
//   G1  only run_search starts a search, and only for the proposal of the previous reply
//       (made by propose_brief_change, kept in the store, unused, ≤ 30 min, searches left)
//   G2  actions and proposals exist only as tools made them; their chips come from the preview
//   G2b a reply that says it changed something (change_said) must have a tool behind it in this
//       message: one more round asks the model to call it; if it still doesn't, an honest line
//   G3  the facts check on every part (lib/ask/guard.ts); unknown cites are dropped
//   G4  40 messages a day, the Anthropic $2/day and $50/month caps (each round reserves its worst
//       case and settles to usage), the LiteAPI cap inside get_hotel, the kill switch; a refused
//       message makes no call
//   G5  ≤ 4 tool calls and ≤ 4 rounds, 25 s in all, 1,200 output tokens and 12 s per round, one
//       retry on a timeout or 5xx, never on 429; at the bound the model must answer (only the reply tool)
// Speed (READ-1, 2026-11-22): the reply template is a tool (`reply`) and every round calls a tool
// (tool_choice any, no thinking), so the model chooses between doing and answering in one step: an
// action takes 2 rounds (the tool, then the reply), not 3 (a reply first, G2b's nudge, the tool, the
// reply again). A reply sent beside tools that only move the page is kept when they worked and G2b
// holds. A JSON text reply is still read (stubbed turns). G2b and its honest line are unchanged.
// History stays in the browser tab; nothing of the conversation is stored. The run log gets one
// `ask` step per message on the run (rounds, tools, ms, usd, tokens, dropped parts, proposal).

import type { Settings } from '../settings.ts';
import type { Budget } from '../cost.ts';
import { dayKey } from '../cost.ts';
import type { Store } from '../store/types.ts';
import type { FetchLike } from '../http.ts';
import { HttpError, isRetryable } from '../http.ts';
import { ANTHROPIC_VERSION, fetchAnthropic, logAnthropicError } from '../intake/haiku.ts';
import { snapshotResult } from '../trip.ts';
import { versionsLeft } from '../versions.ts';
import { capTake, capGive, capLeft } from '../user-caps.ts';
import { askTools, askReplyTool, askSystemPrompt, REPLY_TOOL, ASK_SOURCES, ASK_CITE_KINDS, ASK_CHANGE_SAID, ASK_CHANGE_SAID_ONE_PAGE, ASK_HEARD } from './schema.ts';
import { askSnapshot, cleanTripCheck, cleanView, pageNow, cleanPicked, cleanTurns, cleanEarlier, cleanChanges, cleanPage, estTokens, ASK_SCREENS, type AskScreen } from './snapshot.ts';
import { runTool, TOOL_LABELS, knownCite, type ToolOut, waitingVersions, amendProposal, loadProposal, placeQuestion, placeTap, placeOps, MAX_TOOL_CALLS, type ToolCtx, type VersionAdd, type Proposal } from './tools.ts';
import { buildEvidence, checkParts, hasOfferFigure, tripClaimGap } from './guard.ts';
import { readPrefs } from '../prefs.ts';
import { profileBlock } from '../../src/curation/profile.js';

export const ASK_MAX_ROUNDS = 4;
export const ASK_MAX_TOKENS = 1200;
export const ASK_ROUND_MS = 12_000;
export const ASK_TOTAL_MS = 25_000;
export const ASK_PER_DAY_DEFAULT = 40;
export const ASK_MESSAGE_MAX = 600;
/**
 * The reply's own time, kept from the tools (rev 00281 live: discover's 4 place lookups took 22 s of the 25, the reply
 * round got 1 s and timed out). A tool still running when only this much is left is stopped for this answer and the
 * model answers without it; whatever it finishes later (a place learned) is kept for next time, never in this answer.
 */
export const ASK_REPLY_RESERVE_MS = 8_000;

export type AskDeps = {
  settings: Settings; budget: Budget; store: Store; fetch: FetchLike; sources: any;
  data: { places: any; airports: any; config: any; offers?: any };
  env?: Record<string, string | undefined>;
  now?: () => number; roundMs?: number; totalMs?: number; replyMs?: number;
  /** CHAT-SPEED: the first visible reaction (what the chosen tool is doing), as soon as the model picks it. */
  onProgress?: (label: string) => void;
  /** DEMO-1 (#111): the signed-in user; a guest has its own daily caps (lib/guest.ts). */
  user?: string | null;
};
export type AskLog = { screen: string; heard?: string; rounds: number; tools: string[]; ms: number; usd: number; tokens: { input: number; output: number; cache_read: number; cache_write: number }; dropped_parts: number; actions: string[]; proposal: 'paid' | 'none'; reason?: string; unbacked?: number; calls: ToolCtx['log']; round_ms: number[]; late?: string[]; same_round?: boolean; first_ms?: number; answered_yes?: boolean };
export type AskAnswer = { status: number; body: any; log: AskLog };

/** The Ask settings (env, read per request like the rest; safe defaults on a bad value). */
export function askSettings(s: Settings, env: Record<string, string | undefined> = process.env) {
  const n = Number(env.ITINERA_ASK_PER_DAY);
  return {
    perDay: env.ITINERA_ASK_PER_DAY !== undefined && env.ITINERA_ASK_PER_DAY !== '' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : ASK_PER_DAY_DEFAULT,
    // Spec: Haiku by default; Sonnet only with Kamal's OK (cost gate), through this switch.
    model: (env.ITINERA_ASK_MODEL || '').trim() || s.llm.model,
  };
}

/** USD of one round from its usage: cache writes at 1.25×, cache reads at 0.1× the input price. */
export function askRoundUsd(u: any, s: Settings): number {
  const inTok = (u?.input_tokens || 0) + 1.25 * (u?.cache_creation_input_tokens || 0) + 0.1 * (u?.cache_read_input_tokens || 0);
  return (inTok * s.llm.usdPerMTokIn + (u?.output_tokens || 0) * s.llm.usdPerMTokOut) / 1_000_000;
}

/** ITINERA_ONE_PAGE (docs/design/one-page.md): the one page's tools and prompt lines. Default off. */
export const onePageOn = (env: Record<string, string | undefined> = process.env) => env.ITINERA_ONE_PAGE === 'true';

export function buildAskRequest(model: string, messages: any[], final: boolean, onePage = false) {
  const o = onePage ? { onePage: true } : {};
  return {
    model,
    max_tokens: ASK_MAX_TOKENS,
    // tools → system → messages: the cache breakpoint on the system prompt covers the tools too.
    system: [{ type: 'text', text: askSystemPrompt(o), cache_control: { type: 'ephemeral' } }],
    // READ-1: the reply is a tool too, and every round calls one (any); at the bound, only reply.
    tools: [...askTools(o), askReplyTool(o)],
    tool_choice: final ? { type: 'tool', name: REPLY_TOOL } : { type: 'any' },
    messages,
    // No thinking (a forced tool call skips it anyway): a choice of tool and a few calm sentences.
    thinking: { type: 'disabled' },
    output_config: { effort: 'low' },
    // The conversation so far is cached too (the breakpoint moves to the last block each round), so the
    // reply round reads the snapshot at 0.1×: measured ~35% less per action message, same time.
    cache_control: { type: 'ephemeral' },
  };
}

/**
 * Tools whose result the reply doesn't need (they only move or change the page). A reply the model sends in
 * the same round as these is kept when they all worked and it is backed (G2b): one round instead of two.
 */
const PAGE_ONLY_TOOLS = new Set(['go_to', 'choose_option', 'show', 'filter_current_results', 'undo_last_change']);
/**
 * CHAT-SPEED (roadmap 9, 2026-12-11): tools that only do what was asked and hand back nothing the reply must read
 * (a proposal the page draws with its own chips and Yes, a search started after a yes, planning the page takes over,
 * a control pressed). A reply sent beside them is kept too when they worked, their result carries nothing the reply
 * has to say (a question, a caveat, what is still needed, the page's own place question) and every reply guard holds.
 * Live: "try Madrid" took 3 rounds (18 s); a change, a yes or a pick now takes one. G1 is untouched: only run_search
 * (after a yes) or an answer the model reads as the yes (answer_is_yes, checked in code) starts a search.
 */
const ACT_TOOLS = new Set([...PAGE_ONLY_TOOLS, 'propose_brief_change', 'run_search', 'plan_trip', 'act', 'arrange', 'versions']);
/** What in a tool's result the reply must read first: with any of these, the reply waits for the result. */
const MUST_READ = ['question', 'still_needed_before_a_search', 'airport_caveat', 'asks', 'cabin_fallback', 'needs_yes', 'versions', 'chosen'];
export function replyReady(name: string, out: { is_error?: boolean; content: any }): boolean {
  if (out.is_error || !ACT_TOOLS.has(name)) return false;
  const c = out.content && typeof out.content === 'object' ? out.content : {};
  if (name === 'act' && !('done' in c)) return false; // a paid control's proposal or a confirm: the reply asks from the result
  return !MUST_READ.some((k) => k in c);
}
const LATE = Symbol('late');
/**
 * A tool run that must end by `deadline` (ASK_REPLY_RESERVE_MS before the chat's bound). It works on its own view of
 * the context, so a tool that finishes after the deadline never adds an action, a proposal or a place to this answer.
 */
export async function runToolBy(name: string, input: any, ctx: ToolCtx, deadline: number, now: () => number): Promise<ToolOut & { late?: true }> {
  const own: any = Object.create(ctx);
  own.actions = [...ctx.actions];
  const base = ctx.actions.length;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((res) => { timer = setTimeout(() => res(LATE), Math.max(0, deadline - now())); });
  const out = await Promise.race([runTool(name, input, own), late]);
  if (timer) clearTimeout(timer);
  if (out === LATE) {
    return { label: TOOL_LABELS[name] || 'Thinking…', is_error: true, late: true, content: { error: 'This ran out of time and was stopped; nothing from it is on the page. Answer now from the conversation and what you know, without it; if they still want it, say they can ask again in a moment.' } };
  }
  ctx.actions.push(...own.actions.slice(base));
  for (const k of Object.keys(own)) if (k !== 'actions') (ctx as any)[k] = own[k];
  return out;
}

/** Lookups with no side effect on the page or the trip: several in one round run at once. */
const LOOKUP_TOOLS = new Set(['get_flight', 'get_hotel', 'city_guide', 'explain_plan', 'compare']);

const refuse = (status: number, reason: string, log: AskLog): AskAnswer => ({ status, body: { reason }, log: { ...log, reason } });
const RUN_RE = /^[0-9a-f-]{36}$/;

/** The reply template's types and sizes, checked in code (G2, G3 come after). null = not a reply. */
export type AskReply = { parts: { text: string; source: string }[]; cites: { kind: string; id: string }[]; change_said: string; heard?: string; versions_said?: { start: string; end: string }[]; choices?: string[]; place_asked?: string; ask_as?: string };
export function readReply(text: string): AskReply | null {
  let raw: any;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.parts)) return null;
  const parts = raw.parts.filter((p: any) => p && typeof p.text === 'string' && p.text.trim() && (ASK_SOURCES as readonly string[]).includes(p.source))
    .slice(0, 3).map((p: any) => ({ text: p.text.replace(/\s+/g, ' ').trim().slice(0, 600), source: p.source }));
  if (!parts.length) return null;
  const cites = (Array.isArray(raw.cites) ? raw.cites : []).filter((c: any) => c && (ASK_CITE_KINDS as readonly string[]).includes(c.kind) && typeof c.id === 'string').slice(0, 3);
  // Not given (or unknown) is read as a change claimed only when it is one of the template's words.
  const change_said = (ASK_CHANGE_SAID_ONE_PAGE as readonly string[]).includes(raw.change_said) ? raw.change_said : 'none';
  // One page: what the model heard (a question is answered, never read as a trip answer by the page).
  const heard = (ASK_HEARD as readonly string[]).includes(raw.heard) ? raw.heard : '';
  // UX-2 (H6): the versions the reply says it proposed or started (checked against the tools: versionsBacked).
  const day = (v: any) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const vs = Array.isArray(raw.versions_said) ? raw.versions_said.filter((v: any) => v && day(v.start) && day(v.end)).slice(0, 6).map((v: any) => ({ start: v.start, end: v.end })) : [];
  // UX-2 (Kamal: compare places): reply buttons for a choice the reply asks (plain words, ≤ 3, ≤ 24 characters each).
  const choices = Array.isArray(raw.choices) ? [...new Set(raw.choices.filter((x: any) => typeof x === 'string').map((x: string) => x.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim()).filter((x: string) => x && x.length <= 24))].slice(0, 3) as string[] : [];
  // UX-3 (H12): the place their message asks for (the model's reading), checked against the tools that ran (placeBacked).
  const place = typeof raw.place_asked === 'string' ? raw.place_asked.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  // ASK-1: popup or chat, the AI's call (types only).
  const askAs = raw.ask_as === 'popup' ? { ask_as: 'popup' } : {};
  return { parts, cites, change_said, ...(heard ? { heard } : {}), ...(vs.length ? { versions_said: vs } : {}), ...(choices.length >= 2 ? { choices } : {}), ...(place ? { place_asked: place } : {}), ...askAs };
}

/**
 * UX-3 (H12, the honest-reply guard for places): a reply about a place they asked for (place_asked, the model's own
 * reading) needs a tool's answer behind it in this message: a place looked up (versions place or add, propose_brief_change
 * with a city, plan_trip). Live: "Paris" was turned down as "not on our map" with no tool, repeating an earlier answer.
 */
export function placeBacked(place: string | undefined, ctx: { placeTool?: boolean; actions?: any[]; proposal?: any }): boolean {
  // UX-4 (M18): a reply that acted (a search started, a version added, a proposal made) has its tool behind it already.
  return !place || ctx.placeTool === true || Boolean(ctx.proposal) || (ctx.actions || []).length > 0;
}

/**
 * UX-2 (H6): a reply may name as proposed or started only the versions a tool proposed or started in this message
 * (live: "I've started both versions" when the yes ran one). Every version it names must be one of them.
 */
export function versionsBacked(said: { start: string; end: string }[] | undefined, actions: any[], proposal: { versions?: VersionAdd[] } | null): boolean {
  if (!said || !said.length) return true;
  const done = [...actions.filter((a) => a.type === 'versions' && a.do === 'add').flatMap((a) => a.add || []), ...((proposal && proposal.versions) || [])];
  return said.every((v) => done.some((d) => d.start === v.start && d.end === v.end));
}

/** UX-2 (H6): the honest reply when the model still names versions nobody started: what the tools really did, in code's words. */
export function versionsHonest(actions: any[], proposal: { versions?: VersionAdd[]; note?: string; chips?: string[] } | null): string {
  const and = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const started = actions.filter((a) => a.type === 'versions' && a.do === 'add').flatMap((a) => a.add || []);
  if (started.length) return `Started ${started.length === 1 ? 'one new search' : `${started.length} new searches`}: ${and(started.map((v: VersionAdd) => v.label))}, next to the trip on screen.`;
  const proposed = (proposal && proposal.versions) || [];
  if (proposed.length) return `I can add ${and(proposed.map((v) => v.label))} next to this trip.`;
  // UX-4 (H15): a change of the trip (not a version) says that change, never "No new version has started".
  if (proposal && (proposal.chips || []).length) return `${(proposal.chips || []).join('; ')}. Nothing changes until you say yes.`;
  return 'No new version has started. Say which dates to add and I will set them up.';
}

/** The honest line when a reply says it changed something that no tool changed (G2b). */
export const NOT_CHANGED_TEXT = 'Nothing on the page has changed yet. Please ask once more and I will make the change.';

/**
 * G2b: a reply may say a change happened only when a tool made it in this message. The template's
 * change_said is compared with what the tools did (the model never decides what was done).
 */
export function changeBacked(said: string, actions: { type: string; paid?: boolean }[], proposed: boolean): boolean {
  if (said === 'none' || !said) return true;
  const types = new Set(actions.map((a) => a.type));
  if (said === 'trip') return proposed || types.has('brief') || types.has('search'); // CHAT-SPEED: an answer that was the yes
  // Compare plans (#97): the versions tool adds (a proposal, then a search), opens, chooses or drops a version.
  if (said === 'version') return types.has('versions') || proposed;
  if (types.has('versions') && ['show', 'go', 'choose', 'search'].includes(said)) return true;
  // DISCOVER-1: ideas drawn as versions on the board are a view (show), versions, or the start of planning.
  if (types.has('discover') && ['show', 'version', 'plan'].includes(said)) return true;
  // CABIN-2: another cabin shown on the flights (free, or the fare checks after their yes) is a pick, a view or a check.
  if (types.has('cabin') && ['choose', 'show', 'search', 'trip', 'act'].includes(said)) return true;
  // act is the catch-all: a reply may name what the control did (moved, chose, showed) when act did it.
  const acted = actions.some((a) => a.type === 'act' && !a.paid);
  if (said === 'search') return types.has('search') || actions.some((a) => a.type === 'act' && a.paid === true);
  if (said === 'act') return types.has('act');
  if (said === 'show' && types.has('arrange')) return true; // approved item 6: arrange is a view change too
  if (['go', 'show', 'choose', 'filter'].includes(said)) return types.has(said) || acted;
  return types.has(said);
}

/**
 * CHAT-SPEED: was the traveler just asked something? The previous reply asked a question, or the search on screen
 * found nothing to plan with (the page asks which airport or dates to search instead). Shape only, never meaning:
 * whether their message is the yes stays the model's reading (answer_is_yes).
 */
export function askedBefore(turns: any, result: any): boolean {
  const last = cleanTurns(turns).at(-1);
  if (last && last.role === 'itinera' && last.text.includes('?')) return true;
  return Boolean(result && Array.isArray(result.plans) && result.plans.length === 0);
}

/** One message. Never throws. */
export async function askItinera(input: any, deps: AskDeps): Promise<AskAnswer> {
  const now = deps.now || Date.now;
  const started = now();
  const s = deps.settings;
  const log: AskLog = { screen: '', rounds: 0, tools: [], ms: 0, usd: 0, tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, dropped_parts: 0, actions: [], proposal: 'none', calls: [], round_ms: [] };
  const screen = input?.screen as AskScreen;
  const message = typeof input?.message === 'string' ? input.message.replace(/\s+/g, ' ').trim() : '';
  if (!(ASK_SCREENS as readonly string[]).includes(screen) || !message || message.length > ASK_MESSAGE_MAX) return refuse(400, 'bad_request', log);
  log.screen = screen;
  // Kill switch first (G4): no read, no call.
  if (!s.searchEnabled) return refuse(503, 'paused', log);
  if (!s.keys.anthropic) return refuse(503, 'unavailable', log);
  const cfg = askSettings(s, deps.env);
  const onePage = onePageOn(deps.env || process.env);

  // The trusted state: the stored run, or the browser's brief where no run exists yet.
  const runId = typeof input.run_id === 'string' && RUN_RE.test(input.run_id) ? input.run_id : null;
  let run: any = null;
  let result: any = null;
  if (runId) {
    try {
      run = await deps.store.getRun(runId);
      const snap = run && run.status === 'done' ? await deps.store.getResult(runId) : null;
      result = snap ? snapshotResult(snap) : null;
    } catch { run = null; result = null; }
  }
  let brief: any = run && run.brief ? run.brief : null;
  if (!brief && (screen === 'home' || screen === 'trip') && input.brief && typeof input.brief === 'object' && JSON.stringify(input.brief).length < 30_000) brief = input.brief;

  // UX-2: the proposal's calendar (an adjusted range, a tapped yes) is answered by code, with no model call and no count.
  const quick = onePage && Boolean(result) && (Boolean(input.amend && typeof input.amend === 'object') || input.tap_yes === true || Boolean(input.tap_place && typeof input.tap_place === 'object'));
  // G4: the daily message limit. Counted before the first call; given back if the $ cap refuses.
  const day = dayKey(new Date(now()));
  const counted = quick ? { ok: true } : await deps.store.incrementIfBelow(`ask_${day}`, 1, cfg.perDay);
  if (!counted.ok) return refuse(429, 'ask_limit', log);
  // DEMO-1 (#111), B2 (#127): the person's own message cap (guest 60, member 40 a day); refused, the global count is
  // given back, and the page shows the person's own limit (scope 'person').
  const guestEnv = deps.env || process.env;
  const guestAsk = quick ? { ok: true, key: null } : await capTake(deps.store, deps.user, 'ask', now(), guestEnv);
  if (!guestAsk.ok) {
    await deps.store.increment(`ask_${day}`, -1).catch(() => 0);
    const r = refuse(429, 'ask_limit', log);
    return { ...r, body: { ...r.body, scope: 'person' } };
  }

  const searchesUsed = await deps.store.getCounter(`searches_${day}`).catch(() => 0);
  const searchesLeft = Math.min(Math.max(0, s.limits.searchesPerDay - searchesUsed), await capLeft(deps.store, deps.user, 'searches', now(), guestEnv));
  // Compare plans (#97): version searches left today (read only), for the versions tool and its proposal line.
  const versionsLeftToday = onePage ? Math.min(await versionsLeft(deps.store, s, now()), await capLeft(deps.store, deps.user, 'versions', now(), guestEnv)) : undefined;
  const picked = cleanPicked(input.picked);
  const subject = input.subject && typeof input.subject === 'object' && typeof input.subject.id === 'string' && (ASK_CITE_KINDS as readonly string[]).includes(input.subject.kind)
    ? { kind: input.subject.kind, id: input.subject.id.slice(0, 80) } : null;
  const today = typeof input.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.today) ? input.today : day;
  const changes = cleanChanges(input.changes);
  const lastProposalId = typeof input.last_proposal_id === 'string' && /^[0-9a-f-]{36}$/.test(input.last_proposal_id) ? input.last_proposal_id : '';
  // One page: the confirmation the previous reply asked for (act on a {confirm} control), by id only.
  const lastConfirmId = typeof input.last_confirm_id === 'string' && /^[0-9a-f-]{36}$/.test(input.last_confirm_id) ? input.last_confirm_id : '';
  const page = result || screen === 'trip' || screen === 'home' || onePage ? cleanPage(input.page) : null;
  // UX-2 (H6): the versions the previous reply proposed, still waiting for their yes (a follow-up joins them).
  const waiting = onePage && result && lastProposalId ? await waitingVersions(deps.store, lastProposalId, now()) : null;
  // One page: the page's own state (start over's trip to go back to, saved trips, the open hotel step),
  // and from it what can be done right now (now.where, now.you_can), so the model picks an action.
  const view = onePage ? cleanView(input.view) : null;
  const tripCheck = onePage && !result ? cleanTripCheck(input.trip_check) : null;
  const searching = onePage && !result && input.searching === true;
  const controls = onePage && page && page.controls ? page.controls : null;
  const pageAt = onePage ? pageNow({ screen, view, brief, result, picked, arrangement: page && page.arrangement ? page.arrangement : null, tripCheck, searching, pendingProposal: lastProposalId, changes, places: deps.data.places, controls: Boolean(controls && controls.length), pendingConfirm: lastConfirmId }) : null;
  // PROFILE-1: the signed-in traveler's saved profile, read as facts (owner-only; never logged).
  let profile = '';
  if (onePage && deps.user) { try { profile = profileBlock((await readPrefs(deps.store, deps.user))?.profile || null, deps.data.places); } catch { profile = ''; } }
  const snapshot = askSnapshot({ ...(profile ? { profile } : {}), screen, today, searchesLeft, brief, result, places: deps.data.places, picked, subject, changes, turns: cleanTurns(input.turns), earlier: cleanEarlier(input.earlier), runId: result ? runId : null, page, pendingProposal: lastProposalId, ...(onePage ? { pendingConfirm: lastConfirmId } : {}), ...(onePage && !result ? { tripCheck, searching } : {}), ...(pageAt ? { now: pageAt } : {}), ...(onePage && view && view.versions ? { versions: view.versions, versionsLeft: versionsLeftToday } : {}), ...(waiting ? { waiting: waiting.map((w) => ({ label: w.label, sub: w.sub, start: w.start, end: w.end })) } : {}), ...(onePage && view && view.stays ? { stays: view.stays } : {}), ...(onePage && view && view.starred ? { starred: view.starred } : {}), ...(onePage && view && view.total ? { total: view.total } : {}) });

  const ctx: ToolCtx = {
    screen, runId: result ? runId : null, result, brief, picked, sample: Boolean(result?.sample || run?.sample),
    data: deps.data, settings: s, budget: deps.budget, store: deps.store, fetch: deps.fetch, sources: deps.sources, now: deps.now,
    searchesLeft, versionsLeft: versionsLeftToday, waitingVersions: waiting, lastProposalId, changes, actions: [], proposal: null, log: log.calls,
    ...(deps.user ? { user: deps.user, env: guestEnv } : {}),
    ...(onePage ? { onePage: true, arrangement: page && page.arrangement ? page.arrangement : null, searching, view, tripCheck, controls, message, lastConfirmId, confirm: null, asked: askedBefore(input.turns, result) } : {}),
  };
  if (quick) return calendarAnswer(input, ctx, log, deps, now, started);
  const toolResults: any[] = [];
  // #94: a continuation: the page moved for them (go_to with then) and now shows the page to finish it on.
  const continuing = onePage && typeof input.continuing === 'string' ? input.continuing.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
  const messages: any[] = [{ role: 'user', content: [{ type: 'text', text: `Snapshot of the traveler's screen:\n${JSON.stringify(snapshot)}` }, { type: 'text', text: `The traveler says: ${message}` }, ...(continuing ? [{ type: 'text', text: `The page has just moved there for them (your go_to). Finish what is left, on this page, with its controls: ${continuing}. Don't move the page again.` }] : [])] }];
  const totalMs = deps.totalMs ?? ASK_TOTAL_MS;
  const roundMs = deps.roundMs ?? ASK_ROUND_MS;
  const toolDeadline = started + totalMs - (deps.replyMs ?? ASK_REPLY_RESERVE_MS);
  const runTimed = async (name: string, input: any) => {
    const out = await runToolBy(name, input, ctx, toolDeadline, now);
    if (out.late) { log.late = [...(log.late || []), name]; console.warn(`[ask] tool ${name} stopped at ${now() - started} ms: the reply's time is kept`); }
    return out;
  };
  let toolCalls = 0;
  let reply: ReturnType<typeof readReply> = null;
  let failure = '';
  let shapeNudged = false; // SWAP-1: a reply describing another trip than the page's is retried once
  let placeNudged = false; // UX-3 (H12): a reply about a place with no tool behind it is retried once with the tool

  // CHAT-SPEED: the first reaction the traveler sees (a tool's label, or the answer itself), once, timed.
  const progress = (label: string) => {
    if (log.first_ms !== undefined) return;
    log.first_ms = now() - started;
    if (label && deps.onProgress) { try { deps.onProgress(label); } catch { /* the page's loss only */ } }
  };
  // A reply written beside its tools, checked by the same guards as one written after them (G2b, H6, H12, SWAP-1).
  const sameRoundOk = (r: AskReply): boolean => changeBacked(r.change_said, ctx.actions, Boolean(ctx.proposal))
    && (!onePage || versionsBacked(r.versions_said, ctx.actions, ctx.proposal))
    && (!onePage || !result || placeBacked(r.place_asked, ctx))
    && !(onePage && !ctx.proposal && !ctx.actions.some((a: any) => a.type === 'brief') && tripClaimGap(r.parts.map((p) => p.text).join(' '), ctx.brief, deps.data.places));
  const call = async (req: any): Promise<any> => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const worst = askRoundUsd({ input_tokens: estTokens(req), output_tokens: ASK_MAX_TOKENS }, s);
      const r = await deps.budget.reserveLlm(worst);
      if (!r.ok) throw new Error(r.reason === 'kill_switch' ? 'paused' : 'llm_cap');
      try {
        const left = Math.max(1000, Math.min(roundMs, started + totalMs - now()));
        const body = await fetchAnthropic(deps.fetch, {
          method: 'POST',
          headers: { 'x-api-key': s.keys.anthropic!, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
          body: JSON.stringify(req),
        }, left, 'ask');
        const usd = body.usage ? askRoundUsd(body.usage, s) : worst;
        await deps.budget.settleLlm(r.reserved!, usd);
        log.usd += usd;
        log.tokens.input += body.usage?.input_tokens || 0;
        log.tokens.output += body.usage?.output_tokens || 0;
        log.tokens.cache_read += body.usage?.cache_read_input_tokens || 0;
        log.tokens.cache_write += body.usage?.cache_creation_input_tokens || 0;
        return body;
      } catch (e: any) {
        await deps.budget.settleLlm(r.reserved!, 0); // a failed request isn't billed
        logAnthropicError('ask', e);
        if (attempt === 2 || !isRetryable(e) || now() - started > totalMs - 1000) throw e;
      }
    }
  };

  try {
    for (let round = 1; round <= ASK_MAX_ROUNDS; round++) {
      const final = round === ASK_MAX_ROUNDS || toolCalls >= MAX_TOOL_CALLS || now() - started > totalMs - roundMs;
      log.rounds = round;
      const t0 = now();
      const body = await call(buildAskRequest(cfg.model, messages, final, onePage));
      log.round_ms.push(now() - t0);
      const content = Array.isArray(body?.content) ? body.content : [];
      const uses = content.filter((b: any) => b.type === 'tool_use');
      const replyUse = uses.find((u: any) => u.name === REPLY_TOOL);
      const doing = uses.filter((u: any) => u.name !== REPLY_TOOL);
      if (body?.stop_reason === 'tool_use' && doing.length) {
        if (final) { failure = 'tool_at_bound'; break; }
        // CHAT-SPEED: the first visible reaction, the chosen tool's own label (code-made), before it runs.
        progress(TOOL_LABELS[String(doing[0].name)] || '');
        const results: any[] = [];
        let ready = true;
        const allowed = doing.slice(0, Math.max(0, MAX_TOOL_CALLS - toolCalls));
        // Lookups only: run at once (no side effects); anything that changes the page or the trip runs in order.
        const parallel = allowed.length > 1 && allowed.every((u: any) => LOOKUP_TOOLS.has(String(u.name)));
        const outs: any[] = parallel ? await Promise.all(allowed.map((u: any) => runTimed(String(u.name), u.input))) : [];
        for (const [i, u] of doing.entries()) {
          if (i >= allowed.length) {
            results.push({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: JSON.stringify({ error: 'The tool limit for this message is reached. Answer now with what you have.' }) });
            ready = false;
            continue;
          }
          toolCalls += 1;
          const out = parallel ? outs[i] : await runTimed(String(u.name), u.input);
          log.tools.push(String(u.name));
          toolResults.push(out.content);
          if (!replyReady(String(u.name), out)) ready = false;
          results.push({ type: 'tool_result', tool_use_id: u.id, ...(out.is_error ? { is_error: true } : {}), content: JSON.stringify(out.content).slice(0, 4000) });
        }
        // A reply sent with tools that only did what was asked, all of which worked: kept when every guard holds.
        if (replyUse && ready) {
          const r = readReply(JSON.stringify(replyUse.input ?? null));
          if (r && sameRoundOk(r)) { reply = r; log.same_round = true; break; }
        }
        // Otherwise the reply comes after the results (a reply written before them is left out of the history).
        messages.push({ role: 'assistant', content: content.filter((b: any) => b !== replyUse) });
        messages.push({ role: 'user', content: results });
        continue;
      }
      // The reply: the reply tool's input, or (a stubbed or older turn) the JSON text.
      const text = content.find((b: any) => b.type === 'text');
      const replyText = body?.stop_reason === 'tool_use' && replyUse ? JSON.stringify(replyUse.input ?? null) : body?.stop_reason === 'end_turn' && text ? text.text : null;
      if (replyText === null) { failure = body?.stop_reason === 'max_tokens' ? 'cut_off' : body?.stop_reason === 'refusal' ? 'refusal' : body?.stop_reason === 'tool_use' ? 'tool_at_bound' : 'invalid_output'; break; }
      reply = readReply(replyText);
      if (!reply) { failure = 'invalid_output'; break; }
      if (!changeBacked(reply.change_said, ctx.actions, Boolean(ctx.proposal))) {
        log.unbacked = (log.unbacked || 0) + 1;
        if (round + 1 < ASK_MAX_ROUNDS && toolCalls < MAX_TOOL_CALLS && now() - started <= totalMs - roundMs) {
          const note = `Your reply says a change was made (${reply.change_said}), but no tool made it in this message, so the page is unchanged. If the traveler asked for it, call the tool now, then write your reply afresh for the traveler (never mention this note). Otherwise answer without saying anything changed.`;
          messages.push({ role: 'assistant', content });
          // The reply tool's call gets the note as its result; a text reply gets it as text.
          messages.push({ role: 'user', content: [replyUse ? { type: 'tool_result', tool_use_id: replyUse.id, is_error: true, content: note } : { type: 'text', text: note }] });
          reply = null;
          continue;
        }
        reply = { parts: [{ text: NOT_CHANGED_TEXT, source: 'our_data' }], cites: [], change_said: 'none' };
      }
      // UX-2 (H6): the versions it names must be the ones proposed or started now; once more, then code's own words.
      if (onePage && reply && !versionsBacked(reply.versions_said, ctx.actions, ctx.proposal)) {
        log.unbacked = (log.unbacked || 0) + 1;
        if (round + 1 < ASK_MAX_ROUNDS && now() - started <= totalMs - roundMs) {
          const did = [...ctx.actions.filter((a: any) => a.type === 'versions' && a.do === 'add').flatMap((a: any) => a.add || []), ...((ctx.proposal && ctx.proposal.versions) || [])];
          const note = `Your reply names versions (versions_said) that were not proposed or started in this message. ${did.length ? `Only these were: ${did.map((v: VersionAdd) => `${v.label} (${v.start} to ${v.end})`).join(', ')}.` : 'None was.'} Write your reply afresh naming exactly those (never mention this note).`;
          messages.push({ role: 'assistant', content });
          messages.push({ role: 'user', content: [replyUse ? { type: 'tool_result', tool_use_id: replyUse.id, is_error: true, content: note } : { type: 'text', text: note }] });
          reply = null;
          continue;
        }
        reply = { parts: [{ text: versionsHonest(ctx.actions, ctx.proposal), source: 'trip' }], cites: [], change_said: ctx.actions.length || ctx.proposal ? 'version' : 'none' };
      }
      // UX-3 (H12): a place they asked for, answered with no tool looking it up: once more with the tool, then code asks
      // the designed question itself (#102: "Compare X with your Y trip, or replace it?"), from the same lookup.
      if (onePage && result && reply && !placeBacked(reply.place_asked, ctx)) {
        log.unbacked = (log.unbacked || 0) + 1;
        const place = String(reply.place_asked);
        if (!placeNudged && round + 1 < ASK_MAX_ROUNDS && toolCalls < MAX_TOOL_CALLS && now() - started <= totalMs - roundMs) {
          placeNudged = true;
          const note = `Their message asks about ${place} for this trip (place_asked), but no tool looked it up in this message, so your reply has nothing behind it. Call versions now: do place (their words say neither compare nor replace), or add with it (compare), or propose_brief_change (replace); any city can be looked up. Then write your reply afresh from the tool's answer (never mention this note).`;
          messages.push({ role: 'assistant', content });
          messages.push({ role: 'user', content: [replyUse ? { type: 'tool_result', tool_use_id: replyUse.id, is_error: true, content: note } : { type: 'text', text: note }] });
          reply = null;
          continue;
        }
        const q = await placeQuestion(ctx, { destination_city: place });
        log.tools.push('versions');
        reply = { parts: [{ text: 'error' in q ? q.say : q.question, source: 'trip' }], cites: [], change_said: 'none' };
      }
      // SWAP-1: a reply that says the page shows a trip it doesn't (two cities on a one-city trip, another order) gets one
      // more try with what is actually there; then code says it and offers the fix. Not when this message changed the trip.
      const shown = onePage && reply && !ctx.proposal && !ctx.actions.some((a: any) => a.type === 'brief') ? tripClaimGap((reply.parts || []).map((p: any) => p.text).join(' '), ctx.brief, deps.data.places) : '';
      if (shown) {
        log.unbacked = (log.unbacked || 0) + 1;
        if (!shapeNudged && round + 1 < ASK_MAX_ROUNDS && now() - started <= totalMs - roundMs) {
          shapeNudged = true;
          const note = `Your reply describes a trip the page doesn't have. The trip on the page is: ${shown} (brief.trip). Write your reply afresh: say plainly what the page shows and, if they want something else, offer the fix (propose_brief_change; both cities in a new order = cities). Never mention this note.`;
          messages.push({ role: 'assistant', content });
          messages.push({ role: 'user', content: [replyUse ? { type: 'tool_result', tool_use_id: replyUse.id, is_error: true, content: note } : { type: 'text', text: note }] });
          reply = null;
          continue;
        }
        reply = { parts: [{ text: `The trip on the page is ${shown}. Tell me the cities in the order you want and I'll set it up.`, source: 'trip' }], cites: [], change_said: 'none' };
      }
      break;
    }
  } catch (e: any) {
    const why = e?.message === 'paused' ? 'paused' : e?.message === 'llm_cap' ? 'llm_cap' : e instanceof HttpError ? (e.status === 0 ? 'timeout' : `http_${e.status}`) : 'error';
    // An error of our own (not the API's): its message, so the run log can say what broke (no keys or words in it).
    if (why === 'error') console.warn(`[ask] error: ${String(e?.message || e).slice(0, 200)}`);
    if ((why === 'llm_cap' || why === 'paused') && log.rounds === 1) {
      await deps.store.increment(`ask_${day}`, -1).catch(() => 0); // no call was made: the message doesn't count
      await capGive(deps.store, guestAsk.key);
      log.ms = now() - started;
      return refuse(why === 'paused' ? 503 : 429, why, log);
    }
    failure = why;
  }

  // UX-4 (H15): a reply about a replacement names the new place (live: "Say which dates to add" for "instead of Lisbon,
  // Madrid"); one that doesn't is replaced by code's own line, from the proposal.
  if (onePage && reply && ctx.proposal && !ctx.proposal.versions && ctx.proposal.note && placeOps(ctx.proposal.ops || []).length) {
    const named = placeNames(ctx.proposal.ops || [], deps.data.places);
    const said = reply.parts.map((x) => x.text).join(' ').toLowerCase();
    if (named.length && !named.some((n) => said.includes(n.toLowerCase()))) reply = { ...reply, parts: [{ text: `${(ctx.proposal.chips || []).join('; ')}. Nothing changes until you say yes.`, source: 'trip' }], versions_said: undefined };
  }
  log.ms = now() - started;
  if (log.first_ms === undefined) log.first_ms = log.ms;
  if (ctx.answeredYes) log.answered_yes = true;
  if (!reply) {
    log.reason = failure || 'invalid_output';
    await stepLog(deps.store, ctx.runId, log, 'failed', now);
    return { status: 502, body: { reason: 'llm' }, log };
  }

  // G3: the facts check, against what we sent and what our tools returned this message.
  const ev = buildEvidence(snapshot, toolResults, message);
  // Hotfix (Kamal, live): a line about what was changed or proposed, with no figure from the offers, is about
  // their trip: it carries no "From the offers" line.
  const did = ctx.actions.length > 0 || Boolean(ctx.proposal) || reply.change_said !== 'none';
  // Rev 00281 (Kamal): before any search there is nothing "we found", so a part marked missing carries no source line.
  const relabelled = reply.parts.map((p) => ((did && p.source === 'our_data' && !hasOfferFigure(p.text)) || (!result && p.source === 'missing') ? { ...p, source: 'trip' } : p));
  const checked = checkParts(relabelled, ev);
  log.dropped_parts = checked.dropped;
  // G2: the page's actions and the proposal are the tools' own (the model only chose to call them).
  log.actions = ctx.actions.map((a) => a.type);
  log.proposal = ctx.proposal ? 'paid' : 'none';
  if (reply.heard) log.heard = reply.heard;
  const cites = reply.cites.filter((c) => knownCite({ result, places: deps.data.places }, c.kind, c.id));
  await stepLog(deps.store, ctx.runId, log, 'done', now);
  return {
    status: 200,
    body: { parts: checked.parts, cites, actions: ctx.actions, proposal: ctx.proposal ? proposalOut(ctx.proposal, deps.data.places) : null, ...(onePage && !ctx.proposal && !ctx.actions.length && (ctx.placeAsk || reply.choices) ? { choices: ctx.placeAsk ? ctx.placeAsk.choices : reply.choices, ...(ctx.placeAsk && ctx.placeAsk.place ? { place_ask: ctx.placeAsk.place } : {}) } : {}), tools: log.tools, ...(onePage && reply.heard ? { heard: reply.heard } : {}), ...(onePage && reply.ask_as === 'popup' ? { ask_as: 'popup' } : {}), ...(ctx.confirm ? { confirm: ctx.confirm } : {}), ...(ctx.learned ? { learned: ctx.learned } : {}) },
    log,
  };
}

/** What the page gets of a proposal: its id, the code-made chips and line, and (UX-2) the dates for its calendar. */
export function proposalOut(p: Proposal, places: any = null) {
  return { id: p.id, chips: p.chips, ...(p.note ? { note: p.note } : {}), ...(p.dates ? { dates: p.dates } : {}), ...(p.kind ? { kind: p.kind } : {}), yes: proposalYes(p, places) };
}

/** UX-4 (M19, L13): the words on every proposal's tapped yes, code-made from what it runs. */
export function proposalYes(p: Proposal, places: any = null): string {
  if (p.cabin) return p.cabin.mode === 'version' ? 'Yes, add it' : 'Yes, check the fares';
  if (Array.isArray(p.versions) && p.versions.length) return p.versions.length === 1 ? 'Yes, add it' : 'Yes, add them';
  if (p.recheck) return 'Yes, check again';
  const named = placeNames(p.ops || [], places);
  if (named.length) return `Yes, search ${named.join(' and ')}`.slice(0, 40);
  if (p.dates) return 'Yes, search these dates';
  return 'Yes, search';
}

/** UX-4: the places a change moves the trip to, by name. */
function placeNames(ops: { field: string; value: any }[], places: any): string[] {
  const name = (k: any) => (places && places.cities && places.cities[k] && places.cities[k].name) || String(k || '');
  return placeOps(ops).flatMap((o) => (o.field === 'cities' ? (Array.isArray(o.value) ? o.value.map((x: any) => name(x && x.value)) : []) : [name(o.value)])).filter(Boolean);
}

/**
 * UX-2 (Kamal: "AI opens a calendar for user to visualize the dates"): the calendar under a date proposal answers by
 * code, never the model:
 *   amend { proposal_id, index, start, end }: the traveler moved a range: the same change with those dates, checked as a
 *     search would be, becomes the proposal waiting for the yes (the old one can't run). Nothing is searched.
 *   tap_yes: their tapped yes to the previous reply's proposal: exactly run_search (G1: that proposal only, unused,
 *     ≤ 30 min, today's searches), and a code-made line that says what started.
 */
async function calendarAnswer(input: any, ctx: ToolCtx, log: AskLog, deps: AskDeps, now: () => number, started: number): Promise<AskAnswer> {
  const done = (status: number, body: any): AskAnswer => { log.ms = now() - started; return { status, body, log }; };
  const say = (text: string) => ({ parts: [{ text, source: 'trip' }], cites: [], actions: ctx.actions, proposal: null, tools: [] });
  // UX-4 (H14): Compare / Replace under a place question, answered by code with the place it asked about (no model call).
  if (input.tap_place && typeof input.tap_place === 'object') {
    const choice = input.tap_place.choice === 'compare' || input.tap_place.choice === 'replace' ? input.tap_place.choice : '';
    const r = await placeTap(ctx, choice, input.tap_place.place || {});
    log.tools.push(choice === 'replace' ? 'propose_brief_change' : 'versions');
    log.proposal = ctx.proposal ? 'paid' : 'none';
    return done(200, { ...say(r.text), proposal: ctx.proposal ? proposalOut(ctx.proposal, deps.data.places) : null, ...(ctx.learned ? { learned: ctx.learned } : {}) });
  }
  if (input.tap_yes === true) {
    const out = await runTool('run_search', { proposal_id: ctx.lastProposalId }, ctx);
    log.tools.push('run_search');
    log.actions = ctx.actions.map((a) => a.type);
    if (out.is_error) return done(200, say(String(out.content && out.content.error || 'That search did not start. Nothing was searched.')));
    const a: any = ctx.actions[0];
    // UX-4 (M19): a cabin's yes says the check started; the page adds what it found (or why it couldn't) under it.
    const text = a && a.type === 'versions' ? versionsHonest(ctx.actions, null) : a && a.type === 'cabin' ? `Checking now: ${String(a.what || 'the fares').slice(0, 200)}.` : `Searching now: ${String((a && a.what) || 'the new dates').slice(0, 200)}.`;
    return done(200, say(text));
  }
  const m = input.amend || {};
  const id = typeof m.proposal_id === 'string' ? m.proposal_id : '';
  if (!id || id !== ctx.lastProposalId) return done(409, { reason: 'stale' });
  const p = await loadProposal(deps.store, id, now());
  if (!p || (p.run_id && p.run_id !== ctx.runId)) return done(409, { reason: 'stale' });
  const r = await amendProposal(ctx, p, Number.isInteger(m.index) ? m.index : 0, String(m.start || ''), String(m.end || ''));
  log.tools.push('amend');
  if (typeof r === 'string') return done(200, { refused: r });
  log.proposal = 'paid';
  return done(200, { proposal: proposalOut(r, deps.data.places) });
}

/** The run log (AC-C10): one `ask` step on the run, when there is one. Best effort. */
async function stepLog(store: Store, runId: string | null, log: AskLog, status: 'done' | 'failed', now: () => number) {
  // READ-1: the timing of each round and the tokens (cache read and write), like the other calls' lines.
  const t = log.tokens;
  const line = `[ask] ${log.screen} ${status} rounds=${log.rounds} tools=${log.tools.join(',') || '-'} ms=${log.ms} round_ms=${log.round_ms.join(',') || '-'}${log.same_round ? ' same_round' : ''} in=${t.input} cache_read=${t.cache_read} cache_write=${t.cache_write} out=${t.output} usd=${log.usd.toFixed(6)} dropped=${log.dropped_parts} proposal=${log.proposal}${log.heard ? ` heard=${log.heard}` : ''} actions=${log.actions.join(',') || '-'}${log.unbacked ? ` unbacked=${log.unbacked}` : ''}${log.late ? ` late=${log.late.join(',')}` : ''}${log.reason ? ` reason=${log.reason}` : ''}`;
  console.log(line);
  // CHAT-SPEED (roadmap 9): one timing line per chat turn: rounds, total, the first visible reaction, the tools.
  console.log(`[chat] rounds=${log.rounds} ms=${log.ms} first_ms=${log.first_ms ?? log.ms} tools=${log.tools.join(',') || '-'}${log.same_round ? ' same_round' : ''}${log.answered_yes ? ' answered_yes' : ''}${log.unbacked ? ` unbacked=${log.unbacked}` : ''} ${status}`);
  if (!runId) return;
  try {
    await store.addStep(runId, {
      step: 'ask', status, ms: log.ms, source: 'Claude', calls: log.rounds, usd: Math.round(log.usd * 1e6) / 1e6, at: new Date(now()).toISOString(),
      details: { screen: log.screen, rounds: log.rounds, tools: log.tools, tokens: log.tokens, dropped_parts: log.dropped_parts, proposal: log.proposal, actions: log.actions },
      ...(log.reason ? { note: log.reason } : {}),
    });
  } catch { /* best effort */ }
}
