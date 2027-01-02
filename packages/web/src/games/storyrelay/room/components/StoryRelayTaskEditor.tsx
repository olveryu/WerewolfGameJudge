/** Drafts stay on device until the room freezes the task. */

import {
  getStoryRelayTextGraphemeCount,
  isValidStoryRelayText,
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
import { useLocalText } from '@/features/room/hooks/useLocalWork';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';

interface StoryRelayDraft {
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
  scope,
  state,
  task,
  controlledSeat,
  submit,
  remainingSeconds,
}: {
  readonly state: StoryRelayState;
  readonly scope: string;
  readonly task: StoryRelayTask;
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
  const local = useLocalText(
    scope,
    task.authorSeat,
    remainingSeconds !== 0 && !state.readySeats.includes(task.authorSeat),
  );
  const [draft, setDraft] = useState<StoryRelayDraft>(() =>
    local
      ? {
          text: local.initial.text,
          ...(local.initial.prompt ? { prompt: local.initial.prompt } : {}),
        }
      : { text: entry?.kind === 'text' ? entry.text : '' },
  );
  const count = getStoryRelayTextGraphemeCount(draft.text);
  const [lastValid, setLastValid] = useState(local?.initial.lastValid);
  const invalidOpening =
    task.promptChoices.length > 0 &&
    (!isValidStoryRelayText(draft.text) || !matchesStoryRelayPrompt(draft, task.promptChoices));
  const finalizing = state.readySeats.length === state.config.numberOfPlayers;
  const editing = finalizing || !state.readySeats.includes(task.authorSeat);
  const ready = (value: boolean, actionKey: string | null) =>
    submit(
      value ? '完成编辑' : '继续编辑',
      {
        type: 'storyrelay.task.ready',
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        ready: value,
      },
      { controlledSeat, actionKey },
    );
  const busy = commands.holds('any');
  const canEdit = editing && !busy && remainingSeconds !== 0;
  const editorCopy = getEditorCopy(state, task);
  const countId = useId();
  const descriptionId = useId();
  const titleId = useId();
  const updateDraft = (value: StoryRelayDraft) => {
    if (!canEdit) return;
    const pair =
      value.prompt &&
      isValidStoryRelayText(value.text) &&
      matchesStoryRelayPrompt(value, task.promptChoices)
        ? { prompt: value.prompt, text: value.text }
        : lastValid;
    local?.save({ kind: 'text', ...value, lastValid: pair });
    setLastValid(pair);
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
      await ready(true, actionKey);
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
          local
          finalizing={finalizing}
          editKey={commandSubmitKey('storyrelay-edit', '继续编辑', (key) => ready(false, key))}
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
      {invalidOpening && (
        <p>
          {lastValid
            ? `当前开头不合规，到时将交最后合规稿（题词「${lastValid.prompt}」）。`
            : '请完整写入所选题词。到时仍无合规稿，将等待房主确认跳过。'}
        </p>
      )}
      <div className="storyrelay-editor-field">
        <div className="storyrelay-writing">
          {previous !== null && (
            <PreviousPassage
              text={
                previous.kind === 'text'
                  ? previous.text
                  : previous.kind === 'timeout'
                    ? '上一棒未提交，请自由发挥'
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
