/**
 * useAssistant - orchestration layer for the assistant window.
 *
 * Composes useBubbleDrag / useKeyboardHeight / useAssistantMessages, manages the open state,
 * registers the cross-component bridge and refreshes the quick questions. Game content comes
 * only from the game's `GameAssistant`.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useEffect, useEffectEvent, useState } from 'react';

import type { GameAssistant, IllustratedQuestion } from '@/features/assistant/model/GameAssistant';
import type { RoomLink } from '@/platform/realtime/types';
import {
  type AssistantBridgeAsk,
  registerAssistantBridge,
} from '@/services/assistant/assistantBridge';
import type { AssistantStorageOwner } from '@/services/assistant/assistantMessageStore';

import { useAssistantMessages } from './useAssistantMessages';
import { useBubbleDrag } from './useBubbleDrag';
import { useKeyboardHeight } from './useKeyboardHeight';

interface Suggestions {
  readonly phaseLabel: string;
  readonly questions: readonly IllustratedQuestion[];
}

function suggestionsFor<TState extends BaseGameState<string>, TContext>(
  session: RoomLink<TState, object>,
  assistant: GameAssistant<TState, TContext>,
  userId: string,
): Suggestions {
  const room = session.getSnapshot();
  // The overlay mounts the window only while the room is ready.
  if (room.phase !== 'ready') {
    throw new Error(`[FAIL-FAST] Assistant quick questions read in room phase ${room.phase}`);
  }
  return {
    phaseLabel: assistant.phaseLabel(room.room.state),
    questions: assistant.quickQuestions(room.room.state, userId),
  };
}

export function useAssistant<TState extends BaseGameState<string>, TContext>(
  session: RoomLink<TState, object>,
  assistant: GameAssistant<TState, TContext>,
  owner: AssistantStorageOwner,
) {
  // Changing between a seat and the public view remounts the window with its own history.
  const [storageOwner] = useState(owner);

  const [isOpen, setIsOpen] = useState(false);
  const [showPlacement, setShowPlacement] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const refresh = () => setSuggestions(suggestionsFor(session, assistant, storageOwner.userId));

  const open = () => {
    // Refresh quick questions when the window opens.
    if (!isOpen) refresh();
    setIsOpen(true);
  };

  const bubble = useBubbleDrag(open, storageOwner.userId);
  const keyboardHeight = useKeyboardHeight();
  // Phase changes can arrive while the window is open. Do not reshuffle on unrelated snapshots.
  useEffect(() => {
    if (!isOpen) return;
    let currentPhase = suggestions?.phaseLabel;
    return session.subscribe(() => {
      const room = session.getSnapshot();
      if (
        room.phase !== 'ready' ||
        assistant.isSeated(room.room.state, storageOwner.userId) !== storageOwner.isSeated
      )
        return;
      const nextPhase = assistant.phaseLabel(room.room.state);
      if (currentPhase !== nextPhase) {
        currentPhase = nextPhase;
        setSuggestions({
          phaseLabel: nextPhase,
          questions: assistant.quickQuestions(room.room.state, storageOwner.userId),
        });
      }
    });
  }, [isOpen, suggestions?.phaseLabel, session, assistant, storageOwner]);
  // Refresh quick questions after each reply settles.
  const chat = useAssistantMessages(session, assistant, isOpen, storageOwner, refresh);

  // ── Bridge listener (asks from outside the window) ──
  const handleBridgeAsk = useEffectEvent((request: AssistantBridgeAsk | null) => {
    open();
    if (request !== null) chat.sendAsk(request.ask, request.displayText);
  });
  useEffect(
    () =>
      registerAssistantBridge(
        storageOwner.gameType,
        (request) => handleBridgeAsk(request),
        () => handleBridgeAsk(null),
      ),
    [storageOwner.gameType],
  );

  return {
    ...chat,
    suggestions,
    isOpen,
    open,
    close: () => {
      setShowPlacement(false);
      setIsOpen(false);
    },
    showPlacement,
    togglePlacement: () => setShowPlacement(true),
    dismissPlacement: () => setShowPlacement(false),
    bubble,
    keyboardHeight,
  };
}
