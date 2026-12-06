'use client';

import { useEffect } from 'react';
// @ts-ignore: plain JS modules shared with the Phase 0 prototype
import { startApp } from '../src/ui/app.js';
// @ts-ignore
import { remoteBackend } from '../src/ui/backend-remote.js';

let started = false; // React dev mode runs effects twice; the app must start once

export default function ClientApp({ data, sample, onePage = false, tripModel = false }: { data: any; sample: boolean; onePage?: boolean; tripModel?: boolean }) {
  useEffect(() => {
    if (started) return;
    started = true;
    // onePage: ITINERA_ONE_PAGE on the server (docs/design/one-page.md); off, the app is as before.
    // tripModel: ITINERA_TRIP_MODEL (decision 122): the plan page is drawn by the one segment presenter; off, as before.
    startApp({ data, backend: remoteBackend({ sample, data }), ...(onePage ? { onePage: true } : {}), ...(tripModel ? { tripModel: true } : {}) });
  }, [data, sample, onePage, tripModel]);
  return null;
}
