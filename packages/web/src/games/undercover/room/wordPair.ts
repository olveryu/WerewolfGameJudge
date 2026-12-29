import type { UndercoverRound } from '@game-judge/game-engine/games/undercover/public';

import { getRolePortrait } from '../assets/roleAvatars';

/** Blank players have no third word. */
export function wordPair(round: UndercoverRound) {
  return {
    words: [
      { portrait: getRolePortrait('civilian'), label: '平民词', word: round.civilianWord },
      { portrait: getRolePortrait('undercover'), label: '卧底词', word: round.undercoverWord },
    ],
  };
}
