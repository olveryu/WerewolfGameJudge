/**
 * AppDialog.Root keeps a dialog open when the confirmation that opened it is removed, and
 * changes nothing else: dismissible dialogs still close with Escape and outside interactions,
 * and the identity reveal still closes only on the player's own 「知道了」.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';

import { ALERT_TEST_IDS, AlertDialog } from '@/components/AlertDialog';
import { AlertHostSlot } from '@/components/AlertHostSlot';
import { DecisionDialog } from '@/components/DecisionDialog';
import { InfoSheet } from '@/components/InfoSheet';
import { PanelDialog } from '@/components/PanelDialog';
import { PickerSheet } from '@/components/PickerSheet';
import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { confirmAction } from '@/features/room/confirm';
import { observeLogLines } from '@/test-utils/logLines';
import { TESTIDS } from '@/testids';
import { alertStore } from '@/utils/alert';

const PORTRAIT = { gameType: 'werewolf', roleId: 'seer', url: '/portrait/seer.webp' } as const;
const ROLE = {
  name: '预言家',
  description: [{ label: '主动技能', content: '每晚可查验一名玩家的阵营' }],
} as const;
const ART = {
  lineart: { gameType: 'werewolf', assetId: 'seer', url: '/lineart/seer.webp' },
  background: { gameType: 'werewolf', assetId: 'god', url: '/bg/god.webp' },
} as const;
const CONTENT_ID = 'cascade-modal';

type Close = () => void;

interface Case {
  readonly name: string;
  readonly render: (onClose: Close) => ReactNode;
  readonly escape: boolean;
  readonly outside: boolean;
}

const CASES: readonly Case[] = [
  {
    name: 'IdentityRevealDialog',
    render: (onClose) => (
      <IdentityRevealDialog
        open
        entry={{
          kind: 'review',
          art: ART,
          seat: 0,
          acknowledgeKey: { onClick: onClose },
        }}
        role={ROLE}
        face={{
          kind: 'role',
          portrait: PORTRAIT,
          details: [
            {
              kind: 'text',
              label: '阵营',
              value: '好人阵营',
              valueTestId: null,
              emphasis: 'plain',
            },
          ],
          news: null,
        }}
        gameType="werewolf"
        onExitComplete={() => undefined}
        testIds={{ dialog: CONTENT_ID, name: 'cascade-name' }}
      />
    ),
    escape: false,
    outside: false,
  },
  {
    name: 'DecisionDialog',
    render: (onClose) => (
      <DecisionDialog
        logName="CascadeDetailDialog"
        open
        onClose={onClose}
        title="详情"
        testId={CONTENT_ID}
        actions={{ kind: 'auto', reason: 'Cascade fixture: dismissed by Escape or the backdrop.' }}
      >
        内容
      </DecisionDialog>
    ),
    escape: true,
    outside: true,
  },
  {
    name: 'PickerSheet',
    render: (onClose) => (
      <PickerSheet open title="详情" onClose={onClose} testId={CONTENT_ID}>
        内容
      </PickerSheet>
    ),
    escape: true,
    outside: true,
  },
  {
    name: 'InfoSheet',
    render: (onClose) => (
      <InfoSheet open title="详情" onClose={onClose} testId={CONTENT_ID}>
        内容
      </InfoSheet>
    ),
    escape: true,
    outside: true,
  },
  {
    name: 'PanelDialog',
    render: (onClose) => (
      <PanelDialog
        open
        title="详情"
        testId={CONTENT_ID}
        height="fit"
        unsavedChanges={null}
        onClose={onClose}
        footer={null}
      >
        内容
      </PanelDialog>
    ),
    escape: true,
    outside: true,
  },
  {
    // A required step (the decrypto team setup): no Escape, no backdrop.
    name: 'centered PanelDialog without a way out',
    render: () => (
      <PanelDialog
        open
        title="详情"
        testId={CONTENT_ID}
        presentation="centered"
        height="full"
        unsavedChanges={null}
        onClose={null}
        footer={null}
      >
        内容
      </PanelDialog>
    ),
    escape: false,
    outside: false,
  },
];

/**
 * How the confirmation opens the dialog: `queued`, the app's alert queue (`confirmAction`), whose
 * key answers and closes the alert in the same update, so the dialog never mounts under it; or
 * `nested`, an alert drawn from state whose key opens the dialog while the alert is still open and
 * closes it a microtask later, so removing the alert's layer cascades into the
 * dialog unless the shared root keeps it.
 */
type Opener = 'queued' | 'nested';

/** A page whose button asks「查看身份？」and opens `dialog` from the confirmation's「查看」. */
function OpenedFromConfirmation({
  dialog,
  onClose,
  opener,
}: {
  dialog: Case;
  onClose: Close;
  opener: Opener;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        onClick={() =>
          opener === 'queued'
            ? confirmAction({
                label: '查看身份',
                confirmText: '查看',
                onConfirm: () => setOpen(true),
              })
            : setAsking(true)
        }
      >
        ask
      </button>
      {open &&
        dialog.render(() => {
          onClose();
          setOpen(false);
        })}
      {opener === 'queued' ? (
        <AlertHostSlot />
      ) : (
        <AlertDialog
          open={asking}
          title="查看身份？"
          testIds={ALERT_TEST_IDS}
          actions={{
            kind: 'keys',
            keys: {
              size: 'md',
              kind: 'confirm',
              confirm: {
                label: '查看',
                // Opens the dialog now and closes the alert a microtask later, while the
                // dialog is already mounted under it.
                onPress: () => {
                  setOpen(true);
                  queueMicrotask(() => setAsking(false));
                },
              },
            },
          }}
        />
      )}
    </>
  );
}

/** zag handles an outside press on the next animation frame. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

async function openFromConfirmation(dialog: Case, opener: Opener = 'queued') {
  const onClose = vi.fn();
  // A modal dialog sets `pointer-events: none` on the page; a real outside press still lands.
  const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
  render(<OpenedFromConfirmation dialog={dialog} onClose={onClose} opener={opener} />);
  await user.click(screen.getByRole('button', { name: 'ask' }));
  await user.click(await screen.findByRole('button', { name: '查看' }));
  // The confirmation plays its exit, then its layer leaves the stack below the new dialog.
  await waitFor(() => expect(screen.queryByTestId(TESTIDS.alertModal)).not.toBeInTheDocument());
  expect(alertStore.getSnapshot()).toBeNull();
  // zag starts listening for outside presses a tick after the dialog mounts.
  await settle();
  // Still open, so a later close can only come from the Escape or outside press under test.
  expect(onClose).not.toHaveBeenCalled();
  return { onClose, user };
}

describe('AppDialog.Root', () => {
  it.each(CASES)(
    'keeps $name open after the confirmation that opened it closes',
    async (dialog) => {
      const logs = observeLogLines();
      const { onClose } = await openFromConfirmation(dialog, 'nested');

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId(CONTENT_ID)).toBeInTheDocument();
      // The blocked cascade is logged with the dialog kept and the layer whose removal caused it.
      const kept = JSON.stringify({ dialog: CONTENT_ID, removedLayer: TESTIDS.alertModal });
      expect(
        logs
          .lines('debug')
          .filter(
            (line) =>
              line.includes('[Dialog]') &&
              line.includes('Kept a dialog open') &&
              line.includes(kept),
          ),
      ).toHaveLength(1);
      logs.restore();
    },
  );

  it.each(CASES)(
    'opens $name from a queued confirmation without any cascade to keep',
    async (dialog) => {
      const logs = observeLogLines();
      const { onClose } = await openFromConfirmation(dialog, 'queued');

      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId(CONTENT_ID)).toBeInTheDocument();
      expect(
        logs
          .lines('debug')
          .filter((line) => line.includes('[Dialog]') && line.includes('Kept a dialog open')),
      ).toHaveLength(0);
      logs.restore();
    },
  );

  it.each(CASES)('closes $name with Escape only when it allows Escape', async (dialog) => {
    const { onClose, user } = await openFromConfirmation(dialog);

    // The key reaches zag: focus is trapped in the dialog and zag listens on its document.
    expect(screen.getByTestId(CONTENT_ID).contains(document.activeElement)).toBe(true);
    const keys: string[] = [];
    document.addEventListener('keydown', (event) => keys.push(event.key), { once: true });
    await user.keyboard('{Escape}');
    expect(keys).toEqual(['Escape']);

    if (dialog.escape) {
      // A controlled shell reports the close request; its presence then plays the exit.
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    } else {
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId(CONTENT_ID)).toBeInTheDocument();
    }
  });

  it.each(CASES)(
    'closes $name with an outside interaction only when it allows one',
    async (dialog) => {
      const { onClose, user } = await openFromConfirmation(dialog);

      // The press reaches zag's document listener, outside the dialog's content.
      const pressTargets: EventTarget[] = [];
      document.addEventListener(
        'pointerdown',
        (event) => {
          if (event.target !== null) pressTargets.push(event.target);
        },
        { once: true },
      );
      // zag ignores a press inside the content's box; jsdom boxes are all at the origin.
      await user.pointer({
        keys: '[MouseLeft]',
        target: document.body,
        coords: { clientX: 200, clientY: 200 },
      });

      expect(pressTargets).toEqual([document.body]);

      if (dialog.outside) {
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      } else {
        await settle();
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByTestId(CONTENT_ID)).toBeInTheDocument();
      }
    },
  );

  it('ends the identity reveal opened from the confirmation on its 「知道了」', async () => {
    const reveal = CASES[0];
    if (reveal === undefined) throw new Error('Missing reveal case');
    const { onClose, user } = await openFromConfirmation(reveal);

    await user.click(screen.getByTestId(TESTIDS.roleCardConfirmButton));

    expect(onClose).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByTestId(CONTENT_ID)).not.toBeInTheDocument());
  });
});
