'use client';

// Roadmap 8 (#127): "Request an invite" on the front door. Posts to /api/waitlist; no email is sent from here.
// `company` is a honeypot: off screen, skipped by keyboard and autofill; people never fill it.
import { useRef, useState } from 'react';

export default function WaitlistForm() {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const email = useRef<HTMLInputElement>(null);
  const where = useRef<HTMLInputElement>(null);
  const company = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === 'busy') return;
    const value = email.current?.value.trim() || '';
    if (!value || !/^\S+@\S+\.\S+$/.test(value)) { setError('Enter an email address, like you@example.com.'); email.current?.focus(); return; }
    setState('busy');
    setError('');
    try {
      const res = await fetch('/api/waitlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: value, where: where.current?.value || '', company: company.current?.value || '' }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) { setDone(body.message || "Thanks. We'll email you an invite."); setState('done'); return; }
      setError(body.message || "That didn't go through. Try again in a minute.");
    } catch {
      setError("That didn't go through. Check your connection and try again.");
    }
    setState('idle');
  }

  if (state === 'done') {
    return <p className="fd-done" role="status" tabIndex={-1} ref={(el) => el?.focus()}>{done}</p>;
  }
  return (
    <form className="fd-form" onSubmit={submit} noValidate>
      <label className="fd-field">
        <span>Email</span>
        <input ref={email} type="email" name="email" autoComplete="email" inputMode="email" maxLength={254} required aria-invalid={error ? true : undefined} aria-describedby={error ? 'fdError' : undefined} placeholder="you@example.com" />
      </label>
      <label className="fd-field">
        <span>Where would you like to go? <em>Optional</em></span>
        <input ref={where} type="text" name="where" autoComplete="off" maxLength={120} placeholder="Japan in the spring, with the kids" />
      </label>
      <div className="fd-hp" aria-hidden="true">
        <label>Company <input ref={company} type="text" name="company" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <button className="fd-btn" type="submit" disabled={state === 'busy'}>{state === 'busy' ? 'Sending…' : 'Request an invite'}</button>
      <p className="fd-error" id="fdError" role="alert">{error}</p>
    </form>
  );
}
