/** 秘密希特勒 contribution to the Home surface. */
import secrethitlerArt from '@/assets/game-art/secrethitler.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const secrethitlerHome = {
  mode: {
    displayName: '秘密希特勒',
    Icon: IconGameControllerOutline,
    tier: 'main',
    coverFill: colors.primary,
    artUrl: secrethitlerArt,
    boxArt: gameBoxArt('secrethitler'),
  },
} satisfies GameHomeContribution;
