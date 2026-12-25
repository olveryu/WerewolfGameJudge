import type { DecryptoHistoryEntry } from '@game-judge/game-engine/games/decrypto/public';

import { countDecryptoPastClues, decryptoCluesByNumber, decryptoRoundRows } from '../decryptoNotes';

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
  it('compares both teams against the clue’s actual number, not the column index', () => {
    const [second, first] = decryptoRoundRows(HISTORY);
    if (!first || !second) throw new Error('Expected two history entries');
    expect(first.comparison.columns[0]).toEqual({
      subject: '拖把',
      reference: '4',
      answers: [{ value: '4', correct: true }],
    });
    expect(second.comparison.columns[1]).toEqual({
      subject: '岩浆',
      reference: '3',
      answers: [
        { value: '2', correct: false },
        { value: '3', correct: true },
      ],
    });
  });

  it('lists rounds newest first with each clue’s real number and the round’s marks', () => {
    const rows = decryptoRoundRows(HISTORY);
    expect(rows.map((row) => row.round)).toEqual([2, 1]);
    expect(rows[0]?.comparison).toMatchObject({
      verdict: '误解 +1 · 被拦截',
      passed: false,
      columns: [
        { reference: '1', subject: '果园' },
        { reference: '3', subject: '岩浆' },
        { reference: '2', subject: '过河' },
      ],
    });
    expect(rows[1]?.comparison).toMatchObject({
      answers: ['蓝队解码'],
      verdict: '解对',
      passed: true,
    });
  });
});
