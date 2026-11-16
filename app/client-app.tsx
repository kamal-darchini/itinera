'use client';

import { useEffect } from 'react';
// @ts-ignore: plain JS modules shared with the Phase 0 prototype
import { startApp } from '../src/ui/app.js';
// @ts-ignore
import { remoteBackend } from '../src/ui/backend-remote.js';

let started = false; // React dev mode runs effects twice; the app must start once

export default function ClientApp({ data, sample }: { data: any; sample: boolean }) {
  useEffect(() => {
    if (started) return;
    started = true;
    startApp({ data, backend: remoteBackend({ sample, data }) });
  }, [data, sample]);
  return null;
}
