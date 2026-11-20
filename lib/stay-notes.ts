// L7-T3: a search for several rooms never ends with an unexplained 0 stays.
// Sources report, per stay window, how many hotels had rates but none for all
// the rooms together (StayStats.multi_room_missing). When no window got a
// single stay and that is why, the Stays step says so on the page.

import type { StayStats } from './providers/types.ts';

/** "LiteAPI had rates at 12 hotels, but none for 2 rooms together." or null. */
export function multiRoomNote(stats: StayStats[], source: string): string | null {
  if (!stats.length || stats.some((s) => s.stays > 0)) return null;
  const hit = stats.filter((s) => (s.rooms || 0) > 1 && (s.multi_room_missing || 0) > 0);
  if (!hit.length) return null;
  // Windows mostly ask about the same hotels near the anchor: the largest count, not a sum.
  const n = Math.max(...hit.map((s) => s.multi_room_missing || 0));
  return `${source} had rates at ${n} hotel${n === 1 ? '' : 's'}, but none for ${hit[0].rooms} rooms together.`;
}

/** Hotels with rates but none for all the rooms, summed over the windows (for the run log). */
export const multiRoomMissing = (stats: StayStats[]) => stats.reduce((n, s) => n + (s.multi_room_missing || 0), 0);
