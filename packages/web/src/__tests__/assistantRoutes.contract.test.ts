/**
 * Exercise the real factories: the overlay and service must agree with the shared capability.
 */

import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { getAssistantRoutePath } from '@game-judge/game-engine/platform/assistant';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { describe, expect, it, vi } from 'vitest';

import { createClientGameModules } from '@/games/clientModules';
import { assistantRoutePath } from '@/services/assistant/assistantChatService';
import { AudioService } from '@/services/infra/AudioService';
import { createFakeRoomLink, idleLinkSnapshot } from '@/test-utils/linkSnapshot';

describe('assistant routes', () => {
  it.each(GAME_TYPES)(
    '%s initializes once and exposes only its declared assistant route',
    async (game) => {
      const modules = createClientGameModules(async () => ({
        audioService: new AudioService(),
        roomLinks: {
          create: <TState extends BaseGameState<string>, TCommand extends object>() =>
            createFakeRoomLink<TState, TCommand>(idleLinkSnapshot<TState>()),
          releaseOutside: vi.fn(),
        },
      }));
      const listener = vi.fn();
      modules.subscribeLoaded(listener);
      expect(modules.loaded()).toEqual([]);
      const loading = modules.load(game);
      expect(modules.load(game)).toBe(loading);
      const module = await loading;
      expect(modules.load(game)).toBe(loading);
      expect(modules.loaded()).toEqual([module]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(module.gameType).toBe(game);
      if (GAME_REGISTRY[game].hasAssistant) {
        expect(module.assistantOverlay).toBeTypeOf('function');
        expect(assistantRoutePath(game)).toBe(getAssistantRoutePath(game));
      } else {
        expect(module.assistantOverlay).toBeNull();
        expect(() => assistantRoutePath(game)).toThrow('declares no assistant route');
      }
    },
  );

  it('retains a failed initialization per game without publishing a session', async () => {
    const failure = new Error('dependencies unavailable');
    const modules = createClientGameModules(() => Promise.reject(failure));
    const first = modules.load('avalon');
    await expect(first).rejects.toBe(failure);
    expect(modules.load('avalon')).toBe(first);
    const second = modules.load('werewolf');
    expect(second).not.toBe(first);
    await expect(second).rejects.toBe(failure);
    expect(modules.loaded()).toEqual([]);
  });

  it('provides help for every production game, including the toolbox', () => {
    expect(
      GAME_TYPES.filter(
        (game) => GAME_REGISTRY[game].isProduction && !GAME_REGISTRY[game].hasAssistant,
      ),
    ).toEqual([]);
  });
});
