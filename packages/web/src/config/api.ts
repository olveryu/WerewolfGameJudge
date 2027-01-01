/**
 * API and site URL configuration. Only primary-site switches come from the deployed HTML.
 * The API URL is set per mode (`.env.production`, `.env.test`) or by the environment
 * (the dev script and E2E builds point it at a local Worker). Only full-stack
 * previews discover their paired API Worker after deployment.
 */

import { DEFAULT_API_TIMEOUT_MS, parseApiTimeoutMs } from './apiTimeout';

// Pages serves one bundle on multiple origins. Only the primary site owns these routes.
const production = import.meta.env.VITE_DEPLOY_ENV === 'production';
const primarySite =
  production &&
  import.meta.env.VITE_CF_API_URL !== 'full-stack-preview' &&
  location.origin === 'https://werewolfgamer.com';
const sameOriginApi = primarySite && document.documentElement.dataset.mainApi === 'true';
const publicMaintenance =
  primarySite && document.documentElement.dataset.publicMaintenance === 'true';

function readApiBaseUrl(): string {
  const url = import.meta.env.VITE_CF_API_URL;
  if (url === 'full-stack-preview') {
    const match =
      /^https:\/\/(wwgj-pv-[1-9]\d*-[1-9]\d*-[1-9]\d*-wwgj-sandbox)-web\.([a-z0-9-]+)\.workers\.dev$/.exec(
        location.origin,
      );
    if (!match) throw new Error('[FAIL-FAST] Unexpected full-stack preview origin');
    return `https://${match[1]}.${match[2]}.workers.dev`;
  }
  if (url === 'same-origin') {
    if (production) throw new Error('[FAIL-FAST] Production requires an absolute VITE_CF_API_URL');
    return `${location.origin}/_wwgj`;
  }
  if (url === undefined || url === '') {
    throw new Error(
      `[FAIL-FAST] VITE_CF_API_URL is not set for Vite mode "${import.meta.env.MODE}"`,
    );
  }
  return sameOriginApi ? `${location.origin}/_wwgj` : url;
}

/** Select the public source before fetching; never retry a failed read against another source. */
export function readPublicMaintenanceUrl(): string | undefined {
  if (import.meta.env.VITE_CF_API_URL === 'full-stack-preview') return undefined;
  if (!production) return import.meta.env.VITE_PUBLIC_MAINTENANCE_URL;
  return publicMaintenance ? 'https://status.werewolfgamer.com/system/maintenance.json' : undefined;
}

/** Cloudflare Workers API base URL. */
export const API_BASE_URL: string = readApiBaseUrl();

/** API request timeout in ms; see {@link DEFAULT_API_TIMEOUT_MS}. */
export const API_TIMEOUT_MS: number =
  parseApiTimeoutMs(import.meta.env.VITE_API_TIMEOUT_MS) ?? DEFAULT_API_TIMEOUT_MS;
