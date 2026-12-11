/**
 * The step-wizard frame every in-play Decrypto screen uses: the step bar and the task card on
 * top, the screen's work in the body, 「下一步」 under it, and the one primary key pinned below.
 */

import type { ReactNode } from 'react';

import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { TESTIDS } from '@/testids';

import type { DecryptoTask, DecryptoTaskStep } from '../model/decryptoTask';

/** The stage column cap: three clue rows and four number keys stay readable without stretching. */
const DECRYPTO_STAGE_MAX_WIDTH = 640;

const STEP_STATUS_TEXT = { done: '已完成', current: '当前', upcoming: '未开始' } as const;

function DecryptoStepBar({ steps }: { readonly steps: readonly DecryptoTaskStep[] }) {
  return (
    <ol
      role="list"
      className="decrypto-steps"
      aria-label="本轮步骤"
      data-testid={TESTIDS.decryptoSteps}
    >
      {steps.map((step, index) => (
        <li
          key={step.key}
          className="decrypto-step"
          data-status={step.status}
          aria-current={step.status === 'current' ? 'step' : undefined}
        >
          <span className="decrypto-step-mark" aria-hidden="true">
            {step.status === 'done' ? '✓' : index + 1}
          </span>
          <span className="decrypto-step-label">{step.label}</span>
          <span className="visually-hidden">{STEP_STATUS_TEXT[step.status]}</span>
        </li>
      ))}
    </ol>
  );
}

function DecryptoTaskCard({ task }: { readonly task: DecryptoTask }) {
  return (
    <section className="decrypto-task" data-tint={task.tint ?? undefined} aria-live="polite">
      <p className="decrypto-task-eyebrow" data-testid={TESTIDS.decryptoHeading}>
        {task.eyebrow}
      </p>
      <h2 className="decrypto-task-sentence" data-testid={TESTIDS.decryptoTaskSentence}>
        {task.sentence}
      </h2>
      {task.hint !== null && <p className="decrypto-task-hint">{task.hint}</p>}
      {task.tip !== null && <p className="decrypto-task-tip">{task.tip}</p>}
    </section>
  );
}

/**
 * @param footer The screen's one primary key (with its note), or null on a waiting screen.
 * @param hasTextInput A screen with text fields keeps its body unscrolled (RoomTaskFrame's
 *   precondition); its reference area scrolls inside itself instead.
 */
export function DecryptoTaskFrame({
  task,
  children,
  footer,
  hasTextInput = false,
  notice = null,
}: {
  readonly task: DecryptoTask;
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly hasTextInput?: boolean;
  /** A one-line notice under the task card, such as the retry line after a failed refresh. */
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
        header={
          <div className="decrypto-stage-header">
            {task.steps !== null && <DecryptoStepBar steps={task.steps} />}
            <DecryptoTaskCard task={task} />
            {notice}
          </div>
        }
        footer={footer}
      >
        <div className="decrypto-stage-body" data-scroll={hasTextInput ? undefined : true}>
          {children}
          {task.next !== null && <p className="decrypto-next">{task.next}</p>}
        </div>
      </RoomTaskFrame>
    </div>
  );
}

/** The footer note above the primary key, and the key itself. */
export function DecryptoFooter({
  note,
  children,
}: {
  readonly note: string | null;
  readonly children: ReactNode;
}) {
  return (
    <div className="decrypto-footer">
      {note !== null && <p className="decrypto-footer-note">{note}</p>}
      {children}
    </div>
  );
}
