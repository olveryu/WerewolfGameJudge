/** 画里有话 contribution to the Home surface. */
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import { lighten } from '@/theme/colorUtils';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const drawbluffHome = {
  mode: {
    displayName: '画里有话',
    subtitle: '画出秘密题目，编造答案骗过大家',
    Icon: IconGameControllerOutline,
    tier: 'mini',
    gradient: [lighten(colors.primary, 0.45), colors.primary],
  },
} satisfies GameHomeContribution;
