import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';

import type { LinkRoom } from './types';

export type RecordLinkEvent = (event: Parameters<typeof recordRoomEvent>[1]) => void;

export function createLinkRecorder(room: LinkRoom<string>): RecordLinkEvent {
  const { roomCode, roomId, gameType } = room;
  const context = { roomCode, roomId, gameType };
  return (event) => recordRoomEvent(context, event);
}

export function isFrequentCommand(command: object): boolean {
  return (
    'type' in command &&
    typeof command.type === 'string' &&
    (/\.(stroke|reaction)\./.test(command.type) ||
      command.type.endsWith('.guess.submit') ||
      command.type.endsWith('.card.claim') ||
      command.type.endsWith('.marks.set'))
  );
}
