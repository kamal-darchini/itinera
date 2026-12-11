// DEMO-1 (decision #111): a guest login with its own small daily caps, for sharing Itinera with an outside guest.
//
// Who is a guest: a sign-in line (ITINERA_LOGINS, decision #90) that ends in the word `guest`:
//   alice:scrypt$32768$<salt>$<hash> guest
// made by `node scripts/add-login.mjs --guest`. A revision older than DEMO-1 drops such a line as malformed, so a
// guest can never sign in where these caps don't exist.
//
// B2 (#127): the caps now live in lib/user-caps.ts, which gives every signed-in person a role (owner, guest, member)
// and counts each role's own daily caps. This file keeps the guest names other modules import.

export { guestsOf } from './auth.ts';
export { isGuest, GUEST_LIMITS, GUEST_TEXT } from './user-caps.ts';
export type { CapKind as GuestKind } from './user-caps.ts';
