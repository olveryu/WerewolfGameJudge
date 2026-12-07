import { type KeyGroup, resolveSubmitKey } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';

import { COMMAND_IN_FLIGHT_REASON, type RoomActionState, type RoomKeyPress } from './RoomAction';

/** A room submit key's drawn state for a busy or held look (keyPress.ts table); idle is ready. */
const SUBMIT_KEY_STATES: ReadonlyMap<KeyLook, RoomActionState> = new Map([
  [KeyLook.busy, { kind: 'busy' }],
  [KeyLook.held, { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON }],
]);

/**
 * Resolves a room key against the room's key group: an open key is ready, a blocked key keeps its
 * reason, and a submit key takes its look from the one table (busy: its own command runs; held:
 * another does, blocked with the in-flight reason; idle: ready, pressing it starts its command).
 * Where a room key's look from the room group is turned into its drawn state: its callers are the
 * room's renderers (`RoomActionZone`, `RoomMenuSheet`, `RoomShell`, `useRoomActionZone`), with the
 * group read from `RoomShell`'s provider. A step key's wait for a durable command still unanswered
 * by the server (`useStepInteraction` `hasPendingDurable`) is that step's own blocked reason, not
 * the group's.
 */
export function resolveRoomKeyState(commands: KeyGroup, press: RoomKeyPress): RoomActionState {
  switch (press.kind) {
    case 'open':
      return { kind: 'ready', onPress: press.onPress };
    case 'blocked':
      return press;
    case 'submit': {
      const key = resolveSubmitKey(commands, press.submit);
      const { onClick } = key;
      if (onClick === undefined) {
        throw new Error(`[FAIL-FAST] room submit key "${press.submit.label}" has no press`);
      }
      return SUBMIT_KEY_STATES.get(key.look) ?? { kind: 'ready', onPress: onClick };
    }
  }
}
