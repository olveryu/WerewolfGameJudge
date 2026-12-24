/** Draw & guess contribution to the Home surface. */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconPencilOutline from '~icons/ion/pencil-outline';

export const drawGuessHome = {
  mode: {
    displayName: '你画我猜',
    Icon: IconPencilOutline,
    tier: 'mini',
    coverFill: colors.success,
    ...gameArtwork('drawguess'),
  },
} satisfies GameHomeContribution;
