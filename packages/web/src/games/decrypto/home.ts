/** 解码战 contribution to the Home surface. */
import decryptoArt from '@/assets/game-art/decrypto.webp';
import { gameBoxArt } from '@/features/navigation/model/gameBoxArt';
import type { GameHomeContribution } from '@/games/model/GameHome';
import { colors } from '@/theme/colors';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';

export const decryptoHome = {
  mode: {
    displayName: '解码战',
    Icon: IconGameControllerOutline,
    tier: 'mini',
    coverFill: colors.primary,
    artUrl: decryptoArt,
    boxArt: gameBoxArt('decrypto'),
  },
} satisfies GameHomeContribution;
