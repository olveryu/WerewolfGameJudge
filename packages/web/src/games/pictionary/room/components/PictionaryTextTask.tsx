/** Pictionary text task: write the opening prompt or guess the previous drawing. */

import {
  isValidPictionaryText,
  PICTIONARY_TEXT_MAX_LENGTH,
  type PictionaryState,
  type PictionaryTask,
} from '@game-judge/game-engine/games/pictionary/public';
import { randomPick } from '@game-judge/game-engine/platform/random';
import { useState } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { InkIcon } from '@/components/InkIcon';
import { useKeyGroupContext } from '@/components/keyGroup';
import { TextField } from '@/components/TextField';
import { DrawingFit } from '@/features/drawing/components/DrawingFit';
import { RelayPromptChoices } from '@/features/room/components/RelayPromptChoices';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { useLocalText } from '@/features/room/hooks/useLocalWork';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { PictionaryDrawingImage } from './PictionaryDrawingImage';
import type { PictionaryTaskViewProps } from './PictionaryTaskLayout';

const PICTIONARY_OPENING_PROMPT_EXAMPLES = [
  '月球上的猫',
  '骑单车的熊猫',
  '撑雨伞的蘑菇',
  '吃西瓜的雪人',
  '坐地铁的外星人',
  '在云朵上钓鱼',
  '给太阳戴墨镜',
  '背着书包的恐龙',
  '穿拖鞋的企鹅',
  '火山里煮火锅',
  '骑扫帚送外卖',
  '海底开生日派对',
  '会飞的冰箱',
  '长出翅膀的西瓜',
  '在彩虹上滑滑梯',
  '用面条织围巾',
  '抱着月亮睡觉',
  '蜗牛开赛车',
  '章鱼打鼓',
  '长颈鹿打篮球',
  '机器人放风筝',
  '兔子在月亮上露营',
  '鸭子当船长',
  '猫咪给鱼拍照',
  '刺猬卖气球',
  '雪人泡温泉',
  '小狗开挖掘机',
  '螃蟹剪头发',
  '吐泡泡的茶壶',
  '热气球上吃早餐',
] as const;

type PictionaryEntry = NonNullable<PictionaryTask['previousEntry']>;
type PictionaryDrawingEntry = Extract<PictionaryEntry, { kind: 'drawing' }>;

/** What the guess step builds on: the previous drawing, or a missed step to replace freely. */
type GuessContext =
  | { readonly kind: 'drawing'; readonly entry: PictionaryDrawingEntry }
  | Extract<PictionaryEntry, { kind: 'missed' }>;

/** Reads the guess step's context once; heading copy and body both branch on it. */
function getGuessContext(task: PictionaryTask): GuessContext {
  const previousEntry = task.previousEntry;
  if (previousEntry === null) {
    throw new Error('[FAIL-FAST] Pictionary text task requires a previous entry');
  }
  if (previousEntry.kind === 'missed') return previousEntry;
  if (previousEntry.kind !== 'drawing') {
    throw new Error('[FAIL-FAST] Pictionary text task requires a drawing context');
  }
  return { kind: 'drawing', entry: previousEntry };
}

/** Heading, placeholder and field name of each text step (opening, guess, missed previous step). */
function getTextTaskCopy(context: GuessContext | null, openingPromptExample: string) {
  if (context === null) {
    return {
      icon: <ActionArt name="quill" />,
      title: '写下一个题目',
      description: '一个词语或短句，下一棒会把它画出来。',
      placeholder: `例如：${openingPromptExample}`,
      fieldName: '接龙题目',
    };
  }
  if (context.kind === 'missed') {
    return {
      icon: <InkIcon name="alert" />,
      title: context.timedOut ? '上一棒未提交，请自由发挥' : '上一棒未完成，请自由发挥',
      description: '写一个词语或短句，下一棒会把它画出来。',
      placeholder: `例如：${openingPromptExample}`,
      fieldName: '接龙题目',
    };
  }
  return {
    icon: <ActionArt name="speech" />,
    title: '猜猜画的是什么',
    description: undefined,
    placeholder: '写下你的猜测',
    fieldName: '看图猜词答案',
  };
}

/** The previous drawing fills the body, at a floor that keeps it readable over the keyboard. */
function PreviousDrawing({
  state,
  entry,
  controlledSeat,
}: {
  readonly state: PictionaryState;
  readonly entry: PictionaryDrawingEntry;
  readonly controlledSeat: number | null;
}) {
  return (
    <div className="pictionary-context-block">
      <DrawingFit reference>
        <PictionaryDrawingImage
          roomCode={state.roomCode}
          entryId={entry.id}
          label="上一棒画作"
          controlledSeat={controlledSeat}
        />
      </DrawingFit>
    </div>
  );
}

export function PictionaryTextTask({
  scope,
  inputs,
  state,
  task,
  effectiveSeat,
  submit,
  controlledSeat,
  remainingSeconds,
}: PictionaryTaskViewProps) {
  // Editing freezes while any room command runs (the room's group, RoomShell).
  const commands = useKeyGroupContext('画画接龙写字');
  const local = useLocalText(
    scope,
    effectiveSeat,
    remainingSeconds !== 0 && !state.readySeats.includes(effectiveSeat),
  );
  const [text, setText] = useState(() => {
    const input = inputs.get(effectiveSeat);
    if (input !== undefined && typeof input !== 'string') {
      throw new Error('[FAIL-FAST] Expected Pictionary text input');
    }
    const entry = task.chain.entries[state.stepIndex];
    return local?.initial.text ?? input ?? (entry?.kind === 'text' ? entry.text : '');
  });
  const [openingPromptExample] = useState(() => randomPick(PICTIONARY_OPENING_PROMPT_EXAMPLES));
  const isOpeningPrompt = state.stepIndex === 0;
  const finalizing = state.readySeats.length === state.config.numberOfPlayers;
  const editing = finalizing || !state.readySeats.includes(effectiveSeat);
  const { roundId } = state;
  if (!roundId) throw new Error('Missing text round');
  const ready = (value: boolean, actionKey: string | null) =>
    submit(
      value ? '完成编辑' : '继续编辑',
      { type: 'pictionary.task.ready', roundId, stepIndex: state.stepIndex, ready: value },
      { controlledSeat, actionKey },
    );
  const busy = commands.holds('any');
  if (isOpeningPrompt && task.previousEntry !== null) {
    throw new Error('[FAIL-FAST] Opening Pictionary prompt cannot have previous context');
  }
  const context = isOpeningPrompt ? null : getGuessContext(task);
  const copy = getTextTaskCopy(context, openingPromptExample);

  const updateText = (nextText: string): void => {
    if (!canEdit) return;
    local?.save({ kind: 'text', text: nextText });
    setText(nextText);
    inputs.set(effectiveSeat, nextText);
  };

  const isChoosing = task.promptChoices.length > 0;
  const canEdit = editing && !busy && remainingSeconds !== 0;
  const canComplete = isChoosing ? task.promptChoices.includes(text) : isValidPictionaryText(text);
  const submitKey = commandSubmitKey(
    PICTIONARY_ACTION_KEYS.taskReady,
    '完成编辑',
    async (actionKey) => {
      if (!canEdit || !canComplete) return;
      await ready(true, actionKey);
    },
  );

  const field = isChoosing ? (
    <RelayPromptChoices
      choices={task.promptChoices}
      value={text}
      disabled={!canEdit}
      onChange={updateText}
    />
  ) : (
    <TextField
      value={text}
      onChange={(event) => updateText(event.target.value)}
      // readOnly, not a disabled fieldset: the field keeps focus and the phone keyboard while
      // the room's work runs (DESIGN.md 按键, registered).
      readOnly={!canEdit}
      maxLength={PICTIONARY_TEXT_MAX_LENGTH}
      placeholder={copy.placeholder}
      aria-label={copy.fieldName}
      autoComplete="off"
      data-testid={TESTIDS.pictionaryTextInput}
    />
  );

  return (
    <RoomTaskFrame
      gameType="pictionary"
      header={
        <RoomTaskHeading
          icon={copy.icon}
          title={isChoosing ? '给下一棒出题' : copy.title}
          description={
            isChoosing
              ? canComplete
                ? '下一棒会把你选的题词画出来。'
                : '请选一个题词。到时未选，将等待房主确认跳过。'
              : copy.description
          }
        />
      }
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      footer={
        <SubmissionControls
          inlineField={isOpeningPrompt ? null : field}
          remainingSeconds={remainingSeconds}
          editing={editing}
          busy={busy}
          disabled={!canComplete}
          submitKey={submitKey}
          local
          finalizing={finalizing}
          editKey={commandSubmitKey('pictionary-edit', '继续编辑', (key) => ready(false, key))}
          submitTestId={TESTIDS.pictionaryTextSubmitButton}
          editTestId={TESTIDS.pictionaryTextSubmitButton}
        />
      }
    >
      {context === null
        ? field
        : context.kind === 'drawing' && (
            <PreviousDrawing state={state} entry={context.entry} controlledSeat={controlledSeat} />
          )}
    </RoomTaskFrame>
  );
}
