import { isRoomCode, ROOM_CODE_LENGTH } from '@game-judge/game-engine/platform/protocol/roomCode';
import { useState } from 'react';

import { DecisionDialog } from '@/components/DecisionDialog';
import { NumPad } from '@/components/NumPad';
import { TESTIDS } from '@/testids';

const DIGIT_SLOTS = Array.from({ length: ROOM_CODE_LENGTH }, (_, index) => index);

interface JoinRoomDialogProps {
  open: boolean;
  onClose: () => void;
  onJoin: (roomCode: string) => void;
}

/** Room-code entry: four digit boxes over a numeric keypad. */
export function JoinRoomDialog({ open, onClose, onJoin }: JoinRoomDialogProps) {
  const [roomCode, setRoomCode] = useState('');
  const [attempted, setAttempted] = useState(false);
  const remaining = ROOM_CODE_LENGTH - roomCode.length;
  const error = !attempted ? null : remaining > 0 ? `还差 ${remaining} 位` : '房间号首位不能是 0';

  const editCode = (value: string) => {
    setRoomCode(value);
    if (value.length === 0 || value.length === ROOM_CODE_LENGTH) setAttempted(false);
  };

  const close = () => {
    editCode('');
    onClose();
  };

  const join = () => {
    if (!isRoomCode(roomCode)) {
      setAttempted(true);
      return;
    }
    editCode('');
    onJoin(roomCode);
  };

  return (
    <DecisionDialog
      logName="JoinRoomDialog"
      open={open}
      onClose={close}
      title="加入房间"
      subtitle="输入4位房间号码"
      testId={TESTIDS.joinRoomDialog}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'md',
          dismiss: { label: '取消', onPress: close, 'data-testid': TESTIDS.joinRoomCancelButton },
          confirm: {
            label: '加入',
            // Drawn unavailable until four digits are in; still pressable so `join` can say why.
            'aria-disabled': remaining > 0,
            onPress: join,
            'data-testid': TESTIDS.joinRoomSubmitButton,
          },
        },
      }}
    >
      <output className="visually-hidden" aria-atomic="true">
        {`房间号：${roomCode ? roomCode.split('').join(' ') : '未输入'}${error ? `，${error}` : ''}`}
      </output>
      <div className="join-code" aria-hidden>
        {DIGIT_SLOTS.map((slot) => (
          <span
            key={slot}
            className="join-code-digit"
            data-active={slot === roomCode.length || undefined}
          >
            {roomCode[slot] ?? ''}
          </span>
        ))}
      </div>
      {error && (
        <p className="join-error" data-testid={TESTIDS.joinRoomError} aria-hidden>
          {error}
        </p>
      )}
      <NumPad value={roomCode} onValueChange={editCode} maxLength={ROOM_CODE_LENGTH} />
    </DecisionDialog>
  );
}
