/** The acting seat's own tools: put every marked card back, or stop guessing for this game. */

import { useState } from 'react';

import { Button } from '@/components/Button';
import { InfoSheet } from '@/components/InfoSheet';
import { useScopedConfirm } from '@/features/room/hooks/useScopedConfirm';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';

import type { ForeheadActivePanel } from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';
import type { ForeheadRoomScreenState } from './hooks/useForeheadRoomState';

const SURRENDER_KEY = 'forehead-surrender';

export function ForeheadTools({
  screen,
  gameSequence,
  panel,
  marks,
}: {
  readonly screen: ForeheadRoomScreenState;
  readonly gameSequence: number;
  readonly panel: ForeheadActivePanel;
  readonly marks: ForeheadMarks;
}) {
  const [isOpen, setIsOpen] = useState(false);
  // The question belongs to this seat of this game: once the seat is done, the stage drops this
  // component and the open question goes with it.
  const subject = `${gameSequence}:${panel.seat}`;
  const askScoped = useScopedConfirm(() => subject);
  const isLive = screen.shellModel.connection.status.kind === 'live';
  const markedCount = marks.excludedIds.size;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
        data-testid={TESTIDS.foreheadToolsButton}
      >
        工具
      </Button>
      <InfoSheet
        open={isOpen}
        title="我的工具"
        header={{ description: null, closeLabel: '关闭我的工具' }}
        onClose={() => setIsOpen(false)}
        held={screen.commands.holds([SURRENDER_KEY])}
        testId={TESTIDS.foreheadToolsSheet}
      >
        <div className="forehead-tools">
          <p className="forehead-tools-note">
            {markedCount === 0
              ? '还没有手动排除的牌。排除只在这台设备上显示，不加 💩。'
              : `已手动排除 ${markedCount} 张。猜错的牌不会恢复。`}
          </p>
          <Button
            variant="secondary"
            fullWidth
            disabled={markedCount === 0}
            onClick={() => {
              marks.restoreAll();
              setIsOpen(false);
            }}
            data-testid={TESTIDS.foreheadRestoreAll}
          >
            恢复全部
          </Button>
          <Button
            variant="danger-outline"
            fullWidth
            disabled={!isLive}
            submit={commandSubmitKey(
              SURRENDER_KEY,
              '认输',
              (actionKey) =>
                screen.submit(
                  '认输',
                  {
                    type: 'forehead.player.surrender',
                    gameSequence,
                    expectedPhase: 'playing',
                    seat: panel.seat,
                  },
                  { controlledSeat: screen.controlledSeat, actionKey },
                ),
              {
                ask: (run) =>
                  askScoped(SURRENDER_KEY, subject, {
                    label:
                      screen.controlledSeat === null ? '认输？' : `让 ${panel.seat + 1} 号认输？`,
                    body: '本局将不再猜牌，也不参加排名。',
                    tone: 'danger',
                    confirmText: '认输',
                    onConfirm: run,
                  }),
              },
            )}
            data-testid={TESTIDS.foreheadSurrender}
          >
            认输
          </Button>
        </div>
      </InfoSheet>
    </>
  );
}
