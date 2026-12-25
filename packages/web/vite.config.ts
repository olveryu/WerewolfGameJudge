import path from 'node:path';

import babel from '@rolldown/plugin-babel';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import Icons from 'unplugin-icons/vite';
import { defineConfig } from 'vitest/config';

import { bootSplash } from './build-plugins/bootSplash';

const sourceDirectory = path.resolve(import.meta.dirname, 'src');
const engineSourceDirectory = path.resolve(import.meta.dirname, '../game-engine/src');

/**
 * Asset base URL. CI sets the versioned npmmirror CDN address for deploy builds
 * (docs/web-client-rewrite.md §5.10); local, preview and E2E builds serve from the site root.
 */
const assetBase = process.env.WEB_ASSET_BASE ?? '/';
const buildSha = process.env.GITHUB_SHA;
if (buildSha !== undefined && !/^[a-f0-9]{40}$/.test(buildSha)) {
  throw new Error('Invalid GITHUB_SHA for client build');
}

export default defineConfig({
  base: assetBase,
  define: buildSha
    ? { 'import.meta.env.VITE_ROOM_BUILD': JSON.stringify(buildSha.slice(0, 12)) }
    : {},
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    // Ionicons from @iconify-json/ion, inlined as SVG components; only imported icons ship (D2).
    Icons({ compiler: 'jsx', jsx: 'react' }),
    // Sentry debug IDs are stamped into the chunks inside the build, so the bytes Vite writes are
    // the bytes that ship: the boot splash lists each start-up script's size from them, and
    // scripts/build.sh uploads the source maps without an inject step. The plugin makes no Sentry
    // API calls: no upload, no release management (build.sh names the release), no telemetry.
    sentryVitePlugin({
      sourcemaps: { upload: false },
      release: { inject: false, create: false, finalize: false, setCommits: false, deploy: false },
      telemetry: false,
    }),
    bootSplash(),
  ],
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${sourceDirectory}/` },
      // The engine is compiled from source so the bundler can tree-shake it; its package
      // `exports` point at the CommonJS dist build.
      { find: /^@game-judge\/game-engine\//, replacement: `${engineSourceDirectory}/` },
    ],
  },
  build: {
    // ES module-capable WebViews (the Vite 5 "modules" target). The final floor comes from the
    // load_timing user-agent distribution measured in P0.
    target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14'],
    sourcemap: 'hidden',
    // scripts/check-bundle-size.mjs reads the manifest to compute each route's load closure.
    manifest: true,
    // The entry holds all application code except bench/Replay (§5.10) and measured ~3920 kB
    // minified on 2026-11-11. scripts/check-bundle-size.mjs enforces the gzip budgets; this
    // only moves Vite's per-chunk note above the entry's expected size.
    chunkSizeWarningLimit: 4100,
  },
  experimental: {
    // Public files (manifest.json, PWA icons) are not published to the CDN; they stay
    // same-origin on Pages, as the web app manifest must.
    renderBuiltUrl(filename, { type }) {
      return type === 'public' ? `/${filename}` : undefined;
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
