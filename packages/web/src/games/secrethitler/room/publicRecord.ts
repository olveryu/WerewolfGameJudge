import {
  getSecrethitlerRoleCounts,
  type SecrethitlerView,
  type SecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';

import { rosterSeatPlayer } from '@/features/room/model/createRoomSeatDataSource';
import { rankingAvatarForPlayer } from '@/features/room/model/rankingAvatar';

import { formatSecrethitlerVoteMode } from './secrethitlerPresentation';

/** The starting roster is determined by the table size, not the survivors. */
export function publicLineup({ config }: SecrethitlerView) {
  const counts = getSecrethitlerRoleCounts(config.numberOfPlayers);
  return {
    settings: [
      { icon: 'ballot', label: '投票方式', value: formatSecrethitlerVoteMode(config.voteMode) },
    ],
    sections: [
      {
        title: '自由派',
        tone: 'villager',
        items: [{ roleId: 'liberal', displayName: '自由派', count: counts.liberal }],
      },
      {
        title: '法西斯',
        tone: 'wolf',
        items: [
          { roleId: 'fascist', displayName: '法西斯', count: counts.fascist },
          { roleId: 'hitler', displayName: '希特勒', count: counts.hitler },
        ],
      },
    ],
  } as const;
}

/** Resolve the public portrait for a recorded participant. */
export function recordAvatar(state: SecrethitlerView, seat: number) {
  const occupant = state.roster[seat];
  if (!occupant) throw new Error(`[FAIL-FAST] Missing government participant ${seat}`);
  return rankingAvatarForPlayer(rosterSeatPlayer(occupant, seat));
}

/** Pending and secret ballots never enter the shared component. */
export function governmentBallots(
  state: SecrethitlerView,
  record: SecrethitlerViewModel['history']['governments'][number],
) {
  if (state.config.voteMode !== 'public' || record.outcome === 'pending') return undefined;
  return record.votes?.map(({ seat, vote }) => ({
    seat,
    approved: vote === 'ja',
    avatar: recordAvatar(state, seat),
  }));
}
