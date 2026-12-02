/**
 * useAssistantMessages - the assistant conversation: message list, streamed reply, cooldown,
 * request cancellation and local persistence.
 *
 * Owns message CRUD and the chat service call. No UI rendering, no gesture handling and no game
 * knowledge: the viewer's context comes from the game's `GameAssistant.buildContext`.
 */

import {
  ASSISTANT_MAX_HISTORY_MESSAGES,
  type AssistantChatAsk,
  type AssistantHistoryMessage,
} from '@game-judge/game-engine/platform/assistant';
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useEffect, useRef, useState } from 'react';

import { NETWORK_ERROR } from '@/config/errorMessages';
import type { AssistantMessage } from '@/features/assistant/model/AssistantMessage';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import type { LinkSnapshot } from '@/platform/realtime/types';
import { streamAssistantReply } from '@/services/assistant/assistantChatService';
import {
  type AssistantStorageOwner,
  clearAssistantMessages,
  readAssistantMessages,
  writeAssistantMessages,
} from '@/services/assistant/assistantMessageStore';
import { showDestructiveAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { getUserFacingMessage, isNetworkError } from '@/utils/errorUtils';
import { log } from '@/utils/logger';

const assistantLog = log.extend('Assistant');

const COOLDOWN_SECONDS = 5;
const SAVE_DEBOUNCE_MS = 500;
/** Typewriter: minimum ms between flushing buffered tokens to UI */
const TYPEWRITER_INTERVAL_MS = 30;
/** Typewriter: characters to release per tick */
const TYPEWRITER_CHARS_PER_TICK = 2;

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g;
const SEND_FAILED = '发送失败';

export interface UseAssistantMessagesReturn {
  readonly messages: AssistantMessage[];
  readonly inputText: string;
  readonly setInputText: (text: string) => void;
  readonly isLoading: boolean;
  readonly isStreaming: boolean;
  readonly cooldownRemaining: number;
  readonly handleSend: () => Promise<void>;
  readonly handleQuickQuestion: (question: string) => void;
  /** Send a game ask from outside the window; the bubble shows `displayText`, with no history. */
  readonly sendAsk: (ask: { readonly kind: string }, displayText: string) => void;
  readonly handleClearHistory: () => void;
}

interface AssistantRoomSource<TState extends BaseGameState<string>> {
  getSnapshot(): LinkSnapshot<TState>;
}

function dismissKeyboard(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * @param source The active room session the viewer's context is read from at send time.
 * @param isOpen Whether the window is open (closing aborts the request).
 * @param onReplySettled Called when a send finishes, fails or is aborted.
 */
export function useAssistantMessages<TState extends BaseGameState<string>, TContext>(
  source: AssistantRoomSource<TState>,
  assistant: GameAssistant<TState, TContext>,
  isOpen: boolean,
  owner: AssistantStorageOwner,
  onReplySettled: () => void,
): UseAssistantMessagesReturn {
  const [messages, setMessages] = useState<AssistantMessage[]>(() => readAssistantMessages(owner));
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const loadingRef = useRef(false);
  const drainTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typewriterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownRef = useRef(cooldownRemaining);
  // Latest messages for callbacks and the unmount flush, without stale closures.
  const messagesRef = useRef(messages);

  useEffect(() => {
    cooldownRef.current = cooldownRemaining;
  }, [cooldownRemaining]);

  // ── Persist messages (debounced) ─────────────────────
  useEffect(() => {
    messagesRef.current = messages;
    if (messages.length > 0) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        writeAssistantMessages(owner, messages);
        saveTimerRef.current = null;
      }, SAVE_DEBOUNCE_MS);
    }
  }, [messages, owner]);

  // ── Abort on close / unmount ───────────────────────
  useEffect(() => {
    if (!isOpen) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (drainTimerRef.current) {
        clearInterval(drainTimerRef.current);
        drainTimerRef.current = null;
      }
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      if (saveTimerRef.current) {
        writeAssistantMessages(owner, messagesRef.current);
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [owner]);

  // ── Cooldown timer ─────────────────────────────────
  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setTimeout(() => {
      setCooldownRemaining((prev) => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownRemaining]);

  const replaceAssistantContent = (assistantId: string, content: string) => {
    setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content } : m)));
  };

  const removeMessage = (messageId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
  };

  /** The viewer's context at send time; a failure is shown and the ask is not sent. */
  const readContext = (): TContext => {
    const room = source.getSnapshot();
    if (
      room.phase !== 'ready' ||
      room.identity.userId !== owner.userId ||
      room.identity.room.roomId !== owner.roomId
    ) {
      throw new Error('[FAIL-FAST] Assistant owner does not match the active room session');
    }
    const context = assistant.buildContext(room.room.state, owner.userId);
    // The bubble shows only for a seated viewer, and leaving the seat unmounts it.
    if (context === null) {
      throw new Error('[FAIL-FAST] Assistant ask from a viewer without a seat');
    }
    return context;
  };

  // ── Send one ask (streaming) ───────────────────────
  const sendAsk = async (
    ask: { readonly kind: string },
    displayText: string,
    withHistory: boolean,
  ) => {
    if (loadingRef.current) return;
    if (cooldownRef.current > 0) return;
    const scope = { gameType: owner.gameType, roomId: owner.roomId };
    let context: TContext;
    try {
      context = readContext();
    } catch (error: unknown) {
      // A context that cannot be built is a bug: logged with Sentry, and the ask is not sent.
      handleError(error, {
        label: `[${scope.gameType}] 小助手上下文`,
        logger: assistantLog,
        feedback: false,
      });
      showErrorToast('小助手暂时用不了', '请稍后重试');
      return;
    }

    setCooldownRemaining(COOLDOWN_SECONDS);
    cooldownRef.current = COOLDOWN_SECONDS;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMessage: AssistantMessage = {
      id: newRequestId(),
      role: 'user',
      content: displayText,
      timestamp: Date.now(),
    };
    const history: AssistantHistoryMessage[] = withHistory
      ? messagesRef.current
          .slice(-ASSISTANT_MAX_HISTORY_MESSAGES)
          .map(({ role, content }) => ({ role, content }))
      : [];
    setInputText('');
    setIsLoading(true);
    loadingRef.current = true;
    setIsStreaming(true);

    dismissKeyboard();

    // Placeholder assistant message filled by the stream
    const assistantId = newRequestId();
    const assistantMessage: AssistantMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMessage, assistantMessage]);

    try {
      let fullContent = '';
      // Typewriter buffer: accumulate tokens, flush at interval
      let displayedLength = 0;

      const flushBuffer = () => {
        const cleaned = fullContent.replaceAll(THINK_BLOCK, '').trim();
        if (cleaned.length > displayedLength) {
          displayedLength = Math.min(displayedLength + TYPEWRITER_CHARS_PER_TICK, cleaned.length);
          replaceAssistantContent(assistantId, cleaned.slice(0, displayedLength));
        }
      };

      const typewriterTimer = setInterval(flushBuffer, TYPEWRITER_INTERVAL_MS);
      typewriterTimerRef.current = typewriterTimer;
      const stopTypewriter = () => {
        clearInterval(typewriterTimer);
        typewriterTimerRef.current = null;
      };

      for await (const chunk of streamAssistantReply(
        scope,
        { context, history, ask },
        controller.signal,
      )) {
        if (controller.signal.aborted) {
          stopTypewriter();
          return;
        }
        if (chunk.type === 'delta') {
          fullContent += chunk.content;
        } else if (chunk.type === 'failed') {
          stopTypewriter();
          removeMessage(assistantId);
          const { failure } = chunk;
          if (failure.tone === 'notice') showNoticeToast(failure.title, failure.message);
          else showErrorToast(failure.title, failure.message);
          return;
        }
        // 'done' — streaming finished, let typewriter drain remaining buffer
      }

      // Drain remaining buffer via typewriter (don't show final content instantly)
      stopTypewriter();
      const finalContent = fullContent.replaceAll(THINK_BLOCK, '').trim();
      if (finalContent.length === 0) {
        assistantLog.error('Assistant reply is empty', { ...scope, reason: 'reply_empty' });
        removeMessage(assistantId);
        showErrorToast(SEND_FAILED, 'AI 没有回答，请换个问法再试');
        return;
      }
      await new Promise<void>((resolve) => {
        const drainTimer = setInterval(() => {
          if (controller.signal.aborted) {
            clearInterval(drainTimer);
            drainTimerRef.current = null;
            resolve();
            return;
          }
          if (displayedLength >= finalContent.length) {
            clearInterval(drainTimer);
            drainTimerRef.current = null;
            replaceAssistantContent(assistantId, finalContent);
            resolve();
          } else {
            displayedLength = Math.min(
              displayedLength + TYPEWRITER_CHARS_PER_TICK,
              finalContent.length,
            );
            replaceAssistantContent(assistantId, finalContent.slice(0, displayedLength));
          }
        }, TYPEWRITER_INTERVAL_MS);
        drainTimerRef.current = drainTimer;
      });
    } catch (err: unknown) {
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        // An aborted ask keeps whatever text already arrived; an empty placeholder goes.
        setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content !== ''));
        return;
      }
      removeMessage(assistantId);
      if (err instanceof Error && err.name === 'AssistantStreamError') {
        showErrorToast('回答中断', '请稍后重试');
        return;
      }
      // Network errors: log.warn + UI feedback, no Sentry
      if (isNetworkError(err)) {
        assistantLog.warn('Assistant ask network error', { ...scope, reason: 'network' }, err);
        showErrorToast(SEND_FAILED, NETWORK_ERROR);
        return;
      }
      handleError(err, { label: '发送消息', logger: assistantLog, feedback: false });
      showErrorToast(SEND_FAILED, getUserFacingMessage(err));
    } finally {
      setIsLoading(false);
      loadingRef.current = false;
      setIsStreaming(false);
      onReplySettled();
    }
  };

  // ── Public actions ─────────────────────────────────

  const sendChat = async (text: string) => {
    if (text.length === 0) return;
    const ask: AssistantChatAsk = { kind: 'chat', text };
    await sendAsk(ask, text, true);
  };

  const handleClearHistory = () => {
    showDestructiveAlert('清除聊天记录？', '此操作不可恢复。', '清除', () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setMessages([]);
      clearAssistantMessages(owner);
    });
  };

  return {
    messages,
    inputText,
    setInputText,
    isLoading,
    isStreaming,
    cooldownRemaining,
    handleSend: () => sendChat(inputText.trim()),
    handleQuickQuestion: (question) => void sendChat(question),
    sendAsk: (ask, displayText) => void sendAsk(ask, displayText, false),
    handleClearHistory,
  };
}
