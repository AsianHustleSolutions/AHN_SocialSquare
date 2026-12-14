import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE_NAME, ahnPortalUrl } from '@orbit/auth';
import { Alert, PageHeader, buttonClassName } from '@orbit/ui';
import { pageCan, requirePageContext } from '@/server/page-context';
import { getAhnLinkOverview, toAhnLinkView } from '@/features/billing/ahn-link';
import { AhnLinkPanel } from '@/features/billing/ui/ahn-link';
import { SignOutButton } from '@/features/auth/ui/sign-out-button';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Subscription not active' };

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

/**
 * Where an agency whose AHN subscription has lapsed is sent (D-132).
 *
 * Outside the organization layout on purpose: that layout refuses a locked
 * agency, and would send it straight back here. Everybody in the agency sees
 * why; the Owner also gets the link panel, to renew in the AHN Portal or move
 * the agency to an AHN organization whose subscription is in force.
 */
export default async function SubscriptionLockedPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const { ctx, organization } = await requirePageContext(orgSlug, { allowLocked: true });

  const canManage = pageCan(ctx, 'billing:manage');
  const ahnLink = await getAhnLinkOverview(ctx, (await cookies()).get(SESSION_COOKIE_NAME)?.value, {
    withChoices: canManage,
  });
  // Renewed (or never locked): back to work.
  if (!ahnLink.ahnOrgId || !ahnLink.enforced || ahnLink.entitlement?.hasAccess !== false) {
    redirect(`/orgs/${encodeURIComponent(organization.slug)}/dashboard`);
  }

  const portalUrl = ahnPortalUrl();

  return (
    <main id="main" className="mx-auto max-w-2xl space-y-6 px-4 py-10 sm:px-6">
      <PageHeader
        eyebrow={organization.name}
        title="This agency’s subscription is not active"
        description="Social Square is paid for through AHN. Until the subscription is renewed, nobody in this agency can use it — scheduled posts wait, and nothing is lost."
      />

      {canManage ? (
        <AhnLinkPanel
          orgSlug={orgSlug}
          view={toAhnLinkView(ahnLink)}
          canManage
          portalUrl={portalUrl}
        />
      ) : (
        <Alert tone="info" title="Ask the agency owner">
          The owner of {organization.name} can renew the subscription in the AHN Portal.
        </Alert>
      )}

      <div className="flex flex-wrap gap-3">
        {portalUrl ? (
          <a className={buttonClassName({ size: 'sm' })} href={`${portalUrl}/billing`}>
            Open the AHN Portal
          </a>
        ) : null}
        <Link className={buttonClassName({ variant: 'secondary', size: 'sm' })} href="/orgs">
          Your other organizations
        </Link>
        <SignOutButton appearance="link" />
      </div>
    </main>
  );
}
