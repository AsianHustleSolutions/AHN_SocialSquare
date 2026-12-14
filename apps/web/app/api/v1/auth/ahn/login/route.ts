import { NextResponse } from 'next/server';
import { ahnSsoConfigured, startAhnSignIn } from '@orbit/auth';
import { NotFoundError } from '@orbit/core';
import { safeNext, type Entrance } from '@/features/navigation/home';
import { withPublic } from '@/server/with-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENTRANCES = new Set<Entrance>(['agency', 'portal', 'ops']);

/**
 * Start of AHN sign-in (D-131). All three entrances use it; `entrance` and
 * `next` ride along in a sealed cookie and decide nothing until `/continue`
 * checks them against memberships, as before.
 */
export const GET = withPublic({ name: 'GET /api/v1/auth/ahn/login' }, async (request) => {
  if (!ahnSsoConfigured()) throw new NotFoundError('AHN sign-in is not configured');
  const params = request.nextUrl.searchParams;
  const entrance = params.get('entrance');
  const context: Record<string, string> = {
    entrance: entrance && ENTRANCES.has(entrance as Entrance) ? entrance : 'agency',
  };
  const next = safeNext(params.get('next'));
  if (next) context.next = next;

  const { url, setCookie } = await startAhnSignIn(context);
  const response = NextResponse.redirect(url, 303);
  response.headers.append('set-cookie', setCookie);
  response.headers.set('cache-control', 'no-store');
  return response;
});
