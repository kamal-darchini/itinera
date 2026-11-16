// The page shell (v3 Studio). The screens themselves are drawn by
// src/ui/app.js, started in ClientApp with the remote backend.

import { readSettings } from '../lib/settings.ts';
import { chooseSources } from '../lib/providers/index.ts';
import { DATA } from '../lib/server.ts';
import ClientApp from './client-app';

export const dynamic = 'force-dynamic';

export default function Page() {
  const sources = chooseSources(readSettings());
  const data = { config: DATA.config, places: DATA.places, airports: DATA.airports };
  return (
    <div className="page">
      {sources.sample ? (
        <p className="samplebar"><b>Sample data</b> · live search is off · prices are not real · links go to placeholder sample sites</p>
      ) : (
        <p className="samplebar">Prices come from the provider on each row, with their age · confirm the final price with the provider</p>
      )}
      <header className="site">
        <a className="mark" href="#/">Itinera</a>
        <nav aria-label="Site"><a className="hide" href="#/how">How it works</a><a href="#/about">About</a></nav>
      </header>
      <main id="app" tabIndex={-1} />
      <footer className="foot">
        <span>Prices and availability aren&apos;t guaranteed. Confirm the final price with each provider.</span>
        <span>{sources.sample ? 'Sample data' : ''}</span>
      </footer>
      <div className="srlive" id="announce" aria-live="polite" />
      <ClientApp data={data} sample={sources.sample} />
    </div>
  );
}
