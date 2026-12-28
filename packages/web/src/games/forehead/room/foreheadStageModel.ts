/** What one running game means for the seat the viewer acts for: their own, or a controlled bot. */

import type {
  ForeheadBoard,
  ForeheadBoardSeat,
  ForeheadSelfView,
  ForeheadView,
} from '@game-judge/game-engine/games/forehead/public';

export interface ForeheadStageModel {
  readonly gameSequence: number;
  readonly board: ForeheadBoard;
  /** The private part of the acting seat, or why there is none. */
  readonly panel: ForeheadSelfView;
  /** The panel belongs to a test seat the host controls. */
  readonly isControlled: boolean;
  readonly isMyTurn: boolean;
}

export type ForeheadActivePanel = Extract<ForeheadSelfView, { readonly kind: 'active' }>;
export type ForeheadSolvedPanel = Extract<ForeheadSelfView, { readonly kind: 'solved' }>;
/** A seat with candidates on screen: to guess from, or kept for reading once it has solved. */
export type ForeheadCardPanel = ForeheadActivePanel | ForeheadSolvedPanel;

/** Null outside a running game. A controlled seat the server no longer grants shows no cards. */
export function toForeheadStageModel(
  view: ForeheadView,
  controlledSeat: number | null,
): ForeheadStageModel | null {
  const { phase } = view;
  if (phase.kind !== 'playing') return null;
  const panel: ForeheadSelfView =
    controlledSeat === null
      ? phase.self
      : (phase.controlled.find((entry) => entry.seat === controlledSeat) ?? { kind: 'spectator' });
  return {
    gameSequence: view.gameSequence,
    board: phase.board,
    panel,
    isControlled: controlledSeat !== null,
    isMyTurn: panel.kind === 'active' && panel.seat === phase.board.currentSeat,
  };
}

export function getForeheadBoardSeat(board: ForeheadBoard, seat: number): ForeheadBoardSeat {
  const entry = board.seats.find((candidate) => candidate.seat === seat);
  if (entry === undefined) throw new Error(`[FAIL-FAST] Forehead seat ${seat} is not in this game`);
  return entry;
}

/** 「3 号小林」; a test seat's own name already has the number. */
export function nameForeheadSeat({
  seat,
  displayName,
  isBot,
}: Pick<ForeheadBoardSeat, 'seat' | 'displayName' | 'isBot'>): string {
  return isBot ? displayName : `${seat + 1} 号${displayName}`;
}

/** A seat's public progress in one word. */
export function describeForeheadProgress(board: ForeheadBoard, entry: ForeheadBoardSeat): string {
  switch (entry.status) {
    case 'active':
      return entry.seat === board.currentSeat ? '行动中' : '等待';
    case 'solved':
      return entry.isRemoved ? '已猜中 · 已退出' : '已猜中';
    case 'exited':
      return '已退出';
  }
}
