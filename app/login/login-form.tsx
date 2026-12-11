'use client';

// The sign-in form: posts to /api/login, then goes to `next` (plus the #/… part of
// the address, which the browser keeps across the redirect but never sends).
//
// B1 (#127): with Google sign-in on (`google` = the OAuth client id), "Continue with Google" comes first; a new
// account is asked for its invite code next; the username and password form stays, behind a quiet link.
// With it off, the page is the password form exactly as before.
import { useEffect, useRef, useState } from 'react';

declare global { interface Window { google?: any } }

const GIS_SRC = 'https://accounts.google.com/gsi/client';

function go(next: unknown) {
  const to = typeof next === 'string' ? next : '/';
  window.location.assign(to.includes('#') ? to : to + window.location.hash);
}

/** The email in a Google ID token, only to say which account is signing in (the server checks the token). */
function emailOf(credential: string): string {
  try {
    const p = JSON.parse(atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof p.email === 'string' ? p.email : '';
  } catch { return ''; }
}

export default function LoginForm({ next, google = null }: { next: string; google?: string | null }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(!google);
  const [codeStep, setCodeStep] = useState(false);
  const user = useRef<HTMLInputElement>(null);
  const pass = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Same light/dark rule as the app (src/ui/app.js).
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const set = () => { document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light'; };
    set();
    mq.addEventListener('change', set);
    return () => mq.removeEventListener('change', set);
  }, []);

  useEffect(() => { if (google && showPassword) user.current?.focus(); }, [google, showPassword]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const username = user.current?.value.trim() || '';
    const password = pass.current?.value || '';
    if (!username || !password) { setError("That didn't match."); (username ? pass : user).current?.focus(); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, next }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) { go(body.next); return; }
      setError(res.status === 429 || res.status === 503 ? body.message || "Sign-in isn't available right now." : "That didn't match.");
    } catch {
      setError("Couldn't reach Itinera. Check your connection and try again.");
    }
    setBusy(false);
    if (pass.current) { pass.current.value = ''; pass.current.focus(); }
  }

  const passwordForm = (
    <form className="signin-form" onSubmit={submit} noValidate>
      <label className="signin-field">
        <span>Username</span>
        <input ref={user} name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus={!google} required aria-invalid={error ? true : undefined} aria-describedby={error ? 'signin-error' : undefined} />
      </label>
      <label className="signin-field">
        <span>Password</span>
        <input ref={pass} name="password" type="password" autoComplete="current-password" required aria-invalid={error ? true : undefined} aria-describedby={error ? 'signin-error' : undefined} />
      </label>
      <p className="signin-error" id="signin-error" role="alert">{error}</p>
      <button className="btn signin-btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );

  if (!google) return passwordForm;
  return (
    <>
      {showPassword ? null : <GoogleSignIn clientId={google} next={next} onCodeStep={setCodeStep} />}
      {showPassword ? passwordForm : null}
      {codeStep && !showPassword ? null : <button type="button" className="signin-alt" onClick={() => { setError(''); setShowPassword(!showPassword); }}>
        {showPassword ? 'Continue with Google instead' : 'Use a username and password'}
      </button>}
    </>
  );
}

function GoogleSignIn({ clientId, next, onCodeStep }: { clientId: string; next: string; onCodeStep: (on: boolean) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [credential, setCredential] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => { onCodeStep(needCode); }, [needCode, onCodeStep]);

  async function send(cred: string, code = '') {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/login/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: cred, code, next }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) { go(body.next); return; }
      if (body.need_code) {
        setCredential(cred);
        setNeedCode(true);
        if (code) setError(body.message || "That code isn't valid.");
        setTimeout(() => codeInput.current?.focus(), 0);
      } else {
        setCredential('');
        setNeedCode(false);
        setError(body.message || "Google sign-in didn't go through. Try again.");
      }
    } catch {
      setError("Couldn't reach Itinera. Check your connection and try again.");
    }
    setBusy(false);
  }

  useEffect(() => {
    if (needCode) return;
    let gone = false;
    const draw = () => {
      if (gone || !slot.current || !window.google?.accounts?.id) return;
      const dark = document.documentElement.dataset.theme === 'dark';
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r: any) => { if (r?.credential) send(r.credential); }, ux_mode: 'popup', auto_select: false, itp_support: true });
      slot.current.innerHTML = '';
      window.google.accounts.id.renderButton(slot.current, {
        type: 'standard', theme: dark ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', logo_alignment: 'center',
        width: Math.min(400, Math.max(200, slot.current.offsetWidth || 336)),
      });
    };
    if (window.google?.accounts?.id) { draw(); return () => { gone = true; }; }
    let s = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    if (!s) { s = document.createElement('script'); s.src = GIS_SRC; s.async = true; document.head.appendChild(s); }
    const fail = () => { if (!gone) setLoadFailed(true); };
    s.addEventListener('load', draw);
    s.addEventListener('error', fail);
    return () => { gone = true; s?.removeEventListener('load', draw); s?.removeEventListener('error', fail); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, needCode]);

  function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const code = codeInput.current?.value.trim() || '';
    if (!code) { setError('Enter your invite code.'); codeInput.current?.focus(); return; }
    send(credential, code);
  }

  if (needCode) {
    const email = emailOf(credential);
    return (
      <form className="signin-form" onSubmit={submitCode} noValidate>
        <p className="signin-note">{email ? <>Signing in as <strong>{email}</strong>. </> : null}Itinera is invite-only for now.</p>
        <label className="signin-field">
          <span>Invite code</span>
          <input ref={codeInput} name="invite" type="text" placeholder="ABCD-EFGH" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={20} required aria-invalid={error ? true : undefined} aria-describedby={error ? 'signin-code-error' : undefined} />
        </label>
        <p className="signin-error" id="signin-code-error" role="alert">{error}</p>
        <button className="btn signin-btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        <button type="button" className="signin-alt" onClick={() => { setNeedCode(false); setCredential(''); setError(''); }}>Use another Google account</button>
      </form>
    );
  }
  return (
    <div className="signin-google">
      <div ref={slot} className="signin-google-slot" aria-busy={busy || undefined} />
      <p className="signin-error" role="alert">{loadFailed ? "Google sign-in couldn't load. Check your connection and reload." : error}</p>
    </div>
  );
}
