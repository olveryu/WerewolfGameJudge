import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { TOOLBOX_REASONS } from '../domain/decision';
import { projectToolboxStateForUser } from '../domain/visibility';
import { toolboxEngine } from '../engine';
import { parseToolboxState } from '../state/parseState';
import { DEFAULT_TOOLBOX_CONFIG, type ToolboxConfig, type ToolboxState } from '../state/types';
import { parseToolboxView } from '../state/view';

const IDENTITY = {
  identities: [
    { name: '狼人', description: '夜里睁眼', count: 2 },
    { name: '村民', description: '', count: 3 },
  ],
  cardsPerPlayer: 1,
};
const CONFIG: ToolboxConfig = { tools: ['dice', 'identity'], identity: IDENTITY };
const JOIN = { type: 'toolbox.member.join', profile: { displayName: '玩家' } } as const;

function session(config: ToolboxConfig = CONFIG) {
  return createEngineSession(toolboxEngine, {
    config: { config, hostProfile: { displayName: '房主' } },
    parse: parseToolboxState,
  });
}

function active(state: ToolboxState) {
  if (state.phase.kind !== 'active') throw new Error('expected active identity');
  return state.phase;
}

function dice(state: ToolboxState, userId: string) {
  if (state.dice === null) throw new Error('expected dice');
  const entry = state.dice.cups.find((item) => item.userId === userId);
  if (entry === undefined) throw new Error('expected dice cup');
  return { instanceId: state.dice.instanceId, cup: entry.cup };
}

describe('toolbox independent tools', () => {
  it('shares and updates profiles, retains departed seats, and prunes removed profiles', () => {
    const game = session();
    expect(projectToolboxStateForUser(game.state, 'host').roster[0]?.profile.displayName).toBe(
      '房主',
    );
    const profile = { displayName: '小明', avatarUrl: '/avatar.png' };
    game.send({ type: 'toolbox.member.join', profile }, 'a');
    game.send({ type: 'room.profile.update', profile: { displayName: '小红' } }, 'a');
    game.expectReject(
      { type: 'room.profile.update', profile: { displayName: '   ' } },
      TOOLBOX_REASONS.configInvalid,
      'a',
    );
    game.send({ type: 'toolbox.session.begin', configVersion: 0 });
    game.send({ type: 'room.profile.update', profile: { avatarUrl: '' } }, 'a');
    game.send({ type: 'toolbox.session.end', sessionId: active(game.state).sessionId });
    game.send({ type: 'toolbox.member.leave' }, 'a');
    const departed = projectToolboxStateForUser(game.state, 'host').roster.find(
      (member) => member.userId === 'a',
    );
    expect(departed?.isSeated).toBe(true);
    expect(departed?.profile).toMatchObject({ displayName: '小红', avatarUrl: '' });
    game.send({ type: 'toolbox.member.join', profile }, 'a');
    expect(game.state.memberUserIds.filter((id) => id === 'a')).toHaveLength(1);
    game.send({ type: 'toolbox.member.leave' }, 'a');
    game.send({ type: 'toolbox.seat.remove', userId: 'a' });
    expect(game.state.profiles.some((entry) => entry.userId === 'a')).toBe(false);
    expect(() => parseToolboxState({ ...game.state, profiles: [] })).toThrow(/roster profiles/);
  });

  it('auto-seats members, retains departed seats, and lets the host remove one', () => {
    const game = session();
    expect(game.state.phase).toEqual({ kind: 'preparing', seatedUserIds: ['host'] });
    game.send(JOIN, 'a');
    game.send(JOIN, 'a');
    game.send(JOIN, 'b');
    game.send({ type: 'toolbox.member.leave' }, 'a');
    expect(game.state.phase).toEqual({ kind: 'preparing', seatedUserIds: ['host', 'a', 'b'] });
    game.expectReject({ type: 'toolbox.seat.remove', userId: 'b' }, TOOLBOX_REASONS.notHost, 'b');
    game.send({ type: 'toolbox.seat.remove', userId: 'a' });
    expect(game.state.phase).toEqual({ kind: 'preparing', seatedUserIds: ['host', 'b'] });
    game.send(JOIN, 'a');
    expect(game.state.phase).toEqual({ kind: 'preparing', seatedUserIds: ['host', 'b', 'a'] });
  });

  it('deals every hand at start without replacement and locks the roster', () => {
    const game = session({ tools: ['identity'], identity: IDENTITY });
    for (const userId of ['a', 'b', 'c', 'd']) game.send(JOIN, userId);
    game.send({ type: 'toolbox.session.begin', configVersion: 0 });
    const round = active(game.state);
    expect(round.identity.remaining).toEqual([0, 0]);
    expect(round.identity.hands.flatMap((hand) => hand.identityIndexes).sort()).toEqual([
      0, 0, 1, 1, 1,
    ]);
    game.send(JOIN, 'late');
    game.expectReject({ type: 'toolbox.seat.take' }, TOOLBOX_REASONS.alreadyStarted, 'late');
    game.expectReject({ type: 'toolbox.seat.release' }, TOOLBOX_REASONS.alreadyStarted, 'a');
    game.expectReject({ type: 'toolbox.seat.remove', userId: 'a' }, TOOLBOX_REASONS.alreadyStarted);
    game.send({ type: 'toolbox.member.leave' }, 'a');
    game.send({ type: 'toolbox.session.end', sessionId: round.sessionId });
    expect(game.state.phase).toEqual({
      kind: 'preparing',
      seatedUserIds: ['host', 'a', 'b', 'c', 'd'],
    });
    game.send({ type: 'toolbox.seat.take' }, 'late');
  });

  it('validates identity configuration, capacity, version, and active settings', () => {
    const game = session();
    game.send(JOIN, 'a');
    game.expectReject(
      { type: 'toolbox.session.begin', configVersion: 1 },
      TOOLBOX_REASONS.configChanged,
    );
    game.send({
      type: 'toolbox.config.update',
      config: { ...CONFIG, identity: { ...IDENTITY, cardsPerPlayer: 3 } },
      configVersion: 0,
    });
    game.expectReject(
      { type: 'toolbox.session.begin', configVersion: 1 },
      TOOLBOX_REASONS.notEnoughCards,
    );
    game.send({ type: 'toolbox.config.update', config: CONFIG, configVersion: 1 });
    game.send({ type: 'toolbox.session.begin', configVersion: 2 });
    game.expectReject(
      { type: 'toolbox.config.update', config: { ...CONFIG, tools: ['dice'] }, configVersion: 2 },
      TOOLBOX_REASONS.alreadyStarted,
    );
    game.expectReject(
      {
        type: 'toolbox.config.update',
        config: { ...CONFIG, identity: { ...IDENTITY, cardsPerPlayer: 2 } },
        configVersion: 2,
      },
      TOOLBOX_REASONS.alreadyStarted,
    );
    game.send({
      type: 'toolbox.config.update',
      config: { ...CONFIG, tools: ['identity'] },
      configVersion: 2,
    });
  });

  it('deals multiple cards to each participant while conserving the deck', () => {
    const game = session({ tools: ['identity'], identity: { ...IDENTITY, cardsPerPlayer: 2 } });
    game.send(JOIN, 'a');
    game.send({ type: 'toolbox.session.begin', configVersion: 0 });
    const round = active(game.state).identity;
    expect(round.hands.map((hand) => hand.identityIndexes.length)).toEqual([2, 2]);
    for (const [index, identity] of IDENTITY.identities.entries()) {
      const dealt = round.hands
        .flatMap((hand) => hand.identityIndexes)
        .filter((value) => value === index).length;
      expect(dealt + round.remaining[index]!).toBe(identity.count);
    }
  });

  it('keeps dice independent of seats and identity and rejects old instances', () => {
    const game = session();
    game.send(JOIN, 'a');
    game.send({ type: 'toolbox.seat.release' }, 'a');
    const first = dice(game.state, 'a');
    game.send({ type: 'toolbox.dice.roll', instanceId: first.instanceId, cupVersion: 0 }, 'a');
    game.send({ type: 'toolbox.session.begin', configVersion: 0 });
    game.send(JOIN, 'late');
    const lateDice = dice(game.state, 'late');
    game.send(
      { type: 'toolbox.dice.roll', instanceId: lateDice.instanceId, cupVersion: 0 },
      'late',
    );
    const identityId = active(game.state).sessionId;
    game.send({ type: 'toolbox.session.end', sessionId: identityId });
    expect(dice(game.state, 'a').cup.stage).toBe('rolled');
    game.send({
      type: 'toolbox.config.update',
      config: { ...CONFIG, tools: ['identity'] },
      configVersion: 0,
    });
    game.send({ type: 'toolbox.config.update', config: CONFIG, configVersion: 1 });
    const second = dice(game.state, 'a');
    expect(second.instanceId).not.toBe(first.instanceId);
    expect(second.cup.stage).toBe('unrolled');
    game.expectReject(
      { type: 'toolbox.dice.roll', instanceId: first.instanceId, cupVersion: 0 },
      TOOLBOX_REASONS.cupStale,
      'a',
    );
    game.expectReject(
      { type: 'toolbox.session.end', sessionId: identityId },
      TOOLBOX_REASONS.sessionStale,
    );
  });

  it('rolls, reveals, holds, and changes count without losing held dice', () => {
    const game = session(DEFAULT_TOOLBOX_CONFIG);
    const version = () => dice(game.state, 'host').cup.version;
    const instanceId = dice(game.state, 'host').instanceId;
    game.expectReject(
      { type: 'toolbox.dice.toggleHold', instanceId, dieId: 0, cupVersion: version() },
      TOOLBOX_REASONS.notRolled,
    );
    game.send({ type: 'toolbox.dice.roll', instanceId, cupVersion: version() });
    game.expectReject(
      { type: 'toolbox.dice.roll', instanceId, cupVersion: version() },
      TOOLBOX_REASONS.rollBeforeReveal,
    );
    game.send({ type: 'toolbox.dice.reveal', instanceId, cupVersion: version() });
    game.send({ type: 'toolbox.dice.toggleHold', instanceId, dieId: 4, cupVersion: version() });
    const held = dice(game.state, 'host').cup.dice[4];
    game.send({ type: 'toolbox.dice.setCount', instanceId, count: 3, cupVersion: version() });
    game.send({ type: 'toolbox.dice.roll', instanceId, cupVersion: version() });
    const cup = dice(game.state, 'host').cup;
    expect(cup.dice.map((die) => die.id)).toEqual([0, 1, 4]);
    expect(cup.dice[2]).toEqual(held);
    game.expectReject(
      { type: 'toolbox.dice.roll', instanceId, cupVersion: 0 },
      TOOLBOX_REASONS.cupStale,
    );
  });

  it('refuses invalid dice counts and hold conflicts', () => {
    const game = session(DEFAULT_TOOLBOX_CONFIG);
    const instanceId = dice(game.state, 'host').instanceId;
    const version = () => dice(game.state, 'host').cup.version;
    game.send({ type: 'toolbox.dice.roll', instanceId, cupVersion: version() });
    game.send({ type: 'toolbox.dice.reveal', instanceId, cupVersion: version() });
    game.send({ type: 'toolbox.dice.toggleHold', instanceId, dieId: 0, cupVersion: version() });
    game.send({ type: 'toolbox.dice.toggleHold', instanceId, dieId: 1, cupVersion: version() });
    game.expectReject(
      { type: 'toolbox.dice.setCount', instanceId, count: 1, cupVersion: version() },
      TOOLBOX_REASONS.heldExceedsCount,
    );
    game.send({ type: 'toolbox.dice.setCount', instanceId, count: 2, cupVersion: version() });
    game.expectReject(
      { type: 'toolbox.dice.toggleHold', instanceId, dieId: 2, cupVersion: version() },
      TOOLBOX_REASONS.holdLimit,
    );
    game.expectReject(
      { type: 'toolbox.dice.setCount', instanceId, count: 21, cupVersion: version() },
      TOOLBOX_REASONS.diceCountInvalid,
    );
  });

  it('rejects stale configuration edits rather than restoring disabled tools', () => {
    const game = session();
    game.send({
      type: 'toolbox.config.update',
      config: { ...CONFIG, tools: ['identity'] },
      configVersion: 0,
    });
    game.expectReject(
      { type: 'toolbox.config.update', config: CONFIG, configVersion: 0 },
      TOOLBOX_REASONS.configChanged,
    );
    expect(game.state.dice).toBeNull();
  });

  it('projects only the viewer’s hand and cup and validates the projected shape', () => {
    const game = session();
    game.send(JOIN, 'a');
    game.send({ type: 'toolbox.session.begin', configVersion: 0 });
    game.send(JOIN, 'late');
    const hostDice = dice(game.state, 'host');
    game.send({ type: 'toolbox.dice.roll', instanceId: hostDice.instanceId, cupVersion: 0 });
    const host = parseToolboxView(
      JSON.parse(JSON.stringify(projectToolboxStateForUser(game.state, 'host'))),
    );
    const other = parseToolboxView(
      JSON.parse(JSON.stringify(projectToolboxStateForUser(game.state, 'a'))),
    );
    const late = parseToolboxView(
      JSON.parse(JSON.stringify(projectToolboxStateForUser(game.state, 'late'))),
    );
    expect(host.dice?.cup.stage).toBe('rolled');
    expect(other.dice?.cup.stage).toBe('unrolled');
    expect(late.phase).toMatchObject({ participation: { kind: 'spectator' } });
    expect(late.dice?.cup.stage).toBe('unrolled');
    expect(JSON.stringify(late)).not.toContain('identityIndexes');
    expect(JSON.stringify(late)).not.toContain('"remaining"');
    expect(() => parseToolboxView({ ...host, dice: null })).toThrow(/dice/);
  });
});
