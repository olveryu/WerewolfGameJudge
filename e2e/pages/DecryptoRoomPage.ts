import { expect } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { HomePage } from './HomePage';
import { RoomPage } from './RoomPage';

export type DecryptoTeam = 'blue' | 'purple';
export type DecryptoCode = readonly [number, number, number];

/** Decrypto controls and observations, exclusively through rendered UI. */
export class DecryptoRoomPage extends RoomPage {
  /** Create a room through the shared game configuration. */
  async createGame(count: number, mode: 'fixed' | 'rotating') {
    await new HomePage(this.page).clickCreateRoom('decrypto');
    for (let remaining = 6; remaining > count; remaining--)
      await this.page
        .getByTestId(TESTIDS.gameConfigFieldDecrement('decrypto', 'numberOfPlayers'))
        .click();
    await this.page
      .getByTestId(TESTIDS.gameConfigFieldOption('decrypto', 'encryptorMode', mode))
      .click();
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('decrypto')).click();
    await this.waitForReady();
  }

  /** Read team membership from the mandatory setup dialog. */
  async members(team: DecryptoTeam, count: number): Promise<number[]> {
    const column = this.page.getByTestId(TESTIDS.decryptoTeam(team));
    await expect(column).toBeVisible();
    const seats: number[] = [];
    for (let seat = 0; seat < count; seat++)
      if (await column.getByTestId(TESTIDS.decryptoTeamMember(seat)).count()) seats.push(seat);
    return seats;
  }

  /** Choose one of the rendered options in fixed mode. */
  async chooseEncryptor(team: DecryptoTeam, seat: number) {
    await this.page.getByTestId(TESTIDS.decryptoEncryptorSelect(team)).selectOption(String(seat));
    await expect(this.page.getByTestId(TESTIDS.decryptoEncryptorSelect(team))).toHaveValue(
      String(seat),
    );
  }

  /** Confirm setup only when both teams meet the public gates. */
  async confirmTeams() {
    await this.page.getByTestId(TESTIDS.decryptoConfirmTeams).click();
    await this.expectStep(1, '写线索');
  }

  /** Whether this viewer is shown the encryptor's private code (the visible encryptor mark). */
  async isEncryptor(): Promise<boolean> {
    await expect(this.page.getByTestId(TESTIDS.decryptoTaskSentence)).toBeVisible();
    return (await this.page.getByTestId(TESTIDS.decryptoPrivateCode).count()) > 0;
  }

  /** Require the round in the HUD and the current step named in the task card. */
  async expectStep(round: number, step: '写线索' | '解码' | '拦截' | '揭晓', timeout = 5_000) {
    await expect(this.page.getByTestId(TESTIDS.roomStageChip('round'))).toContainText(
      `第 ${round}/8 轮`,
    );
    await expect(this.page.getByTestId(TESTIDS.decryptoHeading)).toContainText(` · ${step}`, {
      timeout,
    });
  }

  /** The round is finished and waits for the host: the reveal has played out for every team. */
  async expectRoundComplete(round: number, isHost: boolean, timeout = 20_000) {
    await this.expectStep(round, '揭晓', timeout);
    // The reveal step is current while the answers play out; the host key follows it.
    if (isHost)
      await expect(this.page.getByTestId(TESTIDS.decryptoContinue)).toBeVisible({ timeout });
    else
      await expect(this.page.getByTestId(TESTIDS.decryptoStage)).toContainText('等房主进入下一轮', {
        timeout,
      });
  }

  /** Read this viewer's four word cards. */
  async keywords(): Promise<string[]> {
    return Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        this.page.getByTestId(TESTIDS.decryptoKeyword(index)).innerText(),
      ),
    );
  }

  /**
   * Teammates see the same four words and no code; the encryptor sees the code with the word of
   * each of its numbers beside the clue fields.
   */
  async expectPrivateView(words: readonly string[], code: DecryptoCode | null) {
    const privateCode = this.page.getByTestId(TESTIDS.decryptoPrivateCode);
    if (code === null) {
      for (const [index, word] of words.entries())
        await expect(this.page.getByTestId(TESTIDS.decryptoKeyword(index))).toHaveText(word);
      await expect(privateCode).toHaveCount(0);
      return;
    }
    await expect(privateCode).toBeVisible();
    const stage = this.page.getByTestId(TESTIDS.decryptoStage);
    for (const [index, number] of code.entries())
      await expect(stage).toContainText(`第 ${index + 1} 条 · ${words[number - 1]}`);
  }

  /** Read the three digits only from the encryptor's authorized password display. */
  async password(): Promise<DecryptoCode> {
    const code = this.page.getByTestId(TESTIDS.decryptoPrivateCode);
    await expect(code).toBeVisible();
    const values = (await code.getAttribute('aria-label'))?.match(/[1-4]/g)?.map(Number);
    if (values?.length !== 3 || new Set(values).size !== 3)
      throw new Error('Password must render three distinct digits');
    return [values[0]!, values[1]!, values[2]!];
  }

  /** Fill all three clues and wait for server acknowledgement. */
  async submitClues(team: DecryptoTeam, round: number) {
    for (let index = 0; index < 3; index++)
      await this.page
        .getByTestId(TESTIDS.decryptoClueInput(index))
        .fill(`${team}-${round}-${index}`);
    await this.page.getByTestId(TESTIDS.decryptoSubmitClues).click();
    await expect(this.page.getByTestId(TESTIDS.decryptoSubmitClues)).toHaveCount(0);
  }

  /** Pick numbers on the real number keys, never through an API command. */
  async submitGuess(kind: 'decode' | 'intercept', guess: DecryptoCode) {
    for (const [index, number] of guess.entries()) {
      await this.page.getByTestId(TESTIDS.decryptoGuessDigit(kind, index)).click();
      await this.page.getByTestId(TESTIDS.decryptoNumberOption(number)).click();
      await expect(this.page.getByTestId(TESTIDS.decryptoGuessDigit(kind, index))).toHaveText(
        String(number),
      );
    }
    await this.page.getByTestId(TESTIDS.decryptoSubmitGuess(kind)).click();
    await expect(this.page.getByTestId(TESTIDS.decryptoSubmitGuess(kind))).toHaveCount(0);
  }

  /** Prove the first-round restriction: no intercept step and no intercept key. */
  async expectNoFirstRoundIntercept() {
    const steps = this.page.getByTestId(TESTIDS.decryptoSteps);
    await expect(steps).toBeVisible();
    await expect(steps).not.toContainText('拦截');
    await expect(this.page.getByTestId(TESTIDS.decryptoSubmitGuess('intercept'))).toHaveCount(0);
  }

  /** Require the completed public password on a team's result card. */
  async expectPublicCode(team: DecryptoTeam, code: DecryptoCode) {
    await expect(this.page.getByTestId(TESTIDS.decryptoRevealedAnswer(team, 'code'))).toContainText(
      code.join(''),
    );
  }

  /** Advance the completed round with the host's visible control. */
  async continueRound() {
    await this.page.getByTestId(TESTIDS.decryptoContinue).click();
  }

  /** The tiebreak fields name each opponent number by its past clues. */
  async expectTiebreakClues(clues: readonly string[]) {
    const stage = this.page.getByTestId(TESTIDS.decryptoStage);
    for (const clue of clues) await expect(stage).toContainText(clue);
  }

  /** Submit the four guesses from one team's own browser context. */
  async submitTiebreak(words: readonly string[]) {
    for (const [index, word] of words.entries())
      await this.page.getByTestId(TESTIDS.decryptoTiebreakInput(index)).fill(word);
    await this.page.getByTestId(TESTIDS.decryptoTiebreakSubmit).click();
    await expect(this.page.getByTestId(TESTIDS.decryptoTiebreakSubmit)).toHaveCount(0);
  }

  /** Adjudicate one team's answers through the host-only toggles. */
  async judge(team: DecryptoTeam, correct: boolean) {
    const step = team === 'blue' ? 1 : 2;
    const submit = this.page.getByTestId(TESTIDS.decryptoSubmitJudgement);
    await expect(submit).toHaveText(`完成第 ${step} 步（判对 0 个）`);
    for (let index = 0; index < 4; index++) {
      const row = this.page.getByTestId(TESTIDS.decryptoJudgement(index));
      if (correct) await row.click();
      await expect(row).toHaveAttribute('aria-pressed', String(correct));
    }
    await submit.click();
    if (team === 'blue') await expect(submit).toHaveText('完成第 2 步（判对 0 个）');
    else await expect(this.page.getByTestId(TESTIDS.decryptoOutcome)).toBeVisible();
  }

  /** Everyone else sees the public judging without the host's controls. */
  async expectAwaitingHostJudgement(words: readonly string[]) {
    const stage = this.page.getByTestId(TESTIDS.decryptoStage);
    await expect(stage).toContainText('房主在核对加赛答案（双方答案公开显示）');
    const board = stage.getByTestId(TESTIDS.decryptoPublicJudgement);
    for (const word of words) await expect(board).toContainText(`正确词：${word}`);
    await expect(stage.getByTestId(TESTIDS.decryptoSubmitJudgement)).toHaveCount(0);
  }

  /** Restart from the shared host task and its confirmation. */
  async restart() {
    await this.clickRoomActionAndConfirm(TESTIDS.restartButton, '重新开始？');
  }

  /** Require every seat to survive restart and this identity to keep its original seat. */
  async expectPreservedSeats(ownSeat: number, count: number) {
    await this.waitForReady(ownSeat === 0 ? 'host' : 'joiner');
    await this.expectSeatCount(count);
    for (let seat = 0; seat < count; seat++) await this.expectSeatOccupied(seat);
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).toHaveText(String(ownSeat + 1));
  }
}
