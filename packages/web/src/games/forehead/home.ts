/** 猜猜我是谁 contribution to the Home surface. */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconPersonCircleOutline from '~icons/ion/person-circle-outline';

export const foreheadHome = {
  mode: {
    displayName: '猜猜我是谁',
    Icon: IconPersonCircleOutline,
    tier: 'mini',
    coverFill: colors.primary,
    ...gameArtwork('forehead'),
  },
} satisfies GameHomeContribution;
