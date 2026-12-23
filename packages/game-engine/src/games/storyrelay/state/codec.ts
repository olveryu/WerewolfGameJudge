/** Story Relay runtime state codec shared by persistence and network boundaries. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { decodeStoryRelayState, parseStoryRelayState } from './parseState';
import type { StoryRelayState } from './types';

export const STORY_RELAY_STATE_CODEC = {
  gameType: 'storyrelay',
  parse: parseStoryRelayState,
} satisfies GameStateCodec<StoryRelayState>;

export const STORY_RELAY_VIEW_CODEC = {
  gameType: 'storyrelay',
  parse: (value: unknown) => decodeStoryRelayState(value, true),
} satisfies GameStateCodec<StoryRelayState>;
