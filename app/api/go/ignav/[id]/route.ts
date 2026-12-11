// GET /api/go/ignav/:ignavId[?seen=<fare for the party, USD>&n=<travelers>] → 302 to a fresh booking link (exact
// flight preferred). Ignav links aren't stable, so they're fetched on click; each click is one capped Ignav call
// (architecture §3.5).
//
// PRICE-TRUST (Kamal, live: card $7,648 for 2, Singapore Airlines' site about $8K a person): the redirect happens
// only when the seller's price is verified and equals the fare the card showed. Otherwise a short page says what we
// showed, what Ignav knows now, and that the airline's price is the one that counts, with the link one tap away.
import { serverDeps } from '../../../../../lib/server.ts';
import { ignavBookingPick, needsPriceNote, priceNotePage, IGNAV_ID_RE, esc, NOTE_CSS as CSS, NOTE_HEAD, NOTE_MARK, NOTE_BACK } from '../../../../../lib/providers/ignav.ts';
import { BudgetRefused } from '../../../../../lib/providers/types.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const html = (body: string, status: number) =>
  new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Itinera</title>${NOTE_HEAD}<style>${CSS}</style><main>${NOTE_MARK}${body}</main></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const page = (msg: string, status: number) => html(`<div class="sh"><p>${esc(msg)}</p>${NOTE_BACK}</div>`, status);

/** A positive whole number from the query, else null. */
const num = (v: string | null, max: number): number | null => {
  const n = v !== null && /^\d{1,7}$/.test(v) ? Number(v) : NaN;
  return n > 0 && n <= max ? n : null;
};

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!IGNAV_ID_RE.test(id)) return page('This link is not valid.', 404);
  const q = new URL(req.url).searchParams;
  const seen = num(q.get('seen'), 1_000_000);
  const n = num(q.get('n'), 9);
  const deps = await serverDeps();
  if (!deps.settings.searchEnabled || !deps.settings.keys.ignav) return page('Live booking links are off right now.', 503);
  try {
    const pick = await ignavBookingPick(deps.settings.keys.ignav, id, {
      budget: deps.budget, fetch: deps.fetch, timeoutMs: deps.settings.timeouts.providerMs, now: Date.now(), data: deps.data,
    });
    if (!pick.url) return page('There is no booking link for this flight any more. Search again for a fresh one.', 404);
    const note = needsPriceNote(pick, seen);
    // PRICE-TRUST: the facts of each click, so a price gap shows in the logs (no key, no traveler data).
    console.log(`[go] ignav ${id.slice(0, 12)} seen=${seen ?? '-'} n=${n ?? '-'} seller_price=${pick.price ?? '-'} verified=${pick.verified} cabin=${pick.cabin || '-'} ${note ? 'note' : 'redirect'}`);
    return note ? html(priceNotePage(pick, seen!, n), 200) : Response.redirect(pick.url, 302);
  } catch (e) {
    return page(e instanceof BudgetRefused ? "Today's limit for live links is reached. It resets at midnight UTC (4 pm Pacific, 5 pm in summer)." : "The fare search didn't respond. Try again in a minute.", 503);
  }
}
