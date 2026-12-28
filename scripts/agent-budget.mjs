import { encode } from 'gpt-tokenizer/encoding/o200k_base';
import { readFileSync } from 'node:fs';

export const ROOT_AGENTS_MAX_LINES = 65;
export const ROOT_AGENTS_MAX_BYTES = 32768;
export const ROOT_AGENTS_MAX_TOKENS = 1600;

/** Count a final unterminated line as well. */
export function countLines(text) {
  if (text === '') return 0;
  const lines = text.split('\n');
  return text.endsWith('\n') ? lines.length - 1 : lines.length;
}

export function measure(text) {
  return { lines: countLines(text), bytes: Buffer.byteLength(text), tokens: encode(text).length };
}

// Also runs independently from the base revision, with the candidate blob on stdin.
if (import.meta.main) {
  const result = measure(readFileSync(0, 'utf8'));
  console.log(JSON.stringify(result));
  if (
    !result.lines ||
    result.lines > ROOT_AGENTS_MAX_LINES ||
    result.bytes > ROOT_AGENTS_MAX_BYTES ||
    result.tokens > ROOT_AGENTS_MAX_TOKENS
  ) {
    throw new Error('Root instructions outside approved budget');
  }
}
