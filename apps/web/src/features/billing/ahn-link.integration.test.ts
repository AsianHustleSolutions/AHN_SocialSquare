import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetServerEnvCache } from '@orbit/config';
import { ConflictError, ForbiddenError, ValidationError, type TenantContext } from '@orbit/core';
import {
  SESSION_COOKIE_NAME,
  createAhnSession,
  devIdentityProvider,
  isAhnLocked,
  resolveTenantContext,
  resolveUser,
  setAhnUsageClient,
  type AuthenticatedUser,
} from '@orbit/auth';
import { platformDb } from '@orbit/db';
import { GET as subscriptionRoute } from '../../../app/api/v1/orgs/[orgSlug]/billing/subscription/route';
import { GET as ahnLinkRoute } from '../../../app/api/v1/orgs/[orgSlug]/billing/ahn-link/route';
import { linkAhnOrganization, unlinkAhnOrganization } from './ahn-link';

/**
 * An agency billed through an AHN organization (D-132), against the real
 * database and the real authenticated path; AHN itself is a fake.
 *
 * What has to hold: a linked agency whose subscription has lapsed is refused
 * everywhere but the pages that fix it; an unlinked one is never asked about;
 * only an owner or admin *at AHN* links, one agency per AHN organization; only
 * a platform administrator unlinks, with a reason on the agency's audit trail.
 */

const A = {
  org: '018ffb17-0000-7000-8000-0000fb170001',
  slug: 'd132-tenant-a',
  owner: '018ffb17-0000-7000-8000-0000fb170002',
  ownerEmail: 'owner@d132a.test',
};
const B = {
  org: '018ffb17-0000-7000-8000-0000fb17000b',
  slug: 'd132-tenant-b',
  owner: '018ffb17-0000-7000-8000-0000fb17000c',
  ownerEmail: 'owner@d132b.test',
};
const STAFF = { id: '018ffb17-0000-7000-8000-0000fb170010', email: 'ops@d132.test' };

const AHN_ORG = '7d3f9a52-1c2b-4e5f-8a9b-0c1d2e3f4a5b';
const AHN_MEMBER_ORG = '22222222-2222-4222-8222-222222222222';
const AHN_USER = '9a1b2c3d-0000-4000-8000-00000000d132';
const fingerprint = { ip: '127.0.0.1', userAgent: 'vitest' };

const ENV_KEYS = [
  'AHN_ENFORCE_ENTITLEMENT',
  'AHN_USAGE_KEY',
  'AHN_PORTAL_URL',
  'AHN_SUPABASE_URL',
  'AHN_SUPABASE_PUBLISHABLE_KEY',
] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function setEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>) {
  for (const key of ENV_KEYS) {
    const value = key in values ? values[key] : savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetServerEnvCache();
}

const enforcing = {
  AHN_ENFORCE_ENTITLEMENT: 'true',
  AHN_USAGE_KEY: 'ahn_social_square_' + 'ab'.repeat(24),
  AHN_PORTAL_URL: 'http://portal.test',
  AHN_SUPABASE_URL: 'http://platform.test',
  AHN_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
};

type UsageClient = NonNullable<Parameters<typeof setAhnUsageClient>[0]>;
type Entitlement = Awaited<ReturnType<UsageClient['entitlement']>>;

/** AHN's answer per organization; everything else about the client is unused here. */
let statuses: Record<string, Entitlement['status']> = {};
const entitlement = vi.fn(async (orgId: string): Promise<Entitlement> => {
  const status = statuses[orgId] ?? 'locked';
  return {
    app: 'social-square',
    orgId,
    status,
    hasAccess: status !== 'locked',
    source: 'trial',
    validUntil: null,
    features: {},
    quotas: {},
  };
});
const fakeUsage = {
  entitlement,
  invalidateEntitlement: vi.fn(),
} as unknown as UsageClient;

let ownerA: AuthenticatedUser;
let staff: AuthenticatedUser;
let ctxA: TenantContext;
let ctxB: TenantContext;
let ahnCookie: string;

async function session(email: string): Promise<string> {
  return devIdentityProvider.createSessionCookie(`dev:${email}`, 3_600_000);
}

function get(path: string, cookie: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${cookie}` }),
  });
}

const params = <P>(value: P) => ({ params: Promise.resolve(value) });

beforeAll(async () => {
  for (const t of [
    { org: A.org, slug: A.slug, owner: A.owner, email: A.ownerEmail },
    { org: B.org, slug: B.slug, owner: B.owner, email: B.ownerEmail },
  ]) {
    await platformDb.organization.upsert({
      where: { id: t.org },
      update: { ahnOrgId: null, ahnLinkedAt: null },
      create: { id: t.org, name: t.slug, slug: t.slug, timezone: 'UTC' },
    });
    await platformDb.user.upsert({
      where: { id: t.owner },
      update: {},
      create: { id: t.owner, firebaseUid: `dev:${t.email}`, email: t.email },
    });
    await platformDb.organizationMembership.upsert({
      where: { organizationId_userId: { organizationId: t.org, userId: t.owner } },
      update: { role: 'OWNER', status: 'ACTIVE' },
      create: { organizationId: t.org, userId: t.owner, role: 'OWNER', status: 'ACTIVE' },
    });
  }
  await platformDb.user.upsert({
    where: { id: STAFF.id },
    update: { isPlatformAdmin: true },
    create: {
      id: STAFF.id,
      firebaseUid: `dev:${STAFF.email}`,
      email: STAFF.email,
      isPlatformAdmin: true,
    },
  });
  await platformDb.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: A.org, userId: STAFF.id } },
    update: { role: 'ADMIN', status: 'ACTIVE' },
    create: { organizationId: A.org, userId: STAFF.id, role: 'ADMIN', status: 'ACTIVE' },
  });

  ownerA = await resolveUser(await devIdentityProvider.verifyIdToken(`dev:${A.ownerEmail}`));
  staff = await resolveUser(await devIdentityProvider.verifyIdToken(`dev:${STAFF.email}`));
  ctxA = (await resolveTenantContext(ownerA, A.org)).ctx;
  ctxB = (
    await resolveTenantContext(
      await resolveUser(await devIdentityProvider.verifyIdToken(`dev:${B.ownerEmail}`)),
      B.org,
    )
  ).ctx;

  // An AHN session, as the OAuth callback makes one (no profile API configured yet).
  setEnv({ AHN_SUPABASE_URL: undefined, AHN_SUPABASE_PUBLISHABLE_KEY: undefined });
  ({ cookieValue: ahnCookie } = await createAhnSession(
    {
      accessToken: 'ahn-user-token',
      refreshToken: 'ahn-refresh',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      scope: 'openid email',
    } as never,
    {
      userId: AHN_USER,
      email: A.ownerEmail,
      orgId: null,
      orgRole: null,
      app: 'social-square',
      clientId: null,
      sessionId: null,
      aal: 'aal1',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      payload: {},
    },
    3_600_000,
  ));
});

beforeEach(async () => {
  setEnv(enforcing);
  setAhnUsageClient(fakeUsage);
  statuses = {};
  entitlement.mockClear();
  await platformDb.organization.updateMany({
    where: { id: { in: [A.org, B.org] } },
    data: { ahnOrgId: null, ahnLinkedAt: null },
  });
  await platformDb.auditLog.deleteMany({ where: { organizationId: { in: [A.org, B.org] } } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  setAhnUsageClient(undefined);
  setEnv({});
  await platformDb.ahnSession.deleteMany({ where: { platformUserId: AHN_USER } });
  await platformDb.organization.deleteMany({ where: { id: { in: [A.org, B.org] } } });
  await platformDb.user.deleteMany({
    where: { email: { in: [A.ownerEmail, B.ownerEmail, STAFF.email] } },
  });
  await platformDb.$disconnect();
});

async function linkDirectly(org: string) {
  await platformDb.organization.update({
    where: { id: org },
    data: { ahnOrgId: AHN_ORG, ahnLinkedAt: new Date() },
  });
}

describe('the entitlement gate', () => {
  it('never asks AHN about an agency that is not linked', async () => {
    await resolveTenantContext(ownerA, A.org);
    expect(entitlement).not.toHaveBeenCalled();
  });

  it('refuses a linked agency whose subscription lapsed, except where it is fixed', async () => {
    await linkDirectly(A.org);
    statuses[AHN_ORG] = 'locked';

    const refused = await resolveTenantContext(ownerA, A.org).catch((e: unknown) => e);
    expect(isAhnLocked(refused)).toBe(true);
    await expect(
      resolveTenantContext(ownerA, A.org, 'itest', { allowLocked: true }),
    ).resolves.toMatchObject({ organization: { id: A.org } });
    // Staff support locked agencies.
    await expect(resolveTenantContext(staff, A.org)).resolves.toBeDefined();

    // The API: refused on an ordinary route, served on the one that fixes it.
    const cookie = await session(A.ownerEmail);
    const plan = await subscriptionRoute(
      get(`/api/v1/orgs/${A.slug}/billing/subscription`, cookie),
      params({ orgSlug: A.slug }),
    );
    expect(plan.status).toBe(403);
    expect(await plan.json()).toMatchObject({ error: { code: 'PLAN_LIMIT_EXCEEDED' } });

    const link = await ahnLinkRoute(
      get(`/api/v1/orgs/${A.slug}/billing/ahn-link`, cookie),
      params({ orgSlug: A.slug }),
    );
    expect(link.status).toBe(200);
    expect(await link.json()).toMatchObject({
      ahnLink: { ahnOrgId: AHN_ORG, entitlement: { status: 'locked' } },
    });
  });

  it('lets a trial or a paid subscription through, and everything through when not enforced', async () => {
    await linkDirectly(A.org);
    statuses[AHN_ORG] = 'trial';
    await expect(resolveTenantContext(ownerA, A.org)).resolves.toBeDefined();

    statuses[AHN_ORG] = 'locked';
    setEnv({ ...enforcing, AHN_ENFORCE_ENTITLEMENT: undefined });
    await expect(resolveTenantContext(ownerA, A.org)).resolves.toBeDefined();
  });
});

describe('linking', () => {
  function ahnAnswers(rows: Array<{ id: string; name: string; role: string }>) {
    const fetch = vi.fn(async () =>
      Response.json(rows.map((r) => ({ ...r, slug: r.name, is_personal: false }))),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  it('links an organization the Owner administers at AHN, asked of AHN as them', async () => {
    const fetch = ahnAnswers([{ id: AHN_ORG, name: 'Hustle Co', role: 'admin' }]);
    statuses[AHN_ORG] = 'trial';

    const overview = await linkAhnOrganization(ctxA, ahnCookie, AHN_ORG, fingerprint);

    expect(overview).toMatchObject({
      ahnOrgId: AHN_ORG,
      ahnOrgName: 'Hustle Co',
      entitlement: { status: 'trial' },
    });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ahn-user-token');

    const row = await platformDb.organization.findUnique({ where: { id: A.org } });
    expect(row?.ahnOrgId).toBe(AHN_ORG);
    const audit = await platformDb.auditLog.findFirst({
      where: { organizationId: A.org, action: 'organization.ahn_linked' },
    });
    expect(audit).toMatchObject({ actorUserId: A.owner, resourceId: A.org });
  });

  it('refuses an organization they are only a member of', async () => {
    ahnAnswers([{ id: AHN_MEMBER_ORG, name: 'Client', role: 'member' }]);
    await expect(
      linkAhnOrganization(ctxA, ahnCookie, AHN_MEMBER_ORG, fingerprint),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      linkAhnOrganization(ctxA, 'not-a-session', AHN_ORG, fingerprint),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lets one AHN organization pay for one agency only', async () => {
    ahnAnswers([{ id: AHN_ORG, name: 'Hustle Co', role: 'owner' }]);
    await linkAhnOrganization(ctxA, ahnCookie, AHN_ORG, fingerprint);
    await expect(linkAhnOrganization(ctxB, ahnCookie, AHN_ORG, fingerprint)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

describe('unlinking', () => {
  it('is a platform administrator’s, with a reason on the agency’s audit trail', async () => {
    await linkDirectly(A.org);
    await expect(unlinkAhnOrganization(staff, A.org, { reason: 'short' })).rejects.toBeInstanceOf(
      ValidationError,
    );

    await unlinkAhnOrganization(
      staff,
      A.org,
      { reason: 'Ticket 42: moved to invoicing' },
      fingerprint,
    );

    const row = await platformDb.organization.findUnique({ where: { id: A.org } });
    expect(row?.ahnOrgId).toBeNull();
    const audit = await platformDb.auditLog.findFirst({
      where: { organizationId: A.org, action: 'organization.ahn_unlinked' },
    });
    expect(audit).toMatchObject({ actorUserId: STAFF.id, reason: 'Ticket 42: moved to invoicing' });
  });
});
