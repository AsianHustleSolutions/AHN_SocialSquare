import type { Platform } from '@orbit/core';

/**
 * Platforms that are never read on the worker's own schedule.
 *
 * X bills every read per resource, so a sweep that looks at its posts or its
 * account every hour costs money whether anyone is looking or not. X is
 * **post-only** unless a person asks: the analytics and health sweeps leave it
 * out, and a failed publish does not trigger a health probe for it.
 *
 * Two reads remain, both deliberate. A read a person asks for ("Refresh now",
 * "Check now") reaches X as before. And a publish whose outcome is unknown is
 * still reconciled against X's timeline before any retry, because a blind retry
 * could double-post (`capabilities.publishing.reconcilable`).
 */
export const AUTOMATIC_READ_EXCLUDED = ['X'] as const satisfies readonly Platform[];

/** True when the platform may be read only because a person clicked. */
export function isManualReadOnly(platform: Platform): boolean {
  return (AUTOMATIC_READ_EXCLUDED as readonly Platform[]).includes(platform);
}
