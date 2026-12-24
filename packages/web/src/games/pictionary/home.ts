/** Pictionary contribution to the Home surface. */
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconBrushOutline from '~icons/ion/brush-outline';

export const pictionaryHome = {
  mode: {
    displayName: '画画接龙',
    Icon: IconBrushOutline,
    tier: 'mini',
    coverFill: colors.god,
    ...gameArtwork('pictionary'),
  },
} satisfies GameHomeContribution;
