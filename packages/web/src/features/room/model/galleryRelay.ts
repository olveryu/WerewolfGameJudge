import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { getRoomOccupantAvatarSeed } from './RoomOccupant';

export interface RelayWork {
  readonly key: string;
  readonly gameType: GameType;
  readonly unit: '册' | '篇';
  readonly eyebrow: string;
  readonly title: string;
}

export interface RelayLeg {
  readonly step: number;
  readonly stepTotal: number;
  readonly author: string;
  readonly avatarSeed: string;
  readonly form: 'word' | 'drawing' | 'passage';
  readonly label: string;
  readonly missedHint?: string;
}

/** Never substitute a later occupant's profile for the author of a completed leg. */
export function relayAuthor(
  participants: readonly { seat: number; displayName: string; userId: string | null }[],
  seat: number,
) {
  const author = participants.find((person) => person.seat === seat);
  if (!author) throw new Error(`[FAIL-FAST] Relay author snapshot missing for seat ${seat}`);
  const { userId, displayName } = author;
  return {
    author: displayName,
    avatarSeed: getRoomOccupantAvatarSeed(
      userId === null ? { kind: 'bot', seat } : { kind: 'human', userId },
    ),
  };
}
