// /stats (roadmap 12, lib/funnel.ts): owners only (ITINERA_OWNERS or an owner login line). The last 14 UTC days as a
// plain table: anonymous step counts and the cost guard's spend. Anyone else gets the plain 404 (the proxy already
// sends a signed-out visitor to sign in).
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import LegalShell from '../legal-shell';
import { chatUser } from '../../lib/chat-thread.ts';
import { readSettings } from '../../lib/settings.ts';
import { getStore } from '../../lib/store/index.ts';
import { statsFor } from '../../lib/funnel.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Stats · Itinera', robots: { index: false, follow: false } };

const COLS: [string, string][] = [
  ['landing', 'Front door'], ['sample', 'Sample opened'], ['invite', 'Invite asked'], ['signin', 'Sign-ins'],
  ['search', 'Searches'], ['plan', 'Plans shown'], ['book', 'Book clicked'], ['active', 'Active members'],
];

export default async function StatsPage() {
  const user = chatUser((await headers()).get('cookie'));
  const rows = await statsFor(await getStore(readSettings()), user);
  if (!rows) notFound();
  const usd = (x: number | null) => (x === null ? '–' : `$${x.toFixed(2)}`);
  return (
    <LegalShell title="Stats" lede={<p>Steps counted per UTC day, never people: no cookies, IDs or addresses. Anthropic spend and searches come from the cost guard.</p>}>
      <div className="legal-tablewrap">
        <table className="legal-table">
          <caption className="sr">Funnel steps and cost, the last 14 days, newest first</caption>
          <thead>
            <tr><th scope="col">Day (UTC)</th>{COLS.map(([k, label]) => <th scope="col" key={k}>{label}</th>)}<th scope="col">All searches</th><th scope="col">Anthropic</th><th scope="col">Per active member</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row">{r.day}</th>
                {COLS.map(([k]) => <td key={k}>{r.steps[k as keyof typeof r.steps]}</td>)}
                <td>{r.searches}</td><td>{usd(r.llm_usd)}</td><td>{usd(r.usd_per_active)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </LegalShell>
  );
}
