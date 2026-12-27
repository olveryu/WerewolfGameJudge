import type { Ref } from 'react';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import type { RoomBotMenu } from '@/features/room/model/RoomBotMenu';
import { TESTIDS } from '@/testids';

/** Opens the room's seat picker without issuing a game command. */
export function RoomBotEntry({
  ref,
  bots,
  onOpen,
}: {
  readonly ref: Ref<HTMLButtonElement>;
  readonly bots: RoomBotMenu;
  readonly onOpen: () => void;
}) {
  const { current, groups } = bots;
  return (
    <Pressable ref={ref} fullWidth onClick={onOpen} data-testid={TESTIDS.roomBotEntry}>
      <span className="room-bot-entry">
        <InkIcon name="bot" />
        <span>{current ? `正在接管 ${current.seat + 1} 号` : '机器人接管'}</span>
        <span>{current ? (groups.length ? '切换 / 退出' : '退出接管') : '选择座位'}</span>
        <InkIcon name="next" />
      </span>
    </Pressable>
  );
}

/** Keep release reachable even when no new seat can be selected. */
export function RoomBotChoices({
  bots,
  onClose,
}: {
  readonly bots: RoomBotMenu;
  readonly onClose: () => void;
}) {
  const { current, groups } = bots;
  return (
    <div className="room-bot-choices">
      {current && (
        <div className="room-bot-row">
          <span>正在接管 {current.seat + 1} 号</span>
          <Button
            variant="secondary"
            data-testid={TESTIDS.controlledSeatReleaseButton}
            onClick={() => {
              onClose();
              current.onRelease();
            }}
          >
            退出接管
          </Button>
        </div>
      )}
      {groups.map(({ title, seats }) => (
        <div key={title}>
          {title && <strong>{title}</strong>}
          {seats.map((seat) => {
            return (
              <div key={seat} className="room-bot-row">
                <span>{seat + 1} 号</span>
                <Button
                  variant="secondary"
                  aria-label={`${current ? '切换到' : '接管'} ${seat + 1} 号`}
                  data-testid={TESTIDS.roomBotSelect(seat)}
                  onClick={() => {
                    onClose();
                    bots.select(seat);
                  }}
                >
                  {current ? '切换' : '接管'}
                </Button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
