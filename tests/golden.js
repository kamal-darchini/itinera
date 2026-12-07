// Trip model P4 (decision 122): the old 1-city and 2-city paths are gone, so the parity tests compare the one path with
// what the old path gave, recorded once (tests/fixtures/trip-golden/*.json.gz, made with the old code before it was
// deleted). UPDATE_GOLDEN=1 records again from the current code: only for a deliberate change, said in the commit.
import fs from 'node:fs';
import zlib from 'node:zlib';

const DIR = new URL('./fixtures/trip-golden/', import.meta.url);

/** A value as JSON keeps it (undefined fields dropped), so a fresh value compares with a recorded one. */
export const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

/** The recorded value `name`, or (none yet, or UPDATE_GOLDEN=1) make() recorded now. */
export async function golden(name, make) {
  const file = new URL(`${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json.gz`, DIR);
  if (!process.env.UPDATE_GOLDEN && fs.existsSync(file)) return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  const v = plain(await make());
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(v), { level: 9 }));
  return v;
}
