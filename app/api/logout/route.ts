// POST /api/logout: clears the session cookie and goes back to /login (the footer's "Sign out").
import { sessionCookie } from '../../../lib/auth.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  return new Response(null, { status: 303, headers: { location: '/login', 'set-cookie': sessionCookie(''), 'cache-control': 'no-store' } });
}
