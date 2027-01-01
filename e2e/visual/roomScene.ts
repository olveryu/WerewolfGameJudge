import type { Page } from '@playwright/test';

import type { GameType } from '../../packages/game-engine/src/platform/protocol/gameTypes';
import { createRoomSnapshot } from '../../packages/game-engine/src/platform/protocol/roomSnapshot';
import {
  createCommandDecidedFrame,
  createCommandUnavailableFrame,
  createSyncCurrentFrame,
  createSyncSnapshotFrame,
  parseClientFrame,
} from '../../packages/game-engine/src/platform/realtime/protocol';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { gotoWithRetry } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';
import { RoomPage } from '../pages/RoomPage';
import type { RoomFixture } from './room-fixtures';

const ROOM_CODE = '4827';
const ROOM_ID = 'visual-room-4827';
const scenes = new WeakSet<Page>();

/** Only live journey screenshots have a random title. Never infer this from the digits. */
export function isRoomScene(page: Page): boolean {
  return scenes.has(page);
}

/** Bind the signed-in viewer throughout the shared state, including user-keyed records. */
function bindViewer(value: unknown, viewer: string, userId: string): unknown {
  if (value === viewer) return userId;
  if (Array.isArray(value)) return value.map((item) => bindViewer(item, viewer, userId));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key === viewer ? userId : key,
      bindViewer(item, viewer, userId),
    ]),
  );
}

async function serveScene(page: Page, fixture: RoomFixture): Promise<void> {
  const { state, identity, commandRejection } = fixture;
  if (state.hostUserId !== identity.hostUserId || state.roomCode !== identity.roomCode) {
    throw new Error(`Fixture identity disagrees with ${state.gameType} engine state`);
  }
  const userId = await page.evaluate(
    (key) => localStorage.getItem(key),
    prefixedStorageKey('cf_auth_user_id'),
  );
  if (!userId) throw new Error('A room scene requires a signed-in viewer');
  const viewer = identity.viewerUserId ?? identity.hostUserId;
  const hostUserId = viewer === identity.hostUserId ? userId : identity.hostUserId;
  const room = {
    roomCode: ROOM_CODE,
    roomId: ROOM_ID,
    gameType: state.gameType,
    hostUserId,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const snapshot = createRoomSnapshot(
    {
      ...Object.fromEntries(
        Object.entries(state).map(([key, value]) => [key, bindViewer(value, viewer, userId)]),
      ),
      gameType: state.gameType,
      roomCode: ROOM_CODE,
      hostUserId,
    },
    1,
  );
  await page.route('**/room/get', async (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ roomCode: ROOM_CODE });
    await route.fulfill({ json: { room } });
  });
  await page.routeWebSocket('**/ws*', (ws) => {
    const params = new URL(ws.url()).searchParams;
    expect(params.get('roomCode')).toBe(ROOM_CODE);
    expect(params.get('roomId')).toBe(ROOM_ID);
    ws.onMessage((message) => {
      if (message === 'ping') {
        ws.send('pong');
        return;
      }
      if (typeof message !== 'string') throw new Error('Unexpected binary room frame');
      const frame = parseClientFrame(JSON.parse(message));
      if (frame.type === 'SYNC') {
        const reply =
          frame.knownRevision === snapshot.revision
            ? createSyncCurrentFrame(frame.requestId, snapshot.revision)
            : createSyncSnapshotFrame(frame.requestId, snapshot);
        ws.send(JSON.stringify(reply));
        return;
      }
      const { commandId } = frame;
      const reply =
        commandRejection === undefined
          ? createCommandUnavailableFrame(commandId)
          : createCommandDecidedFrame(commandId, {
              kind: 'rejected',
              commandId,
              reason: commandRejection,
            });
      ws.send(JSON.stringify(reply));
    });
  });
}

// eslint-disable-next-line no-restricted-syntax -- page-clock offset, not a wait.
const COUNTDOWN_CLOCK_LEAD_MS = 5 * 60_000;

/** Open the production room route with fixed directory and socket inputs, without a live room. */
export async function enterFixtureRoom(
  page: Page,
  gameType: GameType,
  fixture: RoomFixture,
): Promise<RoomPage> {
  expect(fixture.state.gameType).toBe(gameType);
  if (scenes.has(page)) throw new Error('A visual page may host only one room scene');
  scenes.add(page);
  const captureAt = fixture.countdownCaptureAtMs;
  if (captureAt !== null) await page.clock.install({ time: captureAt - COUNTDOWN_CLOCK_LEAD_MS });
  await serveScene(page, fixture);
  await gotoWithRetry(page, `/room/${ROOM_CODE}`);
  await waitForRoomScreenReady(page, { entry: 'other' });
  // The room can mount underneath the splash. Let its exit finish before freezing the clock.
  await expect
    .poll(() => page.evaluate(() => document.getElementById('boot-splash') === null))
    .toBe(true);
  await expect(page.getByTestId(TESTIDS.roomHeaderTitle)).toHaveText(`房间 ${ROOM_CODE}`);
  await page.mouse.move(0, 0);
  if (captureAt !== null) await page.clock.pauseAt(captureAt);
  return new RoomPage(page);
}
