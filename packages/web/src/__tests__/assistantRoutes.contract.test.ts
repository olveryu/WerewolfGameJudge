/**
 * Contract: a game module declares an assistant exactly when the engine registry declares that
 * game's assistant route, so the bubble never shows for a game the Worker cannot answer and a
 * route never exists without its bubble.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { getAssistantRoutePath } from '@game-judge/game-engine/platform/assistant';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { describe, expect, it } from 'vitest';

const GAMES_DIR = join(import.meta.dirname, '../games');
/** The `assistant:` member of the object handed to defineClientGameModule. */
const DECLARES_ASSISTANT = /^\s+assistant: \w+,$/m;

describe('assistant routes', () => {
  it.each(GAME_TYPES)(
    '%s declares its assistant in the module and the registry together',
    (game) => {
      const moduleSource = readFileSync(join(GAMES_DIR, game, 'module.ts'), 'utf8');
      const routes: readonly string[] = GAME_REGISTRY[game].httpRoutes;
      expect(DECLARES_ASSISTANT.test(moduleSource)).toBe(
        routes.includes(getAssistantRoutePath(game)),
      );
    },
  );

  it('the three assistant games are werewolf, avalon and secrethitler', () => {
    expect(
      GAME_TYPES.filter((game) =>
        GAME_REGISTRY[game].httpRoutes.some((route) => route === getAssistantRoutePath(game)),
      ),
    ).toEqual(['werewolf', 'avalon', 'secrethitler']);
  });
});
