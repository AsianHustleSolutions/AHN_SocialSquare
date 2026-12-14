'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Field,
  Select,
  buttonClassName,
  useToast,
} from '@orbit/ui';
import { ApiError, apiRequest } from '@/features/posts/ui/api';

/**
 * Billing through AHN (D-132): which AHN organization pays for this agency,
 * whether its Social Square subscription is in force, and — for the Owner —
 * linking the agency to one of their AHN organizations.
 *
 * Everything shown is decided on the server; the API checks the Owner, and asks
 * AHN whether they really own or administer the organization, again.
 */

export interface AhnLinkView {
  ahnOrgId: string | null;
  ahnOrgName: string | null;
  linkedAt: string | null;
  enforced: boolean;
  unreachable: boolean;
  entitlement: { status: string; hasAccess: boolean; validUntil: string | null } | null;
  choices: Array<{ id: string; name: string; role: string; linkable: boolean }> | null;
}

const STATUS_LABEL: Record<string, string> = {
  trial: 'Trial',
  active: 'Active',
  grace: 'Payment overdue',
  locked: 'Not active',
};

const STATUS_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  trial: 'neutral',
  active: 'success',
  grace: 'warning',
  locked: 'danger',
};

export function AhnLinkPanel({
  orgSlug,
  view,
  canManage,
  portalUrl,
}: {
  orgSlug: string;
  view: AhnLinkView;
  canManage: boolean;
  portalUrl: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const linkable = (view.choices ?? []).filter((c) => c.linkable && c.id !== view.ahnOrgId);
  const [choice, setChoice] = React.useState(linkable[0]?.id ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function link() {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/orgs/${encodeURIComponent(orgSlug)}/billing/ahn-link`, {
        method: 'PUT',
        body: JSON.stringify({ ahnOrgId: choice }),
      });
      toast.show('Agency linked to the AHN organization.');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The agency could not be linked.');
    } finally {
      setBusy(false);
    }
  }

  const status = view.entitlement?.status;
  const until = view.entitlement?.validUntil
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(
        new Date(view.entitlement.validUntil),
      )
    : null;

  return (
    <Card data-testid="ahn-link">
      <CardBody className="space-y-4">
        {view.ahnOrgId ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm text-ink-secondary">
                Billed through the AHN organization{' '}
                <span className="font-medium text-ink">
                  {view.ahnOrgName ?? `…${view.ahnOrgId.slice(-6)}`}
                </span>
              </p>
              {status ? (
                <Badge tone={STATUS_TONE[status] ?? 'neutral'} data-testid="ahn-status">
                  {STATUS_LABEL[status] ?? status}
                </Badge>
              ) : null}
            </div>
            {until && status !== 'locked' ? (
              <p className="text-sm text-ink-muted">
                {status === 'trial' ? 'Trial ends' : 'Paid until'} {until}.
              </p>
            ) : null}
            {view.unreachable ? (
              <p className="text-sm text-ink-muted">AHN could not be reached just now.</p>
            ) : null}
            {status === 'locked' ? (
              <Alert tone="warning" title="The Social Square subscription is not active">
                {view.enforced
                  ? 'Nobody in this agency can use Social Square until it is renewed.'
                  : 'Renew it in the AHN Portal to keep using Social Square.'}
              </Alert>
            ) : null}
            <p className="text-sm text-ink-muted">
              Posts to X count against this organization’s monthly allowance on AHN.
            </p>
            {portalUrl ? (
              <a
                className={buttonClassName({ variant: 'secondary', size: 'sm' })}
                href={`${portalUrl}/billing`}
                target="_blank"
                rel="noreferrer"
              >
                Manage the subscription in the AHN Portal
              </a>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink-secondary">
            This agency is not billed through AHN yet: it uses the Social Square plan below.
            {canManage ? '' : ' The owner can link it to an AHN organization.'}
          </p>
        )}

        {canManage ? (
          view.choices === null ? (
            <p className="text-sm text-ink-muted">
              Sign out and back in through AHN to choose an AHN organization.
            </p>
          ) : linkable.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {view.ahnOrgId
                ? 'You own or administer no other AHN organization to move this agency to.'
                : 'You do not own or administer an AHN organization. Create one in the AHN Portal first.'}
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <Field
                label={view.ahnOrgId ? 'Move to another AHN organization' : 'AHN organization'}
                htmlFor="ahn-org"
              >
                <Select
                  id="ahn-org"
                  value={choice}
                  disabled={busy}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  {linkable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.role})
                    </option>
                  ))}
                </Select>
              </Field>
              <Button size="sm" onClick={link} disabled={busy || !choice}>
                {view.ahnOrgId ? 'Move' : 'Link'}
              </Button>
            </div>
          )
        ) : null}

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
