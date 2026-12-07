/** Key groups for tests: a group with a fixed flight, and a room key resolved against it. */

import type { ReactNode } from 'react';

import { type KeyGroup, keyGroupOf, KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight, type KeySpec } from '@/components/keyPress';
import type { RoomActionState, RoomKeyPress } from '@/features/room/model/RoomAction';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';

/**
 * A group frozen at `flight`: a press starts its key's work at once, and the flight does not move
 * — a test that needs it to move renders the real owner instead.
 */
export function testKeyGroup(
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
  scope = '测试',
): KeyGroup {
  return keyGroupOf({ scope, flight, running: () => null, start: () => undefined });
}

interface PressedRoomKey {
  readonly press: RoomKeyPress;
}

/** How a room key is drawn under `flight` (the room's one table, `resolveRoomKeyState`). */
export function roomKeyState(action: PressedRoomKey, flight?: KeyGroupFlight): RoomActionState;
export function roomKeyState(
  action: PressedRoomKey | null | undefined,
  flight?: KeyGroupFlight,
): RoomActionState | undefined;
export function roomKeyState(
  action: PressedRoomKey | null | undefined,
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
): RoomActionState | undefined {
  if (action === null || action === undefined) return undefined;
  return resolveRoomKeyState(testKeyGroup(flight), action.press);
}

/** Presses a room key that is ready in an idle room; fails the test when it is not. */
export function pressRoomKey<A extends PressedRoomKey>(
  action: A | null | undefined,
): asserts action is A {
  const state = roomKeyState(action);
  if (state?.kind !== 'ready') {
    throw new Error(`Expected a ready room key, got ${state?.kind ?? 'no key'}`);
  }
  state.onPress();
}

/** The press of a room key that is ready in an idle room; fails the test when it is not. */
export function readyRoomKeyPress(action: PressedRoomKey | null | undefined): () => void {
  const state = roomKeyState(action);
  if (state?.kind !== 'ready') {
    throw new Error(`Expected a ready room key, got ${state?.kind ?? 'no key'}`);
  }
  return state.onPress;
}

/**
 * Asserts a room key is present and drawn as `kind` in an idle room (narrowing the key for the
 * rest of the test); fails the test with the kind it got otherwise.
 */
export function assertRoomKeyKind<A extends PressedRoomKey>(
  action: A | null | undefined,
  kind: RoomActionState['kind'],
): asserts action is A {
  const state = roomKeyState(action);
  if (state?.kind !== kind) {
    throw new Error(`Expected a ${kind} room key, got ${state?.kind ?? 'no key'}`);
  }
}

/**
 * A `render` wrapper providing a test group frozen at `flight`: what `RoomShell` (or a page's own
 * provider) gives the submit keys it renders.
 */
export function keyGroupWrapper(flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT, scope = '测试') {
  const group = testKeyGroup(flight, scope);
  return function KeyGroupTestWrapper({ children }: { readonly children: ReactNode }) {
    return <KeyGroupProvider group={group}>{children}</KeyGroupProvider>;
  };
}

/**
 * A `render` wrapper whose group reads `flightOf()` on every render, so a test can move the group
 * in and out of flight and `rerender` (what `RoomShell` does as the room's commands run).
 */
export function liveKeyGroupWrapper(flightOf: () => KeyGroupFlight, scope = '测试') {
  return function LiveKeyGroupTestWrapper({ children }: { readonly children: ReactNode }) {
    return <KeyGroupProvider group={testKeyGroup(flightOf(), scope)}>{children}</KeyGroupProvider>;
  };
}

/**
 * Presses a component key (`KeySpec`) the way its group would in an idle room: an open key's
 * click, or a submit key's work. The promise settles with the work, so a test can await it.
 */
export async function pressKeySpec(key: KeySpec): Promise<void> {
  if (key.submit === undefined) {
    key.onClick();
    return;
  }
  await key.submit.action();
}
