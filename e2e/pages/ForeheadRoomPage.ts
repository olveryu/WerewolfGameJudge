import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_THEMES,
  type ForeheadTheme,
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
  get asked() {
    return this.page.getByTestId(TESTIDS.foreheadAsked);
  }
  get pick() {
    return this.page.getByTestId(TESTIDS.foreheadPick);
  }
  get candidates() {
    return this.page.getByTestId(new RegExp(`^${TESTIDS.foreheadCard('')}`));
  }
  get themes() {
    return this.page.getByTestId(TESTIDS.foreheadThemes);
  }
  get identities() {
    return this.page.getByTestId(TESTIDS.foreheadIdentitiesSheet);
  }
  get news() {
    return this.page.getByTestId(TESTIDS.foreheadSolvedDialog);
  }
  get result() {
    return this.page.getByTestId(TESTIDS.foreheadResult);
  }
  card(id: string) {
    return this.page.getByTestId(TESTIDS.foreheadCard(id));
  }
  /** A seat's row: in the 看身份 sheet for a player, on the stage itself for a public viewer. */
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

  /** The host unticks a pack in the lobby card; the room has it at once. */
  async dropPack(theme: ForeheadTheme) {
    const tile = this.page.getByTestId(TESTIDS.foreheadThemeOption(theme));
    await expect(tile).toBeChecked();
    const sent = await awaitCommit(this.page, 'forehead.config.update', tile);
    await expect(tile, sent.uiMessage('pack dropped')).not.toBeChecked();
  }

  async deal() {
    const begun = await this.startGame();
    await expect(this.stage, begun.uiMessage('dealt board')).toBeVisible();
  }

  async expectPublicOnly(message: string) {
    await expect(this.stage).toContainText(message, { timeout: BROADCAST_SETTLE_MS });
    await expect(this.candidates).toHaveCount(0);
    await expect(this.stage.getByTestId(TESTIDS.foreheadIdentity)).toHaveCount(0);
    await expect(this.page.getByTestId(TESTIDS.foreheadShowIdentities)).toHaveCount(0);
    await expect(this.page.getByTestId(TESTIDS.foreheadOwnCard)).toHaveCount(0);
    await expect(this.asked).toHaveCount(0);
  }

  /** Reads the 看身份 sheet and closes it again. */
  async readIdentities<T>(read: () => Promise<T>): Promise<T> {
    await this.page.getByTestId(TESTIDS.foreheadShowIdentities).click();
    await expect(this.identities).toBeVisible();
    const found = await read();
    await this.page.keyboard.press('Escape');
    await expect(this.identities).toBeHidden();
    return found;
  }

  async identity(seat: number) {
    const name = await this.readIdentities(() =>
      this.player(seat).getByTestId(TESTIDS.foreheadIdentity).innerText(),
    );
    const card = cards.find((entry) => entry.name === name);
    if (!card) throw new Error(`Unknown displayed card for seat ${seat}`);
    return card;
  }

  /** The sheet lists every seat, with a question mark where this viewer may not look. */
  async expectHiddenIdentities(seats: number, ...hidden: readonly number[]) {
    await this.readIdentities(async () => {
      await expect(this.identities.getByTestId(TESTIDS.foreheadIdentity)).toHaveCount(
        seats - hidden.length,
      );
      for (const seat of hidden) await expect(this.player(seat)).toContainText('身份保密');
    });
  }

  /** What the table may know about a seat: its penalty and how many cards it put aside. */
  async expectProgress(seat: number, penalty: number, ruledOut: number) {
    await this.readIdentities(async () => {
      const row = this.player(seat);
      await expect(row).toContainText(`累计惩罚 ${penalty} 次`, { timeout: BROADCAST_SETTLE_MS });
      await expect(row).toContainText(`已排除 ${ruledOut} 张`, { timeout: BROADCAST_SETTLE_MS });
    });
  }

  async candidateIds(count = FOREHEAD_CANDIDATE_COUNT) {
    await expect(this.candidates).toHaveCount(count, { timeout: BROADCAST_SETTLE_MS });
    return this.candidates.evaluateAll(
      (nodes, prefix) =>
        nodes.map((node) => node.getAttribute('data-testid')!.slice(prefix.length)),
      TESTIDS.foreheadCard(''),
    );
  }

  /** Crosses a card out: the room keeps the mark. */
  async crossOut(id: string) {
    const sent = await awaitCommit(this.page, 'forehead.marks.set', this.card(id));
    await expect(this.card(id), sent.uiMessage('card crossed out')).toHaveAccessibleName(/已排除/);
  }

  async restoreMarks() {
    await this.clickRoomActionAndConfirm(
      TESTIDS.foreheadRestoreMarks,
      '恢复全部排除？',
      'forehead.marks.set',
    );
  }

  /** A key that can appear under a tapping finger answers only after a moment on screen. */
  private async armedKey(testId: string) {
    const key = this.page.getByTestId(testId);
    await expect(key).toHaveAttribute('data-armed', 'true', { timeout: BROADCAST_SETTLE_MS });
    return key;
  }

  /** The first answer of a turn: 我问完了 or 不问. */
  async ask(asked: boolean) {
    const key = await this.armedKey(asked ? TESTIDS.foreheadAsked : TESTIDS.foreheadNotAsked);
    const sent = await awaitCommit(this.page, 'forehead.turn.ask', key);
    await expect(this.pick, sent.uiMessage('the guess is asked for')).toBeVisible();
  }

  async select(id: string) {
    await (await this.armedKey(TESTIDS.foreheadPick)).click();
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
      await this.armedKey(TESTIDS.foreheadGuess),
    );
    if (outcome === 'wrong') {
      await expect(this.card(id), sent.uiMessage('wrong guess locked')).toHaveAccessibleName(
        /，猜错$/,
      );
      await expect(this.card(id)).toBeDisabled();
      return;
    }
    // The solver's own celebration stays until they close it.
    await expect(this.news, sent.uiMessage('own celebration')).toContainText('猜中了！');
    await expect(this.news).toContainText(`你就是${getForeheadCard(id).name}`);
    await this.closeNews();
    if (outcome === 'solved') {
      await expect(this.page.getByTestId(TESTIDS.foreheadOwnCard)).toContainText(
        getForeheadCard(id).name,
      );
    } else {
      await expect(this.result).toBeVisible();
    }
  }

  private async closeNews() {
    await (await this.armedKey(TESTIDS.foreheadSolvedClose)).click();
    await expect(this.news).toBeHidden();
  }

  /**
   * Somebody else guessed their card: the notice says `text`, without `unknownWord`, and closes
   * itself. It stands for a few seconds only, so one assertion reads it whole.
   */
  async expectNews(text: string, unknownWord: string | null = null) {
    const reads =
      unknownWord === null ? text : new RegExp(`^(?![\\s\\S]*${unknownWord})[\\s\\S]*${text}`);
    await expect(this.news).toContainText(reads, { timeout: BROADCAST_SETTLE_MS });
    await expect(this.news).toBeHidden({ timeout: BROADCAST_SETTLE_MS });
  }

  /** The bar counts the solved seats for every viewer. */
  async expectSolvedCount(solved: number, seats: number) {
    await expect(this.page.getByTestId(TESTIDS.roomStageHud)).toContainText(
      `已猜中 ${solved}/${seats}`,
      { timeout: BROADCAST_SETTLE_MS },
    );
  }

  /** The second answer of a turn: 不猜. */
  async passTurn() {
    const sent = await awaitCommit(
      this.page,
      'forehead.turn.pass',
      await this.armedKey(TESTIDS.foreheadPass),
    );
    await expect(this.pick, sent.uiMessage('turn passed')).toHaveCount(0);
  }

  /** Verify both identities and penalties in final rank order before closing the review. */
  async review(winnerSeat: number, winnerCard: string, runnerUpCard: string) {
    await this.clickRoomAction(TESTIDS.roomReviewOpenButton);
    const rows = this.page
      .getByTestId(TESTIDS.roomReviewDialog)
      .getByTestId(TESTIDS.roomRankingRow);
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByTestId(TESTIDS.foreheadChampion(winnerSeat))).toContainText(
      winnerCard,
    );
    await expect(rows.first()).toContainText(`1${winnerCard}${winnerSeat + 1} 号`);
    await expect(rows.first()).toContainText('罚0 枚罚签');
    await expect(rows.last()).toContainText(`2${runnerUpCard}${2 - winnerSeat} 号`);
    await expect(rows.last()).toContainText('罚2 枚罚签');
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

  async removePlayer(seat: number) {
    await this.page.getByTestId(TESTIDS.roomStageRosterChip).click();
    await this.page.getByTestId(TESTIDS.roomStageProfileButton(seat)).click();
    await this.page.getByTestId(TESTIDS.playerProfileKickButton).click();
    const title = await readOpenedPromptTitle(this.page);
    expect(title).toMatch(new RegExp(`^将${seat + 1}号「.+」移出座位？$`));
    const removed = await confirmPrompt(this.page, title, 'forehead.player.remove');
    await expect(this.player(seat), removed.uiMessage('removed player')).toContainText('已退出');
  }

  async control(seat: number) {
    await this.controlBot(seat);
    await expect(this.candidates).toHaveCount(FOREHEAD_CANDIDATE_COUNT + 1);
  }

  async release() {
    await this.controlBot(null);
    await expect(this.candidates).toHaveCount(FOREHEAD_CANDIDATE_COUNT);
  }
}
