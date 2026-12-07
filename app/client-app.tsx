'use client';

import { useEffect } from 'react';
// @ts-ignore: plain JS modules shared with the Phase 0 prototype
import { startApp } from '../src/ui/app.js';
// @ts-ignore
import { remoteBackend } from '../src/ui/backend-remote.js';

let started = false; // React dev mode runs effects twice; the app must start once

export default function ClientApp({ data, sample, onePage = false }: { data: any; sample: boolean; onePage?: boolean }) {
  useEffect(() => {
    if (started) return;
    started = true;
    // onePage: ITINERA_ONE_PAGE on the server (docs/design/one-page.md); off, the app is as before.
    startApp({ data, backend: remoteBackend({ sample, data }), ...(onePage ? { onePage: true } : {}) });
  }, [data, sample, onePage]);
  return null;
}
