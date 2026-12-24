/** Werewolf client module: session, narration, config flow, guide, room, review, assistant. */

import {
  GameStatus,
  getWerewolfUserSeat,
  projectWerewolfStateForUser,
  WEREWOLF_STATE_CODEC,
  type WerewolfPublicCommand,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';

import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { werewolfAssistant } from './assistant/werewolfAssistant';
import { WerewolfAudioPlayer } from './audio/WerewolfAudioPlayer';
import { werewolfHome } from './home';
import { WerewolfConfigFlowScreen } from './navigation/WerewolfConfigFlowScreen';
import { werewolfGameNavigation } from './navigation/werewolfGameNavigation';
import { werewolfReview } from './review/werewolfReview';
import { WerewolfRoomScreen } from './room/WerewolfRoomScreen';
import { EncyclopediaScreen } from './screens/EncyclopediaScreen/EncyclopediaScreen';

export const createWerewolfClientModule = defineClientGameModule<
  'werewolf',
  WerewolfView,
  WerewolfPublicCommand,
  WerewolfAudioPlayer
>({
  gameType: 'werewolf',
  home: werewolfHome.mode,
  stateCodec: roomViewDecoder(WEREWOLF_STATE_CODEC, projectWerewolfStateForUser),
  navigation: werewolfGameNavigation,
  RoomScreen: WerewolfRoomScreen,
  // Werewolf's board picker → role config → rules is its own flow, not the schema-driven form.
  config: () => WerewolfConfigFlowScreen,
  GuideScreen: EncyclopediaScreen,
  assistant: werewolfAssistant,
  review: werewolfReview,
  isUserSeated: (state, userId) => getWerewolfUserSeat(state, userId) !== null,
  canSwitchAccount: (state) =>
    state.status === GameStatus.Unseated || state.status === GameStatus.Seated,
  audio: { create: (audioService) => new WerewolfAudioPlayer(audioService) },
});
