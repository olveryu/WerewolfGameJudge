/**
 * telemetryHandlers — Load timing telemetry endpoint
 *
 * Receives per-resource timing data from web clients and writes to
 * Analytics Engine for query via CF SQL API. No auth required — fire-and-forget.
 *
 * @throws 400 — JSON parse failure or loadTimingSchema validation failure
 */

import { Hono } from 'hono';

import type { AppEnv } from '../../env';
import { readCloudflareRequestMetadata } from '../http/requestMetadata';
import { createLogger } from '../observability/logger';
import { loadTimingSchema } from './schemas';

const log = createLogger('LoadTiming');

/** Telemetry data reporting routes. */
export const telemetryRoutes = new Hono<AppEnv>();

telemetryRoutes.post('/load-timing', async (c) => {
  // sendBeacon sends text/plain to avoid CORS preflight — parse manually
  const raw = await c.req.text();
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    log.warn('invalid load timing', { field: 'body', code: 'syntax' });
    return c.json({ success: false, reason: 'INVALID_JSON' }, 400);
  }
  const parsed = loadTimingSchema.safeParse(input);
  if (!parsed.success) {
    // Strict object issues contain arbitrary keys; never log the issue or its message.
    const issue = parsed.error.issues[0];
    if (!issue) throw new Error('Load timing rejected without a validation issue');
    const [root, , child] = issue.path;
    const field =
      root === 'resources' && typeof child === 'string' ? `resources.${child}` : (root ?? 'body');
    log.warn('invalid load timing', { field, code: issue.code });
    return c.json({ success: false, reason: 'VALIDATION_ERROR' }, 400);
  }
  const payload = parsed.data;
  const metadata = readCloudflareRequestMetadata(c.req.raw);

  // Write one data point per resource entry — each becomes a queryable row
  for (const res of payload.resources) {
    // Extract short filename from URL for readable queries
    let shortName: string;
    try {
      const pathname = new URL(res.name).pathname;
      shortName = pathname.split('/').pop() || pathname;
    } catch {
      shortName = res.name.split('/').pop() || res.name;
    }

    c.env.LOAD_TIMING.writeDataPoint({
      indexes: [shortName],
      blobs: [
        res.name, // blob1: full URL
        payload.ua, // blob2: user agent
        metadata.country ?? 'unknown', // blob3: country
        metadata.colo ?? 'unknown', // blob4: CF colo (edge location)
        metadata.asOrganization ?? '', // blob5: ISP/ASN org name
      ],
      doubles: [
        res.duration, // double1: total duration ms
        res.transferSize, // double2: transfer size bytes
        res.decodedBodySize, // double3: decoded body size
        res.dns, // double4: DNS lookup ms
        res.tcp, // double5: TCP connect ms
        res.tls, // double6: TLS handshake ms
        res.ttfb, // double7: time to first byte ms
        res.download, // double8: download time ms
        payload.totalMs, // double9: total boot time ms
        payload.htmlTtfb, // double10: HTML document TTFB ms
      ],
    });
  }

  return c.json({ success: true }, 200);
});
