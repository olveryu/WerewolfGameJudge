import { expect, type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { confirmPrompt } from '../helpers/prompts';
import { anySeatTestId } from '../helpers/ui';
import { RoomPage } from './RoomPage';

const REGISTERED_SEAT_DOT = anySeatTestId(TESTIDS.sheriffRegisteredSeatDot);

/**
 * Page Object for the server-authoritative sheriff election. While the election runs, its public
 * facts are on the HUD and the seat badges and a voter votes in the vote dialog; the read-only
 * details (警长详情) are the election's record, a lookup once a round has settled (docs/room-action-zone-design.md
 * A8, §14.4).
 */
export class SheriffElectionPage {
  constructor(private readonly page: Page) {}

  private get panel() {
    return this.page.getByTestId(TESTIDS.sheriffElectionPanel);
  }

  private get hud() {
    return this.page.getByTestId(TESTIDS.sheriffElectionHud);
  }

  private get voteDialog() {
    return this.page.getByTestId(TESTIDS.sheriffVoteDialog);
  }

  async waitForPhase(phaseTitle: string): Promise<void> {
    const hudPhase =
      phaseTitle === '报名上警'
        ? '白天 · 警长竞选 · 报名进行中'
        : phaseTitle === '竞选结束'
          ? /^(?:白天|本局结束) · 警长竞选 · (?:\d+号 当选警长|本局没有警长)$/
          : `白天 · 警长竞选 · ${phaseTitle}${phaseTitle.endsWith('投票') ? '中' : ''}`;
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveText(hudPhase, {
      timeout: 15_000,
    });
  }

  async expectDetailsClosed(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionHud)).toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionDialog)).not.toBeVisible();
  }

  async openDetails(): Promise<void> {
    const hud = this.page.getByTestId(TESTIDS.sheriffElectionHud);
    await expect(hud).toBeVisible();
    // The details are the election's record: a lookup once a round has settled (design A8, §14.4).
    const room = new RoomPage(this.page);
    await room.expectZoneAction(TESTIDS.sheriffDetailsButton, '警长详情');
    await room.actionZone.getByTestId(TESTIDS.sheriffDetailsButton).click();
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionDialog)).toBeVisible();
  }

  async closeDetails(): Promise<void> {
    if (!(await this.page.getByTestId(TESTIDS.sheriffElectionDialog).isVisible())) return;
    await this.page.getByTestId(TESTIDS.roomDialogCloseButton).click();
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionDialog)).not.toBeVisible();
  }

  private async ensureDetailsOpen(): Promise<void> {
    if (!(await this.page.getByTestId(TESTIDS.sheriffElectionDialog).isVisible())) {
      await this.openDetails();
    }
  }

  /** No details key before a round has settled: the details hold only settled rounds. */
  async expectDetailsUnavailable(): Promise<void> {
    await expect(this.hud).toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.sheriffDetailsButton)).toHaveCount(0);
  }

  /**
   * Assert the Host's action zone during registration: the personal registration key, then the
   * Host's own keys (close registration, review grant), each a full touch target inside the
   * viewport and reachable by keyboard. The viewed identity card and the read last-night info
   * stand in the lookup bar below them.
   */
  async expectHostRegistrationActions(personalAction: 'register' | 'cancel'): Promise<void> {
    await this.closeDetails();
    const room = new RoomPage(this.page);
    const zone = room.actionZone;
    const personalLabel = personalAction === 'register' ? '报名上警' : '撤回报名';
    const personalButton = zone.getByTestId(
      personalAction === 'register'
        ? TESTIDS.sheriffRegisterButton
        : TESTIDS.sheriffCancelRegistrationButton,
    );
    const advanceButton = zone.getByTestId(TESTIDS.sheriffAdvanceButton);
    const grantButton = zone.getByTestId(TESTIDS.shareReviewButton);
    await expect(personalButton).toHaveText(personalLabel, { timeout: 15_000 });
    await expect(personalButton).toBeEnabled();
    // A seated host's identity card stands in the zone once viewed (用户 2026-12-05, A6).
    await expect(zone.getByTestId(TESTIDS.roomViewIdentityButton)).toHaveText('查看身份');
    await this.expectVisibleButtonLabel(personalButton, personalLabel);
    await expect(advanceButton).toHaveAccessibleName('结束报名');
    await expect(advanceButton).toBeEnabled();
    await expect(grantButton).toHaveAccessibleName('授权查看复盘');

    const viewport = this.page.viewportSize();
    if (viewport === null) throw new Error('Room action checks require a viewport');
    for (const button of [personalButton, advanceButton, grantButton]) {
      await button.scrollIntoViewIfNeeded();
      const bounds = await button.boundingBox();
      if (bounds === null) throw new Error('Room action key must have layout bounds');
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(
        Math.min(bounds.y + bounds.height, viewport.height) - Math.max(bounds.y, 0),
      ).toBeGreaterThanOrEqual(44);
    }

    await personalButton.focus();
    for (const button of [advanceButton, grantButton]) {
      await personalButton.focus();
      await this.expectReachableByTab(button);
    }
    const outlineStyle = await grantButton.evaluate(
      (element) => getComputedStyle(element).outlineStyle,
    );
    expect(outlineStyle).not.toBe('none');
    // Read once, the last-night info is the Host's record lookup (design A8, §4.3).
    await room.expectZoneAction(TESTIDS.lastNightInfoButton, '昨夜信息');
  }

  private async expectReachableByTab(target: Locator): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await this.page.keyboard.press('Tab');
      if (await target.evaluate((element) => element === document.activeElement)) return;
    }
    await expect(target).toBeFocused();
  }

  private async expectVisibleButtonLabel(button: Locator, label: string): Promise<void> {
    const visible = await button.evaluate((element, expectedLabel) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let textNode = walker.nextNode();
      while (textNode !== null && textNode.textContent !== expectedLabel) {
        textNode = walker.nextNode();
      }
      if (textNode === null) throw new Error(`Button text node not found: ${expectedLabel}`);

      const range = document.createRange();
      range.selectNodeContents(textNode);
      const lines = [...range.getClientRects()];
      return (
        lines.length > 0 &&
        lines.every((line) => {
          const x = line.left + line.width / 2;
          const y = line.top + line.height / 2;
          return (
            line.left >= 0 &&
            line.right <= window.innerWidth &&
            line.top >= 0 &&
            line.bottom <= window.innerHeight &&
            element.contains(document.elementFromPoint(x, y))
          );
        })
      );
    }, label);
    expect(visible).toBe(true);
  }

  async register(): Promise<void> {
    await this.closeDetails();
    const button = this.page.getByTestId(TESTIDS.sheriffRegisterButton);
    await button.click();
    await confirmPrompt(this.page, '报名上警？');
    await expect(button).not.toBeVisible({ timeout: 15_000 });
  }

  async withdraw(): Promise<void> {
    await this.closeDetails();
    const button = this.page.getByTestId(TESTIDS.sheriffWithdrawButton);
    await button.click();
    await confirmPrompt(this.page, '退水？');
    await expect(button).not.toBeVisible({ timeout: 15_000 });
  }

  async advance(): Promise<void> {
    await this.closeDetails();
    const room = new RoomPage(this.page);
    await room.clickRoomActionAndConfirm(TESTIDS.sheriffAdvanceButton, '结束发言？');
    await room.expectMenuClosed();
  }

  /** Close registration; the advance action asks the Host to confirm first. */
  async endRegistration(): Promise<void> {
    await this.closeDetails();
    const room = new RoomPage(this.page);
    await room.clickRoomActionAndConfirm(TESTIDS.sheriffAdvanceButton, '结束报名？');
    await room.expectMenuClosed();
  }

  /** Vote in the vote dialog (选择投票 / 修改投票), then close it; the key reads 修改投票 after. */
  async voteFor(candidateSeat: number): Promise<void> {
    await this.closeDetails();
    const room = new RoomPage(this.page);
    await room.actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton).click();
    await expect(this.voteDialog).toBeVisible();
    const candidateButton = this.voteDialog.getByTestId(
      TESTIDS.sheriffCandidateButton(candidateSeat),
    );
    await candidateButton.click();
    await expect(candidateButton).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
    await this.voteDialog.getByTestId(TESTIDS.sheriffVoteClose).click();
    await expect(this.voteDialog).toBeHidden();
    await room.expectZoneAction(TESTIDS.sheriffOpenVoteButton, '修改投票');
  }

  /** Assert that candidate identities remain private while registration is open. */
  async expectCandidateRecordsHidden(): Promise<void> {
    await this.expectDetailsUnavailable();
    await expect(this.page.getByTestId(TESTIDS.sheriffRegisteredSeats)).not.toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.sheriffWithdrawnSeats)).not.toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.sheriffActiveCandidateSeats)).not.toBeVisible();
  }

  async expectRegisteredOrder(displaySeats: readonly number[]): Promise<void> {
    await this.ensureDetailsOpen();
    const dots = this.page
      .getByTestId(TESTIDS.sheriffRegisteredSeats)
      .getByTestId(REGISTERED_SEAT_DOT);
    await expect(dots).toHaveCount(displaySeats.length, { timeout: 15_000 });

    const dotIds = await dots.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-testid')),
    );
    const actualOrder = dotIds.map((dotId) => {
      if (dotId === null) {
        throw new Error('Sheriff registered-seat dot has no test id');
      }
      const seat = REGISTERED_SEAT_DOT.exec(dotId)?.[1];
      if (seat === undefined) {
        throw new Error(`Unexpected sheriff registered-seat test id: ${dotId}`);
      }
      return Number(seat) + 1;
    });
    expect(actualOrder).toEqual(displaySeats);
  }

  /**
   * Assert the exact voter set grouped under each candidate in a closed
   * round. Display seat numbers in, internal seat indexes in the testids.
   */
  async expectBallotGroups(
    round: 'first' | 'runoff',
    groups: readonly {
      readonly candidate: number;
      readonly voters: readonly number[];
    }[],
  ): Promise<void> {
    await this.ensureDetailsOpen();
    for (const group of groups) {
      const tallyGroup = this.page.getByTestId(
        TESTIDS.sheriffTallyGroup(round, group.candidate - 1),
      );
      await expect(tallyGroup).toBeVisible({ timeout: 15_000 });

      const chips = tallyGroup.getByTestId(new RegExp(`^sheriff-ballot-chip-${round}-\\d+$`));
      const chipIds = await chips.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-testid')),
      );
      const actualVoters = chipIds
        .map((chipId) => {
          if (chipId === null) {
            throw new Error('Sheriff ballot chip has no test id');
          }
          return Number(chipId.replace(`sheriff-ballot-chip-${round}-`, '')) + 1;
        })
        .sort((first, second) => first - second);
      expect(actualVoters).toEqual([...group.voters].sort((first, second) => first - second));
    }
  }

  /** While the election runs a withdrawn seat carries the 退水 badge (display seat number). */
  async expectWithdrawnSeat(displaySeat: number): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.seatStatusBadge(displaySeat - 1))).toHaveText(
      '退水',
      { timeout: 15_000 },
    );
  }

  /** Read the authoritative speaking instruction from the HUD. */
  async getSpeakingInstruction(): Promise<string> {
    await expect(this.hud).toContainText('发言顺序：', { timeout: 15_000 });
    // The instruction runs to the end of its line: 「从 3号开始，顺时针发言」 holds a space.
    const instruction = /发言顺序：(.+)/.exec(await this.hud.innerText())?.[1];
    if (instruction === undefined) throw new Error('Sheriff HUD shows no speaking instruction');
    return instruction;
  }

  /** Assert that this client's HUD shows the same authoritative speaking instruction. */
  async expectSpeakingInstruction(instruction: string): Promise<void> {
    await expect(this.hud).toContainText(`发言顺序：${instruction}`, { timeout: 15_000 });
  }

  /**
   * Assert the public tally (`'1/2 已提交'`): the HUD counts submissions while some are missing
   * and counts down once all are in.
   */
  async expectVoteProgress(progress: string): Promise<void> {
    const match = /^(\d+)\/(\d+) 已提交$/.exec(progress);
    if (match === null) throw new Error(`Unexpected sheriff vote progress: ${progress}`);
    const [, submitted, eligible] = match;
    if (submitted === eligible) {
      await expect(this.hud).toContainText('已全部投票', { timeout: 15_000 });
      return;
    }
    await expect(this.hud).toContainText(`已投 ${submitted}/${eligible}`, { timeout: 15_000 });
  }

  /** Assert the HUD names a seat that has not voted yet (0-based seat). */
  async expectPendingSeatVisible(seat: number): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.sheriffHudPendingSeats)).toContainText(
      `${seat + 1}号`,
      { timeout: 15_000 },
    );
  }

  async expectPendingSeatsHidden(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.sheriffHudPendingSeats)).not.toBeVisible();
  }

  /** Assert the HUD counts down the armed settle countdown; seconds tick, so match the range. */
  async expectSettleCountdown(countText: RegExp): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionHud)).toContainText(countText, {
      timeout: 10_000,
    });
  }

  /** Observe the automatic result before waiting for its server-driven dismissal. */
  async expectAutomaticResult(round: 'first' | 'runoff'): Promise<void> {
    const dialog = this.page.getByTestId(TESTIDS.sheriffResultDialog);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByTestId(TESTIDS.sheriffCompletedRound(round))).toBeVisible();
    await this.page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
  }

  /** Keep an unsubmitted note open across a public result. */
  async openNoteDraft(text: string): Promise<void> {
    await this.closeDetails();
    await new RoomPage(this.page).clickRoomAction(TESTIDS.werewolfNotepadButton);
    await this.page.getByTestId(TESTIDS.werewolfNotepadVoteNotes).fill(text);
  }

  async expectNoteDraftAndClose(text: string): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.werewolfNotepadVoteNotes)).toHaveValue(text);
    await this.page.getByTestId(TESTIDS.roomDialogCloseButton).click();
    await expect(this.page.getByTestId(TESTIDS.werewolfNotepadVoteNotes)).toBeHidden();
  }

  /** A voter has the 选择投票 key, and its dialog offers 弃票; anyone else has neither. */
  async expectCanVote(canVote: boolean): Promise<void> {
    await this.closeDetails();
    const voteKey = new RoomPage(this.page).actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton);
    if (!canVote) {
      await expect(voteKey).toHaveCount(0);
      return;
    }
    await expect(voteKey).toHaveText('选择投票', { timeout: 15_000 });
    await voteKey.click();
    await expect(this.voteDialog.getByTestId(TESTIDS.sheriffAbstainButton)).toBeVisible();
    await this.voteDialog.getByTestId(TESTIDS.sheriffVoteClose).click();
    await expect(this.voteDialog).toBeHidden();
  }

  /** Open ballots never show: no tally arrows on the HUD and no round record before the result. */
  async expectOpenBallotsHidden(): Promise<void> {
    await this.expectDetailsUnavailable();
    await expect(this.hud).not.toContainText('→');
    await expect(this.page.getByTestId(TESTIDS.sheriffCompletedRound('first'))).not.toBeVisible();
  }

  async expectClosedRound(
    round: 'first' | 'runoff',
    expectedText: readonly string[],
  ): Promise<void> {
    await this.ensureDetailsOpen();
    const roundRecord = this.page.getByTestId(TESTIDS.sheriffCompletedRound(round));
    await expect(roundRecord).toBeVisible({ timeout: 15_000 });
    for (const text of expectedText) {
      await expect(roundRecord).toContainText(text);
    }
  }

  async expectResult(expectedText: string): Promise<void> {
    await this.ensureDetailsOpen();
    await expect(this.page.getByTestId(TESTIDS.sheriffElectionResult)).toContainText(expectedText, {
      timeout: 15_000,
    });
  }
}
