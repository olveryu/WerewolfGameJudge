/** Avalon identities → the identity reveal's line art, card background and card portrait. */
import {
  AVALON_BOARDS,
  AVALON_ROLES,
  type AvalonRoleId,
  isAvalonEvilRole,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import {
  getRevealBackground,
  getRevealLineart,
  getRevealPortrait,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

import { AVALON_VOTE_IMAGES } from './avalonVoteImages';
import { getBoardRolePortraits } from './roleAvatars';

/** All public board candidates and the voting cards used during the mission. */
export function avalonRoomImages({
  numberOfPlayers,
}: {
  numberOfPlayers: number;
}): readonly string[] {
  return [
    ...getBoardRolePortraits(numberOfPlayers),
    ...getBoardRevealArtUrls(numberOfPlayers),
    ...AVALON_VOTE_IMAGES,
  ];
}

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

/** Every Avalon identity's 1024px card portrait, resolved at load like the art. */
const REVEAL_PORTRAIT: ReadonlyMap<string, RolePortraitImage> = new Map(
  [...REVEAL_ART.keys()].map((roleId): [string, RolePortraitImage] => [
    roleId,
    getRevealPortrait('avalon', roleId),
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

/** The dealt card's portrait of an Avalon identity; an id no role has throws. */
export function getRevealCardPortrait(shownRoleId: string): RolePortraitImage {
  const portrait = REVEAL_PORTRAIT.get(shownRoleId);
  if (portrait === undefined) {
    throw new Error(`[FAIL-FAST] ${shownRoleId} is not an Avalon identity`);
  }
  return portrait;
}

/** The reveal art the public player-count board can show, never the dealt identities. */
export function getBoardRevealArtUrls(playerCount: number): readonly string[] {
  if (!isAvalonPlayerCount(playerCount)) {
    throw new Error(`[FAIL-FAST] Invalid Avalon player count: ${playerCount}`);
  }
  const roles: readonly AvalonRoleId[] = [...new Set(AVALON_BOARDS[playerCount])];
  return toRevealArtUrls(roles.map(getRevealArt), roles.map(getRevealCardPortrait));
}
