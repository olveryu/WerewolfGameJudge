/**
 * assistantBridge - lets components outside the assistant window (a game's notepad, role cards,
 * the encyclopedia) put an ask into the mounted window.
 *
 * Module-level singleton: the window registers itself for its game while it is mounted, so entry
 * points show only while that game's assistant can receive the ask. The bridge only delivers; the
 * game's content layer builds the ask.
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { useSyncExternalStore } from 'react';

/** One ask from outside the window, with the short text the player's bubble shows for it. */
export interface AssistantBridgeAsk {
  readonly ask: { readonly kind: string };
  readonly displayText: string;
}

type AssistantBridgeListener = (request: AssistantBridgeAsk) => void;

interface MountedAssistant {
  readonly gameType: GameType;
  readonly listener: AssistantBridgeListener;
  readonly open: () => void;
}

let mounted: MountedAssistant | null = null;
const availabilityListeners = new Set<() => void>();

function notifyAvailability(): void {
  for (const notify of availabilityListeners) notify();
}

/** Register the mounted window of `gameType`; returns the unregister call. */
export function registerAssistantBridge(
  gameType: GameType,
  listener: AssistantBridgeListener,
  open: () => void,
): () => void {
  if (mounted !== null) {
    throw new Error(
      `[FAIL-FAST] ${gameType} assistant mounted while ${mounted.gameType} is still mounted`,
    );
  }
  const registration: MountedAssistant = { gameType, listener, open };
  mounted = registration;
  notifyAvailability();
  return () => {
    if (mounted !== registration) {
      throw new Error('[FAIL-FAST] Assistant bridge unregistered by a window it does not hold');
    }
    mounted = null;
    notifyAvailability();
  };
}

function subscribeAvailability(onChange: () => void): () => void {
  availabilityListeners.add(onChange);
  return () => {
    availabilityListeners.delete(onChange);
  };
}

/** Whether `gameType`'s assistant is mounted to receive asks. */
export function useAssistantAvailable(gameType: GameType): boolean {
  return useSyncExternalStore(subscribeAvailability, () => mounted?.gameType === gameType);
}

/** The room menu can open the window without sending a question, even with the seal hidden. */
export function openAssistant(gameType: GameType): void {
  if (mounted?.gameType !== gameType) {
    throw new Error(`[FAIL-FAST] ${gameType} assistant opened without its mounted window`);
  }
  mounted.open();
}

/** Put an ask into `gameType`'s mounted window; entry points show only while it is mounted. */
export function requestAssistantAsk(gameType: GameType, request: AssistantBridgeAsk): void {
  if (mounted === null || mounted.gameType !== gameType) {
    throw new Error(`[FAIL-FAST] ${gameType} assistant ask without its mounted window`);
  }
  mounted.listener(request);
}
