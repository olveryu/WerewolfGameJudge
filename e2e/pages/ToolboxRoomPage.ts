import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { FIRST_LOAD_TIMEOUT_MS } from '../helpers/budgets';
import { awaitCommit, commandFramesOf } from '../helpers/command-frames';
import { RoomPage } from './RoomPage';

/** Party tools auto-seat members instead of exposing numbered seats. */
export class ToolboxRoomPage extends RoomPage {
  get hand() {
    return this.page.getByTestId(TESTIDS.toolboxHand);
  }

  get dice() {
    return this.page.getByTestId(TESTIDS.toolboxDie);
  }

  get cup() {
    return this.page.getByTestId(TESTIDS.toolboxCup);
  }

  async createWithCards() {
    await this.page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
    await this.page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identity')).click();
    await this.page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identityConfig')).click();
    const name = this.page.getByTestId(TESTIDS.toolboxIdentityNameField);
    await name.fill('船长');
    await this.page.getByTestId(TESTIDS.toolboxIdentityAddButton).click();
    await expect(name).toHaveValue('');
    await name.fill('水手');
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('toolbox-identity')).click();
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
    await this.waitForReady('created');
  }

  async joinAsMember(code: string) {
    const since = commandFramesOf(this.page).mark();
    await this.joinViaCode(code);
    const joined = await awaitCommit(this.page, 'toolbox.member.join', {
      since,
      emitBudgetMs: FIRST_LOAD_TIMEOUT_MS,
    });
    await expect(
      await this.roomAction(TESTIDS.toolboxOpenDice),
      joined.uiMessage('member dice'),
    ).toBeVisible();
    await this.page.keyboard.press('Escape');
  }

  async rollAndLift() {
    const rolled = await awaitCommit(
      this.page,
      'toolbox.dice.roll',
      this.page.getByTestId(TESTIDS.toolboxRoll),
    );
    await expect(this.cup, rolled.uiMessage('covered cup')).toHaveAccessibleName('掀开骰盅');
    await expect(this.dice).toHaveCount(0);
    const lifted = await awaitCommit(this.page, 'toolbox.dice.reveal', this.cup);
    await expect(this.dice.first(), lifted.uiMessage('private dice')).toBeVisible();
  }

  async holdFirst() {
    const held = await awaitCommit(this.page, 'toolbox.dice.toggleHold', this.dice.first());
    await expect(this.dice.first(), held.uiMessage('held die')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }

  async deal() {
    const begun = await awaitCommit(
      this.page,
      'toolbox.session.begin',
      await this.roomAction(TESTIDS.startGameButton),
    );
    await expect(
      this.page.getByTestId(TESTIDS.roomHeader),
      begun.uiMessage('active identity session'),
    ).toHaveAttribute('data-phase', 'active');
  }

  async endDeal() {
    const ended = await this.clickRoomActionAndConfirm(
      TESTIDS.toolboxEndIdentity,
      '结束身份？',
      'toolbox.session.end',
    );
    await expect(
      this.page.getByTestId(TESTIDS.startGameButton),
      ended.uiMessage('deal available again'),
    ).toBeVisible();
  }

  async openHand() {
    await this.clickRoomAction(TESTIDS.roomViewIdentityButton);
    await expect(this.hand).toHaveCount(1);
    await expect(this.hand).toBeVisible();
    return this.hand.innerText();
  }
}
