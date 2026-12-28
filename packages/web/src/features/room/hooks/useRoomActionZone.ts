/** The zone's own state: which key with a declared confirmation is being confirmed in place. */
import { useState } from 'react';

import type { KeyGroup } from '@/components/keyGroup';
import { showNoticeToast } from '@/utils/alertPresets';

import { ACTION_UNAVAILABLE_FALLBACK_REASON } from '../model/RoomAction';
import type { RoomActionZoneModel, RoomZonePressable } from '../model/RoomActionZone';
import { resolveRoomKeyState } from '../model/roomKeyState';
import type { RoomInteractionTask } from '../model/RoomShellModel';
import { usePickerLifetime } from './usePickerLifetime';

const DEFAULT_CONFIRM_LABEL = '确定';
const BLOCKED_KEY_NOTICE_TITLE = '暂不可操作';

function findReadyKey(
  zone: RoomActionZoneModel,
  commands: KeyGroup,
  keyId: string | null,
): RoomZonePressable | null {
  if (zone.kind === 'absent' || keyId === null) return null;
  // While an interaction holds this step's tier, the lookup bar stays pressable (查看身份 mid-pick).
  const keys: readonly RoomZonePressable[] =
    zone.kind === 'choices'
      ? [...zone.sections.flatMap((section) => section.keys), ...zone.lookups]
      : zone.lookups;
  const key = keys.find((candidate) => candidate.id === keyId);
  return key !== undefined &&
    key.confirmation !== null &&
    resolveRoomKeyState(commands, key.press).kind === 'ready'
    ? key
    : null;
}

/**
 * Presents a key's declared confirmation in place, in this step's tier; the lookup bar stays. The
 * confirmation ends when its key leaves the zone, becomes unavailable or changes its subject,
 * so an earlier question cannot confirm a different action.
 * Pressing a blocked key answers with its reason in a notice toast. `commands` is the room's key
 * group (`RoomShell`'s provider): every key's state is read from it here, at press time.
 */
export function useRoomActionZone(
  zone: RoomActionZoneModel,
  commands: KeyGroup,
  tasks: readonly RoomInteractionTask[] = [],
  viewerScope = '',
): {
  readonly zone: RoomActionZoneModel;
  readonly pressKey: (key: RoomZonePressable) => void;
} {
  const ownerOf = (id: string) => tasks.find((task) => task.zoneIds.includes(id));
  const scopeOf = (id: string) => JSON.stringify([viewerScope, ownerOf(id)?.scope]);
  const { isCurrentPicker: isCurrentTask } = usePickerLifetime(viewerScope);
  const [question, setQuestion] = useState<{
    scope: string;
    id: string;
    subject: string | undefined;
  } | null>(null);
  const pending = findReadyKey(
    zone,
    commands,
    question && question.scope === scopeOf(question.id) ? question.id : null,
  );
  const confirming = pending?.confirmation?.subject === question?.subject ? pending : null;
  if (question !== null && confirming === null) setQuestion(null);
  const { openingKey, isCurrentPicker } = usePickerLifetime(
    confirming === null
      ? null
      : JSON.stringify([question?.scope, confirming.id, question?.subject]),
  );
  const pressKey = (key: RoomZonePressable) => {
    if (!isCurrentTask()) return;
    const state = resolveRoomKeyState(commands, key.press);
    if (state.kind === 'blocked') {
      showNoticeToast(BLOCKED_KEY_NOTICE_TITLE, state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON);
      return;
    }
    if (state.kind !== 'ready') return;
    const owner = ownerOf(key.id);
    if (owner && !(key.press.kind === 'open' ? owner.isViewCurrent() : owner.isCurrent())) {
      showNoticeToast(BLOCKED_KEY_NOTICE_TITLE, ACTION_UNAVAILABLE_FALLBACK_REASON);
      return;
    }
    if (key.confirmation === null) state.onPress();
    else setQuestion({ scope: scopeOf(key.id), id: key.id, subject: key.confirmation.subject });
  };
  const confirmingState =
    confirming === null ? null : resolveRoomKeyState(commands, confirming.press);
  if (
    zone.kind === 'absent' ||
    confirming === null ||
    confirming.confirmation === null ||
    confirmingState?.kind !== 'ready'
  ) {
    if (zone.kind !== 'interaction' || zone.interaction.kind !== 'confirm')
      return { zone, pressKey };
    const { interaction } = zone;
    const owners = tasks.filter((candidate) =>
      interaction.ownerCommand
        ? candidate.commands.includes(interaction.ownerCommand)
        : candidate.entry === 'seat' || candidate.entry === 'step',
    );
    if (owners.length > 1) throw new Error('[FAIL-FAST] Ambiguous room confirmation');
    const task = owners[0];
    return {
      zone: {
        ...zone,
        interaction: {
          ...interaction,
          openingKey: JSON.stringify([viewerScope, task?.scope, interaction.openingKey]),
          onCheckpoint: task?.report,
          confirmKey:
            task && !(interaction.localView ? task.canView : task.canSelect)
              ? { ...interaction.confirmKey, disabled: true }
              : interaction.confirmKey,
        },
      },
      pressKey,
    };
  }
  const { confirmation, label } = confirming;
  const drawing = confirmation.scene?.drawing ?? confirming.drawing;
  const task = ownerOf(confirming.id);
  const state = confirmingState;
  const tone = confirmation.tone ?? 'default';
  return {
    pressKey,
    zone: {
      kind: 'interaction',
      lookups: zone.lookups,
      interaction: {
        kind: 'confirm',
        openingKey: `zone:${openingKey}`,
        onCheckpoint: task?.report,
        illustration: drawing ? { drawing } : undefined,
        // A key's confirmation is not a role's step, even when a host key is pressed at night.
        portrait: null,
        scene: confirmation.scene,
        context: confirmation.scene?.context ?? null,
        title: confirmation.title.endsWith('？') ? confirmation.title : `${confirmation.title}？`,
        body: confirmation.body ?? null,
        facts: confirmation.facts,
        tone,
        confirmLabel:
          confirmation.confirmLabel ?? (tone === 'danger' ? label : DEFAULT_CONFIRM_LABEL),
        // The key's own press runs once the question closes; the key then shows its own state.
        confirmKey: {
          disabled: task && !task.canSelect,
          onClick: () => {
            if (!isCurrentPicker() || (task && !task.isCurrent())) return;
            setQuestion(null);
            state.onPress();
          },
        },
        onCancel: () => {
          if (isCurrentPicker()) setQuestion(null);
        },
      },
    },
  };
}
