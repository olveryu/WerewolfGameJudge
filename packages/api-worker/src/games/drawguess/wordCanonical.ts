/** Canonical DrawGuess word form: the one normalization every editorial and draw path shares. */
import { Converter } from 'opencc-js/t2cn';
import { z } from 'zod';

const toSimplified = Converter({ from: 't', to: 'cn' });

/** 2–8 个汉字（CJK 主体区 + 扩展 A），只收简体。 */
export const drawGuessWordSchema = z
  .string()
  .trim()
  .min(2)
  .max(8)
  .regex(/^[\u3400-\u4dbf\u4e00-\u9fff]+$/);

/** 繁简归一 + NFKC，与出题时的归一口径一致。 */
export function canonicalizeDrawGuessWord(word: string): string {
  return drawGuessWordSchema.parse(toSimplified(word.normalize('NFKC')).trim());
}
