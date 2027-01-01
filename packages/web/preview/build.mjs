import path from 'node:path';
import process from 'node:process';

import { build } from 'vite';

// Run outside Playwright's TypeScript loader: Vite loads the React compiler through Babel.
const root = path.resolve(import.meta.dirname, '..');
const serve = process.argv[2] === '--serve';
const port = Number(process.argv[3] ?? 5187);
const outDir = serve
  ? path.join(root, `node_modules/.cache/playground-dist-${port}`)
  : process.argv[2];
if (!outDir || !path.isAbsolute(outDir))
  throw new Error('Expected an absolute preview output path');
const watcher = await build({
  root,
  mode: 'game-preview',
  define: { 'import.meta.env.LOCAL_REVIEW': JSON.stringify(serve) },
  logLevel: 'warn',
  build: {
    watch: serve ? {} : null,
    outDir,
    sourcemap: false,
    manifest: false,
    rolldownOptions: { input: { playground: path.join(import.meta.dirname, 'index.html') } },
  },
});
if (serve) {
  const { reviewMiddleware } = await import('../../../scripts/lib/playgroundReview.mjs');
  const { serveGallery } = await import('../build-plugins/previewGallery.ts');
  let server;
  let ready = Promise.resolve();
  watcher.on('event', (event) => {
    if (event.code === 'ERROR') process.stderr.write(`${event.error.stack}\n`);
    if (event.code !== 'END') return;
    ready = ready.then(async () => {
      server ??= await serveGallery(root, outDir, port, true, reviewMiddleware(port));
      await server.refresh();
      process.stdout.write(`Playground: ${server.origin}/preview/ · 构建完成，刷新页面查看新版\n`);
    });
  });
}
