// MEM-1: read one array of a big JSON answer item by item, as the bytes arrive.
//
// LiteAPI's rates answer is {"data":[{hotel},{hotel},…], …}; for 50 Lisbon hotels it can be tens of MB, and
// res.json() holds the whole text and the whole parsed tree at once (about 4.5 KB of heap per rate: 40,000
// rates ≈ 200 MB, past Cloud Run's 256 MB heap). Here each element of the array is parsed on its own and
// handed to `onItem`, which keeps only what it needs; the element's text and tree are garbage right after.
// Memory is one element at a time, whatever the size of the answer.
//
// Guards (the answer is cut, never the process): `maxBytes` for the whole answer, `maxItemBytes` for one
// element (that element is skipped and counted), and `stop()` asked between elements (the heap guard).
// Everything before a cut is kept; the reason is returned for the log.

export type ItemsCut = 'bytes' | 'memory' | null;
export type ItemsRead = { items: number; bytes: number; skipped: number; cut: ItemsCut };
export type ItemsLimits = { maxBytes?: number; maxItemBytes?: number; stop?: () => boolean };

/**
 * Feed text chunks; calls onItem(value) for each complete element of the top-level array under `key`.
 * Other top-level fields are skipped. Strings and escapes are tracked across chunk borders.
 */
export class JsonItems {
  private depth = 0;
  private inStr = false;
  private esc = false;
  private keyBuf: string | null = null; // the depth-1 string being read (a key)
  private lastKey = '';
  private inTarget = false; // inside the wanted array (depth 2)
  private item: string[] | null = null;
  private itemLen = 0;
  private skipping = false;
  items = 0;
  skipped = 0;
  bytes = 0;
  private key: string;
  private onItem: (v: any) => void;
  private maxItemBytes: number;
  constructor(key: string, onItem: (v: any) => void, maxItemBytes = Infinity) {
    this.key = key;
    this.onItem = onItem;
    this.maxItemBytes = maxItemBytes;
  }

  push(chunk: string) {
    this.bytes += chunk.length;
    let start = this.item && !this.skipping ? 0 : -1; // where the open element's text starts in this chunk
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (this.inStr) {
        if (this.esc) this.esc = false;
        else if (c === 92) this.esc = true; // backslash
        else if (c === 34) { // closing quote
          this.inStr = false;
          if (this.keyBuf !== null) { this.lastKey = this.keyBuf; this.keyBuf = null; }
        } else if (this.keyBuf !== null && this.keyBuf.length < 64) this.keyBuf += chunk[i];
        continue;
      }
      if (c === 34) { this.inStr = true; if (this.depth === 1) this.keyBuf = ''; continue; }
      if (c === 123 || c === 91) { // { [
        if (this.depth === 1 && c === 91 && this.lastKey === this.key) this.inTarget = true;
        else if (this.inTarget && this.depth === 2) { this.item = []; this.itemLen = 0; this.skipping = false; start = i; }
        this.depth++;
        continue;
      }
      if (c === 125 || c === 93) { // } ]
        this.depth--;
        if (this.inTarget && this.depth === 2 && this.item) { this.close(chunk, start, i + 1); start = -1; }
        else if (this.inTarget && this.depth === 1) this.inTarget = false;
      }
    }
    if (this.item && !this.skipping && start >= 0) this.add(chunk.slice(start));
  }

  private add(s: string) {
    this.itemLen += s.length;
    if (this.itemLen > this.maxItemBytes) { this.skipping = true; this.item = []; return; }
    this.item!.push(s);
  }

  private close(chunk: string, start: number, end: number) {
    if (!this.skipping && start >= 0) this.add(chunk.slice(start, end));
    const parts = this.item!;
    const skipped = this.skipping;
    this.item = null;
    this.skipping = false;
    if (skipped) { this.skipped++; return; }
    let v: any;
    try { v = JSON.parse(parts.join('')); } catch { this.skipped++; return; }
    this.items++;
    this.onItem(v);
  }
}

/** A web ReadableStream of bytes (fetch's res.body) → items, within the limits. */
export async function readItems(body: ReadableStream<Uint8Array>, key: string, onItem: (v: any) => void, lim: ItemsLimits = {}): Promise<ItemsRead> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let cut: ItemsCut = null;
  const p = new JsonItems(key, (v) => { if (cut) return; onItem(v); if (lim.stop && lim.stop()) cut = 'memory'; }, lim.maxItemBytes);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      p.push(dec.decode(value, { stream: true }));
      if (cut) break;
      if (lim.maxBytes && p.bytes > lim.maxBytes) { cut = 'bytes'; break; }
    }
    if (!cut) p.push(dec.decode());
  } finally {
    if (cut) reader.cancel().catch(() => {});
    else reader.releaseLock();
  }
  return { items: p.items, bytes: p.bytes, skipped: p.skipped, cut };
}

/** A parsed answer (a stub with only json()) → the same calls, for code that must work either way. */
export function itemsOf(body: any, key: string, onItem: (v: any) => void, lim: ItemsLimits = {}): ItemsRead {
  const list = Array.isArray(body?.[key]) ? body[key] : [];
  let n = 0;
  let cut: ItemsCut = null;
  for (const v of list) { onItem(v); n++; if (lim.stop && lim.stop()) { cut = 'memory'; break; } }
  return { items: n, bytes: 0, skipped: 0, cut };
}
