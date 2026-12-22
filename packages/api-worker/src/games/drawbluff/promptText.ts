/**
 * One Drawbluff prompt has two forms. The key (NFKC + trim) decides identity, duplicates and
 * validation, so width variants of one sentence are one prompt. The text is what players read:
 * the key with half-width punctuation inside Chinese restored to full width, because NFKC folds
 * `，？！：；（）～…` into their ASCII compatibility forms.
 */
import { z } from 'zod';

import { createLogger } from '../../platform/observability/logger';

const log = createLogger('drawbluff-prompt-text');

export const DRAWBLUFF_PROMPT_MAX_LENGTH = 32;

/**
 * Validates a prompt key. Rules run on the NFKC form so full-width digits (３) fold to ASCII and
 * are rejected like ASCII ones. Also used as the submission input schema; the regex (not a refine)
 * makes the digit rule reach submitters through the spec's JSON Schema.
 */
export const drawbluffPromptKeySchema = z
  .string()
  .trim()
  .min(2)
  .max(DRAWBLUFF_PROMPT_MAX_LENGTH)
  .refine(
    (value) =>
      Array.from(value).every((character) => {
        const code = character.codePointAt(0);
        return code !== undefined && code >= 32 && code !== 127;
      }),
    '题目不能包含控制字符',
  )
  // Prompts sit among player-typed fake answers; digits are written as Chinese numerals.
  .regex(/^[^0-9]*$/, '题目不能包含阿拉伯数字');

export interface DrawbluffPrompt {
  /** Display form stored in `drawbluff_words.word`. */
  readonly text: string;
  /** Identity form: `getDrawbluffWordId` hashes it and duplicate checks compare it. */
  readonly key: string;
}

/** Each full-width form's NFKC decomposition is exactly its ASCII source. */
const FULL_WIDTH_PUNCTUATION: Readonly<Record<string, string>> = {
  ',': '，',
  '?': '？',
  '!': '！',
  ':': '：',
  ';': '；',
  '~': '～',
};
const ELLIPSIS_DOTS = '...';
const ELLIPSIS = '…';
/** Han, kana, CJK symbols, and the full-width punctuation this module writes. */
const CHINESE_CONTEXT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u2026\uff01-\uff60]/u;

function isPunctuationRunCharacter(character: string): boolean {
  return character === '.' || FULL_WIDTH_PUNCTUATION[character] !== undefined;
}

/**
 * The nearest character from `start` stepping by `step`, skipping ASCII spaces and the slots a
 * converted `...` run left empty.
 */
function neighbour(characters: readonly string[], start: number, step: 1 | -1): string | undefined {
  let index = start;
  while (characters[index] === ' ' || characters[index] === '') index += step;
  return characters[index];
}

function isChineseContext(character: string | undefined): boolean {
  return character !== undefined && CHINESE_CONTEXT.test(character);
}

/** A run of `, ? ! : ; ~ .`: whole groups of three dots become `…`, any other dot stays. */
function toFullWidthRun(run: readonly string[]): string {
  return run
    .join('')
    .replace(/\.+/g, (dots) =>
      dots.length % ELLIPSIS_DOTS.length === 0
        ? ELLIPSIS.repeat(dots.length / ELLIPSIS_DOTS.length)
        : dots,
    )
    .replace(/[,?!:;~]/g, (character) => FULL_WIDTH_PUNCTUATION[character] ?? character);
}

/**
 * Restores full-width punctuation in an NFKC key. A run of `, ? ! : ; ~ .` converts when the
 * character before or after it (skipping spaces) is Chinese; a matched `(…)` pair converts as
 * a pair when its content or either outer neighbour is Chinese. Punctuation between Latin
 * letters stays half-width, including an English word ending the prompt (`音箱battle!`).
 */
export function toChinesePunctuation(key: string): string {
  const characters = Array.from(key);
  const output = [...characters];

  const openParens: number[] = [];
  for (const [index, character] of characters.entries()) {
    if (character === '(') openParens.push(index);
    if (character !== ')') continue;
    const open = openParens.pop();
    if (open === undefined) continue;
    const isChinese =
      characters.slice(open + 1, index).some(isChineseContext) ||
      isChineseContext(neighbour(characters, open - 1, -1)) ||
      isChineseContext(neighbour(characters, index + 1, 1));
    if (!isChinese) continue;
    output[open] = '（';
    output[index] = '）';
  }

  let index = 0;
  while (index < characters.length) {
    const character = characters[index];
    if (character === undefined || !isPunctuationRunCharacter(character)) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < characters.length && isPunctuationRunCharacter(characters[end] ?? '')) end += 1;
    const isChinese =
      isChineseContext(neighbour(output, index - 1, -1)) ||
      isChineseContext(neighbour(output, end, 1));
    if (isChinese) {
      output[index] = toFullWidthRun(characters.slice(index, end));
      output.fill('', index + 1, end);
    }
    index = end;
  }
  return output.join('');
}

/** NFKC + trim, validated. */
function toDrawbluffPromptKey(raw: string): string {
  return drawbluffPromptKeySchema.parse(raw.normalize('NFKC'));
}

export function parseDrawbluffPrompt(raw: string): DrawbluffPrompt {
  const key = toDrawbluffPromptKey(raw);
  const text = toChinesePunctuation(key);
  if (text.normalize('NFKC') !== key) {
    log.error('prompt text does not fold back to its key', { text, key });
    throw new Error('Drawbluff prompt text does not fold back to its key');
  }
  return { text, key };
}

/** `drawbluff:` + SHA-256 of the key; every punctuation-width variant of a prompt shares it. */
export async function getDrawbluffWordId(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(toDrawbluffPromptKey(raw)),
  );
  return `drawbluff:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
