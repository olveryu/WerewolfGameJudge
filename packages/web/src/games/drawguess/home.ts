/** Draw & guess contribution to the Home surface. */
import drawguessArt from '@/assets/game-art/drawguess.webp';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconPencilOutline from '~icons/ion/pencil-outline';

export const drawGuessHome = {
  mode: {
    displayName: '你画我猜',
    Icon: IconPencilOutline,
    tier: 'mini',
    coverFill: colors.success,
    artUrl: drawguessArt,
  },
} satisfies GameHomeContribution;
