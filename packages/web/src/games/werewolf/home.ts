/** Werewolf contribution to the Home surface. */
import werewolfArt from '@/assets/game-art/werewolf.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconMoonOutline from '~icons/ion/moon-outline';

import { WerewolfBoardAnnouncementTab } from './components/WerewolfBoardAnnouncementTab';

export const werewolfHome = {
  mode: {
    displayName: '狼人杀',
    Icon: IconMoonOutline,
    tier: 'main',
    coverFill: colors.primary,
    artUrl: werewolfArt,
    boxArt: gameBoxArt('werewolf'),
  },
  announcementTabs: [
    {
      id: 'boards',
      label: '板子',
      Content: WerewolfBoardAnnouncementTab,
    },
  ],
} satisfies GameHomeContribution;
