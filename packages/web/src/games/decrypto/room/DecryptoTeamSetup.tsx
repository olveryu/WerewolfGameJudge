import {
  DECRYPTO_TEAMS,
  type DecryptoSeatView,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { useId, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IconButton } from '@/components/IconButton';
import { pressSubmitKey, useKeyGroupContext } from '@/components/keyGroup';
import { PanelDialog } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { Select } from '@/components/Select';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import IconSwapHorizontal from '~icons/ion/swap-horizontal';

import { DECRYPTO_TEAM_NAMES as teamNames } from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

/** A filled seat is named by its number alone; a person by number and name. */
function seatLabel(player: DecryptoSeatView): string {
  return player.isBot ? `${player.seat + 1}号` : `${player.seat + 1}号 · ${player.displayName}`;
}

function TeamMember({
  screen,
  player,
  isEncryptor,
  canMove,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly player: DecryptoSeatView;
  readonly isEncryptor: boolean;
  readonly canMove: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showMoveNotice, setShowMoveNotice] = useState(false);
  const nameId = useId();
  const moveNoticeId = useId();
  const move = commandSubmitKey(
    DECRYPTO_ACTION_KEYS.teamMove(player.seat),
    '切换队伍',
    (actionKey) =>
      screen.submit('切换队伍', { type: 'decrypto.teams.move', seat: player.seat }, { actionKey }),
  );
  return (
    <div
      className="decrypto-player-row"
      data-selected={isEncryptor || undefined}
      data-testid={TESTIDS.decryptoTeamMember(player.seat)}
    >
      <div className="decrypto-player-choice">
        <span className="decrypto-seat-number">{player.seat + 1}</span>
        {/* A filled seat has no name worth showing: the seat number is the whole label. */}
        {!player.isBot && (
          <span className="decrypto-player-name-slot">
            <Pressable
              fullWidth
              title={player.displayName}
              aria-label={`${player.seat + 1}号 · ${player.displayName}，查看完整名字`}
              aria-expanded={expanded}
              aria-controls={nameId}
              onClick={() => setExpanded((current) => !current)}
            >
              <span className="decrypto-player-name">{player.displayName}</span>
            </Pressable>
          </span>
        )}
      </div>
      {screen.isHost && (
        <span className="decrypto-team-move">
          <IconButton
            variant="plain"
            label={`将 ${seatLabel(player)} 移到另一队`}
            icon={<IconSwapHorizontal aria-hidden />}
            // A team at its minimum keeps the key focusable: its press says why it cannot move.
            {...(canMove ? { submit: move } : { onClick: () => setShowMoveNotice(true) })}
            aria-disabled={!canMove || undefined}
            aria-describedby={!canMove ? moveNoticeId : undefined}
          />
        </span>
      )}
      {!player.isBot && (
        <p className="decrypto-full-name" id={nameId} hidden={!expanded}>
          {player.seat + 1}号 · {player.displayName}
        </p>
      )}
      <p
        className="decrypto-move-notice"
        id={moveNoticeId}
        role="status"
        hidden={canMove || !showMoveNotice}
      >
        本队至少保留 2 人，不能再移出。
      </p>
    </div>
  );
}

function TeamColumn({
  screen,
  team,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly team: DecryptoTeam;
}) {
  const phase = screen.state.phase;
  const fieldId = useId();
  const labelId = useId();
  const commands = useKeyGroupContext('解码战出题人');
  if (phase.kind !== 'teams') return null;
  const members = screen.viewModel.seats.filter((seat) => phase.assignments[seat.seat] === team);
  const encryptorSeat = phase.encryptors[team];
  const encryptor = members.find((seat) => seat.seat === encryptorSeat);
  const isFixed = screen.state.config.encryptorMode === 'fixed';
  const encryptorKey = DECRYPTO_ACTION_KEYS.encryptor(team);
  const pickEncryptor = (seat: number) =>
    commandSubmitKey(encryptorKey, '选择出题人', (actionKey) =>
      screen.submit('选择出题人', { type: 'decrypto.teams.encryptor', team, seat }, { actionKey }),
    );
  return (
    <section
      className={`decrypto-team decrypto-team-${team}`}
      data-testid={TESTIDS.decryptoTeam(team)}
    >
      <PlacedHeading className="decrypto-team-title">
        <span>{teamNames[team]}</span>
        <small>{members.length} 人</small>
      </PlacedHeading>
      {isFixed && (
        <div className="decrypto-encryptor-slot">
          <label htmlFor={fieldId} id={labelId}>
            {teamNames[team]}出题人
          </label>
          {/* A field has no busy state: it freezes while any room command runs, its own included. */}
          <DraftFieldset legend={`${teamNames[team]}出题人`}>
            <Select
              id={fieldId}
              labelId={labelId}
              name={`encryptor-${team}`}
              title={`选择${teamNames[team]}出题人`}
              placeholder="选择出题人"
              value={encryptorSeat === null ? null : String(encryptorSeat)}
              options={members.map((player) => ({
                value: String(player.seat),
                label: seatLabel(player),
              }))}
              disabled={!screen.isHost}
              onChange={(seat) => pressSubmitKey(commands, pickEncryptor(Number(seat)))}
              data-testid={TESTIDS.decryptoEncryptorSelect(team)}
            />
          </DraftFieldset>
        </div>
      )}
      <div className="decrypto-team-members" role="group" aria-label={`${teamNames[team]}成员`}>
        {members.map((player) => (
          <TeamMember
            key={player.seat}
            screen={screen}
            player={player}
            isEncryptor={encryptor?.seat === player.seat}
            canMove={members.length > 2}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * Mandatory post-start team setup: a large panel with no way out until the host confirms. It is
 * the stage of the teams phase, so it is open for the whole phase and leaves with it.
 */
export function DecryptoTeamSetup({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  const phase = screen.state.phase;
  if (phase.kind !== 'teams') return null;
  const blueCount = Object.values(phase.assignments).filter((team) => team === 'blue').length;
  const purpleCount = Object.values(phase.assignments).filter((team) => team === 'purple').length;
  const missingEncryptor =
    screen.state.config.encryptorMode === 'fixed' &&
    DECRYPTO_TEAMS.some((team) => phase.encryptors[team] === null);
  const confirmTeams = commandSubmitKey(
    DECRYPTO_ACTION_KEYS.teamsConfirm,
    '确认分队',
    (actionKey) => screen.submit('确认分队', { type: 'decrypto.teams.confirm' }, { actionKey }),
  );
  return (
    <PanelDialog
      presentation="centered"
      height="full"
      unsavedChanges={null}
      open
      title="确认分队与出题人"
      subtitle={screen.isHost ? '每队至少 2 人' : '每队至少 2 人，等待房主确认分队'}
      testId={TESTIDS.decryptoTeamDialog}
      onClose={null}
      footer={
        screen.isHost ? (
          <>
            <Button
              variant="secondary"
              submit={commandSubmitKey(
                DECRYPTO_ACTION_KEYS.teamsRandomize,
                '随机分队',
                (actionKey) =>
                  screen.submit('随机分队', { type: 'decrypto.teams.randomize' }, { actionKey }),
              )}
            >
              重新随机
            </Button>
            <Button
              autoFocus
              data-testid={TESTIDS.decryptoConfirmTeams}
              submit={confirmTeams}
              disabled={blueCount < 2 || purpleCount < 2 || missingEncryptor}
            >
              确认分队
            </Button>
          </>
        ) : null
      }
    >
      <div className="decrypto-team-body">
        <div className="decrypto-team-columns">
          {DECRYPTO_TEAMS.map((team) => (
            <TeamColumn key={team} screen={screen} team={team} />
          ))}
        </div>
        {blueCount !== purpleCount && (
          <p className="decrypto-notice" role="status">
            两队人数不均，仍可继续。
          </p>
        )}
      </div>
    </PanelDialog>
  );
}
