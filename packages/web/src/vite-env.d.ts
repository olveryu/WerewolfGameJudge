/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Short commit identifier injected by the CI build. */
  readonly VITE_ROOM_BUILD?: string;
  /** Sentry DSN; set by the deploy build. */
  readonly VITE_SENTRY_DSN?: string;
  /** Deployment target set by the Pages build script. */
  readonly VITE_DEPLOY_ENV?: string;
  /** API Worker base URL; from `.env.production` / `.env.test` or the environment. Required. */
  readonly VITE_CF_API_URL?: string;
  readonly VITE_MAIN_SAME_ORIGIN_API?: string;
  readonly VITE_MAIN_PUBLIC_MAINTENANCE?: string;
  /** Non-production status source for local integration testing. */
  readonly VITE_PUBLIC_MAINTENANCE_URL?: string;
  /** API request timeout in ms; defaults to 12000. */
  readonly VITE_API_TIMEOUT_MS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
