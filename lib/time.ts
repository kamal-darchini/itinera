// Time-zone helpers for provider adapters (the engine works on local time + offset).

function offsetMinutesAt(utcMs: number, tz: string): number {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcMs))
    .find((p) => p.type === 'timeZoneName')!.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(part);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

export function fmtOffset(min: number): string {
  const sign = min < 0 ? '-' : '+';
  const a = Math.abs(min);
  return `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

/** A UTC instant shown as local "YYYY-MM-DDTHH:MM" plus its offset in a zone. */
export function utcToLocal(utcMs: number, tz: string): { local: string; offset: string } {
  const off = offsetMinutesAt(utcMs, tz);
  return { local: new Date(utcMs + off * 60000).toISOString().slice(0, 16), offset: fmtOffset(off) };
}

/** "2027-10-04T07:05:00+02:00" → { local: "2027-10-04T07:05", offset: "+02:00", utcMs }. */
export function splitIso(iso: string): { local: string; offset: string; utcMs: number } {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  if (!m) throw new Error(`unexpected time format: ${iso}`);
  const offset = m[2] === 'Z' ? '+00:00' : m[2];
  return { local: m[1], offset, utcMs: Date.parse(iso) };
}

/** "Z", "GMT", "UTC", "+01:00", "+0100" → an ISO offset ("Z" / "+01:00"); anything else → ''. */
function isoZone(z: string | null | undefined): string {
  const t = String(z || '').trim().toUpperCase();
  if (t === 'Z' || t === 'GMT' || t === 'UTC') return 'Z';
  const m = /^(?:GMT|UTC)?([+-])(\d{2}):?(\d{2})$/.exec(t);
  return m ? `${m[1]}${m[2]}:${m[3]}` : '';
}

/**
 * Roadmap #20: the calendar date of a provider timestamp in a zone (the hotel's).
 * The stamp's zone is its own suffix ("…Z", "…+01:00") or `opts.zone` (LiteAPI's
 * real responses send "2027-01-24 00:00:00" with timezone "GMT"). "2027-10-02T23:59:00Z"
 * in Europe/Lisbon → "2027-10-03" (summer time, +01:00). A stamp with no zone is
 * read as the provider's own clock and keeps its date; so does any stamp when the
 * hotel's zone isn't known. opts.lastFree: the stamp is when a charge starts, so the
 * date is that of the minute before it (00:00 on the 24th → the 23rd). Bad input → null.
 */
export function localDateIn(stamp: string, tz?: string | null, opts: { zone?: string | null; lastFree?: boolean } = {}): string | null {
  const s = String(stamp || '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m) return null;
  if (!m[2]) return m[1]; // a date alone: nothing to convert
  const zone = isoZone(m[3]) || isoZone(opts.zone);
  const back = opts.lastFree ? 60000 : 0;
  // The provider's own wall clock (no zone, or no hotel zone to move it to).
  const wall = () => new Date(Date.parse(`${m[1]}T${m[2]}:00Z`) - back).toISOString().slice(0, 10);
  if (!zone || !tz) return wall();
  const ms = Date.parse(`${m[1]}T${m[2]}:00${zone}`) - back;
  if (!Number.isFinite(ms)) return m[1];
  try {
    return utcToLocal(ms, tz).local.slice(0, 10);
  } catch {
    return wall(); // an unknown zone name: keep the provider's own date
  }
}
