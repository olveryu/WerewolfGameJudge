/** Story Relay presentation projections; writing views never receive whole-story history. */

import {
  type StoryRelayChain,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import { relayAuthor, type RelayLeg, type RelayWork } from '@/features/room/model/galleryRelay';

/** A blank hand-off, as the gallery and the review print it. */
export function storyRelayBlankText(kind: 'empty' | 'timeout') {
  return kind === 'timeout' ? '超时未提交' : '（空白）';
}

/** Reveals only the monotonic server-authorized prefix, or the complete terminal fragments. */
export function getStoryRelayVisibleStories(state: StoryRelayState): readonly StoryRelayChain[] {
  if (state.phase === 'ended') return state.chains;
  if (state.phase !== 'gallery' || state.gallery === null) return [];
  const revealedPosition = state.gallery.revealedPosition;
  return state.chains.map((chain, chainIndex) => ({
    ...chain,
    entries: chain.entries.filter(
      (_, stepIndex) => chainIndex * state.config.numberOfPlayers + stepIndex <= revealedPosition,
    ),
  }));
}

export function relayStory(
  state: StoryRelayState,
  chain: StoryRelayChain,
  index: number,
): RelayWork {
  const opening = chain.entries[0];
  if (!opening) throw new Error('[FAIL-FAST] Story Relay gallery story has no opening');
  return {
    key: chain.id,
    gameType: 'storyrelay',
    unit: '篇',
    eyebrow: `第 ${index + 1} / ${state.chains.length} 篇`,
    title: `${relayAuthor(state.participants, opening.authorSeat).author}开头的故事`,
  };
}

export function storyLeg(state: StoryRelayState, seat: number, index: number): RelayLeg {
  const stepTotal = state.config.numberOfPlayers;
  return {
    ...relayAuthor(state.participants, seat),
    step: index + 1,
    stepTotal,
    form: 'passage',
    label: index === 0 ? '开篇' : index + 1 === stepTotal ? '收笔' : '续写',
  };
}
