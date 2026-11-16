// GET /api/go/ignav/:ignavId → 302 to a fresh booking link (exact flight preferred).
// Ignav links aren't stable, so they're fetched on click; each click is one
// capped Ignav call (architecture §3.5).
import { serverDeps } from '../../../../../lib/server.ts';
import { ignavBookingLink } from '../../../../../lib/providers/ignav.ts';
import { BudgetRefused } from '../../../../../lib/providers/types.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const page = (msg: string, status: number) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>Itinera</title><p style="font:16px system-ui;margin:40px">${msg}</p>`, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return page('This link is not valid.', 404);
  const deps = await serverDeps();
  if (!deps.settings.searchEnabled || !deps.settings.keys.ignav) return page('Live booking links are off right now.', 503);
  try {
    const url = await ignavBookingLink(deps.settings.keys.ignav, id, {
      budget: deps.budget, fetch: deps.fetch, timeoutMs: deps.settings.timeouts.providerMs, now: Date.now(), data: deps.data,
    });
    return url ? Response.redirect(url, 302) : page('Ignav has no booking link for this flight any more. Search again for a fresh one.', 404);
  } catch (e) {
    return page(e instanceof BudgetRefused ? "Today's limit for live links is reached. Try again tomorrow." : "Ignav didn't respond. Try again in a minute.", 503);
  }
}
