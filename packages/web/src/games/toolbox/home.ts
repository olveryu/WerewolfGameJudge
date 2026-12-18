/** 聚会工具 contribution to the Home surface. */
import toolboxArt from '@/assets/game-art/toolbox.webp';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconDiceOutline from '~icons/ion/dice-outline';

export const toolboxHome = {
  mode: {
    displayName: '聚会工具',
    Icon: IconDiceOutline,
    tier: 'mini',
    createPlacement: 'home',
    coverFill: colors.handResourceInk,
    artUrl: toolboxArt,
  },
} satisfies GameHomeContribution;
