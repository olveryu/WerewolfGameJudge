/** Avalon contribution to the Home surface (main tier, beside Werewolf). */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconShieldOutline from '~icons/ion/shield-outline';

export const avalonHome = {
  mode: {
    displayName: '阿瓦隆',
    Icon: IconShieldOutline,
    tier: 'main',
    coverFill: colors.info,
    ...gameArtwork('avalon'),
  },
} satisfies GameHomeContribution;
