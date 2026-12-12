/**
 * The stage HUD's model: the round chip (the teams' counts draw in the context slot,
 * `DecryptoHudTeams`) and the roster sheet with one section per team. The room screen and the UI
 * gallery's stage-HUD page both read it.
 */
import {
  DECRYPTO_MAX_ROUNDS,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';

import type { RoomStageHudModel } from '@/features/room/model/RoomStage';

import { DECRYPTO_TEAM_NAMES, DECRYPTO_TEAM_TONES } from '../model/decryptoTask';

export function buildDecryptoStageHud(
  game: Pick<DecryptoGame, 'round' | 'assignments'>,
  seatCount: number,
): RoomStageHudModel {
  const seatsOf = (team: DecryptoTeam) =>
    Object.entries(game.assignments)
      .filter(([, assigned]) => assigned === team)
      .map(([seat]) => Number(seat));
  return {
    rosterPlacement: 'primary',
    chips: [
      {
        key: 'round',
        label: `${game.round}/${DECRYPTO_MAX_ROUNDS} 轮`,
        compact: {
          label: `${game.round}/${DECRYPTO_MAX_ROUNDS}`,
          spoken: `第 ${game.round} 轮，共 ${DECRYPTO_MAX_ROUNDS} 轮`,
        },
        detail: null,
        tone: 'accent',
      },
    ],
    secondaryChips: [],
    timer: null,
    roster: {
      chipLabel: `名单 ${seatCount} 人`,
      title: '本局玩家',
      sections: {
        kind: 'teams',
        teams: [
          {
            key: 'blue',
            title: DECRYPTO_TEAM_NAMES.blue,
            tone: DECRYPTO_TEAM_TONES.blue,
            seats: seatsOf('blue'),
          },
          {
            key: 'purple',
            title: DECRYPTO_TEAM_NAMES.purple,
            tone: DECRYPTO_TEAM_TONES.purple,
            seats: seatsOf('purple'),
          },
        ],
      },
      pendingLabel: '参与中',
      isUrgent: false,
    },
  };
}
