import { describe, expect, it } from 'vitest';
import { EnvValidationError, describeEnv, parseServerEnv, workerHealthPort } from './env.js';

const key32 = Buffer.alloc(32, 7).toString('base64');

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  S3_BUCKET: 'bucket',
  S3_ACCESS_KEY_ID: 'ak',
  S3_SECRET_ACCESS_KEY: 'sk',
  CREDENTIAL_ENCRYPTION_KEY: key32,
  STATE_SIGNING_SECRET: key32,
} satisfies NodeJS.ProcessEnv;

describe('parseServerEnv', () => {
  it('accepts a minimal valid development environment and applies defaults', () => {
    const env = parseServerEnv(valid);

    expect(env.APP_ENV).toBe('development');
    expect(env.FACEBOOK_GRAPH_VERSION).toBe('v25.0');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('reports every problem at once rather than failing on the first', () => {
    const err = (() => {
      try {
        parseServerEnv({ DATABASE_URL: 'not-a-url' });
        return undefined;
      } catch (e) {
        return e as EnvValidationError;
      }
    })();

    expect(err).toBeInstanceOf(EnvValidationError);
    expect(err!.issues.length).toBeGreaterThan(3);
    expect(err!.issues.some((i) => i.startsWith('DATABASE_URL'))).toBe(true);
    expect(err!.issues.some((i) => i.startsWith('REDIS_URL'))).toBe(true);
  });

  /** A dashboard value with a capital letter must not stop a process booting. */
  it('reads an on/off flag regardless of case and surrounding spaces', () => {
    expect(parseServerEnv({ ...valid, PINTEREST_SANDBOX: 'True' }).PINTEREST_SANDBOX).toBe(true);
    expect(parseServerEnv({ ...valid, PINTEREST_SANDBOX: ' TRUE ' }).PINTEREST_SANDBOX).toBe(true);
    expect(parseServerEnv({ ...valid, PINTEREST_SANDBOX: 'False' }).PINTEREST_SANDBOX).toBe(false);
    expect(parseServerEnv(valid).PINTEREST_SANDBOX).toBe(false);
  });

  it('still refuses a flag value that is not on or off', () => {
    expect(() => parseServerEnv({ ...valid, PINTEREST_SANDBOX: 'yes please' })).toThrow(
      /PINTEREST_SANDBOX/,
    );
  });

  it('rejects an encryption key that is not exactly 32 bytes', () => {
    expect(() =>
      parseServerEnv({ ...valid, CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }),
    ).toThrow(/32 bytes/);
  });

  it('requires provider and monitoring credentials in production', () => {
    expect(() => parseServerEnv({ ...valid, APP_ENV: 'production' })).toThrow(
      /required when APP_ENV=production/,
    );
  });

  /**
   * Production signs in through AHN SSO only (D-131). Firebase credentials, even
   * complete ones, no longer make a production deploy valid: without AHN there
   * would be no way in at all.
   */
  it('requires AHN sign-in in production, whatever Firebase holds', () => {
    const err = (() => {
      try {
        parseServerEnv({
          ...valid,
          APP_ENV: 'production',
          APP_URL: 'https://orbit.example.com',
          FIREBASE_PROJECT_ID: 'p',
          FIREBASE_CLIENT_EMAIL: 'a@b.com',
          FIREBASE_PRIVATE_KEY: 'k',
          NEXT_PUBLIC_FIREBASE_API_KEY: 'web-key',
          NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'p.firebaseapp.com',
          NEXT_PUBLIC_FIREBASE_APP_ID: '1:1:web:1',
          FACEBOOK_APP_ID: 'id',
          FACEBOOK_APP_SECRET: 'secret',
          SENTRY_DSN: 'https://sentry.example.com/1',
        });
        return undefined;
      } catch (e) {
        return e as EnvValidationError;
      }
    })();

    expect(err).toBeInstanceOf(EnvValidationError);
    expect(err!.issues).toEqual([
      'AHN_ISSUER: required when APP_ENV=production',
      'AHN_CLIENT_ID: required when APP_ENV=production',
      'AHN_CLIENT_SECRET: required when APP_ENV=production',
      'AHN_PORTAL_URL: required when APP_ENV=production',
    ]);
  });

  describe('AHN usage and entitlement (D-132)', () => {
    const usageKey = 'ahn_social_square_' + 'ab'.repeat(24);

    it('is off unless asked for, and takes an AHN app key', () => {
      const env = parseServerEnv(valid);
      expect(env.AHN_ENFORCE_ENTITLEMENT).toBe(false);
      expect(env.AHN_USAGE_KEY).toBeUndefined();
      expect(parseServerEnv({ ...valid, AHN_USAGE_KEY: usageKey }).AHN_USAGE_KEY).toBe(usageKey);
      expect(() => parseServerEnv({ ...valid, AHN_USAGE_KEY: 'sk_live_123' })).toThrow(
        /AHN_USAGE_KEY: must be an AHN app API key/,
      );
    });

    it('refuses to enforce without a way to ask AHN', () => {
      expect(() => parseServerEnv({ ...valid, AHN_ENFORCE_ENTITLEMENT: 'true' })).toThrow(
        /AHN_ENFORCE_ENTITLEMENT: needs AHN_USAGE_KEY and AHN_PORTAL_URL/,
      );
      const env = parseServerEnv({
        ...valid,
        AHN_ENFORCE_ENTITLEMENT: 'true',
        AHN_USAGE_KEY: usageKey,
        AHN_PORTAL_URL: 'https://portal.ahn.test',
      });
      expect(env.AHN_ENFORCE_ENTITLEMENT).toBe(true);
    });
  });

  describe('S3 endpoint in production (D-118)', () => {
    const production = {
      ...valid,
      APP_ENV: 'production',
      APP_URL: 'https://orbit.example.com',
      AHN_ISSUER: 'https://ahn.example.com/auth/v1',
      AHN_CLIENT_ID: 'client-id',
      AHN_CLIENT_SECRET: 'client-secret',
      AHN_PORTAL_URL: 'https://ahn.example.com',
      FACEBOOK_APP_ID: 'id',
      FACEBOOK_APP_SECRET: 'secret',
      SENTRY_DSN: 'https://sentry.example.com/1',
    } satisfies NodeJS.ProcessEnv;

    it('refuses local storage', () => {
      for (const endpoint of [
        'http://localhost:9000',
        'https://localhost:9000',
        'http://minio:9000',
        'http://storage.example.com',
      ]) {
        expect(() => parseServerEnv({ ...production, S3_ENDPOINT: endpoint }), endpoint).toThrow(
          /points at local storage/,
        );
      }
    });

    it('accepts a hosted S3-compatible bucket', () => {
      const env = parseServerEnv({ ...production, S3_ENDPOINT: 'https://t3.storageapi.dev' });
      expect(env.S3_ENDPOINT).toBe('https://t3.storageapi.dev');
      expect(describeEnv(env).usesS3CompatibleStorage).toBe(true);
      expect(describeEnv(env).usesLocalStorageEmulator).toBe(false);
    });
  });

  /** `z.coerce.boolean()` read the string "false" as true. */
  it('reads S3_FORCE_PATH_STYLE=false as false', () => {
    expect(parseServerEnv({ ...valid, S3_FORCE_PATH_STYLE: 'false' }).S3_FORCE_PATH_STYLE).toBe(
      false,
    );
    expect(parseServerEnv({ ...valid, S3_FORCE_PATH_STYLE: 'TRUE' }).S3_FORCE_PATH_STYLE).toBe(
      true,
    );
    expect(parseServerEnv({ ...valid }).S3_FORCE_PATH_STYLE).toBe(false);
  });

  /**
   * The paste error this exists to name: the `",` at the end comes from the
   * service-account JSON, the value stops looking quoted, the newlines are
   * never unescaped, and OpenSSL reports `DECODER routines::unsupported` from
   * somewhere deep inside firebase-admin.
   */
  it('rejects a PEM key truncated by a stray trailing character', () => {
    expect(() =>
      parseServerEnv({
        ...valid,
        FIREBASE_PRIVATE_KEY:
          '"-----BEGIN PRIVATE KEY-----\\nMIIE\\n-----END PRIVATE KEY-----\\n",',
      }),
    ).toThrow(/does not end with the END line/);
  });

  it('leaves a non-PEM placeholder alone', () => {
    expect(parseServerEnv({ ...valid, FIREBASE_PRIVATE_KEY: 'key' }).FIREBASE_PRIVATE_KEY).toBe(
      'key',
    );
  });

  it('unescapes newlines in the Firebase private key', () => {
    const env = parseServerEnv({ ...valid, FIREBASE_PRIVATE_KEY: 'line1\\nline2' });
    expect(env.FIREBASE_PRIVATE_KEY).toBe('line1\nline2');
  });

  it('rejects a malformed Graph API version', () => {
    expect(() => parseServerEnv({ ...valid, FACEBOOK_GRAPH_VERSION: '21' })).toThrow();
  });
});

describe('describeEnv', () => {
  it('reports presence without leaking any secret value', () => {
    const described = describeEnv(
      parseServerEnv({ ...valid, GEMINI_API_KEY: 'super-secret-value' }),
    );

    expect(described.hasGemini).toBe(true);
    expect(JSON.stringify(described)).not.toContain('super-secret-value');
    expect(JSON.stringify(described)).not.toContain(key32);
  });
});

/**
 * The worker is headless and signs nobody in, so the AHN sign-in settings are
 * the web app's alone (D-131) — as the browser's Firebase keys were before.
 * Requiring them would fail a worker deploy over variables it cannot use.
 */
describe('production requirements by process role', () => {
  const prod = {
    ...valid,
    APP_ENV: 'production',
    APP_URL: 'https://orbit.example.com',
    FACEBOOK_APP_ID: 'id',
    FACEBOOK_APP_SECRET: 'secret',
    SENTRY_DSN: 'https://sentry.example.com/1',
  } satisfies NodeJS.ProcessEnv;

  it('lets the worker boot without the AHN sign-in settings', () => {
    expect(() => parseServerEnv({ ...prod, ORBIT_ROLE: 'worker' })).not.toThrow();
  });

  /** The web app still needs them — the exemption is the worker's alone. */
  it('still refuses the web app without them', () => {
    expect(() => parseServerEnv(prod)).toThrow(/AHN_ISSUER/);
  });

  /**
   * The exemption covers exactly the sign-in keys. Everything else on the
   * production list applies to the worker too: it publishes with the Facebook
   * credentials, and `SENTRY_DSN` is how a failed job is seen at all.
   */
  it('still requires what the worker genuinely uses', () => {
    const { FACEBOOK_APP_SECRET: _secret, ...noFacebook } = prod;
    expect(() => parseServerEnv({ ...noFacebook, ORBIT_ROLE: 'worker' })).toThrow(
      /FACEBOOK_APP_SECRET/,
    );

    const { SENTRY_DSN: _dsn, ...noSentry } = prod;
    expect(() => parseServerEnv({ ...noSentry, ORBIT_ROLE: 'worker' })).toThrow(/SENTRY_DSN/);
  });
});

/**
 * Railway, Heroku and Fly inject `PORT` and then probe it.
 *
 * The worker bound a hardcoded 3100 and nothing read `PORT`, so the platform's
 * health check hit a closed port and killed a container that was running
 * perfectly.
 */
describe('workerHealthPort', () => {
  it('binds the port the platform injected', () => {
    const env = parseServerEnv({ ...valid, PORT: '8080' });
    expect(workerHealthPort(env)).toBe(8080);
  });

  /** An explicit choice for this service outranks the platform's default. */
  it('prefers an explicit WORKER_HEALTH_PORT over PORT', () => {
    const env = parseServerEnv({ ...valid, PORT: '8080', WORKER_HEALTH_PORT: '3100' });
    expect(workerHealthPort(env)).toBe(3100);
  });

  it('falls back to 3100, matching the Dockerfile\u2019s EXPOSE', () => {
    expect(workerHealthPort(parseServerEnv(valid))).toBe(3100);
  });
});
