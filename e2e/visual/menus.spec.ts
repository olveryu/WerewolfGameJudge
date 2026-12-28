import { type Page } from '@playwright/test';

import { UNDERCOVER_TEST_WORD_PAIR } from '../../packages/web/src/test-utils/undercoverState';
import { TESTIDS } from '../../packages/web/src/testids';
import { createPlayerContexts } from '../fixtures/app.fixture';
import { extractRoomCode, startRoomCreation } from '../helpers/home';
import { waitForRoomScreenReady } from '../helpers/waits';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { RoomPage } from '../pages/RoomPage';
import { test } from './capture';
import {
  avalonNominationFixture,
  decryptoRoundTwoFixture,
  drawGuessAnsweringFixture,
  fibkingSpectatorEndedFixture,
  fibkingViewingFixture,
  secrethitlerViewingFixture,
  storyRelaySecondStepFixture,
  toolboxIdentityActiveFixture,
  undercoverViewingFixture,
  werewolfNominationFixture,
  werewolfSheriffEndedFixture,
  werewolfSheriffVoteFixture,
  werewolfTwelveSeatNightFixture,
} from './room-fixtures';
import {
  enterSessionRoom,
  enterWerewolfFixtureRoom,
  enterWerewolfNightFixtureRoom,
  expectRoomMenu,
} from './roomFlows';
import { enterFixtureRoom } from './roomScene';

/** A party-tool room created through the real flow with its default config, as its host. */
async function enterToolboxRoom(page: Page): Promise<void> {
  // Party tools open from their own home card, not the game picker.
  await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
  await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
  await new RoomPage(page).waitForReady('created');
}

/** A room created through the real flow with its default config, before the round starts. */
async function enterLobby(page: Page, gameType: 'pictionary' | 'spotmatch' | 'toolbox') {
  if (gameType === 'toolbox') {
    await enterToolboxRoom(page);
    return;
  }
  await enterSessionRoom(page, gameType);
}

const ROOM_MENU_ROOMS: readonly {
  readonly game: string;
  readonly name: string;
  readonly enter: (page: Page) => Promise<unknown>;
}[] = [
  {
    game: 'werewolf',
    name: 'werewolf-lobby',
    enter: async (page) => {
      await enterWerewolfFixtureRoom(page, werewolfNominationFixture());
    },
  },
  {
    game: 'werewolf',
    name: 'werewolf-night',
    enter: (page) => enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture()),
  },
  {
    game: 'werewolf',
    name: 'werewolf-sheriff-vote',
    enter: (page) => enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture()),
  },
  {
    game: 'werewolf',
    name: 'werewolf-ended',
    enter: (page) => enterWerewolfFixtureRoom(page, werewolfSheriffEndedFixture()),
  },
  {
    game: 'avalon',
    name: 'avalon',
    enter: (page) => enterFixtureRoom(page, 'avalon', avalonNominationFixture()),
  },
  {
    game: 'secrethitler',
    name: 'secrethitler',
    enter: (page) => enterFixtureRoom(page, 'secrethitler', secrethitlerViewingFixture()),
  },
  {
    game: 'fibking',
    name: 'fibking',
    enter: (page) => enterFixtureRoom(page, 'fibking', fibkingViewingFixture()),
  },
  {
    game: 'fibking',
    name: 'fibking-spectator',
    enter: (page) => enterFixtureRoom(page, 'fibking', fibkingSpectatorEndedFixture()),
  },
  {
    game: 'undercover',
    name: 'undercover',
    enter: (page) =>
      enterFixtureRoom(
        page,
        'undercover',
        undercoverViewingFixture('civilian', UNDERCOVER_TEST_WORD_PAIR),
      ),
  },
  {
    game: 'drawguess',
    name: 'drawguess',
    enter: (page) => enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture()),
  },
  {
    game: 'decrypto',
    name: 'decrypto',
    enter: (page) => enterFixtureRoom(page, 'decrypto', decryptoRoundTwoFixture()),
  },
  {
    game: 'storyrelay',
    name: 'storyrelay',
    enter: (page) => enterFixtureRoom(page, 'storyrelay', storyRelaySecondStepFixture()),
  },
  { game: 'pictionary', name: 'pictionary-lobby', enter: (page) => enterLobby(page, 'pictionary') },
  { game: 'spotmatch', name: 'spotmatch-lobby', enter: (page) => enterLobby(page, 'spotmatch') },
  { game: 'toolbox', name: 'toolbox-lobby', enter: (page) => enterLobby(page, 'toolbox') },
  {
    // Identities dealt: the host's 结束身份 is the menu's danger key.
    game: 'toolbox',
    name: 'toolbox-identity',
    enter: async (page) => {
      await enterFixtureRoom(page, 'toolbox', toolboxIdentityActiveFixture());
    },
  },
];

test.describe('Visual — room menu', () => {
  for (const room of ROOM_MENU_ROOMS) {
    test(`room menu, ${room.name}`, { tag: `@owner:${room.game}` }, async ({ app }) => {
      test.setTimeout(120_000);
      await room.enter(app.page);
      await expectRoomMenu(app.page, room.name);
    });
  }

  // A seated player's menu in a real room: another context hosts a werewolf room through the real
  // flow; the page user joins it by its code and takes a seat (a fixture's page user is its host).
  test(
    'room menu, werewolf lobby as a seated player',
    { tag: '@owner:werewolf' },
    async ({ app, browser }) => {
      test.setTimeout(120_000);
      const { pages, contexts } = await createPlayerContexts(browser, 1);
      try {
        const host = pages[0];
        await startRoomCreation(host, 'werewolf');
        const boardPicker = new BoardPickerPage(host);
        await boardPicker.waitForReady();
        await boardPicker.selectDefaultTemplate();
        const config = new ConfigPage(host);
        await config.waitForReady();
        await config.clickCreate();
        await waitForRoomScreenReady(host, { entry: 'created' });
        const roomCode = await extractRoomCode(host);
        const room = new RoomPage(app.page);
        await room.joinViaCode(roomCode);
        await room.seatAt(0);
        await expectRoomMenu(app.page, 'werewolf-lobby-player');
      } finally {
        await Promise.all(contexts.map((context) => context.close()));
      }
    },
  );

  // An unfolded foldable: the sheet sits centred as a card from 600px; the grid keeps its columns.
  test('room menu, werewolf ended at 700px', { tag: '@owner:werewolf' }, async ({ app }) => {
    test.setTimeout(120_000);
    await app.page.setViewportSize({ width: 700, height: 844 });
    await enterWerewolfFixtureRoom(app.page, werewolfSheriffEndedFixture());
    await expectRoomMenu(app.page, 'werewolf-ended-700');
  });
});

test.describe('Visual — room menu, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('room menu, werewolf ended, WebKit', { tag: '@owner:werewolf' }, async ({ app }) => {
    test.setTimeout(120_000);
    await enterWerewolfFixtureRoom(app.page, werewolfSheriffEndedFixture());
    await expectRoomMenu(app.page, 'webkit-iphone-werewolf-ended');
  });
});
