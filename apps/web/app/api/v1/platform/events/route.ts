import { NextResponse } from 'next/server';
import { receiveAhnEvent } from '@orbit/auth';
import { logError } from '@orbit/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Platform events from AHN (D-131): profile changes and deleted accounts.
 *
 * No session — the HMAC signature over the raw body is the authorisation, so
 * the body is read as text and verified before anything parses it. A 5xx makes
 * AHN retry with backoff, which is safe: the handlers are idempotent.
 */

/** Far above any real event. */
const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  try {
    const outcome = await receiveAhnEvent(rawBody, request.headers.get('ahn-signature'));
    if (outcome.status === 204) return new Response(null, { status: 204 });
    return NextResponse.json({ ok: false, error: outcome.error }, { status: outcome.status });
  } catch (error) {
    logError('failed to apply an AHN platform event', error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
