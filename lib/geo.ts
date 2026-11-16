// Minutes from a stay to the anchor, estimated from coordinates (architecture
// §3.4: "distance × a city factor, labeled estimate"). Providers don't give
// this, so it is our estimate and the UI says so through the terrain note.
//
//   walk    = straight-line km × 1.3 (streets aren't straight) at 4.8 km/h
//   transit = 8 min (walk to stop + wait) + km × 1.3 at 18 km/h

const R_KM = 6371;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(a));
}

export function minutesToAnchor(lat: number, lng: number, anchorLat: number, anchorLng: number) {
  const km = haversineKm(lat, lng, anchorLat, anchorLng) * 1.3;
  return { walk_min: Math.round((km / 4.8) * 60), transit_min: Math.round(8 + (km / 18) * 60) };
}
