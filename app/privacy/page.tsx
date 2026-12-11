// /privacy (B4, #127): open to anyone. DRAFT for Kamal to approve. Every line is checked against the code
// (lib/delete-data.ts lists what is stored; docs/runbook.md "Data and retention" lists logs and retention).
import LegalShell from '../legal-shell';
import { CONTACT_EMAIL, LEGAL_UPDATED, LOG_RETENTION_DAYS, OPERATOR } from '../../lib/legal.ts';

export const metadata = { title: 'Privacy · Itinera' };

export default function PrivacyPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <LegalShell
      title="Privacy"
      updated={LEGAL_UPDATED}
      lede={<>
        <p>{OPERATOR} keeps only what it needs to plan your trips. No ads. We don&apos;t sell your data or share it for marketing. No tracking cookies.</p>
        <p>You can delete everything we keep about you at any time, in one step.</p>
      </>}
    >
      <h2>Who we are</h2>
      <p>{OPERATOR} is a free travel planner, now in an invite-only beta. In this policy, &ldquo;we&rdquo; means {OPERATOR}. Questions: {mail}.</p>

      <h2>What we keep</h2>
      <ul>
        <li><strong>If you ask for an invite:</strong> your email address, the line about where you&apos;d like to go if you wrote one, and the time you asked. Nothing else; we send no email until your invite.</li>
        <li><strong>Your account.</strong> When you sign in with Google: Google&apos;s account number for you and your email address, the invite code you used and the day you joined. We never see your Google password, and we don&apos;t keep your name or photo.</li>
        <li><strong>Your trips.</strong> What you typed, how {OPERATOR} read it, and the flights, hotels, prices and plans each search found.</li>
        <li><strong>Your conversations</strong> with {OPERATOR} about each trip.</li>
        <li><strong>Your settings and choices:</strong> the look you picked, your home airport, the hotel details you like to see, the hotels you starred, the flight and hotel you picked in a plan, and the versions of a trip you compared.</li>
        <li><strong>What {OPERATOR} knows about you:</strong> travel preferences it remembers, only after you say yes. You can see, change, download or forget them in Your preferences.</li>
        <li><strong>Daily counts</strong> of your searches and messages, to apply the beta&apos;s daily limits.</li>
        <li><strong>Sign-in and invite-request protection:</strong> a count of failed sign-ins and of invite requests, kept against a scrambled form of the network address they came from.</li>
      </ul>
      <p>Opening a sample trip without an account keeps nothing about you on our side: the sample comes with the page, and the chat on it is off.</p>
      <p><strong>Anonymous step counts.</strong> To see whether {OPERATOR} works for people, we count how many times a day each step happens: the front page shown, a sample opened, an invite asked for, a sign-in, a search, plans shown, a booking link opened, and how many members used {OPERATOR} that day. Each is only a number per day. No cookie, ID, network address, name or trip is attached, so a count can&apos;t be traced to you.</p>
      <p>Your browser also keeps your list of recent trips and a few settings on your device (local storage). That list stays on your device.</p>

      <h2>Who else sees what</h2>
      <ul>
        <li><strong>Anthropic</strong> runs the AI (Claude). It receives what you type, your trips and conversations, the search results, and the preferences you let {OPERATOR} remember, to read your trip and answer you.</li>
        <li><strong>Ignav</strong> (flights), <strong>LiteAPI</strong> (hotels and rates) and <strong>Travelpayouts</strong> (recent fares) receive the search itself: places, dates, the number of travelers and children&apos;s ages, and the cabin. Never your name, email or account.</li>
        <li><strong>Google</strong> signs you in, hosts {OPERATOR} and its database (Google Cloud, in the United States), and serves the page&apos;s font, so it sees your network address when the font loads.</li>
        <li><strong>OpenStreetMap</strong> serves the map images straight to your browser, so its servers see your network address and the map area. Hotel photos load the same way from our hotel data provider&apos;s image servers.</li>
        <li><strong>The sellers you choose.</strong> We don&apos;t sell travel. When you open a booking link, you go to that airline, hotel or site, which receives what the link carries (route, dates, travelers). We don&apos;t send them your account.</li>
        <li><strong>People you share a trip link with</strong> can open that trip once they are signed in to {OPERATOR}.</li>
      </ul>
      <p>We don&apos;t sell your data, show ads, or use analytics or advertising trackers. The step counts above are ours, kept as plain daily numbers; no analytics company sees them.</p>

      <h2>Cookies</h2>
      <p>One cookie, <code>itinera_session</code>, keeps you signed in for up to 30 days. It holds no tracking ID and is not shared. On the sign-in page, Google&apos;s sign-in button runs under Google&apos;s own privacy policy.</p>

      <h2>Logs</h2>
      <p>Our server writes short technical lines: timings, costs, counts and trip IDs, so we can fix problems. They don&apos;t contain your trip description, your conversations, your name or your email; at most, the name of a city {OPERATOR} learned for a trip. Google Cloud also records each request to {OPERATOR}: the page or service asked for, the time, your network address and browser type.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li><strong>Logs:</strong> {LOG_RETENTION_DAYS} days, then deleted automatically.</li>
        <li><strong>Invite requests:</strong> until we send your invite, then deleted. You can ask us to delete yours sooner.</li>
        <li><strong>Everything else</strong> (account, trips, conversations, settings): until you delete it. Nothing expires on its own today. We keep no backups that could bring deleted data back.</li>
      </ul>

      <h2>Deleting your data</h2>
      <p>Signed in, open <a href="/data">Your data</a> and choose &ldquo;Delete my data&rdquo;. It deletes your account, your trips and their share links, your conversations, settings, stars and daily counts, and removes your email from the invite you used. It can&apos;t be undone. A trip someone else shared with you stays theirs; only your own conversation about it is deleted.</p>
      <p>Asked for an invite and changed your mind? Write to {mail} from that address and we&apos;ll delete your request.</p>
      <p>Using a shared guest login? It has nothing of yours to delete. Signed in with a username we gave you? &ldquo;Delete my data&rdquo; deletes your data; write to {mail} and we&apos;ll remove the username too. You can also ask us by email to see or delete your data.</p>

      <h2>Changes</h2>
      <p>If this policy changes, we&apos;ll update this page and its date, and tell you in {OPERATOR} before a change that matters.</p>
    </LegalShell>
  );
}
