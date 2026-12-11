// North-star #7 (approved backlog 4): the chat remembered per trip. Each signed-in traveler's
// conversation about a trip is kept with its run, so reopening the trip (Your trips, its link, a
// reload, another device after signing in) draws it again from the store, as it was, with no model call.
//
// What is kept is only what the traveler saw: their words, the replies with their source labels, the
// search's finished progress lines, and short labels of what was done ("[done: …]"). No proposal or
// confirmation ids, no page refs, no keys. At most CHAT_MAX.turns turns and CHAT_MAX.text characters a text.
//
// Who can read it: one record per (run, owner), keyed by the signed-in username (#90). A traveler only
// ever reads their own record; a record whose owner is someone else is refused (403) as a second check.
// A shared link therefore shows the plan only: the person it was shared with sees their own (empty)
// conversation, never the owner's. No sign-in → 401.
//
// GET  /api/runs/:id/chat  → 200 { run_id, turns, at } (turns [] when there is none yet)
// POST /api/runs/:id/chat { turns, at } → 200 { kept: true, n } | { kept: false, reason: 'older' }
// Reads and writes only; no paid call. One small Firestore document per trip and traveler.

import { authConfig, readCookie, verifySession, knownUser, USERNAME_RE } from './auth.ts';
import { packJson, snapshotResult } from './trip.ts';
import type { Store, ChatRecord } from './store/types.ts';

export const CHAT_MAX = { turns: 100, text: 1000, parts: 8, actions: 8, chips: 8, label: 160, bytes: 160_000 };
const RUN_RE = /^[0-9a-f-]{36}$/;
const SOURCES = new Set(['our_data', 'listing', 'guide', 'general', 'missing', 'trip', 'note']);
const STAGE_RE = /^[\w:.-]{1,24}$/;
const TYPE_RE = /^[a-z_]{1,16}$/;

export type ChatPart = { text: string; source: string; stage?: string; href?: string };
export type ChatTurn =
  | { role: 'traveler'; text: string }
  | { role: 'itinera'; parts: ChatPart[]; actions?: { type: string; what: string }[]; proposal?: { chips: string[] }; confirm?: { what: string }; ctx?: string; prog?: 'done' };

/** Who is asking: the signed-in username (one of the logins), 'local' with sign-in off (local only), else null. */
export function chatUser(cookieHeader: string | null, env: Record<string, string | undefined> = process.env, now = Date.now()): string | null {
  const cfg = authConfig(env);
  if (cfg.mode === 'off') return 'local';
  if (cfg.mode !== 'on') return null;
  const s = verifySession(readCookie(cookieHeader), cfg.key, now);
  return s && knownUser(cfg, s.u) && USERNAME_RE.test(s.u) ? s.u : null;
}

/** Text as shown (the page escapes it when drawing), whitespace tidied, at most `max` characters. */
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, max) : '');

/** One turn from the browser, checked field by field; null when it can't be one. Unknown fields (ids, refs, widgets) are dropped. */
function cleanTurn(t: any): ChatTurn | null {
  if (!t || typeof t !== 'object') return null;
  if (t.role === 'traveler') {
    const text = clip(t.text, CHAT_MAX.text);
    return text ? { role: 'traveler', text } : null;
  }
  if (t.role !== 'itinera' || !Array.isArray(t.parts)) return null;
  const parts: ChatPart[] = [];
  for (const p of t.parts.slice(0, CHAT_MAX.parts)) {
    const text = clip(p && p.text, CHAT_MAX.text);
    if (!text) continue;
    const part: ChatPart = { text, source: SOURCES.has(p.source) ? p.source : 'missing' };
    if (typeof p.stage === 'string' && STAGE_RE.test(p.stage)) part.stage = p.stage;
    // A link to another site the traveler asked for (#94), handed over when the browser blocked the tab.
    if (typeof p.href === 'string' && /^https?:\/\/[^\s"'<>]{1,300}$/i.test(p.href)) part.href = p.href;
    parts.push(part);
  }
  if (!parts.length) return null;
  const out: ChatTurn = { role: 'itinera', parts };
  const actions = Array.isArray(t.actions) ? t.actions.slice(0, CHAT_MAX.actions).map((a: any) => ({ type: typeof a?.type === 'string' && TYPE_RE.test(a.type) ? a.type : '', what: clip(a?.what, 120) })).filter((a: any) => a.what) : [];
  if (actions.length) out.actions = actions;
  const chips = t.proposal && Array.isArray(t.proposal.chips) ? t.proposal.chips.slice(0, CHAT_MAX.chips).map((c: unknown) => clip(c, 80)).filter(Boolean) : [];
  if (chips.length) out.proposal = { chips };
  const asked = clip(t.confirm && t.confirm.what, CHAT_MAX.label);
  if (asked) out.confirm = { what: asked };
  const ctx = clip(t.ctx, CHAT_MAX.text);
  if (ctx) out.ctx = ctx;
  if (t.prog) out.prog = 'done';
  return out;
}

/** The thread as kept: checked turns, the last CHAT_MAX.turns, and under CHAT_MAX.bytes (oldest turns go first). */
export function cleanChatTurns(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns = raw.slice(-CHAT_MAX.turns * 2).map(cleanTurn).filter((t): t is ChatTurn => Boolean(t)).slice(-CHAT_MAX.turns);
  while (turns.length > 1 && Buffer.byteLength(JSON.stringify(turns), 'utf8') > CHAT_MAX.bytes) turns.shift();
  return turns;
}

/** The browser's time of the change: a past or present ms time (a day of clock skew allowed); else now. */
function cleanAt(v: unknown, now: number): number {
  const n = typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) && n > 1_600_000_000_000 && n <= now + 86_400_000 ? Math.round(n) : now;
}

type Answer = { status: number; body: any };

/** GET: this traveler's thread for the trip. */
export async function readChat(store: Store, user: string | null, runId: string): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(runId)) return { status: 404, body: { reason: 'missing' } };
  let rec: ChatRecord | null;
  try { rec = await store.getChat(runId, user); } catch (e: any) {
    console.warn(`[chat ${runId}] read failed: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
  if (!rec) return { status: 200, body: { run_id: runId, turns: [], at: 0 } };
  // The record is keyed by its owner; this is the second check, in code.
  if (rec.owner !== user || rec.run_id !== runId) return { status: 403, body: { reason: 'not_yours' } };
  let turns: ChatTurn[] = [];
  try { turns = cleanChatTurns(snapshotResult(rec)); } catch { turns = []; }
  return { status: 200, body: { run_id: runId, turns, at: rec.at } };
}

/** POST: keep this traveler's thread for the trip (a newer copy already kept wins). The trip must exist. */
export async function writeChat(store: Store, user: string | null, runId: string, body: any, now = Date.now()): Promise<Answer> {
  if (!user) return { status: 401, body: { reason: 'signed_out' } };
  if (!RUN_RE.test(runId)) return { status: 404, body: { reason: 'missing' } };
  if (!body || typeof body !== 'object' || !Array.isArray(body.turns)) return { status: 400, body: { reason: 'bad_request' } };
  const turns = cleanChatTurns(body.turns);
  const at = cleanAt(body.at, now);
  try {
    const was = await store.getChat(runId, user);
    if (was && was.owner !== user) return { status: 403, body: { reason: 'not_yours' } };
    if (was && was.at > at) return { status: 200, body: { kept: false, reason: 'older' } };
    // The first save of a thread: only for a trip that exists (no records for made-up ids).
    if (!was && !(await store.getRun(runId))) return { status: 404, body: { reason: 'missing' } };
    await store.saveChat({ run_id: runId, owner: user, at, updated_at: new Date(now).toISOString(), n: turns.length, json: packJson(JSON.stringify(turns)) });
  } catch (e: any) {
    console.warn(`[chat ${runId}] not kept: ${e?.message || e}`);
    return { status: 503, body: { reason: 'store' } };
  }
  return { status: 200, body: { kept: true, n: turns.length } };
}
