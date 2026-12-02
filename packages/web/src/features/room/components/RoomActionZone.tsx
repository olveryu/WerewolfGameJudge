/**
 * The action zone: the docked area that exists only while the game has something for the viewer
 * to do, and turns into the confirmation or the private notice in place
 * (docs/room-action-zone-design.md §4.4).
 */
import './RoomActionZone.css';

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { IonIcon } from '@/components/icons/IonIcon';
import { Pressable } from '@/components/Pressable';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import { ACTION_UNAVAILABLE_FALLBACK_REASON } from '@/features/room/model/RoomAction';
import type {
  RoomActionZoneModel,
  RoomZoneInteraction,
  RoomZoneKey,
  RoomZoneSection,
} from '@/features/room/model/RoomActionZone';
import { reportRoomActionZoneReach } from '@/features/room/model/roomActionZoneReach';
import { TESTIDS } from '@/testids';

/** A confirm key ignores presses this long after it appears, so a double tap cannot submit. */
export const ZONE_CONFIRM_ARM_DELAY_MS = 400;

const KEY_VARIANTS = { primary: 'primary', secondary: 'secondary', danger: 'danger' } as const;
/** A notice no longer than this reads as a headline; a longer one reads as body text. */
const NOTICE_HEADLINE_MAX_LENGTH = 20;

function ZoneKey({
  zoneKey,
  isWide,
  onPress,
}: {
  readonly zoneKey: RoomZoneKey;
  readonly isWide: boolean;
  readonly onPress: (key: RoomZoneKey) => void;
}) {
  const reasonId = useId();
  const { state } = zoneKey;
  // The reason is read out with the key; sighted players get it in a notice when they press it.
  const reason =
    state.kind === 'blocked' ? (state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON) : null;
  return (
    <div className="room-zone-key" data-wide={isWide}>
      <Button
        size="lg"
        fullWidth
        variant={KEY_VARIANTS[zoneKey.role]}
        loading={state.kind === 'busy'}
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
    <div className="room-zone-head" data-motion={motion}>
      <div className="room-zone-head-text">{children}</div>
      <span className="room-zone-portrait-slot">
        <RolePortrait
          image={portrait}
          size="lg"
          loading="eager"
          testId={TESTIDS.roomActionZonePortrait}
        />
      </span>
    </div>
  );
}

function ZoneHostSteps({ steps }: { readonly steps: NonNullable<RoomZoneSection['steps']> }) {
  return (
    <ol className="room-zone-steps">
      {steps.map((step, index) => (
        <li className="room-zone-step-item" key={step.key}>
          {index > 0 && (
            <span className="room-zone-step-separator" aria-hidden>
              →
            </span>
          )}
          <Pressable
            data-testid={step.testID}
            disabled={step.onPress === undefined}
            onClick={step.onPress}
          >
            <span className="room-zone-step" data-state={step.state}>
              {step.label}
            </span>
          </Pressable>
        </li>
      ))}
    </ol>
  );
}

function ZoneSection({
  section,
  heading,
  seatHint,
  onPress,
}: {
  readonly section: RoomZoneSection;
  readonly heading: string | null;
  readonly seatHint: string | null;
  readonly onPress: (key: RoomZoneKey) => void;
}) {
  const secondaryCount = section.keys.filter((key) => key.role === 'secondary').length;
  return (
    <div
      className="room-zone-section"
      data-owner={section.owner}
      data-testid={section.owner === 'host' ? TESTIDS.roomHostTaskCard : undefined}
    >
      <ZoneHead portrait={section.portrait} motion="enter">
        {heading !== null && <p className="room-zone-kicker">{heading}</p>}
        {section.title !== null && <h2 className="room-zone-title">{section.title}</h2>}
      </ZoneHead>
      {section.steps !== null && <ZoneHostSteps steps={section.steps} />}
      {section.message !== null && <p className="room-zone-message">{section.message}</p>}
      {section.note !== null && <p className="room-zone-hint">{section.note}</p>}
      {seatHint !== null && <p className="room-zone-hint">{seatHint}</p>}
      {section.keys.length > 0 && (
        <div className="room-zone-keys">
          {section.keys.map((key) => (
            <ZoneKey
              key={key.id}
              zoneKey={key}
              isWide={key.role !== 'secondary' || secondaryCount < 2}
              onPress={onPress}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ZoneChoices({
  zone,
  onPress,
}: {
  readonly zone: Extract<RoomActionZoneModel, { readonly kind: 'choices' }>;
  readonly onPress: (key: RoomZoneKey) => void;
}) {
  const hasBothOwners = zone.sections.length > 1;
  const hasRequiredKey = (section: RoomZoneSection) =>
    section.keys.some((key) => key.role !== 'secondary');
  /** The viewer's turn, whether it is their own move or the one thing the host must do next. */
  const resolveHeading = (section: RoomZoneSection) => {
    if (section.owner === 'host') {
      return hasBothOwners ? '主持' : hasRequiredKey(section) ? '轮到你' : null;
    }
    return zone.seatHint !== null || hasRequiredKey(section) ? '轮到你' : null;
  };
  return (
    <>
      {zone.sections.map((section) => (
        <ZoneSection
          key={section.owner}
          section={section}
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
  return (
    <>
      <ZoneHead
        portrait={interaction.portrait}
        motion={interaction.isSubmitting ? 'submitting' : 'enter'}
      >
        {interaction.context !== null && <p className="room-zone-kicker">{interaction.context}</p>}
        <h2 className="room-zone-title" data-testid={TESTIDS.roomActionZonePromptTitle}>
          {interaction.title}
        </h2>
      </ZoneHead>
      {interaction.body !== null && (
        <p className="room-zone-hint" data-testid={TESTIDS.roomActionZonePromptMessage}>
          {interaction.body}
        </p>
      )}
      <div className="room-zone-answer-row">
        <Button
          variant="secondary"
          size="lg"
          disabled={interaction.isSubmitting}
          data-testid={TESTIDS.roomActionZoneCancel}
          onClick={interaction.onCancel}
        >
          取消
        </Button>
        <Button
          ref={confirmRef}
          size="lg"
          variant={interaction.tone === 'danger' ? 'danger' : 'primary'}
          loading={interaction.isSubmitting}
          data-armed={isArmed}
          data-testid={TESTIDS.roomActionZoneConfirm}
          onClick={() => {
            if (isArmed) interaction.onConfirm();
          }}
        >
          {interaction.confirmLabel}
        </Button>
      </div>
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
          <h2 className="room-zone-title" data-testid={TESTIDS.roomActionZonePromptMessage}>
            {interaction.text}
          </h2>
        ) : (
          <p className="room-zone-notice-text" data-testid={TESTIDS.roomActionZonePromptMessage}>
            {interaction.text}
          </p>
        )}
      </ZoneHead>
      <Button
        ref={acknowledgeRef}
        size="lg"
        fullWidth
        loading={interaction.isSubmitting}
        data-testid={TESTIDS.roomActionZoneAcknowledge}
        onClick={interaction.onAcknowledge}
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
        <h2 className="room-zone-title">{interaction.title}</h2>
      </ZoneHead>
      <div className="room-zone-answer-row" data-single={onCancel === null}>
        {onCancel !== null && (
          <Button
            variant="secondary"
            size="lg"
            data-testid={TESTIDS.roomActionZoneCancel}
            onClick={onCancel}
          >
            取消
          </Button>
        )}
        <Button
          size="lg"
          aria-disabled={interaction.canConfirm ? undefined : true}
          data-testid={TESTIDS.roomActionZoneConfirm}
          onClick={() => {
            if (interaction.canConfirm) interaction.onConfirm();
          }}
        >
          {interaction.confirmLabel}
        </Button>
      </div>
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
}: {
  readonly zone: RoomActionZoneModel;
  readonly onKeyPress: (key: RoomZoneKey) => void;
}) {
  if (zone.kind === 'absent') return null;
  return <ZoneFrame zone={zone} onKeyPress={onKeyPress} />;
}

/** The zone on screen. It reports its height so floating UI can stay clear of its keys. */
function ZoneFrame({
  zone,
  onKeyPress,
}: {
  readonly zone: Exclude<RoomActionZoneModel, { readonly kind: 'absent' }>;
  readonly onKeyPress: (key: RoomZoneKey) => void;
}) {
  const frame = useRef<HTMLElement>(null);
  // The height follows the content, so it is read after every render and on a viewport resize.
  useLayoutEffect(() => {
    const measure = () =>
      reportRoomActionZoneReach(frame.current?.getBoundingClientRect().height ?? 0);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });
  useEffect(() => () => reportRoomActionZoneReach(0), []);
  return (
    <section
      ref={frame}
      className="room-action-zone"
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
    </section>
  );
}
