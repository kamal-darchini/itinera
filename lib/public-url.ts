// The public address (docs/domain.md). ITINERA_PUBLIC_URL (e.g. https://itinera.io) is where absolute links point:
// share links, the calendar file's link, canonical and Open Graph tags, the sitemap. Empty: the request's own host, as
// before. Tagged preview hosts (next---…, classic---…, stable---…) always keep their own address, so a preview stays a
// preview. ITINERA_REDIRECT_TO_PUBLIC=true (off by default) sends page loads on the plain run.app address to the public
// one with a 301 (and www.<public host> to the bare one); API calls, tagged hosts and the public host itself are never
// redirected.

type Env = Record<string, string | undefined>;

/** ITINERA_PUBLIC_URL as an origin ("https://itinera.io"), or '' when unset or not a plain https origin. */
export function publicUrl(env: Env = process.env): string {
  const raw = String(env.ITINERA_PUBLIC_URL || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return '';
    return u.origin;
  } catch {
    return '';
  }
}

/** The host the visitor asked for: the first X-Forwarded-Host if a front end set one, else Host; lower case. */
export function requestHost(headers: { get(name: string): string | null }): string {
  const fwd = (headers.get('x-forwarded-host') || '').split(',')[0].trim();
  return (fwd || headers.get('host') || '').trim().toLowerCase();
}

const hostOnly = (host: string) => host.replace(/:\d+$/, '');

/** A Cloud Run revision tag's address (next---itinera-….run.app). */
export function isTaggedRunHost(host: string): boolean {
  return /^[a-z0-9-]+---[a-z0-9-]+.*\.run\.app$/.test(hostOnly(host));
}

/** The service's own run.app address with no tag (the "main URL"). */
export function isMainRunHost(host: string): boolean {
  const h = hostOnly(host);
  return h.endsWith('.run.app') && !h.includes('---');
}

const isLocal = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostOnly(host)) || hostOnly(host).endsWith('.localhost');

/**
 * The origin for absolute links on a request to `host`: the public URL when set (except on a tagged preview or a
 * local dev host, which keep their own), else the request's own origin ('' when there is no host at all).
 */
export function baseUrl(host: string, env: Env = process.env): string {
  const pub = publicUrl(env);
  if (pub && host && !isTaggedRunHost(host) && !isLocal(host)) return pub;
  if (pub && !host) return pub;
  if (!host) return '';
  return `${isLocal(host) ? 'http' : 'https'}://${host}`;
}

/** The public URL for the client's share links, or '' to keep the page's own address (tagged previews, local, unset). */
export function shareBase(host: string, env: Env = process.env): string {
  const pub = publicUrl(env);
  return pub && host && !isTaggedRunHost(host) && !isLocal(host) ? pub : '';
}

/**
 * Where a request should be sent instead, or null. Only with ITINERA_REDIRECT_TO_PUBLIC=true and a public URL; only
 * GET/HEAD page loads on the plain run.app host; never /api/ (a session's calls keep working mid-way).
 */
export function publicRedirect(host: string, method: string, pathname: string, search: string, env: Env = process.env): string | null {
  if (env.ITINERA_REDIRECT_TO_PUBLIC !== 'true') return null;
  const pub = publicUrl(env);
  if (!pub) return null;
  const pubHost = new URL(pub).hostname;
  // The plain run.app address, or www. in front of the public one (itinera.io ← www.itinera.io).
  if (!isMainRunHost(host) && hostOnly(host) !== `www.${pubHost}`) return null;
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (pathname === '/api' || pathname.startsWith('/api/')) return null;
  if (hostOnly(host) === pubHost) return null;
  return pub + pathname + (search || '');
}

/** The public pages search engines may see (robots.txt allows them; sitemap.xml lists them). */
export const PUBLIC_PAGES = ['/', '/sample', '/privacy', '/terms'];

/** robots.txt: the public pages only. A tagged preview is closed to crawlers. */
export function robotsTxt(host: string, env: Env = process.env): string {
  if (isTaggedRunHost(host)) return 'User-agent: *\nDisallow: /\n';
  const base = baseUrl(host, env);
  return [
    'User-agent: *',
    'Allow: /$',
    ...PUBLIC_PAGES.filter((p) => p !== '/').map((p) => `Allow: ${p}$`),
    'Allow: /_next/static/',
    'Allow: /icon.svg',
    'Allow: /apple-icon.png',
    'Allow: /favicon.ico',
    'Disallow: /api/',
    'Disallow: /stats',
    'Disallow: /',
    ...(base ? ['', `Sitemap: ${base}/sitemap.xml`] : []),
    '',
  ].join('\n');
}

/** sitemap.xml with the public pages on the public (or this request's) address. */
export function sitemapXml(host: string, env: Env = process.env): string {
  const base = baseUrl(host, env);
  const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${base}${p}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export const SITE_TEXT = {
  name: 'Itinera',
  title: 'Itinera · Describe the trip. Itinera plans it.',
  description: 'An AI travel planner. Tell it your trip in your own words; it checks real flights and hotels and shows you the best few, side by side.',
  sampleTitle: 'Sample trip · Itinera',
  sampleDescription: 'A sample Itinera plan, with flights and hotels as checked: see what Itinera makes of a trip before you sign in.',
} as const;

/**
 * Title, description, canonical, Open Graph and Twitter card for a public page ('/' or '/sample'), as Next metadata.
 * The card image is the app icon (a 'summary' card); a tagged preview is noindex.
 */
export function pageMetadata(page: '/' | '/sample', host: string, env: Env = process.env) {
  const base = baseUrl(host, env);
  const home = page === '/';
  const title = home ? SITE_TEXT.title : SITE_TEXT.sampleTitle;
  const description = home ? SITE_TEXT.description : SITE_TEXT.sampleDescription;
  const url = base ? base + page : page;
  const image = base ? `${base}/apple-icon.png` : '/apple-icon.png';
  return {
    title,
    description,
    ...(base ? { metadataBase: new URL(base) } : {}),
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName: SITE_TEXT.name, title, description, url, images: [{ url: image, width: 180, height: 180, alt: 'Itinera' }] },
    twitter: { card: 'summary', title, description, images: [image] },
    ...(isTaggedRunHost(host) ? { robots: { index: false, follow: false } } : {}),
  };
}
