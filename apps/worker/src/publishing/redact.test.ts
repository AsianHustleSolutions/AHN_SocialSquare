import { describe, expect, it } from 'vitest';
import { withoutSecrets } from './redact.js';

/** What may be stored of an adapter's message (D-130). */
describe('withoutSecrets', () => {
  it('keeps an ordinary platform message as it is', () => {
    const message =
      'Error validating access token: The session has been invalidated because the user changed their password.';
    expect(withoutSecrets(message)).toBe(message);
  });

  it('removes a token quoted in a URL', () => {
    expect(
      withoutSecrets(
        'GET https://graph.instagram.com/me?fields=id&access_token=IGQVJ123abc failed',
      ),
    ).toBe('GET https://graph.instagram.com/me?fields=id&access_token=[redacted] failed');
  });

  it('removes a bearer or OAuth credential', () => {
    expect(withoutSecrets('sent Bearer abc.DEF-123 and got 401')).toBe(
      'sent Bearer [redacted] and got 401',
    );
    expect(withoutSecrets('header OAuth EAAB/xyz=')).toBe('header OAuth [redacted]');
  });
});
