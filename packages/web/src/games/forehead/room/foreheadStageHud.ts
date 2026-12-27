/**
 * The stage HUD's model: the lap, whose turn it is and the roster; below them the acting seat's own
 * counts and how many have solved.
 */

import type { RoomStageChip, RoomStageHudModel } from '@/features/room/model/RoomStage';

import {
  type ForeheadStageModel,
  getForeheadBoardSeat,
  nameForeheadSeat,
} from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';

function buildTurnChip(stage: ForeheadStageModel): RoomStageChip {
  const { board, isMyTurn, isControlled } = stage;
  const isSelf = isMyTurn && !isControlled;
  const label = isSelf
    ? '轮到你'
    : `轮到 ${nameForeheadSeat(getForeheadBoardSeat(board, board.currentSeat))}`;
  return {
    key: 'turn',
    label,
    detail: null,
    tone: 'accent',
    ...(isSelf ? {} : { compact: { label: `轮到 ${board.currentSeat + 1} 号`, spoken: label } }),
  };
}

function buildOwnChips(stage: ForeheadStageModel, marks: ForeheadMarks | null): RoomStageChip[] {
  const { panel, board } = stage;
  if (panel.kind === 'spectator' || panel.kind === 'removed') return [];
  const { penalty } = getForeheadBoardSeat(board, panel.seat);
  const penaltyLabel = stage.isControlled ? `${panel.seat + 1} 号的` : '我的';
  return [
    {
      key: 'penalty',
      label: `${penaltyLabel}罚签 ${penalty}`,
      detail: null,
      tone: 'neutral',
      compact: { label: `罚签 ${penalty}`, spoken: `累计惩罚 ${penalty} 次` },
    },
    // A solved seat keeps its marks on screen but has nothing left to choose.
    ...(marks === null || panel.kind !== 'active'
      ? []
      : [
          {
            key: 'selectable',
            label: `可选 ${marks.selectableCount}/${marks.total}`,
            detail: null,
            tone: 'neutral' as const,
          },
        ]),
  ];
}

/** How many have solved, on the bar at all times: nobody has to open the roster to notice. */
function buildSolvedChip({ board }: ForeheadStageModel): RoomStageChip {
  const solved = board.seats.filter((entry) => entry.status === 'solved').length;
  return {
    key: 'solved',
    label: `已猜中 ${solved}/${board.seats.length}`,
    detail: null,
    tone: solved === 0 ? 'neutral' : 'accent',
  };
}

/** @param seatedCount Players in seats now; the roster sheet lists exactly those. */
export function buildForeheadStageHud(
  stage: ForeheadStageModel,
  marks: ForeheadMarks | null,
  seatedCount: number,
): RoomStageHudModel {
  return {
    rosterPlacement: 'primary',
    chips: [
      { key: 'lap', label: `第 ${stage.board.lap} 圈`, detail: null, tone: 'neutral' },
      buildTurnChip(stage),
    ],
    secondaryChips: [...buildOwnChips(stage, marks), buildSolvedChip(stage)],
    timer: null,
    roster: {
      chipLabel: `名单 ${seatedCount}`,
      title: '本局玩家',
      sections: {
        kind: 'progress',
        groupTitles: { acting: '行动中', pending: '未猜中', done: '已猜中' },
        actingSeat: stage.board.currentSeat,
      },
      pendingLabel: '等待',
      isUrgent: false,
    },
  };
}
