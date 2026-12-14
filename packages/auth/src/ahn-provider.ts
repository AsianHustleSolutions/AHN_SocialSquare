import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import {
  AhnPlatformError,
  createAhnAuth,
  type AhnAuthClient,
  type AhnClaims,
  type TokenSet,
} from '@ahn/platform-sdk';
import { serverEnv } from '@orbit/config';
import { clock } from '@orbit/core';
import { platformDb } from '@orbit/db';
import { logger } from '@orbit/observability';
import { type IdentityProvider, type VerifiedIdentity, unauthenticated } from './identity.js';

/**
 * AHN SSO as the identity provider (D-131, AHN Ecosystem scope §10.1).
 *
 * Social Square keeps no credentials once this is on. People sign in at the AHN
 * Portal (OAuth 2.1 Authorization Code + PKCE); the code is exchanged on our
 * server (`/api/v1/auth/ahn/callback`), and the session is a row in
 * `AhnSession` — the cookie carries only a random token, whose hash finds it.
 *
 * Verification keeps the promise D-004 made for Firebase — *sign-out takes
 * effect at once, not at the next refresh* — by asking AHN whether the session
 * still exists, at most every `AHN_SESSION_CHECK_SECONDS`. A Portal sign-out, a
 * revoked app or a suspended account ends the Social Square session then.
 *
 * Everything AHN-specific lives in this file, behind `IdentityProvider`; the
 * rest of the product sees a `VerifiedIdentity` exactly as before. The AHN user
 * id is the identity's `uid`, so it lands in `User.firebaseUid` — a column whose
 * name now means "identity provider uid" — and `resolveUser` links people who
 * used Social Square before SSO by their (verified) email.
 */

export function ahnSsoConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.AHN_ISSUER && env.AHN_CLIENT_ID && env.AHN_CLIENT_SECRET);
}

export function ahnRedirectUri(): string {
  return `${serverEnv().APP_URL.replace(/\/+$/, '')}/api/v1/auth/ahn/callback`;
}

export function ahnPortalUrl(): string | null {
  return serverEnv().AHN_PORTAL_URL?.replace(/\/+$/, '') ?? null;
}

let client: AhnAuthClient | null = null;

export function ahnAuthClient(): AhnAuthClient {
  const env = serverEnv();
  if (!env.AHN_ISSUER || !env.AHN_CLIENT_ID || !env.AHN_CLIENT_SECRET) {
    throw new Error(
      'AHN SSO is not configured: set AHN_ISSUER, AHN_CLIENT_ID and AHN_CLIENT_SECRET.',
    );
  }
  client ??= createAhnAuth({
    issuer: env.AHN_ISSUER,
    clientId: env.AHN_CLIENT_ID,
    clientSecret: env.AHN_CLIENT_SECRET,
    redirectUri: ahnRedirectUri(),
  });
  return client;
}

// ── Token encryption ─────────────────────────────────────────────────────────
// AES-256-GCM under a key derived (HKDF) from CREDENTIAL_ENCRYPTION_KEY for this
// one purpose, so a session row's tokens cannot be read with a key that opens
// anything else — nor be moved to another row (the row id is the AAD).

function tokenKey(): Buffer {
  const master = Buffer.from(serverEnv().CREDENTIAL_ENCRYPTION_KEY, 'base64');
  return Buffer.from(
    hkdfSync('sha256', master, Buffer.alloc(0), 'orbit:ahn-session-tokens:v1', 32),
  );
}

function encrypt(plain: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

function decrypt(sealed: string, aad: string): string {
  const [iv, tag, data] = sealed.split('.').map((p) => Buffer.from(p, 'base64'));
  if (!iv || !tag || !data) throw new Error('malformed token cipher');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// ── Profile ──────────────────────────────────────────────────────────────────

/** Name and avatar from the AHN profile, where people edit them (scope §7). */
async function fetchProfile(
  accessToken: string,
  userId: string,
): Promise<{ name: string | null; avatarUrl: string | null }> {
  const env = serverEnv();
  if (!env.AHN_SUPABASE_URL || !env.AHN_SUPABASE_PUBLISHABLE_KEY)
    return { name: null, avatarUrl: null };
  const base = env.AHN_SUPABASE_URL.replace(/\/+$/, '');
  try {
    const response = await fetch(
      `${base}/rest/v1/profiles?select=display_name,avatar_path&user_id=eq.${encodeURIComponent(userId)}`,
      {
        headers: {
          apikey: env.AHN_SUPABASE_PUBLISHABLE_KEY,
          authorization: `Bearer ${accessToken}`,
          'accept-profile': 'platform',
          accept: 'application/json',
        },
      },
    );
    if (!response.ok) return { name: null, avatarUrl: null };
    const rows = (await response.json()) as Array<{
      display_name: string | null;
      avatar_path: string | null;
    }>;
    const row = rows[0];
    return {
      name: row?.display_name ?? null,
      avatarUrl: row?.avatar_path
        ? `${base}/storage/v1/object/public/platform-avatars/${row.avatar_path}`
        : null,
    };
  } catch {
    return { name: null, avatarUrl: null };
  }
}

function identityOf(row: {
  platformUserId: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: Date;
}): VerifiedIdentity {
  return {
    uid: row.platformUserId,
    email: row.email,
    // AHN lets nobody sign in before their email is verified.
    emailVerified: true,
    name: row.name ?? undefined,
    picture: row.avatarUrl ?? undefined,
    authTime: Math.floor(row.createdAt.getTime() / 1000),
    signInProvider: 'ahn',
  };
}

// ── Sessions ─────────────────────────────────────────────────────────────────

/**
 * Turn a completed AHN sign-in into a session. Returns the cookie value (shown
 * to the browser once, stored only as a hash) and the identity for
 * `resolveUser`.
 */
export async function createAhnSession(
  tokens: TokenSet,
  claims: AhnClaims,
  maxAgeMs: number,
): Promise<{ cookieValue: string; identity: VerifiedIdentity }> {
  const email = claims.email?.toLowerCase();
  if (!email) unauthenticated('AHN token carries no email');
  const profile = await fetchProfile(tokens.accessToken, claims.userId);
  const cookieValue = randomBytes(32).toString('base64url');
  const now = clock.now();
  const row = await platformDb.$transaction(async (tx) => {
    const created = await tx.ahnSession.create({
      data: {
        tokenHash: hashToken(cookieValue),
        platformUserId: claims.userId,
        email,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        platformSessionId: claims.sessionId,
        accessTokenCipher: 'pending',
        accessExpiresAt: new Date(tokens.expiresAt * 1000),
        checkedAt: now,
        expiresAt: new Date(now.getTime() + maxAgeMs),
      },
    });
    return tx.ahnSession.update({
      where: { id: created.id },
      data: {
        accessTokenCipher: encrypt(tokens.accessToken, created.id),
        refreshTokenCipher: tokens.refreshToken ? encrypt(tokens.refreshToken, created.id) : null,
      },
    });
  });
  logger.info('AHN session created', { platformUserId: claims.userId, app: claims.app });
  return { cookieValue, identity: identityOf(row) };
}

/**
 * The AHN access token behind a Social Square session, for a call made to AHN
 * as that person — listing the AHN organizations they may link an agency to
 * (D-132). Null when there is no such session, it has ended, or the token has
 * (nearly) run out: the session check refreshes it on the next request, or the
 * person signs in again.
 */
export async function ahnAccessTokenFor(cookie: string | undefined): Promise<string | null> {
  if (!cookie) return null;
  const row = await platformDb.ahnSession.findUnique({
    where: { tokenHash: hashToken(cookie) },
    select: {
      id: true,
      accessTokenCipher: true,
      accessExpiresAt: true,
      revokedAt: true,
      expiresAt: true,
    },
  });
  const now = clock.now().getTime();
  if (!row || row.revokedAt || row.expiresAt.getTime() <= now) return null;
  if (row.accessExpiresAt.getTime() - now < 30_000) return null;
  return decrypt(row.accessTokenCipher, row.id);
}

/** Remembered answers per session, so most requests cost one indexed read. */
const verdicts = new Map<string, { ok: boolean; until: number }>();

async function endSession(id: string, reason: string): Promise<void> {
  await platformDb.ahnSession.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: clock.now() },
  });
  logger.info('AHN session ended', { sessionId: id, reason });
}

async function verifyCookie(cookie: string): Promise<VerifiedIdentity> {
  const row = await platformDb.ahnSession.findUnique({ where: { tokenHash: hashToken(cookie) } });
  if (!row) unauthenticated('no such AHN session');
  const now = clock.now();
  if (row.revokedAt) unauthenticated('AHN session ended');
  if (row.expiresAt <= now) unauthenticated('AHN session expired');

  const cached = verdicts.get(row.id);
  if (cached && cached.until > now.getTime()) {
    if (!cached.ok) unauthenticated('AHN session ended');
    return identityOf(row);
  }

  const checkMs = serverEnv().AHN_SESSION_CHECK_SECONDS * 1000;
  const remember = (ok: boolean) =>
    verdicts.set(row.id, { ok, until: now.getTime() + (ok ? checkMs : 5 * 60_000) });
  if (checkMs > 0 && now.getTime() - row.checkedAt.getTime() < checkMs) {
    remember(true);
    return identityOf(row);
  }

  try {
    if (row.accessExpiresAt.getTime() - now.getTime() < 60_000) {
      if (!row.refreshTokenCipher)
        throw new AhnPlatformError('token_refresh_failed', 'no refresh token');
      // Refresh tokens rotate: the new pair replaces the old in one write.
      const tokens = await ahnAuthClient().refresh(decrypt(row.refreshTokenCipher, row.id));
      await ahnAuthClient().verifyAccessToken(tokens.accessToken);
      await platformDb.ahnSession.update({
        where: { id: row.id },
        data: {
          accessTokenCipher: encrypt(tokens.accessToken, row.id),
          refreshTokenCipher: tokens.refreshToken
            ? encrypt(tokens.refreshToken, row.id)
            : row.refreshTokenCipher,
          accessExpiresAt: new Date(tokens.expiresAt * 1000),
          checkedAt: now,
        },
      });
    } else {
      // Still a valid token by itself; ask whether the AHN session is.
      await ahnAuthClient().userinfo(decrypt(row.accessTokenCipher, row.id));
      await platformDb.ahnSession.update({ where: { id: row.id }, data: { checkedAt: now } });
    }
    remember(true);
    return identityOf(row);
  } catch (error) {
    const definitive =
      error instanceof AhnPlatformError &&
      ((error.status !== undefined && error.status >= 400 && error.status < 500) ||
        (error.status === undefined && error.code === 'invalid_token'));
    if (definitive) {
      remember(false);
      await endSession(row.id, error.code);
      unauthenticated('AHN session ended', error);
    }
    // AHN unreachable or failing: do not sign everybody out for an outage, but
    // never trust the session past its own access token.
    logger.error('AHN session check failed', {
      sessionId: row.id,
      error: error instanceof Error ? error.message : String(error),
    });
    if (row.accessExpiresAt <= now)
      unauthenticated('AHN unreachable and the access token has expired', error);
    verdicts.set(row.id, { ok: true, until: now.getTime() + 15_000 });
    return identityOf(row);
  }
}

export const ahnIdentityProvider: IdentityProvider = {
  kind: 'ahn',

  /** An AHN access token issued to Social Square (audience = our client id). */
  async verifyIdToken(token: string): Promise<VerifiedIdentity> {
    let claims: AhnClaims;
    try {
      claims = await ahnAuthClient().verifyAccessToken(token);
    } catch (error) {
      unauthenticated('AHN token rejected', error);
    }
    if (!claims.email) unauthenticated('AHN token carries no email');
    return {
      uid: claims.userId,
      email: claims.email.toLowerCase(),
      emailVerified: true,
      authTime: Math.floor(clock.now().getTime() / 1000),
      signInProvider: 'ahn',
    };
  },

  async createSessionCookie(): Promise<string> {
    // AHN sessions are made by the OAuth callback (createAhnSession), which has
    // the refresh token too; a bare access token is not enough to keep one.
    throw new Error('AHN sessions are created by /api/v1/auth/ahn/callback');
  },

  verifySessionCookie: verifyCookie,

  /** Sign-out here ends this person's Social Square sessions; the Portal ends all AHN ones. */
  async revokeSessions(uid: string): Promise<void> {
    const rows = await platformDb.ahnSession.findMany({
      where: { platformUserId: uid, revokedAt: null },
      select: { id: true },
    });
    for (const row of rows)
      verdicts.set(row.id, { ok: false, until: clock.now().getTime() + 5 * 60_000 });
    await platformDb.ahnSession.updateMany({
      where: { platformUserId: uid, revokedAt: null },
      data: { revokedAt: clock.now() },
    });
  },
};
