/**
 * The action zone: the docked area that exists only while the game has something for the viewer
 * to do, and turns into the confirmation or the private notice in place
 * (docs/room-action-zone-design.md §4.4).
 */
import './RoomActionZone.css';

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IonIcon } from '@/components/icons/IonIcon';
import { useKeyGroupContext, useSubmitKey } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { PINNED_END_ROW_CLASS, trackPinnedEndRow } from '@/components/pinnedEndRow';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { SHADOW_SCROLLER_CLASS, WHOLE_UNIT_CLASS } from '@/components/scrollEdge';
import { PlacedHeading } from '@/components/SectionHeading';
import { WholeTermsText } from '@/components/WholeTermsText';
import {
  ACTION_UNAVAILABLE_FALLBACK_REASON,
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
import { TESTIDS } from '@/testids';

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
/** A notice no longer than this reads as a headline; a longer one reads as body text. */
const NOTICE_HEADLINE_MAX_LENGTH = 20;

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
        {reason !== null && <IonIcon name="lock-closed-outline" />}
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

/** One row of cells; `isUnit` when the row shows whole or not at all on its own (scrollEdge). */
function ZoneRow({
  row,
  isUnit,
}: {
  readonly row: readonly ZoneRowCell[];
  readonly isUnit: boolean;
}) {
  return (
    <div className={isUnit ? `room-zone-row ${WHOLE_UNIT_CLASS}` : 'room-zone-row'}>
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
 * row shows whole or not at all at the zone's edge. With a `lead` (a following section's heading
 * and text), the lead and the first row are one whole block, so a heading never stands over keys
 * tucked away below it; the other rows stay whole on their own.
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
          <ZoneRow key={rowKey(row)} row={row} isUnit />
        ))}
      </div>
    );
  }
  const [first, ...rest] = rows;
  return (
    <>
      <div className={`room-zone-lead ${WHOLE_UNIT_CLASS}`}>
        {lead}
        {first !== undefined && <ZoneRow row={first} isUnit={false} />}
      </div>
      {rest.length > 0 && (
        <div className="room-zone-rows">
          {rest.map((row) => (
            <ZoneRow key={rowKey(row)} row={row} isUnit />
          ))}
        </div>
      )}
    </>
  );
}

function ZoneLookupKey({
  lookup,
  onPress,
}: {
  readonly lookup: RoomZoneLookupKey;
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
        <IonIcon name={reason === null ? lookup.icon : 'lock-closed-outline'} />
        {lookup.label}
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
  onPress,
}: {
  readonly lookups: readonly RoomZoneLookupKey[];
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  if (lookups.length === 0) return null;
  return (
    <div
      ref={trackPinnedEndRow}
      className={`room-zone-lookups ${PINNED_END_ROW_CLASS}`}
      data-testid={TESTIDS.roomActionZoneLookups}
    >
      {lookups.map((lookup) => (
        <ZoneLookupKey key={lookup.id} lookup={lookup} onPress={onPress} />
      ))}
    </div>
  );
}

/**
 * The kicker and title of a step's zone, with the role the step is shown as at the end of the
 * row. Without a portrait the heading renders exactly as it always has.
 */
function ZoneHead({
  portrait,
  motion,
  children,
}: {
  readonly portrait: RolePortraitImage | null;
  /** `result`: a step's result is announced; `submitting`: the answer is on its way. */
  readonly motion: 'enter' | 'result' | 'submitting';
  readonly children: ReactNode;
}) {
  if (portrait === null) return <>{children}</>;
  return (
    <div className={`room-zone-head ${WHOLE_UNIT_CLASS}`} data-motion={motion}>
      <div className="room-zone-head-text">{children}</div>
      <span className="room-zone-portrait-slot">
        <RolePortrait image={portrait} size="lg" testId={TESTIDS.roomActionZonePortrait} />
      </span>
    </div>
  );
}

function ZoneSection({
  section,
  heading,
  seatHint,
  isFollowing,
  onPress,
}: {
  readonly section: RoomZoneSection;
  /**
   * A section after the zone's first (the host's beside a player's turn): its heading, its text and
   * its first row of keys tuck under the zone's edge as one block, never leaving the heading over
   * keys hidden below it (scrollEdge.css).
   */
  readonly isFollowing: boolean;
  readonly heading: string | null;
  readonly seatHint: string | null;
  readonly onPress: (key: RoomZonePressable) => void;
}) {
  // In a following section the text lines belong to its lead block, not units of their own.
  const textClass = (base: string) => (isFollowing ? base : `${base} ${WHOLE_UNIT_CLASS}`);
  const text = (
    <>
      <ZoneHead portrait={section.portrait} motion="enter">
        {heading !== null && <p className="room-zone-kicker">{heading}</p>}
        {section.title !== null && (
          <PlacedHeading className="room-zone-title">{section.title}</PlacedHeading>
        )}
      </ZoneHead>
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
      {seatHint !== null && (
        <p className={textClass('room-zone-hint')}>
          <WholeTermsText text={seatHint} />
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
  zone,
  onPress,
}: {
  readonly zone: Extract<RoomActionZoneModel, { readonly kind: 'choices' }>;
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
          key={section.owner}
          section={section}
          isFollowing={index > 0}
          heading={resolveHeading(section)}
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
  useEffect(() => {
    const timer = setTimeout(() => setIsArmed(true), ZONE_CONFIRM_ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  const { confirmKey } = interaction;
  // A submit answer reads its look from its group; an open answer (a key's own confirmation,
  // whose press then runs the key) is always pressable.
  const submitPress = useSubmitKey(confirmKey.submit);
  const press = submitPress === null ? confirmKey.onClick : submitPress.onClick;
  return (
    <>
      <ZoneHead
        portrait={interaction.portrait}
        motion={submitPress?.look.busy === true ? 'submitting' : 'enter'}
      >
        {interaction.context !== null && <p className="room-zone-kicker">{interaction.context}</p>}
        <PlacedHeading className="room-zone-title" data-testid={TESTIDS.roomActionZonePromptTitle}>
          {interaction.title}
        </PlacedHeading>
      </ZoneHead>
      {interaction.body !== null && (
        <p
          className={`room-zone-hint ${WHOLE_UNIT_CLASS}`}
          data-testid={TESTIDS.roomActionZonePromptMessage}
        >
          <WholeTermsText text={interaction.body} />
        </p>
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
}: {
  readonly interaction: Extract<RoomZoneInteraction, { readonly kind: 'notice' }>;
}) {
  const acknowledgeRef = useAnswerFocus();
  const isHeadline =
    interaction.text.length <= NOTICE_HEADLINE_MAX_LENGTH && !interaction.text.includes('\n');
  return (
    <>
      <ZoneHead portrait={interaction.portrait} motion={interaction.isResult ? 'result' : 'enter'}>
        <p className="room-zone-kicker" data-testid={TESTIDS.roomActionZonePromptTitle}>
          {interaction.title}
        </p>
        {isHeadline ? (
          <PlacedHeading
            className="room-zone-title"
            data-testid={TESTIDS.roomActionZonePromptMessage}
          >
            <WholeTermsText text={interaction.text} />
          </PlacedHeading>
        ) : (
          <p className="room-zone-notice-text" data-testid={TESTIDS.roomActionZonePromptMessage}>
            <WholeTermsText text={interaction.text} />
          </p>
        )}
      </ZoneHead>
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
      <ZoneHead portrait={interaction.portrait} motion="enter">
        {interaction.context !== null && <p className="room-zone-kicker">{interaction.context}</p>}
        <PlacedHeading className="room-zone-title">{interaction.title}</PlacedHeading>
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

function ZoneInteraction({ interaction }: { readonly interaction: RoomZoneInteraction }) {
  switch (interaction.kind) {
    case 'confirm':
      // A new question is a new key: it re-arms and takes focus again.
      return (
        <ZoneConfirm
          key={`${interaction.context}:${interaction.title}`}
          interaction={interaction}
        />
      );
    case 'notice':
      return (
        <ZoneNotice key={`${interaction.title}:${interaction.text}`} interaction={interaction} />
      );
    case 'selecting':
      return <ZoneSelecting interaction={interaction} />;
  }
}

/** Renders the projected zone; nothing at all while the game asks nothing of the viewer. */
export function RoomActionZone({
  zone,
  onKeyPress,
  placement,
}: {
  readonly zone: RoomActionZoneModel;
  readonly onKeyPress: (key: RoomZonePressable) => void;
  /**
   * `dock`: a sheet across the bottom of the column room. `side`: a card at the foot of the split
   * room's side column (theme/windowClass.ts). The keys and their standing are the same in both.
   */
  readonly placement: 'dock' | 'side';
}) {
  if (zone.kind === 'absent') return null;
  return (
    <div
      // With a lookup bar, the bar's own shadow marks the content below it (pinnedEndRow.css);
      // without one, the zone's bottom edge takes the shadow.
      className={
        zone.lookups.length === 0 ? `room-action-zone ${SHADOW_SCROLLER_CLASS}` : 'room-action-zone'
      }
      data-pinned-end-scroller
      data-placement={placement}
      role="group"
      aria-label="你的行动"
      aria-live="polite"
      data-zone-state={zone.kind === 'choices' ? 'choices' : zone.interaction.kind}
      data-testid={TESTIDS.roomActionZone}
    >
      {zone.kind === 'choices' ? (
        <ZoneChoices zone={zone} onPress={onKeyPress} />
      ) : (
        <ZoneInteraction interaction={zone.interaction} />
      )}
      <ZoneLookupBar lookups={zone.lookups} onPress={onKeyPress} />
    </div>
  );
}
