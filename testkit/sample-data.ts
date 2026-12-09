// Sample data for tests and evals: a JSON reader rooted at the repo, the real fixtures, and the
// Seattle → Lisbon sample brief. Used by tests/phase1 and evals/harness.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TODAY } from './settings.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const json = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

export const data = {
  places: json('fixtures/places.json'),
  airports: json('fixtures/airports.json'),
  offers: json('fixtures/sample-offers.json'),
  config: json('config/good-criteria.json'),
};

/** A Seattle → Lisbon brief, Oct 4 – 11 2027, 2 adults, no toggles. */
export async function lisbonBrief() {
  const { parseTrip } = await import('../src/intake/parse.js');
  return parseTrip('Lisbon from Seattle, Oct 4 – 11, 2 adults', data.places, TODAY);
}
