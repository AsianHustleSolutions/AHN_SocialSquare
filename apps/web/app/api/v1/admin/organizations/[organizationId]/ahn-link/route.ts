import { currentCorrelationId } from '@orbit/observability';
import { jsonOk } from '@/server/api-response';
import { readJsonBody } from '@/server/with-auth';
import { withPlatformAdmin } from '@/server/with-platform-admin';
import { requestFingerprint } from '@/server/audit';
import { PROTECTED_ADMIN_FIELDS } from '@/features/admin/contracts';
import { ahnUnlinkSchema, unlinkAhnOrganization } from '@/features/billing/ahn-link';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { organizationId: string };

/**
 * Remove an agency's link to its AHN organization (D-132). Body `{ reason }`,
 * kept on the agency's audit trail. The agency goes back to its Social Square
 * plan (D-116): nothing it does is checked against AHN or counted any more.
 */
export const DELETE = withPlatformAdmin<Params>(
  {
    permission: 'admin:change_plan',
    name: 'DELETE /api/v1/admin/organizations/{organizationId}/ahn-link',
  },
  async ({ request, params, admin }) => {
    const input = await readJsonBody(request, ahnUnlinkSchema, {
      alsoForbid: [...PROTECTED_ADMIN_FIELDS, 'ahnOrgId'],
    });
    const correlationId = currentCorrelationId();
    const result = await unlinkAhnOrganization(admin, params.organizationId, input, {
      ...requestFingerprint(request),
      ...(correlationId ? { correlationId } : {}),
    });
    return jsonOk({ ahnLink: result });
  },
);
