/** Undercover contribution to the Home surface. */
import undercoverArt from '@/assets/game-art/undercover.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconFingerPrintOutline from '~icons/ion/finger-print-outline';

export const undercoverHome = {
  mode: {
    displayName: '谁是卧底',
    Icon: IconFingerPrintOutline,
    tier: 'mini',
    coverFill: colors.text,
    artUrl: undercoverArt,
    boxArt: gameBoxArt('undercover'),
  },
} satisfies GameHomeContribution;
