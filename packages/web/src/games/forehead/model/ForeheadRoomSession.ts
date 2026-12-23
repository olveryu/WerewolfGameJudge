/**
 * 猜猜我是谁对共享房间 session 的特化；传输与命令恢复仍归平台所有。客户端只拿到按本人投影的视图。
 */

import type { ForeheadCommand, ForeheadView } from '@game-judge/game-engine/games/forehead/public';

import type { RoomLink } from '@/platform/realtime/types';

export type ForeheadRoomSession = RoomLink<ForeheadView, ForeheadCommand>;
