/**
 * DrawGuess pinyin hint: the only place a word's per-character initials are derived.
 *
 * The hint is derived data, so it is never stored; word dealing computes it for the three
 * choices it hands out. Readings come from pinyin-pro's default reading plus
 * {@link DRAWGUESS_READING_OVERRIDES} for polyphonic words whose default reading is wrong.
 */
import { customPinyin, pinyin, polyphonic } from 'pinyin-pro';

import { canonicalizeDrawGuessWord } from './wordCanonical';

/**
 * Word-level readings that differ from pinyin-pro's default (word → full pinyin with tones,
 * one syllable per character). A correction lands here through a code change, then every
 * published word picks it up on the next draw.
 */
export const DRAWGUESS_READING_OVERRIDES: Readonly<Record<string, string>> = {
  船长: 'chuán zhǎng',
  洗车行: 'xǐ chē háng',
  排行榜: 'pái háng bǎng',
  刨子: 'bào zi',
  刨丝器: 'bào sī qì',
  雪茄: 'xuě jiā',
  系鞋带: 'jì xié dài',
  湖泊: 'hú pō',
  电饼铛: 'diàn bǐng chēng',
  黑猫警长: 'hēi māo jǐng zhǎng',
  弹珠: 'dàn zhū',
  粘毛器: 'zhān máo qì',
  不粘锅: 'bù zhān guō',
};

customPinyin(DRAWGUESS_READING_OVERRIDES);

export type DrawGuessPinyinInitialsFailure = 'countMismatch' | 'invalidCharacter';

/** A word whose hint cannot be derived; callers decide whether that rejects one item or fails. */
export class DrawGuessPinyinInitialsError extends Error {
  constructor(
    readonly word: string,
    readonly reason: DrawGuessPinyinInitialsFailure,
    message: string,
  ) {
    super(message);
    this.name = 'DrawGuessPinyinInitialsError';
  }
}

const TWO_LETTER_INITIALS = ['zh', 'ch', 'sh'] as const;

/**
 * Hint letters for one toneless syllable: zh/ch/sh keep both letters, every other syllable
 * (including y/w and zero-initial syllables such as "an", "e") gives its first letter.
 */
export function syllableInitial(syllable: string): string {
  const twoLetter = TWO_LETTER_INITIALS.find((initial) => syllable.startsWith(initial));
  return twoLetter ?? syllable.slice(0, 1);
}

/**
 * 逐字取拼音提示，空格分隔（如 "d x m"、"ch q"）。
 * 声母有双字母（zh/ch/sh），所以按空格切分后的段数才与字数相等。
 *
 * @throws {DrawGuessPinyinInitialsError} when the syllable count differs from the character
 *   count or a part is not plain a–z.
 */
export function toPinyinInitials(word: string): string {
  const canonical = canonicalizeDrawGuessWord(word);
  const syllables = pinyin(canonical, { toneType: 'none', type: 'array' });
  const initials = syllables.map(syllableInitial);
  if (initials.length !== [...canonical].length) {
    throw new DrawGuessPinyinInitialsError(
      canonical,
      'countMismatch',
      `DrawGuess 拼音首字母数量与字数不符: ${canonical}`,
    );
  }
  if (!initials.every((part) => /^[a-z]+$/.test(part))) {
    throw new DrawGuessPinyinInitialsError(
      canonical,
      'invalidCharacter',
      `DrawGuess 拼音首字母含非法字符: ${canonical}`,
    );
  }
  return initials.join(' ');
}

/** One character whose readings would give the hint different letters. */
export interface DrawGuessHintAmbiguity {
  readonly index: number;
  readonly character: string;
  readonly initials: readonly string[];
}

/**
 * Characters of a word whose candidate readings yield more than one hint letter, for the
 * pre-publication audit. A word in {@link DRAWGUESS_READING_OVERRIDES} has a settled reading,
 * so it reports none (pinyin-pro's `polyphonic` ignores `customPinyin`). Comparing the derived
 * hint letters rather than the initials alone also catches zero-initial characters such as 阿.
 */
export function listHintAmbiguities(word: string): DrawGuessHintAmbiguity[] {
  const canonical = canonicalizeDrawGuessWord(word);
  if (Object.hasOwn(DRAWGUESS_READING_OVERRIDES, canonical)) return [];
  const readings = polyphonic(canonical, { type: 'array', toneType: 'none' });
  const characters = [...canonical];
  if (readings.length !== characters.length) {
    throw new DrawGuessPinyinInitialsError(
      canonical,
      'countMismatch',
      `DrawGuess 多音字读音数量与字数不符: ${canonical}`,
    );
  }
  return characters.flatMap((character, index) => {
    const initials = [...new Set((readings[index] ?? []).map(syllableInitial))];
    return initials.length < 2 ? [] : [{ index, character, initials }];
  });
}
