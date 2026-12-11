import { expect } from '@playwright/test';

import {
  type DecryptoCode,
  type DecryptoRoomPage,
  type DecryptoTeam,
} from '../pages/DecryptoRoomPage';
import { BROADCAST_SETTLE_MS, UI_SETTLE_MS } from './budgets';

const teams = ['blue', 'purple'] as const;
export type DecryptoTeams = Readonly<Record<DecryptoTeam, readonly number[]>>;

/** Set up independent real seats and capture only the rendered team assignments. */
export async function setupDecryptoGame(
  rooms: readonly DecryptoRoomPage[],
  mode: 'fixed' | 'rotating',
): Promise<DecryptoTeams> {
  const host = rooms[0];
  if (host === undefined) throw new Error('Decrypto requires a host');
  await host.createGame(rooms.length, mode);
  await host.seatAt(0);
  const roomCode = await host.getRoomCode();
  await Promise.all(
    rooms.slice(1).map(async (room, index) => {
      await room.joinViaCode(roomCode);
      await room.seatAt(index + 1);
    }),
  );
  for (let seat = 0; seat < rooms.length; seat++) await host.expectSeatOccupied(seat);
  await host.startGame();
  const members = {
    blue: await host.members('blue', rooms.length),
    purple: await host.members('purple', rooms.length),
  };
  expect([...members.blue, ...members.purple].sort((first, second) => first - second)).toEqual(
    Array.from({ length: rooms.length }, (_, seat) => seat),
  );
  for (const team of teams) {
    expect(members[team].length).toBeGreaterThanOrEqual(2);
    if (mode === 'fixed') await host.chooseEncryptor(team, members[team][0]!);
  }
  await host.confirmTeams();
  return members;
}

function wrongCode(code: DecryptoCode): DecryptoCode {
  const unused = [1, 2, 3, 4].find((number) => !code.includes(number));
  if (unused === undefined) throw new Error('A code must leave one unused digit');
  return [unused, code[1], code[2]];
}

/** The team seat whose own screen shows the private code: what the encryptor really sees. */
async function findEncryptor(
  rooms: readonly DecryptoRoomPage[],
  seats: readonly number[],
  context: string,
): Promise<number> {
  const shown: number[] = [];
  for (const seat of seats)
    if (await playerAtSeat(rooms, seat, context).isEncryptor()) shown.push(seat);
  if (shown.length !== 1)
    throw new Error(
      `${context}: expected exactly one encryptor screen, saw seats ${shown.join(',')}`,
    );
  return shown[0]!;
}

function playerAtSeat(
  rooms: readonly DecryptoRoomPage[],
  seat: number,
  context: string,
): DecryptoRoomPage {
  const player = rooms[seat];
  if (player === undefined)
    throw new Error(`${context}: no independent player context for seat ${seat + 1}`);
  return player;
}

/** Play one real round without early settlement: correct decoding, incorrect interception. */
export async function playDecryptoRound(
  rooms: readonly DecryptoRoomPage[],
  members: DecryptoTeams,
  round: number,
) {
  // Round 1 follows the host's team confirmation, later rounds the host's continue: another page.
  await Promise.all(rooms.map((room) => room.expectStep(round, '写线索', BROADCAST_SETTLE_MS)));
  const encryptors = {
    blue: await findEncryptor(rooms, members.blue, `Round ${round} blue`),
    purple: await findEncryptor(rooms, members.purple, `Round ${round} purple`),
  };
  const encryptorPlayers = {
    blue: playerAtSeat(rooms, encryptors.blue, `Round ${round} blue encryptor`),
    purple: playerAtSeat(rooms, encryptors.purple, `Round ${round} purple encryptor`),
  };
  function decoderFor(team: DecryptoTeam): DecryptoRoomPage {
    const seat = members[team].find((candidate) => candidate !== encryptors[team]);
    if (seat === undefined)
      throw new Error(
        `Round ${round} ${team}: no decoder distinct from encryptor seat ${encryptors[team] + 1}`,
      );
    return playerAtSeat(rooms, seat, `Round ${round} ${team} decoder`);
  }
  const decoders = { blue: decoderFor('blue'), purple: decoderFor('purple') };
  // Teammates waiting for the clues see the team's four words; the encryptor sees the code.
  const words = {
    blue: await decoders.blue.keywords(),
    purple: await decoders.purple.keywords(),
  };
  expect(new Set([...words.blue, ...words.purple]).size).toBe(8);
  const codes = {
    blue: await encryptorPlayers.blue.password(),
    purple: await encryptorPlayers.purple.password(),
  };
  await Promise.all(
    teams.flatMap((team) =>
      members[team].map((seat) =>
        playerAtSeat(rooms, seat, `Round ${round} ${team} private view`).expectPrivateView(
          words[team],
          seat === encryptors[team] ? codes[team] : null,
        ),
      ),
    ),
  );
  await Promise.all(teams.map((team) => encryptorPlayers[team].submitClues(team, round)));
  await Promise.all(rooms.map((room) => room.expectStep(round, '解码', BROADCAST_SETTLE_MS)));
  if (round === 1)
    await Promise.all(teams.map((team) => decoders[team].expectNoFirstRoundIntercept()));
  await Promise.all(
    teams.map(async (team) => {
      const decoder = decoders[team];
      await decoder.submitGuess('decode', codes[team]);
      if (round > 1) {
        // Our decode is in, so the screen has moved on to intercepting by itself.
        await decoder.expectStep(round, '拦截', UI_SETTLE_MS);
        const opponent = team === 'blue' ? 'purple' : 'blue';
        await decoder.submitGuess('intercept', wrongCode(codes[opponent]));
      }
    }),
  );
  if (round < 8) {
    await Promise.all(rooms.map((room, seat) => room.expectRoundComplete(round, seat === 0)));
    await Promise.all(
      rooms.map(async (room) => {
        for (const team of teams) await room.expectPublicCode(team, codes[team]);
      }),
    );
  }
  return { encryptors, words };
}
