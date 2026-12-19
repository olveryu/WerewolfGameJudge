// Boot splash byte gate. The splash drives its progress bar from the `#boot-assets` list in
// index.html: each start-up script with the decoded size the build measured. Runs on a finished
// build directory (default packages/web/dist) and fails when a listed size is not the size of
// the file that ships, so a step that rewrites the scripts after `vite build` fails the build
// instead of the page.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

const distDirectory = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../dist'));
const html = readFileSync(path.join(distDirectory, 'index.html'), 'utf8');

const listing = /<script type="application\/json" id="boot-assets">([^<]*)<\/script>/.exec(html);
if (listing === null) {
  throw new Error(`Boot assets: no #boot-assets list in ${distDirectory}/index.html`);
}

const { files } = JSON.parse(listing[1]);
if (!Array.isArray(files) || files.length === 0) {
  throw new Error('Boot assets: #boot-assets lists no files');
}

const mismatches = files.flatMap(({ url, decodedBytes }) => {
  // Start-up scripts are hashed chunks under assets/, served from the asset base.
  const filePath = path.join(
    distDirectory,
    'assets',
    path.posix.basename(new URL(url, 'file:///').pathname),
  );
  if (!existsSync(filePath)) return [`${url}: listed, but ${filePath} is missing`];
  const shippedBytes = statSync(filePath).size;
  return shippedBytes === decodedBytes
    ? []
    : [`${url}: listed ${decodedBytes} B, ships ${shippedBytes} B`];
});

if (mismatches.length > 0) {
  process.stderr.write(`Boot assets check failed (${distDirectory}):\n${mismatches.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(
  `boot assets: ${files.length} start-up script size(s) match ${distDirectory}\n`,
);
