// GET /robots.txt (docs/domain.md): the public pages only; a tagged preview is closed to crawlers. Rules: lib/public-url.ts.
import { robotsTxt, requestHost } from '../../lib/public-url.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return new Response(robotsTxt(requestHost(req.headers)), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
