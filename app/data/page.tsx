// /data "Your data" (B4, #127): behind the sign-in (proxy.ts). What we keep, a download of the preferences, and
// "Delete my data" with a confirm step (app/data/delete-data.tsx → POST /api/account/delete). Offered to members
// only (lib/delete-data.ts canDeleteData): a shared guest login and the operator's login don't get the button.
import { headers } from 'next/headers';
import LegalShell from '../legal-shell';
import DeleteData from './delete-data';
import { chatUser } from '../../lib/chat-thread.ts';
import { canDeleteData } from '../../lib/delete-data.ts';
import { roleOf } from '../../lib/user-caps.ts';
import { CONTACT_EMAIL } from '../../lib/legal.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your data · Itinera' };

export default async function DataPage() {
  const user = chatUser((await headers()).get('cookie'));
  const role = roleOf(user);
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <LegalShell title="Your data">
      <p className="legal-updated"><a href="/">Back to Itinera</a></p>
      <h2>What we keep</h2>
      <p>Your account, your trips and their share links, your conversations about them, your settings and starred hotels, what Itinera remembers about you, and daily counts for the beta&apos;s limits. The <a href="/privacy">privacy policy</a> says what each is for and who else sees what.</p>
      {role === 'guest' ? null : <p><a href="/api/prefs?download=profile">Download your preferences</a> (a JSON file).</p>}

      <h2>Delete my data</h2>
      {user && canDeleteData(user) ? (
        <DeleteData />
      ) : role === 'guest' ? (
        <p className="legal-note">This is a shared guest login, so nothing here is yours to delete. Your own trips list lives only in this browser.</p>
      ) : (
        <p className="legal-note">Deleting data isn&apos;t offered for this login. Write to {mail}.</p>
      )}
    </LegalShell>
  );
}
