/** Avalon identities → the identity reveal's line art and card background. */
import {
  AVALON_BOARDS,
  AVALON_ROLES,
  type AvalonRoleId,
  isAvalonEvilRole,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import {
  getRevealBackground,
  getRevealLineart,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

type AvalonSide = 'good' | 'evil';

/** The card's scene follows the identity's side. */
const BACKGROUND_BY_SIDE: Readonly<Record<AvalonSide, 'avalon-good' | 'avalon-evil'>> = {
  good: 'avalon-good',
  evil: 'avalon-evil',
};

/** Every Avalon identity, resolved at load so a missing file throws on start-up. */
const REVEAL_ART: ReadonlyMap<string, RevealArt> = new Map(
  AVALON_ROLES.map((roleId): [string, RevealArt] => [
    roleId,
    {
      lineart: getRevealLineart('avalon', roleId),
      background: getRevealBackground(
        'avalon',
        BACKGROUND_BY_SIDE[isAvalonEvilRole(roleId) ? 'evil' : 'good'],
      ),
    },
  ]),
);

/** The reveal art of an Avalon identity; an id no role has throws. */
export function getRevealArt(shownRoleId: string): RevealArt {
  const art = REVEAL_ART.get(shownRoleId);
  if (art === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not an Avalon identity`);
  }
  return art;
}

/** The reveal art the public player-count board can show, never the dealt identities. */
export function getBoardRevealArtUrls(playerCount: number): readonly string[] {
  if (!isAvalonPlayerCount(playerCount)) {
    throw new Error(`[FAIL-FAST] Invalid Avalon player count: ${playerCount}`);
  }
  const roles: readonly AvalonRoleId[] = AVALON_BOARDS[playerCount];
  return toRevealArtUrls([...new Set(roles)].map(getRevealArt));
}
