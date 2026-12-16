/**
 * Exercise the real factories: the overlay and service must agree with the shared capability.
 */

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { getAssistantRoutePath } from '@game-judge/game-engine/platform/assistant';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { describe, expect, it, vi } from 'vitest';

import { CLIENT_GAME_FACTORIES } from '@/games/clientModules';
import { assistantRoutePath } from '@/services/assistant/assistantChatService';
import { AudioService } from '@/services/infra/AudioService';
import { createFakeRoomLink, idleLinkSnapshot } from '@/test-utils/linkSnapshot';

describe('assistant routes', () => {
  it.each(GAME_TYPES)('%s exposes the declared assistant and only its own route', (game) => {
    const module = CLIENT_GAME_FACTORIES[game]({
      audioService: new AudioService(),
      roomLinks: {
        create: <TState extends BaseGameState<string>, TCommand extends object>() =>
          createFakeRoomLink<TState, TCommand>(idleLinkSnapshot<TState>()),
        releaseOutside: vi.fn(),
      },
    });
    expect(module.gameType).toBe(game);
    if (GAME_REGISTRY[game].hasAssistant) {
      expect(module.assistantOverlay).toBeTypeOf('function');
      expect(assistantRoutePath(game)).toBe(getAssistantRoutePath(game));
    } else {
      expect(module.assistantOverlay).toBeNull();
      expect(() => assistantRoutePath(game)).toThrow('declares no assistant route');
    }
  });

  it('the three assistant games are werewolf, avalon and secrethitler', () => {
    expect(GAME_TYPES.filter((game) => GAME_REGISTRY[game].hasAssistant)).toEqual([
      'werewolf',
      'avalon',
      'secrethitler',
    ]);
  });
});
