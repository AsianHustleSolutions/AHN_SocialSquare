import { Suspense } from 'react';
import { serverEnv } from '@orbit/config';
import { ahnPortalUrl, selectIdentityProvider } from '@orbit/auth';
import {
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Loading,
  PageHeader,
  buttonClassName,
} from '@orbit/ui';
import type { Entrance } from '@/features/navigation/home';
import { SignInForm } from './sign-in-form';
import { GoogleSignInButton } from './google-sign-in-button';

/**
 * Sign in (SRS §6), shared by all three entrances.
 *
 * Which form appears is not a page's decision — it asks
 * `selectIdentityProvider()`, the same function the session endpoint uses to
 * decide what it will accept. That matters: when the two disagree, the symptom
 * is a form that submits successfully into a rejection, and the cause is
 * invisible from the browser. One source of truth removes the failure mode
 * rather than documenting it.
 *
 *  • **Firebase configured** — Google sign-in. The client SDK obtains an ID
 *    token, which is exchanged for the session cookie.
 *  • **Otherwise, outside production** — the development provider, whose token
 *    is `dev:{email}`. Everything after the exchange is identical (**D-004**).
 *
 * ## One mechanism behind three doors
 *
 * The agency, the client portal and platform operations each have their own
 * entrance, with their own wording, so a link sent to a client reads as the
 * client's. **None of them authenticates differently.** They differ in copy and
 * in the `entrance` they pass along, and `entrance` only ever breaks a tie —
 * the role decides which surface somebody lands on.
 *
 * Extracted rather than copied three times because the provider selection, the
 * half-configured Firebase case and the no-password explanation are each the
 * kind of thing that gets fixed in one copy and not the others.
 */

export interface SignInPanelProps {
  entrance: Entrance;
  eyebrow: string;
  title: string;
  /** Who this door is for. Replaces the provider's generic line where given. */
  description?: string | undefined;
  /** Shown under the card — a way across to another entrance. */
  footer?: React.ReactNode;
  /** Passed through AHN sign-in to `/continue`. */
  next?: string | undefined;
  /** `?error=` from a failed AHN sign-in, or `signed_out` after signing out. */
  notice?: 'denied' | 'expired' | 'failed' | 'signed_out' | undefined;
}

const AHN_NOTICES = {
  denied: 'You chose not to let Social Square use your AHN account.',
  expired: 'That sign-in took too long. Please try again.',
  failed: 'Sign-in did not complete. Please try again.',
  signed_out: 'You are signed out of Social Square.',
} as const;

export function ahnLoginHref(entrance: Entrance, next?: string | undefined): string {
  const params = new URLSearchParams({ entrance });
  if (next) params.set('next', next);
  return `/api/v1/auth/ahn/login?${params.toString()}`;
}

export function SignInPanel({
  entrance,
  eyebrow,
  title,
  description,
  footer,
  next,
  notice,
}: SignInPanelProps) {
  const env = serverEnv();
  const provider = selectIdentityProvider();
  if (provider.kind === 'ahn') {
    return (
      <AhnSignIn
        entrance={entrance}
        eyebrow={eyebrow}
        title={title}
        footer={footer}
        next={next}
        notice={notice}
      />
    );
  }

  const firebaseWebConfig =
    provider.kind === 'firebase' &&
    env.NEXT_PUBLIC_FIREBASE_API_KEY &&
    env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
    env.NEXT_PUBLIC_FIREBASE_APP_ID &&
    env.FIREBASE_PROJECT_ID
      ? {
          apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
          authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
          projectId: env.FIREBASE_PROJECT_ID,
          appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
        }
      : undefined;

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={
          description ??
          (provider.kind === 'firebase'
            ? 'Use your Google account. An account is created the first time you sign in.'
            : 'Development sign-in. No password — an account is created the first time an address is used.')
        }
      />

      <Card className="mt-8">
        <CardBody>
          <Suspense fallback={<Loading label="Loading the sign-in form" rows={2} />}>
            {provider.kind === 'firebase' ? (
              firebaseWebConfig ? (
                <GoogleSignInButton config={firebaseWebConfig} entrance={entrance} />
              ) : (
                <MissingWebConfig />
              )
            ) : (
              <SignInForm entrance={entrance} />
            )}
          </Suspense>
        </CardBody>
      </Card>

      {footer ? <div className="mt-6 text-sm text-ink-muted">{footer}</div> : null}

      {provider.kind === 'firebase' ? null : (
        <Card className="mt-4 border-warning/40">
          <CardHeader>
            <CardTitle>Why there is no password</CardTitle>
          </CardHeader>
          <CardBody>
            <p className="text-sm text-ink-muted">
              Social Square stores no password material at all — Firebase owns credentials in
              production, and this is its local stand-in. The provider refuses to run when{' '}
              <span className="font-mono text-xs">APP_ENV=production</span>, so this form cannot
              reach a real deployment.
            </p>
          </CardBody>
        </Card>
      )}
    </main>
  );
}

/**
 * The server is on Firebase but the browser has no way to reach it. Production
 * cannot start in this state — env validation requires the three public keys —
 * so this is reachable only in development, where saying which half is missing
 * is more useful than a button that cannot work.
 */
function MissingWebConfig() {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-ink">Sign-in is half-configured</p>
      <p className="text-sm text-ink-muted">
        The server has Firebase Admin credentials, but{' '}
        <span className="font-mono text-xs">NEXT_PUBLIC_FIREBASE_API_KEY</span>,{' '}
        <span className="font-mono text-xs">NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN</span> and{' '}
        <span className="font-mono text-xs">NEXT_PUBLIC_FIREBASE_APP_ID</span> are not set, so the
        browser cannot obtain a token. Copy them from the Firebase console under Project settings →
        Your apps → Web app.
      </p>
    </div>
  );
}

/**
 * Sign-in with AHN (D-131): Social Square has no form of its own. A signed-out
 * visitor with a valid Portal session never sees this — the page redirects to
 * AHN and back — so it renders only after an error or an explicit sign-out,
 * where bouncing straight back in would be wrong.
 */
function AhnSignIn({
  entrance,
  eyebrow,
  title,
  footer,
  next,
  notice,
}: Pick<SignInPanelProps, 'entrance' | 'eyebrow' | 'title' | 'footer' | 'next' | 'notice'>) {
  const portalUrl = ahnPortalUrl();
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description="Social Square uses your AHN account — the same one as Renwu and the other AHN apps."
      />
      <Card className="mt-8">
        <CardBody>
          <div className="space-y-4">
            {notice ? (
              <p
                role={notice === 'signed_out' ? 'status' : 'alert'}
                data-testid="ahn-notice"
                className="text-sm text-ink-muted"
              >
                {AHN_NOTICES[notice]}
              </p>
            ) : null}
            <a
              href={ahnLoginHref(entrance, next)}
              data-testid="ahn-sign-in"
              className={buttonClassName({ className: 'w-full' })}
            >
              Sign in with AHN
            </a>
            {notice === 'signed_out' && portalUrl ? (
              <p className="text-sm text-ink-muted">
                Still signed in to other AHN apps?{' '}
                <a href={portalUrl} className="font-medium text-accent hover:underline">
                  Sign out of everything in the AHN Portal
                </a>
                .
              </p>
            ) : null}
          </div>
        </CardBody>
      </Card>
      {footer ? <div className="mt-6 text-sm text-ink-muted">{footer}</div> : null}
    </main>
  );
}
