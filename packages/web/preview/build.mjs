import path from 'node:path';
import process from 'node:process';

import { build } from 'vite';

// Run outside Playwright's TypeScript loader: Vite loads the React compiler through Babel.
const outDir = process.argv[2];
if (!outDir || !path.isAbsolute(outDir))
  throw new Error('Expected an absolute preview output path');
await build({
  root: path.resolve(import.meta.dirname, '..'),
  mode: 'game-preview',
  logLevel: 'warn',
  build: {
    outDir,
    sourcemap: false,
    manifest: false,
    rolldownOptions: { input: { playground: path.join(import.meta.dirname, 'index.html') } },
  },
});
