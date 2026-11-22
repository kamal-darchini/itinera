// Pick the store from settings. Firestore is loaded lazily so tests and local
// runs without it never import the Google client.

import type { Settings } from '../settings.ts';
import type { Store } from './types.ts';
import { MemoryStore } from './memory.ts';
import { FirestoreStore } from './firestore.ts';

// One store per server process, kept on globalThis: a bundler may load this module once per API route (webpack's dev
// server and builds do), and a memory store per route would not see the runs another route saved (UX-2 live check:
// the chat found no plans for a trip /api/search had just kept). Firestore: one client instead of one per route.
const g = globalThis as unknown as { __itineraStore?: Store | null };

export async function getStore(settings: Settings): Promise<Store> {
  if (g.__itineraStore) return g.__itineraStore;
  if (settings.store === 'firestore') {
    const { Firestore } = await import('@google-cloud/firestore');
    // FIRESTORE_EMULATOR_HOST, when set, points the client at the local emulator (no cost).
    g.__itineraStore = new FirestoreStore(new Firestore({ projectId: settings.gcpProject || 'itinera-local' }) as any);
  } else {
    g.__itineraStore = new MemoryStore();
  }
  return g.__itineraStore;
}

export type { Store, RunRecord, RunStep } from './types.ts';
