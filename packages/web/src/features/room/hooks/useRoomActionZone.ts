/** The zone's own state: which key with a declared confirmation is being confirmed in place. */
import { useState } from 'react';

import { showNoticeToast } from '@/utils/alertPresets';

import { ACTION_UNAVAILABLE_FALLBACK_REASON } from '../model/RoomAction';
import type { RoomActionZoneModel, RoomZoneKey } from '../model/RoomActionZone';

const DEFAULT_CONFIRM_LABEL = '确定';
const BLOCKED_KEY_NOTICE_TITLE = '暂不可操作';

function findReadyKey(zone: RoomActionZoneModel, keyId: string | null): RoomZoneKey | null {
  if (zone.kind !== 'choices' || keyId === null) return null;
  const key = zone.sections
    .flatMap((section) => section.keys)
    .find((candidate) => candidate.id === keyId);
  return key !== undefined && key.state.kind === 'ready' && key.confirmation !== null ? key : null;
}

/**
 * Presents a key's declared confirmation in place. The confirmation ends by itself when its key
 * leaves the zone or stops being available, so it can never confirm an action of an earlier state.
 * Pressing a blocked key answers with its reason in a notice toast.
 */
export function useRoomActionZone(zone: RoomActionZoneModel): {
  readonly zone: RoomActionZoneModel;
  readonly pressKey: (key: RoomZoneKey) => void;
} {
  const [confirmingKeyId, setConfirmingKeyId] = useState<string | null>(null);
  const confirming = findReadyKey(zone, confirmingKeyId);
  if (confirmingKeyId !== null && confirming === null) setConfirmingKeyId(null);
  const pressKey = (key: RoomZoneKey) => {
    if (key.state.kind === 'blocked') {
      showNoticeToast(
        BLOCKED_KEY_NOTICE_TITLE,
        key.state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON,
      );
      return;
    }
    if (key.state.kind !== 'ready') return;
    if (key.confirmation === null) key.state.onPress();
    else setConfirmingKeyId(key.id);
  };
  if (
    confirming === null ||
    confirming.confirmation === null ||
    confirming.state.kind !== 'ready'
  ) {
    return { zone, pressKey };
  }
  const { confirmation, state, label } = confirming;
  const tone = confirmation.tone ?? 'default';
  return {
    pressKey,
    zone: {
      kind: 'interaction',
      interaction: {
        kind: 'confirm',
        // A key's confirmation is not a role's step, even when a host key is pressed at night.
        portrait: null,
        context: null,
        title: confirmation.title.endsWith('？') ? confirmation.title : `${confirmation.title}？`,
        body: confirmation.body ?? null,
        tone,
        confirmLabel:
          confirmation.confirmLabel ?? (tone === 'danger' ? label : DEFAULT_CONFIRM_LABEL),
        // The key's own press runs once the question closes; the key then shows its own state.
        confirmKey: {
          loading: false,
          disabled: false,
          onClick: () => {
            setConfirmingKeyId(null);
            state.onPress();
          },
        },
        onCancel: () => setConfirmingKeyId(null),
      },
    },
  };
}
