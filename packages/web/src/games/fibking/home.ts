/** FibKing contribution to the Home surface. */
import fibkingArt from '@/assets/game-art/fibking.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconBulbOutline from '~icons/ion/bulb-outline';

export const fibHome = {
  mode: {
    displayName: '瞎掰王',
    Icon: IconBulbOutline,
    tier: 'mini',
    coverFill: colors.warning,
    artUrl: fibkingArt,
    boxArt: gameBoxArt('fibking'),
  },
} satisfies GameHomeContribution;
