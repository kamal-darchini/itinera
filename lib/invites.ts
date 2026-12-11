// B1 (public release, #127): invite codes and the Google accounts they let in.
//
// A Google account may enter only with a valid, unused invite code, or once it has been let in before. Kamal makes
// the codes in batches with scripts/invite-codes.mjs (create, list, revoke); nobody else can.
//
// Firestore (two new collections in the existing database; no new resource, no index):
//   invites/{CODE}    { code, label, created_at, used_by?, used_email?, used_at?, revoked_at? }
//   accounts/{uid}    { uid, email, code, label, role: 'member', admitted_at, disabled? }   uid = `g.<Google sub>`
// Using a code and admitting its account is one transaction, so a code can't let in two accounts.
// Memory (tests, local): the same rules in maps.
//
// A code is 8 letters and digits without look-alikes (no 0, O, 1, I, L), shown as ABCD-EFGH; what people type is
// read without case, spaces or dashes.

import { randomInt } from 'node:crypto';
import type { Store } from './store/types.ts';
import { FirestoreStore, type FirestoreLike } from './store/firestore.ts';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 8;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LEN}}$`);
const LABEL_RE = /^[A-Za-z0-9 ._-]{1,40}$/;

export type Invite = { code: string; label: string; created_at: string; used_by?: string; used_email?: string; used_at?: string; revoked_at?: string };
export type Account = { uid: string; email: string; code: string; label: string; role: 'member'; admitted_at: string; disabled?: boolean };
export type AdmitResult = { ok: true; account: Account } | { ok: false; reason: 'invalid' | 'used' | 'revoked' };

export interface InviteStore {
  getAccount(uid: string): Promise<Account | null>;
  /** Use `code` to let `uid` in (one transaction). An account already in stays in, whatever the code. */
  admit(uid: string, email: string, code: string, now?: number): Promise<AdmitResult>;
  createCodes(n: number, label: string, now?: number): Promise<Invite[]>;
  listCodes(label?: string): Promise<Invite[]>;
  /** Revoke one code, or every unused code of a batch label. Returns the codes revoked. */
  revoke(target: { code?: string; label?: string }, now?: number): Promise<string[]>;
  /**
   * B4 "Delete my data": the account record goes, and every invite it used keeps only that it was used (used_by
   * becomes 'deleted', the email goes), so the code can't be used again and nothing points back to the person.
   */
  forget(uid: string): Promise<{ account: boolean; invites: number }>;
}

/** What an invite keeps after its account asked for its data to be deleted. */
export const DELETED = 'deleted';
function forgotten(inv: Invite): Invite {
  const { used_email: _e, ...rest } = inv;
  return { ...rest, used_by: DELETED };
}

/** What someone typed → the stored form (ABCDEFGH), or '' when it can't be a code. */
export function normalizeCode(v: unknown): string {
  if (typeof v !== 'string' || v.length > 40) return '';
  const c = v.toUpperCase().replace(/[\s-]/g, '');
  return CODE_RE.test(c) ? c : '';
}

/** ABCDEFGH → ABCD-EFGH, for people to read and type. */
export const showCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

export function newCode(): string {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

export function cleanLabel(v: unknown): string {
  const l = typeof v === 'string' ? v.trim() : '';
  if (!LABEL_RE.test(l)) throw new Error('A batch label is 1 to 40 letters, digits, spaces, dots, dashes or underscores.');
  return l;
}

const iso = (now: number) => new Date(now).toISOString();
const clip = (s: string, n: number) => String(s || '').slice(0, n);

/** The one rule both stores follow: is this code usable by this uid? */
function check(inv: Invite | null, uid: string): AdmitResult | null {
  if (!inv) return { ok: false, reason: 'invalid' };
  if (inv.revoked_at) return { ok: false, reason: 'revoked' };
  if (inv.used_by && inv.used_by !== uid) return { ok: false, reason: 'used' };
  return null;
}

function newAccount(uid: string, email: string, inv: Invite, now: number): Account {
  return { uid, email: clip(email, 200), code: inv.code, label: inv.label, role: 'member', admitted_at: iso(now) };
}

export class MemoryInvites implements InviteStore {
  invites = new Map<string, Invite>();
  accounts = new Map<string, Account>();

  async getAccount(uid: string) { const a = this.accounts.get(uid); return a ? { ...a } : null; }

  async admit(uid: string, email: string, code: string, now = Date.now()): Promise<AdmitResult> {
    const have = this.accounts.get(uid);
    if (have) return { ok: true, account: { ...have } };
    const inv = this.invites.get(normalizeCode(code)) || null;
    const bad = check(inv, uid);
    if (bad) return bad;
    const account = newAccount(uid, email, inv!, now);
    this.invites.set(inv!.code, { ...inv!, used_by: uid, used_email: account.email, used_at: iso(now) });
    this.accounts.set(uid, account);
    return { ok: true, account: { ...account } };
  }

  async forget(uid: string) {
    const account = this.accounts.delete(uid);
    let invites = 0;
    for (const [c, inv] of this.invites) if (inv.used_by === uid) { this.invites.set(c, forgotten(inv)); invites++; }
    return { account, invites };
  }

  async createCodes(n: number, label: string, now = Date.now()) {
    const out: Invite[] = [];
    while (out.length < n) {
      const code = newCode();
      if (this.invites.has(code)) continue;
      const inv = { code, label: cleanLabel(label), created_at: iso(now) };
      this.invites.set(code, inv);
      out.push({ ...inv });
    }
    return out;
  }

  async listCodes(label?: string) {
    return [...this.invites.values()].filter((i) => !label || i.label === label).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((i) => ({ ...i }));
  }

  async revoke(target: { code?: string; label?: string }, now = Date.now()) {
    const out: string[] = [];
    for (const inv of this.invites.values()) {
      const hit = target.code ? inv.code === normalizeCode(target.code) : Boolean(target.label) && inv.label === target.label;
      if (hit && !inv.revoked_at && !inv.used_by) { inv.revoked_at = iso(now); out.push(inv.code); }
    }
    return out;
  }
}

export class FirestoreInvites implements InviteStore {
  db: FirestoreLike;
  constructor(db: FirestoreLike) { this.db = db; }

  async getAccount(uid: string) {
    if (!/^g\.[0-9]{1,38}$/.test(uid)) return null;
    const snap = await this.db.doc(`accounts/${uid}`).get();
    return snap.exists ? (snap.data() as Account) : null;
  }

  async admit(uid: string, email: string, code: string, now = Date.now()): Promise<AdmitResult> {
    if (!/^g\.[0-9]{1,38}$/.test(uid)) return { ok: false, reason: 'invalid' };
    const c = normalizeCode(code);
    const accRef = this.db.doc(`accounts/${uid}`);
    return this.db.runTransaction(async (tx) => {
      const acc = await tx.get(accRef);
      if (acc.exists) return { ok: true, account: acc.data() as Account };
      if (!c) return { ok: false, reason: 'invalid' };
      const invRef = this.db.doc(`invites/${c}`);
      const snap = await tx.get(invRef);
      const inv = snap.exists ? (snap.data() as Invite) : null;
      const bad = check(inv, uid);
      if (bad) return bad;
      const account = newAccount(uid, email, inv!, now);
      tx.set(invRef, { used_by: uid, used_email: account.email, used_at: iso(now) }, { merge: true });
      tx.set(accRef, account);
      return { ok: true, account };
    });
  }

  async forget(uid: string) {
    if (!/^g\.[0-9]{1,38}$/.test(uid)) return { account: false, invites: 0 };
    const accRef = this.db.doc(`accounts/${uid}`);
    const acc = await accRef.get();
    const used = await this.db.collection('invites').where('used_by', '==', uid).get();
    let invites = 0;
    for (const d of used.docs) {
      const inv = d.data() as Invite;
      if (inv.used_by !== uid) continue;
      await this.db.doc(`invites/${inv.code}`).set(forgotten(inv)); // the whole document, so the email field is gone
      invites++;
    }
    if (acc.exists) await accRef.delete();
    return { account: Boolean(acc.exists), invites };
  }

  async createCodes(n: number, label: string, now = Date.now()) {
    const l = cleanLabel(label);
    const out: Invite[] = [];
    while (out.length < n) {
      const code = newCode();
      const inv: Invite = { code, label: l, created_at: iso(now) };
      // create() fails if the code exists already: then draw another.
      try { await this.db.doc(`invites/${code}`).create(inv); out.push(inv); } catch (e: any) { if (e?.code !== 6) throw e; }
    }
    return out;
  }

  async listCodes(label?: string) {
    let q = this.db.collection('invites');
    if (label) q = q.where('label', '==', label);
    const snap = await q.get();
    return (snap.docs.map((d: any) => d.data()) as Invite[]).sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async revoke(target: { code?: string; label?: string }, now = Date.now()) {
    const codes = target.code ? [normalizeCode(target.code)].filter(Boolean) : target.label ? (await this.listCodes(target.label)).map((i) => i.code) : [];
    const out: string[] = [];
    for (const c of codes) {
      const ref = this.db.doc(`invites/${c}`);
      const done = await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const inv = snap.exists ? (snap.data() as Invite) : null;
        if (!inv || inv.revoked_at || inv.used_by) return false;
        tx.set(ref, { revoked_at: iso(now) }, { merge: true });
        return true;
      });
      if (done) out.push(c);
    }
    return out;
  }
}

const g = globalThis as unknown as { __itineraInvites?: InviteStore };

/** The invite store beside the app's store: Firestore when the app uses Firestore, else one memory store per process. */
export function invitesFor(store: Store): InviteStore {
  if (store instanceof FirestoreStore) return new FirestoreInvites(store.db);
  return (g.__itineraInvites ||= new MemoryInvites());
}
