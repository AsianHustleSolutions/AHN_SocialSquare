import { z } from 'zod';
import {
  ahnLinkStatus,
  invalidateAhnEntitlement,
  listMyAhnOrganizations,
  requireLinkableAhnOrganization,
  type AhnLinkStatus,
  type AhnOrganizationChoice,
  type AuthenticatedUser,
} from '@orbit/auth';
import { ConflictError, NotFoundError, clock, isUuid, type TenantContext } from '@orbit/core';
import { Prisma, platformDb, withTenant } from '@orbit/db';
import { logger } from '@orbit/observability';
import { audit, type AuditInput } from '@/server/audit';
import { assertReason, platformAudit } from '@/server/platform-audit';
import type { AhnLinkView } from './ui/ahn-link';

/**
 * Billing an agency through an AHN organization (AHN scope §10.4, P-033, D-132).
 *
 * The Owner links the agency to an AHN organization they own or administer *at
 * AHN* — checked by asking AHN as them, never taken from the request. From then
 * on that organization's Social Square subscription decides whether the agency
 * may be used (when enforced), and its monthly quota is what X posts count
 * against. One AHN organization pays for one agency at most.
 *
 * Only a platform administrator removes a link, with a reason: an Owner who
 * could unlink could step out of a lapsed subscription's lock — and back onto
 * the Social Square plan, which is not billed — whenever they liked.
 */

export const ahnLinkSchema = z.object({ ahnOrgId: z.string().uuid() });
export const ahnUnlinkSchema = z.object({ reason: z.string().trim().min(8).max(1_000) });

export interface AhnLinkOverview extends AhnLinkStatus {
  /** The linked organization's name, when the person asking belongs to it. */
  ahnOrgName: string | null;
  /**
   * The person's AHN organizations, for choosing one to link; null when AHN
   * could not be asked as them (not signed in through AHN, or the token ran out).
   */
  choices: AhnOrganizationChoice[] | null;
}

async function readLink(ctx: TenantContext) {
  const organization = await withTenant(ctx, (db) =>
    db.organization.findFirst({ select: { ahnOrgId: true, ahnLinkedAt: true } }),
  );
  if (!organization) throw new NotFoundError('Organization');
  return organization;
}

/** The link, the subscription behind it, and — when asked for — what the person could link instead. */
export async function getAhnLinkOverview(
  ctx: TenantContext,
  sessionCookie: string | undefined,
  { withChoices }: { withChoices: boolean },
): Promise<AhnLinkOverview> {
  const status = await ahnLinkStatus(await readLink(ctx));
  let choices: AhnOrganizationChoice[] | null = null;
  if (status.configured && (withChoices || status.ahnOrgId)) {
    try {
      choices = await listMyAhnOrganizations(sessionCookie);
    } catch (error) {
      logger.warn('could not list AHN organizations', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const linked = choices?.find((choice) => choice.id === status.ahnOrgId);
  return {
    ...status,
    ahnOrgName: linked?.name ?? null,
    choices: withChoices ? choices : null,
  };
}

export async function linkAhnOrganization(
  ctx: TenantContext,
  sessionCookie: string | undefined,
  ahnOrgId: string,
  fingerprint: Pick<AuditInput, 'ip' | 'userAgent'>,
): Promise<AhnLinkOverview> {
  const choice = await requireLinkableAhnOrganization(sessionCookie, ahnOrgId);

  try {
    await withTenant(ctx, async (db) => {
      const before = await db.organization.findFirst({ select: { ahnOrgId: true } });
      if (!before) throw new NotFoundError('Organization');
      if (before.ahnOrgId === ahnOrgId) return;

      await db.organization.update({
        where: { id: ctx.organizationId },
        data: { ahnOrgId, ahnLinkedAt: clock.now() },
      });
      await audit(db, ctx, {
        action: 'organization.ahn_linked',
        resourceType: 'Organization',
        resourceId: ctx.organizationId,
        before: { ahnOrgId: before.ahnOrgId },
        after: { ahnOrgId, ahnOrgName: choice.name, ahnRole: choice.role },
        ...fingerprint,
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictError('AHN organization already linked to another agency', {
        userMessage:
          'That AHN organization already pays for another Social Square agency. Choose another, or ask AHN to move it.',
        context: { ahnOrgId },
      });
    }
    throw error;
  }

  invalidateAhnEntitlement(ahnOrgId);
  return getAhnLinkOverview(ctx, sessionCookie, { withChoices: true });
}

/**
 * A platform administrator removes an agency's link (D-132). The agency goes
 * back to its Social Square plan (D-116), unchecked and uncounted. The reason
 * lands on the agency's own audit trail with the change, in one transaction.
 */
export async function unlinkAhnOrganization(
  admin: AuthenticatedUser,
  organizationId: string,
  input: { reason: string },
  meta: Pick<AuditInput, 'ip' | 'userAgent'> & { correlationId?: string } = {},
): Promise<{ organizationId: string; ahnOrgId: null }> {
  const reason = assertReason(input.reason);
  if (!isUuid(organizationId)) throw new NotFoundError('Organization');

  const before = await platformDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${organizationId}::text, true)`;
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { ahnOrgId: true, ahnLinkedAt: true },
    });
    if (!organization) throw new NotFoundError('Organization');
    if (!organization.ahnOrgId) return organization;

    await tx.organization.update({
      where: { id: organizationId },
      data: { ahnOrgId: null, ahnLinkedAt: null },
    });
    await platformAudit(
      admin,
      {
        organizationId,
        action: 'organization.ahn_unlinked',
        resourceType: 'Organization',
        resourceId: organizationId,
        reason,
        before: { ahnOrgId: organization.ahnOrgId, ahnLinkedAt: organization.ahnLinkedAt },
        after: { ahnOrgId: null },
        ...meta,
      },
      tx,
    );
    return organization;
  });

  if (before.ahnOrgId) invalidateAhnEntitlement(before.ahnOrgId);
  return { organizationId, ahnOrgId: null };
}

/** The overview as plain data for the client panel. */
export function toAhnLinkView(overview: AhnLinkOverview): AhnLinkView {
  return {
    ahnOrgId: overview.ahnOrgId,
    ahnOrgName: overview.ahnOrgName,
    linkedAt: overview.linkedAt?.toISOString() ?? null,
    enforced: overview.enforced,
    unreachable: overview.unreachable,
    entitlement: overview.entitlement
      ? {
          status: overview.entitlement.status,
          hasAccess: overview.entitlement.hasAccess,
          validUntil: overview.entitlement.validUntil,
        }
      : null,
    choices: overview.choices,
  };
}
