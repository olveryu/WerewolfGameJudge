/**
 * useAssistant - orchestration layer for the assistant window.
 *
 * Composes useBubbleDrag / useKeyboardHeight / useAssistantMessages, manages the open state,
 * registers the cross-component bridge and refreshes the quick questions. Game content comes
 * only from the game's `GameAssistant`.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useEffect, useEffectEvent, useState } from 'react';

import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import type { RoomLink } from '@/platform/realtime/types';
import {
  type AssistantBridgeAsk,
  registerAssistantBridge,
} from '@/services/assistant/assistantBridge';
import type { AssistantStorageOwner } from '@/services/assistant/assistantMessageStore';

import { useAssistantMessages } from './useAssistantMessages';
import { useBubbleDrag } from './useBubbleDrag';
import { useKeyboardHeight } from './useKeyboardHeight';

function questionsFor<TState extends BaseGameState<string>, TContext>(
  session: RoomLink<TState, object>,
  assistant: GameAssistant<TState, TContext>,
  userId: string,
): readonly string[] {
  const room = session.getSnapshot();
  // The overlay mounts the window only while the room is ready.
  if (room.phase !== 'ready') {
    throw new Error(`[FAIL-FAST] Assistant quick questions read in room phase ${room.phase}`);
  }
  return assistant.quickQuestions(room.room.state, userId);
}

export function useAssistant<TState extends BaseGameState<string>, TContext>(
  session: RoomLink<TState, object>,
  assistant: GameAssistant<TState, TContext>,
  owner: AssistantStorageOwner,
) {
  // The window is keyed by game, user and room, so the storage owner is fixed for its lifetime.
  const [storageOwner] = useState(owner);

  const [isOpen, setIsOpen] = useState(false);
  const [contextQuestions, setContextQuestions] = useState<readonly string[]>([]);

  const open = () => {
    // Refresh quick questions when the window opens.
    if (!isOpen) setContextQuestions(questionsFor(session, assistant, storageOwner.userId));
    setIsOpen(true);
  };

  const bubble = useBubbleDrag(open, storageOwner.userId);
  const keyboardHeight = useKeyboardHeight();
  // Refresh quick questions after each reply settles.
  const chat = useAssistantMessages(session, assistant, isOpen, storageOwner, () =>
    setContextQuestions(questionsFor(session, assistant, storageOwner.userId)),
  );

  // ── Bridge listener (asks from outside the window) ──
  const handleBridgeAsk = useEffectEvent((request: AssistantBridgeAsk) => {
    open();
    chat.sendAsk(request.ask, request.displayText);
  });
  useEffect(
    () => registerAssistantBridge(storageOwner.gameType, (request) => handleBridgeAsk(request)),
    [storageOwner.gameType],
  );

  return {
    ...chat,
    contextQuestions,
    isOpen,
    open,
    close: () => setIsOpen(false),
    bubble,
    keyboardHeight,
  };
}
