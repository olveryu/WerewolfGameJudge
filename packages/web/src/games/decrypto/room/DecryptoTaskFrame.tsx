/**
 * The step-wizard frame every in-play Decrypto screen uses: the step bar and the task head on
 * top, the screen's work in the body, and the one primary key pinned below.
 *
 * The frame only assembles the shared RoomTaskFrame's slots. The header, body and footer pieces
 * each read the keyboard state themselves (`useRoomTaskKeyboard` answers only inside a slot), so
 * the compact keyboard layout is decided in the slot it changes.
 */

import { type ReactNode, useState } from 'react';

import eye from '@/assets/journal/eye.webp';
import lock from '@/assets/journal/lock.webp';
import quill from '@/assets/journal/quill.webp';
import shield from '@/assets/journal/shield.webp';
import speech from '@/assets/journal/speech.webp';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { RoomTaskFrame, useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { TESTIDS } from '@/testids';

import {
  DECRYPTO_TEAM_NAMES,
  type DecryptoTask,
  type DecryptoTaskStep,
} from '../model/decryptoTask';

/** The stage column cap: three clue rows and four number keys stay readable without stretching. */
export const DECRYPTO_STAGE_MAX_WIDTH = 640;

const STEP_STATUS_TEXT = { done: '已完成', current: '当前', upcoming: '未开始' } as const;

const stepArt = new Map([
  ['clues', quill],
  ['decode', lock],
  ['intercept', shield],
  ['reveal', eye],
]);

function DecryptoStepBar({ steps }: { readonly steps: readonly DecryptoTaskStep[] }) {
  return (
    <ol
      role="list"
      className="decrypto-steps"
      data-judging={steps[0]?.key === 'judge-blue' || undefined}
      aria-label="本轮步骤"
      data-testid={TESTIDS.decryptoSteps}
    >
      {steps.map((step) => {
        const art = stepArt.get(step.key);
        return (
          <li
            key={step.key}
            className="decrypto-step"
            data-status={step.status}
            data-team={
              step.key === 'judge-blue'
                ? 'blue'
                : step.key === 'judge-purple'
                  ? 'purple'
                  : undefined
            }
            data-testid={TESTIDS.decryptoStep(step.key)}
            aria-current={step.status === 'current' ? 'step' : undefined}
          >
            {art && <InkWash src={art} className="decrypto-step-art" />}
            <span className={step.status === 'current' ? 'decrypto-ring' : 'decrypto-step-label'}>
              {step.label}
            </span>
            <span className="visually-hidden">{STEP_STATUS_TEXT[step.status]}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The head's 「?」: the step's rules aside in a glance sheet. */
function DecryptoHelp({
  help,
  example = false,
}: {
  readonly help: readonly string[];
  readonly example?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const sheet = useOverlayContent(isOpen ? help : null);
  return (
    <>
      {example ? (
        <Button
          variant="text"
          aria-label="玩法提示"
          aria-haspopup="dialog"
          onClick={() => setIsOpen(true)}
        >
          <span className="decrypto-help-label">玩法提示</span> <InkIcon name="question" />
        </Button>
      ) : (
        <IconButton
          label="玩法提示"
          variant="plain"
          icon={<InkIcon name="question" />}
          aria-haspopup="dialog"
          onClick={() => setIsOpen(true)}
        />
      )}
      {sheet.content !== null && (
        <InfoSheet
          open={sheet.open}
          onExitComplete={sheet.onExitComplete}
          title="玩法提示"
          header={{ description: null, closeLabel: '关闭玩法提示' }}
          onClose={() => setIsOpen(false)}
        >
          {example && (
            <div className="decrypto-example" data-team="blue">
              <strong>
                <InkWash src={quill} className="decrypto-pen" />
                示例 · 看号码写提示
              </strong>
              <div>
                <span className="decrypto-ticket">2</span>
                <strong>雨伞</strong>
                <InkIcon name="next" className="decrypto-arrow" />
                <span className="decrypto-example-field">挡雨</span>
              </div>
            </div>
          )}
          <ol className="ink-steps">
            {sheet.content.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        </InfoSheet>
      )}
    </>
  );
}

const TASK_DRAWINGS: Record<DecryptoTask['work']['kind'], string> = {
  clues: quill,
  decode: lock,
  intercept: shield,
  waiting: speech,
  reveal: eye,
  result: eye,
  tiebreakSubmit: quill,
  tiebreakJudge: quill,
  tiebreakPublic: quill,
  ended: lock,
};

interface TaskHeaderProps {
  readonly task: DecryptoTask;
  readonly code?: readonly number[];
  readonly waitingArt?: string;
}

function DecryptoTaskHead({ task, code, waitingArt }: TaskHeaderProps) {
  const { work, role } = task;
  const writing = work.kind === 'clues';
  const judging = work.kind === 'tiebreakJudge' || work.kind === 'tiebreakPublic';
  const team = judging ? work.team : role?.team;
  const [instruction, comparison] = judging ? task.sentence.split('：') : [];
  const label = writing
    ? `出题人 · ${DECRYPTO_TEAM_NAMES[work.team]}`
    : judging
      ? instruction
      : work.kind === 'tiebreakSubmit'
        ? '比分持平 · 加赛'
        : role?.label;
  const detail = writing
    ? '每个词写一条线索'
    : work.kind === 'tiebreakSubmit'
      ? task.sub?.replace('比分持平 · ', '')
      : task.sub;
  return (
    <>
      <section className="decrypto-task-head" data-team={team ?? undefined} aria-live="polite">
        <InkWash src={gameGuideCover('decrypto')} className="decrypto-watermark" />
        {writing && code ? (
          <span className="decrypto-private-code" aria-hidden>
            {code.map((digit) => (
              <span className="decrypto-ticket" key={digit}>
                {digit}
              </span>
            ))}
          </span>
        ) : (
          <InkWash src={waitingArt ?? TASK_DRAWINGS[work.kind]} className="decrypto-task-art" />
        )}
        <div className="decrypto-task-text">
          {label && <span className="decrypto-role">{label}</span>}
          <PlacedHeading
            className="decrypto-task-sentence"
            data-testid={TESTIDS.decryptoTaskSentence}
          >
            {comparison ?? task.sentence}
          </PlacedHeading>
          {detail && <p className="decrypto-task-sub">{detail}</p>}
        </div>
        {!writing && task.help !== null && <DecryptoHelp help={task.help} />}
      </section>
      {writing && (
        <div className="decrypto-private">
          <span className="decrypto-ring">密码仅你可见</span>
          {task.help !== null && <DecryptoHelp help={task.help} example />}
        </div>
      )}
    </>
  );
}

function DecryptoStageHeader({
  task,
  notice,
  code,
  waitingArt,
}: TaskHeaderProps & {
  readonly notice: ReactNode;
}) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="decrypto-stage-header" data-keyboard={isKeyboardOpen || undefined}>
      {task.steps !== null && <DecryptoStepBar steps={task.steps} />}
      <DecryptoTaskHead task={task} code={code} waitingArt={waitingArt} />
      {notice}
    </div>
  );
}

function DecryptoStageBody({
  scroll,
  children,
}: {
  readonly scroll: 'body' | 'board';
  readonly children: ReactNode;
}) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div
      className="decrypto-stage-body"
      data-scroll={scroll === 'body' || undefined}
      data-keyboard={isKeyboardOpen || undefined}
    >
      {children}
    </div>
  );
}

/**
 * @param footer The screen's one primary key (with its note), or null on a waiting screen.
 * @param scroll `board`: a screen with a note board keeps its body unscrolled and the board
 *   scrolls inside itself (text fields stay out of any scroller, RoomTaskFrame's precondition);
 *   `body`: the whole body scrolls.
 */
export function DecryptoTaskFrame({
  task,
  children,
  footer,
  scroll,
  notice = null,
  code,
  waitingArt,
}: TaskHeaderProps & {
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly scroll: 'body' | 'board';
  /** A one-line notice under the task head, such as the retry line after a failed refresh. */
  readonly notice?: ReactNode;
}) {
  return (
    <div
      className="decrypto-stage"
      data-scroll={scroll}
      data-testid={TESTIDS.decryptoStage}
      role="group"
      aria-label="解码战舞台"
    >
      <RoomTaskFrame
        gameType="decrypto"
        maxWidth={DECRYPTO_STAGE_MAX_WIDTH}
        inset="wide"
        header={
          <DecryptoStageHeader task={task} notice={notice} code={code} waitingArt={waitingArt} />
        }
        footer={footer}
      >
        <DecryptoStageBody scroll={scroll}>{children}</DecryptoStageBody>
      </RoomTaskFrame>
    </div>
  );
}

/** Keep the key above its note, including when the keyboard hides the note. */
export function DecryptoFooter({
  note,
  children,
}: {
  readonly note: string | null;
  readonly children: ReactNode;
}) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="decrypto-footer" data-keyboard={isKeyboardOpen || undefined}>
      {children}
      {note !== null && <p className="decrypto-footer-note">{note}</p>}
    </div>
  );
}
