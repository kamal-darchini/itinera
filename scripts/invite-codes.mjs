#!/usr/bin/env node
// B1 (#127): Kamal's invite codes for Google sign-in (lib/invites.ts). Codes live in Firestore `invites/`; each lets
// one new Google account in, once. Uses your gcloud login (Application Default Credentials); no keys involved.
//
//   node scripts/invite-codes.mjs create <n> --label <batch>    make n codes (at most 100 at a time) and print them
//   node scripts/invite-codes.mjs list [--label <batch>]        every code: unused, used (by which email, when) or revoked
//   node scripts/invite-codes.mjs revoke <CODE>                 stop one unused code
//   node scripts/invite-codes.mjs revoke --label <batch>        stop every unused code of a batch
//
// Roadmap 8: the waitlist from the front door (lib/waitlist.ts, Firestore `waitlist/`):
//   node scripts/invite-codes.mjs waitlist [--csv]                every request, oldest first (--csv: email,where,asked)
//   node scripts/invite-codes.mjs invite <n> --label <batch>      a code for each of the n oldest requests; prints
//                                                                 email,code CSV for you to send, then deletes them
//   node scripts/invite-codes.mjs invite <email> [<email>...] --label <batch>   the same for these addresses
//   node scripts/invite-codes.mjs waitlist-remove <email>         delete one request (someone asked us to)
// Inviting deletes the request (the privacy page says so): keep the printed CSV until you've sent the emails.
//
// Project: --project <id>, else GOOGLE_CLOUD_PROJECT, else itinera-514907. With FIRESTORE_EMULATOR_HOST set, it
// talks to the local emulator instead. First time: `gcloud auth application-default login`.

import { Firestore } from '@google-cloud/firestore';
import { FirestoreInvites, showCode } from '../lib/invites.ts';
import { FirestoreWaitlist, normalizeEmail } from '../lib/waitlist.ts';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const project = flag('--project') || process.env.GOOGLE_CLOUD_PROJECT || 'itinera-514907';
const label = flag('--label');
const csv = args.includes('--csv');
if (csv) args.splice(args.indexOf('--csv'), 1);
const [cmd, arg] = args;
const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

function usage(code = 1) {
  console.error('Usage: node scripts/invite-codes.mjs create <n> --label <batch> | list [--label <batch>] | revoke <CODE> | revoke --label <batch>\n'
    + '       | waitlist [--csv] | invite <n> --label <batch> | invite <email>... --label <batch> | waitlist-remove <email>');
  process.exit(code);
}

if (!cmd || cmd === 'help' || cmd === '--help') usage(cmd ? 0 : 1);
const db = new Firestore({ projectId: project });
const inv = new FirestoreInvites(db);
const wl = new FirestoreWaitlist(db);
const where = process.env.FIRESTORE_EMULATOR_HOST ? `emulator ${process.env.FIRESTORE_EMULATOR_HOST}` : `project ${project}`;

try {
  if (cmd === 'create') {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 1 || n > 100 || !label) usage();
    const made = await inv.createCodes(n, label);
    console.error(`${made.length} codes for "${label}" (${where}):`);
    for (const c of made) console.log(showCode(c.code));
  } else if (cmd === 'list') {
    const all = await inv.listCodes(label);
    const counts = { unused: 0, used: 0, revoked: 0 };
    for (const c of all) {
      const state = c.revoked_at ? 'revoked' : c.used_by ? 'used' : 'unused';
      counts[state]++;
      const detail = c.used_by ? `${c.used_email || c.used_by}  ${c.used_at?.slice(0, 16).replace('T', ' ')}` : c.revoked_at ? c.revoked_at.slice(0, 10) : '';
      console.log(`${showCode(c.code)}  ${c.label.padEnd(12)}  ${state.padEnd(7)}  ${detail}`.trimEnd());
    }
    console.error(`${all.length} codes (${where}): ${counts.unused} unused, ${counts.used} used, ${counts.revoked} revoked.`);
  } else if (cmd === 'revoke') {
    if (!arg && !label) usage();
    const done = await inv.revoke(arg ? { code: arg } : { label });
    console.error(done.length ? `Revoked ${done.length}: ${done.map(showCode).join(', ')}` : 'Nothing to revoke (unknown, already used, or already revoked).');
  } else if (cmd === 'waitlist') {
    const all = await wl.list();
    if (csv) console.log('email,where,asked');
    for (const e of all) console.log(csv ? [e.email, e.where, e.at].map(cell).join(',') : `${e.at.slice(0, 16).replace('T', ' ')}  ${e.email.padEnd(32)}  ${e.where}`.trimEnd());
    console.error(`${all.length} waiting (${where}).`);
  } else if (cmd === 'invite') {
    const rest = args.slice(1);
    if (!label || !rest.length) usage();
    const all = await wl.list();
    const n = rest.length === 1 && /^\d+$/.test(rest[0]) ? Number(rest[0]) : null;
    if (n !== null && (n < 1 || n > 100)) usage();
    const pick = n !== null ? all.slice(0, n) : all.filter((e) => rest.map(normalizeEmail).includes(e.email));
    if (!pick.length) { console.error('Nobody to invite (the waitlist is empty, or those addresses are not on it).'); process.exit(1); }
    const codes = await inv.createCodes(pick.length, label);
    console.log('email,code,where');
    pick.forEach((e, i) => console.log([e.email, showCode(codes[i].code), e.where].map(cell).join(',')));
    const gone = await wl.remove(pick.map((e) => e.email));
    console.error(`${codes.length} codes for "${label}" (${where}); ${gone} requests deleted from the waitlist. Keep this CSV until the invites are sent.`);
  } else if (cmd === 'waitlist-remove') {
    if (!arg) usage();
    const gone = await wl.remove([arg]);
    console.error(gone ? 'Deleted.' : 'Not on the waitlist.');
  } else {
    usage();
  }
} catch (e) {
  console.error(`Failed: ${e?.message || e}`);
  process.exit(1);
}
