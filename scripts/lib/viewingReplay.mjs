import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids.ts';

const games = [
  ['avalon', 5],
  ['secrethitler', 8],
  ['werewolf', 12],
  ['fibking', 4],
  ['undercover', 6],
];

/** Derive review checkpoints separately from the one-link-per-scene Playground catalogue. */
export function viewingPlan(catalogue, pilot) {
  return games.slice(0, pilot ? 2 : games.length).flatMap(([group, total]) => {
    const scene = group === 'werewolf' ? 'assigned' : 'viewing';
    const words = group === 'fibking' || group === 'undercover';
    const origin = words ? 'lobby' : scene;
    const links = catalogue.filter((entry) => entry.group === group && entry.scene === origin);
    assert.equal(links.length, 1, `Missing or duplicate Playground scene ${group}/${origin}`);
    const { link } = links[0];
    const url = new URL(link, 'http://localhost');
    assert.equal(url.pathname, '/preview/');
    assert.equal(url.searchParams.get('game'), group);
    assert.equal(url.searchParams.get('phase'), origin);
    const counts = group === 'secrethitler' ? [0, 1, total - 1, total] : [0, total - 1, total];
    return [0, 1].flatMap((seat) =>
      counts.map((count) => ({
        link,
        words,
        total,
        viewed: Array.from({ length: count }, (_, index) => index),
        state: {
          provider: 'playground',
          group,
          scene,
          recipe: 'first-view',
          recipeVersion: 1,
          checkpoint: `seen-${count}-of-${total}`,
          actor: seat === 0 ? 'host' : 'guest',
          seat,
          targetSeat: null,
          project: 'chromium',
          width: 390,
          height: 844,
          textPercent: 100,
        },
      })),
    );
  });
}

// Runs entirely in the embedded Playground. Only public checkpoint facts leave the page.
function replay({ group, words, viewed, total, seat, check }) {
  const session = globalThis.previewSession;
  const read = () => session.read().state;
  const host = read().hostUserId;
  const user = (userId) => ({ kind: 'user', userId });
  function send(command, actor, controlledSeat = null) {
    const result = session.dispatch(command, actor, controlledSeat);
    if (result.kind !== 'committed' || result.outcome.kind === 'domainRejected')
      throw new Error(
        `${group}: ${command.type} rejected: ${result.reason ?? result.outcome.reason}`,
      );
  }
  if (words) {
    // The word fixtures fill every non-host seat with a bot. Seat a real second actor before dealing.
    send({ type: 'room.seat.kick', seat: 1 }, user(host));
    send(
      { type: 'room.seat.take', seat: 1, profile: { displayName: '小明' } },
      user('preview-observer'),
    );
    const system = { kind: 'system', effectId: 'selection' };
    if (group === 'fibking') {
      send({ type: 'fibking.roles.assign' }, user(host));
      const { roundId } = read().pendingRound;
      for (const stage of ['selecting', 'finalizing'])
        send({ type: 'fibking.round.updatePreparationStage', roundId, stage }, system);
      send(
        {
          type: 'fibking.round.complete',
          roundId,
          word: '山谷',
          source: 'local',
          definition: {
            coreMeaning: '两山之间低洼而且狭长的自然地形区域。',
            usageNote: '常用于描述山地之间可供河流或道路穿行的低地。',
          },
        },
        system,
      );
    } else {
      send({ type: 'undercover.roles.assign', shouldAllowRepeated: false }, user(host));
      send(
        {
          type: 'undercover.round.complete',
          roundId: read().pendingRound.roundId,
          wordPair: { id: 'pair', wordA: '豆浆', wordB: '牛奶' },
        },
        system,
      );
    }
  }
  const recorded = () => {
    if (!words) return read().roleViewedSeats;
    return group === 'fibking' ? read().round.viewedSeats : read().round.confirmedSeats;
  };
  const { roster, gameType } = read();
  const actor = roster[seat]?.userId;
  const viewer = new URLSearchParams(globalThis.location.search).get('viewer');
  if (
    !actor ||
    roster[0]?.userId !== host ||
    (seat === 0) !== (host === actor) ||
    viewer !== (group === 'secrethitler' ? String(seat) : actor) ||
    gameType !== group ||
    Object.values(roster).filter(Boolean).length !== total ||
    recorded().length
  )
    throw new Error(`${group}: invalid initial actor, roster or viewed set`);
  const scope = words ? { roundId: read().round.roundId } : { gameSequence: read().gameSequence };
  const command = { type: `${group}.role.viewed`, ...scope };
  function confirm(index) {
    const occupant = roster[index];
    if (occupant.kind === 'bot') send(command, user(host), index);
    else send(command, user(occupant.userId));
  }
  if (check) {
    const result = session.dispatch(command, user('unseated-reviewer'), null);
    if (result.kind !== 'rejected' || recorded().length)
      throw new Error('Unseated action accepted');
  }
  for (const index of viewed) confirm(index);
  if (check) confirm(viewed[0]);
  const state = read();
  return {
    phase: group === 'werewolf' ? state.status : words ? state.phase : state.phase.kind,
    viewed: [...recorded()].sort((a, b) => a - b),
    mine: recorded().includes(seat),
    time: session.now(),
    clock: Date.now(),
    timer: Boolean(session.read().status.timer),
  };
}

async function button(locator) {
  await locator.waitFor({ state: 'visible' });
  const tree = await locator.ariaSnapshot();
  const match = /^- button "(.+?)"(?: \[disabled\])?(?: \[.*\])?$/m.exec(tree);
  assert(match, `Expected a named action: ${tree}`);
  return { name: match[1], disabled: await locator.isDisabled() };
}

/** Replay engine commands, verify both authority and projected controls, then capture the viewport. */
export async function captureViewing(page, origin, item, path) {
  const { state, viewed, total, words, link } = item;
  const { group, seat } = state;
  const url = new URL(link, origin);
  assert.equal(url.origin, origin);
  if (seat === 1) {
    const viewer = words ? 'preview-observer' : group === 'secrethitler' ? '1' : item.guest;
    assert(viewer, `${group}: no guest viewer`);
    url.searchParams.set('viewer', viewer);
  }
  await page.goto(url.href);
  const root = page.getByTestId(TESTIDS.roomScreenRoot);
  await root.waitFor({ state: 'visible' });
  const check = !path;
  const facts = await page.evaluate(replay, { group, words, viewed, seat, total, check });
  assert.deepEqual(
    facts,
    {
      phase: group === 'werewolf' ? (viewed.length === total ? 'Ready' : 'Assigned') : state.scene,
      viewed,
      mine: viewed.includes(seat),
      time: 1_000_000,
      clock: 1_000_000,
      timer: false,
    },
    `${group}/${state.actor}: unexpected checkpoint`,
  );
  await root.getByTestId(TESTIDS.seatTile(seat)).getByTestId(TESTIDS.mySeatBadge).waitFor();
  assert.equal(await root.getByTestId(TESTIDS.mySeatBadge).count(), 1);
  const identity = root.getByTestId(TESTIDS.roomViewIdentityButton);
  const start = root.getByTestId(TESTIDS.startGameButton);
  const buttons = [await button(identity)];
  assert.equal(buttons[0].disabled, false);
  if (seat === 0) {
    const action = await button(start);
    assert.equal(action.disabled, viewed.length !== total, `${group}: wrong host permission`);
    buttons.push(action);
  } else assert.equal(await start.count(), 0, `${group}: guest has a host action`);
  const badges = await Promise.all(
    Array.from({ length: total }, (_, index) =>
      root
        .getByTestId(TESTIDS.seatTile(index))
        .evaluate((tile) =>
          Boolean(
            tile.querySelector('.seat-ready-badge')?.checkVisibility({ visibilityProperty: true }),
          ),
        ),
    ),
  );
  assert.deepEqual(
    badges.flatMap((marked, index) => (marked ? [index] : [])),
    viewed,
    `${group}/${state.actor}: projected seat badges differ from viewed set`,
  );
  if (check) {
    if (facts.mine) return;
    const revision = await page.evaluate(() => globalThis.previewSession.read().revision);
    await acknowledgeCard(page, identity, group);
    await page.waitForFunction(
      (before) => globalThis.previewSession.read().revision > before,
      revision,
    );
    const after = await page.evaluate(() => {
      const { state } = globalThis.previewSession.read();
      return state.roleViewedSeats ?? state.round.viewedSeats ?? state.round.confirmedSeats;
    });
    assert.deepEqual(after, [0, 1]);
    const committed = await page.evaluate(() => globalThis.previewSession.read().lastCommand);
    assert.deepEqual(committed, { revision: revision + 1, type: `${group}.role.viewed` });
    await acknowledgeCard(page, identity, group);
    assert.equal(
      await page.evaluate(() => globalThis.previewSession.read().revision),
      committed.revision,
    );
    return {
      group,
      actor: state.actor,
      before: facts.viewed,
      after,
      command: committed.type,
      reopen: 'no new command',
    };
  }
  await page.evaluate(async () => {
    const { document, requestAnimationFrame } = globalThis;
    // CSS masks (notably fallback avatars) are not in document.images.
    const masks = new Set();
    for (const node of document.querySelectorAll('.avatar-fallback-mark')) {
      const value = globalThis.getComputedStyle(node).maskImage;
      const url = /^url\("(.+)"\)$/.exec(value)?.[1];
      if (!url) throw new Error('Missing avatar mask');
      masks.add(url);
    }
    await Promise.all(
      Array.from(masks, (url) => {
        const image = new globalThis.Image();
        image.src = url;
        return image.decode();
      }),
    );
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (image) => image.decode()));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const running = document
      .getAnimations()
      .filter(
        (a) =>
          a.timeline === document.timeline &&
          a.playState === 'running' &&
          Number.isFinite(a.effect?.getComputedTiming().endTime),
      );
    await Promise.allSettled(running.map((a) => a.finished));
  });
  const text = await root.innerText();
  await page.screenshot({ path, animations: 'disabled', caret: 'hide', scale: 'css' });
  assert.equal(await page.evaluate(() => globalThis.previewSession.now()), facts.time);
  return { text, buttons, facts };
}

async function acknowledgeCard(page, identity, group) {
  await identity.tap();
  const title = page.getByTestId(TESTIDS.roomActionZonePromptTitle);
  const alert = page.getByTestId(TESTIDS.alertTitle);
  await expect(title.or(alert)).toHaveText(group === 'undercover' ? '查看词卡？' : '查看身份？');
  const confirm = (await title.isVisible())
    ? page.getByTestId(TESTIDS.roomActionZoneConfirm)
    : page.getByTestId(TESTIDS.alertButton(1));
  await expect(confirm).not.toHaveAttribute('data-armed', 'false');
  await expect(confirm).toHaveText('查看');
  await confirm.tap();
  const modal = page.getByTestId(
    group === 'fibking'
      ? TESTIDS.fibIdentityModal
      : group === 'undercover'
        ? TESTIDS.undercoverWordModal
        : TESTIDS.roleCardModal,
  );
  await modal.waitFor();
  await page.getByTestId(TESTIDS.roleCardConfirmButton).tap();
  await modal.waitFor({ state: 'hidden' });
}
