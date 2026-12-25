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
import { type DecryptoPlayingView, decryptoTeamStatus } from './decryptoPlayingView';

export function buildDecryptoStageHud(
  game: Pick<DecryptoGame, 'round' | 'assignments'>,
  seatCount: number,
  view?: DecryptoPlayingView,
): RoomStageHudModel {
  const title = (team: DecryptoTeam) => {
    const name = DECRYPTO_TEAM_NAMES[team];
    const status = view ? decryptoTeamStatus(view, team) : null;
    return status === null ? name : `${name} · ${status}`;
  };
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
      illustrated: true,
      chipLabel: `名单 ${seatCount} 人`,
      title: '本局玩家',
      sections: {
        kind: 'teams',
        teams: [
          {
            key: 'blue',
            title: title('blue'),
            tone: DECRYPTO_TEAM_TONES.blue,
            seats: seatsOf('blue'),
          },
          {
            key: 'purple',
            title: title('purple'),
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
