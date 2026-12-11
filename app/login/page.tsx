// /login (decision #90): the only page anyone can open without a session.
import LoginForm from './login-form';
import { safeNext, authConfig } from '../../lib/auth.ts';
import { LIMIT_COPY } from '../../src/curation/limits.js';

const SIGNIN_ENDED = LIMIT_COPY.signin;

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in · Itinera' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(Array.isArray(sp.next) ? sp.next[0] : sp.next);
  // B1 (#127): the Google button only with ITINERA_GOOGLE_SIGNIN=on and a client id (off: the password form as before).
  const cfg = authConfig();
  const google = cfg.mode === 'on' ? cfg.google : null;
  const ended = (Array.isArray(sp.ended) ? sp.ended[0] : sp.ended) === '1';
  // B4 (#127): after "Delete my data" the page says it was done.
  const deleted = (Array.isArray(sp.deleted) ? sp.deleted[0] : sp.deleted) === '1';
  return (
    <main className="signin" id="app">
      <div className="signin-card">
        <div className="signin-mark" aria-hidden="true">
          <svg viewBox="0 0 28 28" width="40" height="40" focusable="false"><path d="M7.6 19.4C8.6 11.6 14 7.6 19.4 7.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.1"/><circle cx="6.4" cy="21.4" r="2.6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="21.8" cy="7.6" r="3.6" fill="var(--terra)"/></svg>
        </div>
        <h1 className="signin-title">Itinera</h1>
        {/* G14 (review 5): someone opening a link learns what this is (the Home lede), then what to do. */}
        <p className="signin-lede">Itinera is an AI travel planner. Tell it your trip; it checks real flights and hotels and shows you the best few.</p>
        {/* Roadmap #6: a session that ended mid-use (the page sends ?ended=1) says so, and that nothing is lost. */}
        {ended
          ? <p className="signin-lede" role="status"><strong>{SIGNIN_ENDED.title}</strong> {SIGNIN_ENDED.still}</p>
          : <p className="signin-lede">Sign in to plan your trips.</p>}
        {deleted ? <p className="signin-note" role="status" style={{ marginTop: 'var(--s-4)' }}><strong>Your data was deleted.</strong> You&apos;re signed out.</p> : null}
        <LoginForm next={next} google={google} />
        {/* B4 (#127): the privacy policy and terms, before anyone signs in (Google's consent screen links them too). */}
        <p className="signin-note" style={{ marginTop: 'var(--s-5)' }}><a style={{ color: "inherit", textUnderlineOffset: 3 }} href="/#invite">Request an invite</a> · <a style={{ color: "inherit", textUnderlineOffset: 3 }} href="/privacy">Privacy</a> · <a style={{ color: "inherit", textUnderlineOffset: 3 }} href="/terms">Terms</a></p>
      </div>
    </main>
  );
}
