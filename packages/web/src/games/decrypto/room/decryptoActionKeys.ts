import type { DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';

/**
 * The `actionKey`s Decrypto's own room keys submit with, so the room's single-flight submission
 * can tell which key started a command and draw that key busy (`commandSubmitKey`, keyPress.ts).
 */
export const DECRYPTO_ACTION_KEYS = {
  teamMove: (seat: number) => `team:${seat}`,
  encryptor: (team: DecryptoTeam) => `encryptor:${team}`,
  teamsRandomize: 'teams-randomize',
  teamsConfirm: 'teams-confirm',
  cluesSubmit: 'clues-submit',
  guess: (kind: 'decode' | 'intercept') => `guess:${kind}`,
  roundContinue: 'round-continue',
  tiebreakSubmit: 'tiebreak-submit',
  tiebreakJudge: (team: DecryptoTeam) => `tiebreak-judge:${team}`,
  restart: 'restart',
} as const;
