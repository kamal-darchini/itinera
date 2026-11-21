// North-star #6 (reliability): the search's newline-delimited JSON stream.
//
// A long search (a 2-city re-check) can go 30 s and more between two progress events,
// and a stream that sends no bytes for that long can be cut by something on the way
// (seen at about 50 s through `gcloud run services proxy`; the server still finished
// and saved the run). So, while the run works:
//   - a small {"type":"ping"} line goes out every PING_MS (10 s), so the line is never idle;
//   - {"type":"run","run_id"} goes out as soon as the run exists in the store, so the page
//     can pick it up again by id (GET /api/runs/<id>, then /api/runs/<id>/trip) if the
//     stream still drops: no second search, no paid call;
//   - a browser that went away never stops the run: sends after that are dropped quietly,
//     so the run still finishes and saves its result for the page to load.

export const PING_MS = 10_000;

type Send = (e: unknown) => void;

export function searchStream(work: (send: Send) => Promise<void>, o: { pingMs?: number } = {}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const pingMs = o.pingMs ?? PING_MS;
  let open = true;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send: Send = (e) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(JSON.stringify(e) + '\n')); } catch { open = false; stop(); }
      };
      if (pingMs > 0) timer = setInterval(() => send({ type: 'ping' }), pingMs);
      try {
        await work(send);
      } catch (e: any) {
        send({ type: 'error', run_id: null, message: 'The search failed unexpectedly.' });
        console.error('search failed', e?.message);
      } finally {
        stop();
        if (open) { open = false; try { controller.close(); } catch { /* already closed */ } }
      }
    },
    cancel() {
      // The browser (or a proxy on the way) went away: the run goes on and saves its result.
      open = false;
      stop();
    },
  });
}
