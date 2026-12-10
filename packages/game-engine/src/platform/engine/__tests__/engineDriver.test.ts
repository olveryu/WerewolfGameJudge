import { describe, expect, it } from 'vitest';

import { SPOTMATCH_REASONS } from '../../../games/spotmatch/domain/decision';
import { spotmatchEngine } from '../../../games/spotmatch/engine';
import {
  DEFAULT_SPOTMATCH_CONFIG,
  type SpotmatchState,
} from '../../../games/spotmatch/state/types';
import { createEngineDriver } from './engineDriver';

// A spotmatch claim with a symbol only on the player's own card commits
// (the mistake and the cooldown are recorded) with a domain rejection.
function startedDriver(rejectDomainRejections: boolean) {
  const driver = createEngineDriver(spotmatchEngine, {
    config: { ...DEFAULT_SPOTMATCH_CONFIG, numberOfPlayers: 2 },
    rejectDomainRejections,
  });
  driver.send({ type: 'room.seat.take', seat: 0, profile: { displayName: '玩家0' } }, 'host');
  driver.send({ type: 'room.seat.take', seat: 1, profile: { displayName: '玩家1' } }, 'u1');
  driver.send({ type: 'spotmatch.game.begin' });
  return driver;
}

function wrongClaim(state: SpotmatchState) {
  const round = state.round;
  const top = round?.players.find((player) => player.seat === 0)?.top;
  if (round == null || top == null) throw new Error('Missing test hand');
  const symbolId = top.symbols.find((symbol) => !round.central.symbols.includes(symbol));
  if (symbolId === undefined) throw new Error('Missing test symbol');
  return {
    type: 'spotmatch.card.claim' as const,
    roundId: round.roundId,
    centralInstanceId: round.central.instanceId,
    topInstanceId: top.instanceId,
    symbolId,
  };
}

describe('createEngineDriver domain rejections', () => {
  it('fails fast on a committed domain rejection when rejectDomainRejections is on', () => {
    const driver = startedDriver(true);
    const before = driver.state;
    expect(() => driver.send(wrongClaim(driver.state))).toThrow(
      new Error(
        `[FAIL-FAST] spotmatch spotmatch.card.claim domain rejected: ${SPOTMATCH_REASONS.wrong}`,
      ),
    );
    // The refused commit is not applied.
    expect(driver.state).toBe(before);
    expect(driver.state.round!.players[0]!.mistakes).toBe(0);
  });

  it('applies a committed domain rejection when rejectDomainRejections is off', () => {
    const driver = startedDriver(false);
    driver.send(wrongClaim(driver.state));
    expect(driver.state.round!.players[0]!.mistakes).toBe(1);
  });
});
