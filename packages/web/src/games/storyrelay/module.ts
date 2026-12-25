/** Registers the complete text-only Story Relay client using shared room infrastructure. */

import {
  getStoryRelayUserSeat,
  projectStoryRelayStateForUser,
  STORY_RELAY_CONFIG_SCHEMA,
  STORY_RELAY_STATE_CODEC,
  type StoryRelayCommand,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { isRelayFieldVisible } from '@/features/room/model/RoomGameSetting';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { storyrelayAssistant } from './assistant';
import { storyRelayHome } from './home';
import {
  parseStoryRelayConfigRouteParams,
  storyRelayGameNavigation,
} from './navigation/storyRelayGameNavigation';
import { storyRelayReview } from './review/storyRelayReview';
import { getStoryRelayRoomCommandFailureMessage } from './room/storyRelayRoomCommandFailureMessage';
import { StoryRelayRoomScreen } from './room/StoryRelayRoomScreen';
import { STORY_RELAY_RULES } from './rules';

export const createStoryRelayClientModule = defineClientGameModule<
  'storyrelay',
  StoryRelayState,
  StoryRelayCommand
>({
  gameType: 'storyrelay',
  assistant: storyrelayAssistant,
  home: storyRelayHome.mode,
  stateCodec: roomViewDecoder(STORY_RELAY_STATE_CODEC, projectStoryRelayStateForUser),
  navigation: storyRelayGameNavigation,
  RoomScreen: StoryRelayRoomScreen,
  config: (define) =>
    define({
      schema: STORY_RELAY_CONFIG_SCHEMA,
      roomImages: null,
      flow: STORY_RELAY_RULES.quickStart.flow,
      isFieldVisible: isRelayFieldVisible,
      parseRouteParams: parseStoryRelayConfigRouteParams,
      readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
      buildUpdateCommand: (config) => ({ type: 'storyrelay.config.update', config }),
      getFailureMessage: getStoryRelayRoomCommandFailureMessage,
      creationLabel: '创建轮流讲故事房间',
      summary: (config) => `${config.numberOfPlayers} 个故事 · 每人 ${config.numberOfPlayers} 棒`,
    }),
  GuideScreen: createRulesGuideScreen(STORY_RELAY_RULES),
  review: storyRelayReview,
  isUserSeated: (state, userId) => getStoryRelayUserSeat(state, userId) !== null,
  canSwitchAccount: (state) => state.phase === 'lobby',
});
