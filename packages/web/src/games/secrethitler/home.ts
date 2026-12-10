/** 秘密希特勒 contribution to the Home surface. */
import secrethitlerArt from '@/assets/game-art/secrethitler.webp';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const secrethitlerHome = {
  mode: {
    displayName: '秘密希特勒',
    subtitle: '隐藏阵营玩家选举政府并秘密施行政策',
    Icon: IconGameControllerOutline,
    tier: 'main',
    coverFill: colors.primary,
    artUrl: secrethitlerArt,
  },
} satisfies GameHomeContribution;
