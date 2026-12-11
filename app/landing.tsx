// Roadmap 8 (#127, docs/specs/public-release.md §8): the signed-out front door at `/`. What Itinera is, one example
// sentence, the two stored samples (open signed out on /sample, 0 calls), "Request an invite", "Sign in", the beta's
// limits said once, Privacy and Terms. A server component: nothing here reads the store or calls anyone.
import './landing.css';
import WaitlistForm from './waitlist-form';
import { sampleHome, SAMPLE_TRIP } from '../lib/samples.ts';
import samples from '../data/demo/samples.json' with { type: 'json' };

// Light or dark follows the system, like the sign-in and legal pages (set before paint: no flash). An old share link
// (/#/trip/<id>) opened signed out goes on: a sample to /sample, anything else to sign in and back.
const BOOT = `try{document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){}
(function(){var h=location.hash||'';if(!/^#\\/./.test(h))return;var m=/^#\\/trip\\/([0-9a-f-]{36})/.exec(h);
if(m&&${JSON.stringify([...new Set((samples as any).runs.map((r: any) => r.id))])}.indexOf(m[1])>=0){location.replace('/sample'+h);return}
if(/^#\\/(ideas|how|about)\\/?$/.test(h)){location.replace('/sample'+h);return}
location.replace('/login?next='+encodeURIComponent('/'+h))})();`;

const MARK = (
  <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" focusable="false"><path d="M7.6 19.4C8.6 11.6 14 7.6 19.4 7.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.1"/><circle cx="6.4" cy="21.4" r="2.6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="21.8" cy="7.6" r="3.6" fill="var(--terra)"/></svg>
);

export default function Landing({ limits }: { limits: { searches: number; ask: number } }) {
  const home = sampleHome();
  const S = samples as any;
  const ideas = S.ideas || null;
  const sentence = String((S.runs[0] && S.runs[0].text) || '');
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="fd">
      <script dangerouslySetInnerHTML={{ __html: BOOT }} />
      <header className="fd-top">
        <a className="fd-mark" href="/" aria-label="Itinera">{MARK}<span>Itinera</span></a>
        <nav className="fd-nav" aria-label="Account"><a href="#invite">Request an invite</a><a className="fd-signin" href="/login">Sign in</a></nav>
      </header>

      <main className="fd-main" id="app">
        <section className="fd-hero" aria-labelledby="fdTitle">
          <h1 id="fdTitle">Describe the trip.<span> Itinera plans it.</span></h1>
          <p className="fd-lede">An AI travel planner. Tell it your trip in your own words; it checks real flights and hotels and shows you the best few, side by side.</p>
          <figure className="fd-example">
            <blockquote><p>{sentence}</p></blockquote>
            <figcaption><a href={`/sample#/trip/${SAMPLE_TRIP}`}>See what Itinera made of it<span aria-hidden="true"> →</span></a></figcaption>
          </figure>
        </section>

        <section className="fd-samples" aria-labelledby="fdSamples">
          <h2 id="fdSamples">Open a sample</h2>
          <div className="fd-cards">
            <a className="fd-card" href={`/sample#/trip/${SAMPLE_TRIP}`}>
              <span className="fd-kind">Trip</span>
              <span className="fd-name">{home.trip.title}</span>
              <span className="fd-sub">{home.trip.sub}</span>
              <span className="fd-go">Open the plan<span aria-hidden="true"> →</span></span>
            </a>
            {ideas ? (
              <a className="fd-card" href="/sample#/ideas">
                <span className="fd-kind">Ideas</span>
                <span className="fd-name">Somewhere warm in February</span>
                <span className="fd-sub">{plural(ideas.cards.length, 'place', 'places')} from {ideas.from?.name || 'San Francisco'}: {ideas.cards.map((c: any) => c.name).join(', ')}</span>
                <span className="fd-go">Compare them<span aria-hidden="true"> →</span></span>
              </a>
            ) : null}
          </div>
          <p className="fd-note">{home.trip.checked}. Samples open without an account and aren&apos;t live.</p>
        </section>

        <section className="fd-invite" id="invite" aria-labelledby="fdInvite">
          <div className="fd-invite-copy">
            <h2 id="fdInvite">Request an invite</h2>
            <p>Itinera is in a small, invite-only beta. Leave your email and we&apos;ll send you an invite as places open.</p>
            <p className="fd-limits">In the beta, each person has {plural(limits.searches, 'search', 'searches')} and {plural(limits.ask, 'chat message', 'chat messages')} a day. Itinera never books and takes no commission: you book with the airline or hotel.</p>
          </div>
          <div className="fd-invite-form">
            <WaitlistForm />
            <p className="fd-fine">We keep your email only to send the invite. <a href="/privacy">Privacy</a></p>
          </div>
        </section>
      </main>

      <footer className="fd-foot">
        <span>Prices come from each provider. Confirm the final price before paying.</span>
        <nav aria-label="Legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/login">Sign in</a></nav>
      </footer>
    </div>
  );
}
