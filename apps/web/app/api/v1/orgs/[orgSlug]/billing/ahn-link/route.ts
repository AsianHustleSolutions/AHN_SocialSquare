import { SESSION_COOKIE_NAME } from '@orbit/auth';
import { can } from '@orbit/rbac';
import { jsonOk } from '@/server/api-response';
import { readJsonBody, withAuth } from '@/server/with-auth';
import { requestFingerprint } from '@/server/audit';
import {
  ahnLinkSchema,
  getAhnLinkOverview,
  linkAhnOrganization,
} from '@/features/billing/ahn-link';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { orgSlug: string };

/**
 * The AHN organization this agency is billed through (D-132), and its Social
 * Square subscription. Served to a locked agency too: this is how it is fixed.
 *
 * `billing:read` (Owners and Admins) to see it; the Owner (`billing:manage`)
 * also gets the AHN organizations they could link, asked of AHN as them.
 */
export const GET = withAuth<Params>(
  {
    permission: 'billing:read',
    allowLocked: true,
    name: 'GET /api/v1/orgs/{orgSlug}/billing/ahn-link',
  },
  async ({ request, ctx }) =>
    jsonOk({
      ahnLink: await getAhnLinkOverview(ctx, request.cookies.get(SESSION_COOKIE_NAME)?.value, {
        withChoices: can(ctx, 'billing:manage'),
      }),
    }),
);

/**
 * Link the agency to an AHN organization — or move it to another. Body
 * `{ ahnOrgId }` only. The Owner must be an owner or admin of that
 * organization at AHN, which is asked of AHN with their own session.
 */
export const PUT = withAuth<Params>(
  {
    permission: 'billing:manage',
    allowLocked: true,
    name: 'PUT /api/v1/orgs/{orgSlug}/billing/ahn-link',
  },
  async ({ request, ctx }) => {
    const input = await readJsonBody(request, ahnLinkSchema);
    const ahnLink = await linkAhnOrganization(
      ctx,
      request.cookies.get(SESSION_COOKIE_NAME)?.value,
      input.ahnOrgId,
      requestFingerprint(request),
    );
    return jsonOk({ ahnLink });
  },
);
