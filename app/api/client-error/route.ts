// POST /api/client-error (PLAN-1): a part of the page that threw, as one line in the server log. Behind the sign-in
// like every API (proxy.ts). No store write, no paid call; where + the error's own words only (lib/client-error.ts).
import { cleanClientError, clientErrorLimiter, clientErrorLine } from '../../../lib/client-error.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allow = clientErrorLimiter();

export async function POST(req: Request) {
  const text = await req.text().catch(() => '');
  if (text.length > 4096) return Response.json({ reason: 'too_big' }, { status: 413 });
  let body: any = null;
  try { body = JSON.parse(text); } catch { body = null; }
  const report = cleanClientError(body);
  if (!report) return Response.json({ reason: 'bad_request' }, { status: 400 });
  if (allow()) console.warn(clientErrorLine(report));
  return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } });
}
