import {
  ConflictError,
  NotFoundError,
  PlanLimitExceededError,
  accountStatusForErrorCode,
  clock,
  isAppError,
  isClientStandingFailure,
  isProbeDue,
  type Platform,
  type TenantContext,
} from '@orbit/core';
import { withTenant, type TenantDb } from '@orbit/db';
import { logError, logger } from '@orbit/observability';
import { enqueue } from '@orbit/queue';
import {
  CredentialCipher,
  asDueForRenewal,
  attemptRefresh,
  capabilitiesFor,
  getProvider,
  refreshIsDue,
  settleRenewal,
  tryGetProvider,
  type AccountHealth,
  type DecryptedCredential,
  type DiscoveredAccount,
  type IssuedCredential,
  type RefreshAttempt,
} from '@orbit/providers';
import { audit, type AuditInput } from '@/server/audit';
import { ensureProvidersRegistered } from '@/server/providers';
import { readDegradedRecord, type DegradedRecord } from './diagnosis';
import { applyHealthVerdict } from './health';
import { issueOAuthState, pkceVerifierFor } from './oauth-state';

/**
 * Social account connection (T1.6).
 *
 * Platform-agnostic by construction: everything here goes through
 * `getProvider(platform)`, and there is no Meta-specific branch. Adding
 * Instagram means registering an adapter, not editing this file.
 */

const cipher = new CredentialCipher();

/** Fields safe to return to any caller. Never includes credential material. */
const ACCOUNT_SELECT = {
  id: true,
  platform: true,
  externalId: true,
  handle: true,
  displayName: true,
  avatarUrl: true,
  accountType: true,
  status: true,
  healthCheckedAt: true,
  healthError: true,
  scopes: true,
  brandId: true,
  workspaceId: true,
  connectedAt: true,
} as const;

async function seatLimit(db: TenantDb): Promise<number | undefined> {
  const subscription = await db.subscription.findFirst({ select: { limits: true } });
  const limits = subscription?.limits as { socialAccounts?: number } | undefined;
  return limits?.socialAccounts;
}

/** Persist a credential, sealed. Called for both connect and reconnect. */
async function storeCredential(
  db: TenantDb,
  organizationId: string,
  socialAccountId: string,
  issued: IssuedCredential,
): Promise<void> {
  const aad = { organizationId, socialAccountId };
  const access = cipher.seal(issued.accessToken, aad);
  const refresh = issued.refreshToken ? cipher.seal(issued.refreshToken, aad) : undefined;

  // Prisma's `Bytes` is `ReturnType<Uint8Array['slice']>` — a Uint8Array backed
  // by a plain ArrayBuffer. Node's Buffer is generic over ArrayBufferLike and
  // is not assignable to it, so `.slice()` produces exactly the right type.
  const bytes = (buffer: Buffer) => new Uint8Array(buffer).slice();

  // The relation scalars are set only on create: with a composite foreign key
  // they identify the row, so restating them in an update is not permitted.
  const data = {
    accessTokenCiphertext: bytes(access.ciphertext),
    accessTokenIv: bytes(access.iv),
    accessTokenAuthTag: bytes(access.authTag),
    refreshTokenCiphertext: refresh ? bytes(refresh.ciphertext) : null,
    refreshTokenIv: refresh ? bytes(refresh.iv) : null,
    refreshTokenAuthTag: refresh ? bytes(refresh.authTag) : null,
    keyVersion: access.keyVersion,
    expiresAt: issued.expiresAt ?? null,
    refreshableUntil: issued.refreshableUntil ?? null,
    lastRefreshedAt: clock.now(),
    scopes: [...issued.scopes],
  };

  const existing = await db.socialCredential.findFirst({
    where: { socialAccountId },
    select: { id: true },
  });

  if (existing) {
    await db.socialCredential.update({ where: { id: existing.id }, data });
  } else {
    await db.socialCredential.create({ data: { ...data, organizationId, socialAccountId } });
  }
}

/**
 * Load and decrypt a credential.
 *
 * The only place ciphertext becomes a token, and it happens inside the server
 * process, in memory. Nothing here is ever returned to a caller (SRS §6).
 */
export async function loadCredential(
  ctx: TenantContext,
  socialAccountId: string,
): Promise<DecryptedCredential> {
  const credential = await withTenant(ctx, async (db) => {
    const row = await db.socialCredential.findFirst({
      where: { socialAccountId },
    });
    if (!row) throw new NotFoundError('Credential');
    return openStoredCredential(row, { organizationId: ctx.organizationId, socialAccountId });
  });

  if (!refreshIsDue(credential)) return credential;
  return renewUnderLock(ctx, socialAccountId, credential);
}

/**
 * Renew a credential close to expiry, one renewal at a time — the same rule
 * the worker follows, for the same reason: X and TikTok replace the refresh
 * token on every use, so a second renewal racing the first would present a
 * spent token and end the connection. Under the row lock the second one finds
 * the first one's fresh token and the adapter answers STILL_VALID.
 *
 * What comes back is decided by `settleRenewal`: never a credential that has
 * already expired, because using one only produces a 401 that reads as a dead
 * connection (D-114).
 */
async function renewUnderLock(
  ctx: TenantContext,
  socialAccountId: string,
  stale: DecryptedCredential,
): Promise<DecryptedCredential> {
  const platform = await platformOf(ctx, socialAccountId);
  if (!platform) return stale;

  let renewal: Awaited<ReturnType<typeof renewInTransaction>>;
  try {
    renewal = await renewInTransaction(ctx, socialAccountId, platform, { force: false });
  } catch (error) {
    // The lock or the write failed, not the platform. Nothing is known about
    // the account; the stored credential is used if it still works.
    logError('credential renewal could not be recorded', error, {
      socialAccountId,
      organizationId: ctx.organizationId,
    });
    return settleRenewal(platform, stale, { kind: 'FAILED', error });
  }

  if (!renewal) return stale;
  return settleRenewal(platform, renewal.current, renewal.attempt);
}

/**
 * Renew now, whatever the stored expiry says — for a health check whose token
 * the platform has just refused. Null when there was nothing to renew with.
 * Same contract as the worker's `renewNow`.
 */
async function renewNow(
  ctx: TenantContext,
  socialAccountId: string,
): Promise<DecryptedCredential | null> {
  const platform = await platformOf(ctx, socialAccountId);
  if (!platform) return null;

  const renewal = await renewInTransaction(ctx, socialAccountId, platform, { force: true });
  if (!renewal || renewal.attempt.kind === 'UNCHANGED') return null;

  return settleRenewal(platform, { ...renewal.current, expiresAt: new Date(0) }, renewal.attempt);
}

async function platformOf(ctx: TenantContext, socialAccountId: string): Promise<Platform | null> {
  const account = await withTenant(ctx, (db) =>
    db.socialAccount.findFirst({ where: { id: socialAccountId }, select: { platform: true } }),
  );
  ensureProvidersRegistered();
  return account && tryGetProvider(account.platform) ? account.platform : null;
}

/** Lock the row, re-read it, ask the adapter, store what comes back. */
async function renewInTransaction(
  ctx: TenantContext,
  socialAccountId: string,
  platform: Platform,
  options: { force: boolean },
): Promise<{ current: DecryptedCredential; attempt: RefreshAttempt } | null> {
  const aad = { organizationId: ctx.organizationId, socialAccountId };
  const provider = tryGetProvider(platform);
  if (!provider) return null;

  return withTenant(
    ctx,
    async (db) => {
      await db.$queryRaw`SELECT 1 FROM "SocialCredential" WHERE "socialAccountId" = ${socialAccountId}::uuid FOR UPDATE`;

      const row = await db.socialCredential.findFirst({ where: { socialAccountId } });
      if (!row) throw new NotFoundError('Credential');
      const current = openStoredCredential(row, aad);

      const offered = options.force ? asDueForRenewal(current) : current;
      if (!offered) return { current, attempt: { kind: 'UNCHANGED' as const } };

      const attempt = await attemptRefresh(provider, offered);

      if (attempt.kind === 'REFRESHED') {
        await storeCredential(db, ctx.organizationId, socialAccountId, attempt.issued);
        logger.info('credential renewed before use', {
          socialAccountId,
          organizationId: ctx.organizationId,
          platform,
          forced: options.force,
        });
      } else if (attempt.kind === 'RECONNECT') {
        logger.warn('the platform refused to renew a credential', {
          socialAccountId,
          organizationId: ctx.organizationId,
          platform,
          reason: attempt.reason,
        });
      } else if (attempt.kind === 'FAILED') {
        logError('credential renewal failed', attempt.error, {
          socialAccountId,
          organizationId: ctx.organizationId,
          platform,
        });
      }

      return { current, attempt };
    },
    // The renewal is a network call inside the transaction.
    { timeoutMs: 45_000 },
  );
}

/** The only place ciphertext becomes a token, in memory. */
function openStoredCredential(
  row: {
    accessTokenCiphertext: Uint8Array;
    accessTokenIv: Uint8Array;
    accessTokenAuthTag: Uint8Array;
    refreshTokenCiphertext: Uint8Array | null;
    refreshTokenIv: Uint8Array | null;
    refreshTokenAuthTag: Uint8Array | null;
    keyVersion: number;
    expiresAt: Date | null;
    refreshableUntil: Date | null;
    scopes: string[];
  },
  aad: { organizationId: string; socialAccountId: string },
): DecryptedCredential {
  return {
    accessToken: cipher.open(
      {
        ciphertext: Buffer.from(row.accessTokenCiphertext),
        iv: Buffer.from(row.accessTokenIv),
        authTag: Buffer.from(row.accessTokenAuthTag),
        keyVersion: row.keyVersion,
      },
      aad,
    ),
    ...(row.refreshTokenCiphertext && row.refreshTokenIv && row.refreshTokenAuthTag
      ? {
          refreshToken: cipher.open(
            {
              ciphertext: Buffer.from(row.refreshTokenCiphertext),
              iv: Buffer.from(row.refreshTokenIv),
              authTag: Buffer.from(row.refreshTokenAuthTag),
              keyVersion: row.keyVersion,
            },
            aad,
          ),
        }
      : {}),
    ...(row.expiresAt ? { expiresAt: row.expiresAt } : {}),
    ...(row.refreshableUntil ? { refreshableUntil: row.refreshableUntil } : {}),
    scopes: row.scopes,
    keyVersion: row.keyVersion,
  };
}

// ── Listing ─────────────────────────────────────────────────────────────────

/**
 * The latest "marked as needing reconnection" record for each account asked
 * about — when, what found it, the reason and the worker build (D-114).
 *
 * Read from the tenant's own audit log through the scoped client. The caller
 * decides who may see it; the Accounts page shows it to those holding
 * `audit:read`.
 */
export async function listLatestDegradations(
  ctx: TenantContext,
  accountIds: readonly string[],
): Promise<Map<string, DegradedRecord>> {
  if (accountIds.length === 0) return new Map();

  const rows = await withTenant(ctx, (db) =>
    db.auditLog.findMany({
      where: {
        action: 'social_account.health_degraded',
        resourceType: 'SocialAccount',
        resourceId: { in: [...accountIds] },
      },
      select: { resourceId: true, createdAt: true, actorType: true, after: true },
      orderBy: { createdAt: 'desc' },
      take: accountIds.length * 10,
    }),
  );

  const latest = new Map<string, DegradedRecord>();
  for (const row of rows) {
    if (row.resourceId && !latest.has(row.resourceId)) {
      latest.set(row.resourceId, readDegradedRecord(row));
    }
  }
  return latest;
}

export async function listAccounts(
  ctx: TenantContext,
  filter: { workspaceId?: string; brandId?: string } = {},
) {
  return withTenant(ctx, (db) =>
    db.socialAccount.findMany({
      where: {
        deletedAt: null,
        ...(filter.workspaceId ? { workspaceId: filter.workspaceId } : {}),
        ...(filter.brandId ? { brandId: filter.brandId } : {}),
      },
      select: ACCOUNT_SELECT,
      orderBy: { displayName: 'asc' },
    }),
  );
}

/**
 * Accounts that cannot publish until someone reconnects them (T1.7).
 *
 * Narrow on purpose — it feeds a banner, so it selects the three fields the
 * banner shows and nothing else. `REVOKED` and `DISABLED` are excluded: neither
 * is a breakage, they are states a person put the account into, and prompting
 * someone to "reconnect" an account they deliberately disconnected would be
 * reporting their own action back to them as a fault.
 */
export async function listAccountsNeedingReconnection(
  ctx: TenantContext,
  filter: { workspaceId?: string } = {},
) {
  return withTenant(ctx, (db) =>
    db.socialAccount.findMany({
      where: {
        deletedAt: null,
        status: 'NEEDS_RECONNECT',
        ...(filter.workspaceId ? { workspaceId: filter.workspaceId } : {}),
      },
      select: { id: true, displayName: true, healthError: true },
      orderBy: { displayName: 'asc' },
    }),
  );
}

export async function getAccount(ctx: TenantContext, socialAccountId: string) {
  return withTenant(ctx, async (db) => {
    const account = await db.socialAccount.findFirst({
      where: { id: socialAccountId, deletedAt: null },
      select: ACCOUNT_SELECT,
    });
    if (!account) throw new NotFoundError('Social account');
    return account;
  });
}

// ── Staging (the OAuth handoff) ─────────────────────────────────────────────

/**
 * Persist everything OAuth discovered, as DISABLED rows.
 *
 * The user picks which Pages to connect *after* the exchange, so the
 * credentials have to survive between the callback and that choice. The
 * options were a cookie (tokens in the browser, and a 4KB ceiling a user with
 * many Pages would breach) or a server-side store. Until Redis lands (T1.11)
 * this is the store: rows written encrypted-at-rest, then either activated or
 * deleted within minutes.
 *
 * A DISABLED account publishes nothing and appears nowhere — `listAccounts`
 * filters to ACTIVE for the picker's siblings, and the composer only offers
 * ACTIVE accounts.
 */
export async function stageDiscoveredAccounts(
  ctx: TenantContext,
  input: {
    platform: Platform;
    workspaceId: string;
    brandId: string;
    discovered: readonly DiscoveredAccount[];
  },
): Promise<Array<{ id: string; externalId: string; alreadyConnected: boolean }>> {
  return withTenant(ctx, async (db) => {
    const brand = await db.brand.findFirst({
      where: { id: input.brandId, workspaceId: input.workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!brand) throw new NotFoundError('Brand');

    const staged = [];

    for (const account of input.discovered) {
      const existing = await db.socialAccount.findFirst({
        where: { platform: input.platform, externalId: account.externalId },
        select: { id: true, status: true, deletedAt: true },
      });

      const alreadyConnected = Boolean(
        existing && existing.deletedAt === null && existing.status !== 'DISABLED',
      );

      const data = {
        workspaceId: input.workspaceId,
        brandId: input.brandId,
        displayName: account.displayName,
        handle: account.handle ?? null,
        avatarUrl: account.avatarUrl ?? null,
        accountType: account.accountType ?? null,
        scopes: [...account.credential.scopes],
      };

      let id: string;
      if (existing) {
        id = existing.id;
        await db.socialAccount.update({
          where: { id },
          data: {
            ...data,
            // An account already live stays live; only fresh ones are staged.
            ...(alreadyConnected ? {} : { status: 'DISABLED', deletedAt: null }),
            /**
             * A broken account is fixed by the credential we just stored.
             *
             * `alreadyConnected` is true for NEEDS_RECONNECT — the row is not
             * DISABLED — so without this the reconnect flow replaced the
             * credential and left the status exactly as it was. The account
             * stayed broken, the banner stayed up, and the person who had just
             * signed in successfully had no way to tell what else to do.
             *
             * Restoring ACTIVE is not a claim that the connection is healthy:
             * the next probe re-checks, and demotes again if a scope is still
             * missing. It is only saying that the reason it was demoted —
             * "reconnect it" — has been answered.
             */
            ...(existing.status === 'NEEDS_RECONNECT'
              ? { status: 'ACTIVE' as const, healthError: null }
              : {}),
          },
        });
      } else {
        const created = await db.socialAccount.create({
          data: {
            organizationId: ctx.organizationId,
            platform: input.platform,
            externalId: account.externalId,
            status: 'DISABLED',
            connectedById: ctx.principal.kind === 'USER' ? ctx.principal.userId : null,
            ...data,
          },
          select: { id: true },
        });
        id = created.id;
      }

      // Sealed immediately: a staged credential is encrypted at rest from the
      // moment it exists, exactly like a connected one.
      await storeCredential(db, ctx.organizationId, id, account.credential);

      staged.push({ id, externalId: account.externalId, alreadyConnected });
    }

    return staged;
  });
}

/**
 * Discard staged rows the user did not choose, credentials included.
 *
 * **A row with history is put back, never deleted.** Staging revives a
 * disconnected account (same Page, same row — the unique key allows nothing
 * else) so it can be offered again. Deleting it when it was not picked used to
 * cascade through `PostVariant`, so a post that had already gone out lost the
 * record of where it went and showed "No accounts selected". Such a row goes
 * back to the state disconnecting left it in: REVOKED, soft-deleted, no
 * credential. Only a row nothing points at is deleted outright.
 */
export async function discardStagedAccounts(
  ctx: TenantContext,
  input: { platform: Platform; keepIds: readonly string[] },
): Promise<number> {
  return withTenant(ctx, async (db) => {
    const stale = await db.socialAccount.findMany({
      where: {
        platform: input.platform,
        status: 'DISABLED',
        ...(input.keepIds.length > 0 ? { id: { notIn: [...input.keepIds] } } : {}),
      },
      select: { id: true, _count: { select: { variants: true, snapshots: true } } },
    });

    if (stale.length === 0) return 0;

    const ids = stale.map((s) => s.id);
    const kept = stale
      .filter((s) => s._count.variants > 0 || s._count.snapshots > 0)
      .map((s) => s.id);
    const fresh = ids.filter((id) => !kept.includes(id));

    await db.socialCredential.deleteMany({ where: { socialAccountId: { in: ids } } });
    if (kept.length > 0) {
      await db.socialAccount.updateMany({
        where: { id: { in: kept } },
        data: { status: 'REVOKED', deletedAt: clock.now() },
      });
    }
    if (fresh.length > 0) {
      await db.socialAccount.deleteMany({ where: { id: { in: fresh } } });
    }

    logger.info('discarded unselected staged accounts', {
      platform: input.platform,
      count: ids.length,
      keptForHistory: kept.length,
    });

    return ids.length;
  });
}

// ── Connect ─────────────────────────────────────────────────────────────────

export interface ConnectInput {
  platform: Platform;
  workspaceId: string;
  brandId: string;
  /** Ids of staged accounts the user chose. */
  socialAccountIds: readonly string[];
}

/**
 * Connect the accounts a user selected after OAuth.
 *
 * Reconnecting an account that already exists updates its credential and
 * clears the unhealthy flag rather than creating a duplicate — which is what
 * makes the reconnect flow the same code path as the connect flow.
 */
export async function connectAccounts(
  ctx: TenantContext,
  input: ConnectInput,
  fingerprint: Pick<AuditInput, 'ip' | 'userAgent'>,
) {
  // Resolving the provider here means an unregistered platform fails before we
  // touch the database, with the registry's "not available yet" message.
  ensureProvidersRegistered();
  getProvider(input.platform);

  const results = await withTenant(ctx, async (db) => {
    // Every id must be a staged row in *this* tenant. Scoped, so an id from
    // another organization is simply not found.
    const staged = await db.socialAccount.findMany({
      where: { id: { in: [...input.socialAccountIds] }, platform: input.platform },
      select: { id: true, externalId: true, displayName: true, status: true, scopes: true },
    });

    if (staged.length !== input.socialAccountIds.length) {
      throw new NotFoundError('Account', {
        userMessage: 'One of the selected accounts is no longer available. Please try again.',
      });
    }

    const limit = await seatLimit(db);
    if (limit !== undefined) {
      const live = await db.socialAccount.count({
        where: { deletedAt: null, status: { not: 'DISABLED' } },
      });
      const adding = staged.filter((s) => s.status === 'DISABLED').length;
      if (live + adding > limit) {
        throw new PlanLimitExceededError('Social account limit reached', {
          userMessage: `Your plan includes ${limit} connected accounts. Upgrade in Settings → Plan to connect more.`,
          context: { limit, live, adding },
        });
      }
    }

    const connected = [];

    for (const account of staged) {
      const reconnected = account.status !== 'DISABLED';

      await db.socialAccount.update({
        where: { id: account.id },
        data: {
          status: 'ACTIVE',
          healthError: null,
          healthCheckedAt: clock.now(),
          connectedAt: clock.now(),
          deletedAt: null,
        },
      });

      await audit(db, ctx, {
        action: reconnected ? 'social_account.reconnected' : 'social_account.connected',
        resourceType: 'SocialAccount',
        resourceId: account.id,
        workspaceId: input.workspaceId,
        brandId: input.brandId,
        // The token is deliberately absent — only its presence is recorded.
        after: {
          platform: input.platform,
          externalId: account.externalId,
          displayName: account.displayName,
          scopes: account.scopes,
        },
        ...fingerprint,
      });

      connected.push({ id: account.id, externalId: account.externalId, reconnected });
    }

    return connected;
  });

  // Anything staged but not chosen is discarded, credentials and all.
  await discardStagedAccounts(ctx, {
    platform: input.platform,
    keepIds: input.socialAccountIds,
  });

  await queueFirstSync(ctx, input.platform, results);

  logger.info('social accounts connected', {
    platform: input.platform,
    count: results.length,
    brandId: input.brandId,
  });

  return results;
}

/**
 * After a connection: subscribe the account to webhooks and read its recent
 * conversations (**D-107**).
 *
 * Both happen in the worker's `messaging` job, which is the one place an
 * account is subscribed — the same job the periodic sweep produces for
 * accounts connected before webhooks existed. Queued rather than done here, so
 * a slow platform call never holds up the person who just connected.
 *
 * Best effort. The connection has already succeeded; a job that fails to
 * enqueue is picked up by the sweep within half an hour.
 */
async function queueFirstSync(
  ctx: TenantContext,
  platform: Platform,
  connected: ReadonlyArray<{ id: string }>,
): Promise<void> {
  ensureProvidersRegistered();
  const provider = getProvider(platform);
  const relevant =
    Boolean(provider.subscribeWebhooks) || capabilitiesFor(platform).messaging.supported;
  if (!relevant) return;

  for (const account of connected) {
    try {
      await enqueue('messaging', {
        organizationId: ctx.organizationId,
        correlationId: ctx.correlationId,
        socialAccountId: account.id,
      });
    } catch (error) {
      logger.warn('could not queue the first sync for a new connection', {
        socialAccountId: account.id,
        platform,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

// ── Health ──────────────────────────────────────────────────────────────────

/**
 * Probe an account and record the verdict.
 *
 * Health is **probe-driven, not expiry-driven** (docs/SOCIAL_PROVIDERS.md §4): a
 * Page token generally carries no expiry and yet stops working the moment the
 * granting user changes their password or loses access to the Page. There is
 * nothing to check but the platform itself.
 *
 * Two behaviours are load-bearing here:
 *
 *  • **A transient outage propagates rather than demoting the account.** Only an
 *    error that actually means "this credential is no longer good" becomes a
 *    verdict — `accountStatusForErrorCode` decides which — because marking every
 *    account `NEEDS_RECONNECT` during a five-minute Meta outage would send a
 *    reconnect prompt to every client for no reason.
 *  • **The verdict, its audit row and its notifications commit together**, so an
 *    account is never silently broken.
 *
 * `minIntervalMs` exists for the debounce the worker's sweep applies. A person
 * asking for a check gets one: the default is 0, because "check now" that
 * quietly does nothing is worse than a spent provider call.
 */
export async function checkAccountHealth(
  ctx: TenantContext,
  socialAccountId: string,
  options: { minIntervalMs?: number } = {},
): Promise<AccountHealth> {
  const account = await getAccount(ctx, socialAccountId);

  if (!isProbeDue(account.healthCheckedAt, clock.now(), options.minIntervalMs ?? 0)) {
    // Recent enough to stand. Returning the stored verdict keeps the response
    // shape identical whether or not a call was actually made.
    return {
      status: account.status,
      grantedScopes: account.scopes,
      missingScopes: [],
      message: account.healthError ?? undefined,
      checkedAt: account.healthCheckedAt ?? clock.now(),
    };
  }

  ensureProvidersRegistered();
  const provider = getProvider(account.platform);

  /**
   * One probe as a verdict. Throws only for what says nothing about the
   * account: a timeout, a 500, a renewal that could not be made just now, or
   * the platform refusing our app as a whole. A credential the platform will
   * not renew is a verdict, with the platform's reason.
   */
  const probeWith = async (open: () => Promise<DecryptedCredential>): Promise<AccountHealth> => {
    try {
      return await provider.probeHealth(await open(), { externalId: account.externalId });
    } catch (error) {
      const code = isAppError(error) ? error.code : null;
      const demotedTo =
        code && !isClientStandingFailure(error) ? accountStatusForErrorCode(code) : null;
      if (!demotedTo) throw error;

      return {
        status: demotedTo,
        grantedScopes: account.scopes,
        missingScopes: [],
        message: isAppError(error) ? error.userMessage : 'The connection is no longer valid.',
        checkedAt: clock.now(),
      };
    }
  };

  let health = await probeWith(() => loadCredential(ctx, socialAccountId));

  /**
   * Before calling it broken, renew and look again (D-114). A platform that
   * refuses a token it issued an hour ago has usually withdrawn it early, and
   * the refresh token is often still good. The worker's probe does the same,
   * and also waits ten minutes for a second finding; a person who pressed
   * "check now" gets the answer at once.
   */
  if (health.status === 'NEEDS_RECONNECT') {
    let renewed: DecryptedCredential | null = null;
    try {
      renewed = await renewNow(ctx, socialAccountId);
    } catch (error) {
      if (isAppError(error) && error.code === 'PROVIDER_AUTHENTICATION_ERROR') {
        // The platform refused the refresh token: the exact reason, and final.
        health = { ...health, message: error.userMessage, checkedAt: clock.now() };
      } else {
        logError('renewal before a health verdict failed; keeping the first verdict', error, {
          socialAccountId,
          organizationId: ctx.organizationId,
        });
      }
    }

    if (renewed) {
      const fresh = renewed;
      health = await probeWith(async () => fresh);
    }
  }

  await withTenant(ctx, (db) =>
    applyHealthVerdict(
      db,
      ctx,
      {
        id: account.id,
        status: account.status,
        displayName: account.displayName,
        platform: account.platform,
        workspaceId: account.workspaceId,
        brandId: account.brandId,
      },
      {
        status: health.status,
        message: health.message ?? null,
        grantedScopes: health.grantedScopes,
        checkedAt: health.checkedAt,
      },
    ),
  );

  return health;
}

// ── Reconnect ───────────────────────────────────────────────────────────────

export interface ReconnectStart {
  authorizationUrl: string;
  scopes: readonly string[];
  /** The signed state payload, set as the HttpOnly cookie by the route. */
  cookie: string;
}

/**
 * Begin reconnecting an existing account (T1.7).
 *
 * Everything that identifies the connection — platform, workspace, brand — is
 * read from the **account row**, never from the request. A caller supplies one
 * id and nothing else, so there is no field through which a reconnect could be
 * pointed at another workspace's brand, and a cross-tenant id is simply not
 * found.
 *
 * It reuses the T1.6 state issuer unchanged: signed, session-bound, single-use
 * and expiring. Reconnecting is the same OAuth flow as connecting, and the
 * callback that finishes it cannot tell the two apart — which is the point.
 * `connectAccounts` already recognises an existing row and updates it rather
 * than creating a duplicate.
 */
export async function startReconnect(
  ctx: TenantContext,
  input: { socialAccountId: string; userId: string; redirectUri: string; returnTo?: string },
): Promise<ReconnectStart> {
  const account = await getAccount(ctx, input.socialAccountId);

  // A revoked account has had its credential deleted and its row soft-deleted;
  // there is nothing to reconnect, and the honest answer is to connect afresh.
  if (account.status === 'REVOKED') {
    throw new ConflictError('Account was disconnected', {
      userMessage: 'This account was disconnected. Connect it again from scratch.',
      context: { socialAccountId: input.socialAccountId },
    });
  }

  ensureProvidersRegistered();
  const provider = getProvider(account.platform);

  /**
   * Reconnect through the surface this account was connected on.
   *
   * Not a choice to offer. Instagram can be reached two ways and the stored row
   * is specific to one of them: an `INSTAGRAM_LOGIN` account holds an Instagram
   * user token against an Instagram user id, an `INSTAGRAM_BUSINESS` one holds
   * a *Page* token. Reconnecting through the other surface would return a
   * credential of the wrong kind for the id already on the row — it would look
   * like it worked and fail at the next publish.
   *
   * So the account decides, and the person reconnecting simply signs in.
   */
  const accountType = account.accountType ?? undefined;

  const { state, cookie, nonce } = issueOAuthState({
    platform: account.platform,
    organizationId: ctx.organizationId,
    workspaceId: account.workspaceId,
    brandId: account.brandId,
    userId: input.userId,
    ...(accountType ? { accountType } : {}),
    ...(input.returnTo !== undefined ? { returnTo: input.returnTo } : {}),
  });

  const { url, scopes } = await provider.getAuthorizationUrl({
    redirectUri: input.redirectUri,
    state,
    ...(accountType ? { accountType } : {}),
    // The callback derives the same verifier from the same nonce.
    codeVerifier: pkceVerifierFor(nonce),
  });

  logger.info('reconnect started', {
    socialAccountId: account.id,
    platform: account.platform,
    organizationId: ctx.organizationId,
  });

  return { authorizationUrl: url, scopes, cookie };
}

// ── Disconnect ──────────────────────────────────────────────────────────────

export async function disconnectAccount(
  ctx: TenantContext,
  socialAccountId: string,
  fingerprint: Pick<AuditInput, 'ip' | 'userAgent'>,
) {
  const account = await getAccount(ctx, socialAccountId);

  // Best effort at the provider; local disconnection must succeed regardless,
  // or a revoked account could never be cleaned up.
  try {
    const credential = await loadCredential(ctx, socialAccountId);
    ensureProvidersRegistered();
    await getProvider(account.platform).revoke(credential, {
      externalId: account.externalId,
    });
  } catch (error) {
    logger.warn('provider revocation failed; disconnecting locally anyway', {
      socialAccountId,
      platform: account.platform,
      reason: (error as { code?: string }).code ?? 'unknown',
    });
  }

  await withTenant(ctx, async (db) => {
    const scheduled = await db.postVariant.count({
      where: { socialAccountId, status: 'SCHEDULED', deletedAt: null },
    });

    if (scheduled > 0) {
      throw new ConflictError('Account still has scheduled posts', {
        userMessage: `This account has ${scheduled} scheduled post${
          scheduled === 1 ? '' : 's'
        }. Cancel or reschedule them before disconnecting.`,
        context: { socialAccountId, scheduled },
      });
    }

    // The credential row goes; the account is soft-deleted so published history
    // and analytics keep their reference.
    await db.socialCredential.deleteMany({ where: { socialAccountId } });

    // Private conversations go with the connection, outright (D-107). The
    // reason to keep them — answering the person — ended with it, and they
    // hold the one audience identifier Orbit stores. Messages cascade.
    await db.socialConversation.deleteMany({ where: { socialAccountId } });
    await db.socialAccount.update({
      where: { id: socialAccountId },
      data: { status: 'REVOKED', deletedAt: clock.now() },
    });

    await audit(db, ctx, {
      action: 'social_account.disconnected',
      resourceType: 'SocialAccount',
      resourceId: socialAccountId,
      workspaceId: account.workspaceId,
      brandId: account.brandId,
      before: { platform: account.platform, displayName: account.displayName },
      ...fingerprint,
    });
  });
}
