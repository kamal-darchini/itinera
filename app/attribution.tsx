// Roadmap 10: who the prices and the map come from, said once and quietly in the footer under the results (the
// main page and /sample). The maps keep their own "© OpenStreetMap contributors" line as well.
export const ATTRIBUTION = 'Flights: Ignav · Hotels: LiteAPI · Map © OpenStreetMap contributors';

export default function Attribution() {
  return <span className="footattr">{ATTRIBUTION}</span>;
}
