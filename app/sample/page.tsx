// /sample (roadmap 8, #127): the two stored samples for anyone, signed in or not. The page carries the samples
// (lib/visitor.ts, built from data/demo in memory) and runs on src/ui/backend-visitor.js: no API, no store read,
// no provider and no AI call. Links: /sample#/trip/<id> (Lisbon + Porto) and /sample#/ideas (Somewhere warm).
import { DATA } from '../../lib/server.ts';
import { sampleHome, sampleLearned } from '../../lib/samples.ts';
import { visitorSamples } from '../../lib/visitor.ts';
import VisitorApp from './visitor-app';
import Attribution from '../attribution';
import { readSettings } from '../../lib/settings.ts';
import { getStore } from '../../lib/store/index.ts';
import { funnelHit } from '../../lib/funnel.ts';
import { headers } from 'next/headers';
import { pageMetadata, requestHost, shareBase } from '../../lib/public-url.ts';

export const dynamic = 'force-dynamic';
// docs/domain.md: title, description, canonical and card on the public address.
export async function generateMetadata() {
  return pageMetadata('/sample', requestHost(await headers()));
}

export default async function SamplePage() {
  await funnelHit(await getStore(readSettings()).catch(() => null), 'sample'); // roadmap 12: a count, no visitor data
  sampleLearned(DATA); // the places the samples use (in memory only)
  const samples = await visitorSamples(DATA.places);
  const home = sampleHome();
  const pub = shareBase(requestHost(await headers()));
  const data = { config: DATA.config, places: DATA.places, airports: DATA.airports, ...(pub ? { publicUrl: pub } : {}), demo: { guest: true, visitor: true, ...home } };
  return (
    <div className="page visitor">
      <script dangerouslySetInnerHTML={{ __html: "if(/^#\\/trip\\//.test(location.hash)){document.body.classList.add('opopen');if(innerWidth>=1100)document.body.classList.add('opdock')}" }} />
      <p className="samplebar" role="complementary" aria-label="About the prices"><b>Sample</b> · {home.trip.checked.replace('Prices checked', 'prices as checked')}, not live · <a href="/#invite">Request an invite</a> to plan your own</p>
      <header className="site opsite">
        <a className="mark" href="/" aria-label="Itinera, front page"><svg className="markic" viewBox="0 0 28 28" width="30" height="30" aria-hidden="true" focusable="false"><path d="M7.6 19.4C8.6 11.6 14 7.6 19.4 7.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.1"/><circle cx="6.4" cy="21.4" r="2.6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="21.8" cy="7.6" r="3.6" fill="var(--terra)"/></svg><span className="markw">Itinera</span></a>
        <a className="opprefs" href="/login">Sign in</a>
      </header>
      <main id="app" tabIndex={-1} />
      <footer className="foot opfoot">
        <span>Prices and availability aren&apos;t guaranteed. Confirm the final price with each provider.<Attribution /></span>
        <nav className="footnav" aria-label="Site"><a href="#/how">How we pick</a><a href="#/about">About</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
      </footer>
      <div className="srlive" id="announce" aria-live="polite" />
      <VisitorApp data={data} samples={samples} />
    </div>
  );
}
