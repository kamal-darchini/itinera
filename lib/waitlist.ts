// Roadmap 8 (#127, docs/specs/public-release.md): the invite waitlist on the signed-out front door.
//
// POST /api/waitlist { email, where?, company? } from the landing page. Stored in Firestore `waitlist/` (a new
// collection in the existing database; no new resource, no index):
//   waitlist/{id}   { email, where, at }    id = sha256 of the lower-cased email (one entry per address)
// No confirmation email (there is no mail sender): the page says "We'll email you an invite."
// Guards: `company` is a honeypot (people never see it; a filled one is answered like a success and nothing is kept);
// requests are counted per IP (a keyed hash, never the address, like the sign-in tries) per 15 minutes and for
// everyone per UTC day. A request for an address already listed answers the same, so the page can't be used to learn
// who asked. Kamal lists, exports and invites with scripts/invite-codes.mjs; inviting deletes the entry.
//
// Nothing here can search or call the AI.

import { createHash } from 'node:crypto';
import type { Store } from './store/types.ts';
import { FirestoreStore, type FirestoreLike } from './store/firestore.ts';
import { ipTag } from './auth.ts';

/** Requests (kept or not) per IP per 15 minutes, and for everyone per UTC day. */
export const WAITLIST_LIMITS = { perIpWindow: 5, windowMin: 15, perDay: 300 };
export const WHERE_MAX = 120;
const EMAIL_MAX = 254;
// A plain shape check only (one @, a dot in the domain, no spaces): the invite itself proves the address.
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;

export type WaitlistEntry = { email: string; where: string; at: string };

export interface WaitlistStore {
  /** Adds the entry unless the address is listed already. True when it was added. */
  add(e: WaitlistEntry): Promise<boolean>;
  list(): Promise<WaitlistEntry[]>;
  /** Deletes the entries for these addresses; returns how many were there. */
  remove(emails: string[]): Promise<number>;
}

export const normalizeEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
export const waitlistId = (email: string) => createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 40);
export const validEmail = (email: string) => email.length <= EMAIL_MAX && EMAIL_RE.test(email);

/** The optional line: one line of plain text, trimmed and clipped. */
export function cleanWhere(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, WHERE_MAX);
}

const byAt = (a: WaitlistEntry, b: WaitlistEntry) => a.at.localeCompare(b.at);

export class MemoryWaitlist implements WaitlistStore {
  entries = new Map<string, WaitlistEntry>();
  async add(e: WaitlistEntry) {
    const id = waitlistId(e.email);
    if (this.entries.has(id)) return false;
    this.entries.set(id, { ...e });
    return true;
  }
  async list() { return [...this.entries.values()].sort(byAt).map((e) => ({ ...e })); }
  async remove(emails: string[]) {
    let n = 0;
    for (const m of emails) if (this.entries.delete(waitlistId(m))) n++;
    return n;
  }
}

export class FirestoreWaitlist implements WaitlistStore {
  db: FirestoreLike;
  constructor(db: FirestoreLike) { this.db = db; }
  async add(e: WaitlistEntry) {
    // create() fails when the document exists (code 6): the address is listed already.
    try { await this.db.doc(`waitlist/${waitlistId(e.email)}`).create({ ...e }); return true; } catch (err: any) { if (err?.code === 6) return false; throw err; }
  }
  async list() {
    const snap = await this.db.collection('waitlist').get();
    return (snap.docs.map((d: any) => d.data()) as WaitlistEntry[]).sort(byAt);
  }
  async remove(emails: string[]) {
    let n = 0;
    for (const m of emails) {
      const ref = this.db.doc(`waitlist/${waitlistId(m)}`);
      const snap = await ref.get();
      if (snap.exists) { await ref.delete(); n++; }
    }
    return n;
  }
}

const g = globalThis as unknown as { __itineraWaitlist?: WaitlistStore };
/** The waitlist beside the app's store: Firestore when the app uses Firestore, else one memory list per process. */
export function waitlistFor(store: Store): WaitlistStore {
  if (store instanceof FirestoreStore) return new FirestoreWaitlist(store.db);
  return (g.__itineraWaitlist ||= new MemoryWaitlist());
}

type Counters = { getCounter(key: string): Promise<number>; increment(key: string, by: number): Promise<number> };

function limitKeys(ip: string, now: number) {
  const win = Math.floor(now / (WAITLIST_LIMITS.windowMin * 60000));
  return { ipKey: `waitlist_${ipTag(ip, 'waitlist')}_${win}`, dayKey: `waitlist_day_${new Date(now).toISOString().slice(0, 10)}` };
}

export const WAITLIST_COPY = {
  done: "Thanks. We'll email you an invite.",
  email: 'Enter an email address, like you@example.com.',
  busy: 'Too many requests from here. Try again in 15 minutes.',
  full: "We've had a lot of requests today. Try again tomorrow.",
  failed: "That didn't go through. Try again in a minute.",
};

/** POST /api/waitlist, without Next: the status and body to send. */
export async function handleWaitlist(body: any, ip: string, store: Counters, list: WaitlistStore, now = Date.now()): Promise<{ status: number; body: any; counted?: boolean }> {
  const { ipKey, dayKey } = limitKeys(ip, now);
  const [a, b] = await Promise.all([store.getCounter(ipKey), store.getCounter(dayKey)]);
  if (a >= WAITLIST_LIMITS.perIpWindow) return { status: 429, body: { message: WAITLIST_COPY.busy } };
  if (b >= WAITLIST_LIMITS.perDay) return { status: 429, body: { message: WAITLIST_COPY.full } };
  await Promise.all([store.increment(ipKey, 1), store.increment(dayKey, 1)]);
  // The honeypot: answered like a success, nothing kept.
  if (typeof body?.company === 'string' && body.company.trim()) return { status: 200, body: { ok: true, message: WAITLIST_COPY.done } };
  const email = normalizeEmail(body?.email);
  if (!validEmail(email)) return { status: 400, body: { message: WAITLIST_COPY.email } };
  try {
    await list.add({ email, where: cleanWhere(body?.where), at: new Date(now).toISOString() });
  } catch {
    return { status: 502, body: { message: WAITLIST_COPY.failed } };
  }
  return { status: 200, body: { ok: true, message: WAITLIST_COPY.done }, counted: true }; // counted: a kept request (lib/funnel.ts)
}
