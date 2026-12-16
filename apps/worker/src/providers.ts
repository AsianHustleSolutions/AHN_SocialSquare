import { serverEnv } from '@orbit/config';
import { logger } from '@orbit/observability';
import {
  registerProvider,
  supportedPlatforms,
  toAppError,
  type PublishMedia,
} from '@orbit/providers';
import type { Platform } from '@orbit/core';
import { FacebookProvider } from '@orbit/providers/facebook';
import { InstagramProvider } from '@orbit/providers/instagram';
import { TikTokProvider } from '@orbit/providers/tiktok';
import { ThreadsProvider } from '@orbit/providers/threads';
import { LinkedInProvider } from '@orbit/providers/linkedin';
import { YouTubeProvider } from '@orbit/providers/youtube';
import { PinterestProvider } from '@orbit/providers/pinterest';
import { XProvider } from '@orbit/providers/x';
import { BlueskyProvider, blueskyClientId, parsePrivateJwk } from '@orbit/providers/bluesky';
import { MockProvider } from '@orbit/providers/mock';

/**
 * Provider bootstrap for the worker.
 *
 * Deliberately a copy of the web app's rather than a shared module: the two
 * processes may legitimately register different sets — the worker publishes and
 * needs every adapter, the web app mostly needs capabilities — and coupling
 * them would mean a change for one silently changing the other.
 *
 * **The cost of that choice is that adding an adapter means editing two files,
 * and forgetting the second one is invisible until a real publish.** It cost a
 * live job: Instagram was registered in the web app, the composer validated
 * happily against its capabilities, the post was approved and enqueued — and
 * the worker failed it with "Instagram isn't available yet", which reads like a
 * platform outage rather than a missing line here. `providersMatchWeb` in the
 * test suite now compares the two lists so the next one fails at commit.
 *
 * Facebook and Instagram share a Meta app; Business Login for Instagram needs a
 * second one and is optional. Without any Meta app the development mock stands
 * in so the publishing engine can be exercised before App Review completes, and
 * the registry refuses that substitution in production (SRS §42).
 */

let bootstrapped = false;

/**
 * Read a byte range of a media object, for platforms that want the bytes rather
 * than a URL.
 *
 * A ranged GET against the signed URL the subject already built, rather than a
 * storage call: `@orbit/providers` must not depend on `@orbit/storage`, and the
 * publish subject is the one place that knows how to turn a media asset into
 * something fetchable. S3 honours `Range` on a presigned GET, so this needs
 * nothing the URL does not already carry.
 *
 * **The signed URL lives 15 minutes** (`MEDIA_URL_TTL_SECONDS` in
 * `publishing/subject.ts`). An upload slower than that will fail part-way with
 * an expired-URL error rather than silently truncating — loud, and the right
 * failure — but it does bound how large a video this can carry in one publish.
 */
async function readMediaRange(input: {
  media: PublishMedia;
  firstByte: number;
  lastByte: number;
  signal?: AbortSignal | undefined;
}): Promise<Uint8Array> {
  const response = await fetch(input.media.url, {
    headers: { range: `bytes=${input.firstByte}-${input.lastByte}` },
    ...(input.signal ? { signal: input.signal } : {}),
  });

  // 206 is the expected answer. A 200 means the range was ignored and the whole
  // object is coming back, which would corrupt the chunk boundaries — better to
  // stop than to upload the wrong bytes under the right Content-Range header.
  if (response.status !== 206) {
    throw new Error(
      `Ranged read of media ${input.media.id} returned HTTP ${response.status}; expected 206`,
    );
  }

  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Read a whole media object, for platforms that take the bytes in one request.
 *
 * **Bounded by `WORKER_MAX_IN_MEMORY_MEDIA_MB`**, checked before a byte is
 * fetched. Unbounded, this is how the worker died: two large videos publishing
 * at once were more memory than the container had, and the crash took every
 * other job in flight with it — then the restarted worker picked the same video
 * up again. A file over the limit now fails its own publish, saying why.
 *
 * A plain GET against the signed URL the publish subject already built, for the
 * same reason `readMediaRange` uses one: `@orbit/providers` must not depend on
 * `@orbit/storage`.
 *
 * **This holds the entire file in memory**, which is the price of an API that
 * offers no chunking. The 15-minute signing window (`MEDIA_URL_TTL_SECONDS`)
 * bounds it in practice — a file too large to fetch inside that window fails
 * loudly on an expired URL rather than silently truncating.
 */
function wholeMediaReader(platform: Platform) {
  return async (media: PublishMedia): Promise<Uint8Array> => {
    const limitMb = serverEnv().WORKER_MAX_IN_MEMORY_MEDIA_MB;
    const tooLarge = (bytes: number) =>
      toAppError(platform, {
        kind: 'MEDIA',
        message: `Media ${media.id} is ${bytes} bytes, over the ${limitMb} MB in-memory limit`,
        userMessage: `This file is larger than ${limitMb} MB, which AHN Social Square cannot send to this platform yet. Use a smaller file.`,
      });

    if (media.sizeBytes > limitMb * 1024 * 1024) throw tooLarge(media.sizeBytes);

    const response = await fetch(media.url);
    if (!response.ok) {
      throw new Error(`Reading media ${media.id} returned HTTP ${response.status}`);
    }

    // The stored size could be stale; the object's own length is the truth.
    const length = Number(response.headers.get('content-length') ?? 0);
    if (length > limitMb * 1024 * 1024) {
      await response.body?.cancel();
      throw tooLarge(length);
    }

    return new Uint8Array(await response.arrayBuffer());
  };
}

export function ensureProvidersRegistered(): void {
  if (bootstrapped) return;
  bootstrapped = true;

  const env = serverEnv();
  let registeredAny = false;

  if (env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET) {
    registerProvider(
      new TikTokProvider({
        clientKey: env.TIKTOK_CLIENT_KEY,
        clientSecret: env.TIKTOK_CLIENT_SECRET,
        apiVersion: 'v2',
        // Only the worker wires this: the web app never moves media bytes.
        readMediaRange,
      }),
    );
    registeredAny = true;
  }

  if (env.THREADS_APP_ID && env.THREADS_APP_SECRET) {
    registerProvider(
      new ThreadsProvider({
        appId: env.THREADS_APP_ID,
        appSecret: env.THREADS_APP_SECRET,
        apiVersion: 'v1.0',
        threadReplies: env.THREADS_REPLIES_ENABLED,
      }),
    );
    registeredAny = true;
  }

  if (env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET) {
    registerProvider(
      new LinkedInProvider({
        clientId: env.LINKEDIN_CLIENT_ID,
        clientSecret: env.LINKEDIN_CLIENT_SECRET,
        apiVersion: env.LINKEDIN_API_VERSION,
        // LinkedIn will not fetch an image from a URL, so the worker reads the
        // object and pushes the bytes. Only the worker: the web app publishes
        // nothing.
        readMedia: wholeMediaReader('LINKEDIN'),
      }),
    );
    registeredAny = true;
  }

  if (env.YOUTUBE_CLIENT_ID && env.YOUTUBE_CLIENT_SECRET) {
    registerProvider(
      new YouTubeProvider({
        clientId: env.YOUTUBE_CLIENT_ID,
        clientSecret: env.YOUTUBE_CLIENT_SECRET,
        apiVersion: 'v3',
        // YouTube will not fetch from a URL: a resumable session takes the
        // bytes and nothing else. In ranges, so a video is never in memory
        // whole. Only the worker wires this.
        readMediaRange,
      }),
    );
    registeredAny = true;
  }

  if (env.PINTEREST_CLIENT_ID && env.PINTEREST_CLIENT_SECRET) {
    registerProvider(
      new PinterestProvider({
        clientId: env.PINTEREST_CLIENT_ID,
        clientSecret: env.PINTEREST_CLIENT_SECRET,
        apiVersion: 'v5',
        sandbox: env.PINTEREST_SANDBOX,
        // A video pin is uploaded to a storage bucket Pinterest nominates; an
        // image pin is fetched from its URL and needs none of this.
        readMedia: wholeMediaReader('PINTEREST'),
      }),
    );
    registeredAny = true;
    // Said at boot because a mismatch with the web app is silent otherwise: a
    // sandbox token sent to production reads as a dead connection.
    logger.info('registered Pinterest provider', { sandbox: env.PINTEREST_SANDBOX });
  }

  if (env.BLUESKY_PRIVATE_KEY) {
    try {
      registerProvider(
        new BlueskyProvider({
          clientId: blueskyClientId(env.APP_URL),
          privateKeyJwk: parsePrivateJwk(env.BLUESKY_PRIVATE_KEY),
          // Images go up as blobs, at most 2 MB each, so whole is fine.
          readMedia: wholeMediaReader('BLUESKY'),
        }),
      );
      registeredAny = true;
    } catch (error) {
      // Named, never the value: a key set wrongly should not take publishing
      // down for every other platform.
      logger.error('Bluesky is not offered: BLUESKY_PRIVATE_KEY is unusable', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  if (env.X_CLIENT_ID && env.X_CLIENT_SECRET) {
    registerProvider(
      new XProvider({
        clientId: env.X_CLIENT_ID,
        clientSecret: env.X_CLIENT_SECRET,
        // Chunked upload, in ranges, so a video is never in memory whole.
        readMediaRange,
        textOnly: env.X_TEXT_ONLY,
        plainLinks: env.X_PLAIN_LINKS,
      }),
    );
    registeredAny = true;
  }

  if (env.FACEBOOK_APP_ID && env.FACEBOOK_APP_SECRET) {
    registerProvider(
      new FacebookProvider({
        appId: env.FACEBOOK_APP_ID,
        appSecret: env.FACEBOOK_APP_SECRET,
        apiVersion: env.FACEBOOK_GRAPH_VERSION,
        webhookVerifyToken: env.FACEBOOK_WEBHOOK_VERIFY_TOKEN,
        messaging: {
          enabled: env.META_MESSAGING_ENABLED,
          humanAgent: env.META_HUMAN_AGENT_ENABLED,
        },
      }),
    );

    registerProvider(
      new InstagramProvider({
        appId: env.FACEBOOK_APP_ID,
        appSecret: env.FACEBOOK_APP_SECRET,
        apiVersion: env.FACEBOOK_GRAPH_VERSION,
        webhookVerifyToken: env.FACEBOOK_WEBHOOK_VERIFY_TOKEN,
        messaging: {
          enabled: env.META_MESSAGING_ENABLED,
          humanAgent: env.META_HUMAN_AGENT_ENABLED,
        },
        ...(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET
          ? { login: { appId: env.INSTAGRAM_APP_ID, appSecret: env.INSTAGRAM_APP_SECRET } }
          : {}),
      }),
    );
    registeredAny = true;
  }

  // The mock stands in only when *nothing* real is configured. Registering it
  // alongside a real adapter would put a fake platform next to a live one in
  // the same list, which is exactly the confusion the registry's
  // production guard exists to prevent.
  if (!registeredAny) {
    // Throws if this is somehow reached in production.
    registerProvider(new MockProvider(), { developmentOnly: true });
    logger.warn('no platform is configured; the worker is using the development mock', {
      hint: 'Set FACEBOOK_APP_ID / FACEBOOK_APP_SECRET or TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET to publish for real.',
    });
  }

  logger.info('providers registered', { platforms: supportedPlatforms() });
}
