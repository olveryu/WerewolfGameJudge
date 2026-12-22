/** Edits current-page text; readiness sends no prose to the server. */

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

import { Disclosure } from '@/components/Disclosure';
import { useKeyGroupContext } from '@/components/keyGroup';
import { ReadyToggleButton } from '@/components/ReadyToggleButton';
import { TextArea } from '@/components/TextArea';
import { RelayPromptChoices } from '@/features/room/components/RelayPromptChoices';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { RoomWaitingCard } from '@/features/room/components/RoomWaitingCard';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { RelayEditorInputs } from '@/features/room/model/relayEditors';
import { STORY_RELAY_CONTENT_MAX_WIDTH } from '@/games/storyrelay/model/storyRelayLayout';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';
import IconArrowUndoOutline from '~icons/ion/arrow-undo-outline';
import IconCheckmarkOutline from '~icons/ion/checkmark-outline';
import IconCreateOutline from '~icons/ion/create-outline';
import IconFlagOutline from '~icons/ion/flag-outline';

import { STORY_RELAY_ACTION_KEYS } from '../storyRelayActionKeys';
import type { StoryRelayDraft } from '../storyRelayCollection';

function getEditorCopy(state: StoryRelayState, task: StoryRelayTask) {
  if (task.stepIndex === 0) {
    return {
      label: '故事开头',
      placeholder: '故事从这里开始',
      icon: <IconCreateOutline />,
      description:
        task.promptChoices.length > 0 ? '开头须完整包含所选题词，否则到时交空白。' : undefined,
    };
  }
  if (task.stepIndex === state.config.numberOfPlayers - 1) {
    return {
      label: '故事结局',
      placeholder: '写下故事的结局',
      icon: <IconFlagOutline />,
      description: '这是最后一棒，请为故事写一个结尾。',
    };
  }
  return { label: '故事续写', placeholder: '写下接下来的故事', icon: <IconCreateOutline /> };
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
  isExpired,
}: {
  readonly state: StoryRelayState;
  readonly task: StoryRelayTask;
  readonly inputs: RelayEditorInputs<StoryRelayDraft>;
  readonly controlledSeat: number | null;
  readonly submit: ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit'];
  readonly isExpired: boolean;
}) {
  if (state.phase !== 'answering') {
    throw new Error('[FAIL-FAST] Story Relay editor renders only while answering');
  }
  const chain = state.chains.find((candidate) => candidate.id === task.chainId);
  if (chain === undefined) throw new Error('[FAIL-FAST] Story Relay task chain missing');
  const entry = chain.entries[task.stepIndex];
  const [draft, setDraft] = useState<StoryRelayDraft>(
    () => inputs.get(task.authorSeat) ?? { text: entry?.kind === 'text' ? entry.text : '' },
  );
  const commands = useKeyGroupContext('轮流讲故事写作');
  const isReady = state.readySeats.includes(task.authorSeat);
  const canEdit = !isReady && !isExpired && !commands.holds('any');
  const count = getStoryRelayTextGraphemeCount(draft.text);
  const editorCopy = getEditorCopy(state, task);
  const countId = useId();
  const descriptionId = useId();
  const titleId = useId();
  const updateDraft = (value: StoryRelayDraft) => {
    inputs.set(task.authorSeat, value);
    setDraft(value);
  };
  const readyKey = commandSubmitKey(
    STORY_RELAY_ACTION_KEYS.taskReady,
    '更新准备状态',
    async (actionKey) => {
      if (!isReady && !matchesStoryRelayPrompt(draft, task.promptChoices)) {
        showNoticeToast(
          '无法准备',
          draft.prompt ? `请在开头完整写出「${draft.prompt}」` : '请先选择一个题词',
        );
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
        <>
          {isReady && (
            <RoomWaitingCard
              variant="inline"
              title="已准备，等其他人写完"
              testId={TESTIDS.storyRelayReadyStatus}
            />
          )}
          <ReadyToggleButton
            isReady={isReady}
            submit={readyKey}
            disabled={isExpired}
            data-testid={TESTIDS.storyRelayReady}
          >
            {isReady ? <IconArrowUndoOutline aria-hidden /> : <IconCheckmarkOutline aria-hidden />}
            {isReady ? '取消准备' : '准备好了'}
          </ReadyToggleButton>
        </>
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
      {previous !== null && (
        <PreviousPassage text={previous.kind === 'text' ? previous.text : '上一段留白'} />
      )}
      <div className="storyrelay-editor-field">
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
        <span id={countId} className="storyrelay-editor-count">
          {count} / {STORY_RELAY_TEXT_MAX_LENGTH}
        </span>
      </div>
    </RoomTaskFrame>
  );
}
