import { init } from '@sentry/react';
import { reactRouterBrowserTracingIntegration } from '@sentry/react/react-router';

import { APP_VERSION } from '@/config/version';
import { invariantEventForSentry } from '@/utils/invariantError';

init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: `werewolfjudge@${APP_VERSION}`,
  enabled: import.meta.env.PROD,
  environment: import.meta.env.PROD
    ? (import.meta.env.VITE_DEPLOY_ENV ?? 'production')
    : 'development',
  tracesSampleRate: 0.2,
  integrations: [reactRouterBrowserTracingIntegration()],
  ignoreErrors: [
    'ResizeObserver loop',
    'ResizeObserver loop completed with undelivered notifications',
    'Non-Error promise rejection captured',
    // WebKit internals injected by the iOS WebView.
    "Can't find variable: __gCrWeb",
  ],
  // Gives a broken invariant its context on whichever path reports it first.
  beforeSend: invariantEventForSentry,
  denyUrls: [/extensions\//i, /^chrome:\/\//i, /^chrome-extension:\/\//i, /^moz-extension:\/\//i],
});
