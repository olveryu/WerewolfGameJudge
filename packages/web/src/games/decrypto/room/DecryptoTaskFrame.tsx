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
import { ActionArt, type ActionDrawing } from '@/components/ActionArt';
import { IconButton } from '@/components/IconButton';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoomTaskFrame, useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { TESTIDS } from '@/testids';

import type { DecryptoTask, DecryptoTaskStep } from '../model/decryptoTask';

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
      aria-label="本轮步骤"
      data-testid={TESTIDS.decryptoSteps}
    >
      {steps.map((step, index) => {
        const art = stepArt.get(step.key);
        return (
          <li
            key={step.key}
            className="decrypto-step"
            data-status={step.status}
            data-testid={TESTIDS.decryptoStep(step.key)}
            aria-current={step.status === 'current' ? 'step' : undefined}
          >
            {art && <InkWash src={art} className="decrypto-step-art" />}
            <span className="decrypto-step-mark" aria-hidden="true">
              {step.status === 'done' ? <InkIcon name="check" /> : index + 1}
            </span>
            <span className="decrypto-step-label">{step.label}</span>
            <span className="visually-hidden">{STEP_STATUS_TEXT[step.status]}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The head's 「?」: the step's rules aside in a glance sheet. */
function DecryptoHelp({ help }: { readonly help: readonly string[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const sheet = useOverlayContent(isOpen ? help : null);
  return (
    <>
      <IconButton
        label="玩法提示"
        variant="plain"
        icon={<InkIcon name="question" />}
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
      />
      {sheet.content !== null && (
        <InfoSheet
          open={sheet.open}
          onExitComplete={sheet.onExitComplete}
          title="玩法提示"
          header={{ description: null, closeLabel: '关闭玩法提示' }}
          onClose={() => setIsOpen(false)}
        >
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

const TASK_DRAWINGS: Record<DecryptoTask['work']['kind'], ActionDrawing> = {
  clues: 'quill',
  decode: 'lock',
  intercept: 'lens',
  waiting: 'sand',
  reveal: 'eye',
  result: 'book',
  tiebreakSubmit: 'quill',
  tiebreakJudge: 'ballot',
  tiebreakPublic: 'eye',
  ended: 'seal',
};

/** The viewer's role, the task with its secondary line, and 「?」. */
function DecryptoTaskHead({ task }: { readonly task: DecryptoTask }) {
  return (
    <section className="decrypto-task-head" aria-live="polite">
      <ActionArt name={TASK_DRAWINGS[task.work.kind]} className="decrypto-task-art" />
      {task.role !== null && (
        <span className="decrypto-role" data-team={task.role.team ?? undefined}>
          {task.role.label}
        </span>
      )}
      <div className="decrypto-task-text">
        <PlacedHeading
          className="decrypto-task-sentence"
          data-testid={TESTIDS.decryptoTaskSentence}
        >
          {task.sentence}
        </PlacedHeading>
        {task.sub !== null && <p className="decrypto-task-sub">{task.sub}</p>}
      </div>
      {task.help !== null && <DecryptoHelp help={task.help} />}
    </section>
  );
}

function DecryptoStageHeader({
  task,
  notice,
}: {
  readonly task: DecryptoTask;
  readonly notice: ReactNode;
}) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  return (
    <div className="decrypto-stage-header" data-keyboard={isKeyboardOpen || undefined}>
      {task.steps !== null && <DecryptoStepBar steps={task.steps} />}
      <DecryptoTaskHead task={task} />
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
}: {
  readonly task: DecryptoTask;
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly scroll: 'body' | 'board';
  /** A one-line notice under the task head, such as the retry line after a failed refresh. */
  readonly notice?: ReactNode;
}) {
  return (
    <div
      className="decrypto-stage"
      data-testid={TESTIDS.decryptoStage}
      role="group"
      aria-label="解码战舞台"
    >
      <RoomTaskFrame
        gameType="decrypto"
        maxWidth={DECRYPTO_STAGE_MAX_WIDTH}
        inset="wide"
        header={<DecryptoStageHeader task={task} notice={notice} />}
        footer={footer}
      >
        <DecryptoStageBody scroll={scroll}>{children}</DecryptoStageBody>
      </RoomTaskFrame>
    </div>
  );
}

/** The footer note above the primary key (hidden while the keyboard is up), and the key itself. */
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
      {note !== null && <p className="decrypto-footer-note">{note}</p>}
      {children}
    </div>
  );
}
