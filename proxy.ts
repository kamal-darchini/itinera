// Every page and API needs a signed-in session (decision #90); the rule itself is
// lib/auth.ts decide(). Pages go to /login?next=…, APIs get 401 JSON, and without
// logins or a session key everything but /api/health is refused (503).
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { decide } from './lib/auth.ts';
import { publicRedirect, requestHost } from './lib/public-url.ts';

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // docs/domain.md: off unless ITINERA_REDIRECT_TO_PUBLIC=true; page loads on the plain run.app host only, never /api.
  const to = publicRedirect(requestHost(req.headers), req.method, pathname, search);
  if (to) return NextResponse.redirect(to, 301);
  const d = decide(pathname, search, req.headers.get('cookie'));
  if (d.action === 'next') return NextResponse.next();
  if (d.action === 'redirect') return NextResponse.redirect(new URL(d.location, req.url), 307);
  const message = d.status === 401 ? 'Sign in first.' : "Sign-in isn't set up yet.";
  const headers: Record<string, string> = { 'cache-control': 'no-store', ...(d.status === 401 ? { 'x-itinera-auth': 'sign-in' } : {}) };
  if (d.api) return NextResponse.json({ error: d.status === 401 ? 'sign_in_required' : 'sign_in_not_set_up', message }, { status: d.status, headers });
  return new NextResponse(message, { status: d.status, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
}

export const config = {
  // Static build files and the icons skip the proxy; everything else is checked.
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg).*)'],
};
