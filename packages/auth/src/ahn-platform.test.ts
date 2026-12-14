import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUsageClient } from '@ahn/platform-sdk';
import { resetServerEnvCache } from '@orbit/config';
import {
  ForbiddenError,
  PlanLimitExceededError,
  ProviderUnavailableError,
  ProviderValidationError,
  PublishingTimeoutError,
} from '@orbit/core';

const db = vi.hoisted(() => ({ findUnique: vi.fn() }));
const tokens = vi.hoisted(() => ({ ahnAccessTokenFor: vi.fn() }));

vi.mock('@orbit/db', () => ({ platformDb: { organization: { findUnique: db.findUnique } } }));
vi.mock('./ahn-provider.js', () => tokens);

const {
  AHN_LOCKED_REASON,
  ahnLinkStatus,
  ahnMeterFor,
  assertAhnEntitlement,
  isAhnLocked,
  listMyAhnOrganizations,
  requireLinkableAhnOrganization,
  setAhnUsageClient,
} = await import('./ahn-platform.js');

/**
 * An agency billed through an AHN organization (D-132), against a fake Portal:
 * the real SDK client, with `fetch` answering as the Portal's /api/v1 would.
 */

const KEY = 'ahn_social_square_' + 'ab'.repeat(24);
const ORG = '0190a0b0-0000-7000-8000-000000000001';
const AHN_ORG = '7d3f9a52-1c2b-4e5f-8a9b-0c1d2e3f4a5b';
const key32 = Buffer.alloc(32, 3).toString('base64');

function setEnv(overrides: Record<string, string | undefined> = {}) {
  const base: Record<string, string | undefined> = {
    APP_ENV: 'development',
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    S3_BUCKET: 'b',
    S3_ACCESS_KEY_ID: 'a',
    S3_SECRET_ACCESS_KEY: 's',
    S3_ENDPOINT: undefined,
    CREDENTIAL_ENCRYPTION_KEY: key32,
    STATE_SIGNING_SECRET: key32,
    AHN_PORTAL_URL: 'http://portal.test',
    AHN_USAGE_KEY: KEY,
    AHN_ENFORCE_ENTITLEMENT: 'true',
    AHN_SUPABASE_URL: 'http://platform.test',
    AHN_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    ...overrides,
  };
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetServerEnvCache();
}

type Answer = [number, unknown] | Error;

/** The Portal, answering in order; every request is kept. */
function portal(answers: Answer[]) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected call to ${String(url)}`);
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next[1]), {
      status: next[0],
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof globalThis.fetch;
  setAhnUsageClient(createUsageClient({ portalUrl: 'http://portal.test', apiKey: KEY, fetch }));
  return calls;
}

const entitlement = (status: string) =>
  [
    200,
    {
      org_id: AHN_ORG,
      app: 'social-square',
      known_org: true,
      status,
      source: 'trial',
      valid_until: '2026-12-20T00:00:00Z',
      features: {},
      quotas: status === 'locked' ? {} : { 'x.post': 30 },
    },
  ] as Answer;

const reserved = [
  201,
  {
    ok: true,
    replayed: false,
    reservation_id: 'r-1',
    org_id: AHN_ORG,
    status: 'reserved',
    expires_at: '2026-12-08T00:15:00Z',
    items: [],
  },
] as Answer;
const settled = [200, { ok: true }] as Answer;

beforeEach(() => {
  setEnv();
  db.findUnique.mockReset();
  tokens.ahnAccessTokenFor.mockReset();
});

afterEach(() => {
  setAhnUsageClient(undefined);
  vi.unstubAllGlobals();
});

describe('assertAhnEntitlement', () => {
  it('asks nothing for an agency that is not linked, or when enforcement is off', async () => {
    const calls = portal([]);
    await assertAhnEntitlement({ id: ORG, ahnOrgId: null });
    setEnv({ AHN_ENFORCE_ENTITLEMENT: undefined });
    await assertAhnEntitlement({ id: ORG, ahnOrgId: AHN_ORG });
    expect(calls).toHaveLength(0);
  });

  it('lets a trial, active or grace subscription through', async () => {
    portal([entitlement('trial')]);
    await expect(assertAhnEntitlement({ id: ORG, ahnOrgId: AHN_ORG })).resolves.toBeUndefined();
  });

  it('refuses a locked subscription with an error the pages can recognise', async () => {
    const calls = portal([entitlement('locked')]);
    const error = await assertAhnEntitlement({ id: ORG, ahnOrgId: AHN_ORG }).catch((e) => e);
    expect(error).toBeInstanceOf(PlanLimitExceededError);
    expect(isAhnLocked(error)).toBe(true);
    expect(error.context).toMatchObject({ reason: AHN_LOCKED_REASON, ahnOrgId: AHN_ORG });
    expect(calls[0]?.url).toBe(`http://portal.test/api/v1/entitlements?org_id=${AHN_ORG}`);
  });

  it('lets the agency work when AHN cannot be reached', async () => {
    portal([new TypeError('fetch failed')]);
    await expect(assertAhnEntitlement({ id: ORG, ahnOrgId: AHN_ORG })).resolves.toBeUndefined();
  });
});

describe('ahnLinkStatus', () => {
  it('reports the subscription behind the link, or that AHN did not answer', async () => {
    portal([entitlement('active'), [503, {}]]);
    const linked = { ahnOrgId: AHN_ORG, ahnLinkedAt: new Date('2026-12-01T00:00:00Z') };
    expect(await ahnLinkStatus(linked)).toMatchObject({
      configured: true,
      enforced: true,
      entitlement: { status: 'active', hasAccess: true },
      unreachable: false,
    });
    setAhnUsageClient(undefined);
    portal([[503, {}]]);
    expect(await ahnLinkStatus(linked)).toMatchObject({ entitlement: null, unreachable: true });
  });
});

describe('ahnMeterFor', () => {
  it('counts nothing for an agency that is not linked', async () => {
    portal([]);
    db.findUnique.mockResolvedValue({ ahnOrgId: null });
    expect(await ahnMeterFor(ORG, 'publish:a-1')).toBeUndefined();
  });

  it('reserves before the call and commits after it, keyed by the attempt', async () => {
    const calls = portal([reserved, settled]);
    db.findUnique.mockResolvedValue({ ahnOrgId: AHN_ORG });
    const meter = (await ahnMeterFor(ORG, 'publish:a-1'))!;

    const out = await meter(
      { items: [{ metric: 'x.post', quantity: 1 }], key: 'x.post:0' },
      async (sent) => {
        sent();
        return 't-1';
      },
    );

    expect(out).toBe('t-1');
    expect(calls.map((c) => c.url)).toEqual([
      'http://portal.test/api/v1/usage/reservations',
      'http://portal.test/api/v1/usage/reservations/r-1/commit',
    ]);
    expect(calls[0]?.body).toMatchObject({
      org_id: AHN_ORG,
      items: [{ metric: 'x.post', quantity: 1 }],
      idempotency_key: 'orbit:publish:a-1:x.post:0',
    });
    expect(calls[1]?.body).toEqual({});
  });

  it('counts nothing when X refused the post outright, and everything when the answer was lost', async () => {
    db.findUnique.mockResolvedValue({ ahnOrgId: AHN_ORG });
    const items = [
      { metric: 'x.post', quantity: 1 },
      { metric: 'x.post_link', quantity: 1 },
    ];

    let calls = portal([reserved, settled]);
    let meter = (await ahnMeterFor(ORG, 'publish:a-1'))!;
    await expect(
      meter({ items, key: 'x.post:0' }, async (sent) => {
        sent();
        throw new ProviderValidationError('duplicate', { platform: 'X' });
      }),
    ).rejects.toBeInstanceOf(ProviderValidationError);
    expect(calls[1]).toMatchObject({
      url: 'http://portal.test/api/v1/usage/reservations/r-1/commit',
      body: {
        items: [
          { metric: 'x.post', quantity: 0 },
          { metric: 'x.post_link', quantity: 0 },
        ],
      },
    });

    setAhnUsageClient(undefined);
    calls = portal([reserved, settled]);
    meter = (await ahnMeterFor(ORG, 'publish:a-2'))!;
    await expect(
      meter({ items, key: 'x.post:0' }, async (sent) => {
        sent();
        throw new PublishingTimeoutError('no answer', { platform: 'X' });
      }),
    ).rejects.toBeInstanceOf(PublishingTimeoutError);
    expect(calls[1]).toMatchObject({ url: expect.stringMatching(/\/commit$/), body: {} });
  });

  it('releases when the call failed before it was sent', async () => {
    const calls = portal([reserved, settled]);
    db.findUnique.mockResolvedValue({ ahnOrgId: AHN_ORG });
    const meter = (await ahnMeterFor(ORG, 'publish:a-1'))!;
    await expect(
      meter({ items: [{ metric: 'x.post', quantity: 1 }], key: 'x.post:0' }, async () => {
        throw new Error('upload failed');
      }),
    ).rejects.toThrow('upload failed');
    expect(calls[1]?.url).toBe('http://portal.test/api/v1/usage/reservations/r-1/release');
  });

  it('turns AHN refusals into errors the publishing engine understands', async () => {
    db.findUnique.mockResolvedValue({ ahnOrgId: AHN_ORG });
    const run = vi.fn(async () => 'never');
    const call = { items: [{ metric: 'x.post', quantity: 1 }], key: 'x.post:0' };

    const cases: Array<[Answer, (error: unknown) => void]> = [
      [
        [402, { ok: false, reason: 'quota_exceeded', metric: 'x.post', quota: 30, used: 30 }],
        (e) => {
          expect(e).toBeInstanceOf(PlanLimitExceededError);
          expect((e as PlanLimitExceededError).retryable).toBe(false);
          expect((e as PlanLimitExceededError).context).toMatchObject({
            reason: 'ahn_quota_exceeded',
            metric: 'x.post',
            quota: 30,
          });
        },
      ],
      [
        [402, { ok: false, reason: 'platform_cap', metric: 'x.post_link' }],
        (e) =>
          expect((e as PlanLimitExceededError).context).toMatchObject({
            reason: 'ahn_platform_cap',
          }),
      ],
      [[403, { ok: false, reason: 'no_access' }], (e) => expect(isAhnLocked(e)).toBe(true)],
      [
        [503, { error: 'unavailable' }],
        (e) => {
          expect(e).toBeInstanceOf(ProviderUnavailableError);
          expect((e as ProviderUnavailableError).retryable).toBe(true);
        },
      ],
    ];

    for (const [answer, check] of cases) {
      setAhnUsageClient(undefined);
      portal([answer]);
      const meter = (await ahnMeterFor(ORG, 'publish:a-1'))!;
      check(await meter(call, run).catch((e: unknown) => e));
    }
    expect(run).not.toHaveBeenCalled();
  });
});

describe('the person’s AHN organizations', () => {
  const rows = [
    { id: AHN_ORG, name: 'Hustle Co', slug: 'hustle', is_personal: false, role: 'admin' },
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Me',
      slug: 'me',
      is_personal: true,
      role: 'owner',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Client',
      slug: 'c',
      is_personal: false,
      role: 'member',
    },
  ];

  it('asks AHN as the signed-in person, and marks what they may link', async () => {
    tokens.ahnAccessTokenFor.mockResolvedValue('user-token');
    const fetch = vi.fn(async () => new Response(JSON.stringify(rows), { status: 200 }));
    vi.stubGlobal('fetch', fetch);

    const mine = await listMyAhnOrganizations('cookie');
    expect(mine?.map((o) => [o.name, o.linkable])).toEqual([
      ['Hustle Co', true],
      ['Me', true],
      ['Client', false],
    ]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://platform.test/rest/v1/rpc/my_organizations');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer user-token');
    expect(new Headers(init.headers).get('content-profile')).toBe('platform');
  });

  it('cannot ask without an AHN session, and says so with null', async () => {
    tokens.ahnAccessTokenFor.mockResolvedValue(null);
    expect(await listMyAhnOrganizations('cookie')).toBeNull();
    tokens.ahnAccessTokenFor.mockResolvedValue('expired');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );
    expect(await listMyAhnOrganizations('cookie')).toBeNull();
  });

  it('retries later when AHN fails', async () => {
    tokens.ahnAccessTokenFor.mockResolvedValue('user-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    await expect(listMyAhnOrganizations('cookie')).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it('links only an organization the person owns or administers at AHN', async () => {
    tokens.ahnAccessTokenFor.mockResolvedValue('user-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(rows), { status: 200 })),
    );

    await expect(requireLinkableAhnOrganization('cookie', AHN_ORG)).resolves.toMatchObject({
      name: 'Hustle Co',
    });
    await expect(
      requireLinkableAhnOrganization('cookie', '22222222-2222-4222-8222-222222222222'),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      requireLinkableAhnOrganization('cookie', '33333333-3333-4333-8333-333333333333'),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requireLinkableAhnOrganization('cookie', 'not-a-uuid')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
