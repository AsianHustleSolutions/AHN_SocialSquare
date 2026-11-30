import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  clientApprovalRequired,
  clock,
  isAppError,
  isEditLocked,
  isUserPrincipal,
  publishableVariantStatuses,
  statusAfterDecision,
} from '@orbit/core';
import { allowedTransitions, canTransition } from '@orbit/rbac';
import { directPublishOptions } from '@/features/publishing/direct';
import { Badge, Card, CardBody, PageHeader, PermissionDenied } from '@orbit/ui';
import { pageCan, requirePageContext } from '@/server/page-context';
import { ensureProvidersRegistered } from '@/server/providers';
import { getPost } from '@/features/posts/service';
import { listAccounts } from '@/features/social/service';
import { Composer } from '@/features/posts/ui/composer';
import {
  summariseCapabilities,
  type CapabilitySummary,
} from '@/features/posts/ui/capability-summary';
import { serialisePost } from '@/features/posts/ui/serialise';
import { listApprovalsForPost } from '@/features/approvals/service';
import { ReviewPanel } from '@/features/approvals/ui/review-panel';
import { listTasks } from '@/features/tasks/service';
import { listActivity } from '@/features/activity/service';
import { listPostAnalytics } from '@/features/analytics/service';
import { MetricGrid } from '@/features/analytics/ui/metric-grid';
import { ActivityList } from '@/features/activity/ui/activity-list';
import { listComments } from '@/features/comments/service';
import { CommentThread } from '@/features/comments/ui/comment-thread';
import { listMembers } from '@/features/tenancy/members';
import { TaskPanel } from '@/features/tasks/ui/task-panel';
import { serialiseApprovals } from '@/features/approvals/ui/serialise';
import { getPublishingStatus } from '@/features/publishing/service';
import { AttemptTimeline } from '@/features/publishing/ui/attempt-timeline';
import { ResolvePanel } from '@/features/publishing/ui/resolve-panel';
import { VariantOutcome } from '@/features/publishing/ui/variant-outcome';
import type { VariantPublishState } from '@/features/publishing/ui/status';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Composer' };

interface PageProps {
  params: Promise<{ orgSlug: string; postId: string }>;
}

/**
 * The composer page.
 *
 * Everything the composer needs to decide what to *show* is resolved here, on
 * the server, from the same policy engine the API uses: which transitions are
 * legal for this principal from this status, whether editing is permitted,
 * whether the post is past its edit lock. The composer renders that; it never
 * derives it. Every mutation it fires is checked again server-side.
 */
export default async function ComposerPage({ params }: PageProps) {
  const { orgSlug, postId } = await params;
  const { ctx, organization } = await requirePageContext(orgSlug);

  ensureProvidersRegistered();

  let post;
  try {
    post = await getPost(ctx, postId);
  } catch (error) {
    // A post in another organization is simply not found here — the tenant-scoped
    // client never saw it, so there is nothing to distinguish it from a typo.
    if (isAppError(error) && error.status === 404) notFound();
    throw error;
  }

  const scope = {
    workspaceId: post.workspaceId,
    brandId: post.brandId,
    createdById: post.createdById,
    status: post.status,
    // Read only by the author-may-finish rule (D-106), so the buttons below
    // offer an author their own approve and schedule in an internal workspace.
    requiresClientApproval: post.workspace.requiresClientApproval,
  };

  // Whether this post must go to its client — the workspace and the post
  // together, asked in the one place it is decided.
  const clientGate = clientApprovalRequired({
    workspaceRequiresClientApproval: post.workspace.requiresClientApproval,
    postApprovalRequired: post.approvalRequired,
  });

  if (!pageCan(ctx, 'post:read', scope)) {
    return (
      <main id="main" className="px-4 py-10 sm:px-6">
        <PermissionDenied action="open this post" />
      </main>
    );
  }

  // Only accounts on this post's brand, and only ones that can actually publish.
  const accounts = (await listAccounts(ctx, { brandId: post.brandId })).filter(
    (account) => account.status !== 'DISABLED',
  );

  /**
   * Accounts this post already targets that are no longer connected.
   *
   * Disconnecting soft-deletes the account, so it drops out of the list above,
   * but the post still went out on it. Leaving it out made a published post
   * read as though it had been sent nowhere. It is listed, ticked, and marked;
   * it cannot be chosen again, only removed from a post still being edited.
   */
  const offered = new Set(accounts.map((account) => account.id));
  const noLongerConnected = post.variants
    .filter((variant) => !offered.has(variant.socialAccountId))
    .map((variant) => ({
      id: variant.socialAccountId,
      displayName: variant.socialAccount.displayName,
      handle: variant.socialAccount.handle,
      platform: variant.platform,
      status: variant.socialAccount.status,
      connected: false,
    }));

  // Capability summaries for every platform in play — the accounts on offer plus
  // any already-selected variant, so a summary is never missing for a tab.
  const capabilities: Record<string, CapabilitySummary> = {};
  for (const { platform, accountType } of [
    ...accounts.map((a) => ({ platform: a.platform, accountType: a.accountType })),
    ...post.variants.map((v) => ({ platform: v.platform, accountType: null })),
  ]) {
    const key = `${platform}:${accountType ?? '*'}`;
    if (key in capabilities) continue;
    try {
      capabilities[key] = summariseCapabilities(platform, accountType);
    } catch {
      // A platform with no registered provider yet simply gets no live hints;
      // `/validate` remains the authority either way.
    }
  }

  // Review state. `canDecide` asks the policy engine the same question the
  // decision endpoint will ask, so the buttons match what the server will
  // actually allow — the endpoint still re-checks on its own.
  const history = serialiseApprovals(await listApprovalsForPost(ctx, post.id));
  const pending = history.find((a) => a.state === 'PENDING') ?? null;

  /**
   * Asked the way the decision endpoint asks it.
   *
   * The endpoint does not check a permission by name: it works out where an
   * approval would move the post and asks the state machine whether this
   * principal may make *that* move. This used to look a permission up by name
   * instead, which agreed with the server only as long as nothing but the
   * permission decided — and the author finishing their own internal post
   * (D-106) is decided by more than that, so the button would have been missing
   * for exactly the person the rule exists for.
   */
  const decisionTarget = pending
    ? statusAfterDecision(pending.stage, 'APPROVED', clientGate)
    : null;

  const canDecide =
    decisionTarget !== null && canTransition(ctx, post.status, decisionTarget, scope);

  // One step for an internal workspace: approve the open internal review and
  // schedule it (D-106). Both halves are asked here the way their endpoints
  // will ask them, and both endpoints ask again.
  const approveAndSchedule =
    pending !== null &&
    pending.stage === 'INTERNAL' &&
    decisionTarget === 'APPROVED' &&
    canDecide &&
    canTransition(ctx, 'APPROVED', 'SCHEDULED', { ...scope, status: 'APPROVED' })
      ? { approvalId: pending.id }
      : null;

  // Straight from draft to the calendar, or out now, for the agency's own
  // accounts — no review step (D-127). Asked the way the endpoint will ask it,
  // and the endpoint asks again.
  const direct = directPublishOptions(ctx, {
    status: post.status,
    workspaceId: post.workspaceId,
    brandId: post.brandId,
    createdById: post.createdById,
    requiresClientApproval: post.workspace.requiresClientApproval,
  });

  // Relaying a client's decision is an internal-role act by definition.
  const canDecideOnBehalf =
    canDecide &&
    isUserPrincipal(ctx.principal) &&
    ctx.principal.organizationRole !== 'CLIENT' &&
    pageCan(ctx, 'post:approve_client', { ...scope, intent: 'TRANSITION' });

  // Publishing state, so a failed or parked account is visible on the post
  // itself rather than only in the log.
  const publishing = await getPublishingStatus(ctx, post.id);

  const canResolve = pageCan(ctx, 'post:retry_failed', { ...scope, intent: 'TRANSITION' });

  /**
   * The pipeline and the member list, fetched only when this principal may see
   * them. A Client reaching a post through the agency surface should not learn
   * who works at the agency, and an empty list here is what enforces that
   * alongside the permission check the API makes anyway.
   */
  const canReadTasks = pageCan(ctx, 'task:read', scope);
  const canSeeTeam = pageCan(ctx, 'member:list');
  const canReadAudit = pageCan(ctx, 'audit:read', scope);
  const canReadAnalytics = pageCan(ctx, 'analytics:read', scope);
  const [tasks, members, comments, auditTrail, measured] = await Promise.all([
    canReadTasks ? listTasks(ctx, post.id) : Promise.resolve([]),
    canSeeTeam ? listMembers(ctx) : Promise.resolve([]),
    listComments(ctx, post.id),
    // The same reader as the org-wide feed, narrowed to this post — a second
    // query shaped for "history of one thing" would be a second answer to the
    // same question, free to drift from it.
    canReadAudit
      ? listActivity(ctx, { resourceId: post.id, resourceType: 'Post', limit: 20 })
      : Promise.resolve({ entries: [], nextCursor: null }),
    // The same reader the analytics page uses, narrowed to this post's own
    // window. A published post is the only kind with anything to show, so the
    // range is opened wide rather than guessed at.
    canReadAnalytics && post.publishedAt
      ? listPostAnalytics(ctx, { from: post.publishedAt, to: clock.now() }, { limit: 20 })
      : Promise.resolve([]),
  ]);

  const readings = measured.filter((row) => row.post.id === post.id);

  const team = members.map((member) => ({
    id: member.user.id,
    name: member.user.name,
    email: member.user.email,
  }));

  return (
    <main id="main" className="px-4 py-10 sm:px-6">
      <PageHeader
        eyebrow={organization.name}
        title={post.title ?? 'Untitled post'}
        description={
          post.workspace.requiresClientApproval
            ? 'Write once, adjust per account, then send it for review.'
            : 'Write once, adjust per account, then publish or schedule it.'
        }
      />

      <div className="mt-8">
        <Composer
          orgSlug={orgSlug}
          post={serialisePost(post)}
          accounts={[
            ...accounts.map((a) => ({
              id: a.id,
              displayName: a.displayName,
              handle: a.handle,
              platform: a.platform,
              status: a.status,
              connected: true,
            })),
            ...noLongerConnected,
          ]}
          capabilities={capabilities}
          allowedTransitions={allowedTransitions(ctx, post.status, scope).filter(
            (to) =>
              // Approving internally while the client gate applies is refused
              // by the server with a 409. Offering the button anyway was a
              // click that could only fail; the way on is "Send to client".
              !(post.status === 'INTERNAL_REVIEW' && to === 'APPROVED' && clientGate) &&
              // The agency's own accounts skip review (D-127): where this person
              // can publish or schedule straight from the draft, the review
              // step is not offered beside it.
              !(direct.schedule && to === 'INTERNAL_REVIEW'),
          )}
          canEdit={pageCan(ctx, 'post:update', scope)}
          canDelete={pageCan(ctx, 'post:delete', scope)}
          editLocked={isEditLocked(post.status)}
          workspaceTimezone={post.workspace.timezone}
          canPublishNow={pageCan(ctx, 'post:publish_now', scope)}
          publishableStatuses={publishableVariantStatuses()}
          approveAndSchedule={approveAndSchedule}
          directPublish={direct.schedule ? direct : null}
          members={team}
          canAssign={pageCan(ctx, 'post:assign', scope)}
          canUseAI={pageCan(ctx, 'ai:generate', scope)}
        />
      </div>

      <div className="mt-8">
        <CommentThread
          orgSlug={orgSlug}
          postId={post.id}
          comments={comments.map((comment) => ({
            id: comment.id,
            body: comment.body,
            visibility: comment.visibility,
            mentionedUserIds: comment.mentionedUserIds,
            resolvedAt: comment.resolvedAt?.toISOString() ?? null,
            createdAt: comment.createdAt.toISOString(),
            author: comment.author,
          }))}
          members={team}
          canComment={pageCan(ctx, 'comment:create', scope)}
          canResolve={pageCan(ctx, 'comment:resolve', scope)}
          // A Client has no `comment:read_internal`, which is what keeps agency
          // chatter out of the portal — so they never get the choice either.
          canWriteInternal={pageCan(ctx, 'comment:read_internal', scope)}
        />
      </div>

      {canReadTasks ? (
        <div className="mt-8">
          <TaskPanel
            orgSlug={orgSlug}
            postId={post.id}
            tasks={tasks.map((task) => ({
              id: task.id,
              stage: task.stage,
              state: task.state,
              assigneeId: task.assigneeId,
              dueAt: task.dueAt?.toISOString() ?? null,
              blocking: task.blocking,
              assignee: task.assignee,
            }))}
            members={team}
            canManage={pageCan(ctx, 'task:create', scope)}
            canUpdate={pageCan(ctx, 'task:update', scope)}
          />
        </div>
      ) : null}

      {publishing.variants.some((variant) => variant.status !== 'DRAFT') ? (
        <section className="mt-8 space-y-6" aria-labelledby="publishing-heading">
          <h2 id="publishing-heading" className="text-sm font-semibold text-ink">
            Publishing
          </h2>

          {/* A parked account blocks nothing automatically — it waits for a
              person, so it is put in front of them rather than in a log. */}
          {canResolve
            ? publishing.variants
                .filter((variant) => variant.status === 'NEEDS_REVIEW')
                .map((variant) => (
                  <ResolvePanel
                    key={variant.id}
                    orgSlug={orgSlug}
                    variantId={variant.id}
                    accountName={variant.socialAccount.displayName}
                    lastErrorMessage={readErrorMessage(variant.lastError)}
                  />
                ))
            : null}

          {publishing.variants
            .filter((variant) => variant.status !== 'DRAFT')
            .map((variant) => (
              <div key={variant.id} className="space-y-3">
                {/* Which account, where it went, and the link to it. */}
                <VariantOutcome
                  variant={{
                    platform: variant.platform,
                    status: variant.status as VariantPublishState,
                    externalPostId: variant.externalPostId,
                    externalPermalink: variant.externalPermalink,
                    publishedAt: variant.publishedAt,
                    socialAccount: variant.socialAccount,
                  }}
                  timezone={post.workspace.timezone}
                />
                {variant.jobs[0] ? (
                  <AttemptTimeline
                    attempts={variant.jobs[0].attempts.map((attempt) => ({
                      id: `${variant.id}-${attempt.attemptNumber}`,
                      attemptNumber: attempt.attemptNumber,
                      state: attempt.state,
                      startedAt: attempt.startedAt.toISOString(),
                      finishedAt: attempt.finishedAt?.toISOString() ?? null,
                      durationMs: attempt.durationMs,
                      externalPostId: null,
                      errorCode: attempt.errorCode,
                      errorMessage: attempt.errorMessage,
                      platformMessage: attempt.platformMessage,
                      platformReference: attempt.platformReference,
                      errorRetryable: attempt.errorRetryable,
                      correlationId: '',
                    }))}
                  />
                ) : null}
              </div>
            ))}
        </section>
      ) : null}

      {canReadAnalytics && readings.length > 0 ? (
        <section className="mt-8 space-y-4" aria-labelledby="results-heading">
          <h2 id="results-heading" className="text-sm font-semibold text-ink">
            Results
          </h2>

          {readings.map((row) => (
            <Card key={row.variantId}>
              <CardBody className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{row.platform}</Badge>
                  <span className="text-sm text-ink-secondary">{row.account.displayName}</span>
                </div>

                {row.reading ? (
                  <MetricGrid
                    metrics={row.reading.metrics}
                    availability={row.reading.availability}
                    apiVersion={row.reading.providerApiVersion}
                  />
                ) : (
                  <p className="text-sm text-ink-muted">
                    Not measured yet. Figures arrive within a few hours of publishing.
                  </p>
                )}
              </CardBody>
            </Card>
          ))}
        </section>
      ) : null}

      {canReadAudit && auditTrail.entries.length > 0 ? (
        <section className="mt-8" aria-labelledby="history-heading">
          <h2 id="history-heading" className="mb-2 text-sm font-semibold text-ink">
            History
          </h2>
          <ActivityList
            entries={auditTrail.entries.map((entry) => ({
              ...entry,
              createdAt: entry.createdAt.toISOString(),
            }))}
          />
        </section>
      ) : null}

      <div className="mt-8">
        <ReviewPanel
          orgSlug={orgSlug}
          postId={post.id}
          pending={pending}
          history={history}
          canDecide={canDecide}
          canDecideOnBehalf={canDecideOnBehalf}
        />
      </div>
    </main>
  );
}

/** The stored `lastError` is `{ code, message }`; render only the message. */
function readErrorMessage(value: unknown): string | null {
  if (value && typeof value === 'object' && 'message' in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return null;
}
