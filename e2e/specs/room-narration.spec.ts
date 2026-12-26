import { AVALON_NIGHT_VIEW_ACTION_KEY } from '@game-judge/game-engine/games/avalon/public';

import { AUDIO_WAITING_LABEL } from '../../packages/web/src/features/room/model/RoomPlayerActions';
import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { AUDIO_ACK_EMIT_MS, BROADCAST_SETTLE_MS } from '../helpers/budgets';
import {
  awaitNarrationReleased,
  type CommandFrameGate,
  gateCommandFrames,
  markBeforeNarration,
} from '../helpers/command-frames';
import { expectNoPrompt, pressPromptButton } from '../helpers/prompts';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

test.setTimeout(180_000);

for (const gameId of ['werewolf', 'avalon'] as const) {
  const nightProgress = '1 / 3 步';
  test(`${gameId}: shared narration for host, player and spectator`, async ({
    browser,
  }, testInfo) => {
    const playerCount = gameId === 'werewolf' ? 3 : 6;
    // Install the gate before the host page navigates: routeWebSocket's
    // WebSocket override is an init script, which only runs on navigation,
    // so installing it after the page already loaded leaves the room socket
    // unrouted and the ack bypasses the gate (diagnostic run 42844905359).
    let ackGate: CommandFrameGate | undefined;
    const fixture = await createPlayerContexts(browser, playerCount + 1, {
      onPageCreated: async (page, index) => {
        if (index === 0) ackGate = await gateCommandFrames(page);
      },
    });
    const hostPage = fixture.pages[0];
    const playerPages = fixture.pages.slice(0, playerCount);
    const spectatorPage = fixture.pages[playerCount]!;
    const hostRoom = new RoomPage(hostPage);

    try {
      await test.step('建房、入座并查看身份', async () => {
        await hostPage.setViewportSize({ width: 1280, height: 900 });
        await new HomePage(hostPage).clickCreateRoom(gameId);
        if (gameId === 'werewolf') {
          const boardPicker = new BoardPickerPage(hostPage);
          await boardPicker.waitForReady();
          await boardPicker.selectDefaultTemplate();
          const config = new ConfigPage(hostPage);
          await config.waitForReady();
          await config.configureCustomTemplate({ wolves: 1, villagers: 2 });
          await config.clickCreate();
        } else {
          await hostPage.getByTestId(TESTIDS.gameConfigSubmit('avalon')).click();
        }
        await hostRoom.waitForReady('created');
        const roomCode = await hostRoom.getRoomCode();
        await hostRoom.seatAt(0);
        for (let seat = 1; seat < playerCount; seat += 1) {
          const room = new RoomPage(playerPages[seat]!);
          await room.joinViaCode(roomCode);
          await room.seatAt(seat);
        }
        await new RoomPage(spectatorPage).joinViaCode(roomCode);
        await hostRoom.prepareRoles();
        for (const page of playerPages) {
          await new RoomPage(page).viewRole();
        }
      });

      // 开始游戏 queues the night-start narration; the host acknowledges it once played
      // (use<Game>AudioOrchestration ackCommand). Hold that ack at the host's socket so the server
      // keeps the narration playing while the viewports are checked. The waiter is registered
      // before the press, and the ack is a command the page emits on its own, after the batch has
      // played.
      const narrationSince = await markBeforeNarration(hostPage);
      const [heldAck] = await Promise.all([
        ackGate!.waitForHeld(`${gameId}.audio.ack`, AUDIO_ACK_EMIT_MS),
        hostRoom.startGame(),
      ]);
      for (const page of [...playerPages.slice(1), spectatorPage]) {
        await expect(page.getByTestId(TESTIDS.audioWaitingMessage)).toHaveText(
          AUDIO_WAITING_LABEL,
          { timeout: BROADCAST_SETTLE_MS },
        );
        const progress = page.getByTestId(TESTIDS.roomProgressIndicator);
        if (gameId === 'werewolf') await expect(progress).toHaveCount(0);
        else await expect(progress).toContainText(nightProgress);
      }
      await test.step('桌面房主与手机玩家、观察者显示同一播报状态', async () => {
        const viewers = [
          { page: hostPage, name: 'host-desktop', viewport: { width: 1280, height: 900 } },
          { page: playerPages[1]!, name: 'player-mobile', viewport: { width: 320, height: 640 } },
          { page: spectatorPage, name: 'spectator-mobile', viewport: { width: 390, height: 844 } },
        ];
        for (const { page, name, viewport } of viewers) {
          await page.setViewportSize(viewport);
          const narration = page.getByTestId(TESTIDS.audioWaitingMessage);
          await expect(narration).toHaveText(AUDIO_WAITING_LABEL);
          await expect(narration).toBeInViewport({ ratio: 1 });
          const roomText = await page.getByTestId(TESTIDS.roomScreenRoot).textContent();
          expect(
            roomText?.split(AUDIO_WAITING_LABEL).length,
            'The narration label renders exactly once in the room',
          ).toBe(2);
          const progress = page.getByTestId(TESTIDS.roomProgressIndicator);
          if (gameId === 'werewolf') await expect(progress).toHaveCount(0);
          else await expect(progress).toContainText(nightProgress);
          await testInfo.attach(`${gameId}-${name}`, {
            body: await page.screenshot(),
            contentType: 'image/png',
          });
        }
      });

      if (gameId === 'avalon') {
        await test.step('播报期间所有玩家都没有行动区和查看键', async () => {
          // The shared narration lock (isNarrationSuspended) hides the action zone and holds every
          // step key while the narration plays, so no seat, evil or not, renders 查看.
          for (const page of playerPages) {
            await expect(page.getByTestId(TESTIDS.roomActionZone)).toHaveCount(0);
            await expect(
              page.getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY)),
            ).toHaveCount(0);
          }
        });
      }

      await test.step('真实播报 ack 后各视角移除状态', async () => {
        heldAck.release();
        await awaitNarrationReleased(hostPage, narrationSince);
        await expect(hostPage.getByTestId(TESTIDS.audioWaitingMessage)).toHaveCount(0);
        for (const page of [playerPages[1]!, spectatorPage]) {
          await expect(page.getByTestId(TESTIDS.audioWaitingMessage)).toHaveCount(0, {
            timeout: BROADCAST_SETTLE_MS,
          });
        }
      });

      if (gameId === 'avalon') {
        await test.step('播报结束后两个坏人都重新出现查看键，其中一位确认', async () => {
          // Each page's header turns idle in the render that reopens the action zone, so the
          // evil seats' 查看 keys are rendered once every header reads idle.
          for (const page of playerPages) {
            await expect(page.getByTestId(TESTIDS.roomHeader)).toHaveAttribute(
              'data-narration',
              'idle',
              { timeout: BROADCAST_SETTLE_MS },
            );
          }
          const counts = await Promise.all(
            playerPages.map((page) =>
              page.getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY)).count(),
            ),
          );
          // The 6-player board seats two evil players (morgana, assassin); the lock released both keys.
          const perSeat = counts.map((count, seat) => `${seat}号:${count}`).join(', ');
          expect(
            counts.filter((count) => count === 1),
            `查看 keys per seat: ${perSeat}`,
          ).toHaveLength(2);
          expect(
            counts.every((count) => count <= 1),
            `查看 keys per seat: ${perSeat}`,
          ).toBe(true);
          const page = playerPages[counts.indexOf(1)]!;
          await page
            .getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY))
            .click();
          // 查看 sends nothing; 知道了 submits avalon.step.submit.
          await pressPromptButton(page, {
            title: '查看坏人互认？',
            buttonIndex: 1,
            buttonLabel: '查看',
            command: null,
          });
          await pressPromptButton(page, {
            title: '坏人互认',
            buttonIndex: 0,
            buttonLabel: '知道了',
            command: 'avalon.step.submit',
          });
          await expectNoPrompt(page);
          await expect(
            page.getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY)),
          ).toHaveCount(0);
        });
      }
    } finally {
      await ackGate!.stop();
      await closeAll(fixture);
    }
  });
}
