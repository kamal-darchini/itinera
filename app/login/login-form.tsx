'use client';

// The sign-in form: posts to /api/login, then goes to `next` (plus the #/… part of
// the address, which the browser keeps across the redirect but never sends).
import { useEffect, useRef, useState } from 'react';

export default function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
      if (res.ok && body.ok) {
        const to = typeof body.next === 'string' ? body.next : '/';
        window.location.assign(to.includes('#') ? to : to + window.location.hash);
        return;
      }
      setError(res.status === 429 || res.status === 503 ? body.message || "Sign-in isn't available right now." : "That didn't match.");
    } catch {
      setError("Couldn't reach Itinera. Check your connection and try again.");
    }
    setBusy(false);
    if (pass.current) { pass.current.value = ''; pass.current.focus(); }
  }

  return (
    <form className="signin-form" onSubmit={submit} noValidate>
      <label className="signin-field">
        <span>Username</span>
        <input ref={user} name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required aria-invalid={error ? true : undefined} aria-describedby={error ? 'signin-error' : undefined} />
      </label>
      <label className="signin-field">
        <span>Password</span>
        <input ref={pass} name="password" type="password" autoComplete="current-password" required aria-invalid={error ? true : undefined} aria-describedby={error ? 'signin-error' : undefined} />
      </label>
      <p className="signin-error" id="signin-error" role="alert">{error}</p>
      <button className="btn signin-btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
