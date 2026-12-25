import {
  GameStatus,
  type WerewolfPublicCommand,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { render, screen } from '@testing-library/react';

import { werewolfAssistant } from '@/games/werewolf/assistant/werewolfAssistant';
import {
  createFakeRoomLink,
  idleLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { buildWerewolfTestView } from '@/test-utils/werewolfState';

import { AssistantOverlay } from '../components/AssistantOverlay';

vi.mock('@/features/assistant/components/AssistantWindow', () => ({
  AssistantWindow: ({
    triggerPulse,
    userId,
  }: {
    readonly triggerPulse: boolean;
    readonly userId: string;
  }) => <p>{`bubble for ${userId}, pulse ${String(triggerPulse)}`}</p>,
}));

const seatedHost: WerewolfView['roster'] = {
  0: { seat: 0, userId: 'host', profile: { displayName: '房主' } },
};

function readySession(status: GameStatus, roster: WerewolfView['roster'] = seatedHost) {
  return createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
    readyLinkSnapshot<WerewolfView>(testIdentity('werewolf'), {
      gameType: 'werewolf',
      revision: 1,
      state: buildWerewolfTestView({
        status,
        templateRoles: ['villager'],
        roster,
        players: { 0: { seat: 0, role: null } },
      }),
    }),
  );
}

function renderOverlay(session: ReturnType<typeof readySession>) {
  return render(
    <AssistantOverlay
      gameType="werewolf"
      session={session}
      room={session.getSnapshot()}
      assistant={werewolfAssistant}
    />,
  );
}

describe('AssistantOverlay', () => {
  it('mounts nothing without a ready room', () => {
    const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
      idleLinkSnapshot<WerewolfView>(),
    );
    const { container } = renderOverlay(session);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([GameStatus.Unseated, GameStatus.Ongoing])(
    'offers the assistant to an unseated host in %s without a role pulse',
    (status) => {
      renderOverlay(readySession(status, {}));
      expect(screen.getByText('bubble for host, pulse false')).toBeInTheDocument();
    },
  );

  it.each([
    [GameStatus.Seated, false],
    [GameStatus.Ongoing, true],
  ])('mounts for a seated viewer in %s with pulse=%s', async (status, triggerPulse) => {
    renderOverlay(readySession(status));
    expect(
      await screen.findByText(`bubble for host, pulse ${String(triggerPulse)}`),
    ).toBeInTheDocument();
  });
});
