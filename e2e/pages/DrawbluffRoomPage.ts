import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS, DRAWBLUFF_WORD_DEAL_MS, TIMED_ADVANCE_MS } from '../helpers/budgets';
import { awaitCommit } from '../helpers/command-frames';
import { drawColorRows } from '../helpers/drawing';
import { HomePage } from './HomePage';
import { RoomPage } from './RoomPage';

/** Actions from a single seated artist's or guesser's screen. */
export class DrawbluffRoomPage extends RoomPage {
  /** Verify each named score and the viewer marker, including the separate final champion. */
  async expectRanking(
    scores: readonly { seat: number; name: string; delta: number; total: number }[],
    viewer: number,
    final: boolean,
  ) {
    const root = final ? this.page.getByTestId(TESTIDS.drawbluffEnded) : this.reveal;
    const rows = root.getByTestId(TESTIDS.roomRankingRow);
    await expect(rows).toHaveCount(scores.length - Number(final));
    for (const [index, score] of scores.entries()) {
      const champion = final && index === 0;
      const row = champion
        ? root.getByTestId(TESTIDS.roomRankingChampion)
        : rows.nth(index - Number(final));
      await expect(row).toContainText(score.name);
      if (!champion) {
        if (viewer === score.seat) await expect(row).toHaveAttribute('aria-current', 'true');
        else await expect(row).not.toHaveAttribute('aria-current', 'true');
      }
      if (final) {
        const points = score.total.toLocaleString('zh-CN');
        await expect(row).toContainText(new RegExp(`(?:^|[^\\d,])${points}\\s*分(?:$|[^\\d])`));
      } else {
        const number = (value: number) => `(?:${value}|${value.toLocaleString('zh-CN')})`;
        await expect(row).toContainText(
          new RegExp(`本张\\s*\\+${number(score.delta)}\\s*总分\\s*${number(score.total)}\\s*$`),
        );
      }
    }
  }

  get answerTask() {
    return this.page.getByTestId(TESTIDS.drawbluffAnswerTask);
  }

  get answerInput() {
    return this.page.getByTestId(TESTIDS.drawbluffAnswerInput);
  }

  get choices() {
    return this.page.getByTestId(TESTIDS.drawbluffVoteChoice);
  }

  get reveal() {
    return this.page.getByTestId(TESTIDS.drawbluffReveal);
  }

  get next() {
    return this.page.getByTestId(TESTIDS.drawbluffNext);
  }

  async createFourSeats() {
    await new HomePage(this.page).clickCreateRoom('drawbluff');
    const fewer = this.page.getByTestId(
      TESTIDS.gameConfigFieldDecrement('drawbluff', 'numberOfPlayers'),
    );
    await fewer.click();
    await fewer.click();
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('drawbluff')).click();
    await this.waitForReady('created');
    await this.expectSeatCount(4);
  }

  async chooseWord(last: boolean) {
    const choice = this.page.getByTestId(TESTIDS.drawbluffWordChoice(0));
    await expect(this.page.getByTestId(TESTIDS.drawbluffWordChoice(2))).toBeVisible({
      timeout: DRAWBLUFF_WORD_DEAL_MS,
    });
    const word = await choice.innerText();
    const chosen = await awaitCommit(this.page, 'drawbluff.word.choose', choice);
    const task = this.page.getByTestId(
      last ? TESTIDS.drawbluffDrawingTask : TESTIDS.drawbluffWaitingFrame,
    );
    await expect(task, chosen.uiMessage('the chosen prompt')).toContainText(word);
    return word;
  }

  async drawAndUpload(seat: number, word: string) {
    const task = this.page.getByTestId(TESTIDS.drawbluffDrawingTask);
    await expect(task).toContainText(word, { timeout: BROADCAST_SETTLE_MS });
    const canvas = this.page.getByTestId(TESTIDS.drawbluffCanvas);
    const submit = this.page.getByTestId(TESTIDS.drawbluffDrawingSubmit);
    await expect(submit).toBeDisabled();
    await expect(canvas).toBeVisible();
    await drawColorRows(this.page, canvas, seat % 2 === 1);
    await expect(submit).toBeEnabled();
    const [reserved, response] = await Promise.all([
      awaitCommit(this.page, 'drawbluff.drawing.reserve', submit),
      this.page.waitForResponse(
        (result) =>
          result.request().method() === 'PUT' && /\/submissions\/[^/?]+$/.test(result.url()),
      ),
    ]);
    expect(response.ok()).toBe(true);
    await expect(
      this.page.getByTestId(TESTIDS.drawbluffWaitingCard),
      reserved.uiMessage('uploaded drawing'),
    ).toContainText('画好了');
    const receipt: unknown = await response.json();
    return receipt;
  }

  async expectArtwork() {
    await expect(this.answerTask).toBeVisible({ timeout: TIMED_ADVANCE_MS });
    const picture = this.page.getByTestId(TESTIDS.drawbluffPictureImage);
    await expect(picture).toBeVisible();
    await expect
      .poll(() =>
        picture.evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth > 0),
      )
      .toBe(true);
  }

  async bluff(text: string) {
    await this.answerInput.fill(text);
    const sent = await awaitCommit(
      this.page,
      'drawbluff.answer.submit',
      this.page.getByTestId(TESTIDS.drawbluffAnswerSubmit),
    );
    await expect(
      this.page.getByTestId(TESTIDS.drawbluffAnswerSubmitted),
      sent.uiMessage('submitted bluff'),
    ).toContainText(text);
  }

  async restoreBluff(text: string) {
    await this.page.reload();
    await this.waitForReady('other');
    await expect(this.page.getByTestId(TESTIDS.drawbluffAnswerSubmitted)).toContainText(text);
    await expect(this.answerInput).toHaveCount(0);
  }

  async vote(own: string, target: string) {
    await expect(this.choices).toHaveCount(4, { timeout: TIMED_ADVANCE_MS });
    const labels = await this.choices.allTextContents();
    const ownIndex = labels.findIndex((label) => label.includes(own));
    const targetIndex = labels.indexOf(target);
    if (ownIndex === -1 || targetIndex === -1)
      throw new Error(`Missing ${own} or ${target} in ${labels.join(', ')}`);
    await expect(this.choices.nth(ownIndex)).toBeDisabled();
    const submit = this.page.getByTestId(TESTIDS.drawbluffVoteSubmit);
    await expect(submit).toBeDisabled();
    await this.choices.nth(targetIndex).click();
    const sent = await awaitCommit(this.page, 'drawbluff.vote.submit', submit);
    await expect(
      this.page.getByTestId(TESTIDS.drawbluffVoteSubmitted),
      sent.uiMessage('confirmed vote'),
    ).toContainText(target);
  }

  async advance(last: boolean) {
    const advanced = await awaitCommit(this.page, 'drawbluff.picture.advance', this.next);
    await expect(
      last ? this.page.getByTestId(TESTIDS.drawbluffEnded) : this.answerTask,
      advanced.uiMessage('next picture or ranking'),
    ).toBeVisible();
  }
}
