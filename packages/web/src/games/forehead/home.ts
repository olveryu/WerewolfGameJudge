/** 猜猜我是谁 contribution to the Home surface. */
import foreheadArt from '@/assets/game-art/forehead.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconPersonCircleOutline from '~icons/ion/person-circle-outline';

export const foreheadHome = {
  mode: {
    displayName: '猜猜我是谁',
    Icon: IconPersonCircleOutline,
    tier: 'mini',
    coverFill: colors.primary,
    artUrl: foreheadArt,
    boxArt: gameBoxArt('forehead'),
  },
} satisfies GameHomeContribution;
