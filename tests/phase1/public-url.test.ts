// The public address (docs/domain.md): ITINERA_PUBLIC_URL for absolute links, the optional run.app redirect (off by
// default; tagged hosts and /api never redirected), robots.txt, sitemap.xml and the public pages' metadata.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicUrl, requestHost, isTaggedRunHost, isMainRunHost, baseUrl, shareBase, publicRedirect, robotsTxt, sitemapXml, pageMetadata } from '../../lib/public-url.ts';
import { isPublicPath, sessionCookie } from '../../lib/auth.ts';
// @ts-ignore: plain JS module
import { shareUrl } from '../../src/ui/share.js';

const MAIN = 'itinera-1040045265193.us-west1.run.app';
const NEXT = `next---${MAIN}`;
const CLASSIC = `classic---${MAIN}`;
const STABLE = `stable---${MAIN}`;
const PUB = { ITINERA_PUBLIC_URL: 'https://itinera.io' };
const ON = { ...PUB, ITINERA_REDIRECT_TO_PUBLIC: 'true' };
const hdr = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

test('ITINERA_PUBLIC_URL: a plain https origin, trailing slash dropped; anything else is ignored', () => {
  assert.equal(publicUrl({}), '');
  assert.equal(publicUrl({ ITINERA_PUBLIC_URL: 'https://itinera.io/' }), 'https://itinera.io');
  assert.equal(publicUrl({ ITINERA_PUBLIC_URL: ' https://Itinera.io ' }), 'https://itinera.io');
  for (const bad of ['http://itinera.io', 'itinera.io', 'https://itinera.io/app', 'https://itinera.io/?x=1', 'https://a:b@itinera.io', 'not a url']) {
    assert.equal(publicUrl({ ITINERA_PUBLIC_URL: bad }), '', bad);
  }
});

test('Hosts: tagged run.app hosts vs the main one; X-Forwarded-Host wins over Host', () => {
  for (const h of [NEXT, CLASSIC, STABLE]) { assert.ok(isTaggedRunHost(h), h); assert.ok(!isMainRunHost(h), h); }
  assert.ok(isMainRunHost(MAIN) && !isTaggedRunHost(MAIN));
  assert.ok(!isMainRunHost('itinera.io') && !isTaggedRunHost('itinera.io'));
  assert.equal(requestHost(hdr({ host: MAIN })), MAIN);
  assert.equal(requestHost(hdr({ host: MAIN, 'x-forwarded-host': 'Itinera.io, other' })), 'itinera.io');
});

test('Unset: absolute links use the request\'s own host (today\'s behaviour), on main and tagged hosts', () => {
  assert.equal(baseUrl(MAIN, {}), `https://${MAIN}`);
  assert.equal(baseUrl(NEXT, {}), `https://${NEXT}`);
  assert.equal(baseUrl('localhost:3000', {}), 'http://localhost:3000');
  assert.equal(shareBase(MAIN, {}), '');
});

test('Set: links point to the public URL from the main host and itself; tagged previews and local keep their own', () => {
  assert.equal(baseUrl(MAIN, PUB), 'https://itinera.io');
  assert.equal(baseUrl('itinera.io', PUB), 'https://itinera.io');
  assert.equal(baseUrl(NEXT, PUB), `https://${NEXT}`);
  assert.equal(baseUrl(CLASSIC, PUB), `https://${CLASSIC}`);
  assert.equal(baseUrl('localhost:3000', PUB), 'http://localhost:3000');
  assert.equal(shareBase(MAIN, PUB), 'https://itinera.io');
  assert.equal(shareBase(NEXT, PUB), '');
});

test('Share links: the public base replaces the host and keeps path and query; no base = as before', () => {
  assert.equal(shareUrl(`https://${MAIN}/?layout=ai#/plans`, '#/trip/r1'), `https://${MAIN}/?layout=ai#/trip/r1`);
  assert.equal(shareUrl(`https://${MAIN}/?layout=ai#/plans`, '#/trip/r1', 'https://itinera.io'), 'https://itinera.io/?layout=ai#/trip/r1');
  assert.equal(shareUrl(`https://${MAIN}/sample#/ideas`, '#/trip/s1', 'https://itinera.io/'), 'https://itinera.io/sample#/trip/s1');
});

test('Redirect is OFF by default: no flag, or no public URL, means no redirect anywhere', () => {
  assert.equal(publicRedirect(MAIN, 'GET', '/', '', {}), null);
  assert.equal(publicRedirect(MAIN, 'GET', '/', '', PUB), null);
  assert.equal(publicRedirect(MAIN, 'GET', '/', '', { ITINERA_REDIRECT_TO_PUBLIC: 'true' }), null);
  assert.equal(publicRedirect(MAIN, 'GET', '/', '', { ...PUB, ITINERA_REDIRECT_TO_PUBLIC: 'yes' }), null);
});

test('Redirect ON: page loads on the plain run.app host go to the same path on the public URL', () => {
  assert.equal(publicRedirect(MAIN, 'GET', '/', '', ON), 'https://itinera.io/');
  assert.equal(publicRedirect(MAIN, 'GET', '/sample', '?x=1', ON), 'https://itinera.io/sample?x=1');
  assert.equal(publicRedirect(MAIN, 'HEAD', '/privacy', '', ON), 'https://itinera.io/privacy');
});

test('Redirect ON: tagged hosts, the public host, /api and non-GET requests are untouched', () => {
  for (const h of [NEXT, CLASSIC, STABLE, 'itinera.io', 'other.example', 'localhost:3000']) assert.equal(publicRedirect(h, 'GET', '/', '', ON), null, h);
  assert.equal(publicRedirect('www.itinera.io', 'GET', '/terms', '', ON), 'https://itinera.io/terms');
  assert.equal(publicRedirect('www.itinera.io', 'GET', '/terms', '', PUB), null);
  assert.equal(publicRedirect(MAIN, 'GET', '/api/trips', '', ON), null);
  assert.equal(publicRedirect(MAIN, 'GET', '/api/health', '', ON), null);
  assert.equal(publicRedirect(MAIN, 'POST', '/api/logout', '', ON), null);
  assert.equal(publicRedirect(MAIN, 'POST', '/', '', ON), null);
});

test('robots.txt: the public pages allowed, /api and /stats and the rest disallowed, sitemap on the public URL; previews closed', () => {
  const r = robotsTxt(MAIN, PUB);
  for (const line of ['Allow: /$', 'Allow: /sample$', 'Allow: /privacy$', 'Allow: /terms$', 'Disallow: /api/', 'Disallow: /stats', 'Disallow: /', 'Sitemap: https://itinera.io/sitemap.xml']) {
    assert.ok(r.split('\n').includes(line), line);
  }
  assert.equal(robotsTxt(NEXT, PUB), 'User-agent: *\nDisallow: /\n');
  assert.match(robotsTxt(MAIN, {}), new RegExp(`Sitemap: https://${MAIN.replace(/\./g, '\\.')}/sitemap\\.xml`));
});

test('sitemap.xml: the four public pages on the public URL (or this host when unset)', () => {
  const s = sitemapXml(MAIN, PUB);
  for (const p of ['/', '/sample', '/privacy', '/terms']) assert.ok(s.includes(`<loc>https://itinera.io${p}</loc>`), p);
  assert.ok(!s.includes('run.app'));
  assert.ok(sitemapXml(MAIN, {}).includes(`<loc>https://${MAIN}/sample</loc>`));
});

test('Metadata for / and /sample: description, canonical and Open Graph / Twitter on the public URL; previews noindex', () => {
  const m: any = pageMetadata('/', MAIN, PUB);
  assert.ok(m.description.length > 40);
  assert.equal(m.alternates.canonical, 'https://itinera.io/');
  assert.equal(m.openGraph.url, 'https://itinera.io/');
  assert.equal(m.openGraph.images[0].url, 'https://itinera.io/apple-icon.png');
  assert.equal(m.twitter.card, 'summary');
  assert.equal(m.robots, undefined);
  const s: any = pageMetadata('/sample', MAIN, PUB);
  assert.equal(s.alternates.canonical, 'https://itinera.io/sample');
  assert.match(s.title, /Sample/);
  const n: any = pageMetadata('/sample', NEXT, PUB);
  assert.equal(n.openGraph.url, `https://${NEXT}/sample`);
  assert.deepEqual(n.robots, { index: false, follow: false });
});

test('Custom domain: robots.txt and sitemap.xml are open; the session cookie is host-only, Secure, SameSite=Lax', () => {
  assert.ok(isPublicPath('/robots.txt') && isPublicPath('/sitemap.xml'));
  const c = sessionCookie('abc');
  assert.match(c, /; Secure/);
  assert.match(c, /SameSite=Lax/);
  assert.doesNotMatch(c, /Domain=/i);
  assert.doesNotMatch(sessionCookie(''), /Domain=/i);
});
