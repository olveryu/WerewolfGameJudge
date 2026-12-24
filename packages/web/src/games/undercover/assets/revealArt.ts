/**
 * Undercover → the identity reveal's art. A player is shown their word, not a role, so every face
 * (civilian, undercover, blank) draws the same hooded mystery figure on the same scene: nothing on
 * screen tells the faces apart.
 */
import {
  getRevealBackground,
  getRevealLineart,
  type RevealArt,
  toRevealArtUrls,
} from '@/features/room/components/identityReveal/revealAssets';

import { getBoardRolePortraits } from './roleAvatars';

/** The artwork depends on the blank-card setting, never the viewer's word. */
export function undercoverRoomImages(hasBlank: boolean): readonly string[] {
  return [...getBoardRolePortraits(hasBlank), ...getBoardRevealArtUrls()];
}

/** Resolved at load, so a missing file throws on start-up. */
const REVEAL_ART: RevealArt = {
  lineart: getRevealLineart('undercover', 'mystery'),
  background: getRevealBackground('undercover', 'neutral'),
};

/** The one reveal art every undercover face shows. */
export function getRevealArt(): RevealArt {
  return REVEAL_ART;
}

/** The board's reveal art: the one figure and scene (a word card carries no portrait). */
function getBoardRevealArtUrls(): readonly string[] {
  return toRevealArtUrls([REVEAL_ART], []);
}
