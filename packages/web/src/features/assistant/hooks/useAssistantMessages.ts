/**
 * useAssistantMessages - the assistant conversation: message list, streamed reply, cooldown,
 * request cancellation and local persistence.
 *
 * Owns message CRUD and the chat service call. No UI rendering, no gesture handling and no game
 * knowledge: the viewer's context comes from the game's `GameAssistant.buildContext`.
 *
 * `messages` is the settled conversation, the only thing persisted and cut into the next ask's
 * history; the reply being streamed is `pendingReply` and joins it only when it settles with text.
 * Clearing the history ends the ask in flight the way closing the window does — its request is
 * aborted, so the answer never settles, and its pending reply is removed, so a cancel has no
 * shown text to keep: nothing of it enters the cleared conversation.
 */

import {
  type AssistantChatAsk,
  type AssistantHistoryMessage,
  toAssistantHistory,
} from '@game-judge/game-engine/platform/assistant';
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useEffect, useRef, useState } from 'react';

import { type KeyGroup, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import {
  type AssistantMessage,
  type PendingAssistantReply,
  withShownReply,
} from '@/features/assistant/model/AssistantMessage';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import type { LinkSnapshot } from '@/platform/realtime/types';
import { askAssistant } from '@/services/assistant/assistantChatService';
import {
  type AssistantStorageOwner,
  clearAssistantMessages,
  readAssistantMessages,
  writeAssistantMessages,
} from '@/services/assistant/assistantMessageStore';
import { showDestructiveAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

const assistantLog = log.extend('Assistant');

const COOLDOWN_SECONDS = 5;
/** Settled messages are written this long after the last change (and on unmount). */
export const ASSISTANT_SAVE_DEBOUNCE_MS = 500;
/** Typewriter: minimum ms between flushing buffered tokens to UI */
const TYPEWRITER_INTERVAL_MS = 30;
/** Typewriter: characters to release per tick */
const TYPEWRITER_CHARS_PER_TICK = 2;

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/g;
const SEND_FAILED = '发送失败';

/**
 * What started the ask in flight: the window's 发送 key, one of its quick-question chips (by
 * question text), or an ask from outside the window (`sendAsk`).
 */
export type AssistantAskKey = 'send' | `quick:${string}` | 'bridge';

/** The asks the window's own keys start. */
export type AssistantWindowKey = Exclude<AssistantAskKey, 'bridge'>;

export interface UseAssistantMessagesReturn {
  /** The settled conversation. */
  readonly messages: AssistantMessage[];
  /** The reply being streamed, or null when no ask is in flight. */
  readonly pendingReply: PendingAssistantReply | null;
  readonly inputText: string;
  readonly setInputText: (text: string) => void;
  /** An ask is in flight (`pendingReply` is set). */
  readonly isLoading: boolean;
  readonly cooldownRemaining: number;
  /** Sends the typed text as the 发送 key's ask; resolves when it settles. */
  readonly handleSend: () => Promise<void>;
  /**
   * The window's key group: the window renders its keys under it (`KeyGroupProvider`). An ask from
   * outside the window holds every key.
   */
  readonly keys: KeyGroup;
  /**
   * A window submit key of `keys`: busy while its own ask runs, held while another key's ask or an
   * ask from outside the window runs. The ask presents every failure itself (toast + log).
   */
  readonly keyOf: (key: AssistantWindowKey) => SubmitKey;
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
 * @param onReplySettled Refreshes suggestions unless the window aborted the request.
 */
export function useAssistantMessages<TState extends BaseGameState<string>, TContext>(
  source: AssistantRoomSource<TState>,
  assistant: GameAssistant<TState, TContext>,
  isOpen: boolean,
  owner: AssistantStorageOwner,
  onReplySettled: () => void,
): UseAssistantMessagesReturn {
  // The read is pure (a useState initializer runs in render); a bad entry is discarded in the
  // Effect below.
  const [loaded] = useState(() => readAssistantMessages(owner));
  const [messages, setMessages] = useState<AssistantMessage[]>(loaded.messages);
  const [inputText, setInputText] = useState('');
  const [pendingReply, setPendingReply] = useState<PendingAssistantReply | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  // The window's keys are one key group; an ask from outside the window (no key) holds them all.
  const [isBridgeAsking, setIsBridgeAsking] = useState(false);
  const keys = useKeyGroup('小助手', { heldBy: isBridgeAsking });

  const abortControllerRef = useRef<AbortController | null>(null);
  // The ask in flight from any source: it keeps a window key and an ask from outside the window
  // (which no key group sees) from running together. The keys' own state is the key group.
  const loadingRef = useRef(false);
  const drainTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typewriterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownRef = useRef(cooldownRemaining);
  // Latest messages and pending reply for callbacks and the unmount flush, without stale closures.
  const messagesRef = useRef(messages);
  const pendingRef = useRef<PendingAssistantReply | null>(null);

  useEffect(() => {
    if (loaded.discard !== null) loaded.discard();
  }, [loaded]);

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
      }, ASSISTANT_SAVE_DEBOUNCE_MS);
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
      // Unmounting mid-stream ends the ask like a cancel: the text already shown is kept.
      const pending = pendingRef.current;
      const keepsReplyText = pending !== null && pending.content.length > 0;
      if (saveTimerRef.current !== null || keepsReplyText) {
        writeAssistantMessages(owner, withShownReply(messagesRef.current, pending));
      }
      if (saveTimerRef.current !== null) {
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

  const showPendingReply = (next: PendingAssistantReply | null) => {
    pendingRef.current = next;
    setPendingReply(next);
  };

  /** The viewer's context at send time; a failure is shown and the ask is not sent. */
  const readContext = (): TContext => {
    const room = source.getSnapshot();
    if (
      room.phase !== 'ready' ||
      room.identity.userId !== owner.userId ||
      room.identity.room.roomId !== owner.roomId ||
      assistant.isSeated(room.room.state, owner.userId) !== owner.isSeated
    ) {
      throw new Error('[FAIL-FAST] Assistant owner does not match the active room session');
    }
    return assistant.buildContext(room.room.state, owner.userId);
  };

  // ── Send one ask (streaming) ───────────────────────
  const sendAsk = async (
    ask: { readonly kind: string },
    displayText: string,
    withHistory: boolean,
    key: AssistantAskKey,
  ) => {
    // While an ask runs, only an ask from outside the window can land here: the window's keys are
    // busy/held by their key group, so a window key here is a program error. Such an outside ask is
    // dropped.
    if (loadingRef.current) {
      if (key !== 'bridge') {
        assistantLog.error('Assistant key pressed while an ask is in flight', {
          key,
          gameType: owner.gameType,
          roomId: owner.roomId,
        });
        throw new Error(`[FAIL-FAST] Assistant key "${key}" pressed while an ask is in flight`);
      }
      assistantLog.warn('Bridge ask dropped: another ask is in flight', { kind: ask.kind });
      return;
    }
    if (cooldownRef.current > 0) {
      // The cooldown disables only the 发送 key; a quick question or an outside ask pressed during
      // it is dropped (main's behaviour; whether to tell the player is an open product question).
      assistantLog.info('Ask dropped during the cooldown', {
        key,
        cooldownRemaining: cooldownRef.current,
        gameType: owner.gameType,
        roomId: owner.roomId,
      });
      return;
    }
    const scope = { gameType: owner.gameType, roomId: owner.roomId };
    let context: TContext;
    let history: AssistantHistoryMessage[];
    try {
      context = readContext();
      history = withHistory ? toAssistantHistory(messagesRef.current) : [];
    } catch (error: unknown) {
      // A request that cannot be built is a bug: logged with Sentry, told to the player, not sent,
      // and nothing changes (no cooldown, no message).
      handleError(error, {
        label: `[${scope.gameType}] 小助手请求`,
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
    setInputText('');
    loadingRef.current = true;
    if (key === 'bridge') setIsBridgeAsking(true);

    dismissKeyboard();

    // The reply is pending until it settles; only then does it join the conversation.
    const pending: PendingAssistantReply = {
      id: newRequestId(),
      content: '',
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMessage]);
    showPendingReply(pending);
    const showReplyText = (content: string) => showPendingReply({ ...pending, content });
    // Keep the current pending reply's shown text (none once cleared). Read it now: `finally`
    // clears the pending reply before the update runs.
    const keepShownText = () => {
      const shown = pendingRef.current;
      setMessages((prev) => withShownReply(prev, shown));
    };

    try {
      let fullContent = '';
      // Typewriter buffer: accumulate tokens, flush at interval
      let displayedLength = 0;

      const flushBuffer = () => {
        const cleaned = fullContent.replaceAll(THINK_BLOCK, '').trim();
        if (cleaned.length > displayedLength) {
          displayedLength = Math.min(displayedLength + TYPEWRITER_CHARS_PER_TICK, cleaned.length);
          showReplyText(cleaned.slice(0, displayedLength));
        }
      };

      const typewriterTimer = setInterval(flushBuffer, TYPEWRITER_INTERVAL_MS);
      typewriterTimerRef.current = typewriterTimer;
      const stopTypewriter = () => {
        clearInterval(typewriterTimer);
        typewriterTimerRef.current = null;
      };

      const outcome = await askAssistant(
        scope,
        { context, history, ask },
        controller.signal,
        (text) => {
          fullContent += text;
        },
      );
      stopTypewriter();
      if (outcome.kind === 'cancelled') {
        keepShownText();
        return;
      }
      if (outcome.kind === 'failed') {
        const { failure } = outcome;
        if (failure.tone === 'notice') showNoticeToast(failure.title, failure.message);
        else showErrorToast(failure.title, failure.message);
        return;
      }

      // Answered: drain the remaining buffer via typewriter (don't show final content instantly)
      const finalContent = fullContent.replaceAll(THINK_BLOCK, '').trim();
      if (finalContent.length === 0) {
        assistantLog.error('Assistant reply is empty', { ...scope, reason: 'reply_empty' });
        showErrorToast(SEND_FAILED, 'AI 没有回答，请换个问法再试');
        return;
      }
      const drained = await new Promise<boolean>((resolve) => {
        const drainTimer = setInterval(() => {
          if (controller.signal.aborted) {
            clearInterval(drainTimer);
            drainTimerRef.current = null;
            resolve(false);
            return;
          }
          if (displayedLength >= finalContent.length) {
            clearInterval(drainTimer);
            drainTimerRef.current = null;
            resolve(true);
          } else {
            displayedLength = Math.min(
              displayedLength + TYPEWRITER_CHARS_PER_TICK,
              finalContent.length,
            );
            showReplyText(finalContent.slice(0, displayedLength));
          }
        }, TYPEWRITER_INTERVAL_MS);
        drainTimerRef.current = drainTimer;
      });
      if (!drained) {
        // Closed while the answer was still being typed out: keep what was shown, like a cancel.
        keepShownText();
        return;
      }
      const reply: AssistantMessage = {
        id: pending.id,
        role: 'assistant',
        content: finalContent,
        timestamp: pending.timestamp,
      };
      setMessages((prev) => [...prev, reply]);
    } catch (err: unknown) {
      // The service resolves every request failure; only a programming error reaches here.
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      handleError(err, {
        label: `[${scope.gameType}] 小助手发送`,
        logger: assistantLog,
        feedback: false,
      });
      showErrorToast(SEND_FAILED, '小助手暂时用不了，请稍后重试');
    } finally {
      showPendingReply(null);
      loadingRef.current = false;
      setIsBridgeAsking(false);
      if (!controller.signal.aborted) onReplySettled();
    }
  };

  // ── Public actions ─────────────────────────────────

  const sendChat = async (text: string, key: AssistantWindowKey) => {
    if (text.length === 0) return;
    const ask: AssistantChatAsk = { kind: 'chat', text };
    await sendAsk(ask, text, true, key);
  };

  const handleSend = () => sendChat(inputText.trim(), 'send');

  const handleClearHistory = () => {
    showDestructiveAlert('清除聊天记录？', '此操作不可恢复。', '清除', () => {
      // End the ask in flight (its `finally` still releases loading; the cooldown runs out): the
      // aborted request never settles an answer, and with its pending reply removed a cancel
      // keeps no text. The typewriter stops so no tick shows the reply again.
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      showPendingReply(null);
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
    pendingReply,
    inputText,
    setInputText,
    isLoading: pendingReply !== null,
    cooldownRemaining,
    handleSend,
    keys,
    keyOf: (key) =>
      key === 'send'
        ? { key, label: '发送', action: handleSend }
        : { key, label: '快捷提问', action: () => sendChat(key.slice('quick:'.length), key) },
    sendAsk: (ask, displayText) => void sendAsk(ask, displayText, false, 'bridge'),
    handleClearHistory,
  };
}
