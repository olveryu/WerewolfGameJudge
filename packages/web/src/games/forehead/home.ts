/** 猜猜我是谁 contribution to the Home surface. */
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconHelpCircleOutline from '~icons/ion/help-circle-outline';

export const foreheadHome = {
  mode: {
    displayName: '猜猜我是谁',
    Icon: IconHelpCircleOutline,
    tier: 'mini',
    coverFill: colors.primary,
    boxArt: gameBoxArt('forehead'),
  },
} satisfies GameHomeContribution;
