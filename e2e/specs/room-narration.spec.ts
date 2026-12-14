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

const NIGHT_PROGRESS = /第\d+步 \/ 共\d+步/;

for (const gameId of ['werewolf', 'avalon'] as const) {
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
      // played. Side effect: the held ack is a durable command awaiting its receipt, so the host
      // page locks its step actions (useStepInteraction.ts projectActions, COMMAND_IN_FLIGHT_REASON)
      // and its status bar reads 正在确认提交结果. While the ack is held, only non-host pages keep
      // their step actions pressable.
      const narrationSince = await markBeforeNarration(hostPage);
      const [heldAck] = await Promise.all([
        ackGate!.waitForHeld(`${gameId}.audio.ack`, AUDIO_ACK_EMIT_MS),
        hostRoom.startGame(),
      ]);
      // Every other page has the night as a broadcast of the host's begin receipt; its anchor is
      // the night progress (第N步 / 共M步) both games show.
      for (const page of [...playerPages.slice(1), spectatorPage]) {
        await expect(page.getByTestId(TESTIDS.roomProgressIndicator)).toContainText(
          NIGHT_PROGRESS,
          { timeout: BROADCAST_SETTLE_MS },
        );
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
          await expect(page.getByTestId(TESTIDS.roomProgressIndicator)).toContainText(
            NIGHT_PROGRESS,
          );
          await testInfo.attach(`${gameId}-${name}`, {
            body: await page.screenshot(),
            contentType: 'image/png',
          });
        }
      });

      if (gameId === 'avalon') {
        await test.step('播报期间非房主坏人仍能确认夜晚信息', async () => {
          // The 6-player board has two evil seats that see each other (Morgana, Assassin; no
          // Oberon), and every participant of that step renders 查看; the host's key stays rendered
          // while locked. So the board shows exactly two keys and at least one is on a non-host
          // page. The host page is never picked: its held ack locks its step actions (see the gate
          // above), which is the in-flight lock, not narration.
          const counts = await Promise.all(
            playerPages.map((page) =>
              page.getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY)).count(),
            ),
          );
          expect(
            counts.reduce((sum, count) => sum + count, 0),
            `the 6-player board renders 查看 for exactly its two evil seats; counts by seat: ${counts.join(',')}`,
          ).toBe(2);
          const participantIndex = counts.findIndex((count, seat) => seat > 0 && count === 1);
          const page = playerPages[participantIndex]!;
          await expect(page.getByTestId(TESTIDS.audioWaitingMessage)).toHaveText(
            AUDIO_WAITING_LABEL,
          );
          await page
            .getByTestId(TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY))
            .click();
          // 查看 sends nothing (useStepInteraction.ts:381-385); 知道了 submits avalon.step.submit
          // (useAvalonNightInteraction.ts:48) while the narration is still held.
          await pressPromptButton(page, {
            title: '查看坏人互认？',
            buttonIndex: 1,
            buttonLabel: '查看',
            command: null,
          });
          const viewed = await pressPromptButton(page, {
            title: '坏人互认',
            buttonIndex: 0,
            buttonLabel: '知道了',
            command: 'avalon.step.submit',
          });
          await expectNoPrompt(page);
          await expect(
            page.getByTestId(TESTIDS.audioWaitingMessage),
            viewed.uiMessage('the narration still held after the view'),
          ).toHaveText(AUDIO_WAITING_LABEL);
          await expect(page.getByTestId(TESTIDS.actionMessage)).toHaveCount(0);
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
    } finally {
      await ackGate!.stop();
      await closeAll(fixture);
    }
  });
}
