/**
 * Stage information bar: primary game context and countdown, with an optional secondary row for
 * the roster, personal information and a game-owned action. Bot takeover stays in the roster.
 */
import './RoomStageHud.css';

import { type ReactElement, type ReactNode, useState } from 'react';

import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { InfoSheet } from '@/components/InfoSheet';
import { Pressable } from '@/components/Pressable';
import { useOverlayContent } from '@/components/useOverlayContent';
import { formatCountdownSeconds } from '@/features/room/model/formatCountdown';
import type { RoomCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import type { RoomControlledSeatModel } from '@/features/room/model/RoomShellModel';
import {
  groupRoomStageRoster,
  ROOM_STAGE_URGENT_SECONDS,
  type RoomStageChip,
  type RoomStageHudModel,
  type RoomStageRosterEntry,
  type RoomStageRosterGroup,
  type RoomStageRosterModel,
  type RoomStageTimerModel,
} from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconClose from '~icons/ion/close';
import IconGameControllerOutline from '~icons/ion/game-controller-outline';
import IconTimeOutline from '~icons/ion/time-outline';

import { RoomStagePanel, type RoomStagePanelTone } from './RoomStagePanel';

/** A game may supply inline feedback without replacing the shared HUD or its frame. */
export type RoomStageHudRenderer = (context: ReactNode, tone?: RoomStagePanelTone) => ReactElement;

/**
 * A secondary-row entry that opens a game-owned dialog. The HUD draws it with the same chip as the
 * roster entry, so every tappable entry in the bar shares one look; the game owns the dialog.
 */
export interface RoomStageHudEntry {
  readonly label: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  /** Optional leading glyph, drawn by the chip at caption size in the text colour. */
  readonly icon?: IoniconName;
}

/** The one look for tappable HUD entries: caption text with a trailing chevron. */
function StageEntryChip({
  label,
  isOpen,
  onOpen,
  urgent = false,
  ariaLabel,
  testId,
  leading = null,
  icon,
}: {
  readonly label: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly urgent?: boolean;
  readonly ariaLabel?: string;
  readonly testId?: string;
  readonly leading?: ReactNode;
  readonly icon?: IoniconName;
}) {
  return (
    <Pressable
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={ariaLabel}
      data-urgent={urgent || undefined}
      onClick={onOpen}
      data-testid={testId}
    >
      <span className="room-stage-chip room-stage-entry-chip">
        {leading}
        {icon !== undefined && <IonIcon name={icon} className="room-stage-entry-icon" />}
        {label}
        <IconChevronForward aria-hidden />
      </span>
    </Pressable>
  );
}

function StageChip({ chip }: { readonly chip: RoomStageChip }) {
  return (
    <span
      className="room-stage-chip"
      data-tone={chip.tone}
      data-detailed={chip.detail !== null || undefined}
      data-testid={TESTIDS.roomStageChip(chip.key)}
    >
      {chip.label}
      {chip.detail !== null && <small className="room-stage-chip-detail">{chip.detail}</small>}
    </span>
  );
}

function TimerChip({ timer }: { readonly timer: RoomStageTimerModel }) {
  const remaining = timer.remainingSeconds;
  const isUrgent = remaining !== null && remaining <= ROOM_STAGE_URGENT_SECONDS;
  return (
    <span
      className="room-stage-chip room-stage-timer"
      role="timer"
      aria-label={
        remaining === null ? `${timer.label}不限时` : `${timer.label}剩余 ${remaining} 秒`
      }
      data-urgent={isUrgent || undefined}
      data-testid={TESTIDS.roomStageTimer}
    >
      <IconTimeOutline aria-hidden />
      {remaining === null ? '不限时' : formatCountdownSeconds(remaining)}
    </span>
  );
}

/** Elapsed share of the phase as a bar; nothing when the phase is unlimited or its length unknown. */
function TimerBar({ timer }: { readonly timer: RoomStageTimerModel | null }) {
  if (timer === null || timer.remainingSeconds === null || timer.totalSeconds === null) {
    return null;
  }
  const remainingRatio = Math.min(1, timer.remainingSeconds / timer.totalSeconds);
  return (
    <div className="room-stage-timer-bar" aria-hidden>
      <span
        className="room-stage-timer-bar-fill"
        data-urgent={timer.remainingSeconds <= ROOM_STAGE_URGENT_SECONDS || undefined}
        style={{ '--fill-ratio': remainingRatio }}
      />
    </div>
  );
}

function ControlledSeatChip({ model }: { readonly model: RoomControlledSeatModel }) {
  return (
    <span
      className="room-stage-chip room-stage-controlled"
      role="group"
      aria-label={`正在操控 ${model.seat + 1} 号位（${model.displayName}）`}
      data-testid={TESTIDS.controlledSeatBanner}
    >
      <IconGameControllerOutline aria-hidden />
      {`代 ${model.seat + 1} 号`}
      <Button
        variant="text"
        onClick={model.onRelease}
        aria-label="退出机器人接管"
        data-testid={TESTIDS.controlledSeatReleaseButton}
      >
        退出
      </Button>
    </span>
  );
}

function RosterRow({
  entry,
  controlledSeat,
  takeOver,
}: {
  readonly entry: RoomStageRosterEntry;
  readonly controlledSeat: number | null;
  /** Present when the viewer may take this bot over now. */
  readonly takeOver: (() => void) | null;
}) {
  return (
    <li className="room-stage-roster-row" data-testid={TESTIDS.roomStageRosterRow(entry.seat)}>
      <span className="room-stage-roster-seat" aria-hidden>
        {entry.seat + 1}
      </span>
      <span className="room-stage-roster-who">
        <span className="visually-hidden">{`${entry.seat + 1}号位 `}</span>
        <span className="room-stage-roster-name">{entry.displayName}</span>
        {entry.isBot && <span className="room-stage-roster-tag">机器人</span>}
        {entry.isSelf && (
          <span className="room-stage-roster-tag" data-kind="self">
            你
          </span>
        )}
        {entry.seat === controlledSeat && (
          <span className="room-stage-roster-tag" data-kind="controlled">
            你在代
          </span>
        )}
      </span>
      <span className="room-stage-roster-status" data-tone={entry.statusTone}>
        {entry.statusLabel}
      </span>
      {takeOver !== null && (
        <Button
          variant="secondary"
          size="sm"
          onClick={takeOver}
          aria-label={`接管 ${entry.seat + 1} 号位（${entry.displayName}）`}
          data-testid={TESTIDS.roomStageTakeOverButton(entry.seat)}
        >
          接管
        </Button>
      )}
    </li>
  );
}

const ROSTER_GROUP_ORDER: readonly RoomStageRosterGroup[] = ['acting', 'pending', 'done'];

function RosterSheet({
  open,
  onExitComplete,
  roster,
  seats,
  canTakeOverBots,
  controlledSeat,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly roster: RoomStageRosterModel;
  readonly seats: RoomSeatDataSource;
  readonly canTakeOverBots: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat: number | null;
  readonly onClose: () => void;
}) {
  const groups = groupRoomStageRoster(seats, roster);
  const takeOverFor = (entry: RoomStageRosterEntry): (() => void) | null =>
    canTakeOverBots.isAllowed && controlledSeat === null && entry.isBot && entry.group !== 'done'
      ? () => {
          onClose();
          canTakeOverBots.execute(entry.seat);
        }
      : null;
  return (
    <InfoSheet
      open={open}
      onExitComplete={onExitComplete}
      title={roster.title}
      onClose={onClose}
      testId={TESTIDS.roomStageRosterSheet}
    >
      <header className="room-stage-roster-header">
        <h2 className="room-stage-roster-title">{roster.title}</h2>
        <IconButton
          label={`关闭${roster.title}`}
          icon={<IconClose aria-hidden />}
          onClick={onClose}
        />
      </header>
      <div className="room-stage-roster-body">
        {ROSTER_GROUP_ORDER.filter((group) => groups[group].length > 0).map((group) => (
          <section key={group} className="room-stage-roster-group">
            <h3 className="room-stage-roster-group-title">
              {`${roster.groupTitles[group]} · ${groups[group].length}`}
            </h3>
            <ul className="room-stage-roster-list">
              {groups[group].map((entry) => (
                <RosterRow
                  key={entry.seat}
                  entry={entry}
                  controlledSeat={controlledSeat}
                  takeOver={takeOverFor(entry)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </InfoSheet>
  );
}

/** Renders the stage information bar and owns the roster sheet's open state. */
export function RoomStageHud({
  hud,
  seats,
  canTakeOverBots,
  controlledSeat,
  action = null,
  embedded = false,
  context = null,
  tone = 'neutral',
}: {
  readonly hud: RoomStageHudModel;
  readonly seats: RoomSeatDataSource;
  readonly canTakeOverBots: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat: RoomControlledSeatModel | null;
  /** Game-owned entry; the HUD draws it, the game owns what it opens. */
  readonly action?: RoomStageHudEntry | null;
  /** Omit outer margins when the stage positions the shared panel inside its own layout. */
  readonly embedded?: boolean;
  /** Inline task feedback between the leading context chip and roster. */
  readonly context?: ReactNode;
  readonly tone?: RoomStagePanelTone;
}) {
  const [isRosterOpen, setIsRosterOpen] = useState(false);
  const roster = hud.roster;
  const rosterSheet = useOverlayContent(isRosterOpen ? roster : null);
  const hasSecondaryRow =
    hud.secondaryChips.length > 0 || action !== null || controlledSeat !== null;
  const rosterButton =
    roster === null ? null : (
      <StageEntryChip
        label={roster.chipLabel}
        isOpen={isRosterOpen}
        onOpen={() => setIsRosterOpen(true)}
        urgent={roster.isUrgent}
        ariaLabel={roster.isUrgent ? `${roster.chipLabel}，有机器人等待接管` : undefined}
        testId={TESTIDS.roomStageRosterChip}
        leading={
          roster.isUrgent ? (
            <span className="room-stage-roster-alert" aria-hidden>
              !
            </span>
          ) : null
        }
      />
    );
  return (
    <div
      className="room-stage-hud"
      data-expanded={hasSecondaryRow || undefined}
      data-roster-placement={hud.rosterPlacement}
      data-embedded={embedded || undefined}
      data-inline-context={context !== null || undefined}
      data-testid={TESTIDS.roomStageHud}
    >
      <RoomStagePanel tone={tone} density="compact">
        <div className="room-stage-hud-body">
          <div className="room-stage-hud-row">
            {hud.chips.slice(0, 1).map((chip) => (
              <StageChip key={chip.key} chip={chip} />
            ))}
            <div className="room-stage-hud-context">
              {context}
              {hud.chips.slice(1).map((chip) => (
                <StageChip key={chip.key} chip={chip} />
              ))}
            </div>
            {(!hasSecondaryRow || hud.rosterPlacement === 'primary') && rosterButton}
            {hud.timer !== null && <TimerChip timer={hud.timer} />}
          </div>
          <TimerBar timer={hud.timer} />
          {hasSecondaryRow && (
            <div className="room-stage-hud-details">
              {hud.rosterPlacement !== 'primary' && rosterButton}
              {controlledSeat !== null && <ControlledSeatChip model={controlledSeat} />}
              <div className="room-stage-hud-summary">
                {hud.secondaryChips.map((chip) => (
                  <StageChip key={chip.key} chip={chip} />
                ))}
                {action !== null && (
                  <StageEntryChip
                    label={action.label}
                    isOpen={action.isOpen}
                    onOpen={action.onOpen}
                    icon={action.icon}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </RoomStagePanel>
      {rosterSheet.content !== null && (
        <RosterSheet
          open={rosterSheet.open}
          onExitComplete={rosterSheet.onExitComplete}
          roster={rosterSheet.content}
          seats={seats}
          canTakeOverBots={canTakeOverBots}
          controlledSeat={controlledSeat === null ? null : controlledSeat.seat}
          onClose={() => setIsRosterOpen(false)}
        />
      )}
    </div>
  );
}
