/** A prebuilt browser run must keep one Worker bundle and its room connections for the run. */
import { fileURLToPath } from 'node:url';
import { unstable_startWorker } from 'wrangler';

const origin = new URL(process.argv[2]);
if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || !origin.port) {
  throw new Error(`Expected a local E2E Worker with an explicit port, got ${origin.origin}`);
}

// Use Wrangler's default local persistence beside the config, as in setup-e2e-api.mjs.
process.chdir(fileURLToPath(new URL('../packages/api-worker/', import.meta.url)));
const worker = await unstable_startWorker({
  config: 'wrangler.e2e.toml',
  dev: {
    remote: false,
    watch: false,
    inspector: false,
    server: { hostname: origin.hostname, port: Number(origin.port) },
  },
});

// Miniflare owns SIGINT/SIGTERM and exits synchronously after its runtime cleanup callbacks.
// The listening server keeps Node alive; dispose explicitly only when rejecting a wrong bind.
const bound = await worker.url;
if (bound.origin !== origin.origin) {
  await worker.dispose();
  throw new Error(`Worker bound to ${bound.origin} instead of ${origin.origin}`);
}
