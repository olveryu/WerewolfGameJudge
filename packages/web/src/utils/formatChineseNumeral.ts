/**
 * Chinese numerals in copy (「五项」「第二轮」「两张」) for numbers that come from engine constants.
 * Covers one to ten, the range rules copy needs; anything else is a copy bug and throws.
 */
const CHINESE_DIGITS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const;

/** An ordinal or a bare number: 2 → 二 (「第二轮」). */
export function formatChineseNumeral(value: number): string {
  const numeral = CHINESE_DIGITS[value - 1];
  if (numeral === undefined)
    throw new Error(`[FAIL-FAST] formatChineseNumeral: no Chinese numeral for ${value}`);
  return numeral;
}

/** A count before a measure word: 2 → 两 (「两张」), otherwise as {@link formatChineseNumeral}. */
export function formatChineseCount(value: number): string {
  return value === 2 ? '两' : formatChineseNumeral(value);
}
