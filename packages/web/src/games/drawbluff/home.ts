/** 画里有话 contribution to the Home surface. */
import drawbluffArt from '@/assets/game-art/drawbluff.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const drawbluffHome = {
  mode: {
    displayName: '画里有话',
    Icon: IconGameControllerOutline,
    tier: 'mini',
    coverFill: colors.primary,
    artUrl: drawbluffArt,
    boxArt: gameBoxArt('drawbluff'),
  },
} satisfies GameHomeContribution;
