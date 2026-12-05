/** Edits current-page text; readiness sends no prose to the server. */

import {
  STORY_RELAY_TEXT_MAX_LENGTH,
  type StoryRelayCommand,
  type StoryRelayState,
  type StoryRelayTask,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useId, useState } from 'react';

import { Button } from '@/components/Button';
import { TextArea } from '@/components/TextArea';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';
import IconArrowUndoOutline from '~icons/ion/arrow-undo-outline';
import IconCheckmarkOutline from '~icons/ion/checkmark-outline';

import type { StoryRelayFinalizationStatus } from '../hooks/useStoryRelayAutoSubmission';
import type { StoryRelayCommandSubmission } from '../hooks/useStoryRelayRoomState';
import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';

/** Width cap (px) of the Story Relay task column. */
const STORY_RELAY_CONTENT_MAX_WIDTH = 800;

function getEditorCopy(state: StoryRelayState, task: StoryRelayTask) {
  if (task.stepIndex === 0) return { label: '故事开头', placeholder: '故事从这里开始' };
  if (task.stepIndex === state.config.numberOfPlayers - 1) {
    return { label: '故事结局', placeholder: '写下故事的结局' };
  }
  return { label: '故事续写', placeholder: '写下接下来的故事' };
}

function getSubmissionStatusText(
  state: StoryRelayState,
  task: StoryRelayTask,
  entryKind: 'text' | 'empty' | undefined,
  finalization: StoryRelayFinalizationStatus,
): string {
  if (task.isSubmitted) return entryKind === 'empty' ? '已交空白' : '已收稿';
  if (state.phase === 'transition') return '本棒已结束';
  if (finalization === 'retrying') return '正在自动重试';
  if (finalization === 'failed') return '收稿失败';
  if (state.phase === 'settling') return '正在自动收稿';
  return '';
}

/**
 * The previous passage, open by default and scrolling past its height cap; collapsed, its last
 * two lines stay in the summary as the context to continue from. The task projection carries no
 * writer, so the passage stays anonymous.
 */
function PreviousPassage({ text }: { readonly text: string }) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <details
      className="storyrelay-previous"
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="storyrelay-previous-summary">
        <span>上一段</span>
        <span className="storyrelay-previous-toggle">{isOpen ? '收起' : '展开'}</span>
        {!isOpen && (
          <span className="storyrelay-previous-tail" aria-hidden>
            {text}
          </span>
        )}
      </summary>
      <p className="storyrelay-text" data-testid={TESTIDS.storyRelayPreviousEntry}>
        {text}
      </p>
    </details>
  );
}

/** Remounts per task so switching authors cannot carry another manuscript into the editor. */
export function StoryRelayTaskEditor({
  state,
  task,
  inputs,
  controlledSeat,
  submit,
  submission,
  finalization,
  isExpired,
}: {
  readonly state: StoryRelayState;
  readonly task: StoryRelayTask;
  readonly inputs: Map<number, string>;
  readonly controlledSeat: number | null;
  readonly submit: ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit'];
  readonly submission: StoryRelayCommandSubmission;
  readonly finalization: StoryRelayFinalizationStatus;
  readonly isExpired: boolean;
}) {
  const chain = state.chains.find((candidate) => candidate.id === task.chainId);
  if (chain === undefined) throw new Error('Story Relay task chain missing');
  const entry = chain.entries[task.stepIndex];
  const [text, setText] = useState(
    () => inputs.get(task.authorSeat) ?? (entry?.kind === 'text' ? entry.text : ''),
  );
  const isReady = state.readySeats.includes(task.authorSeat);
  const canEdit = state.phase === 'answering' && !isReady && !isExpired;
  const isValid = text.length <= STORY_RELAY_TEXT_MAX_LENGTH;
  const editorCopy = getEditorCopy(state, task);
  const countId = useId();
  const changeText = (value: string) => {
    inputs.set(task.authorSeat, value);
    setText(value);
  };
  const readyKey = commandKeyPress(
    submission,
    STORY_RELAY_ACTION_KEYS.taskReady,
    async (actionKey) => {
      if (!isValid) {
        showNoticeToast('无法准备', '正文超过 512 字符，请缩短后再准备');
        return;
      }
      await submit(
        '更新准备状态',
        {
          type: 'storyrelay.task.ready.set',
          roundId: task.roundId,
          stepIndex: task.stepIndex,
          chainId: task.chainId,
          isReady: !isReady,
        },
        { controlledSeat, actionKey },
      );
    },
  );
  const previous = task.previousEntry;
  const statusText = getSubmissionStatusText(state, task, entry?.kind, finalization);
  return (
    <RoomTaskFrame
      maxWidth={STORY_RELAY_CONTENT_MAX_WIDTH}
      testId={TESTIDS.storyRelayTask}
      inset="wide"
      header={null}
      footer={
        <>
          {statusText !== '' && <p className="storyrelay-status">{statusText}</p>}
          {state.phase === 'answering' && (
            <Button
              {...readyKey}
              disabled={isExpired || readyKey.disabled}
              data-testid={TESTIDS.storyRelayReady}
            >
              {isReady ? (
                <IconArrowUndoOutline aria-hidden />
              ) : (
                <IconCheckmarkOutline aria-hidden />
              )}
              {isReady ? '取消准备' : '准备好了'}
            </Button>
          )}
        </>
      }
    >
      {previous !== null && (
        <PreviousPassage text={previous.kind === 'text' ? previous.text : '上一段留白'} />
      )}
      <div className="storyrelay-editor-field">
        <TextArea
          height="fill"
          data-testid={TESTIDS.storyRelayEditor}
          aria-label={editorCopy.label}
          aria-describedby={countId}
          maxLength={STORY_RELAY_TEXT_MAX_LENGTH}
          value={text}
          onChange={(event) => changeText(event.target.value)}
          readOnly={!canEdit}
          placeholder={editorCopy.placeholder}
        />
        <span
          id={countId}
          className="storyrelay-editor-count"
          data-invalid={isValid ? undefined : true}
        >
          {text.length} / {STORY_RELAY_TEXT_MAX_LENGTH}
        </span>
      </div>
    </RoomTaskFrame>
  );
}
