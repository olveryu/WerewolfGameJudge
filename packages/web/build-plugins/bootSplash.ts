import path from 'node:path';
import { gzipSync } from 'node:zlib';

import type { IndexHtmlTransformContext, Plugin } from 'vite';

type OutputBundle = NonNullable<IndexHtmlTransformContext['bundle']>;
type OutputChunk = NonNullable<IndexHtmlTransformContext['chunk']>;

const packageDirectory = path.resolve(import.meta.dirname, '..');
const BOOT_SPLASH_SOURCE = 'src/boot/bootSplash.ts';
const BOOT_SPLASH_ENTRY = 'bootSplash';
/** Stands in for the `#boot-assets` JSON until generateBundle knows the final script sizes. */
const BOOT_ASSETS_PLACEHOLDER = '__BOOT_ASSETS__';

function requireOutput(bundle: OutputBundle, fileName: string): OutputBundle[string] {
  const output = bundle[fileName];
  if (output === undefined) throw new Error(`Boot splash: ${fileName} is not in the bundle`);
  return output;
}

/** The files the HTML entry loads before the app starts: its chunk, static imports and their CSS. */
function collectStartupFiles(
  chunk: OutputChunk,
  bundle: OutputBundle,
  files = new Set<string>(),
): Set<string> {
  if (files.has(chunk.fileName)) return files;
  files.add(chunk.fileName);
  for (const cssFile of chunk.viteMetadata?.importedCss ?? []) files.add(cssFile);
  for (const importedFile of chunk.imports) {
    const imported = requireOutput(bundle, importedFile);
    if (imported.type !== 'chunk') throw new Error(`Boot splash: ${importedFile} is not a chunk`);
    collectStartupFiles(imported, bundle, files);
  }
  return files;
}

function outputBytes(output: OutputBundle[string]): Buffer {
  return Buffer.from(output.type === 'chunk' ? output.code : output.source);
}

/** Replaces a tag Vite wrote into index.html; a tag found other than exactly once fails the build. */
function replaceTag(html: string, tag: string, replacement: string): string {
  const parts = html.split(tag);
  if (parts.length !== 2) {
    throw new Error(
      `Boot splash: expected one \`${tag}\` in index.html, found ${parts.length - 1}`,
    );
  }
  return parts.join(replacement);
}

/**
 * Builds src/boot/bootSplash.ts as its own entry and loads it ahead of the app. The app's start-up
 * scripts (the entry and the chunks it imports) become `<link rel=preload as=fetch crossorigin>`:
 * the splash reads them as streams to show real download progress, then adds the entry's module
 * script, which runs from the HTTP cache (src/boot/bootSplash.ts). `#boot-assets` names the entry
 * and lists each start-up script with its gzip and decoded sizes. The stylesheet keeps its own
 * `<link>`: it blocks rendering, so it is in before the splash paints. A module script listed in
 * index.html would be bundled into the app entry and run only after it loads.
 *
 * Vite still rewrites chunk code after transformIndexHtml (preload dependency lists), so the sizes
 * are measured in a post generateBundle hook, on the code that is written out.
 */
export function bootSplash(): Plugin {
  let base = '/';
  let startup: { readonly entry: string; readonly scripts: readonly string[] } | null = null;
  return {
    name: 'boot-splash',
    config: () => ({
      build: {
        rolldownOptions: {
          input: {
            index: path.resolve(packageDirectory, 'index.html'),
            [BOOT_SPLASH_ENTRY]: path.resolve(packageDirectory, BOOT_SPLASH_SOURCE),
          },
        },
      },
    }),
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk, path: htmlPath }) {
        if (htmlPath.startsWith('/preview/')) return [];
        if (bundle === undefined || chunk === undefined) {
          return [
            {
              tag: 'script',
              attrs: { type: 'module', src: `${base}${BOOT_SPLASH_SOURCE}` },
              injectTo: 'head-prepend',
            },
          ];
        }
        const bootChunk = Object.values(bundle).find(
          (output) =>
            output.type === 'chunk' && output.isEntry && output.name === BOOT_SPLASH_ENTRY,
        );
        if (bootChunk === undefined) throw new Error('Boot splash: entry chunk missing');
        const scripts = [...collectStartupFiles(chunk, bundle)].filter((fileName) =>
          fileName.endsWith('.js'),
        );
        let startHtml = html;
        for (const fileName of scripts) {
          const url = `${base}${fileName}`;
          startHtml = replaceTag(
            startHtml,
            fileName === chunk.fileName
              ? `<script type="module" crossorigin src="${url}"></script>`
              : `<link rel="modulepreload" crossorigin href="${url}">`,
            `<link rel="preload" as="fetch" crossorigin href="${url}">`,
          );
        }
        startup = { entry: chunk.fileName, scripts };
        return {
          html: startHtml,
          tags: [
            {
              tag: 'script',
              attrs: { type: 'application/json', id: 'boot-assets' },
              children: BOOT_ASSETS_PLACEHOLDER,
              injectTo: 'head-prepend',
            },
            {
              tag: 'script',
              attrs: { type: 'module', crossorigin: true, src: `${base}${bootChunk.fileName}` },
              injectTo: 'head-prepend',
            },
          ],
        };
      },
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (startup === null) return;
        const html = requireOutput(bundle, 'index.html');
        if (html.type !== 'asset' || typeof html.source !== 'string') {
          throw new Error('Boot splash: index.html is not a text asset');
        }
        const assets = {
          entry: `${base}${startup.entry}`,
          files: startup.scripts.map((fileName) => {
            const bytes = outputBytes(requireOutput(bundle, fileName));
            return {
              url: `${base}${fileName}`,
              bytes: gzipSync(bytes).length,
              decodedBytes: bytes.length,
            };
          }),
        };
        html.source = replaceTag(html.source, BOOT_ASSETS_PLACEHOLDER, JSON.stringify(assets));
      },
    },
  };
}
