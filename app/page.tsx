// The page shell (v3 Studio). The screens themselves are drawn by
// src/ui/app.js, started in ClientApp with the remote backend.
// ITINERA_ONE_PAGE=true (docs/design/one-page.md): one page, one conversation; the header is the
// mark only and Your trips, How we pick and About move to the footer (Kamal's choice 1). Off: as before.

import { readSettings } from '../lib/settings.ts';
import { chooseSources } from '../lib/providers/index.ts';
import { DATA, serverDeps } from '../lib/server.ts';
import ClientApp from './client-app';
import { headers } from 'next/headers';
import { chatUser } from '../lib/chat-thread.ts';
import { isGuest } from '../lib/guest.ts';
import { sampleHome } from '../lib/samples.ts';
import { isVisitor } from '../lib/auth.ts';
import Landing from './landing';
import Attribution from './attribution';
import { getStore } from '../lib/store/index.ts';
import { funnelHit } from '../lib/funnel.ts';
import { providersDown } from '../lib/provider-health.ts';
import { pageMetadata, requestHost, shareBase } from '../lib/public-url.ts';

export const dynamic = 'force-dynamic';

// docs/domain.md: a signed-out visitor (and a link preview) gets the title, description, canonical and card on the
// public address; a signed-in tab stays "Itinera".
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const h = await headers();
  const sp = await searchParams;
  if (!isVisitor(h.get('cookie'), sp.visitor === '1' ? '?visitor=1' : '')) return { title: 'Itinera' };
  return pageMetadata('/', requestHost(h));
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Roadmap 8 (#127): a signed-out visitor gets the front door (no store, no provider, no AI); signed in, the app as before.
  const sp = await searchParams;
  const hdrs = await headers();
  const cookie = hdrs.get('cookie');
  if (isVisitor(cookie, sp.visitor === '1' ? '?visitor=1' : '')) {
    // Roadmap 12: one anonymous count of the step (lib/funnel.ts); nothing about the visitor is kept.
    await funnelHit(await getStore(readSettings()).catch(() => null), 'landing');
    return <Landing limits={readSettings().limits.perUser} />;
  }
  await serverDeps(); // loads the learned cities, so a saved trip to one of them reopens
  const sources = chooseSources(readSettings());
  const onePage = process.env.ITINERA_ONE_PAGE === 'true';
  // DEMO-1 (#111): a guest gets the sample trips on Home and a page without the test-time lines.
  const guest = isGuest(chatUser(cookie));
  // Roadmap 10: a flight or hotel source failing right now is said once on Home, before the traveler searches.
  const down = sources.sample ? [] : providersDown([sources.flights.name, sources.stays.name]);
  // docs/domain.md: share links and the calendar file's link use the public address when one is set (not on a preview).
  const pub = shareBase(requestHost(hdrs));
  const data = { config: DATA.config, places: DATA.places, airports: DATA.airports, ...(pub ? { publicUrl: pub } : {}), ...(guest ? { demo: { guest: true, ...sampleHome() } } : {}), ...(down.length ? { status: { down: down.map((n) => (n === sources.stays.name ? 'hotels' : 'flights')) } } : {}) };
  return (
    <div className="page">
      {/* Polish #10: a saved trip's link opens with the chat column already reserved (no sideways jump). Backlog 3:
          and the page's height (the footer waits below the fold), so nothing moves as the trip lands; on a first visit
          (no look kept yet) the same for the look picker drawn with the first page. */}
      {onePage ? <script dangerouslySetInnerHTML={{ __html: "if(/^#\\/trip\\//.test(location.hash)){document.body.classList.add('opopen');if(innerWidth>=1100)document.body.classList.add('opdock')}else{try{if(!localStorage.getItem('itinera.theme'))document.body.classList.add('opfirst')}catch(e){}}".replace(guest ? /else\{.*$/ : /^$/, '') }} /> : null}
      {guest && !sources.sample ? null : sources.sample ? (
        <p className="samplebar" role="complementary" aria-label="About the prices"><b>Sample data</b> · live search is off · prices are not real · links go to placeholder sample sites</p>
      ) : (
        <p className="samplebar" role="complementary" aria-label="About the prices"><span className="sbl">Prices come from the provider on each row, with their age · confirm the final price with the provider</span><span className="sbs">Prices from each provider · confirm before paying</span></p>
      )}
      <header className={onePage ? 'site opsite' : 'site'}>
        <a className="mark" href="#/" aria-label="Itinera, home"><svg className="markic" viewBox="0 0 28 28" width="30" height="30" aria-hidden="true" focusable="false"><path d="M7.6 19.4C8.6 11.6 14 7.6 19.4 7.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.1"/><circle cx="6.4" cy="21.4" r="2.6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="21.8" cy="7.6" r="3.6" fill="var(--terra)"/></svg><span className="markw">Itinera</span></a>
        {onePage ? null : <nav aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a></nav>}
        {/* PROFILE-2 (Kamal): a quiet way to Your preferences on every page (a guest keeps none, so G9 (review 5): no link for a guest). */}
        {onePage && !guest ? <a className="opprefs" href="#/profile">Preferences</a> : null}
      </header>
      <main id="app" tabIndex={-1} />
      {onePage ? (
        <footer className="foot opfoot">
          <span>Prices and availability aren&apos;t guaranteed. Confirm the final price with each provider.{sources.sample ? null : <Attribution />}</span>
          <nav className="footnav" aria-label="Site"><a href="#/trips">Your trips</a><a href="#/how">How we pick</a><a href="#/about">About</a>{guest ? null : <a href="#/profile">Your preferences</a>}{guest ? null : <a href="/data">Your data</a>}<a href="/privacy">Privacy</a><a href="/terms">Terms</a>{sources.sample ? <span>Sample data</span> : null}<form className="signout" method="post" action="/api/logout" data-confirm="Sign out of Itinera"><button type="submit">Sign out</button></form></nav>
        </footer>
      ) : (
        <footer className="foot">
          <span>Prices and availability aren&apos;t guaranteed. Confirm the final price with each provider.{sources.sample ? null : <Attribution />}</span>
          <span>{guest ? null : <><a href="/data">Your data</a> · </>}<a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · {sources.sample ? 'Sample data · ' : ''}<form className="signout" method="post" action="/api/logout" data-confirm="Sign out of Itinera"><button type="submit">Sign out</button></form></span>
        </footer>
      )}
      <div className="srlive" id="announce" aria-live="polite" />
      <ClientApp data={data} sample={sources.sample} onePage={onePage} />
    </div>
  );
}
