import { afterEach, expect, it, vi } from 'vitest';

const site = 'https://wwgj-pv-713-1234-2-wwgj-sandbox-web.example.workers.dev';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('uses the API paired with the current full-stack revision', async () => {
  vi.stubEnv('VITE_CF_API_URL', 'full-stack-preview');
  vi.stubGlobal('location', new URL(site));
  expect((await import('../api')).API_BASE_URL).toBe(
    'https://wwgj-pv-713-1234-2-wwgj-sandbox.example.workers.dev',
  );
});

it.each([
  `${site}.example.org`,
  `${site}:8443`,
  site.replace('wwgj-sandbox', 'other'),
  site.replace('https:', 'http:'),
  'https://example.workers.dev',
])(
  'rejects an unexpected preview origin %s instead of falling back to production',
  async (origin) => {
    vi.stubEnv('VITE_CF_API_URL', 'full-stack-preview');
    vi.stubGlobal('location', new URL(origin));
    await expect(import('../api')).rejects.toThrow('Unexpected full-stack preview origin');
  },
);

it('keeps the configured URL for non-preview builds', async () => {
  vi.stubEnv('VITE_CF_API_URL', 'http://127.0.0.1:8787');
  expect((await import('../api')).API_BASE_URL).toBe('http://127.0.0.1:8787');
});
