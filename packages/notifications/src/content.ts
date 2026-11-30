import { PLATFORM_LABELS, type Platform } from '@orbit/core';
import type { NotificationEvent } from './types.js';

/**
 * The words a person actually reads (SRS §22).
 *
 * Two rules hold throughout:
 *
 *  • **Say what to do, not just what happened.** The reader's next question is
 *    always "so what do I do?", and a notification that does not answer it is a
 *    notification they will learn to skim past.
 *  • **No counts, no live figures.** Everything here is true at the moment of
 *    writing and read hours later. "3 posts affected" ages badly; the page it
 *    links to shows the real number.
 *
 * Nothing here touches the database, so the copy is unit-testable and the same
 * sentence is produced whichever process raised the event.
 */

export interface NotificationContent {
  title: string;
  body: string;
}

export function notificationContent(event: NotificationEvent): NotificationContent {
  switch (event.type) {
    case 'social_account.needs_reconnect':
      return {
        title: `${accountLabel(event.accountName, event.platform)} needs reconnecting`,
        body:
          (event.reason ?? 'The connection to this account is no longer valid.') +
          ' Posts scheduled for it will not publish until someone reconnects it.',
      };

    case 'social_account.reconnected':
      return {
        title: `${accountLabel(event.accountName, event.platform)} is connected again`,
        body: 'Scheduled posts for this account will publish as normal.',
      };

    case 'post.approval_requested':
      return {
        title:
          event.stage === 'CLIENT'
            ? `${event.postTitle} is with the client`
            : `${event.postTitle} needs your review`,
        body:
          event.stage === 'CLIENT'
            ? 'It is waiting on client approval before it can be scheduled.'
            : 'Review it and either approve it or ask for changes.',
      };

    case 'post.changes_requested':
      return {
        // Who asked matters: the client saying no is not the same event as a
        // colleague marking up a draft, and the old wording said neither.
        title: `${decider(event.fromClient, event.by)} asked for changes on ${event.postTitle}`,
        body: event.note
          ? `“${truncate(event.note, 160)}” — open the post to make the changes.`
          : 'Open the post to see what needs changing.',
      };

    case 'publishing.failed': {
      // The specific reason, when there is one the summary does not already
      // say. "The platform rejected the content" is true and useless next to
      // "The caption is over 2,200 characters".
      const detail = event.detail?.trim();
      const reason =
        detail && detail !== event.summary.trim() ? ` Reason: ${truncate(detail, 500)}` : '';
      return {
        title: `${event.postTitle} did not publish to ${accountLabel(event.accountName, event.platform)}`,
        body: `${event.summary}${reason} Open the publishing log to see what to do next.`,
      };
    }

    case 'publishing.published': {
      const links = event.live.map((link) => {
        const name = accountLabel(link.accountName, link.platform);
        return link.permalink ? `${name}: ${link.permalink}` : name;
      });
      return {
        title: event.partial
          ? `${event.postTitle} went out on some of its accounts`
          : `${event.postTitle} is live`,
        body:
          `Live on ${links.join(' · ')}.` +
          (event.partial ? ' The others did not go out — open the publishing log to see why.' : ''),
      };
    }

    case 'post.canceled':
      return {
        title: `${event.postTitle} was canceled`,
        body: `${event.by ? `${event.by} canceled it` : 'It was canceled'} before it went out, so it will not be published.`,
      };

    case 'post.unscheduled':
      return {
        title: `${event.postTitle} was taken off the schedule`,
        body: `${event.by ? `${event.by} moved it` : 'It was moved'} back to draft. It needs approving again before it can be scheduled.`,
      };

    case 'publishing.needs_review':
      return {
        title: `Check whether ${event.postTitle} went out on ${accountLabel(event.accountName, event.platform)}`,
        // Deliberately not "it failed": we do not know, and saying so is the
        // whole point of parking it (decision D-027).
        body:
          'We could not confirm whether this published, so we stopped rather than risk posting ' +
          'it twice. Someone needs to look and record what they find.',
      };

    /**
     * Written for a client, so it is written in their terms.
     *
     * No staff name, no mention of the internal rounds it went through, and
     * nothing about the agency's own process — the agency speaks to its clients
     * as one voice. There is no field on this event carrying any of that, so
     * the copy could not leak it even by mistake.
     */
    case 'post.client_review_requested':
      return {
        title: `${event.postTitle} is ready for your review`,
        body: 'Have a look and either approve it or ask for changes.',
      };

    case 'post.approved':
      return {
        title: `${event.postTitle} was approved`,
        body: event.fromClient
          ? `${decider(true, event.by)} approved it. It can be scheduled now.`
          : `${decider(false, event.by)} approved it.`,
      };

    case 'message.received':
      return {
        title: `New message for ${accountLabel(event.accountName, event.platform)}`,
        body: 'Someone is waiting for a reply. Open the conversation to answer it.',
      };

    case 'message.needs_human':
      return {
        title: `A customer of ${accountLabel(event.accountName, event.platform)} needs a person`,
        body: `The AI assistant handed this conversation over (${event.reason}). Reply as soon as you can.`,
      };

    default: {
      const exhaustive: never = event;
      throw new Error(`Unhandled notification event: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/**
 * An account as a person should read it: `Instagram (Acme Bakery)` (D-129,
 * added 2026-11-30).
 *
 * The platform first, because it is the half the account name cannot supply —
 * an agency names a client's Page, Instagram and Threads alike — and the half
 * that survives a subject line cut short on a phone. Just the name when the
 * producer did not know the platform.
 */
export function accountLabel(accountName: string, platform: Platform | null | undefined): string {
  if (!platform) return accountName;
  const label = PLATFORM_LABELS[platform] ?? platform;
  return accountName.trim().toLowerCase() === label.toLowerCase()
    ? label
    : `${label} (${accountName})`;
}

/**
 * How to refer to whoever made a review decision, for an agency reader.
 *
 * The name is tagged `(client)` rather than left bare, because an agency with
 * several clients reads these out of context and "Linh asked for changes" does
 * not say whether that is a colleague or the person paying.
 *
 * Falls back to the side rather than to a name. A decider can genuinely be
 * unnameable: `decidedById` is `SetNull` on user deletion, and a client
 * decision recorded by staff on the client's behalf deliberately passes no name
 * at all — naming the staff member there would report them *as* the client.
 */
function decider(fromClient: boolean, by: string | null | undefined): string {
  if (fromClient) return by ? `${by} (client)` : 'The client';
  return by ?? 'A reviewer';
}

/** Keeps a quoted note to one readable line without cutting mid-word. */
function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
