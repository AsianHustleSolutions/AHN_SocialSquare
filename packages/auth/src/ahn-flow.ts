import { AhnPlatformError, readCookie, seal, serializeCookie, unseal } from '@ahn/platform-sdk';
import { serverEnv } from '@orbit/config';
import { logger } from '@orbit/observability';
import { ahnAuthClient, createAhnSession } from './ahn-provider.js';
import type { VerifiedIdentity } from './identity.js';
import { SESSION_MAX_AGE_MS } from './session.js';

/**
 * The two legs of AHN sign-in (D-131), kept here so the AHN SDK stays inside
 * @orbit/auth and the routes stay thin.
 *
 *   start   → the AHN authorize URL, plus a sealed cookie holding state, PKCE
 *             verifier, nonce and where to go afterwards (10 minutes, scoped to
 *             the callback path)
 *   finish  → checks state, exchanges the code on the server, verifies the
 *             token, and creates the session
 */

export const AHN_PENDING_COOKIE = '__orbit_ahn_pending';
const PENDING_PATH = '/api/v1/auth/ahn';
const PENDING_SECONDS = 600;

interface Pending {
  state: string;
  codeVerifier: string;
  nonce: string;
  /** Opaque to this package: the web app validates and interprets it. */
  context: Record<string, string>;
}

const sealKey = () => `${serverEnv().STATE_SIGNING_SECRET}:ahn-pending:v1`;
const secure = () =>
  !serverEnv().APP_URL.startsWith('http://localhost') &&
  !serverEnv().APP_URL.startsWith('http://127.0.0.1');

export async function startAhnSignIn(
  context: Record<string, string>,
): Promise<{ url: string; setCookie: string }> {
  const request = ahnAuthClient().createAuthorizationRequest();
  const pending: Pending = {
    state: request.state,
    codeVerifier: request.codeVerifier,
    nonce: request.nonce,
    context,
  };
  const setCookie = serializeCookie(
    AHN_PENDING_COOKIE,
    await seal(pending, sealKey(), PENDING_SECONDS),
    {
      maxAgeSeconds: PENDING_SECONDS,
      secure: secure(),
      path: PENDING_PATH,
    },
  );
  return { url: request.url, setCookie };
}

export function clearAhnPendingCookie(): string {
  return serializeCookie(AHN_PENDING_COOKIE, '', {
    maxAgeSeconds: 0,
    secure: secure(),
    path: PENDING_PATH,
  });
}

export type AhnSignInResult =
  | { ok: true; cookieValue: string; identity: VerifiedIdentity; context: Record<string, string> }
  | { ok: false; reason: 'expired' | 'denied' | 'failed'; context: Record<string, string> };

export async function finishAhnSignIn(
  cookieHeader: string | null,
  query: URLSearchParams,
): Promise<AhnSignInResult> {
  const pending = await unseal<Pending>(readCookie(cookieHeader, AHN_PENDING_COOKIE), sealKey());
  if (!pending) return { ok: false, reason: 'expired', context: {} };
  try {
    const tokens = await ahnAuthClient().handleCallback(query, pending);
    const claims = await ahnAuthClient().verifyAccessToken(tokens.accessToken);
    const { cookieValue, identity } = await createAhnSession(tokens, claims, SESSION_MAX_AGE_MS);
    return { ok: true, cookieValue, identity, context: pending.context };
  } catch (error) {
    const code = error instanceof AhnPlatformError ? error.code : 'unexpected';
    logger.warn('AHN sign-in failed', {
      code,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      reason: code === 'authorization_denied' ? 'denied' : 'failed',
      context: pending.context,
    };
  }
}
