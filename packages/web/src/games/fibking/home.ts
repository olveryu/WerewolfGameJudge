/** FibKing contribution to the Home surface. */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconBulbOutline from '~icons/ion/bulb-outline';

export const fibHome = {
  mode: {
    displayName: '瞎掰王',
    Icon: IconBulbOutline,
    tier: 'mini',
    coverFill: colors.warning,
    ...gameArtwork('fibking'),
  },
} satisfies GameHomeContribution;
