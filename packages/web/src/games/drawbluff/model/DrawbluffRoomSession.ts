/**
 * 画里有话对共享房间 session 的特化；传输与命令恢复仍归平台所有。
 */

import type {
  DrawbluffCommand,
  DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomLink } from '@/platform/realtime/types';

export type DrawbluffRoomSession = RoomLink<DrawbluffView, DrawbluffCommand>;
