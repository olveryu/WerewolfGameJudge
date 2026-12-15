/** The one waiting status card of a room stage (collecting entries, handing over, spectating). */

import './RoomWaitingCard.css';

import type { ReactNode } from 'react';

import { PlacedHeading } from '@/components/SectionHeading';
import IconCheckmark from '~icons/ion/checkmark';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';
import IconInformationCircleOutline from '~icons/ion/information-circle-outline';

import { RoomStagePanel, type RoomStagePanelTone } from './RoomStagePanel';

/** The one keep-online reminder: shown to a seated player while their entry is collected. */
export const ROOM_KEEP_ONLINE_TEXT = '等待期间请留在小程序或网页内并保持联网，以免收稿卡住';

type RoomWaitingCardTone = Extract<RoomStagePanelTone, 'neutral' | 'success' | 'danger'>;

/** Where the reminder's info icon sits: before the text, or on its own line above it. */
export type RoomKeepOnlineLook = 'icon-inline' | 'icon-above';

/** A full waiting card: the stage's only content while the viewer waits. */
export interface RoomWaitingCardBody {
  readonly tone: RoomWaitingCardTone;
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail?: string;
  /** The viewer's own entry state (已收稿), a success pill; omitted when the title says it. */
  readonly selfStatus?: string;
  /** The reminder's look, only while the viewer's own entry is being collected; else false. */
  readonly keepOnline: false | RoomKeepOnlineLook;
}

type RoomWaitingCardProps =
  | (RoomWaitingCardBody & {
      readonly variant: 'card';
      /** The retry key on failure: an open key, the retry itself is synchronous. */
      readonly action?: ReactNode;
      readonly testId: string;
    })
  | {
      /** One line above the ready toggle once the viewer is done. */
      readonly variant: 'inline';
      readonly title: string;
      readonly testId: string;
    };

/**
 * A waiting status: icon, title, optional detail, the viewer's own entry state, a retry key and the
 * keep-online reminder. It draws no spinner, head count or progress: the room information bar owns
 * those. No live region: its states are interstitial, and a failure is already announced by the
 * room's error notice; the title is a heading a screen reader can reach.
 */
export function RoomWaitingCard(props: RoomWaitingCardProps) {
  if (props.variant === 'inline') {
    return (
      <RoomStagePanel tone="success" density="compact" data-testid={props.testId}>
        <p className="room-waiting-card-inline">
          <IconCheckmarkCircle aria-hidden />
          {props.title}
        </p>
      </RoomStagePanel>
    );
  }
  const { tone, icon, title, detail, selfStatus, action, keepOnline, testId } = props;
  return (
    // The stage body does not scroll: a tall card (large text, short screen) scrolls in here.
    <div className="room-waiting-card-scroller">
      <RoomStagePanel tone={tone} data-testid={testId}>
        <div className="room-waiting-card" data-tone={tone}>
          <div className="room-waiting-card-status">
            <span className="room-waiting-card-icon" aria-hidden>
              {icon}
            </span>
            <PlacedHeading className="room-waiting-card-title">{title}</PlacedHeading>
            {detail !== undefined && <p className="room-waiting-card-detail">{detail}</p>}
            {selfStatus !== undefined && (
              <p className="room-waiting-card-self">
                <IconCheckmark aria-hidden />
                {selfStatus}
              </p>
            )}
          </div>
          {action !== undefined && <div className="room-waiting-card-action">{action}</div>}
          {keepOnline !== false && (
            <p className="room-waiting-card-keep-online" data-look={keepOnline}>
              <IconInformationCircleOutline aria-hidden />
              {ROOM_KEEP_ONLINE_TEXT}
            </p>
          )}
        </div>
      </RoomStagePanel>
    </div>
  );
}
