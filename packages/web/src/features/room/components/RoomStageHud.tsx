/**
 * Stage information bar: primary game context and countdown, with an optional secondary row for
 * the roster, personal information and a game-owned action. Bot takeover stays in the roster.
 *
 * In the primary layout (`rosterPlacement: 'primary'`) the controlled-seat chip, the roster and
 * the countdown end the first row as one trailing group, and the row gives ground step by step
 * when its content does not fit (`useHudFit`, docs/room-stage-layout-design.md).
 */
import './RoomStageHud.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';
import { type ReactElement, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { SheetTitle } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { InfoSheet } from '@/components/InfoSheet';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import { publicSeatPortrait } from '@/features/room/model/RoomBoardStatus';
import type { RoomCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import type { RoomControlledSeatModel } from '@/features/room/model/RoomShellModel';
import {
  countRoomStageRoster,
  groupRoomStageRoster,
  ROOM_STAGE_URGENT_SECONDS,
  type RoomStageChip,
  type RoomStageHudModel,
  type RoomStageRosterEntry,
  type RoomStageRosterModel,
  sectionRoomStageRoster,
} from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';
import { log } from '@/utils/logger';

import { JournalFlag } from './JournalFlag';
import { PublicSeatFace } from './PublicSeatFace';
import { RoomStagePanel, type RoomStagePanelTone } from './RoomStagePanel';
import { SettlementTime } from './StageSettleCountdown';
import { StageTimerChip } from './StageTimerChip';

const hudLog = log.extend('RoomStageHud');

/**
 * Collapse levels of the primary row, cheapest loss first (docs/room-stage-layout-design.md):
 * 1 the roster shows only its icon, 2 the controlled-seat chip shows its icon and seat number,
 * 3 the row's gaps tighten, 4 chips switch to their compact label, 5 the trailing group wraps
 * to a second row.
 */
const HUD_WRAP_LEVEL = 5;

/**
 * Sets the primary row's collapse level (`data-fit`) to the first level at which nothing
 * overflows: neither the row (a fixed item pushed out) nor the context slot (unwrappable content
 * squeezed below its width). Measured on mount before paint, then once in the frame after a
 * resize or a content change. Attributes are not observed, so setting `data-fit` never re-runs it.
 * Returns the refs for the row and its context slot.
 */
function useHudFit(enabled: boolean, gameType: GameType) {
  const rowRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const rowElement = rowRef.current;
    const contextElement = contextRef.current;
    if (rowElement === null || contextElement === null) {
      throw new Error('[FAIL-FAST] Stage HUD row or context missing');
    }
    const overflows = () =>
      rowElement.scrollWidth > rowElement.clientWidth ||
      contextElement.scrollWidth > contextElement.clientWidth;
    let frame = 0;
    let wrapLogged = false;
    // One forced layout per level, only in the frame after a resize or a content change.
    const fit = () => {
      frame = 0;
      for (let level = 0; level < HUD_WRAP_LEVEL; level += 1) {
        rowElement.dataset.fit = String(level);
        if (!overflows()) return;
      }
      rowElement.dataset.fit = String(HUD_WRAP_LEVEL);
      if (wrapLogged) return;
      wrapLogged = true;
      // A wrapped row is the real sign that one line does not hold the bar. `contentWidth` leaves
      // out what a centred context spills to the left, so it is a lower bound, for reference only.
      hudLog.info('row wrapped', {
        gameType,
        rowWidth: rowElement.clientWidth,
        contentWidth: rowElement.scrollWidth,
      });
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(fit);
    };
    fit();
    const resize = new ResizeObserver(schedule);
    resize.observe(rowElement);
    const mutation = new MutationObserver(schedule);
    mutation.observe(rowElement, { childList: true, subtree: true, characterData: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [enabled, gameType]);
  return { rowRef, contextRef };
}

/** A game may supply inline feedback without replacing the shared HUD or its frame. */
export type RoomStageHudRenderer = (context: ReactNode, tone?: RoomStagePanelTone) => ReactElement;

/**
 * An entry that opens a game-owned dialog; the game owns the dialog. `details`: a secondary-row
 * chip with the same look as the roster entry. `primary`: the phase's lead entry, drawn on the
 * first row before the timer at secondary size with an accent glyph — only for a phase with no
 * details row, so the bar stays one row.
 */
export interface RoomStageHudEntry {
  readonly label: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly placement: 'primary' | 'details';
  /** Optional leading glyph: caption size in the text colour (details), accent colour (primary). */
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
  variant = 'text',
}: {
  readonly label: ReactNode;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
  readonly urgent?: boolean;
  readonly ariaLabel?: string;
  readonly testId?: string;
  readonly leading?: ReactNode;
  readonly icon?: IoniconName;
  /**
   * `text` (default): the label is the chip. `icon`: the primary row's roster, an icon with a
   * short label and chevron that the row drops first when it runs out of room; the accessible
   * name comes from `ariaLabel`. `lead`: a primary-placed game entry, secondary-size text with an
   * accent glyph.
   */
  readonly variant?: 'text' | 'icon' | 'lead';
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
      <span className="room-stage-chip room-stage-entry-chip" data-variant={variant}>
        {leading}
        {icon !== undefined && <IonIcon name={icon} className="room-stage-entry-icon" />}
        {variant === 'icon' ? (
          <span className="room-stage-entry-tail" aria-hidden>
            {label}
            <InkIcon name="next" />
          </span>
        ) : (
          <>
            {label}
            <InkIcon name="next" />
          </>
        )}
      </span>
    </Pressable>
  );
}

/**
 * A full and a short form of the same text, both hidden from assistive technology, which reads
 * `spoken` instead; the primary row shows the short form from its compact level on.
 */
function CompactText({
  full,
  compact,
  spoken,
}: {
  readonly full: ReactNode;
  readonly compact: ReactNode;
  readonly spoken: string;
}) {
  return (
    <>
      <span aria-hidden data-full>
        {full}
      </span>
      <span aria-hidden data-compact>
        {compact}
      </span>
      <span className="visually-hidden">{spoken}</span>
    </>
  );
}

function StepMarks({ current, total }: NonNullable<RoomStageChip['progress']>) {
  return (
    <div className="room-stage-step-marks" aria-hidden>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          data-state={index + 1 === current ? 'current' : index < current ? 'past' : 'next'}
        />
      ))}
    </div>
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
      {chip.compact === undefined ? (
        chip.label
      ) : (
        <CompactText full={chip.label} compact={chip.compact.label} spoken={chip.compact.spoken} />
      )}
      {chip.detail !== null && <small className="room-stage-chip-detail">{chip.detail}</small>}
    </span>
  );
}

function TimerBar({ hud }: { readonly hud: RoomStageHudModel }) {
  const settlement = hud.roster?.settlementSeconds;
  const remainingSeconds = settlement ?? hud.timer?.remainingSeconds;
  const totalSeconds = settlement == null ? hud.timer?.totalSeconds : SETTLE_COUNTDOWN_MS / 1000;
  if (remainingSeconds == null || totalSeconds == null) {
    return null;
  }
  const remainingRatio = Math.min(1, remainingSeconds / totalSeconds);
  return (
    <div className="room-stage-timer-bar" aria-hidden>
      <span
        className="room-stage-timer-bar-fill"
        data-urgent={remainingSeconds <= ROOM_STAGE_URGENT_SECONDS || undefined}
        style={{ '--fill-ratio': remainingRatio }}
      />
    </div>
  );
}

function ControlledSeatChip({
  model,
  collapsible,
}: {
  readonly model: RoomControlledSeatModel;
  /** In the primary row: from collapse level 2 on, only the icon and the seat number show. */
  readonly collapsible: boolean;
}) {
  const label = `代 ${model.seat + 1} 号`;
  return (
    <span
      className="room-stage-chip room-stage-controlled"
      role="group"
      aria-label={`正在操控 ${model.seat + 1} 号位（${model.displayName}）`}
      data-testid={TESTIDS.controlledSeatBanner}
    >
      <InkIcon name="game" />
      {collapsible ? (
        <CompactText full={label} compact={String(model.seat + 1)} spoken={label} />
      ) : (
        label
      )}
      <Button
        variant="text"
        size="sm"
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
  statusInHeading,
  portrait,
  controlledSeat,
  takeOver,
  openProfile,
}: {
  readonly entry: RoomStageRosterEntry;
  readonly statusInHeading: boolean;
  readonly portrait: ReturnType<typeof publicSeatPortrait> | null;
  readonly controlledSeat: number | null;
  /** Present when the viewer may take this bot over now. */
  readonly takeOver: (() => void) | null;
  /** Present when the game opens player profiles from the roster. */
  readonly openProfile: (() => void) | null;
}) {
  return (
    <li className="room-stage-roster-row" data-testid={TESTIDS.roomStageRosterRow(entry.seat)}>
      {portrait && (
        <span className="room-stage-roster-face" aria-hidden>
          <PublicSeatFace player={portrait} />
        </span>
      )}
      <span className="room-stage-roster-seat" data-self={entry.isSelf} aria-hidden>
        {entry.seat + 1}
      </span>
      <span className="room-stage-roster-who">
        <span className="visually-hidden">{`${entry.seat + 1}号位 `}</span>
        <span className="room-stage-roster-name">{entry.displayName}</span>
        {entry.isBot && <span className="room-stage-roster-tag">机器人</span>}
        {entry.isSelf && <span className="visually-hidden">你</span>}
        {entry.seat === controlledSeat && (
          <span className="room-stage-roster-tag" data-kind="controlled">
            你在代
          </span>
        )}
      </span>
      {entry.status !== null && (
        <span className="room-stage-roster-status" data-tone={entry.status.tone}>
          {entry.group === 'done' && statusInHeading && <InkIcon name="check" />}
          <span className={statusInHeading ? 'visually-hidden' : undefined}>
            {entry.status.label}
          </span>
        </span>
      )}
      {openProfile !== null && (
        <Button
          variant="text"
          size="sm"
          onClick={openProfile}
          aria-label={`查看 ${entry.seat + 1} 号位（${entry.displayName}）的资料`}
          data-testid={TESTIDS.roomStageProfileButton(entry.seat)}
        >
          资料
        </Button>
      )}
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

/** Every seated player in the game's sections; the stage's roster chip and a game's results open it. */
export function RosterSheet({
  open,
  onExitComplete,
  roster,
  seats,
  canTakeOverBots,
  controlledSeat,
  onOpenProfile = null,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly roster: RoomStageRosterModel;
  readonly seats: RoomSeatDataSource;
  readonly canTakeOverBots: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat: number | null;
  readonly onOpenProfile?: ((seat: number) => void) | null;
  readonly onClose: () => void;
}) {
  const sections = sectionRoomStageRoster(seats, roster);
  const ledger = roster.sections.kind === 'progress' ? roster.sections.ledger : undefined;
  const handIns =
    roster.progressArt &&
    sections.flatMap((section) => section.entries).filter((entry) => entry.group !== 'acting');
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
        <SheetTitle className="room-stage-roster-title">{roster.title}</SheetTitle>
        {roster.settlementSeconds != null && (
          <SettlementTime seconds={roster.settlementSeconds} verb={roster.settlementVerb} />
        )}
        <IconButton
          label={`关闭${roster.title}`}
          icon={<InkIcon name="close" />}
          onClick={onClose}
        />
      </header>
      <div className="room-stage-roster-body" data-ledger={ledger ? true : undefined}>
        {roster.settlementSeconds == null && roster.progressArt && handIns && (
          <div className="room-stage-roster-ledger">
            <ActionArt name={roster.progressArt} />
            <strong>{roster.chipLabel}</strong>
            <span aria-hidden className="room-stage-roster-marks">
              {handIns.toReversed().map((entry) => (
                <span key={entry.seat} data-done={entry.group === 'done'} />
              ))}
            </span>
          </div>
        )}
        {sections.map((section) => (
          <section key={section.key} className="room-stage-roster-group">
            <PlacedHeading className="room-stage-roster-group-title">
              {section.tone !== null &&
                (roster.illustrated ? (
                  <JournalFlag tone={section.tone} />
                ) : (
                  <span className="room-stage-roster-swatch" data-tone={section.tone} aria-hidden />
                ))}
              {`${section.title} · ${section.entries.length}`}
            </PlacedHeading>
            <ul className="room-stage-roster-list">
              {section.entries.map((entry) => (
                <RosterRow
                  key={entry.seat}
                  entry={entry}
                  statusInHeading={
                    ledger !== undefined &&
                    entry.group !== 'acting' &&
                    entry.status?.label === ledger[entry.group]
                  }
                  portrait={roster.illustrated ? publicSeatPortrait(seats, entry.seat) : null}
                  controlledSeat={controlledSeat}
                  takeOver={takeOverFor(entry)}
                  openProfile={
                    onOpenProfile === null
                      ? null
                      : () => {
                          onClose();
                          onOpenProfile(entry.seat);
                        }
                  }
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
  gameType,
  hud,
  seats,
  canTakeOverBots,
  controlledSeat,
  action = null,
  onOpenProfile = null,
  embedded = false,
  context = null,
  tone = 'neutral',
}: {
  /** Tags the bar's layout logs. */
  readonly gameType: GameType;
  readonly hud: RoomStageHudModel;
  readonly seats: RoomSeatDataSource;
  readonly canTakeOverBots: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat: RoomControlledSeatModel | null;
  /** Game-owned entry; the HUD draws it, the game owns what it opens. */
  readonly action?: RoomStageHudEntry | null;
  /** Opens a seated player's profile from the roster sheet; null offers no entry. */
  readonly onOpenProfile?: ((seat: number) => void) | null;
  /** Omit outer margins when the stage positions the shared panel inside its own layout. */
  readonly embedded?: boolean;
  /** Inline task feedback between the leading context chip and roster. */
  readonly context?: ReactNode;
  readonly tone?: RoomStagePanelTone;
}) {
  const [isRosterOpen, setIsRosterOpen] = useState(false);
  const roster = hud.roster;
  const settlement = roster?.settlementSeconds;
  const rosterSheet = useOverlayContent(isRosterOpen ? roster : null);
  // While its exit plays the sheet reads the live roster, as it reads the live seats: a held one
  // could name an acting seat that has been emptied since. A phase without a roster leaves the held.
  const sheetRoster = rosterSheet.content === null ? null : (roster ?? rosterSheet.content);
  const rosterOnPrimaryRow = hud.rosterPlacement === 'primary';
  const { rowRef, contextRef } = useHudFit(rosterOnPrimaryRow, gameType);
  const primaryAction = action !== null && action.placement === 'primary' ? action : null;
  const detailsAction = action !== null && action.placement === 'details' ? action : null;
  if (primaryAction !== null && hud.secondaryChips.length > 0) {
    throw new Error(`[FAIL-FAST] RoomStageHud(${gameType}): primary entry with details row`);
  }
  const hasSecondaryRow =
    hud.secondaryChips.length > 0 ||
    detailsAction !== null ||
    (!rosterOnPrimaryRow && controlledSeat !== null);
  const primaryEntry =
    primaryAction === null ? null : (
      <StageEntryChip
        label={primaryAction.label}
        isOpen={primaryAction.isOpen}
        onOpen={primaryAction.onOpen}
        icon={primaryAction.icon}
        variant="lead"
      />
    );
  const rosterButton =
    roster === null ? null : (
      <StageEntryChip
        label={
          settlement != null ? (
            <>
              <SettlementTime seconds={settlement} verb={roster.settlementVerb} />
              <span className="visually-hidden">，查看{roster.title}</span>
            </>
          ) : rosterOnPrimaryRow ? (
            String(
              countRoomStageRoster(
                groupRoomStageRoster(seats, {
                  actingSeat: null,
                  pendingLabel: roster.pendingLabel,
                }),
              ).total,
            )
          ) : (
            roster.chipLabel
          )
        }
        variant={rosterOnPrimaryRow ? 'icon' : 'text'}
        icon={rosterOnPrimaryRow ? 'people-outline' : undefined}
        isOpen={isRosterOpen}
        onOpen={() => setIsRosterOpen(true)}
        urgent={roster.isUrgent}
        ariaLabel={
          settlement != null
            ? undefined
            : roster.isUrgent
              ? `${roster.chipLabel}，有机器人等待接管`
              : rosterOnPrimaryRow
                ? roster.chipLabel
                : undefined
        }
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
  const progress = hud.chips[0]?.progress;
  return (
    <div
      className="room-stage-hud"
      data-expanded={hasSecondaryRow || undefined}
      data-roster-placement={hud.rosterPlacement}
      data-embedded={embedded || undefined}
      data-inline-context={context !== null || undefined}
      data-testid={TESTIDS.roomStageHud}
    >
      <RoomStagePanel tone={tone} density={progress === undefined ? 'compact' : 'ruled'}>
        {progress !== undefined && <StepMarks current={progress.current} total={progress.total} />}
        <div className="room-stage-hud-body">
          <div ref={rowRef} className="room-stage-hud-row">
            {hud.chips.slice(0, 1).map((chip) => (
              <StageChip key={chip.key} chip={chip} />
            ))}
            <div ref={contextRef} className="room-stage-hud-context">
              {context}
              {hud.chips.slice(1).map((chip) => (
                <StageChip key={chip.key} chip={chip} />
              ))}
            </div>
            {rosterOnPrimaryRow ? (
              <div className="room-stage-hud-trail">
                {controlledSeat !== null && (
                  <ControlledSeatChip model={controlledSeat} collapsible />
                )}
                {rosterButton}
                {primaryEntry}
                {hud.timer !== null && (
                  <StageTimerChip
                    timer={hud.timer}
                    look={hasSecondaryRow ? 'hud-expanded' : 'hud'}
                  />
                )}
              </div>
            ) : (
              <>
                {!hasSecondaryRow && rosterButton}
                {primaryEntry}
                {hud.timer !== null && (
                  <StageTimerChip
                    timer={hud.timer}
                    look={hasSecondaryRow ? 'hud-expanded' : 'hud'}
                  />
                )}
              </>
            )}
          </div>
          <TimerBar hud={hud} />
          {hasSecondaryRow && (
            <div className="room-stage-hud-details">
              {!rosterOnPrimaryRow && rosterButton}
              {!rosterOnPrimaryRow && controlledSeat !== null && (
                <ControlledSeatChip model={controlledSeat} collapsible={false} />
              )}
              <div className="room-stage-hud-summary">
                {hud.secondaryChips.map((chip) => (
                  <StageChip key={chip.key} chip={chip} />
                ))}
                {detailsAction !== null && (
                  <StageEntryChip
                    label={detailsAction.label}
                    isOpen={detailsAction.isOpen}
                    onOpen={detailsAction.onOpen}
                    icon={detailsAction.icon}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </RoomStagePanel>
      {sheetRoster !== null && (
        <RosterSheet
          open={rosterSheet.open}
          onExitComplete={rosterSheet.onExitComplete}
          roster={sheetRoster}
          seats={seats}
          canTakeOverBots={canTakeOverBots}
          controlledSeat={controlledSeat === null ? null : controlledSeat.seat}
          onOpenProfile={onOpenProfile}
          onClose={() => setIsRosterOpen(false)}
        />
      )}
    </div>
  );
}
