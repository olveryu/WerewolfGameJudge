/** The one DrawGuess hint rule: per-character letters, the reading table, and its failures. */
import { clearCustomDict, customPinyin, pinyin } from 'pinyin-pro';
import { describe, expect, it } from 'vitest';

import {
  DRAWGUESS_READING_OVERRIDES,
  DrawGuessPinyinInitialsError,
  listHintAmbiguities,
  syllableInitial,
  toPinyinInitials,
} from '../pinyinInitials';

/** pinyin-pro's default reading, read with the project table removed and restored afterwards. */
function withoutReadingTable<T>(read: () => T): T {
  clearCustomDict('pinyin');
  try {
    return read();
  } finally {
    customPinyin(DRAWGUESS_READING_OVERRIDES);
  }
}

/** The hint the code produced before the reading table: pinyin-pro initial, else first letter. */
function libraryDefaultInitials(word: string): string {
  return withoutReadingTable(() => {
    const consonants = pinyin(word, { pattern: 'initial', toneType: 'none', type: 'array' });
    const firsts = pinyin(word, { pattern: 'first', toneType: 'none', type: 'array' });
    return consonants
      .map((consonant, index) => (consonant.length > 0 ? consonant : firsts[index]))
      .join(' ');
  });
}

describe('toPinyinInitials', () => {
  it.each([
    ['船长', 'ch zh'],
    ['洗车行', 'x ch h'],
    ['排行榜', 'p h b'],
    ['刨子', 'b z'],
    ['雪茄', 'x j'],
    ['系鞋带', 'j x d'],
    ['湖泊', 'h p'],
    ['电饼铛', 'd b ch'],
    ['黑猫警长', 'h m j zh'],
    ['刨丝器', 'b s q'],
    ['弹珠', 'd zh'],
    ['粘毛器', 'zh m q'],
    ['不粘锅', 'b zh g'],
  ])('reads %s from the reading table as %s', (word, initials) => {
    expect(toPinyinInitials(word)).toBe(initials);
  });

  it.each(['弹球机', '骰子', '骰子盅', '情趣骰子', '摇骰子'])(
    'keeps the library reading for %s, which is not in the table',
    (word) => {
      expect(DRAWGUESS_READING_OVERRIDES).not.toHaveProperty(word);
      expect(toPinyinInitials(word)).toBe(libraryDefaultInitials(word));
    },
  );

  it('keeps zh/ch/sh whole and hints zero-initial characters with their first letter', () => {
    expect(toPinyinInitials('大熊猫')).toBe('d x m');
    expect(toPinyinInitials('自行车')).toBe('z x ch');
    expect(toPinyinInitials('沙发')).toBe('sh f');
    expect(toPinyinInitials('企鹅')).toBe('q e');
    expect(toPinyinInitials('埃菲尔铁塔')).toBe('a f e t t');
    expect(toPinyinInitials('安全屋')).toBe('a q w');
  });

  it('matches the previous library-default hint for words outside the table', () => {
    for (const word of ['长颈鹿', '乌鸦', '鱼缸', '绿茶', '女孩', '儿童', '熊猫', '月亮', '玉米']) {
      expect(toPinyinInitials(word)).toBe(libraryDefaultInitials(word));
    }
  });

  it('derives the hint from the canonical simplified word', () => {
    expect(toPinyinInitials('大熊貓')).toBe('d x m');
  });

  it('fails with the word and reason when a character has no pinyin', () => {
    expect(() => toPinyinInitials('㐀㐁')).toThrow(DrawGuessPinyinInitialsError);
    expect(() => toPinyinInitials('㐀㐁')).toThrow('㐀㐁');
    expect(() => toPinyinInitials('㐀㐁')).toThrow(
      expect.objectContaining({ word: '㐀㐁', reason: 'invalidCharacter' }),
    );
  });
});

describe('a reading-table entry with the wrong syllable count', () => {
  it('fails the hint instead of handing the guesser a shifted or empty letter', () => {
    // pinyin-pro pads a short custom reading with '' per missing character.
    customPinyin({ 大熊猫: 'dà xióng' });
    try {
      expect(() => toPinyinInitials('大熊猫')).toThrow(
        expect.objectContaining({ word: '大熊猫', reason: 'invalidCharacter' }),
      );
    } finally {
      clearCustomDict('pinyin');
      customPinyin(DRAWGUESS_READING_OVERRIDES);
    }
    expect(toPinyinInitials('大熊猫')).toBe('d x m');
  });
});

describe('syllableInitial', () => {
  it.each([
    ['zhang', 'zh'],
    ['chuan', 'ch'],
    ['shan', 'sh'],
    ['zi', 'z'],
    ['ci', 'c'],
    ['si', 's'],
    ['yue', 'y'],
    ['wu', 'w'],
    ['an', 'a'],
    ['e', 'e'],
    ['lü', 'l'],
  ])('gives %s the letters %s', (syllable, initial) => {
    expect(syllableInitial(syllable)).toBe(initial);
  });
});

describe('DRAWGUESS_READING_OVERRIDES', () => {
  const TONED_SYLLABLE = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+$/;

  it.each(Object.entries(DRAWGUESS_READING_OVERRIDES))(
    '%s has one lower-case toned syllable per character',
    (word, reading) => {
      const syllables = reading.split(' ');
      expect(syllables).toHaveLength([...word].length);
      for (const syllable of syllables) expect(syllable).toMatch(TONED_SYLLABLE);
    },
  );

  it.each(Object.entries(DRAWGUESS_READING_OVERRIDES))(
    '%s differs from the library default, so the entry is not dead data',
    (word, reading) => {
      const libraryReading = withoutReadingTable(() => pinyin(word));
      expect(libraryReading).not.toBe(reading);
      expect(pinyin(word)).toBe(reading);
    },
  );
});

describe('listHintAmbiguities', () => {
  it('flags a character whose readings give different hint letters', () => {
    expect(listHintAmbiguities('银行卡')).toEqual(
      expect.arrayContaining([expect.objectContaining({ index: 1, character: '行' })]),
    );
  });

  it('flags a zero-initial polyphonic character that an initial-only check would miss', () => {
    const ambiguities = listHintAmbiguities('阿姨');
    expect(ambiguities.map(({ index, character }) => [index, character])).toEqual([[0, '阿']]);
    expect(ambiguities[0]?.initials).toEqual(expect.arrayContaining(['a', 'e']));
  });

  it('does not flag words whose reading the table settles, or words without polyphony', () => {
    expect(listHintAmbiguities('排行榜')).toEqual([]);
    expect(listHintAmbiguities('西瓜')).toEqual([]);
  });
});
