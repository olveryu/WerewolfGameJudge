import type { DecryptoHistoryEntry } from '@game-judge/game-engine/games/decrypto/public';

import { countDecryptoPastClues, decryptoCluesByNumber, decryptoRoundRows } from '../decryptoNotes';
import { getDecryptoRoundMarks } from '../decryptoTask';

/** Round 1 decoded right; round 2 misdecoded and intercepted. */
const HISTORY: readonly DecryptoHistoryEntry[] = [
  {
    round: 1,
    team: 'blue',
    code: [4, 1, 3],
    clues: ['拖把', '红', '冷'],
    decode: [4, 1, 3],
    intercept: null,
  },
  {
    round: 2,
    team: 'blue',
    code: [1, 3, 2],
    clues: ['果园', '岩浆', '过河'],
    decode: [1, 2, 3],
    intercept: [1, 3, 2],
  },
];

describe('decryptoCluesByNumber', () => {
  it('lists every number newest round first, with unused numbers empty', () => {
    expect(decryptoCluesByNumber(HISTORY)).toEqual({
      1: [
        { round: 2, clue: '果园' },
        { round: 1, clue: '红' },
      ],
      2: [{ round: 2, clue: '过河' }],
      3: [
        { round: 2, clue: '岩浆' },
        { round: 1, clue: '冷' },
      ],
      4: [{ round: 1, clue: '拖把' }],
    });
    expect(decryptoCluesByNumber([])).toEqual({ 1: [], 2: [], 3: [], 4: [] });
  });

  it('counts three clues per played round', () => {
    expect(countDecryptoPastClues(decryptoCluesByNumber(HISTORY))).toBe(6);
  });

  it('fails fast on a number outside 1–4, naming the round', () => {
    const broken: DecryptoHistoryEntry = { ...HISTORY[1]!, round: 5, code: [1, 5, 2] };
    expect(() => decryptoCluesByNumber([broken])).toThrow(
      '[FAIL-FAST] Decrypto code number 5 in round 5',
    );
  });
});

describe('decryptoRoundRows', () => {
  it('lists rounds newest first with each clue’s real number and the round’s marks', () => {
    const rows = decryptoRoundRows(HISTORY);
    expect(rows.map((row) => row.round)).toEqual([2, 1]);
    expect(rows[0]).toEqual({
      round: 2,
      clues: [
        { number: 1, clue: '果园' },
        { number: 3, clue: '岩浆' },
        { number: 2, clue: '过河' },
      ],
      decode: [1, 2, 3],
      intercept: [1, 3, 2],
      marks: { decodedRight: false, intercepted: true },
    });
    expect(rows[1]?.intercept).toBeNull();
    expect(rows[1]?.marks).toEqual({ decodedRight: true, intercepted: false });
    for (const [index, row] of rows.toReversed().entries())
      expect(row.marks).toEqual(getDecryptoRoundMarks(HISTORY[index]!));
  });
});
