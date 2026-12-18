/** Story relay contribution to the Home surface. */
import storyrelayArt from '@/assets/game-art/storyrelay.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconBookOutline from '~icons/ion/book-outline';

export const storyRelayHome = {
  mode: {
    displayName: '轮流讲故事',
    Icon: IconBookOutline,
    tier: 'mini',
    coverFill: colors.third,
    artUrl: storyrelayArt,
    boxArt: gameBoxArt('storyrelay'),
  },
} satisfies GameHomeContribution;
