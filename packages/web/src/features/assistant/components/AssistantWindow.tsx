/**
 * AssistantWindow - the floating bubble over every page while a room with an assistant is open,
 * and the chat window it opens: streamed replies, scroll-to-bottom, typing indicator, quick
 * questions and the input row. Shared by every game; the game supplies only `GameAssistant`.
 * Logic lives in useAssistant; this file renders only.
 */
import './Assistant.css';
import '@/components/HeaderSurface.css';

import { ASSISTANT_MAX_CHAT_TEXT_LENGTH } from '@game-judge/game-engine/platform/assistant';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useLayoutEffect, useRef, useState } from 'react';

import speech from '@/assets/journal/speech.webp';
import { AppDialog } from '@/components/AppDialog';
import { Chip } from '@/components/Chip';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { KeyGroupProvider } from '@/components/keyGroup';
import { Spinner } from '@/components/Spinner';
import { TextArea } from '@/components/TextArea';
import { useAssistant } from '@/features/assistant/hooks/useAssistant';
import { withShownReply } from '@/features/assistant/model/AssistantMessage';
import { BUBBLE_SIZE } from '@/features/assistant/model/bubbleLayout';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import type { RoomLink } from '@/platform/realtime/types';
import { TESTIDS } from '@/testids';

import { AssistantBubbleFab } from './AssistantBubbleFab';
import { MessageBubble } from './MessageBubble';
import { TypingIndicator } from './TypingIndicator';

/** Distance from bottom to show scroll-to-bottom FAB */
const SCROLL_THRESHOLD = 100;
const MAX_QUICK_QUESTIONS = 6;

interface AssistantWindowProps<TState extends BaseGameState<string>, TContext> {
  readonly gameType: GameType;
  readonly session: RoomLink<TState, object>;
  readonly assistant: GameAssistant<TState, TContext>;
  readonly userId: string;
  readonly roomId: string;
  /** When this turns from false to true, the bubble pulses to draw attention. */
  readonly triggerPulse: boolean;
}

export function AssistantWindow<TState extends BaseGameState<string>, TContext>({
  gameType,
  session,
  assistant,
  userId,
  roomId,
  triggerPulse,
}: AssistantWindowProps<TState, TContext>) {
  const chat = useAssistant(session, assistant, { gameType, userId, roomId });
  const { messages, pendingReply } = chat;
  // One list, so the streaming reply keeps its row (same id) when it settles.
  const shownMessages = withShownReply(messages, pendingReply);

  // ── Pulse after roles are assigned (a false → true edge, not the initial value) ──
  const [previousTrigger, setPreviousTrigger] = useState(triggerPulse);
  const [pulseCount, setPulseCount] = useState(0);
  if (previousTrigger !== triggerPulse) {
    setPreviousTrigger(triggerPulse);
    if (triggerPulse) setPulseCount(pulseCount + 1);
  }

  // ── Scroll-to-bottom: the user scrolled away while the list had this many messages ──
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scrolledAwayAt, setScrolledAwayAt] = useState<number | null>(null);
  // A new message (from any source) brings the list back to the bottom.
  const showScrollButton = scrolledAwayAt === messages.length;

  const handleScroll = () => {
    const list = listRef.current;
    if (list === null) return;
    const distanceFromBottom = list.scrollHeight - list.scrollTop - list.clientHeight;
    setScrolledAwayAt(distanceFromBottom > SCROLL_THRESHOLD ? messages.length : null);
  };

  // Follow new and streaming content unless the user scrolled away.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || showScrollButton) return;
    list.scrollTop = list.scrollHeight;
  }, [messages, pendingReply, showScrollButton]);

  const attachList = (list: HTMLDivElement | null) => {
    listRef.current = list;
    if (list !== null) list.scrollTop = list.scrollHeight;
  };

  // The window's keys are the hook's one key group (an ask from outside holds them too).
  const sendKey = chat.keyOf('send');
  // Sending clears the text and starts the cooldown; a busy key ignores this gate (keeps its
  // focus) while its own ask runs.
  const isSendUnavailable = !chat.inputText.trim() || chat.cooldownRemaining > 0;

  const renderSendContent = () => {
    // Loading disables the key, so the spinner draws on the disabled face, not the primary fill.
    if (chat.isLoading) return <Spinner size="sm" inKey />;
    if (chat.cooldownRemaining > 0) return chat.cooldownRemaining;
    return <InkIcon name="up" />;
  };

  return (
    <>
      <div
        className="assistant-bubble-anchor"
        style={{
          '--assistant-bubble-x': `${chat.bubble.position.x}px`,
          '--assistant-bubble-y': `${chat.bubble.position.y}px`,
          '--assistant-bubble-size': `${BUBBLE_SIZE}px`,
        }}
      >
        {pulseCount > 0 && <span key={pulseCount} className="assistant-pulse" aria-hidden />}
        <AssistantBubbleFab drag={chat.bubble} />
      </div>

      <KeyGroupProvider group={chat.keys}>
        <AppDialog.Root
          open={chat.isOpen}
          logName="AssistantWindow"
          onOpenChange={(details) => {
            if (!details.open) chat.close();
          }}
          lazyMount
          unmountOnExit
        >
          <AppDialog.Portal>
            <AppDialog.Backdrop tone="light" />
            <AppDialog.Positioner
              className="assistant-positioner"
              style={{ '--assistant-keyboard-height': `${chat.keyboardHeight}px` }}
            >
              <AppDialog.Content className="assistant-window" data-testid={TESTIDS.assistantWindow}>
                <header className="assistant-header ink-divider">
                  <AppDialog.Title className="assistant-title">{assistant.title}</AppDialog.Title>
                  <div className="assistant-header-buttons">
                    <IconButton
                      label="清除聊天记录"
                      icon={<InkIcon name="trash" />}
                      onClick={chat.handleClearHistory}
                    />
                    <IconButton label="关闭" icon={<InkIcon name="close" />} onClick={chat.close} />
                  </div>
                </header>

                <div className="assistant-messages-wrapper">
                  <div
                    ref={attachList}
                    className="assistant-messages"
                    role="log"
                    aria-label="聊天记录"
                    aria-busy={chat.isLoading}
                    onScroll={handleScroll}
                  >
                    {messages.length === 0 ? (
                      <p className="assistant-empty">
                        <InkWash src={gameGuideCover(gameType)} className="assistant-game-cover" />
                        你好！我是{assistant.title}
                        <br />
                        {assistant.greeting}
                      </p>
                    ) : (
                      shownMessages.map((message) => (
                        <MessageBubble
                          key={message.id}
                          message={message}
                          isStreaming={message.id === pendingReply?.id}
                        />
                      ))
                    )}
                    {pendingReply?.content === '' && <TypingIndicator />}
                  </div>

                  {showScrollButton && (
                    <span className="assistant-scroll-bottom">
                      <IconButton
                        size="sm"
                        label="滚动到底部"
                        icon={<InkIcon name="down" />}
                        onClick={() =>
                          listRef.current?.scrollTo({
                            top: listRef.current.scrollHeight,
                            behavior: 'smooth',
                          })
                        }
                      />
                    </span>
                  )}
                </div>

                <div className="assistant-quick-questions">
                  {chat.contextQuestions.slice(0, MAX_QUICK_QUESTIONS).map((question) => (
                    <Chip key={question} submit={chat.keyOf(`quick:${question}`)}>
                      <InkWash
                        src={assistant.questionArt?.get(question) ?? speech}
                        className="assistant-question-art"
                      />
                      <span className="assistant-quick-question-text">{question}</span>
                    </Chip>
                  ))}
                </div>

                <div className="assistant-input-row">
                  <TextArea
                    height="auto-capped"
                    placeholder="输入消息"
                    aria-label="输入消息"
                    value={chat.inputText}
                    onChange={(event) => chat.setInputText(event.target.value)}
                    maxLength={ASSISTANT_MAX_CHAT_TEXT_LENGTH}
                    rows={1}
                    disabled={chat.isLoading}
                  />
                  <IconButton
                    variant="primary"
                    size="sm"
                    label="发送"
                    icon={renderSendContent()}
                    submit={sendKey}
                    disabled={isSendUnavailable}
                  />
                </div>
              </AppDialog.Content>
            </AppDialog.Positioner>
          </AppDialog.Portal>
        </AppDialog.Root>
      </KeyGroupProvider>
    </>
  );
}
