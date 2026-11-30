/**
 * An error message with anything token-shaped removed, before it is stored
 * (D-130).
 *
 * Adapter messages are written to be logged and should carry no secret, but a
 * message can quote a URL, and some platforms take the token as a query
 * parameter. The attempt row is read back into the product, so the cheap belt
 * is worn anyway.
 */
export function withoutSecrets(message: string): string {
  return message
    .replace(/(access_token|token|key|secret|signature)=[^&\s"']+/gi, '$1=[redacted]')
    .replace(/\b(Bearer|OAuth)\s+[A-Za-z0-9._~+/=-]+/g, '$1 [redacted]');
}
