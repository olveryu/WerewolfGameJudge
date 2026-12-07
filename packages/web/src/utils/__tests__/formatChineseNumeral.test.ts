import { describe, expect, it } from 'vitest';

import { formatChineseCount, formatChineseNumeral } from '@/utils/formatChineseNumeral';

describe('formatChineseNumeral', () => {
  it.each([
    [1, '一'],
    [2, '二'],
    [3, '三'],
    [8, '八'],
    [10, '十'],
  ])('writes %i as %s', (value, numeral) => {
    expect(formatChineseNumeral(value)).toBe(numeral);
  });

  it.each([0, 11, 2.5, -1])('throws for %d', (value) => {
    expect(() => formatChineseNumeral(value)).toThrow(
      `[FAIL-FAST] formatChineseNumeral: no Chinese numeral for ${value}`,
    );
  });
});

describe('formatChineseCount', () => {
  it('writes 2 as 两 before a measure word', () => {
    expect(formatChineseCount(2)).toBe('两');
  });

  it('writes other counts as plain numerals', () => {
    expect(formatChineseCount(3)).toBe('三');
    expect(formatChineseCount(6)).toBe('六');
  });

  it('throws outside one to ten', () => {
    expect(() => formatChineseCount(0)).toThrow('no Chinese numeral for 0');
  });
});
