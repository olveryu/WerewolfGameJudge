import { afterEach, expect, it, vi } from 'vitest';

import { API_BASE_URL } from '@/config/api';

import { fetchMaintenance } from '../maintenance';

const url = 'https://status.example.org/system/maintenance.json';
const disabled = { enabled: false, message: 'offline', endsAt: null };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('bypasses the API only on confirmed disabled status and delegates expired flags to the server', async () => {
  vi.stubEnv('VITE_PUBLIC_MAINTENANCE_URL', url);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(disabled))
    .mockResolvedValueOnce(
      Response.json({ ...disabled, enabled: true, endsAt: '2000-01-01T00:00:00Z' }),
    )
    .mockResolvedValueOnce(Response.json(disabled));
  vi.stubGlobal('fetch', fetch);
  expect(await fetchMaintenance()).toEqual(disabled);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    url,
    expect.objectContaining({ cache: 'no-store', credentials: 'omit' }),
  );
  expect(await fetchMaintenance()).toEqual(disabled);
  expect(fetch.mock.calls[2]?.[0]).toBe(`${API_BASE_URL}/maintenance`);
});

it('propagates a missing status object to the existing gate', async () => {
  vi.stubEnv('VITE_PUBLIC_MAINTENANCE_URL', url);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  await expect(fetchMaintenance()).rejects.toThrow('404');
});
