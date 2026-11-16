// Pick the store from settings. Firestore is loaded lazily so tests and local
// runs without it never import the Google client.

import type { Settings } from '../settings.ts';
import type { Store } from './types.ts';
import { MemoryStore } from './memory.ts';
import { FirestoreStore } from './firestore.ts';

let shared: Store | null = null;

export async function getStore(settings: Settings): Promise<Store> {
  if (shared) return shared;
  if (settings.store === 'firestore') {
    const { Firestore } = await import('@google-cloud/firestore');
    // FIRESTORE_EMULATOR_HOST, when set, points the client at the local emulator (no cost).
    shared = new FirestoreStore(new Firestore({ projectId: settings.gcpProject || 'itinera-local' }) as any);
  } else {
    shared = new MemoryStore();
  }
  return shared;
}

export type { Store, RunRecord, RunStep } from './types.ts';
