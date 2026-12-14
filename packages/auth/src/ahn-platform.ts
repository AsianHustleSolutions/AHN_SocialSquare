import {
  AhnPlatformError,
  QuotaExceededError,
  createUsageClient,
  type Entitlement,
  type UsageClient,
  type UsageItem,
} from '@ahn/platform-sdk';
import { serverEnv } from '@orbit/config';
import {
  ForbiddenError,
  InternalError,
  PlanLimitExceededError,
  ProviderUnavailableError,
  isAppError,
  isUuid,
} from '@orbit/core';
import { platformDb } from '@orbit/db';
import { logger } from '@orbit/observability';
import { ahnAccessTokenFor } from './ahn-provider.js';

/**
 * An agency billed through an AHN organization (AHN scope §10.4, P-033, D-132).
 *
 * The AHN platform sells Social Square to AHN organizations; Social Square's own
 * tenant is the agency (`Organization`). An Owner links the agency to one AHN
 * organization they own or administer, and from then on:
 *
 *   - **entitlement** — with `AHN_ENFORCE_ENTITLEMENT`, the agency is usable
 *     only while that organization's Social Square subscription is (trial,
 *     active or grace). Asked with Social Square's app key, cached under a
 *     minute by the SDK, and **open on an outage**: AHN being unreachable must
 *     not lock every agency out.
 *   - **metering** — every X call that costs money is reserved against that
 *     organization's monthly quota first, and refused past it. **Closed on an
 *     outage**: the publish is retried later rather than sent uncounted.
 *
 * An agency with no link keeps the Social Square plan of D-116 and is neither
 * checked nor counted.
 */

// ── The usage client ─────────────────────────────────────────────────────────

let usage: UsageClient | null | undefined;

/** Social Square's client for AHN's usage API, or null when `AHN_USAGE_KEY` is not set. */
export function ahnUsageClient(): UsageClient | null {
  if (usage !== undefined) return usage;
  const env = serverEnv();
  usage =
    env.AHN_USAGE_KEY && env.AHN_PORTAL_URL
      ? createUsageClient({
          portalUrl: env.AHN_PORTAL_URL,
          apiKey: env.AHN_USAGE_KEY,
          // A lost commit is committed by AHN after 15 minutes (P-050); a lost
          // release over-counts once. Worth a log line, never a failed publish.
          onSettleError: (error, reservationId) =>
            logger.error('AHN usage reservation could not be settled', {
              reservationId,
              error: error instanceof Error ? error.message : String(error),
            }),
        })
      : null;
  return usage;
}

/** Test seam: a fake client, or `undefined` to build the real one from the environment again. */
export function setAhnUsageClient(client: UsageClient | null | undefined): void {
  usage = client;
}

// ── Entitlement ──────────────────────────────────────────────────────────────

/** `context.reason` on the error an agency whose AHN subscription has lapsed is refused with. */
export const AHN_LOCKED_REASON = 'ahn_subscription_locked';

export function isAhnLocked(error: unknown): boolean {
  return (
    isAppError(error) &&
    error.code === 'PLAN_LIMIT_EXCEEDED' &&
    error.context['reason'] === AHN_LOCKED_REASON
  );
}

function lockedError(organizationId: string, ahnOrgId: string, status: string) {
  return new PlanLimitExceededError('AHN subscription is not active', {
    userMessage:
      'This agency’s Social Square subscription on AHN is not active. The owner can renew it in the AHN Portal.',
    context: { reason: AHN_LOCKED_REASON, organizationId, ahnOrgId, status },
  });
}

/**
 * Refuse an agency whose AHN organization may not use Social Square.
 *
 * Does nothing unless enforcement is on and the agency is linked. Platform
 * administrators are let through (they support locked agencies too); the
 * caller decides that, so this stays a pure question about the organization.
 */
export async function assertAhnEntitlement(organization: {
  id: string;
  ahnOrgId: string | null;
}): Promise<void> {
  if (!organization.ahnOrgId || !serverEnv().AHN_ENFORCE_ENTITLEMENT) return;
  const client = ahnUsageClient();
  if (!client) return;

  let entitlement: Entitlement;
  try {
    entitlement = await client.entitlement(organization.ahnOrgId);
  } catch (error) {
    logger.error('AHN entitlement check failed; letting the request through', {
      organizationId: organization.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  if (!entitlement.hasAccess) {
    throw lockedError(organization.id, organization.ahnOrgId, entitlement.status);
  }
}

export interface AhnLinkStatus {
  /** Social Square can ask AHN at all (`AHN_USAGE_KEY`). */
  configured: boolean;
  /** A lapsed subscription locks the agency (`AHN_ENFORCE_ENTITLEMENT`). */
  enforced: boolean;
  ahnOrgId: string | null;
  linkedAt: Date | null;
  /** The linked organization's Social Square subscription; null when unlinked or AHN did not answer. */
  entitlement: Pick<Entitlement, 'status' | 'hasAccess' | 'validUntil' | 'quotas'> | null;
  /** Linked, but AHN could not be asked. */
  unreachable: boolean;
}

/** What the plan page and the locked page show about the link. */
export async function ahnLinkStatus(organization: {
  ahnOrgId: string | null;
  ahnLinkedAt: Date | null;
}): Promise<AhnLinkStatus> {
  const client = ahnUsageClient();
  const base: AhnLinkStatus = {
    configured: client !== null,
    enforced: serverEnv().AHN_ENFORCE_ENTITLEMENT,
    ahnOrgId: organization.ahnOrgId,
    linkedAt: organization.ahnLinkedAt,
    entitlement: null,
    unreachable: false,
  };
  if (!client || !organization.ahnOrgId) return base;
  try {
    const e = await client.entitlement(organization.ahnOrgId);
    return {
      ...base,
      entitlement: {
        status: e.status,
        hasAccess: e.hasAccess,
        validUntil: e.validUntil,
        quotas: e.quotas,
      },
    };
  } catch {
    return { ...base, unreachable: true };
  }
}

/** Forget cached answers after AHN says a subscription changed (`subscription.changed`). */
export function invalidateAhnEntitlement(ahnOrgId?: string): void {
  ahnUsageClient()?.invalidateEntitlement(ahnOrgId);
}

// ── The person's AHN organizations ───────────────────────────────────────────

export interface AhnOrganizationChoice {
  id: string;
  name: string;
  role: 'owner' | 'admin' | 'member' | 'billing';
  isPersonal: boolean;
  /** Owners and admins may link an agency to it. */
  linkable: boolean;
}

/**
 * The AHN organizations the signed-in person belongs to, asked of AHN as them.
 *
 * Null when it cannot be asked: not signed in through AHN, the session's access
 * token has run out (they sign in again), or the platform's data API is not
 * configured. Throws a retryable error when AHN does not answer.
 */
export async function listMyAhnOrganizations(
  sessionCookie: string | undefined,
): Promise<AhnOrganizationChoice[] | null> {
  const env = serverEnv();
  if (!env.AHN_SUPABASE_URL || !env.AHN_SUPABASE_PUBLISHABLE_KEY) return null;
  const token = await ahnAccessTokenFor(sessionCookie);
  if (!token) return null;

  const base = env.AHN_SUPABASE_URL.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}/rest/v1/rpc/my_organizations`, {
      method: 'POST',
      headers: {
        apikey: env.AHN_SUPABASE_PUBLISHABLE_KEY,
        authorization: `Bearer ${token}`,
        'content-profile': 'platform',
        'accept-profile': 'platform',
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw unavailable('AHN organizations could not be fetched', error);
  }
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw unavailable(`AHN answered ${response.status} for my_organizations`);

  const rows = (await response.json()) as Array<{
    id: string;
    name: string;
    role: AhnOrganizationChoice['role'];
    is_personal: boolean;
  }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    isPersonal: row.is_personal,
    linkable: row.role === 'owner' || row.role === 'admin',
  }));
}

/**
 * The AHN organization an agency is about to be linked to, checked as the
 * person asking: they must be its owner or admin *at AHN*, not merely claim it.
 */
export async function requireLinkableAhnOrganization(
  sessionCookie: string | undefined,
  ahnOrgId: string,
): Promise<AhnOrganizationChoice> {
  const refuse = (why: string) =>
    new ForbiddenError(`Cannot link to that AHN organization: ${why}`, {
      userMessage:
        'You can only link an AHN organization you own or administer. Sign in to AHN again if you were just added to it.',
      context: { ahnOrgId, why },
    });
  if (!isUuid(ahnOrgId)) throw refuse('not an id');
  const mine = await listMyAhnOrganizations(sessionCookie);
  if (!mine) throw refuse('AHN organizations unavailable for this session');
  const choice = mine.find((o) => o.id === ahnOrgId);
  if (!choice) throw refuse('not a member');
  if (!choice.linkable) throw refuse(`role ${choice.role}`);
  return choice;
}

// ── Metering ─────────────────────────────────────────────────────────────────

export interface MeteredCall {
  /** What the call spends, e.g. `[{ metric: 'x.post', quantity: 1 }]`. */
  items: readonly UsageItem[];
  /** Unique within one publish attempt, e.g. `x.post:0` for a thread's first post. */
  key: string;
}

/**
 * Wraps one paid provider call. `run` calls `sent()` right before the request
 * leaves; if it fails after that, the reservation is committed (the provider
 * may have counted it), unless the provider refused it outright.
 */
export type Meter = <T>(call: MeteredCall, run: (sent: () => void) => Promise<T>) => Promise<T>;

/**
 * Codes a provider returns when it turned a request away before doing (and
 * charging for) anything. Anything else after `sent()` — a timeout, a dropped
 * connection, a 5xx — may have been carried out, and is counted.
 */
const REFUSED_OUTRIGHT = new Set([
  'PROVIDER_VALIDATION_ERROR',
  'PROVIDER_PERMISSION_ERROR',
  'PROVIDER_AUTHENTICATION_ERROR',
  'PROVIDER_RATE_LIMIT',
  'PROVIDER_MEDIA_ERROR',
]);

/**
 * The meter for one organization's work, or `undefined` when nothing is
 * counted (no `AHN_USAGE_KEY`, or the agency is not linked). `scope` makes the
 * idempotency keys unique — a publish attempt's id, so a retry is a new charge
 * only for what it sends again.
 */
export async function ahnMeterFor(
  organizationId: string,
  scope: string,
): Promise<Meter | undefined> {
  const client = ahnUsageClient();
  if (!client) return undefined;
  const organization = await platformDb.organization.findUnique({
    where: { id: organizationId },
    select: { ahnOrgId: true },
  });
  const ahnOrgId = organization?.ahnOrgId;
  if (!ahnOrgId) return undefined;
  return (call, run) => meterWith(client, { organizationId, ahnOrgId, scope }, call, run);
}

export async function meterWith<T>(
  client: UsageClient,
  where: { organizationId: string; ahnOrgId: string; scope: string },
  call: MeteredCall,
  run: (sent: () => void) => Promise<T>,
): Promise<T> {
  const items = call.items.map((item) => ({ metric: item.metric, quantity: item.quantity }));
  try {
    return await client.metered(
      { orgId: where.ahnOrgId, items, idempotencyKey: `orbit:${where.scope}:${call.key}` },
      async (reservation) => {
        try {
          return await run(() => reservation.markSent());
        } catch (error) {
          if (isAppError(error) && REFUSED_OUTRIGHT.has(error.code)) {
            reservation.setSpent(items.map((item) => ({ metric: item.metric, quantity: 0 })));
          }
          throw error;
        }
      },
    );
  } catch (error) {
    // Only AHN's own refusals are translated; the provider's errors pass through as they are.
    if (error instanceof AhnPlatformError) throw meteringError(error, where);
    throw error;
  }
}

function unavailable(message: string, cause?: unknown) {
  return new ProviderUnavailableError(message, {
    platform: 'AHN',
    userMessage: 'AHN could not be reached. We will try again shortly.',
    ...(cause !== undefined ? { cause } : {}),
  });
}

function meteringError(
  error: AhnPlatformError,
  where: { organizationId: string; ahnOrgId: string },
): Error {
  if (error instanceof QuotaExceededError) {
    const platformCap = error.reason === 'platform_cap';
    return new PlanLimitExceededError(
      platformCap ? 'AHN platform cap reached' : 'AHN usage quota reached',
      {
        userMessage: platformCap
          ? 'AHN’s shared allowance for this kind of post is used up for the month, so it was not sent. Posting resumes on the 1st; AHN staff have been told.'
          : 'This agency has used its monthly allowance for this kind of post on AHN, so it was not sent. The owner can change plan in the AHN Portal.',
        context: {
          reason: platformCap ? 'ahn_platform_cap' : 'ahn_quota_exceeded',
          metric: error.metric,
          quota: error.quota,
          used: error.used,
          organizationId: where.organizationId,
        },
      },
    );
  }
  if (error.code === 'usage_refused' && (error.status === 403 || error.status === 404)) {
    return lockedError(where.organizationId, where.ahnOrgId, 'refused');
  }
  if (error.code === 'usage_unavailable') return unavailable(error.message, error);
  // A request AHN could not read (an unknown metric, a bad key): ours to fix, not to retry.
  return new InternalError('AHN refused the usage request', {
    context: { code: error.code, status: error.status, organizationId: where.organizationId },
    cause: error,
  });
}
