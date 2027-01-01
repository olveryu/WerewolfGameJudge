import { afterEach, expect, it, vi } from 'vitest';

const site = 'https://wwgj-pv-713-1234-2-wwgj-sandbox-web.example.workers.dev';
const primary = 'https://werewolfgamer.com';
const absoluteApi = 'https://api.werewolfjudge.eu.org';
const publicStatus = 'https://status.werewolfgamer.com/system/maintenance.json';

function setSwitches(api: boolean, status: boolean) {
  document.documentElement.dataset.mainApi = String(api);
  document.documentElement.dataset.publicMaintenance = String(status);
}

afterEach(() => {
  delete document.documentElement.dataset.mainApi;
  delete document.documentElement.dataset.publicMaintenance;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('uses the API paired with the current full-stack revision', async () => {
  vi.stubEnv('VITE_DEPLOY_ENV', 'production');
  setSwitches(true, true);
  vi.stubEnv('VITE_PUBLIC_MAINTENANCE_URL', publicStatus);
  vi.stubEnv('VITE_CF_API_URL', 'full-stack-preview');
  vi.stubGlobal('location', new URL(site));
  expect((await import('../api')).readPublicMaintenanceUrl()).toBeUndefined();
  expect((await import('../api')).API_BASE_URL).toBe(
    'https://wwgj-pv-713-1234-2-wwgj-sandbox.example.workers.dev',
  );
});

it.each([
  [primary, false, false, absoluteApi, undefined],
  [primary, true, false, `${primary}/_wwgj`, undefined],
  [primary, false, true, absoluteApi, publicStatus],
  [primary, true, true, `${primary}/_wwgj`, publicStatus],
  ['https://werewolfjudge.eu.org', true, true, absoluteApi, undefined],
  ['https://werewolfgamejudge.pages.dev', true, true, absoluteApi, undefined],
  [`${primary}:8443`, true, true, absoluteApi, undefined],
  ['http://werewolfgamer.com', true, true, absoluteApi, undefined],
])(
  'selects production endpoints for %s (API %s, status %s)',
  async (origin, api, status, base, source) => {
    vi.stubGlobal('location', new URL(origin));
    vi.stubEnv('VITE_DEPLOY_ENV', 'production');
    vi.stubEnv('VITE_CF_API_URL', absoluteApi);
    setSwitches(api, status);
    vi.stubEnv('VITE_PUBLIC_MAINTENANCE_URL', 'https://local.example/status');
    const config = await import('../api');
    expect(config.API_BASE_URL).toBe(base);
    expect(config.readPublicMaintenanceUrl()).toBe(source);
  },
);

it('keeps both off without an explicit HTML opt-in even with stale build flags', async () => {
  vi.stubGlobal('location', new URL(primary));
  vi.stubEnv('VITE_DEPLOY_ENV', 'production');
  vi.stubEnv('VITE_CF_API_URL', absoluteApi);
  vi.stubEnv('VITE_MAIN_SAME_ORIGIN_API', 'true');
  vi.stubEnv('VITE_MAIN_PUBLIC_MAINTENANCE', 'true');
  const config = await import('../api');
  expect(config.API_BASE_URL).toBe(absoluteApi);
  expect(config.readPublicMaintenanceUrl()).toBeUndefined();
});

it('does not apply production switches to a local Worker build', async () => {
  vi.stubGlobal('location', new URL(primary));
  vi.stubEnv('VITE_DEPLOY_ENV', 'preview');
  vi.stubEnv('VITE_CF_API_URL', 'http://127.0.0.1:8787');
  setSwitches(true, true);
  const config = await import('../api');
  expect(config.API_BASE_URL).toBe('http://127.0.0.1:8787');
  expect(config.readPublicMaintenanceUrl()).toBeUndefined();
});

it('rejects a bundle-wide same-origin override in production', async () => {
  vi.stubEnv('VITE_DEPLOY_ENV', 'production');
  vi.stubEnv('VITE_CF_API_URL', 'same-origin');
  await expect(import('../api')).rejects.toThrow('Production requires an absolute VITE_CF_API_URL');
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

it('retains an absolute base with the reserved path only on explicit opt-in', async () => {
  vi.stubEnv('VITE_CF_API_URL', 'same-origin');
  vi.stubGlobal('location', new URL('https://example.org:8080/room/1234'));
  expect((await import('../api')).API_BASE_URL).toBe('https://example.org:8080/_wwgj');
});
