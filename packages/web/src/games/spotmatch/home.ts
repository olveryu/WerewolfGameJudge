/** 一眼成对 contribution to the Home surface. */
import spotmatchArt from '@/assets/game-art/spotmatch.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const spotmatchHome = {
  mode: {
    displayName: '一眼成对',
    Icon: IconGameControllerOutline,
    tier: 'mini',
    coverFill: colors.primary,
    artUrl: spotmatchArt,
    boxArt: gameBoxArt('spotmatch'),
  },
} satisfies GameHomeContribution;
