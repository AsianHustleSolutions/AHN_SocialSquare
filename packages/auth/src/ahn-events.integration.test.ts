import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signWebhook } from '@ahn/platform-sdk';
import { resetServerEnvCache } from '@orbit/config';
import { platformDb } from '@orbit/db';
import { receiveAhnEvent } from './ahn-events.js';

/**
 * AHN platform events (D-131) against the real database: profile changes reach
 * the User row and open sessions, a deleted AHN account ends sessions and
 * releases the row, and nothing unsigned gets in.
 */

const SECRET = 'w'.repeat(40);
const AHN_UID = '018fe000-0000-7000-8000-00000000e001';
const USER_ID = '018fe000-0000-7000-8000-00000000e002';
const EMAIL = 'events-person@ahn-events.test';

const saved: Record<string, string | undefined> = {};
const ENV = {
  AHN_ISSUER: 'http://127.0.0.1:54321/auth/v1',
  AHN_CLIENT_ID: 'client',
  AHN_CLIENT_SECRET: 'secret',
  AHN_SUPABASE_URL: 'http://127.0.0.1:54321',
  AHN_WEBHOOK_SECRET: SECRET,
};

let seq = 0;
async function deliver(type: string, data: Record<string, unknown>, secret = SECRET) {
  seq += 1;
  const body = JSON.stringify({ id: `evt_${seq}`, type, occurred_at: new Date().toISOString(), data });
  return receiveAhnEvent(body, await signWebhook(body, secret));
}

async function cleanup() {
  await platformDb.ahnSession.deleteMany({ where: { platformUserId: AHN_UID } });
  await platformDb.user.deleteMany({ where: { id: USER_ID } });
}

beforeAll(() => {
  for (const [key, value] of Object.entries(ENV)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  resetServerEnvCache();
});

afterAll(async () => {
  await cleanup();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetServerEnvCache();
});

beforeEach(async () => {
  await cleanup();
  await platformDb.user.create({
    data: { id: USER_ID, firebaseUid: AHN_UID, email: EMAIL, name: 'Before' },
  });
  await platformDb.ahnSession.create({
    data: {
      tokenHash: `hash-${Date.now()}-${Math.random()}`,
      platformUserId: AHN_UID,
      email: EMAIL,
      name: 'Before',
      accessTokenCipher: 'x',
      accessExpiresAt: new Date(Date.now() + 3_600_000),
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
});

describe('AHN platform events', () => {
  it('refuses a delivery that is not signed with our secret', async () => {
    await expect(deliver('user.updated', { user_id: AHN_UID, display_name: 'Mallory' }, 'x'.repeat(40))).resolves.toEqual({
      status: 400,
      error: 'invalid_signature',
    });
    await expect(receiveAhnEvent('{}', null)).resolves.toMatchObject({ status: 400 });
    const user = await platformDb.user.findUniqueOrThrow({ where: { id: USER_ID } });
    expect(user.name).toBe('Before');
  });

  it('follows a name, picture and email change made in the Portal', async () => {
    await expect(
      deliver('user.updated', {
        user_id: AHN_UID,
        display_name: 'After',
        avatar_path: `${AHN_UID}/avatar.png`,
        email: 'Moved@AHN-events.test',
      }),
    ).resolves.toEqual({ status: 204 });

    const user = await platformDb.user.findUniqueOrThrow({ where: { id: USER_ID } });
    expect(user).toMatchObject({
      name: 'After',
      email: 'moved@ahn-events.test',
      avatarUrl: `http://127.0.0.1:54321/storage/v1/object/public/platform-avatars/${AHN_UID}/avatar.png`,
    });
    const session = await platformDb.ahnSession.findFirstOrThrow({ where: { platformUserId: AHN_UID } });
    expect(session).toMatchObject({ name: 'After', email: 'moved@ahn-events.test' });

    // At least once: the same change again changes nothing.
    await expect(deliver('user.updated', { user_id: AHN_UID, display_name: 'After' })).resolves.toEqual({ status: 204 });
    expect((await platformDb.user.findUniqueOrThrow({ where: { id: USER_ID } })).name).toBe('After');
  });

  it('removes a picture that was removed', async () => {
    await platformDb.user.update({ where: { id: USER_ID }, data: { avatarUrl: 'http://old/pic.png' } });
    await deliver('user.updated', { user_id: AHN_UID, avatar_path: null });
    expect((await platformDb.user.findUniqueOrThrow({ where: { id: USER_ID } })).avatarUrl).toBeNull();
  });

  it('ignores people who never used Social Square', async () => {
    await expect(
      deliver('user.updated', { user_id: '018fe000-0000-7000-8000-00000000e999', display_name: 'Stranger' }),
    ).resolves.toEqual({ status: 204 });
  });

  it('ends sessions and releases the row when the AHN account is deleted', async () => {
    await expect(deliver('user.deleted', { user_id: AHN_UID })).resolves.toEqual({ status: 204 });

    const user = await platformDb.user.findUniqueOrThrow({ where: { id: USER_ID } });
    expect(user.deletedAt).not.toBeNull();
    expect(user.name).toBeNull();
    expect(user.firebaseUid).toBe(`deleted:${USER_ID}`);
    expect(user.email).not.toBe(EMAIL);
    const open = await platformDb.ahnSession.count({ where: { platformUserId: AHN_UID, revokedAt: null } });
    expect(open).toBe(0);

    // Again: nothing left to do, still fine.
    await expect(deliver('user.deleted', { user_id: AHN_UID })).resolves.toEqual({ status: 204 });
  });

  it('acknowledges organization events it does not use', async () => {
    await expect(
      deliver('member.removed', { org_id: '018fe000-0000-7000-8000-00000000e0a1', user_id: AHN_UID }),
    ).resolves.toEqual({ status: 204 });
  });
});
