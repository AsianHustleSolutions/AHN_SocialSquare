import { redirect } from 'next/navigation';
import { selectIdentityProvider } from '@orbit/auth';
import { safeNext, type Entrance } from '@/features/navigation/home';
import { ahnLoginHref } from './ui/sign-in-panel';

export type AhnNotice = 'denied' | 'expired' | 'failed' | 'signed_out';

/**
 * The sign-in pages under AHN SSO (D-131). With nothing to say — no failed
 * attempt, no fresh sign-out — the page is only a doorway: it sends the visitor
 * to AHN, which returns them signed in when their Portal session is valid.
 * Otherwise it stays, and the panel says why.
 */
export function ahnEntrance(
  entrance: Entrance,
  params: { next?: string | string[]; error?: string | string[]; signed_out?: string | string[] },
): { next: string | undefined; notice: AhnNotice | undefined } {
  const next = safeNext(typeof params.next === 'string' ? params.next : undefined) ?? undefined;
  const error = typeof params.error === 'string' ? params.error : undefined;
  const notice: AhnNotice | undefined =
    params.signed_out !== undefined
      ? 'signed_out'
      : error === 'denied' || error === 'expired' || error === 'failed'
        ? error
        : error
          ? 'failed'
          : undefined;

  if (selectIdentityProvider().kind === 'ahn' && notice === undefined) {
    redirect(ahnLoginHref(entrance, next));
  }
  return { next, notice };
}
