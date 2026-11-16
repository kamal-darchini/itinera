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
