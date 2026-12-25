/**
 * The action zone: the docked area that exists only while the game has something for the viewer
 * to do, and turns into the confirmation or the private notice in place
 * (docs/room-action-zone-design.md §4.4).
 */
import './RoomActionZone.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react';

import { ActionArt, type ActionDrawing } from '@/components/ActionArt';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IonIcon } from '@/components/icons/IonIcon';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { useKeyGroupContext, useSubmitKey } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { PINNED_END_ROW_CLASS, trackPinnedEndRow } from '@/components/pinnedEndRow';
import { ReadingRows } from '@/components/ReadingRows';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { LEAD_UNIT_CLASS, SHADOW_SCROLLER_CLASS, WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { PlacedHeading } from '@/components/SectionHeading';
import { WholeTermsText } from '@/components/WholeTermsText';
import {
  ACTION_UNAVAILABLE_FALLBACK_REASON,
  type RoomActionConfirmation,
  type RoomActionState,
} from '@/features/room/model/RoomAction';
import {
  arrangeZoneRows,
  type RoomActionZoneModel,
  type RoomZoneInteraction,
  type RoomZoneKey,
  type RoomZoneKeyRole,
  type RoomZoneLookupKey,
  type RoomZonePressable,
  type RoomZoneSection,
} from '@/features/room/model/RoomActionZone';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import {
  requireSeatPlayer,
  type RoomSeatDataSource,
} from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { useMountedTasks } from '../hooks/useRoomTasks';
import type { RoomInteractionTask } from '../model/RoomShellModel';
import { AbilityStatus, IntelSubject, IntelVerdict, RecognitionList } from './PrivateIntel';

/** A confirm key ignores presses this long after it appears, so a double tap cannot submit. */
export const ZONE_CONFIRM_ARM_DELAY_MS = 400;

/**
 * Key role → Button variant (M3 emphasis: filled primary, tonal, outlined secondary). A destructive
 * key is only the entry to its in-place confirmation, so it is outlined red; the confirm key there
 * is the filled red one.
 */
const KEY_VARIANTS = {
  primary: 'primary',
  tonal: 'soft',
  secondary: 'secondary',
  'danger-entry': 'danger-outline',
} as const satisfies Record<RoomZoneKey['role'], string>;

/** The reason a blocked key gives: read out with the key, shown in a notice when pressed. */
function blockedReason(state: RoomActionState): string | null {
  return state.kind === 'blocked' ? (state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON) : null;
}

/**
 * A zone key's state, read from the room's key group (`RoomShell`'s provider). A blocked key,
 * held by another command included, stays focusable and answers a press with its reason
 * (`useRoomActionZone`), so only its busy look is handed to the key.
 */
function useZoneKeyState(key: RoomZonePressable) {
  const state = resolveRoomKeyState(useKeyGroupContext('RoomActionZone'), key.press);
  return { state, look: state.kind === 'busy' ? KeyLook.busy : undefined };
}

function ZoneKey({
  zoneKey,
  onPress,
}: {
  readonly zoneKey: RoomZoneKey;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  const reasonId = useId();
  const { state, look } = useZoneKeyState(zoneKey);
  const reason = blockedReason(state);
  return (
    <>
      <Button
        size="lg"
        cell="regular"
        fullWidth
        variant={KEY_VARIANTS[zoneKey.role]}
        look={look}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={zoneKey.opensDialog ? 'dialog' : undefined}
        data-testid={zoneKey.testID}
        onClick={() => onPress(zoneKey)}
      >
        {reason !== null ? (
          <InkIcon name="lock" />
        ) : (
          zoneKey.drawing && <ActionArt name={zoneKey.drawing} className="room-key-art" />
        )}
        {zoneKey.label}
      </Button>
      {reason !== null && (
        <p id={reasonId} className="visually-hidden">
          {reason}
        </p>
      )}
    </>
  );
}

/** One cell of a row: a key, or an interaction's answer, with the weight it is arranged by. */
interface ZoneRowCell {
  readonly id: string;
  readonly role: RoomZoneKeyRole;
  readonly node: ReactNode;
}

/**
 * One row of cells; `unitClass` when the row is a whole unit of its own (scrollEdge.ts), `null`
 * inside a larger one.
 */
function ZoneRow({
  row,
  unitClass,
}: {
  readonly row: readonly ZoneRowCell[];
  readonly unitClass: string | null;
}) {
  return (
    <div className={unitClass === null ? 'room-zone-row' : `room-zone-row ${unitClass}`}>
      {row.map((cell) => (
        <div className="room-zone-cell" key={cell.id}>
          {cell.node}
        </div>
      ))}
    </div>
  );
}

const rowKey = (row: readonly ZoneRowCell[]) => row.map((cell) => cell.id).join('|');

/**
 * Draws rows exactly as `arrangeZoneRows` arranges them: each row splits into equal cells. Each
 * row is a whole unit (scrollEdge.ts), a lead unit of the viewer's own step. With a `lead` (a
 * following section's heading and text), the lead and the first row are one whole unit, so the
 * zone never ends under a heading whose keys lie past its edge; the other rows are units of their
 * own.
 */
function ZoneRows({
  cells,
  lead,
}: {
  readonly cells: readonly ZoneRowCell[];
  readonly lead?: ReactNode;
}) {
  const rows = arrangeZoneRows(cells, { kind: 'step', roleOf: (cell) => cell.role });
  if (lead === undefined) {
    return (
      <div className="room-zone-rows">
        {rows.map((row) => (
          <ZoneRow key={rowKey(row)} row={row} unitClass={LEAD_UNIT_CLASS} />
        ))}
      </div>
    );
  }
  const [first, ...rest] = rows;
  return (
    <>
      <div className={`room-zone-lead ${WHOLE_UNIT_CLASS}`}>
        {lead}
        {first !== undefined && <ZoneRow row={first} unitClass={null} />}
      </div>
      {rest.length > 0 && (
        <div className="room-zone-rows">
          {rest.map((row) => (
            <ZoneRow key={rowKey(row)} row={row} unitClass={WHOLE_UNIT_CLASS} />
          ))}
        </div>
      )}
    </>
  );
}

function ZoneLookupKey({
  lookup,
  compactLabel,
  onPress,
}: {
  readonly lookup: RoomZoneLookupKey;
  readonly compactLabel: boolean;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  const reasonId = useId();
  const { state, look } = useZoneKeyState(lookup);
  const reason = blockedReason(state);
  return (
    <div className="room-zone-cell">
      <Button
        size="md"
        cell="dense"
        fullWidth
        variant="ghost"
        look={look}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={lookup.opensDialog ? 'dialog' : undefined}
        aria-label={lookup.accessibleLabel ?? undefined}
        data-testid={lookup.testID}
        data-slot={lookup.slot}
        onClick={() => onPress(lookup)}
      >
        {reason !== null ? (
          <InkIcon name="lock" />
        ) : lookup.drawing ? (
          <ActionArt name={lookup.drawing} />
        ) : (
          <IonIcon name={lookup.icon} />
        )}
        {compactLabel ? (
          <span className="room-zone-lookup-label">{lookup.label}</span>
        ) : (
          lookup.label
        )}
      </Button>
      {reason !== null && (
        <p id={reasonId} className="visually-hidden">
          {reason}
        </p>
      )}
    </div>
  );
}

/** The lookup bar: one row, a cell per lookup, under this step's keys and any interaction. */
function ZoneLookupBar({
  lookups,
  compact,
  onPress,
}: {
  readonly lookups: readonly RoomZoneLookupKey[];
  readonly compact: boolean;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  if (lookups.length === 0) return null;
  return (
    <div
      ref={trackPinnedEndRow}
      className={`room-zone-lookups ${PINNED_END_ROW_CLASS}`}
      data-compact={compact || undefined}
      data-testid={TESTIDS.roomActionZoneLookups}
    >
      {lookups.map((lookup) => (
        <ZoneLookupKey
          key={lookup.id}
          lookup={lookup}
          compactLabel={compact && lookups.length === 5}
          onPress={onPress}
        />
      ))}
    </div>
  );
}

/**
 * The kicker and title of a step's zone, with the role the step is shown as at the end of the
 * row. Without a portrait the heading renders exactly as it always has.
 */
function ZoneHead({
  scene,
  drawing,
  portrait,
  motion,
  unitClass,
  children,
}: {
  readonly scene?: RoomActionConfirmation['scene'];
  readonly drawing?: ActionDrawing;
  readonly portrait: RolePortraitImage | null;
  /** `result`: a step's result is announced; `submitting`: the answer is on its way. */
  readonly motion: 'enter' | 'result' | 'submitting';
  /** The heading's whole-unit class (scrollEdge.ts); `null` inside a larger unit. */
  readonly unitClass: string | null;
  readonly children: ReactNode;
}) {
  if (portrait === null && !drawing && !scene) return <>{children}</>;
  return (
    <div
      className={unitClass === null ? 'room-zone-head' : `room-zone-head ${unitClass}`}
      data-motion={motion}
      data-illustrated={drawing && !scene ? true : undefined}
      data-scene={scene ? true : undefined}
    >
      {scene && <InkWash className="room-zone-landscape" src={scene.landscape} />}
      {drawing && <ActionArt className="room-action-art" name={drawing} />}
      <div className="room-zone-head-text">{children}</div>
      {scene && <InkWash className="room-zone-emblem" src={scene.emblem} />}
      {portrait && (
        <span className="room-zone-portrait-slot">
          <RolePortrait
            image={portrait}
            size={drawing ? 'fill' : 'lg'}
            testId={TESTIDS.roomActionZonePortrait}
          />
        </span>
      )}
    </div>
  );
}

function SeatCue({ text }: { readonly text: string }) {
  return (
    <p className="room-zone-hint room-seat-cue">
      <ActionArt name="tap" />
      <span>{text}</span>
    </p>
  );
}

function ZoneSection({
  seats,
  section,
  heading,
  seatHint,
  isFollowing,
  onPress,
}: {
  readonly seats: RoomSeatDataSource;
  readonly section: RoomZoneSection;
  /**
   * A section after the zone's first (the host's beside a player's turn): its heading, its text and
   * its first row of keys are one whole unit, never a heading over keys past the zone's edge; its
   * units come after the information's records (scrollEdge.ts `fitWholeUnits`). The first
   * section's units are lead units.
   */
  readonly isFollowing: boolean;
  readonly heading: string | null;
  readonly seatHint: string | null;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  // In a following section the text lines belong to its lead block, not units of their own.
  const unitClass = isFollowing ? null : LEAD_UNIT_CLASS;
  const textClass = (base: string) => (unitClass === null ? base : `${base} ${unitClass}`);
  const text = (
    <>
      <ZoneHead
        drawing={section.illustration?.drawing}
        portrait={section.portrait}
        motion="enter"
        unitClass={unitClass}
      >
        {heading !== null && <p className="room-zone-kicker">{heading}</p>}
        {section.title !== null && (
          <PlacedHeading className="room-zone-title">{section.title}</PlacedHeading>
        )}
        {section.illustration && seatHint && <SeatCue text={seatHint} />}
        {section.illustration?.detail && (
          <p className="room-zone-hint">{section.illustration.detail}</p>
        )}
      </ZoneHead>
      {section.illustration?.subject && (
        <div className={textClass('room-action-target')}>
          {section.illustration.subject.drawing && (
            <ActionArt name={section.illustration.subject.drawing} className="room-key-art" />
          )}
          {section.illustration.subject.drawing ? (
            <>
              <span>{section.illustration.subject.label}</span>
              <strong>{formatSeat(section.illustration.subject.seat)}</strong>
              <bdi>{requireSeatPlayer(seats, section.illustration.subject.seat).displayName}</bdi>
            </>
          ) : (
            <>
              <IntelSubject
                seat={section.illustration.subject.seat}
                player={requireSeatPlayer(seats, section.illustration.subject.seat)}
              />
              <strong>{section.illustration.subject.label}</strong>
            </>
          )}
          {section.illustration.subject.reason && (
            <span className="room-target-reason">{section.illustration.subject.reason}</span>
          )}
        </div>
      )}
      {section.message !== null && (
        <p className={textClass('room-zone-message')}>
          <WholeTermsText text={section.message} />
        </p>
      )}
      {section.note !== null && (
        <p className={textClass('room-zone-hint')}>
          <WholeTermsText text={section.note} />
        </p>
      )}
      {!section.illustration && seatHint !== null && (
        <p className={textClass('room-zone-hint room-seat-guide')}>
          <ActionArt name="tap" />
          <span>
            <WholeTermsText text={seatHint} />
          </span>
        </p>
      )}
    </>
  );
  const cells = section.keys.map((key) => ({
    id: key.id,
    role: key.role,
    node: <ZoneKey zoneKey={key} onPress={onPress} />,
  }));
  return (
    <div
      className="room-zone-section"
      data-owner={section.owner}
      data-testid={section.owner === 'host' ? TESTIDS.roomHostTaskCard : undefined}
    >
      {isFollowing ? (
        <ZoneRows cells={cells} lead={text} />
      ) : (
        <>
          {text}
          {cells.length > 0 && <ZoneRows cells={cells} />}
        </>
      )}
    </div>
  );
}

function ZoneChoices({
  compact,
  seats,
  zone,
  onPress,
}: {
  readonly seats: RoomSeatDataSource;
  readonly zone: Extract<RoomActionZoneModel, { readonly kind: 'choices' }>;
  readonly compact: boolean;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  const hasBothOwners = zone.sections.length > 1;
  const hasRequiredKey = (section: RoomZoneSection) =>
    section.keys.some((key) => key.role === 'primary' || key.role === 'danger-entry');
  /** The viewer's turn, whether it is their own move or the one thing the host must do next. */
  const resolveHeading = (section: RoomZoneSection) => {
    if (section.owner === 'host') {
      return hasBothOwners ? '主持' : hasRequiredKey(section) ? '轮到你' : null;
    }
    return zone.seatHint !== null || hasRequiredKey(section) ? '轮到你' : null;
  };
  return (
    <>
      {zone.sections.map((section, index) => (
        <ZoneSection
          seats={seats}
          key={section.owner}
          section={section}
          isFollowing={index > 0}
          heading={compact ? null : resolveHeading(section)}
          seatHint={section.owner === 'player' ? zone.seatHint : null}
          onPress={onPress}
        />
      ))}
    </>
  );
}

/** Focuses the key that answers an interaction once it appears. */
function useAnswerFocus() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

function ZoneConfirm({
  interaction,
}: {
  readonly interaction: Extract<RoomZoneInteraction, { readonly kind: 'confirm' }>;
}) {
  const confirmRef = useAnswerFocus();
  const [isArmed, setIsArmed] = useState(false);
  const reportedMount = useRef(false);
  const reportedGuard = useRef(false);
  const checkpoint = useEffectEvent((stage: 'confirm' | 'armed') =>
    interaction.onCheckpoint?.(stage),
  );
  useEffect(() => {
    if (!reportedMount.current) {
      reportedMount.current = true;
      checkpoint('confirm');
    }
    const timer = setTimeout(() => {
      setIsArmed(true);
      checkpoint('armed');
    }, ZONE_CONFIRM_ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  const { confirmKey } = interaction;
  // A submit answer reads its look from its group; an open answer (a key's own confirmation,
  // whose press then runs the key) is always pressable.
  const submitPress = useSubmitKey(confirmKey.submit);
  const press = submitPress === null ? confirmKey.onClick : submitPress.onClick;
  const inlineHint = interaction.illustration && interaction.portrait && !interaction.scene;
  const consequence = interaction.scene?.consequence;
  const hint = interaction.body !== null && (
    <p
      className={inlineHint ? 'room-zone-hint' : `room-zone-hint ${LEAD_UNIT_CLASS}`}
      data-testid={TESTIDS.roomActionZonePromptMessage}
    >
      {consequence ? (
        <>
          <WholeTermsText text={consequence.lead} />
          <strong className="room-zone-consequence">
            <WholeTermsText text={consequence.emphasis} />
          </strong>
        </>
      ) : (
        <WholeTermsText text={interaction.body} />
      )}
    </p>
  );
  return (
    <>
      <ZoneHead
        unitClass={LEAD_UNIT_CLASS}
        scene={interaction.scene}
        drawing={interaction.illustration?.drawing}
        portrait={interaction.portrait}
        motion={submitPress?.look.busy === true ? 'submitting' : 'enter'}
      >
        {interaction.context !== null && <p className="room-zone-kicker">{interaction.context}</p>}
        <PlacedHeading className="room-zone-title" data-testid={TESTIDS.roomActionZonePromptTitle}>
          {interaction.title}
        </PlacedHeading>
        {inlineHint && hint}
      </ZoneHead>
      {!inlineHint && hint}
      {interaction.facts && (
        <div className={LEAD_UNIT_CLASS}>
          <ReadingRows rows={interaction.facts} testId={TESTIDS.promptFacts} />
        </div>
      )}
      <ZoneRows
        cells={[
          {
            id: 'cancel',
            role: 'secondary',
            node: (
              // 取消 withdraws the question whose answer the room's command submits: it freezes
              // with the question while a command runs, so a confirmed answer is never shown as
              // withdrawn.
              <DraftFieldset legend={interaction.title}>
                <Button
                  variant="secondary"
                  size="lg"
                  cell="regular"
                  fullWidth
                  onClick={interaction.onCancel}
                  data-testid={TESTIDS.roomActionZoneCancel}
                >
                  取消
                </Button>
              </DraftFieldset>
            ),
          },
          {
            id: 'confirm',
            role: 'primary',
            node: (
              <Button
                ref={confirmRef}
                size="lg"
                cell="regular"
                fullWidth
                variant={interaction.tone === 'danger' ? 'danger' : 'primary'}
                look={submitPress?.look}
                disabled={confirmKey.disabled}
                data-armed={isArmed}
                data-testid={TESTIDS.roomActionZoneConfirm}
                onClick={() => {
                  if (isArmed) press?.();
                  else if (!reportedGuard.current) {
                    reportedGuard.current = true;
                    interaction.onCheckpoint?.('guarded');
                  }
                }}
              >
                {interaction.confirmLabel}
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}

function ZoneNotice({
  interaction,
  seats,
}: {
  readonly seats: RoomSeatDataSource;
  readonly interaction: Extract<RoomZoneInteraction, { readonly kind: 'notice' }>;
}) {
  const acknowledgeRef = useAnswerFocus();
  const { recognition, verdict, abilityAvailable, illustration } = interaction;
  return (
    <>
      <ZoneHead
        unitClass={LEAD_UNIT_CLASS}
        drawing={abilityAvailable === undefined ? illustration?.drawing : 'book'}
        portrait={interaction.portrait}
        motion={interaction.isResult ? 'result' : 'enter'}
      >
        {interaction.portrait && <p className="room-zone-kicker">仅你可见</p>}
        <PlacedHeading className="room-zone-title" data-testid={TESTIDS.roomActionZonePromptTitle}>
          {interaction.title}
        </PlacedHeading>
        {!recognition && !verdict && abilityAvailable === undefined && (
          <p className="room-zone-notice-text" data-testid={TESTIDS.roomActionZonePromptMessage}>
            <WholeTermsText text={interaction.text} />
          </p>
        )}
      </ZoneHead>
      {(recognition || verdict || abilityAvailable !== undefined) && (
        <div
          className={`room-zone-notice-text ${LEAD_UNIT_CLASS}`}
          data-testid={TESTIDS.roomActionZonePromptMessage}
        >
          {recognition && (
            <RecognitionList
              recognition={recognition}
              seats={seats}
              uncertainPair={illustration?.uncertainPair}
            />
          )}
          {verdict && (
            <IntelVerdict player={requireSeatPlayer(seats, verdict.seat)} verdict={verdict} />
          )}
          {abilityAvailable !== undefined && (
            <AbilityStatus available={abilityAvailable} text={interaction.text} />
          )}
        </div>
      )}
      <Button
        ref={acknowledgeRef}
        size="lg"
        fullWidth
        {...interaction.acknowledgeKey}
        data-testid={TESTIDS.roomActionZoneAcknowledge}
      >
        知道了
      </Button>
    </>
  );
}

function ZoneSelecting({
  interaction,
}: {
  readonly interaction: Extract<RoomZoneInteraction, { readonly kind: 'selecting' }>;
}) {
  const { onCancel } = interaction;
  return (
    <>
      <ZoneHead
        drawing={interaction.illustration?.drawing}
        unitClass={LEAD_UNIT_CLASS}
        portrait={interaction.portrait}
        motion="enter"
      >
        {interaction.context !== null && <p className="room-zone-kicker">{interaction.context}</p>}
        <PlacedHeading className="room-zone-title">{interaction.title}</PlacedHeading>
        {interaction.illustration?.seatInstruction && (
          <SeatCue text={interaction.illustration.seatInstruction} />
        )}
      </ZoneHead>
      <ZoneRows
        cells={[
          ...(onCancel === null
            ? []
            : [
                {
                  id: 'cancel',
                  role: 'secondary' as const,
                  node: (
                    <Button
                      variant="secondary"
                      size="lg"
                      cell="regular"
                      fullWidth
                      data-testid={TESTIDS.roomActionZoneCancel}
                      onClick={onCancel}
                    >
                      取消
                    </Button>
                  ),
                },
              ]),
          {
            id: 'confirm',
            role: 'primary',
            node: (
              <Button
                size="lg"
                cell="regular"
                fullWidth
                aria-disabled={interaction.canConfirm ? undefined : true}
                data-testid={TESTIDS.roomActionZoneConfirm}
                onClick={() => {
                  if (interaction.canConfirm) interaction.onConfirm();
                }}
              >
                {interaction.confirmLabel}
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}

function ZoneInteraction({
  interaction,
  seats,
}: {
  readonly interaction: RoomZoneInteraction;
  readonly seats: RoomSeatDataSource;
}) {
  switch (interaction.kind) {
    case 'confirm':
      // A new question is a new key: it re-arms and takes focus again.
      return (
        <ZoneConfirm
          key={interaction.openingKey ?? `${interaction.context}:${interaction.title}`}
          interaction={interaction}
        />
      );
    case 'notice':
      return (
        <ZoneNotice
          key={`${interaction.title}:${interaction.text}`}
          interaction={interaction}
          seats={seats}
        />
      );
    case 'selecting':
      return <ZoneSelecting interaction={interaction} />;
  }
}

export type RoomWaitingMessage = string | { readonly heading: string; readonly message: string };

/** Renders the projected zone; nothing at all while the game asks nothing of the viewer. */
export function RoomActionZone({
  waitingMessage,
  compact = false,
  tasks,
  seats,
  zone,
  onKeyPress,
  placement,
}: {
  readonly tasks?: readonly RoomInteractionTask[];
  readonly seats: RoomSeatDataSource;
  readonly zone: RoomActionZoneModel;
  readonly waitingMessage?: RoomWaitingMessage | null;
  readonly compact?: boolean;
  readonly onKeyPress: (key: RoomZonePressable) => void;
  /**
   * `dock`: a sheet across the bottom of the column room. `side`: a card at the foot of the split
   * room's side column. The keys and their standing are the same in both.
   */
  readonly placement: 'dock' | 'side';
}) {
  const entries =
    zone.kind === 'absent'
      ? []
      : [
          ...zone.lookups,
          ...(zone.kind === 'choices' ? zone.sections.flatMap((section) => section.keys) : []),
        ];
  useMountedTasks(
    tasks?.filter(
      (task) =>
        entries.some((key) => task.zoneIds.includes(key.id)) ||
        (task.entry === 'step' &&
          (zone.kind === 'interaction' || (zone.kind === 'choices' && zone.seatHint !== null))),
    ),
  );
  if (zone.kind === 'absent') return null;
  return (
    <div
      // A shadow over each edge with more beyond it; with a lookup bar, the bar's own shadow
      // marks the content below it (pinnedEndRow.css).
      className={`room-action-zone ${SHADOW_SCROLLER_CLASS}`}
      data-pinned-end-scroller
      data-placement={placement}
      role="group"
      aria-label="你的行动"
      aria-live="polite"
      data-zone-state={zone.kind === 'choices' ? 'choices' : zone.interaction.kind}
      data-scene-tone={
        zone.kind === 'interaction' && zone.interaction.kind === 'confirm' && zone.interaction.scene
          ? zone.interaction.tone
          : undefined
      }
      data-testid={TESTIDS.roomActionZone}
    >
      {zone.kind === 'choices' ? (
        <ZoneChoices compact={compact} zone={zone} onPress={onKeyPress} seats={seats} />
      ) : (
        <ZoneInteraction interaction={zone.interaction} seats={seats} />
      )}
      {waitingMessage && zone.kind === 'choices' && (
        <div
          className="room-zone-wait"
          data-headed={typeof waitingMessage === 'string' ? undefined : true}
        >
          <ActionArt name="sand" className="room-key-art" />
          {typeof waitingMessage === 'string' ? (
            waitingMessage
          ) : (
            <div>
              <small>{waitingMessage.heading}</small>
              <strong>{waitingMessage.message}</strong>
            </div>
          )}
        </div>
      )}
      <ZoneLookupBar compact={compact} lookups={zone.lookups} onPress={onKeyPress} />
    </div>
  );
}
