/** 猜猜我是谁 contribution to the Home surface. */
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconHelpCircleOutline from '~icons/ion/help-circle-outline';

export const foreheadHome = {
  mode: {
    displayName: '猜猜我是谁',
    subtitle: '看别人的牌，问出自己是谁',
    Icon: IconHelpCircleOutline,
    tier: 'mini',
    coverFill: colors.primary,
  },
} satisfies GameHomeContribution;
