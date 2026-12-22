/** Pictionary text task: write the opening prompt or guess the previous drawing. */

import {
  createPictionaryCommand,
  isValidPictionaryText,
  PICTIONARY_TEXT_MAX_LENGTH,
  type PictionaryState,
  type PictionaryTask,
} from '@game-judge/game-engine/games/pictionary/public';
import { randomPick } from '@game-judge/game-engine/platform/random';
import { useId, useState } from 'react';

import { formSubmission, useKeyGroupContext } from '@/components/keyGroup';
import { ReadyToggleButton } from '@/components/ReadyToggleButton';
import { TextField } from '@/components/TextField';
import { RelayPromptChoices } from '@/features/room/components/RelayPromptChoices';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { RoomWaitingCard } from '@/features/room/components/RoomWaitingCard';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconChatbubbleEllipsesOutline from '~icons/ion/chatbubble-ellipses-outline';
import IconCreateOutline from '~icons/ion/create-outline';

import { PICTIONARY_ACTION_KEYS } from '../pictionaryActionKeys';
import { PictionaryDrawingImage } from './PictionaryDrawingImage';
import { PictionaryTaskMedia, type PictionaryTaskViewProps } from './PictionaryTaskLayout';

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
  | { readonly kind: 'missed' };

/** Reads the guess step's context once; heading copy and body both branch on it. */
function getGuessContext(task: PictionaryTask): GuessContext {
  const previousEntry = task.previousEntry;
  if (previousEntry === null) {
    throw new Error('[FAIL-FAST] Pictionary text task requires a previous entry');
  }
  if (previousEntry.kind === 'missed') return { kind: 'missed' };
  if (previousEntry.kind !== 'drawing') {
    throw new Error('[FAIL-FAST] Pictionary text task requires a drawing context');
  }
  return { kind: 'drawing', entry: previousEntry };
}

/** Heading, placeholder and field name of each text step (opening, guess, missed previous step). */
function getTextTaskCopy(context: GuessContext | null, openingPromptExample: string) {
  if (context === null) {
    return {
      icon: <IconCreateOutline />,
      title: '写下一个题目',
      description: '一个词语或短句，下一棒会把它画出来。',
      placeholder: `例如：${openingPromptExample}`,
      fieldName: '接龙题目',
    };
  }
  if (context.kind === 'missed') {
    return {
      icon: <IconAlertCircleOutline />,
      title: '上一棒未完成，请自由发挥',
      description: '写一个词语或短句，下一棒会把它画出来。',
      placeholder: `例如：${openingPromptExample}`,
      fieldName: '接龙题目',
    };
  }
  return {
    icon: <IconChatbubbleEllipsesOutline />,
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
      <PictionaryTaskMedia>
        <PictionaryDrawingImage
          roomCode={state.roomCode}
          entryId={entry.id}
          label="上一棒画作"
          controlledSeat={controlledSeat}
        />
      </PictionaryTaskMedia>
    </div>
  );
}

/**
 * Opening prompt (step 0) or guess of the previous drawing, with a ready toggle; Enter submits.
 * The opening prompt's field sits in the body and joins the footer form with `form`, so Enter is
 * the form's own implicit submission (an IME's Enter never submits).
 */
export function PictionaryTextTask({
  inputs,
  state,
  task,
  effectiveSeat,
  submit,
  controlledSeat,
  isExpired,
}: PictionaryTaskViewProps) {
  // Editing freezes while any room command runs (the room's group, RoomShell).
  const commands = useKeyGroupContext('画画接龙写字');
  const formId = useId();
  const [text, setText] = useState(() => {
    const input = inputs.get(effectiveSeat);
    if (input !== undefined && typeof input !== 'string') {
      throw new Error('[FAIL-FAST] Expected Pictionary text input');
    }
    return input ?? '';
  });
  const [openingPromptExample] = useState(() => randomPick(PICTIONARY_OPENING_PROMPT_EXAMPLES));
  const isOpeningPrompt = state.stepIndex === 0;
  const isReady = state.readySeats.includes(effectiveSeat);
  if (isOpeningPrompt && task.previousEntry !== null) {
    throw new Error('[FAIL-FAST] Opening Pictionary prompt cannot have previous context');
  }
  const context = isOpeningPrompt ? null : getGuessContext(task);
  const copy = getTextTaskCopy(context, openingPromptExample);

  const updateText = (nextText: string): void => {
    setText(nextText);
    inputs.set(effectiveSeat, nextText);
  };

  const isChoosing = task.promptChoices.length > 0;
  const canComplete = isChoosing ? task.promptChoices.includes(text) : isValidPictionaryText(text);
  const readyKey = commandSubmitKey(
    PICTIONARY_ACTION_KEYS.taskReady,
    isReady ? '继续编辑' : '完成编辑',
    (actionKey) =>
      submit(
        isReady ? '继续编辑' : '完成编辑',
        createPictionaryCommand(
          state,
          { type: 'pictionary.task.ready.set', isReady: !isReady },
          effectiveSeat,
        ),
        { controlledSeat, durable: true, actionKey },
      ),
  );

  const field = isChoosing ? (
    <RelayPromptChoices
      choices={task.promptChoices}
      value={text}
      disabled={isReady || commands.holds('any') || isExpired}
      onChange={updateText}
    />
  ) : (
    <TextField
      value={text}
      onChange={(event) => updateText(event.target.value)}
      // readOnly, not a disabled fieldset: the field keeps focus and the phone keyboard while
      // the room's work runs (DESIGN.md 按键, registered).
      readOnly={isReady || commands.holds('any') || isExpired}
      maxLength={PICTIONARY_TEXT_MAX_LENGTH}
      placeholder={copy.placeholder}
      aria-label={copy.fieldName}
      enterKeyHint="done"
      autoComplete="off"
      form={isOpeningPrompt ? formId : undefined}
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
          description={isChoosing ? '下一棒会把你选的题词画出来。' : copy.description}
        />
      }
      inset="wide"
      testId={TESTIDS.pictionaryStageFrame}
      footer={
        <>
          {isReady && (
            <RoomWaitingCard
              variant="inline"
              title="已提交，等待其他玩家"
              testId={TESTIDS.pictionaryReadyStatus}
            />
          )}
          <form
            id={formId}
            className="pictionary-answer-row"
            // Enter submits through the submit key: while the command runs that key is busy and
            // swallows the click the implicit submission dispatches at it, so this never re-enters.
            onSubmit={formSubmission(commands, readyKey).onSubmit}
          >
            {!isOpeningPrompt && field}
            <ReadyToggleButton
              type="submit"
              isReady={isReady}
              submit={readyKey}
              disabled={(!isReady && !canComplete) || isExpired}
              data-testid={TESTIDS.pictionaryTextSubmitButton}
            >
              {isReady ? '继续编辑' : '完成编辑'}
            </ReadyToggleButton>
          </form>
        </>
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
