/** Telemetry request schema strictness. */

import { describe, expect, it, vi } from 'vitest';

import { telemetryRoutes } from '../routes';
import { loadTimingSchema } from '../schemas';

const resource = {
  name: 'https://example.com/app.js',
  duration: 10,
  transferSize: 100,
  decodedBodySize: 200,
  dns: 1,
  tcp: 1,
  tls: 1,
  ttfb: 2,
  download: 5,
};

const payload = {
  totalMs: 100,
  htmlTtfb: 20,
  resources: [resource],
  ua: 'test-agent',
};

describe('loadTimingSchema', () => {
  it.each([
    ['{private', 'body', 'syntax'],
    [JSON.stringify({ ...payload, private: true }), 'body', 'unrecognized_keys'],
    [JSON.stringify({ ...payload, htmlTtfb: -1 }), 'htmlTtfb', 'too_small'],
    [
      JSON.stringify({ ...payload, resources: [{ ...resource, dns: 'private' }] }),
      'resources.dns',
      'invalid_type',
    ],
  ])('reports only bounded categories for invalid telemetry %#', async (body, field, code) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const response = await telemetryRoutes.request('/load-timing', { method: 'POST', body });
      expect(response.status).toBe(400);
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify({
          level: 'warn',
          module: 'LoadTiming',
          msg: 'invalid load timing',
          field,
          code,
        }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('rejects unknown root fields', () => {
    expect(loadTimingSchema.safeParse({ ...payload, unexpected: true }).success).toBe(false);
  });

  it('rejects unknown resource fields', () => {
    expect(
      loadTimingSchema.safeParse({
        ...payload,
        resources: [{ ...resource, unexpected: true }],
      }).success,
    ).toBe(false);
  });
});
