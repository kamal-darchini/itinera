// B4 (#127): the frame of the plain pages (privacy, terms, your data): the mark, one column of text, and the links
// between them. Light or dark follows the system, like the sign-in page (set before paint: no flash).
import type { ReactNode } from 'react';
import './legal.css';
import { CONTACT_EMAIL } from '../lib/legal.ts';

const THEME = "try{document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){}";

export default function LegalShell({ title, updated, lede, children }: { title: string; updated?: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <div className="legal">
      <script dangerouslySetInnerHTML={{ __html: THEME }} />
      <header className="legal-top">
        <a className="legal-mark" href="/" aria-label="Itinera, home">
          <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden="true" focusable="false"><path d="M7.6 19.4C8.6 11.6 14 7.6 19.4 7.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="0.1 3.1"/><circle cx="6.4" cy="21.4" r="2.6" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="21.8" cy="7.6" r="3.6" fill="var(--terra)"/></svg>
          <span>Itinera</span>
        </a>
      </header>
      <main className="legal-main" id="app">
        <h1>{title}</h1>
        {updated ? <p className="legal-updated">Last updated {updated}</p> : null}
        {lede ? <div className="legal-lede">{lede}</div> : null}
        {children}
      </main>
      <footer className="legal-foot">
        <nav aria-label="Legal"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href={`mailto:${CONTACT_EMAIL}`}>Contact</a></nav>
      </footer>
    </div>
  );
}
