/**
 * The identity reveal's art set is complete and has nothing extra: every identity each game's
 * engine can show has its line art (and a background), every role card its 1024px portrait, each
 * file at the size its pipeline produces, and the asset folders hold only files some identity
 * draws. Lives here, not under features/room, because it reads every game.
 */
import { readdirSync, readFileSync } from 'node:fs';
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
 * The size `scripts/reveal-art/post-lineart.py` (`SIZE`) crops every line art mask to. The
 * pipeline is Python and this contract TypeScript, so the value is stated in both, each naming
 * the other; a file at any other size was not produced by the pipeline.
 */
const LINEART_SIZE = { width: 864, height: 1536 } as const;

/**
 * The pixel size of a reveal art file, read from its WebP header: the shipped lossy portraits
 * carry alpha (extended, VP8X); the line art masks and the new-game fixtures are lossless (VP8L).
 */
function webpSize(file: string): { readonly width: number; readonly height: number } {
  const bytes = readFileSync(file);
  const format = bytes.toString('ascii', 0, 4) === 'RIFF' ? bytes.toString('ascii', 8, 16) : '';
  if (format === 'WEBPVP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  if (format === 'WEBPVP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  throw new Error(`[FAIL-FAST] ${file} is not an extended (VP8X) or lossless (VP8L) WebP`);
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
    { key: 'undercover/mystery', art: getUndercoverRevealArt(), portrait: null },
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
    const files = listFiles(join(REVEAL_DIR, 'lineart')).map((file) => file.replace(/\.webp$/, ''));
    expect(files).toEqual(drawn);
    for (const file of files) {
      expect({ file, ...webpSize(join(REVEAL_DIR, 'lineart', `${file}.webp`)) }).toEqual({
        file,
        ...LINEART_SIZE,
      });
    }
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
    for (const file of files) {
      expect({ file, ...webpSize(join(REVEAL_DIR, 'portrait', `${file}.webp`)) }).toEqual({
        file,
        width: 1024,
        height: 1024,
      });
    }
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
