/** Story relay contribution to the Home surface. */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconBookOutline from '~icons/ion/book-outline';

export const storyRelayHome = {
  mode: {
    displayName: '轮流讲故事',
    Icon: IconBookOutline,
    tier: 'mini',
    coverFill: colors.third,
    ...gameArtwork('storyrelay'),
  },
} satisfies GameHomeContribution;
