import {
  AhnPlatformError,
  platformAvatarUrl,
  verifyWebhook,
  type PlatformEvent,
} from '@ahn/platform-sdk';
import { serverEnv } from '@orbit/config';
import { clock } from '@orbit/core';
import { platformDb } from '@orbit/db';
import { logger } from '@orbit/observability';
import { invalidateAhnEntitlement } from './ahn-platform.js';
import { ahnIdentityProvider, ahnSsoConfigured } from './ahn-provider.js';

/**
 * Platform events from AHN (D-131, AHN Ecosystem scope §10.5).
 *
 *   user.updated   the name, picture or email changed in the AHN Portal → the
 *                  User row and open sessions follow
 *   user.deleted   the AHN account is gone → sessions end, the User row is
 *                  soft-deleted and stripped of what identified the person;
 *                  their work stays with the organizations it belongs to
 *
 *   subscription.changed  an AHN organization's Social Square subscription
 *                  changed → the cached entitlement answer is dropped, so an
 *                  agency linked to it (D-132) is let in or locked at once
 *                  rather than up to a minute later
 *
 * `member.*` are about AHN organizations' members, which Social Square does not
 * map onto its agencies' own memberships; they are acknowledged and ignored.
 *
 * The signature over the raw body is the whole authorisation. AHN delivers at
 * least once and in order per person, and both handlers are idempotent, so a
 * repeated delivery changes nothing. Nothing from the body is logged but the
 * event id and type.
 */

export type AhnEventOutcome =
  | { status: 204 }
  | { status: 400; error: 'invalid_signature' }
  | { status: 404; error: 'not_configured' };

function secrets(): string[] {
  const env = serverEnv();
  return [env.AHN_WEBHOOK_SECRET, env.AHN_WEBHOOK_SECRET_PREVIOUS].filter(
    (value): value is string => Boolean(value),
  );
}

export async function receiveAhnEvent(
  rawBody: string,
  signature: string | null,
): Promise<AhnEventOutcome> {
  if (!ahnSsoConfigured() || secrets().length === 0) {
    return { status: 404, error: 'not_configured' };
  }

  let event: PlatformEvent;
  try {
    event = await verifyWebhook({ body: rawBody, signature, secret: secrets() });
  } catch (error) {
    logger.warn('rejected an AHN platform event', {
      securityEvent: true,
      reason: error instanceof AhnPlatformError ? error.message : 'unreadable',
    });
    return { status: 400, error: 'invalid_signature' };
  }

  // Errors from here on are ours: thrown, so the route answers 5xx and AHN retries.
  await apply(event);
  logger.info('applied an AHN platform event', { eventId: event.id, type: event.type });
  return { status: 204 };
}

async function apply(event: PlatformEvent): Promise<void> {
  switch (event.type) {
    case 'user.updated': {
      const uid = event.data.user_id;
      const user = await platformDb.user.findUnique({
        where: { firebaseUid: uid },
        select: { id: true, email: true, deletedAt: true },
      });
      const data: { name?: string; avatarUrl?: string | null; email?: string } = {};
      if (typeof event.data.display_name === 'string' && event.data.display_name.trim()) {
        data.name = event.data.display_name.trim();
      }
      if ('avatar_path' in event.data) {
        data.avatarUrl = platformAvatarUrl(
          serverEnv().AHN_SUPABASE_URL ?? '',
          event.data.avatar_path,
        );
      }
      if (event.data.email) {
        const email = event.data.email.trim().toLowerCase();
        // An address held by another row stays where it is; sign-in reconciles.
        const taken =
          user &&
          email !== user.email &&
          (await platformDb.user.findUnique({ where: { email }, select: { id: true } }));
        if (!taken) data.email = email;
      }
      if (Object.keys(data).length === 0) return;

      if (user && !user.deletedAt) {
        await platformDb.user.update({
          where: { id: user.id },
          data: { ...data, ...(data.email === user.email ? { email: undefined } : {}) },
        });
      }
      // Open sessions carry the profile they were made with.
      await platformDb.ahnSession.updateMany({
        where: { platformUserId: uid, revokedAt: null },
        data,
      });
      return;
    }

    case 'user.deleted': {
      const uid = event.data.user_id;
      await ahnIdentityProvider.revokeSessions(uid);
      const user = await platformDb.user.findUnique({
        where: { firebaseUid: uid },
        select: { id: true },
      });
      if (!user) return;
      await platformDb.user.update({
        where: { id: user.id },
        data: {
          deletedAt: clock.now(),
          // The uid and address are released: a new AHN account with the same
          // email starts afresh rather than inheriting this row.
          firebaseUid: `deleted:${user.id}`,
          email: `deleted-${user.id}@users.social-square.invalid`,
          name: null,
          avatarUrl: null,
        },
      });
      return;
    }

    case 'subscription.changed':
      if (event.data.app === 'social-square') invalidateAhnEntitlement(event.data.org_id);
      return;

    case 'member.added':
    case 'member.updated':
    case 'member.removed':
      return;
  }
}
