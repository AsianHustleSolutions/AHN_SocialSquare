import { NextResponse } from 'next/server';
import {
  ahnSsoConfigured,
  clearAhnPendingCookie,
  finishAhnSignIn,
  resolveUser,
  sessionCookie,
} from '@orbit/auth';
import { serverEnv } from '@orbit/config';
import { NotFoundError } from '@orbit/core';
import { continuePath, type Entrance } from '@/features/navigation/home';
import { withPublic } from '@/server/with-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENTRANCES = new Set<Entrance>(['agency', 'portal', 'ops']);
const SIGN_IN: Record<Entrance, string> = {
  agency: '/sign-in',
  portal: '/sign-in/client',
  ops: '/sign-in/ops',
};

/**
 * Return leg of AHN sign-in (D-131). The code is exchanged here on the server;
 * the browser only ever holds the session cookie.
 *
 * `resolveUser` runs now, as the Firebase exchange did, so the first page
 * already has a User row — and so somebody who used Social Square before SSO
 * is linked to their AHN account by email on this very request.
 */
export const GET = withPublic({ name: 'GET /api/v1/auth/ahn/callback' }, async (request) => {
  if (!ahnSsoConfigured()) throw new NotFoundError('AHN sign-in is not configured');
  const appUrl = serverEnv().APP_URL;
  const result = await finishAhnSignIn(request.headers.get('cookie'), request.nextUrl.searchParams);
  const entrance = ENTRANCES.has(result.context.entrance as Entrance)
    ? (result.context.entrance as Entrance)
    : 'agency';

  if (!result.ok) {
    const response = NextResponse.redirect(
      new URL(`${SIGN_IN[entrance]}?error=${result.reason}`, appUrl),
      303,
    );
    response.headers.append('set-cookie', clearAhnPendingCookie());
    return response;
  }

  await resolveUser(result.identity);
  const response = NextResponse.redirect(
    new URL(continuePath(entrance, result.context.next), appUrl),
    303,
  );
  response.cookies.set(sessionCookie(result.cookieValue));
  response.headers.append('set-cookie', clearAhnPendingCookie());
  response.headers.set('cache-control', 'no-store');
  response.headers.set('referrer-policy', 'no-referrer');
  return response;
});
