/**
 * The identity reveal's art set is complete and has nothing extra: every identity each game's
 * engine can show has its line art (and a background), and the asset folders hold only files some
 * identity draws. Lives here, not under features/room, because it reads every game.
 */
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { AVALON_ROLES } from '@game-judge/game-engine/games/avalon/public';
import { SECRETHITLER_ROLES } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getAllRoleIds,
  getWerewolfShownRoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type { RevealArt } from '@/features/room/components/identityReveal/revealAssets';
import { getRevealArt as getAvalonRevealArt } from '@/games/avalon/assets/revealArt';
import {
  getBoardRevealArtUrls as getFibBoardUrls,
  getRevealArt as getFibRevealArt,
} from '@/games/fibking/assets/revealArt';
import { getRevealArt as getSecrethitlerRevealArt } from '@/games/secrethitler/assets/revealArt';
import { getRevealArt as getUndercoverRevealArt } from '@/games/undercover/assets/revealArt';
import { getRevealArt as getWerewolfRevealArt } from '@/games/werewolf/assets/revealArt';

const REVEAL_DIR = join(import.meta.dirname, '../assets/reveal');

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .toSorted();
}

/** Every identity each game can show, with the art it draws. */
function allShownIdentities(): readonly (readonly [string, RevealArt])[] {
  const werewolf = [...new Set(getAllRoleIds().map(getWerewolfShownRoleId))].map(
    (id) => [`werewolf/${id}`, getWerewolfRevealArt(id)] as const,
  );
  const avalon = AVALON_ROLES.map((id) => [`avalon/${id}`, getAvalonRevealArt(id)] as const);
  const secrethitler = SECRETHITLER_ROLES.map(
    (id) => [`secrethitler/${id}`, getSecrethitlerRevealArt(id)] as const,
  );
  const fibking = (['guesser', 'honest', 'fibber'] as const).map(
    (id) => [`fibking/${id}`, getFibRevealArt(id)] as const,
  );
  return [
    ...werewolf,
    ...avalon,
    ...secrethitler,
    ...fibking,
    ['undercover/word', getUndercoverRevealArt()],
  ];
}

describe('identity reveal art coverage', () => {
  it('draws each shown identity from its own line art file', () => {
    for (const [key, art] of allShownIdentities()) {
      const [gameType, assetId] = key.split('/');
      expect({ gameType: art.lineart.gameType, assetId: art.lineart.assetId }).toEqual({
        gameType,
        assetId,
      });
    }
  });

  it('keeps exactly the line art the shown identities draw', () => {
    const drawn = allShownIdentities()
      .map(([key]) => key)
      .toSorted();
    const files = listFiles(join(REVEAL_DIR, 'lineart')).map((file) =>
      file.replace(/\.(webp|svg)$/, ''),
    );
    expect(files).toEqual(drawn);
  });

  it('keeps exactly the backgrounds some identity draws', () => {
    const drawn = [
      ...new Set(allShownIdentities().map(([, art]) => `${art.background.assetId}.webp`)),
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
    // Three line art files, the one scene and the two shared ink discs.
    expect(getFibBoardUrls()).toHaveLength(6);
  });
});
