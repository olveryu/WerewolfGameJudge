/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseStoryRelayState } from './parseState';
import type { StoryRelayState } from './types';

export const STORY_RELAY_STATE_CODEC = {
  gameType: 'storyrelay',
  parse: parseStoryRelayState,
} satisfies GameStateCodec<StoryRelayState>;
