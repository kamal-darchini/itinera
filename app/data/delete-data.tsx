'use client';

// "Delete my data" (B4, #127): one button, then a confirm step in plain words, then the delete. The browser sends the
// trips it lists (Your trips) so records from before runs carried an owner are found too, then forgets its own copies
// (every itinera* key in local and session storage) and goes to the sign-in page, signed out.
import { useRef, useState } from 'react';

function tripIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem('itinera-trips') || '[]');
    return Array.isArray(raw) ? raw.map((t: any) => t && t.run_id).filter((x: unknown) => typeof x === 'string').slice(0, 50) : [];
  } catch { return []; }
}

function forgetBrowser() {
  for (const s of [() => localStorage, () => sessionStorage]) {
    try {
      const st = s();
      for (const k of Object.keys(st)) if (k.startsWith('itinera')) st.removeItem(k);
    } catch { /* storage off: nothing kept */ }
  }
}

export default function DeleteData() {
  const [step, setStep] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [error, setError] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  async function remove() {
    setStep('busy');
    setError('');
    try {
      const r = await fetch('/api/account/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'delete', trips: tripIds() }) });
      if (r.ok) {
        forgetBrowser();
        window.location.assign('/login?deleted=1');
        return;
      }
      const b = await r.json().catch(() => ({}));
      setError(typeof b?.message === 'string' ? b.message : "Your data couldn't be deleted just now. Try again in a minute.");
    } catch {
      setError("Your data couldn't be deleted just now. Check your connection and try again.");
    }
    setStep('confirm');
  }

  if (step === 'idle') {
    return (
      <>
        <p>Deletes your account, trips, share links, conversations, settings and stars. You&apos;ll be signed out.</p>
        <div className="legal-actions">
          <button type="button" className="legal-btn quiet" onClick={() => { setStep('confirm'); setTimeout(() => cancelRef.current?.focus(), 0); }}>Delete my data…</button>
        </div>
      </>
    );
  }
  return (
    <div className="legal-confirm" role="alertdialog" aria-labelledby="del-q" aria-describedby="del-d">
      <p id="del-q"><strong>Delete everything Itinera keeps about you?</strong></p>
      <p id="del-d" style={{ marginTop: 'var(--s-2)' }}>Your trips, their share links and your conversations will be gone for good. This can&apos;t be undone.</p>
      <div className="legal-actions">
        <button type="button" className="legal-btn danger" onClick={remove} disabled={step === 'busy'}>{step === 'busy' ? 'Deleting…' : 'Delete everything'}</button>
        <button type="button" className="legal-btn quiet" ref={cancelRef} onClick={() => { setStep('idle'); setError(''); }} disabled={step === 'busy'}>Cancel</button>
      </div>
      {error ? <p className="legal-error" role="alert">{error}</p> : null}
    </div>
  );
}
