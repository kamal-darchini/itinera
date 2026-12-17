// GET /sitemap.xml (docs/domain.md): the public pages on the public address (ITINERA_PUBLIC_URL) or this host.
import { sitemapXml, requestHost } from '../../lib/public-url.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return new Response(sitemapXml(requestHost(req.headers)), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
