/** 本人骰盅弹窗：摇、掀、固定与下次骰数。点数只来自服务端已提交的骰盅。 */
import './ToolboxDiceCup.css';

import {
  TOOLBOX_DICE_MAX_COUNT,
  TOOLBOX_DICE_MIN_COUNT,
  type ToolboxDiceCup as ToolboxDiceCupState,
} from '@game-judge/game-engine/games/toolbox/public';
import { useEffect, useState } from 'react';

import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { GameSettingsHint, GameSettingsSection } from '@/components/GameSettings';
import { PanelDialog } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { Stepper } from '@/components/Stepper';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';
import { DICE_CUP_SHAKE_MS } from '@/theme/motion';
import { audioLog } from '@/utils/logger';

import { parseToolboxCountInput } from '../config/toolboxIdentityDraft';
import { playDiceRattle } from './toolboxDiceSound';

const DICE_PIPS: readonly (readonly number[])[] = [
  [4],
  [0, 8],
  [0, 4, 8],
  [0, 2, 6, 8],
  [0, 2, 4, 6, 8],
  [0, 2, 3, 5, 6, 8],
];

type CupPresentation = 'empty' | 'shaking' | 'closed' | 'open';

/** The action keys the cup's commands submit with (commandKeyPress tells its keys apart by them). */
const TOOLBOX_DICE_ACTION_KEYS = {
  roll: 'toolbox-dice-roll',
  reveal: 'toolbox-dice-reveal',
  decrement: 'toolbox-dice-count-decrement',
  increment: 'toolbox-dice-count-increment',
  countEntry: 'toolbox-dice-count-entry',
} as const;

/** One hold key per die, so the pressed die is busy and the others are held. */
function toolboxDiceHoldActionKey(dieId: number): string {
  return `toolbox-dice-hold-${dieId}`;
}

const CUP_STATUS: Readonly<Record<CupPresentation, string>> = {
  empty: '还没有摇骰',
  shaking: '正在摇骰…',
  closed: '骰盅已摇好，点击骰盅查看',
  open: '只有你能看到骰子',
};

export interface ToolboxDiceDialogProps {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete: () => void;
  readonly cup: ToolboxDiceCupState;
  /** 连接不可提交时为 true；只禁用操作，不改变展示。 */
  readonly isLocked: boolean;
  /** 房间单飞提交的在途状态（命令在途时各键经 commandKeyPress 变 busy 或被锁住）。 */
  readonly submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null };
  /** Submits with the `actionKey` the roll key hands it. */
  readonly onRoll: (actionKey: string) => Promise<boolean>;
  /** Submits with the `actionKey` the cup key hands it. */
  readonly onReveal: (actionKey: string) => Promise<boolean>;
  /** 以传入的 `actionKey`（加、减或输入框）提交。 */
  readonly onSetCount: (count: number, actionKey: string) => Promise<boolean>;
  /** Submits with the `actionKey` the die's hold key hands it. */
  readonly onToggleHold: (dieId: number, actionKey: string) => Promise<boolean>;
  readonly onClose: () => void;
}

/** 摇骰时的晃动与音效；动画只在摇骰命令提交成功后播放。 */
function useDiceRoll(onRoll: (actionKey: string) => Promise<boolean>) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [isRolling, setIsRolling] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  const [isSoundUnavailable, setIsSoundUnavailable] = useState(false);
  useEffect(() => {
    if (!isShaking) return;
    const timer = window.setTimeout(() => setIsShaking(false), DICE_CUP_SHAKE_MS);
    return () => window.clearTimeout(timer);
  }, [isShaking]);
  const roll = async (actionKey: string) => {
    setIsRolling(true);
    setIsSoundUnavailable(false);
    if (isSoundEnabled) {
      void playDiceRattle().then(
        (isPlayed) => setIsSoundUnavailable(!isPlayed),
        (error: unknown) => {
          audioLog.warn('Toolbox dice: rattle playback failed', error);
          setIsSoundUnavailable(true);
        },
      );
    }
    const isCommitted = await onRoll(actionKey).finally(() => setIsRolling(false));
    if (isCommitted && !prefersReducedMotion) setIsShaking(true);
    return isCommitted;
  };
  return {
    isShaking: isRolling || isShaking,
    /** The committed roll's shake animation (the roll's own flight is the roll key's busy state). */
    isAnimating: isShaking,
    isSoundEnabled,
    setIsSoundEnabled,
    isSoundUnavailable,
    roll,
  };
}

/** 本人的骰盅弹窗；盖上骰盅只是本机展示，掀开由房间保存。 */
export function ToolboxDiceDialog({
  open,
  onExitComplete,
  cup,
  isLocked,
  submission,
  onRoll,
  onReveal,
  onSetCount,
  onToggleHold,
  onClose,
}: ToolboxDiceDialogProps) {
  const dice = useDiceRoll(onRoll);
  const [isCovered, setIsCovered] = useState(false);
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const presentation: CupPresentation = dice.isShaking
    ? 'shaking'
    : cup.stage === 'unrolled'
      ? 'empty'
      : cup.stage === 'rolled' || isCovered
        ? 'closed'
        : 'open';
  const heldCount = cup.dice.filter((die) => die.held).length;
  const minimumCount = Math.max(TOOLBOX_DICE_MIN_COUNT, heldCount);
  const isUnavailable = isLocked || dice.isAnimating;
  const rollKey = commandKeyPress(submission, TOOLBOX_DICE_ACTION_KEYS.roll, async (actionKey) => {
    if (await dice.roll(actionKey)) setIsCovered(false);
  });
  // Covering an opened cup is local; only lifting a freshly rolled cup is a room command.
  const revealKey = commandKeyPress(submission, TOOLBOX_DICE_ACTION_KEYS.reveal, onReveal);
  const cupKey =
    cup.stage === 'rolled'
      ? revealKey
      : { loading: false, disabled: revealKey.disabled, onClick: () => setIsCovered(!isCovered) };
  const countKey = (key: string, count: number) =>
    commandKeyPress(submission, key, (actionKey) => onSetCount(count, actionKey));
  const decrementKey = countKey(TOOLBOX_DICE_ACTION_KEYS.decrement, cup.targetCount - 1);
  const incrementKey = countKey(TOOLBOX_DICE_ACTION_KEYS.increment, cup.targetCount + 1);
  const changeCountText = (text: string) => {
    // The field is read-only to the cup while any command runs; the draft resumes after it.
    if (isUnavailable || submission.isSubmitting) return;
    setCountDraft(text);
    const count = parseToolboxCountInput(text);
    if (
      !Number.isInteger(count) ||
      count < minimumCount ||
      count > TOOLBOX_DICE_MAX_COUNT ||
      count === cup.targetCount
    )
      return;
    // Typing, not a press: no key owns this command. The guard above keeps it off an in-flight
    // submission (which would throw a conflict); its failure is reported by the submission.
    void onSetCount(count, TOOLBOX_DICE_ACTION_KEYS.countEntry).finally(() => setCountDraft(null));
  };
  return (
    <PanelDialog
      open={open}
      title="我的骰盅"
      dismissOnEscape
      onClose={onClose}
      onExitComplete={onExitComplete}
      footer={
        <Button {...rollKey} disabled={isUnavailable || rollKey.disabled}>
          摇骰
        </Button>
      }
    >
      <div className="toolbox-dice">
        <div className="toolbox-dice-heading">
          <label className="toolbox-dice-sound">
            <Checkbox
              checked={dice.isSoundEnabled}
              onChange={(event) => dice.setIsSoundEnabled(event.currentTarget.checked)}
            />
            音效
          </label>
        </div>
        <div className="toolbox-dice-table" data-cup-state={presentation}>
          <div className="toolbox-dice-table-caption" aria-hidden="true">
            DICE CUP
          </div>
          <Pressable
            focusRing="inverse"
            {...cupKey}
            disabled={isUnavailable || presentation === 'empty' || cupKey.disabled}
            aria-label={presentation === 'open' ? '盖上骰盅' : '掀开骰盅'}
          >
            <span className="toolbox-dice-cup-button">
              <span className="toolbox-dice-cup-illustration" aria-hidden="true">
                <span className="toolbox-dice-cup-top" />
                <span className="toolbox-dice-cup-body" />
                <span className="toolbox-dice-cup-band" />
                <span className="toolbox-dice-cup-rim" />
              </span>
            </span>
          </Pressable>
          {presentation === 'open' && (
            <ol className="toolbox-dice-faces" aria-label="我的骰子">
              {cup.dice.map((die, index) => {
                const hold = commandKeyPress(
                  submission,
                  toolboxDiceHoldActionKey(die.id),
                  (actionKey) => onToggleHold(die.id, actionKey),
                );
                return (
                  <li key={die.id}>
                    <Pressable
                      focusRing="inverse"
                      aria-label={`第${index + 1}颗骰子 ${die.value}点`}
                      aria-pressed={die.held}
                      {...hold}
                      disabled={isUnavailable || hold.disabled}
                    >
                      {' '}
                      <span className="toolbox-dice-die">
                        <span className="toolbox-dice-pips" aria-hidden="true">
                          {Array.from({ length: 9 }, (_, pip) => (
                            <span
                              key={pip}
                              className="toolbox-dice-pip"
                              data-visible={DICE_PIPS[die.value - 1]?.includes(pip)}
                            />
                          ))}
                        </span>
                        {die.held && (
                          <span className="toolbox-dice-held" aria-hidden="true">
                            固定
                          </span>
                        )}
                      </span>
                    </Pressable>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <p className="toolbox-dice-status" role="status">
          {CUP_STATUS[presentation]}
        </p>
        {dice.isSoundUnavailable && <p role="status">音效不可用，仍可继续摇骰。</p>}
        {presentation === 'open' && (
          <p className="toolbox-dice-hint">点击骰子固定点数，再摇时保留</p>
        )}
        <GameSettingsSection>
          <Stepper
            label="骰子数量"
            entry={{
              kind: 'text',
              value: countDraft ?? String(cup.targetCount),
              onChangeText: changeCountText,
            }}
            decrementKey={{
              ...decrementKey,
              disabled: isUnavailable || cup.targetCount <= minimumCount || decrementKey.disabled,
            }}
            incrementKey={{
              ...incrementKey,
              disabled:
                isUnavailable || cup.targetCount >= TOOLBOX_DICE_MAX_COUNT || incrementKey.disabled,
            }}
            decrementLabel="减少骰子数量"
            incrementLabel="增加骰子数量"
            testId={TESTIDS.toolboxDiceCount}
            decrementTestId={TESTIDS.toolboxDiceCountDecrement}
            incrementTestId={TESTIDS.toolboxDiceCountIncrement}
          />
          <GameSettingsHint>
            下次摇骰生效{heldCount > 0 ? ` · 已固定 ${heldCount} 颗` : ''}
          </GameSettingsHint>
          {heldCount > 0 && cup.targetCount === heldCount && (
            <GameSettingsHint>取消固定后可继续减少数量</GameSettingsHint>
          )}
        </GameSettingsSection>
      </div>
    </PanelDialog>
  );
}
