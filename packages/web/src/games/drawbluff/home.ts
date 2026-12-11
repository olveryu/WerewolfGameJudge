/** 画里有话 contribution to the Home surface. */
import drawbluffArt from '@/assets/game-art/drawbluff.webp';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const drawbluffHome = {
  mode: {
    displayName: '画里有话',
    subtitle: '画出秘密题目，编造答案骗过大家',
    Icon: IconGameControllerOutline,
    tier: 'mini',
    coverFill: colors.primary,
    artUrl: drawbluffArt,
  },
} satisfies GameHomeContribution;
