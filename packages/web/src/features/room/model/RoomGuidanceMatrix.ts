/**
 * Room guidance matrix: the declared contract for bottom-panel guidance.
 *
 * Every game declares, for each of its phases and each viewer kind,
 * whether the bottom panel shows a guidance message in the phase's
 * entry state, or why it legitimately does not (the guidance lives on
 * another surface: the primary action button, the step progress row,
 * the seat board, the host console, the stage workspace …). A cell is
 * never allowed to be silently blank — it either promises a message or
 * registers the exemption reason, and each game's matrix test drives
 * its real adapter/engine flow per cell to hold the declaration true.
 *
 * Cell semantics: the phase's entry state for that viewer (the moment
 * the phase begins, before the viewer acts). A sentence that only
 * appears after the viewer acts (a post-vote count line, a post-view
 * wait) does not make the cell a message cell; it is named in the
 * exemption reason instead.
 */

import type { RoomViewerAudience } from './RoomViewer';

/** The viewer axis of the matrix: the shared audience projection. */
export type RoomGuidanceViewer = RoomViewerAudience;

export type RoomGuidanceCell =
  { readonly kind: 'message' } | { readonly kind: 'exempt'; readonly reason: string };

export type RoomGuidanceMatrix<Phase extends string> = Readonly<
  Record<Phase, Readonly<Record<RoomGuidanceViewer, RoomGuidanceCell>>>
>;

export const GUIDANCE_MESSAGE: RoomGuidanceCell = { kind: 'message' };

export function guidanceExempt(reason: string): RoomGuidanceCell {
  return { kind: 'exempt', reason };
}

/** Entry state only: the tally leads until the participant confirms. */
export const FIRST_VIEW_GUIDANCE = guidanceExempt(
  '本人首看由主键和查看进度承载，确认后板头显示剩余人数或全齐状态',
);

/**
 * The ended host cell, platform-wide (docs/room-action-zone-design.md A23): the host's only
 * ended task is 「重新开始」 on the host panel; the review lives in the lookup bar for every
 * reader (§4.3), so it is never a host task. One declaration so no game restates it.
 */
export const ENDED_HOST_GUIDANCE: RoomGuidanceCell = guidanceExempt(
  '房主终局任务只有房主面板的「重新开始」；本局复盘住查阅栏，不是房主任务',
);
