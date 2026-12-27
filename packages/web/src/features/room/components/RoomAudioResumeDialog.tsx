/**
 * The host's audio gate after a rejoin. A reconnect leaves the host's page without a user
 * gesture for audio, so narration cannot resume on its own; pressing continue is that gesture.
 * Every way out continues the game (button, Escape), and the gate is not an alert-queue alert
 * because `useRoomAudioResume` blocks that queue while the gate is due.
 */
import { useLayoutEffect } from 'react';

import type { ActionDrawing } from '@/components/ActionArt';
import { ALERT_TEST_IDS, AlertDialog } from '@/components/AlertDialog';
import type { RoomAudioResume } from '@/features/room/controllers/useRoomAudioResume';

export const ROOM_AUDIO_RESUME_TITLE = '已返回房间';
export const ROOM_AUDIO_RESUME_MESSAGE = '继续游戏后将恢复音频。';
export const ROOM_AUDIO_RESUME_BUTTON = '继续游戏';

const prompts = {
  entry: {
    title: ROOM_AUDIO_RESUME_TITLE,
    message: ROOM_AUDIO_RESUME_MESSAGE,
    label: ROOM_AUDIO_RESUME_BUTTON,
  },
  playback: {
    title: '语音播报中断',
    message: '游戏正在等待播报完成。请重新播放本段语音。',
    label: '重新播放',
  },
  confirmation: {
    title: '播报确认失败',
    message: '语音已播完，请重新提交确认。无需重新播放。',
    label: '重新确认',
  },
};

export function RoomAudioResumeDialog({
  entryDrawing,
  recovery,
  showConfirmation,
  visible,
  onContinue,
}: {
  readonly recovery?: RoomAudioResume['recovery'];
  readonly showConfirmation?: RoomAudioResume['showConfirmation'];
  readonly entryDrawing?: ActionDrawing;
  readonly visible: boolean;
  readonly onContinue: () => void;
}) {
  const prompt = prompts[recovery ?? 'entry'];
  useLayoutEffect(() => {
    if (visible && recovery === 'confirmation') return showConfirmation?.();
  }, [visible, recovery, showConfirmation]);
  return (
    <AlertDialog
      open={visible}
      drawing={prompt === prompts.entry ? entryDrawing : undefined}
      title={prompt.title}
      message={prompt.message}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'md',
          confirm: { label: prompt.label, onPress: onContinue },
        },
      }}
      onDismiss={onContinue}
      testIds={ALERT_TEST_IDS}
    />
  );
}
