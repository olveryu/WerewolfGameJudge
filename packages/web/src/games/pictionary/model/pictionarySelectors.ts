/** Client-only projections over authoritative Pictionary room state, and the copy they print. */

import {
  isBotOccupant,
  isBotSeat,
  type PictionaryChain,
  type PictionaryEntry,
  type PictionaryMissedEntry,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { getBotDisplayName } from '@game-judge/game-engine/platform/room/getBotDisplayName';

import { relayAuthor, type RelayLeg, type RelayWork } from '@/features/room/model/galleryRelay';

/** A missed relay leg, as the gallery and the review print it. */
export function pictionaryMissedText(entry: PictionaryMissedEntry) {
  return entry.timedOut ? '超时未提交' : '这一棒交了空白';
}

export function pictionaryAlbum(
  state: PictionaryState,
  chain: PictionaryChain,
  index: number,
): RelayWork {
  return {
    key: chain.id,
    gameType: 'pictionary',
    unit: '册',
    eyebrow: `第 ${index + 1} / ${state.config.numberOfPlayers} 本画册`,
    title: `${getPictionarySeatDisplayName(state, chain.originSeat)}的接龙`,
  };
}

export function pictionaryLeg(
  state: PictionaryState,
  entry: PictionaryEntry,
  index: number,
): RelayLeg {
  const kind = entry.kind === 'missed' ? entry.expectedKind : entry.kind;
  return {
    ...relayAuthor(state.participants, entry.authorSeat),
    step: index + 1,
    stepTotal: state.stepIndex + 1,
    form: kind === 'drawing' ? 'drawing' : 'word',
    label:
      entry.kind === 'missed'
        ? '未完成'
        : kind === 'drawing'
          ? '作画'
          : index === 0
            ? '出题'
            : '猜画',
    ...(entry.kind === 'missed' && {
      missedHint:
        kind === 'drawing' ? '原本需要画一幅画' : index === 0 ? '原本需要出题' : '原本需要写下猜测',
    }),
  };
}

export function getPictionarySeatDisplayName(state: PictionaryState, seat: number): string {
  if (state.phase !== 'lobby') {
    const participant = state.participants.find((candidate) => candidate.seat === seat);
    if (participant === undefined) throw new Error('Pictionary participant snapshot is missing');
    return participant.displayName;
  }
  const occupant = state.roster[seat];
  if (occupant != null && !isBotOccupant(occupant)) return occupant.profile.displayName;
  if (isBotSeat(state.roster, seat)) return getBotDisplayName(seat);
  throw new Error(`[FAIL-FAST] Pictionary state references empty seat ${seat}`);
}
