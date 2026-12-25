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
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { KeyGroupProvider } from '@/components/keyGroup';
import { PanelDialog } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { TextArea } from '@/components/TextArea';
import { useAssistant } from '@/features/assistant/hooks/useAssistant';
import { withShownReply } from '@/features/assistant/model/AssistantMessage';
import { BUBBLE_SIZE } from '@/features/assistant/model/bubbleLayout';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import { gameArtwork } from '@/features/navigation/model/gameBoxArt';
import type { RoomLink } from '@/platform/realtime/types';
import { TESTIDS } from '@/testids';

import { AssistantBubbleFab } from './AssistantBubbleFab';
import { MessageBubble } from './MessageBubble';
import { TypingIndicator } from './TypingIndicator';

/** Distance from bottom to show scroll-to-bottom FAB */
const SCROLL_THRESHOLD = 100;
const MAX_QUICK_QUESTIONS = 6;
const MAX_FOLLOW_UPS = 3;

interface AssistantWindowProps<TState extends BaseGameState<string>, TContext> {
  readonly gameType: GameType;
  readonly session: RoomLink<TState, object>;
  readonly assistant: GameAssistant<TState, TContext>;
  readonly userId: string;
  readonly roomId: string;
  readonly isSeated: boolean;
  /** When this turns from false to true, the bubble pulses to draw attention. */
  readonly triggerPulse: boolean;
}

type AssistantChat = ReturnType<typeof useAssistant>;

function AssistantHeader({
  title,
  chat,
}: {
  readonly title: string;
  readonly chat: AssistantChat;
}) {
  const { bubble } = chat;
  return (
    <>
      <header className="assistant-header ink-divider">
        <IconButton
          variant="plain"
          label="悬浮按钮设置"
          icon={<InkIcon name="settings" />}
          aria-haspopup="dialog"
          onClick={chat.togglePlacement}
        />
        <AppDialog.Title className="assistant-title">{title}</AppDialog.Title>
        <IconButton
          variant="plain"
          label="关闭"
          icon={<InkIcon name="close" />}
          onClick={chat.close}
        />
      </header>
      <PanelDialog
        open={chat.showPlacement}
        title="悬浮按钮设置"
        height="fit"
        closeLabel="关闭悬浮按钮设置"
        onClose={chat.dismissPlacement}
        unsavedChanges={null}
        footer={null}
      >
        <div className="assistant-placement">
          <span>隐藏后仍可从房间菜单打开小助手。</span>
          <Button size="sm" variant="ghost" onClick={() => bubble.moveTo('left')}>
            移到左侧
          </Button>
          <Button size="sm" variant="ghost" onClick={() => bubble.moveTo('right')}>
            移到右侧
          </Button>
          <Button size="sm" variant="ghost" onClick={() => bubble.moveTo('reset')}>
            复位
          </Button>
          <Button size="sm" variant="ghost" onClick={bubble.toggleHidden}>
            {bubble.hidden ? '恢复' : '隐藏'}
          </Button>
        </div>
        <span role="status">{bubble.announcement}</span>
      </PanelDialog>
    </>
  );
}

function AssistantIntro({
  gameType,
  greeting,
  chat,
  isSeated,
}: {
  readonly gameType: GameType;
  readonly greeting: string;
  readonly chat: AssistantChat;
  readonly isSeated: boolean;
}) {
  return (
    <>
      <div className="assistant-context">
        <span>{chat.suggestions?.phaseLabel}</span>
        <span>{isSeated ? '玩家视角' : '公开视角'}</span>
      </div>
      <p className="assistant-empty">
        <InkWash src={gameArtwork(gameType).artUrl} className="assistant-game-cover" />
        <span>
          <strong className="assistant-phase">这一轮，想问什么？</strong>
          {greeting}
        </span>
      </p>
      <div className="assistant-quick-questions">
        {chat.suggestions?.questions.slice(0, MAX_QUICK_QUESTIONS).map(({ id, text, art }) => (
          <Pressable
            fill
            key={id}
            submit={chat.keyOf(`quick:${text}`)}
            disabled={chat.cooldownRemaining > 0}
          >
            <span className="assistant-prompt">
              <InkIcon name="next" className="assistant-arrow" />
              <InkWash src={art} className="assistant-question-art" />
              <span>{text}</span>
            </span>
          </Pressable>
        ))}
      </div>
    </>
  );
}

function AssistantFollowUps({ chat }: { readonly chat: AssistantChat }) {
  if (chat.isLoading || chat.messages.at(-1)?.role !== 'assistant') return null;
  const lastQuestion = chat.messages.at(-2);
  const questions = chat.suggestions?.questions.filter(
    ({ text }) => lastQuestion?.role !== 'user' || text !== lastQuestion.content,
  );
  if (!questions?.length) return null;
  return (
    <div className="assistant-follow-ups" role="group" aria-label="快捷追问">
      {questions.slice(0, MAX_FOLLOW_UPS).map(({ id, text }) => (
        <Button
          key={id}
          variant="text"
          size="sm"
          submit={chat.keyOf(`quick:${text}`)}
          disabled={chat.cooldownRemaining > 0}
        >
          {text}
          <InkIcon name="next" />
        </Button>
      ))}
    </div>
  );
}

/** The shared room assistant and its movable seal. */
export function AssistantWindow<TState extends BaseGameState<string>, TContext>({
  gameType,
  session,
  assistant,
  userId,
  roomId,
  isSeated,
  triggerPulse,
}: AssistantWindowProps<TState, TContext>) {
  const chat = useAssistant(session, assistant, { gameType, userId, roomId, isSeated });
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
  const intro = shownMessages.length === 0;
  const showScrollButton = !intro && scrolledAwayAt === messages.length;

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
    list.scrollTop = intro ? 0 : list.scrollHeight;
  }, [messages, pendingReply, showScrollButton, intro, chat.suggestions]);

  const attachList = useCallback(
    (list: HTMLDivElement | null) => {
      listRef.current = list;
      if (list !== null && !intro) list.scrollTop = list.scrollHeight;
    },
    [intro],
  );

  // The window's keys are the hook's one key group (an ask from outside holds them too).
  const sendKey = chat.keyOf('send');
  // Sending clears the text and starts the cooldown; a busy key ignores this gate (keeps its
  // focus) while its own ask runs.
  const isSendUnavailable = !chat.inputText.trim() || chat.cooldownRemaining > 0;

  const renderSendContent = () => {
    // Loading disables the key, so the spinner draws on the disabled face, not the primary fill.
    if (chat.isLoading) return <Spinner size="sm" inKey />;
    if (chat.cooldownRemaining > 0) return chat.cooldownRemaining;
    return (
      <>
        发送 <InkIcon name="up" />
      </>
    );
  };

  return (
    <>
      <div
        className="assistant-bubble-anchor"
        hidden={chat.bubble.hidden}
        data-open={chat.isOpen}
        style={{
          '--assistant-bubble-x': `${chat.bubble.position.x}px`,
          '--assistant-bubble-y': `${chat.bubble.position.y}px`,
          '--assistant-bubble-size': `${BUBBLE_SIZE}px`,
        }}
      >
        {pulseCount > 0 && <span key={pulseCount} className="assistant-pulse" aria-hidden />}
        <AssistantBubbleFab drag={chat.bubble} />
        <span role="status" className="visually-hidden">
          {chat.bubble.announcement}
        </span>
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
                <AssistantHeader title={assistant.title} chat={chat} />

                <div className="assistant-messages-wrapper">
                  <div
                    ref={attachList}
                    className="assistant-messages"
                    role="log"
                    aria-label="聊天记录"
                    aria-busy={chat.isLoading}
                    onScroll={handleScroll}
                  >
                    {intro ? (
                      <AssistantIntro
                        gameType={gameType}
                        greeting={assistant.greeting}
                        chat={chat}
                        isSeated={isSeated}
                      />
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
                    <AssistantFollowUps chat={chat} />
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

                <div className="assistant-input-row">
                  <TextArea
                    tone="quiet"
                    height="auto-capped"
                    placeholder="输入消息"
                    aria-label="输入消息"
                    value={chat.inputText}
                    onChange={(event) => chat.setInputText(event.target.value)}
                    maxLength={ASSISTANT_MAX_CHAT_TEXT_LENGTH}
                    rows={1}
                    disabled={chat.isLoading}
                  />
                  <div className="assistant-composer-actions">
                    <Button
                      variant="text"
                      size="sm"
                      aria-label="清空对话"
                      disabled={intro}
                      onClick={chat.handleClearHistory}
                    >
                      清空对话
                    </Button>
                    <Pressable aria-label="发送" submit={sendKey} disabled={isSendUnavailable}>
                      <span className="assistant-send">{renderSendContent()}</span>
                    </Pressable>
                  </div>
                </div>
              </AppDialog.Content>
            </AppDialog.Positioner>
          </AppDialog.Portal>
        </AppDialog.Root>
      </KeyGroupProvider>
    </>
  );
}
