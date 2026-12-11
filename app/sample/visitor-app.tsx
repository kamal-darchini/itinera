'use client';

import { useEffect } from 'react';
// @ts-ignore: plain JS modules shared with the Phase 0 prototype
import { startApp } from '../../src/ui/app.js';
// @ts-ignore
import { visitorBackend } from '../../src/ui/backend-visitor.js';

let started = false; // React dev mode runs effects twice; the app must start once

/** Roadmap 8 (#127): the one page for a signed-out visitor, on the stored samples only. No network call is made. */
export default function VisitorApp({ data, samples }: { data: any; samples: any }) {
  useEffect(() => {
    if (started) return;
    started = true;
    startApp({ data, backend: visitorBackend(samples), onePage: true });
  }, [data, samples]);
  return null;
}
