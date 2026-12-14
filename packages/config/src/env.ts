import { z } from 'zod';
import { loadRootEnv } from './load-env.js';

/**
 * Environment configuration (SRS §45).
 *
 * Validated once, lazily, on first access. A missing or malformed value throws
 * with every problem listed at once — the deploy fails, not the first request
 * that happens to need the value.
 *
 * Secrets are never logged. `describeEnv()` exists for the health endpoint and
 * reports presence only, never values.
 */

const base64Key = (bytes: number) =>
  z
    .string()
    .min(1)
    .refine(
      (v) => {
        try {
          return Buffer.from(v, 'base64').length === bytes;
        } catch {
          return false;
        }
      },
      { message: `must be ${bytes} bytes, base64-encoded` },
    );

const optionalUrl = z
  .string()
  .url()
  .optional()
  .or(z.literal('').transform(() => undefined));

/**
 * Optional, and an empty value means unset.
 *
 * `KEY=` in a `.env` file reads as "not configured" to everyone who writes one,
 * and several things here branch on presence — `selectIdentityProvider()` picks
 * Firebase the moment `FIREBASE_PROJECT_ID` has a value. Without this, blanking
 * a key to turn a feature off is a validation error instead, which pushes people
 * toward deleting lines and losing the documentation that came with them.
 */
const optionalString = z
  .string()
  .min(1)
  .optional()
  .or(z.literal('').transform(() => undefined));

/**
 * An on/off switch read from the environment.
 *
 * Not `z.coerce.boolean()`: that is `Boolean(value)`, under which the string
 * `"false"` is true — so a flag somebody switched off would stay on.
 *
 * Case and surrounding whitespace are ignored. Every process validates its
 * environment at boot, so `True` typed into a dashboard used to stop the
 * worker from starting at all — every queued post waiting on a capital letter.
 * Anything that is not a recognisable on/off value is still refused.
 */
const flag = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z
    .enum(['true', 'false', '1', '0', ''])
    .optional()
    .transform((value) => value === 'true' || value === '1'),
);

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  APP_URL: z.string().url().default('http://localhost:3000'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),

  // ── Data ──────────────────────────────────────────────────────────────────
  DATABASE_URL: z.string().url(),
  DIRECT_URL: z.string().url().optional(),
  /**
   * This process's database pool, in place of `connection_limit` in
   * `DATABASE_URL` — which holds the password, so it is not the place to tune.
   *
   * Set it on the **worker** (10 is plenty): Supabase's pooled URL carries
   * `connection_limit=1`, right for a Vercel function and far too small for a
   * process running eight publishes at once beside every sweep. With one
   * connection, queries timed out waiting for it (P2024) and publishes stuck
   * in "Publishing" with no attempt made (2026-11-23). Leave it unset on
   * Vercel, where one per function is the point.
   */
  DATABASE_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).optional(),
  REDIS_URL: z.string().url(),

  // ── Worker (docs/ARCHITECTURE.md §5) ──────────────────────────────────────
  /**
   * Liveness and metrics port for the worker container. The worker has no
   * other HTTP surface; this is not routed publicly.
   */
  /**
   * Injected by the platform — Railway, Heroku, Fly and friends all set it and
   * then probe it.
   *
   * Nothing read it, and the worker bound a hardcoded 3100, so the platform's
   * health check hit a closed port and killed the container. Resolved by
   * `workerHealthPort` below rather than here, because the precedence between
   * this and `WORKER_HEALTH_PORT` is a decision worth writing down once.
   */
  PORT: z.coerce.number().int().positive().optional(),

  /**
   * An explicit override. Left without a default so "unset" stays
   * distinguishable from "set to 3100" — the fallback lives in
   * `workerHealthPort`.
   */
  WORKER_HEALTH_PORT: z.coerce.number().int().positive().optional(),

  /**
   * Publish jobs the worker runs at once. Unset keeps the queue's default (8).
   * Lower it on a small container: each publish holds a connection and, for
   * platforms that take a file in one request, the file itself.
   */
  WORKER_PUBLISH_CONCURRENCY: z.coerce.number().int().min(1).max(32).optional(),

  /**
   * The largest file the worker will hold in memory whole, in megabytes, for
   * platforms that take the bytes in one request (Pinterest video, LinkedIn
   * images). YouTube and TikTok upload in chunks and are not bound by it. A
   * larger file fails its publish with a sentence instead of the worker
   * running out of memory and dying with every job it held.
   */
  WORKER_MAX_IN_MEMORY_MEDIA_MB: z.coerce.number().int().min(1).max(4096).default(150),

  // ── Storage (SRS §17) ─────────────────────────────────────────────────────
  S3_REGION: z.string().min(1).default('eu-west-1'),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  /** A Railway bucket in production (D-118), MinIO locally, unset for AWS. */
  S3_ENDPOINT: optionalUrl,
  /**
   * A `flag`, not `z.coerce.boolean()`: coercion turned the string "false"
   * into `true`, so writing `S3_FORCE_PATH_STYLE=false` switched it on.
   */
  S3_FORCE_PATH_STYLE: flag,
  S3_PUBLIC_BASE_URL: optionalUrl,

  // ── Encryption (SRS §6) ───────────────────────────────────────────────────
  CREDENTIAL_ENCRYPTION_KEY: base64Key(32),
  CREDENTIAL_ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  STATE_SIGNING_SECRET: base64Key(32),

  // ── AHN SSO (AHN Ecosystem scope §10.1) — the identity provider once set ───
  /**
   * The AHN platform's auth server (Supabase Auth, OAuth 2.1). When `AHN_ISSUER`
   * has a value, AHN is the only way to sign in — `selectIdentityProvider()`
   * prefers it over Firebase and the development provider — and production
   * refuses to start without it (docs/DECISIONS.md D-131).
   */
  AHN_ISSUER: optionalUrl,
  AHN_CLIENT_ID: optionalString,
  AHN_CLIENT_SECRET: optionalString,
  /** Where people manage their AHN account, and sign out of every AHN app. */
  AHN_PORTAL_URL: optionalUrl,
  /** The platform's data API, for the name and avatar on the AHN profile. */
  AHN_SUPABASE_URL: optionalUrl,
  AHN_SUPABASE_PUBLISHABLE_KEY: optionalString,
  /**
   * How long a session is trusted before it is checked against AHN again.
   * Bounds how long a Portal sign-out or a revoked app takes to reach Social
   * Square. 0 checks on every request.
   */
  AHN_SESSION_CHECK_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /**
   * Signs the platform events AHN sends to `/api/v1/platform/events` (profile
   * changes, deleted accounts). Unset: the endpoint answers 404 and AHN retries
   * until an admin notices. `_PREVIOUS` is accepted too, during a rotation.
   */
  AHN_WEBHOOK_SECRET: optionalString,
  AHN_WEBHOOK_SECRET_PREVIOUS: optionalString,
  /**
   * Social Square's app API key for AHN's usage and entitlement API (P-048,
   * D-132), from AHN staff (Portal → Admin → Apps). With it, X calls made for
   * an agency linked to an AHN organization are counted against that
   * organization's monthly quota, and refused past it. Unset: nothing is
   * counted, and no agency is checked against AHN.
   */
  AHN_USAGE_KEY: optionalString.refine(
    (value) => value === undefined || /^ahn_[a-z0-9_]+_[0-9a-f]{48}$/.test(value),
    'must be an AHN app API key (ahn_<app>_<48 hex characters>)',
  ),
  /**
   * Lock an agency linked to an AHN organization whose Social Square
   * subscription has lapsed (AHN scope §10.4, D-132). Off by default, so the
   * link and the metering can be rolled out before anybody can be locked out.
   * Needs AHN_USAGE_KEY and AHN_PORTAL_URL.
   */
  AHN_ENFORCE_ENTITLEMENT: flag,

  // ── Firebase Admin (SRS §51) — server only, never sent to the browser ──────
  FIREBASE_PROJECT_ID: optionalString,
  FIREBASE_CLIENT_EMAIL: z
    .string()
    .email()
    .optional()
    .or(z.literal('').transform(() => undefined)),
  /**
   * The service-account key, with its `\n` escapes restored.
   *
   * The refinement catches one specific, recurring paste error. The key is
   * copied out of the service-account JSON, and the trailing `",` comes with
   * it; because the value then does not end in a quote, `parseDotenv` treats it
   * as unquoted and never unescapes the newlines. What reaches OpenSSL is a
   * single line of text, and it answers `DECODER routines::unsupported` —
   * accurate, and useless for finding the cause.
   *
   * A dummy like `'key'` is left alone: only a value that is *trying* to be a
   * PEM is held to looking like one.
   */
  FIREBASE_PRIVATE_KEY: optionalString
    .transform((v) => v?.replace(/\\n/g, '\n'))
    .refine((v) => !v?.includes('BEGIN PRIVATE KEY') || /-----END PRIVATE KEY-----\s*$/.test(v), {
      message:
        'looks like a PEM key but does not end with the END line — check for a trailing comma or quote copied from the service-account JSON, and wrap the whole value in double quotes',
    }),
  FIREBASE_AUTH_EMULATOR_HOST: optionalString,

  /**
   * Firebase Web App config — public by design, and reaching the browser is the
   * point: it is what lets the client SDK obtain an ID token to exchange for a
   * session. The API key identifies the project, it does not authorize anything;
   * what protects the project is its Auth configuration.
   *
   * `projectId` is not repeated here — `FIREBASE_PROJECT_ID` is the same value
   * and equally public.
   */
  NEXT_PUBLIC_FIREBASE_API_KEY: optionalString,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: optionalString,
  NEXT_PUBLIC_FIREBASE_APP_ID: optionalString,

  // ── Social providers (SRS §7) ─────────────────────────────────────────────
  FACEBOOK_APP_ID: optionalString,
  FACEBOOK_APP_SECRET: optionalString,
  /**
   * The Graph API version every provider call is made against.
   *
   * v25.0 (released 2026-02-18). Meta keeps a version alive for roughly two
   * years and v21.0 was within months of expiry; more to the point, Insights
   * **metric names change between versions**, so pinning this before the
   * analytics work begins is what stops the rollup being written twice
   * (docs/SOCIAL_PROVIDERS.md §3).
   *
   * Nothing in the publishing path changed across v22–v25: `/feed`, `/photos`,
   * `/me/accounts`, `/debug_token`, `/oauth/access_token`, `/media` and
   * `/media_publish` are untouched by those changelogs. The breaking changes in
   * that range are Marketing API, Live Video, and Certificate Transparency —
   * none of which this product calls.
   */
  FACEBOOK_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default('v25.0'),
  FACEBOOK_WEBHOOK_VERIFY_TOKEN: optionalString,

  /**
   * Private messages on Facebook Pages and Instagram (**D-107**). Off unless set.
   *
   * Switching it on does three things at once, which is why it is one switch:
   * the connect flow asks for the messaging permissions, connected accounts are
   * subscribed to message webhooks, and the inbox shows a Messages tab.
   *
   * **Off by default because asking for a permission the Meta app has not been
   * given breaks connecting altogether.** Meta answers an unknown scope with
   * "Invalid Scopes" and the whole dialog fails — publishing included. Turn it
   * on after `pages_messaging`, `pages_manage_metadata` and
   * `instagram_business_manage_messages` have been added to the app, and set it
   * identically on the web app and the worker.
   */
  META_MESSAGING_ENABLED: flag,
  /**
   * Replies up to seven days after the person's last message, instead of one
   * (**D-107**). Meta grants the Human Agent permission separately, through App
   * Review; until it has, a tagged reply is refused, so leave this off.
   */
  META_HUMAN_AGENT_ENABLED: flag,

  /**
   * Facebook Login for Business configuration id.
   *
   * Public, like the Firebase web keys — it names a consent configuration, it
   * grants nothing. Its presence is what switches the connect flow from a
   * full-page redirect to the JavaScript SDK's popup; absent, the redirect
   * flow is used, which is also what reconnection always uses.
   */
  NEXT_PUBLIC_FACEBOOK_CONFIG_ID: optionalString,

  /**
   * Business Login for Instagram — a *second* Meta app.
   *
   * Meta permits one API setup per app: an app configured for "Instagram Login"
   * cannot also serve "Facebook Login". So these are not the Facebook app's
   * credentials under another name, and the two flows cannot share one app no
   * matter how similar they look.
   *
   * Absent means the username login is simply not offered; the Page-linked flow
   * is unaffected.
   */
  INSTAGRAM_APP_ID: optionalString,
  INSTAGRAM_APP_SECRET: optionalString,

  /**
   * ── TikTok (SRS §7) ──────────────────────────────────────────────────────
   *
   * A TikTok app is entirely separate from any Meta app: its own portal, its
   * own review, its own key pair. Absent means TikTok is not offered at all.
   *
   * **Until TikTok audits the app, every post it makes is private**, whatever
   * privacy level the creator chooses — the same class of blocker as Meta's App
   * Review, and worth knowing before anyone schedules a campaign.
   */
  TIKTOK_CLIENT_KEY: optionalString,
  TIKTOK_CLIENT_SECRET: optionalString,

  /**
   * ── Threads (SRS §7) ─────────────────────────────────────────────────────
   *
   * Meta's, and **not** the Facebook app's credentials. A Threads app issues
   * two id/secret pairs and these endpoints want the Threads one; using the
   * other fails authentication in a way that reads like a dead token.
   *
   * Absent means Threads is not offered at all.
   */
  THREADS_APP_ID: optionalString,
  THREADS_APP_SECRET: optionalString,
  /**
   * Threads publishing a long caption as a thread of replies (**D-124**). Off
   * unless set.
   *
   * Replying needs `threads_manage_replies`, which the connect flow then asks
   * for. **Off by default for the same reason as `META_MESSAGING_ENABLED`:** a
   * scope the Threads app has not been given fails the whole consent dialog,
   * publishing included. Turn it on after the permission is on the app, set it
   * identically on the web app and the worker, and reconnect each Threads
   * account. X and Bluesky need no switch.
   */
  THREADS_REPLIES_ENABLED: flag,

  /**
   * ── LinkedIn (SRS §7) ────────────────────────────────────────────────────
   *
   * Posting to a company page needs `w_organization_social`, which LinkedIn
   * grants through its Community Management API — a product an app has to be
   * approved for. Absent credentials mean LinkedIn is not offered.
   *
   * `LINKEDIN_API_VERSION` is `YYYYMM` and **expires**: LinkedIn sunsets a
   * version roughly a year after release, so this is a scheduled operational
   * task rather than a value to set once and forget.
   */
  LINKEDIN_CLIENT_ID: optionalString,
  LINKEDIN_CLIENT_SECRET: optionalString,
  LINKEDIN_API_VERSION: z
    .string()
    .regex(/^\d{6}$/)
    .default('202608'),

  /**
   * ── YouTube (SRS §7) ─────────────────────────────────────────────────────
   *
   * A Google Cloud OAuth client with the YouTube Data API enabled. Uploading
   * bills against a **per-project** daily allowance rather than the requesting
   * channel's, so one deployment's quota is shared by every client it
   * publishes for — worth knowing before an agency schedules a hundred videos.
   *
   * Absent credentials mean YouTube is not offered at all.
   */
  YOUTUBE_CLIENT_ID: optionalString,
  YOUTUBE_CLIENT_SECRET: optionalString,

  /**
   * ── Pinterest (SRS §7) ───────────────────────────────────────────────────
   *
   * A Pinterest app in **standard** access. Trial access is capped and only
   * reaches the developer's own account, which is enough to connect and
   * publish while an app review is pending but not enough to run clients on.
   *
   * Absent credentials mean Pinterest is not offered at all.
   */
  PINTEREST_CLIENT_ID: optionalString,
  PINTEREST_CLIENT_SECRET: optionalString,
  /**
   * Send every Pinterest call to `api-sandbox.pinterest.com`.
   *
   * For an app on Trial access, which Pinterest will not let create pins in
   * production. Sandbox pins are visible only to the account that made them,
   * and video pins are not supported there. Set it on **both** Vercel and
   * Railway — the web app connects, the worker publishes — and reconnect every
   * Pinterest account after flipping it: tokens do not cross between the two.
   */
  PINTEREST_SANDBOX: flag,

  /**
   * ── X (SRS §7) ───────────────────────────────────────────────────────────
   *
   * An OAuth 2.0 *confidential* client from the X developer console, with
   * read-and-write permission and the callback
   * `${APP_URL}/api/v1/social/oauth/x/callback`. The X API is billed per
   * request, so these credentials spend money: a post is $0.015, a post with a
   * link $0.20, and every analytics read is charged.
   *
   * Absent credentials mean X is not offered at all.
   */
  X_CLIENT_ID: optionalString,
  X_CLIENT_SECRET: optionalString,

  /**
   * ── Bluesky (SRS §7, D-112) ──────────────────────────────────────────────
   *
   * Social Square's ES256 private key, as a one-line JWK with a `kid`
   * (`node apps/web/scripts/generate-bluesky-key.mjs`). There is no app to
   * register: atproto identifies the client by the metadata document at
   * `${APP_URL}/oauth/bluesky/client-metadata.json`, and the public half of
   * this key is published at `${APP_URL}/oauth/bluesky/jwks.json`. Changing
   * the key disconnects every Bluesky account. Set on both the web app and
   * the worker; absent means Bluesky is not offered.
   */
  BLUESKY_PRIVATE_KEY: optionalString,

  // ── AI (SRS §51) ──────────────────────────────────────────────────────────
  GEMINI_API_KEY: optionalString,
  /**
   * **Google retires these on a schedule, and a retired one 404s every call.**
   *
   * `gemini-2.0-flash` was the default and was withdrawn — the API answers
   * "This model is no longer available", which surfaced to users as "that could
   * not be generated, try rewording the brief" and sent them editing a brief
   * that was never the problem. Treat this like `LINKEDIN_API_VERSION`: a value
   * with an expiry date, not one to set once and forget.
   */
  GEMINI_MODEL: z.string().default('gemini-3.6-flash'),
  /**
   * The image model behind "Generate image" (D-110). Separate from the text
   * model because they are different products with different prices and
   * limits; check Google's current model list before changing it.
   */
  GEMINI_IMAGE_MODEL: z.string().default('gemini-2.5-flash-image'),
  /**
   * Which Gemini terms the key is under (D-108). `free` until somebody says
   * otherwise, because that is the cautious reading.
   *
   * It matters for one feature. On the free tier Google may use what is sent to
   * improve its products, and people at Google may read it — so the AI
   * assistant, which sends customers' private messages, warns whoever switches
   * it on, and the privacy policy says so. Set `paid` once the key's project
   * has billing enabled.
   */
  GEMINI_TIER: z.enum(['free', 'paid']).default('free'),

  /**
   * Opens `/review/youtube`, a page Google's verification team uses to test
   * the YouTube integration without an Orbit account, behind this code. Unset,
   * the page does not exist. At least 16 characters: it is the only thing
   * between the public internet and a page that uploads to a YouTube channel.
   * Remove it once verification is granted.
   */
  GOOGLE_REVIEW_ACCESS_CODE: z
    .string()
    .min(16)
    .optional()
    .or(z.literal('').transform(() => undefined)),

  // ── AI agents (D-109) ─────────────────────────────────────────────────────
  /**
   * Which organizations may use AI agents — the MCP server and the Copilot.
   * Comma-separated organization slugs or ids, or `*` for all. Unset, agents
   * are off everywhere: `/api/mcp` answers 404 and no grant can be made. The
   * rollout switch and the kill switch both.
   */
  AGENT_ENABLED_ORGS: optionalString,

  /**
   * Opens `/review/tiktok`, the page TikTok's app reviewers use to test Login
   * Kit and the Content Posting API without a Social Square account. Unset,
   * the page does not exist. At least 16 characters. Remove after the audit.
   */
  TIKTOK_REVIEW_ACCESS_CODE: z
    .string()
    .min(16)
    .optional()
    .or(z.literal('').transform(() => undefined)),

  // ── Billing (SRS §38) ─────────────────────────────────────────────────────
  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,

  // ── Observability (SRS §33) ───────────────────────────────────────────────
  SENTRY_DSN: optionalUrl,

  /**
   * ── Email (SRS §18, §22) ────────────────────────────────────────────────
   *
   * `RESEND_API_KEY` absent means email notifications are **not written at
   * all** — `channelsFor` returns in-app only, so the outbox stays empty rather
   * than filling with messages nothing will ever send. The in-app record is
   * unaffected either way, which is what stops a mail outage costing a
   * notification.
   *
   * `EMAIL_FROM` must be a sender the provider has verified, or every send is
   * refused — for `ahnmedia.com`, that means the domain is verified in Resend.
   * `EMAIL_FROM_NAME` is the name an inbox shows beside it (D-129).
   */
  EMAIL_FROM: z.string().email().default('socialsquare@ahnmedia.com'),
  EMAIL_FROM_NAME: z.string().trim().min(1).max(80).default('Social Square'),
  RESEND_API_KEY: optionalString,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Which port the worker's health server binds.
 *
 * Precedence, and the reasoning for it:
 *
 * 1. `WORKER_HEALTH_PORT` — somebody chose this deliberately for this service,
 *    so it outranks a platform default.
 * 2. `PORT` — the platform injected it and will probe it. Ignoring it is how
 *    a container that is running perfectly gets killed as unhealthy.
 * 3. `3100` — the documented local default, matching the Dockerfile's EXPOSE.
 */
export function workerHealthPort(env: ServerEnv = serverEnv()): number {
  return env.WORKER_HEALTH_PORT ?? env.PORT ?? 3100;
}

/**
 * Production requires the credentials that development can stub. Enforced
 * separately so local development stays frictionless while a production deploy
 * cannot start half-configured.
 */
const productionRequired = [
  // Sign-in is AHN SSO in production (D-131); Firebase is no longer used there.
  'AHN_ISSUER',
  'AHN_CLIENT_ID',
  'AHN_CLIENT_SECRET',
  // Where "manage your account" and "sign out of every app" point.
  'AHN_PORTAL_URL',
  'FACEBOOK_APP_ID',
  'FACEBOOK_APP_SECRET',
  'SENTRY_DSN',
] as const satisfies readonly (keyof ServerEnv)[];

/**
 * The three the worker is exempt from, and why.
 *
 * `NEXT_PUBLIC_*` is browser configuration by definition — it is what the
 * sign-in page needs to reach Firebase from someone's tab. The worker has no
 * tab. It serves no page, verifies no ID token, and `adminAuth()` is lazy, so
 * Firebase is never initialised in that process at all.
 *
 * Demanding them anyway failed a deploy over three variables the process
 * cannot use, with an error naming them as required — which sends somebody
 * hunting for the Firebase config a worker was never going to read.
 *
 * The rest of the list still applies to the worker, and deliberately:
 * `FACEBOOK_APP_ID` / `_SECRET` are what it publishes with, and `SENTRY_DSN`
 * is how a job failure is seen at all.
 *
 * The Firebase **admin** trio is left required for both. The worker does not
 * use it today, but it is server-side credentials rather than browser config,
 * and one process silently diverging from the other on *those* is a sharper
 * edge than three unused variables.
 */
const browserOnlyKeys = [
  // The worker signs nobody in (D-131): AHN sign-in is the web app's alone.
  'AHN_ISSUER',
  'AHN_CLIENT_ID',
  'AHN_CLIENT_SECRET',
  'AHN_PORTAL_URL',
] as const satisfies readonly (keyof ServerEnv)[];

/** Same signal `assertWorkerProcess` uses, so the two cannot disagree. */
function isWorkerRole(source: NodeJS.ProcessEnv): boolean {
  return source.ORBIT_ROLE === 'worker';
}

/**
 * Whether an S3 endpoint is the local emulator rather than a hosted bucket.
 *
 * Production used to refuse any `S3_ENDPOINT`, because the only one in use was
 * MinIO and pointing production at it would be a silent disaster. Storage now
 * lives in a Railway bucket reached by endpoint (D-118), so the rule is about
 * what the endpoint is: plain http, or a host that only exists on a developer's
 * machine or in a compose network.
 */
function isLocalStorageEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return true;
  }
  const host = url.hostname.toLowerCase();
  return (
    url.protocol !== 'https:' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host === 'minio' ||
    host === 'host.docker.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost')
  );
}

/**
 * Why a `.env` sitting right there did not help.
 *
 * `next build` sets `NODE_ENV=production`, and `loadRootEnv` deliberately reads
 * nothing in production — deployed configuration comes from the platform, not a
 * file. The result is an error that looks like "you have no configuration" to
 * someone looking straight at their `.env`, which is the most misleading moment
 * this codebase produces. So the error explains itself rather than making the
 * reader remember.
 */
function productionHint(): string {
  const inProduction =
    process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';

  if (!inProduction) return '';

  return [
    '',
    'NODE_ENV or APP_ENV is production, so `.env` was deliberately not read —',
    'deployed configuration comes from the platform.',
    '',
    '  • Building locally?  SKIP_ENV_VALIDATION=true pnpm build',
    '  • Deploying?         set these in your platform’s environment settings.',
    '',
    'See docs/DEPLOYMENT.md §2.',
  ].join('\n');
}

export class EnvValidationError extends Error {
  override readonly name = 'EnvValidationError';
  constructor(readonly issues: string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((i) => `  • ${i}`).join('\n')}${productionHint()}`,
    );
  }
}

export function parseServerEnv(source?: NodeJS.ProcessEnv): ServerEnv {
  // Only when reading the ambient environment — a caller passing an explicit
  // source (tests) gets exactly what it passed.
  if (source === undefined) loadRootEnv();

  const parsed = serverEnvSchema.safeParse(source ?? process.env);

  if (!parsed.success) {
    throw new EnvValidationError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }

  const env = parsed.data;

  // Enforcing with no way to ask would lock nobody out silently — refuse to start instead.
  if (env.AHN_ENFORCE_ENTITLEMENT && (!env.AHN_USAGE_KEY || !env.AHN_PORTAL_URL)) {
    throw new EnvValidationError([
      'AHN_ENFORCE_ENTITLEMENT: needs AHN_USAGE_KEY and AHN_PORTAL_URL, which say where and how to ask AHN',
    ]);
  }

  if (env.APP_ENV === 'production') {
    const exempt = isWorkerRole(source ?? process.env)
      ? new Set<string>(browserOnlyKeys)
      : new Set<string>();

    const missing = productionRequired.filter((key) => !exempt.has(key) && !env[key]);
    if (missing.length > 0) {
      throw new EnvValidationError(missing.map((k) => `${k}: required when APP_ENV=production`));
    }
    // A hosted S3-compatible bucket is allowed (D-118); local storage is not.
    if (env.S3_ENDPOINT && isLocalStorageEndpoint(env.S3_ENDPOINT)) {
      throw new EnvValidationError([
        'S3_ENDPOINT: points at local storage — in production it must be the https endpoint of a hosted bucket, or unset for AWS',
      ]);
    }
  }

  return env;
}

let cached: ServerEnv | undefined;

/**
 * Validated server environment. Throws on first access if misconfigured.
 *
 * `SKIP_ENV_VALIDATION` exists only so container image builds (which have no
 * secrets) can run `next build`. It must never be set at runtime.
 */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  if (process.env.SKIP_ENV_VALIDATION === 'true') {
    cached = serverEnvSchema.parse({
      DATABASE_URL: 'postgresql://build:build@localhost:5432/build',
      REDIS_URL: 'redis://localhost:6379',
      S3_BUCKET: 'build',
      S3_ACCESS_KEY_ID: 'build',
      S3_SECRET_ACCESS_KEY: 'build',
      CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
      STATE_SIGNING_SECRET: Buffer.alloc(32).toString('base64'),
    });
    return cached;
  }
  cached = parseServerEnv();
  return cached;
}

/** Test seam: drop the memoised value so a test can re-parse a different env. */
export function resetServerEnvCache(): void {
  cached = undefined;
}

/**
 * Presence-only view of configuration, safe to expose on the health endpoint.
 * Reports whether a secret is set — never what it is (SRS §33).
 */
export function describeEnv(env: ServerEnv = serverEnv()): Record<string, string | boolean> {
  return {
    appEnv: env.APP_ENV,
    nodeEnv: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    graphVersion: env.FACEBOOK_GRAPH_VERSION,
    aiModel: env.GEMINI_MODEL,
    hasFirebaseAdmin: Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_PRIVATE_KEY),
    /**
     * The *browser* half of sign-in, and reported separately on purpose.
     *
     * These three are what the sign-in page needs to reach Firebase at all. A
     * deployment can have a perfect service account and still refuse every
     * sign-in because one of these is missing — and from the server's side
     * everything looks healthy, which is the worst kind of outage to diagnose.
     */
    hasFirebaseClient: Boolean(
      env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      env.NEXT_PUBLIC_FIREBASE_APP_ID,
    ),
    usesFirebaseEmulator: Boolean(env.FIREBASE_AUTH_EMULATOR_HOST),
    hasFacebookApp: Boolean(env.FACEBOOK_APP_ID && env.FACEBOOK_APP_SECRET),
    hasGemini: Boolean(env.GEMINI_API_KEY),
    hasStripe: Boolean(env.STRIPE_SECRET_KEY),
    hasSentry: Boolean(env.SENTRY_DSN),
    usesLocalStorageEmulator: Boolean(env.S3_ENDPOINT && isLocalStorageEndpoint(env.S3_ENDPOINT)),
    usesS3CompatibleStorage: Boolean(env.S3_ENDPOINT && !isLocalStorageEndpoint(env.S3_ENDPOINT)),
  };
}
