/**
 * The identity reveal's art set is complete and has nothing extra: every identity each game's
 * engine can show has its line art (and a background), every role card its 1024px portrait, and the
 * asset folders hold only files some identity draws. Lives here, not under features/room, because it reads every game.
 */
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { AVALON_ROLES } from '@game-judge/game-engine/games/avalon/public';
import { SECRETHITLER_ROLES } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getAllRoleIds,
  getWerewolfShownRoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import type { RevealArt } from '@/features/room/components/identityReveal/revealAssets';
import {
  getRevealArt as getAvalonRevealArt,
  getRevealCardPortrait as getAvalonCardPortrait,
} from '@/games/avalon/assets/revealArt';
import {
  getBoardRevealArtUrls as getFibBoardUrls,
  getRevealArt as getFibRevealArt,
  getRevealCardPortrait as getFibCardPortrait,
} from '@/games/fibking/assets/revealArt';
import {
  getRevealArt as getSecrethitlerRevealArt,
  getRevealCardPortrait as getSecrethitlerCardPortrait,
} from '@/games/secrethitler/assets/revealArt';
import { getRevealArt as getUndercoverRevealArt } from '@/games/undercover/assets/revealArt';
import {
  getRevealArt as getWerewolfRevealArt,
  getRevealCardPortrait as getWerewolfCardPortrait,
} from '@/games/werewolf/assets/revealArt';

const REVEAL_DIR = join(import.meta.dirname, '../assets/reveal');

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .toSorted();
}

/**
 * Every identity each game can show, with the art it draws and the 1024px portrait its dealt card
 * carries (`null` only for undercover's word card, which has no portrait).
 */
interface ShownIdentity {
  readonly key: string;
  readonly art: RevealArt;
  readonly portrait: RolePortraitImage | null;
}

function allShownIdentities(): readonly ShownIdentity[] {
  return [
    ...[...new Set(getAllRoleIds().map(getWerewolfShownRoleId))].map((id) => ({
      key: `werewolf/${id}`,
      art: getWerewolfRevealArt(id),
      portrait: getWerewolfCardPortrait(id),
    })),
    ...AVALON_ROLES.map((id) => ({
      key: `avalon/${id}`,
      art: getAvalonRevealArt(id),
      portrait: getAvalonCardPortrait(id),
    })),
    ...SECRETHITLER_ROLES.map((id) => ({
      key: `secrethitler/${id}`,
      art: getSecrethitlerRevealArt(id),
      portrait: getSecrethitlerCardPortrait(id),
    })),
    ...(['guesser', 'honest', 'fibber'] as const).map((id) => ({
      key: `fibking/${id}`,
      art: getFibRevealArt(id),
      portrait: getFibCardPortrait(id),
    })),
    { key: 'undercover/word', art: getUndercoverRevealArt(), portrait: null },
  ];
}

describe('identity reveal art coverage', () => {
  it('draws each shown identity from its own line art file', () => {
    for (const { key, art } of allShownIdentities()) {
      const [gameType, assetId] = key.split('/');
      expect({ gameType: art.lineart.gameType, assetId: art.lineart.assetId }).toEqual({
        gameType,
        assetId,
      });
    }
  });

  it('keeps exactly the line art the shown identities draw', () => {
    const drawn = allShownIdentities()
      .map(({ key }) => key)
      .toSorted();
    const files = listFiles(join(REVEAL_DIR, 'lineart')).map((file) =>
      file.replace(/\.(webp|svg)$/, ''),
    );
    expect(files).toEqual(drawn);
  });

  it('deals each role card its own 1024px portrait and keeps no other', () => {
    const cards = allShownIdentities().flatMap(({ key, portrait }) =>
      portrait === null ? [] : [{ key, portrait }],
    );
    for (const { key, portrait } of cards) {
      const [gameType, roleId] = key.split('/');
      expect({ gameType: portrait.gameType, roleId: portrait.roleId }).toEqual({
        gameType,
        roleId,
      });
    }
    const files = listFiles(join(REVEAL_DIR, 'portrait')).map((file) =>
      file.replace(/\.webp$/, ''),
    );
    expect(files).toEqual(cards.map(({ key }) => key).toSorted());
  });

  it('keeps exactly the backgrounds some identity draws', () => {
    const drawn = [
      ...new Set(allShownIdentities().map(({ art }) => `${art.background.assetId}.webp`)),
    ].toSorted();
    expect(listFiles(join(REVEAL_DIR, 'bg'))).toEqual(drawn);
    expect(drawn).toHaveLength(10);
  });

  it('keeps exactly the two baked ink discs and their spec', () => {
    expect(listFiles(join(REVEAL_DIR, 'ink'))).toEqual([
      'bloom.webp',
      'hole.webp',
      'inkEdges.json',
    ]);
  });

  it('gives the fibking board all three roles on the one scene', () => {
    // Three line art files, the one scene, three card portraits and the two shared ink discs.
    expect(getFibBoardUrls()).toHaveLength(9);
  });
});
