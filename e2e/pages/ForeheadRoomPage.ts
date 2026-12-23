import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_THEMES,
  getForeheadCard,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { awaitCommit } from '../helpers/command-frames';
import { closeReviewDialog } from '../helpers/image-sharing';
import { confirmPrompt, readOpenedPromptTitle } from '../helpers/prompts';
import { setOffline, setPageHidden } from '../helpers/resilience';
import { linkStatusBanner, waitForLinkLive } from '../helpers/waits';
import { HomePage } from './HomePage';
import { RoomPage } from './RoomPage';

const cards = FOREHEAD_THEMES.flatMap((theme) => getForeheadDeck(theme));

/** One viewer's private board, public table and host controls. */
export class ForeheadRoomPage extends RoomPage {
  get stage() {
    return this.page.getByTestId(TESTIDS.foreheadStage);
  }
  get pick() {
    return this.page.getByTestId(TESTIDS.foreheadPick);
  }
  get candidates() {
    return this.page.getByTestId(new RegExp(`^${TESTIDS.foreheadCard('')}`));
  }
  get result() {
    return this.page.getByTestId(TESTIDS.foreheadResult);
  }
  card(id: string) {
    return this.page.getByTestId(TESTIDS.foreheadCard(id));
  }
  player(seat: number) {
    return this.page.getByTestId(TESTIDS.foreheadPlayer(seat));
  }
  champion(seat: number) {
    return this.result.getByTestId(TESTIDS.foreheadChampion(seat));
  }
  unranked(seat: number) {
    return this.result.getByTestId(TESTIDS.foreheadUnranked(seat));
  }

  async createTable(size: 2 | 4) {
    await new HomePage(this.page).clickCreateRoom('forehead');
    if (size === 2) {
      const fewer = this.page.getByTestId(
        TESTIDS.gameConfigFieldDecrement('forehead', 'numberOfPlayers'),
      );
      await fewer.click();
      await fewer.click();
      await this.page
        .getByTestId(TESTIDS.gameConfigFieldOption('forehead', 'themes', 'objects'))
        .check();
    }
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('forehead')).click();
    await this.waitForReady('created');
    await this.expectSeatCount(size);
  }

  async deal(changeThemes = false) {
    await this.clickRoomAction(TESTIDS.startGameButton);
    const animals = this.page.getByTestId(TESTIDS.foreheadThemeOption('animals'));
    await expect(animals).toBeChecked();
    if (changeThemes) {
      await expect(this.page.getByTestId(TESTIDS.foreheadThemeOption('objects'))).toBeChecked();
      await animals.uncheck();
    }
    const begun = await awaitCommit(
      this.page,
      'forehead.game.begin',
      this.page.getByTestId(TESTIDS.foreheadThemeConfirm),
    );
    await expect(this.stage, begun.uiMessage('dealt board')).toBeVisible();
  }

  async expectPublicOnly(message: string) {
    await expect(this.stage).toContainText(message, { timeout: BROADCAST_SETTLE_MS });
    await expect(this.candidates).toHaveCount(0);
    await expect(this.stage.getByTestId(TESTIDS.foreheadIdentity)).toHaveCount(0);
    await expect(this.page.getByTestId(TESTIDS.foreheadOwnCard)).toHaveCount(0);
    await expect(this.pick).toHaveCount(0);
  }

  async identity(seat: number) {
    const word = this.player(seat).getByTestId(TESTIDS.foreheadIdentity);
    await expect(word).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
    const name = await word.innerText();
    const card = cards.find((entry) => entry.name === name);
    if (!card) throw new Error(`Unknown displayed card for seat ${seat}`);
    return card;
  }

  async candidateIds(count = FOREHEAD_CANDIDATE_COUNT) {
    await expect(this.candidates).toHaveCount(count, { timeout: BROADCAST_SETTLE_MS });
    return this.candidates.evaluateAll(
      (nodes, prefix) =>
        nodes.map((node) => node.getAttribute('data-testid')!.slice(prefix.length)),
      TESTIDS.foreheadCard(''),
    );
  }

  async select(id: string) {
    await this.pick.click();
    await this.card(id).click();
    await expect(this.card(id)).toHaveAccessibleName(/已选中/);
  }

  async interruptSelection() {
    await setOffline(this.page.context(), true);
    await expect(linkStatusBanner(this.page)).toBeVisible();
    await setPageHidden(this.page, true);
    await setOffline(this.page.context(), false);
    await setPageHidden(this.page, false);
    await waitForLinkLive(this.page);
    await expect(this.pick).toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.foreheadGuess)).toHaveCount(0);
  }

  async guess(id: string, outcome: 'wrong' | 'solved' | 'ended') {
    await this.select(id);
    const sent = await awaitCommit(
      this.page,
      'forehead.turn.guess',
      this.page.getByTestId(TESTIDS.foreheadGuess),
    );
    if (outcome === 'wrong') {
      await expect(this.card(id), sent.uiMessage('wrong guess locked')).toHaveAccessibleName(
        /，猜错$/,
      );
      await expect(this.card(id)).toBeDisabled();
    } else if (outcome === 'solved') {
      await expect(
        this.page.getByTestId(TESTIDS.foreheadOwnCard),
        sent.uiMessage('own identity'),
      ).toContainText(getForeheadCard(id).name);
    } else {
      await expect(this.result, sent.uiMessage('final standings')).toBeVisible();
    }
  }

  async passTurn() {
    const pass = this.page.getByTestId(TESTIDS.foreheadPass);
    await expect(pass).toHaveAttribute('data-armed', 'true', { timeout: BROADCAST_SETTLE_MS });
    const sent = await awaitCommit(this.page, 'forehead.turn.pass', pass);
    await expect(this.pick, sent.uiMessage('turn passed')).toHaveCount(0);
  }

  async review() {
    await this.clickRoomAction(TESTIDS.roomReviewOpenButton);
    await expect(this.page.getByTestId(TESTIDS.roomReviewDialog)).toContainText('每个人的身份');
    await closeReviewDialog(this.page);
  }

  async skipTurn(seat: number) {
    const skipped = await this.clickRoomActionAndConfirm(
      TESTIDS.skipTurnButton,
      `跳过 ${seat + 1} 号本回合？`,
      'forehead.turn.skip',
    );
    await expect(this.player(seat), skipped.uiMessage('turn moved')).not.toHaveAttribute(
      'data-acting',
      'true',
    );
  }

  async removeWaiting(seat: number) {
    await this.page.getByTestId(TESTIDS.roomStageRosterChip).click();
    await this.page.getByTestId(TESTIDS.roomStageProfileButton(seat)).click();
    await this.page.getByTestId(TESTIDS.playerProfileKickButton).click();
    const title = await readOpenedPromptTitle(this.page);
    expect(title).toMatch(new RegExp(`^将${seat + 1}号「.+」移出座位？$`));
    const removed = await confirmPrompt(this.page, title, 'forehead.player.remove');
    await expect(this.player(seat), removed.uiMessage('removed player')).toContainText('已退出');
  }

  async surrender() {
    await this.page.getByTestId(TESTIDS.foreheadToolsButton).click();
    await this.page.getByTestId(TESTIDS.foreheadSurrender).click();
    const sent = await confirmPrompt(this.page, '认输？', 'forehead.player.surrender');
    await expect(this.stage, sent.uiMessage('surrendered')).toContainText('已认输，本局不排名');
  }

  async control(seat: number) {
    await this.page.getByTestId(TESTIDS.roomStageRosterChip).click();
    await this.page.getByTestId(TESTIDS.roomStageTakeOverButton(seat)).click();
    await expect(this.page.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
    await expect(this.candidates).toHaveCount(FOREHEAD_CANDIDATE_COUNT + 1);
    await expect(this.player(0)).toHaveCount(0);
  }

  async release() {
    await this.page.getByTestId(TESTIDS.controlledSeatReleaseButton).click();
    await expect(this.candidates).toHaveCount(FOREHEAD_CANDIDATE_COUNT);
  }
}
