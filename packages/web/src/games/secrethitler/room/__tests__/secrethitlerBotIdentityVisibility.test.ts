import { secrethitlerActionId } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getSecrethitlerViewModel,
  isBotSeat,
  projectSecrethitlerStateForUser,
} from '@game-judge/game-engine/games/secrethitler/public';

import {
  buildSecrethitlerPhaseStates,
  sendSecrethitlerSeatCommand,
} from '@/test-utils/secrethitlerState';

import { secrethitlerAssistant } from '../../assistant/secrethitlerAssistant';
import { getSecrethitlerIdentityName } from '../../components/SecrethitlerRoleCardAdapter';
import { createSecrethitlerSeatDataSource } from '../secrethitlerRoomAdapter';

it('keeps the assistant bound to the signed-in seat rather than any controlled seat', () => {
  const state = buildSecrethitlerPhaseStates().get('night');
  if (!state) throw new Error('Missing night fixture');
  const host = projectSecrethitlerStateForUser(state, 'host');
  const spectator = projectSecrethitlerStateForUser(state, 'spectator');
  expect(secrethitlerAssistant.buildContext(host, 'host')).toMatchObject({
    mySeat: 0,
    myIdentity: state.identities[0],
    knownFascists: host.model.knownFascists,
  });
  expect(secrethitlerAssistant.isSeated(spectator, 'spectator')).toBe(false);
  expect(() => secrethitlerAssistant.buildContext(host, 'u1')).toThrow();
  expect(secrethitlerAssistant.buildContext(spectator, 'spectator')).toMatchObject({
    mySeat: null,
    myIdentity: null,
    knownFascists: [],
    myHand: null,
    policyPreview: null,
    myInvestigation: null,
  });
});

it('shows assigned bot identities to the room host only', () => {
  const state = buildSecrethitlerPhaseStates().get('viewing');
  if (state === undefined) throw new Error('Missing viewing fixture');
  const botSeat = 2;
  if (!isBotSeat(state.roster, botSeat)) throw new Error('Expected a bot in seat 2');
  const identity = state.identities[botSeat];
  if (identity === undefined) throw new Error('Missing assigned bot identity');

  const createSource = (userId: string) =>
    createSecrethitlerSeatDataSource({
      state: projectSecrethitlerStateForUser(state, userId),
      revision: 1,
      userId,
      controlledSeat: null,
    });

  expect(createSource('host').getSeat(botSeat).secondaryLabel).toBe(
    getSecrethitlerIdentityName(identity),
  );
  expect(createSource('host').getSeat(0).secondaryLabel).toBeNull();
  expect(createSource('u1').getSeat(botSeat).secondaryLabel).toBeNull();
  expect(createSource('spectator').getSeat(botSeat).secondaryLabel).toBeNull();
});

it('shows the public preselection to every viewer', () => {
  let state = buildSecrethitlerPhaseStates().get('election');
  if (state === undefined || state.phase.kind !== 'election') throw new Error('Missing election');
  const president = state.phase.presidentSeat;
  const candidate = getSecrethitlerViewModel(state, president).eligibleChancellorSeats[0];
  if (candidate === undefined) throw new Error('Missing candidate');
  state = sendSecrethitlerSeatCommand(state, president, {
    actionId: secrethitlerActionId(state),
    type: 'secrethitler.government.preselect',
    chancellorSeatId: candidate,
  });
  for (const userId of ['host', 'u1', 'spectator']) {
    const source = createSecrethitlerSeatDataSource({
      state: projectSecrethitlerStateForUser(state, userId),
      revision: 1,
      userId,
      controlledSeat: null,
    });
    expect(source.getSeat(candidate).indicators?.selection).toEqual({
      kind: 'preselected',
      label: '预选',
    });
  }
});
