/** Edits current-page text; only explicit submission sends prose to the server. */

import {
  getStoryRelayTextGraphemeCount,
  matchesStoryRelayPrompt,
  STORY_RELAY_TEXT_MAX_LENGTH,
  type StoryRelayCommand,
  type StoryRelayState,
  type StoryRelayTask,
  truncateStoryRelayText,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useId, useState } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Disclosure } from '@/components/Disclosure';
import { useKeyGroupContext } from '@/components/keyGroup';
import { TextArea } from '@/components/TextArea';
import { RelayPromptChoices } from '@/features/room/components/RelayPromptChoices';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';

export interface StoryRelayDraft {
  readonly text: string;
  readonly prompt?: string;
}

function getEditorCopy(state: StoryRelayState, task: StoryRelayTask) {
  if (task.stepIndex === 0) {
    return {
      label: '故事开头',
      placeholder: '故事从这里开始',
      icon: <ActionArt name="quill" />,
      description: task.promptChoices.length > 0 ? '开头须完整包含所选题词。' : undefined,
    };
  }
  if (task.stepIndex === state.config.numberOfPlayers - 1) {
    return {
      label: '故事结局',
      placeholder: '写下故事的结局',
      icon: <ActionArt name="book" />,
      description: '这是最后一棒，请为故事写一个结尾。',
    };
  }
  return { label: '故事续写', placeholder: '写下接下来的故事', icon: <ActionArt name="quill" /> };
}

/**
 * The previous passage, open by default and scrolling past its height cap; collapsed, its last
 * two lines stay in the summary as the context to continue from. The task projection carries no
 * writer, so the passage stays anonymous.
 */
function PreviousPassage({ text }: { readonly text: string }) {
  return (
    <div className="storyrelay-previous">
      <Disclosure variant="panel" label="上一段" defaultOpen tail={text}>
        <p className="storyrelay-text" data-testid={TESTIDS.storyRelayPreviousEntry}>
          {text}
        </p>
      </Disclosure>
    </div>
  );
}

/** Remounts per task so switching authors cannot carry another manuscript into the editor. */
export function StoryRelayTaskEditor({
  state,
  task,
  inputs,
  controlledSeat,
  submit,
  remainingSeconds,
}: {
  readonly state: StoryRelayState;
  readonly task: StoryRelayTask;
  readonly inputs: Map<number, StoryRelayDraft>;
  readonly controlledSeat: number | null;
  readonly submit: ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit'];
  readonly remainingSeconds: number | null;
}) {
  if (state.phase !== 'answering') {
    throw new Error('[FAIL-FAST] Story Relay editor renders only while answering');
  }
  const commands = useKeyGroupContext('轮流讲故事写作');
  const chain = state.chains.find((candidate) => candidate.id === task.chainId);
  if (chain === undefined) throw new Error('[FAIL-FAST] Story Relay task chain missing');
  const entry = chain.entries[task.stepIndex];
  const [draft, setDraft] = useState<StoryRelayDraft>(
    () => inputs.get(task.authorSeat) ?? { text: entry?.kind === 'text' ? entry.text : '' },
  );
  const count = getStoryRelayTextGraphemeCount(draft.text);
  const [revising, setRevising] = useState(false);
  const editing = revising || !state.readySeats.includes(task.authorSeat);
  const busy = commands.holds('any');
  const canEdit = editing && !busy && remainingSeconds !== 0;
  const editorCopy = getEditorCopy(state, task);
  const countId = useId();
  const descriptionId = useId();
  const titleId = useId();
  const updateDraft = (value: StoryRelayDraft) => {
    inputs.set(task.authorSeat, value);
    setDraft(value);
  };
  const submitKey = commandSubmitKey(
    STORY_RELAY_ACTION_KEYS.taskReady,
    '完成编辑',
    async (actionKey) => {
      if (!canEdit) return;
      if (!matchesStoryRelayPrompt(draft, task.promptChoices)) {
        showNoticeToast(
          '无法提交',
          draft.prompt ? `请在开头完整写出「${draft.prompt}」` : '请先选择一个题词',
        );
        return;
      }
      const { roundId, stepIndex, chainId } = task;
      const ok = await submit(
        '完成编辑',
        draft.text.trim()
          ? { type: 'storyrelay.text.submit', roundId, stepIndex, chainId, ...draft }
          : { type: 'storyrelay.task.empty.submit', roundId, stepIndex, chainId },
        { controlledSeat, actionKey },
      );
      if (ok) setRevising(false);
    },
  );
  const previous = task.previousEntry;
  return (
    <RoomTaskFrame
      gameType="storyrelay"
      maxWidth={STORY_RELAY_CONTENT_MAX_WIDTH}
      testId={TESTIDS.storyRelayTask}
      inset="wide"
      header={
        <RoomTaskHeading
          icon={editorCopy.icon}
          title={editorCopy.label}
          titleId={titleId}
          descriptionId={descriptionId}
          description={editorCopy.description}
        />
      }
      footer={
        <SubmissionControls
          remainingSeconds={remainingSeconds}
          editing={editing}
          busy={busy}
          disabled={count > STORY_RELAY_TEXT_MAX_LENGTH}
          submitKey={submitKey}
          onEdit={() => setRevising(true)}
          submitTestId={TESTIDS.storyRelayReady}
          editTestId={TESTIDS.storyRelayReady}
        />
      }
    >
      {task.promptChoices.length > 0 && (
        <RelayPromptChoices
          choices={task.promptChoices}
          value={draft.prompt ?? ''}
          disabled={!canEdit}
          onChange={(prompt) => updateDraft({ ...draft, prompt })}
        />
      )}
      <div className="storyrelay-editor-field">
        <div className="storyrelay-writing">
          {previous !== null && (
            <PreviousPassage
              text={
                previous.kind === 'text'
                  ? previous.text
                  : previous.kind === 'timeout'
                    ? '上一棒超时未提交，请自由发挥'
                    : '上一段留白'
              }
            />
          )}
          <TextArea
            height="fill"
            data-testid={TESTIDS.storyRelayEditor}
            aria-labelledby={titleId}
            aria-describedby={editorCopy.description ? `${descriptionId} ${countId}` : countId}
            value={draft.text}
            onChange={(event) =>
              updateDraft({ ...draft, text: truncateStoryRelayText(event.target.value) })
            }
            readOnly={!canEdit}
            placeholder={editorCopy.placeholder}
          />
        </div>
        <span id={countId} className="storyrelay-editor-count">
          {count} / {STORY_RELAY_TEXT_MAX_LENGTH}
        </span>
      </div>
    </RoomTaskFrame>
  );
}
